import { createHash } from "node:crypto";
import { requireEnv } from "../lib/env.js";
import { fetchJson, sleep } from "../lib/http.js";
import sharp from "sharp";

const GOOGLE_BOOKS_BASE = "https://www.googleapis.com/books/v1/volumes";
const ISBNDB_BASE = "https://api2.isbndb.com";
const REQUEST_DELAY_MS = 250;
const ISBNDB_REQUEST_DELAY_MS = 350;
const NEGATIVE_CACHE_MS = 30 * 24 * 60 * 60 * 1_000;
const KNOWN_PLACEHOLDER_HASHES = new Set([
  "3efa8c43e5b4348f303a528c81adf435f0111ea752fe9f0f6241478b60987fa6",
  "9c9035f2aadd2a4dadd6aa77e221967465239f1895fe1a1392112d21b251b6f7",
]);

type CatalogBook = {
  isbn13: string;
  book_title: string;
  author: string;
  google_books_cover_url?: string | null;
  google_books_cover_checked_at?: string | null;
  book_cover_provider?: "GOOGLE_BOOKS" | "ISBNDB" | null;
};

type GoogleBooksImageLinks = {
  smallThumbnail?: string;
  thumbnail?: string;
  small?: string;
  medium?: string;
  large?: string;
  extraLarge?: string;
};

type GoogleBooksItem = {
  id?: string;
  volumeInfo?: {
    title?: string;
    authors?: string[];
    industryIdentifiers?: { type?: string; identifier?: string }[];
    imageLinks?: GoogleBooksImageLinks;
  };
};

type GoogleBooksResponse = {
  items?: GoogleBooksItem[];
};

type CoverOverride = {
  isbn13: string;
  volume_id: string;
};

export type ResolvedGoogleCover = {
  url: string;
  volumeId: string | null;
  sourceIsbn13: string | null;
  variant: string;
  width: number;
  height: number;
  provider: "GOOGLE_BOOKS";
};

type ResolvedCover = Omit<ResolvedGoogleCover, "provider"> & {
  provider: "GOOGLE_BOOKS" | "ISBNDB";
};

type IsbnDbResponse = {
  book?: {
    isbn13?: string;
    title?: string;
    authors?: string[];
    image?: string;
  };
};

type IsbnDbSearchResponse = {
  books?: {
    isbn13?: string;
    title?: string;
    authors?: string[];
    image?: string;
  }[];
};

export function googleBooksCoverAtZoom(
  response: GoogleBooksResponse,
  zoom = 3,
  expected?: { title: string; author: string },
): string | null {
  const volumeInfo = response.items
    ?.map((item) => item.volumeInfo)
    .find((candidate) => {
      if (!candidate || !expected) return Boolean(candidate);
      const expectedTitle = normalizeIdentity(expected.title);
      const expectedAuthor = normalizeIdentity(expected.author);
      const candidateAuthor = normalizeIdentity(candidate.authors?.join(" ") ?? "");
      return (
        normalizeIdentity(candidate.title ?? "") === expectedTitle &&
        candidateAuthor.includes(expectedAuthor)
      );
    });
  const thumbnail = volumeInfo?.imageLinks?.thumbnail;
  if (!thumbnail) return null;
  const url = new URL(thumbnail);
  url.protocol = "https:";
  url.searchParams.set("zoom", String(zoom));
  return url.toString();
}

export function googleBooksCoverCandidates(item: GoogleBooksItem): {
  url: string;
  variant: string;
}[] {
  const links = item.volumeInfo?.imageLinks;
  if (!links) return [];
  const candidates = new Map<string, string>();
  const add = (variant: string, value: string | undefined) => {
    if (!value) return;
    const url = new URL(value);
    url.protocol = "https:";
    url.searchParams.delete("imgtk");
    candidates.set(variant, url.toString());
  };

  add("imageLinks:medium", links.medium);
  add("imageLinks:large", links.large);
  add("imageLinks:small", links.small);
  add("imageLinks:extraLarge", links.extraLarge);

  const base =
    links.medium ??
    links.large ??
    links.small ??
    links.thumbnail ??
    links.smallThumbnail;
  if (base) {
    for (const zoom of [3, 2, 1, 0]) {
      const url = new URL(base);
      url.protocol = "https:";
      url.searchParams.delete("imgtk");
      url.searchParams.set("zoom", String(zoom));
      candidates.set(`zoom:${zoom}`, url.toString());
    }
  }
  add("imageLinks:thumbnail", links.thumbnail);
  add("imageLinks:smallThumbnail", links.smallThumbnail);

  const seen = new Set<string>();
  return [...candidates].flatMap(([variant, url]) => {
    if (seen.has(url)) return [];
    seen.add(url);
    return [{ url, variant }];
  });
}

export async function backfillGoogleBookCovers(options: {
  apply: boolean;
  limit?: number;
  isbn13?: string;
  libraries?: boolean;
  catalogue?: boolean;
  refresh?: boolean;
  isbnDbOnly?: boolean;
}): Promise<void> {
  const baseUrl = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const apiKey = requireEnv("GOOGLE_BOOKS_API_KEY");
  const isbnDbApiKey = requireEnv("ISBNDB_API_KEY");
  const limit = Math.min(options.limit ?? 5_000, 50_000);
  const candidateRows = options.isbn13
    ? await readCatalogueRows(baseUrl, serviceKey, {
        isbn13: options.isbn13,
        limit,
        refresh: options.refresh || options.isbnDbOnly,
        onlyMissing: options.isbnDbOnly,
      })
    : options.catalogue
      ? await readCatalogueRows(baseUrl, serviceKey, {
          limit,
          refresh: options.refresh || options.isbnDbOnly,
          onlyMissing: options.isbnDbOnly,
        })
      : await readLibraryRows(
          baseUrl,
          serviceKey,
          limit,
          options.refresh || options.isbnDbOnly,
          options.isbnDbOnly,
        );
  const rows = options.isbnDbOnly
    ? candidateRows.filter((row) => !row.google_books_cover_url)
    : candidateRows;
  const overrides = await readCoverOverrides(baseUrl, serviceKey);
  let googleQuotaLimited = false;

  const report = {
    scope: options.isbn13 ? "isbn" : options.catalogue ? "catalogue" : "libraries",
    matched: rows.length,
    updated: [] as string[],
    prepared: [] as { isbn13: string; cover: ResolvedCover }[],
    missing: [] as string[],
    failed: [] as { isbn13: string; error: string }[],
    quotaLimited: false,
    applied: options.apply,
  };

  for (const row of rows) {
    try {
      let cover: ResolvedCover | null = null;
      const override = overrides.get(row.isbn13);
      const googleLookupAllowed =
        !options.isbnDbOnly &&
        !googleQuotaLimited &&
        (options.refresh ||
          !isWithinNegativeCache(row.google_books_cover_checked_at));
      if (googleLookupAllowed && override) {
        try {
          const volume = await fetchJson<GoogleBooksItem>(
            `${GOOGLE_BOOKS_BASE}/${encodeURIComponent(override.volume_id)}?key=${encodeURIComponent(apiKey)}`,
            { retries: 0 },
          );
          cover = volume
            ? await firstUsableGoogleBooksCover(
                { items: [volume] },
                { title: row.book_title, author: row.author },
              )
            : null;
        } catch (error) {
          if (isQuotaError(error)) googleQuotaLimited = true;
          else throw error;
        }
      }
      if (googleLookupAllowed && !googleQuotaLimited && !cover) {
        try {
          const query = new URLSearchParams({
            q: `isbn:${row.isbn13}`,
            key: apiKey,
          });
          const response = await fetchJson<GoogleBooksResponse>(
            `${GOOGLE_BOOKS_BASE}?${query}`,
            { retries: 0 },
          );
          cover = response ? await firstUsableGoogleBooksCover(response) : null;
        } catch (error) {
          if (isQuotaError(error)) googleQuotaLimited = true;
          else throw error;
        }
      }
      if (googleLookupAllowed && !googleQuotaLimited && !cover) {
        try {
          const fallbackQuery = new URLSearchParams({
            q: `intitle:${row.book_title} inauthor:${row.author}`,
            maxResults: "40",
            key: apiKey,
          });
          const fallback = await fetchJson<GoogleBooksResponse>(
            `${GOOGLE_BOOKS_BASE}?${fallbackQuery}`,
            { retries: 0 },
          );
          cover = fallback
            ? await firstUsableGoogleBooksCover(fallback, {
                title: row.book_title,
                author: row.author,
              })
            : null;
        } catch (error) {
          if (isQuotaError(error)) googleQuotaLimited = true;
          else throw error;
        }
      }
      if (!cover) {
        cover = await resolveIsbnDbCover(
          row.isbn13,
          row.book_title,
          row.author,
          isbnDbApiKey,
        );
      }
      if (!cover) {
        report.missing.push(row.isbn13);
        if (options.apply) {
          await patchCatalogCover(
            baseUrl,
            serviceKey,
            row.isbn13,
            null,
          );
        }
        continue;
      }
      report.prepared.push({ isbn13: row.isbn13, cover });
      if (options.apply) {
        await patchCatalogCover(baseUrl, serviceKey, row.isbn13, cover);
        report.updated.push(row.isbn13);
      }
    } catch (error) {
      report.failed.push({
        isbn13: row.isbn13,
        error: googleBooksError(error),
      });
    }
    await sleep(REQUEST_DELAY_MS);
  }
  report.quotaLimited = googleQuotaLimited;

  console.log(JSON.stringify(report, null, 2));
}

async function readCatalogueRows(
  baseUrl: string,
  serviceKey: string,
  options: {
    limit: number;
    isbn13?: string;
    refresh?: boolean;
    onlyMissing?: boolean;
  },
): Promise<CatalogBook[]> {
  const filter = options.isbn13
    ? `&isbn13=eq.${encodeURIComponent(options.isbn13)}`
    : options.onlyMissing
      ? "&google_books_cover_url=is.null"
      : options.refresh
      ? ""
      : "&google_books_cover_url=is.null";
  const rows =
    (await fetchJson<CatalogBook[]>(
      `${baseUrl}/rest/v1/catalog_items?select=isbn13,book_title,author,google_books_cover_url,google_books_cover_checked_at,book_cover_provider&order=isbn13.asc&limit=${options.limit}${filter}`,
      { headers: serviceHeaders(serviceKey) },
    )) ?? [];
  return rows;
}

async function readLibraryRows(
  baseUrl: string,
  serviceKey: string,
  limit: number,
  refresh = false,
  onlyMissing = false,
): Promise<CatalogBook[]> {
  const pageSize = 1_000;
  const byIsbn = new Map<string, CatalogBook>();
  for (let offset = 0; offset < 50_000; offset += pageSize) {
    const rows =
      (await fetchJson<
        {
          isbn13: string;
          catalog_items: Omit<CatalogBook, "isbn13"> | Omit<CatalogBook, "isbn13">[] | null;
        }[]
      >(
        `${baseUrl}/rest/v1/user_library?select=isbn13,catalog_items(book_title,author,google_books_cover_url,google_books_cover_checked_at,book_cover_provider)&order=isbn13.asc&limit=${pageSize}&offset=${offset}`,
        { headers: serviceHeaders(serviceKey) },
      )) ?? [];
    for (const row of rows) {
      const catalog = Array.isArray(row.catalog_items)
        ? row.catalog_items[0]
        : row.catalog_items;
      if (
        !catalog ||
        (onlyMissing && catalog.google_books_cover_url) ||
        (!refresh && catalog.google_books_cover_url)
      ) {
        continue;
      }
      byIsbn.set(row.isbn13, { isbn13: row.isbn13, ...catalog });
    }
    if (rows.length < pageSize || byIsbn.size >= limit) break;
  }
  return [...byIsbn.values()].slice(0, limit);
}

function serviceHeaders(serviceKey: string): Record<string, string> {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  };
}

async function patchCatalogCover(
  baseUrl: string,
  serviceKey: string,
  isbn13: string,
  cover: ResolvedCover | null,
): Promise<void> {
  await fetchJson(
    `${baseUrl}/rest/v1/catalog_items?isbn13=eq.${encodeURIComponent(isbn13)}`,
    {
      method: "PATCH",
      headers: {
        ...serviceHeaders(serviceKey),
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: {
        google_books_cover_url: cover?.url ?? null,
        google_books_volume_id: cover?.volumeId ?? null,
        google_books_source_isbn13: cover?.sourceIsbn13 ?? null,
        google_books_cover_variant: cover?.variant ?? null,
        google_books_cover_width: cover?.width ?? null,
        google_books_cover_height: cover?.height ?? null,
        google_books_cover_validated_at: cover ? new Date().toISOString() : null,
        google_books_cover_checked_at: new Date().toISOString(),
        book_cover_provider: cover?.provider ?? null,
        book_cover_checked_at: new Date().toISOString(),
      },
    },
  );
}

async function resolveIsbnDbCover(
  isbn13: string,
  title: string,
  author: string,
  apiKey: string,
): Promise<ResolvedCover | null> {
  const response = await fetchIsbnDb<IsbnDbResponse>(
    `${ISBNDB_BASE}/book/${encodeURIComponent(isbn13)}`,
    apiKey,
  );
  const exact = response?.book ? await usableIsbnDbCover(response.book) : null;
  if (exact) return exact;

  const searchQuery = new URLSearchParams({
    page: "1",
    pageSize: "20",
    column: "title",
  });
  const search = await fetchIsbnDb<IsbnDbSearchResponse>(
    `${ISBNDB_BASE}/books/${encodeURIComponent(title)}?${searchQuery}`,
    apiKey,
  );
  const expectedTitle = normalizeIdentity(title);
  const expectedAuthor = normalizeIdentity(author);
  for (const book of search?.books ?? []) {
    if (
      normalizeIdentity(book.title ?? "") !== expectedTitle ||
      !normalizeIdentity(book.authors?.join(" ") ?? "").includes(expectedAuthor)
    ) {
      continue;
    }

    const cover = await usableIsbnDbCover(book);
    if (cover) return cover;
  }
  return null;
}

let lastIsbnDbRequestAt = 0;

async function fetchIsbnDb<T>(url: string, apiKey: string): Promise<T | null> {
  const elapsed = Date.now() - lastIsbnDbRequestAt;
  if (elapsed < ISBNDB_REQUEST_DELAY_MS) {
    await sleep(ISBNDB_REQUEST_DELAY_MS - elapsed);
  }
  lastIsbnDbRequestAt = Date.now();
  return fetchJson<T>(url, {
    headers: { Authorization: apiKey },
    retries: 0,
  });
}

async function usableIsbnDbCover(
  book: NonNullable<IsbnDbResponse["book"]>,
): Promise<ResolvedCover | null> {
  if (!book.image) return null;
  const image = await validateUsableCoverImage(book.image);
  if (!image) return null;
  return {
    url: book.image,
    volumeId: null,
    sourceIsbn13:
      typeof book.isbn13 === "string" && /^\d{13}$/.test(book.isbn13)
        ? book.isbn13
        : null,
    variant: "image",
    provider: "ISBNDB",
    ...image,
  };
}

function normalizeIdentity(value: string): string {
  return value
    .normalize("NFKD")
    .toLocaleLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

async function firstUsableGoogleBooksCover(
  response: GoogleBooksResponse,
  expected?: { title: string; author: string },
): Promise<ResolvedGoogleCover | null> {
  const normalizedTitle = expected ? normalizeIdentity(expected.title) : null;
  const normalizedAuthor = expected ? normalizeIdentity(expected.author) : null;
  for (const item of response.items ?? []) {
    const volumeInfo = item.volumeInfo;
    if (!volumeInfo?.imageLinks?.thumbnail) continue;
    if (
      expected &&
      (normalizeIdentity(volumeInfo.title ?? "") !== normalizedTitle ||
        !normalizeIdentity(volumeInfo.authors?.join(" ") ?? "").includes(normalizedAuthor ?? ""))
    ) {
      continue;
    }
    const sourceIsbn13 =
      volumeInfo.industryIdentifiers?.find(
        (identifier) =>
          identifier.type === "ISBN_13" && /^\d{13}$/.test(identifier.identifier ?? ""),
      )?.identifier ?? null;
    for (const candidate of googleBooksCoverCandidates(item)) {
      const image = await validateUsableCoverImage(candidate.url);
      if (!image) continue;
      return {
        url: candidate.url,
        volumeId: item.id ?? null,
        sourceIsbn13,
        variant: candidate.variant,
        provider: "GOOGLE_BOOKS",
        ...image,
      };
    }
  }
  return null;
}

async function validateUsableCoverImage(
  url: string,
): Promise<{ width: number; height: number } | null> {
  const response = await fetch(url, {
    headers: { "User-Agent": "AdaptleSeeder/0.1" },
  });
  const contentType = response.headers.get("content-type");
  if (!response.ok || !contentType?.startsWith("image/")) {
    return null;
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (
    bytes.byteLength < 20_000 ||
    KNOWN_PLACEHOLDER_HASHES.has(createHash("sha256").update(bytes).digest("hex"))
  ) {
    return null;
  }
  const image = sharp(bytes);
  const metadata = await image.metadata();
  if (
    !metadata.width ||
    !metadata.height ||
    metadata.width < 250 ||
    metadata.height / metadata.width < 1.25 ||
    metadata.height / metadata.width > 2.1
  ) {
    return null;
  }
  const stats = await image.resize(64, 96, { fit: "inside" }).stats();
  const channels = stats.channels.slice(0, 3);
  const allVeryLight = channels.every((channel) => channel.mean >= 240);
  const allLowContrast = channels.every((channel) => channel.stdev <= 28);
  if (allVeryLight || allLowContrast) return null;
  return { width: metadata.width, height: metadata.height };
}

async function readCoverOverrides(
  baseUrl: string,
  serviceKey: string,
): Promise<Map<string, CoverOverride>> {
  const rows =
    (await fetchJson<CoverOverride[]>(
      `${baseUrl}/rest/v1/google_books_cover_overrides?select=isbn13,volume_id&active=eq.true`,
      { headers: serviceHeaders(serviceKey) },
    )) ?? [];
  return new Map(rows.map((row) => [row.isbn13, row]));
}

function googleBooksError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const status = message.match(/HTTP (\d{3})/)?.[1];
  return status
    ? `Google Books request failed (${status})`
    : "Google Books request failed";
}

export function isQuotaError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("HTTP 429");
}

function isWithinNegativeCache(value: string | null | undefined): boolean {
  if (!value) return false;
  const checkedAt = Date.parse(value);
  return Number.isFinite(checkedAt) && Date.now() - checkedAt < NEGATIVE_CACHE_MS;
}
