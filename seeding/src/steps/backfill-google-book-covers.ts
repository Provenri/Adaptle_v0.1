import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { optionalEnv, requireEnv } from "../lib/env.js";
import { fetchJson, sleep } from "../lib/http.js";
import { checkpointPath, writeCheckpoint } from "../lib/checkpoint.js";
import {
  createLlmClient,
  type LlmJsonClient,
} from "../lib/llm.js";
import {
  auditPreparedCover,
  coverAuditApproval,
  prepareCoverBytes,
  type BookCoverProvider,
  type CatalogCoverRow,
  type CoverAuditAssessment,
} from "./audit-book-covers.js";
import sharp from "sharp";
import { z } from "zod";

const GOOGLE_BOOKS_BASE = "https://www.googleapis.com/books/v1/volumes";
const ISBNDB_BASE = "https://api2.isbndb.com";
const OPEN_LIBRARY_BASE = "https://openlibrary.org";
const OPEN_LIBRARY_COVERS_BASE = "https://covers.openlibrary.org";
const HARDCOVER_API = "https://api.hardcover.app/v1/graphql";
const OPEN_LIBRARY_REQUEST_DELAY_MS = 1_000;
const OPEN_LIBRARY_MAX_COVER_CANDIDATES = 3;
const HARDCOVER_REQUEST_DELAY_MS = 1_050;
const REQUEST_DELAY_MS = 250;
const ISBNDB_REQUEST_DELAY_MS = 1_050;
const ISBNDB_BULK_SIZE = 100;
const NEGATIVE_CACHE_MS = 30 * 24 * 60 * 60 * 1_000;
const KNOWN_PLACEHOLDER_HASHES = new Set([
  "3efa8c43e5b4348f303a528c81adf435f0111ea752fe9f0f6241478b60987fa6",
  "9c9035f2aadd2a4dadd6aa77e221967465239f1895fe1a1392112d21b251b6f7",
]);

type CatalogBook = {
  isbn13: string;
  book_title: string;
  author: string;
  book_cover_url?: string | null;
  book_cover_storage_path?: string | null;
  google_books_cover_url?: string | null;
  google_books_cover_checked_at?: string | null;
  book_cover_provider?: BookCoverProvider | null;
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
    publisher?: string;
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
  publisher: string | null;
  imageBytes: Uint8Array;
};

type ResolvedCover = Omit<ResolvedGoogleCover, "provider" | "imageBytes"> & {
  provider: BookCoverProvider;
  storagePath?: string;
  contentHash?: string;
  byteSize?: number;
  imageBytes?: Uint8Array;
};

type RejectedCover = {
  isbn13: string;
  bookTitle: string;
  provider: BookCoverProvider;
  reason: string;
  audit: CoverAuditAssessment;
};

type CoverBackfillReport = {
  startedAt: string;
  completedAt: string;
  scope: string;
  matched: number;
  processed: number;
  targetCovers: number | null;
  targetApplied: number;
  targetReached: boolean;
  targetShortfallReason: string | null;
  updated: string[];
  prepared: {
    isbn13: string;
    cover: ResolvedCover;
    audit: CoverAuditAssessment;
  }[];
  rejected: RejectedCover[];
  blocked: { isbn13: string; bookTitle: string; reason: string }[];
  missing: string[];
  failed: { isbn13: string; bookTitle: string; error: string }[];
  quotaLimited: boolean;
  applied: boolean;
  auditModel: string | null;
};

type IsbnDbSearchResponse = {
  books?: IsbnDbBook[];
};

type IsbnDbBook = {
  isbn13?: string;
  title?: string;
  authors?: string[];
  image_original?: string;
  publisher?: string;
};

type IsbnDbBulkResponse = {
  data?: IsbnDbBook[];
};

type OpenLibraryEdition = {
  covers?: number[];
  isbn_13?: string[];
  publishers?: string[];
};

type OpenLibrarySearchResponse = {
  docs?: {
    title?: string;
    author_name?: string[];
    cover_i?: number;
    cover_edition_key?: string;
  }[];
};

const HardcoverImageSchema = z.object({
  id: z.union([z.number().int().positive(), z.string().regex(/^[1-9]\d*$/)]),
  url: z.string().nullable(),
});
const HardcoverResponseSchema = z.object({
  errors: z.array(z.unknown()).optional(),
  data: z
    .object({
      editions: z.array(
        z.object({
          id: z.number().int().positive(),
          isbn_13: z.string().nullable(),
          title: z.string().nullable(),
          subtitle: z.string().nullable(),
          publisher: z.object({ name: z.string().nullable() }).nullable(),
          image: HardcoverImageSchema.nullable(),
          images: z.array(HardcoverImageSchema),
          book: z.object({
            title: z.string(),
            contributions: z.array(
              z.object({ author: z.object({ name: z.string() }).nullable() }),
            ),
          }),
        }),
      ),
    })
    .optional(),
});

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

function normalizeAttribution(value: string | undefined): string | null {
  const normalized = value?.replace(/\s+/g, " ").trim();
  if (!normalized || /^(not avail|not available|unknown)$/i.test(normalized)) return null;
  return normalized;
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
  recentRelease?: boolean;
  isbnDbOnly?: boolean;
  openLibraryOnly?: boolean;
  openLibraryEditionIsbn?: string;
  refreshIsbnDbOriginals?: boolean;
  coverAuditClient?: LlmJsonClient;
  targetCovers?: number;
  reportName?: string;
}): Promise<void> {
  if (
    options.targetCovers !== undefined &&
    (!Number.isInteger(options.targetCovers) || options.targetCovers <= 0)
  ) {
    throw new Error("--target-covers must be a positive integer");
  }
  if (options.targetCovers !== undefined && !options.apply) {
    throw new Error("--target-covers requires --apply");
  }
  if (
    options.recentRelease &&
    (!options.catalogue || options.refresh || options.refreshIsbnDbOriginals)
  ) {
    throw new Error(
      "--recent-release requires --catalogue and cannot be combined with cover refresh",
    );
  }
  if (
    options.openLibraryEditionIsbn &&
    (!/^\d{13}$/.test(options.openLibraryEditionIsbn) ||
      !options.isbn13 ||
      !options.catalogue ||
      !options.refresh)
  ) {
    throw new Error(
      "--open-library-edition-isbn requires a valid ISBN-13 with --catalogue, --isbn, and --refresh-covers",
    );
  }
  if (
    (options.openLibraryOnly || options.openLibraryEditionIsbn) &&
    (options.isbnDbOnly ||
      options.refreshIsbnDbOriginals ||
      (options.refresh && !options.openLibraryEditionIsbn))
  ) {
    throw new Error(
      "Open Library-only cover selection cannot be combined with ISBNdb-only or an unscoped cover refresh",
    );
  }
  const openLibraryOnly =
    options.openLibraryOnly || Boolean(options.openLibraryEditionIsbn);
  const baseUrl = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const apiKey = openLibraryOnly ? "" : requireEnv("GOOGLE_BOOKS_API_KEY");
  const isbnDbApiKey = openLibraryOnly ? "" : requireEnv("ISBNDB_API_KEY");
  const hardcoverApiKey =
    options.isbnDbOnly || openLibraryOnly || options.refreshIsbnDbOriginals
      ? ""
      : optionalEnv("HARDCOVER_API_KEY", "").trim();
  if (
    !hardcoverApiKey &&
    !options.isbnDbOnly &&
    !openLibraryOnly &&
    !options.refreshIsbnDbOriginals
  ) {
    console.log(
      "Hardcover cover fallback skipped: HARDCOVER_API_KEY is not configured.",
    );
  }
  const missingOnly =
    options.isbnDbOnly ||
    (options.openLibraryOnly && !options.openLibraryEditionIsbn);
  const limit = Math.min(options.limit ?? 5_000, 50_000);
  const candidateRows = options.isbn13
    ? await readCatalogueRows(baseUrl, serviceKey, {
        isbn13: options.isbn13,
        limit,
        refresh:
          options.refresh ||
          missingOnly ||
          options.refreshIsbnDbOriginals,
        onlyMissing: missingOnly,
        provider: options.refreshIsbnDbOriginals ? "ISBNDB" : undefined,
        recentRelease: options.recentRelease,
      })
    : options.catalogue
      ? await readCatalogueRows(baseUrl, serviceKey, {
          limit,
          refresh:
            options.refresh ||
            missingOnly ||
            options.refreshIsbnDbOriginals,
          onlyMissing: missingOnly,
          provider: options.refreshIsbnDbOriginals ? "ISBNDB" : undefined,
          recentRelease: options.recentRelease,
        })
      : await readLibraryRows(
          baseUrl,
          serviceKey,
          limit,
          options.refresh ||
            missingOnly ||
            options.refreshIsbnDbOriginals,
          missingOnly,
          options.refreshIsbnDbOriginals ? "ISBNDB" : undefined,
        );
  const rows = missingOnly
    ? candidateRows.filter((row) => !(row.book_cover_url ?? row.google_books_cover_url))
    : candidateRows;
  const overrides = await readCoverOverrides(baseUrl, serviceKey);
  let googleQuotaLimited = false;
  let isbnDbQuotaLimited = Boolean(openLibraryOnly);
  let openLibraryQuotaLimited = false;
  let hardcoverQuotaLimited = false;
  const isbnDbExactBooks = new Map<string, IsbnDbBook>();
  if (rows.length > 0 && !openLibraryOnly) {
    try {
      const books = await bulkLookupIsbnDbBooks(
        rows.map((row) => row.isbn13),
        isbnDbApiKey,
      );
      for (const book of books) {
        if (book.isbn13) isbnDbExactBooks.set(book.isbn13, book);
      }
    } catch (error) {
      if (isQuotaError(error)) isbnDbQuotaLimited = true;
      else throw error;
    }
  }

  const startedAt = new Date().toISOString();
  let coverAuditClient = options.coverAuditClient;
  const report: CoverBackfillReport = {
    startedAt,
    completedAt: startedAt,
    scope: options.isbn13 ? "isbn" : options.catalogue ? "catalogue" : "libraries",
    matched: rows.length,
    processed: 0,
    targetCovers: options.targetCovers ?? null,
    targetApplied: 0,
    targetReached: options.targetCovers === undefined,
    targetShortfallReason: null,
    updated: [] as string[],
    prepared: [],
    rejected: [],
    blocked: [],
    missing: [] as string[],
    failed: [],
    quotaLimited: false,
    applied: options.apply,
    auditModel: coverAuditClient?.model ?? null,
  };

  for (const row of rows) {
    if (
      options.targetCovers !== undefined &&
      report.updated.length >= options.targetCovers
    ) {
      break;
    }
    const googleExhausted =
      googleQuotaLimited || options.isbnDbOnly || openLibraryOnly;
    const openLibraryExhausted = openLibraryQuotaLimited || options.isbnDbOnly;
    const hardcoverExhausted = !hardcoverApiKey || hardcoverQuotaLimited;
    if (
      isbnDbQuotaLimited &&
      googleExhausted &&
      openLibraryExhausted &&
      hardcoverExhausted
    ) break;
    report.processed++;
    try {
      let cover: ResolvedCover | null = null;
      let acceptedAudit: CoverAuditAssessment | null = null;
      let auditBlocked = false;
      let auditUnavailable = false;
      const auditedCandidateKeys = new Set<string>();
      let googleChecked = false;
      const override = overrides.get(row.isbn13);
      const auditCandidate = async (
        candidate: ResolvedCover,
      ): Promise<ResolvedCover | null> => {
        const candidateKey = `${candidate.provider}|${candidate.url}`;
        if (auditedCandidateKeys.has(candidateKey)) return null;
        auditedCandidateKeys.add(candidateKey);
        try {
          coverAuditClient ??= createLlmClient();
          report.auditModel ??= coverAuditClient.model;
          const outcome = await auditResolvedCover(
            coverAuditClient,
            row,
            candidate,
          );
          if (!outcome.approved) {
            auditBlocked = true;
            report.rejected.push({
              isbn13: row.isbn13,
              bookTitle: row.book_title,
              provider: candidate.provider,
              reason: outcome.reason,
              audit: outcome.assessment,
            });
            return null;
          }
          auditBlocked = false;
          acceptedAudit = outcome.assessment;
          return candidate;
        } catch (error) {
          auditBlocked = true;
          auditUnavailable = true;
          report.failed.push({
            isbn13: row.isbn13,
            bookTitle: row.book_title,
            error: seedCoverAuditError(error),
          });
          return null;
        }
      };
      if (!isbnDbQuotaLimited) {
        const exact = isbnDbExactBooks.get(row.isbn13);
        try {
          cover = exact
            ? await resolveIsbnDbOriginal(
                row.isbn13,
                exact,
                baseUrl,
                null,
                null,
              )
            : null;
          if (!cover) {
            cover = await searchIsbnDbOriginal(
              row.isbn13,
              row.book_title,
              row.author,
              isbnDbApiKey,
              baseUrl,
            );
          }
        } catch (error) {
          if (isQuotaError(error)) isbnDbQuotaLimited = true;
          else throw error;
        }
        if (cover) cover = await auditCandidate(cover);
      }
      const googleLookupAllowed =
        !options.isbnDbOnly &&
        !openLibraryOnly &&
        !auditUnavailable &&
        !googleQuotaLimited &&
        (options.refresh ||
          auditBlocked ||
          !isWithinNegativeCache(row.google_books_cover_checked_at));
      if (!cover && googleLookupAllowed && override) {
        googleChecked = true;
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
        if (cover) cover = await auditCandidate(cover);
      }
      if (
        !cover &&
        googleLookupAllowed &&
        !googleQuotaLimited &&
        !auditUnavailable
      ) {
        googleChecked = true;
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
        if (cover) cover = await auditCandidate(cover);
      }
      if (
        !cover &&
        googleLookupAllowed &&
        !googleQuotaLimited &&
        !auditUnavailable
      ) {
        googleChecked = true;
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
        if (cover) cover = await auditCandidate(cover);
      }
      if (
        !cover &&
        !options.isbnDbOnly &&
        !openLibraryQuotaLimited &&
        !auditUnavailable
      ) {
        try {
          for (const candidate of await resolveOpenLibraryCovers(
            row,
            baseUrl,
            options.openLibraryEditionIsbn,
          )) {
            cover = await auditCandidate(candidate);
            if (cover || auditUnavailable) break;
          }
        } catch (error) {
          if (isQuotaError(error)) openLibraryQuotaLimited = true;
          else throw error;
        }
      }
      if (!cover && hardcoverApiKey && !auditUnavailable) {
        if (hardcoverQuotaLimited) {
          report.failed.push({
            isbn13: row.isbn13,
            bookTitle: row.book_title,
            error: "Hardcover request failed (429)",
          });
          continue;
        }
        try {
          for (const candidate of await resolveHardcoverCovers(
            row,
            baseUrl,
            hardcoverApiKey,
          )) {
            cover = await auditCandidate(candidate);
            if (cover || auditUnavailable) break;
          }
        } catch (error) {
          if (!isQuotaError(error)) throw error;
          hardcoverQuotaLimited = true;
          report.failed.push({
            isbn13: row.isbn13,
            bookTitle: row.book_title,
            error: "Hardcover request failed (429)",
          });
          continue;
        }
      }
      if (!cover) {
        if (auditUnavailable) continue;
        if (auditBlocked) {
          report.blocked.push({
            isbn13: row.isbn13,
            bookTitle: row.book_title,
            reason:
              "No provider candidate passed the visual audit; existing cover preserved",
          });
          continue;
        }
        if (
          options.openLibraryEditionIsbn &&
          (row.book_cover_url ?? row.google_books_cover_url)
        ) {
          report.blocked.push({
            isbn13: row.isbn13,
            bookTitle: row.book_title,
            reason:
              "Selected Open Library edition has no usable cover; existing cover preserved",
          });
          continue;
        }
        report.missing.push(row.isbn13);
        if (options.apply) {
          await patchCatalogCover(
            baseUrl,
            serviceKey,
            row.isbn13,
            null,
            googleChecked,
          );
        }
        continue;
      }
      if (!acceptedAudit) {
        throw new Error("Approved cover is missing its visual audit");
      }
      report.prepared.push({
        isbn13: row.isbn13,
        cover: reportableCover(cover),
        audit: acceptedAudit,
      });
      if (options.apply) {
        if (cover.storagePath) {
          await uploadCachedCover(baseUrl, serviceKey, cover);
        }
        await patchCatalogCover(
          baseUrl,
          serviceKey,
          row.isbn13,
          cover,
          googleChecked,
        );
        if (
          row.book_cover_storage_path &&
          row.book_cover_storage_path !== cover.storagePath
        ) {
          await deleteSupabaseCover(
            baseUrl,
            serviceKey,
            row.book_cover_storage_path,
          );
        }
        report.updated.push(row.isbn13);
      }
    } catch (error) {
      report.failed.push({
        isbn13: row.isbn13,
        bookTitle: row.book_title,
        error: coverLookupError(error),
      });
    }
    await sleep(REQUEST_DELAY_MS);
  }
  report.quotaLimited =
    googleQuotaLimited ||
    openLibraryQuotaLimited ||
    hardcoverQuotaLimited ||
    (isbnDbQuotaLimited && !openLibraryOnly);
  report.targetApplied =
    options.targetCovers === undefined ? 0 : report.updated.length;
  report.targetReached =
    options.targetCovers === undefined ||
    report.updated.length >= options.targetCovers;
  if (
    options.targetCovers !== undefined &&
    !report.targetReached
  ) {
    report.targetShortfallReason =
      isbnDbQuotaLimited &&
      googleQuotaLimited &&
      openLibraryQuotaLimited &&
      (!hardcoverApiKey || hardcoverQuotaLimited)
        ? "All cover providers were quota-limited"
        : "Candidate scan exhausted before the target was reached";
  }
  report.completedAt = new Date().toISOString();
  const reportPaths = writeCoverSeedingReport(
    report,
    options.reportName ?? "book-cover-seeding-audit",
  );

  console.log(JSON.stringify({ ...report, reports: reportPaths }, null, 2));
}

export async function auditResolvedCover(
  client: LlmJsonClient,
  row: CatalogBook,
  cover: ResolvedCover,
): Promise<
  | { approved: true; assessment: CoverAuditAssessment }
  | { approved: false; assessment: CoverAuditAssessment; reason: string }
> {
  if (!cover.imageBytes) {
    throw new Error("Resolved cover is missing downloadable audit bytes");
  }
  const image = await prepareCoverBytes(cover.imageBytes);
  const auditRow: CatalogCoverRow = {
    isbn13: row.isbn13,
    book_title: row.book_title,
    author: row.author,
    book_cover_url: cover.url,
    book_cover_storage_path: cover.storagePath ?? null,
    book_cover_content_hash: cover.contentHash ?? image.contentHash,
    book_cover_provider: cover.provider,
    book_cover_publisher: cover.publisher,
    book_cover_source_variant: cover.variant,
    google_books_source_isbn13: cover.sourceIsbn13,
    book_cover_fetched_at: new Date().toISOString(),
  };
  const assessment = await auditPreparedCover(client, auditRow, image);
  const approval = coverAuditApproval(assessment);
  return approval.approved
    ? { approved: true, assessment }
    : { approved: false, assessment, reason: approval.reason };
}

function seedCoverAuditError(error: unknown): string {
  if (!(error instanceof Error)) return "Cover visual audit failed";
  if (error.message.startsWith("Cover audit returned invalid JSON:")) {
    return "Cover visual audit returned malformed output";
  }
  if (error.message.includes("LLM refused")) {
    return "Cover visual audit was refused by the model";
  }
  const status = error.message.match(/HTTP (\d{3})/)?.[1];
  if (status) return `Cover visual audit request failed (HTTP ${status})`;
  if (
    error.message.includes("LLM returned") ||
    error.message.includes("Failed after")
  ) {
    return "Cover visual audit request failed";
  }
  return "Cover visual audit failed";
}

function writeCoverSeedingReport(
  report: CoverBackfillReport,
  reportName: string,
): {
  json: string;
  human: string;
} {
  const json = writeCheckpoint(reportName, report);
  const human = checkpointPath(reportName).replace(
    /\.json$/,
    "-human.md",
  );
  const issues = [
    ...report.rejected.map((item) => [
      item.bookTitle,
      item.isbn13,
      item.provider,
      item.audit.classification,
      item.audit.confidence.toFixed(2),
      item.audit.review_priority,
      item.reason,
      item.audit.visual_evidence,
    ]),
    ...report.blocked.map((item) => [
      item.bookTitle,
      item.isbn13,
      "—",
      "blocked",
      "—",
      "high",
      item.reason,
      "No cover candidate passed the visual gate.",
    ]),
    ...report.failed.map((item) => [
      item.bookTitle,
      item.isbn13,
      "—",
      "failed",
      "—",
      "high",
      item.error,
      item.error,
    ]),
  ];
  const content = [
    "# Book cover seeding audit",
    "",
    `- Scope: ${report.scope}`,
    `- Model: ${report.auditModel ?? "not invoked"} (effort: low)`,
    `- Started: ${report.startedAt}`,
    `- Completed: ${report.completedAt}`,
    `- Matched: ${report.matched}`,
    `- Processed: ${report.processed}`,
    `- Applied target: ${report.targetCovers ?? "not set"}`,
    `- Applied toward target: ${report.targetApplied}`,
    `- Target reached: ${report.targetReached ? "yes" : "no"}`,
    ...(report.targetShortfallReason
      ? [`- Target shortfall: ${report.targetShortfallReason}`]
      : []),
    `- Prepared: ${report.prepared.length}`,
    `- Applied: ${report.updated.length}`,
    `- Rejected candidates: ${report.rejected.length}`,
    `- Blocked ISBNs: ${report.blocked.length}`,
    `- Other failures: ${report.failed.length}`,
    "",
    "| Book | ISBN-13 | Provider | Classification | Confidence | Review priority | Reason | Visual evidence / error |",
    "| --- | --- | --- | --- | ---: | --- | --- | --- |",
    ...issues.map(
      (row) => `| ${row.map(escapeSeedingReportCell).join(" | ")} |`,
    ),
    "",
  ].join("\n");
  writeFileSync(human, content, "utf8");
  return { json, human };
}

function escapeSeedingReportCell(value: string): string {
  return value.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
}

export async function backfillBookCoverPublishers(options: {
  apply: boolean;
  limit?: number;
  isbn13?: string;
}): Promise<void> {
  const baseUrl = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const googleApiKey = requireEnv("GOOGLE_BOOKS_API_KEY");
  const isbnDbApiKey = requireEnv("ISBNDB_API_KEY");
  const limit = Math.min(options.limit ?? 5_000, 50_000);
  const isbnFilter = options.isbn13
    ? `&isbn13=eq.${encodeURIComponent(options.isbn13)}`
    : "";
  const rows =
    (await fetchJson<{
      isbn13: string;
      book_cover_provider: BookCoverProvider | null;
      book_cover_storage_path: string | null;
      google_books_volume_id: string | null;
      google_books_source_isbn13: string | null;
    }[]>(
      `${baseUrl}/rest/v1/catalog_items?select=isbn13,book_cover_provider,book_cover_storage_path,google_books_volume_id,google_books_source_isbn13&book_cover_url=not.is.null&order=isbn13.asc&limit=${limit}${isbnFilter}`,
      { headers: serviceHeaders(serviceKey) },
    )) ?? [];
  const isbnDbRows = rows
    .map((row) => ({
      row,
      sourceIsbn: sourceIsbnFromStoragePath(row.book_cover_storage_path),
    }))
    .filter(
      (entry): entry is typeof entry & { sourceIsbn: string } =>
        entry.row.book_cover_provider === "ISBNDB" && Boolean(entry.sourceIsbn),
    );
  const publisherByIsbn = new Map<string, string>();
  for (const chunk of chunkIsbn13s(
    [...new Set(isbnDbRows.map((entry) => entry.sourceIsbn))],
  )) {
    const books = await fetchIsbnDb<IsbnDbBulkResponse>(
      `${ISBNDB_BASE}/books`,
      isbnDbApiKey,
      { method: "POST", body: { isbns: chunk } },
    );
    for (const book of books?.data ?? []) {
      const publisher = normalizeAttribution(book.publisher);
      if (book.isbn13 && publisher) publisherByIsbn.set(book.isbn13, publisher);
    }
  }

  const report = {
    matched: rows.length,
    prepared: [] as { isbn13: string; publisher: string }[],
    missing: [] as string[],
    updated: [] as string[],
    failed: [] as { isbn13: string; error: string }[],
    applied: options.apply,
  };
  for (const row of rows) {
    // Edition publishers are verified when their covers are selected.
    if (
      row.book_cover_provider === "OPEN_LIBRARY" ||
      row.book_cover_provider === "HARDCOVER"
    ) continue;
    try {
      let publisher: string | null = null;
      if (row.book_cover_provider === "ISBNDB") {
        const sourceIsbn = sourceIsbnFromStoragePath(row.book_cover_storage_path);
        publisher = sourceIsbn ? publisherByIsbn.get(sourceIsbn) ?? null : null;
      } else if (
        row.book_cover_provider === "GOOGLE_BOOKS" &&
        row.google_books_volume_id
      ) {
        const volume = await fetchJson<GoogleBooksItem>(
          `https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(row.google_books_volume_id)}?key=${encodeURIComponent(googleApiKey)}`,
          { retries: 0 },
        );
        publisher = normalizeAttribution(volume?.volumeInfo?.publisher);
      }
      if (!publisher) {
        report.missing.push(row.isbn13);
        if (options.apply) {
          await fetchJson(
            `${baseUrl}/rest/v1/catalog_items?isbn13=eq.${encodeURIComponent(row.isbn13)}`,
            {
              method: "PATCH",
              headers: {
                ...serviceHeaders(serviceKey),
                "Content-Type": "application/json",
                Prefer: "return=minimal",
              },
              body: { book_cover_publisher: null },
            },
          );
        }
        continue;
      }
      report.prepared.push({ isbn13: row.isbn13, publisher });
      if (options.apply) {
        await fetchJson(
          `${baseUrl}/rest/v1/catalog_items?isbn13=eq.${encodeURIComponent(row.isbn13)}`,
          {
            method: "PATCH",
            headers: {
              ...serviceHeaders(serviceKey),
              "Content-Type": "application/json",
              Prefer: "return=minimal",
            },
            body: { book_cover_publisher: publisher },
          },
        );
        report.updated.push(row.isbn13);
      }
    } catch (error) {
      report.failed.push({
        isbn13: row.isbn13,
        error: coverLookupError(error),
      });
    }
  }
  console.log(JSON.stringify(report, null, 2));
}

function sourceIsbnFromStoragePath(path: string | null): string | null {
  const match = path?.match(/\/([0-9]{13})-[0-9a-f]{16}\.webp$/);
  return match?.[1] ?? null;
}

async function readCatalogueRows(
  baseUrl: string,
  serviceKey: string,
  options: {
    limit: number;
    isbn13?: string;
    refresh?: boolean;
    onlyMissing?: boolean;
    provider?: "ISBNDB";
    recentRelease?: boolean;
  },
): Promise<CatalogBook[]> {
  const selection = catalogueCoverSelection(options);
  const rows =
    (await fetchJson<CatalogBook[]>(
      `${baseUrl}/rest/v1/catalog_items?select=isbn13,book_title,author,book_cover_url,book_cover_storage_path,google_books_cover_url,google_books_cover_checked_at,book_cover_provider&${selection.order}&limit=${options.limit}${selection.filter}`,
      { headers: serviceHeaders(serviceKey) },
    )) ?? [];
  return rows;
}

export function catalogueCoverSelection(options: {
  isbn13?: string;
  refresh?: boolean;
  onlyMissing?: boolean;
  provider?: "ISBNDB";
  recentRelease?: boolean;
}): { filter: string; order: string } {
  const filter = options.isbn13
    ? `&isbn13=eq.${encodeURIComponent(options.isbn13)}`
    : options.provider
      ? "&book_cover_provider=eq.ISBNDB"
    : options.recentRelease
      ? "&and=(book_cover_url.is.null,google_books_cover_url.is.null)"
    : options.onlyMissing
      ? "&book_cover_url=is.null"
      : options.refresh
      ? ""
      : "&book_cover_url=is.null";
  const order = options.recentRelease
    ? "order=release_year.desc.nullslast,created_at.desc,isbn13.asc"
    : "order=created_at.desc,isbn13.asc";
  return { filter, order };
}

async function readLibraryRows(
  baseUrl: string,
  serviceKey: string,
  limit: number,
  refresh = false,
  onlyMissing = false,
  provider?: "ISBNDB",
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
        `${baseUrl}/rest/v1/user_library?select=isbn13,catalog_items(book_title,author,book_cover_url,book_cover_storage_path,google_books_cover_url,google_books_cover_checked_at,book_cover_provider)&order=isbn13.asc&limit=${pageSize}&offset=${offset}`,
        { headers: serviceHeaders(serviceKey) },
      )) ?? [];
    for (const row of rows) {
      const catalog = Array.isArray(row.catalog_items)
        ? row.catalog_items[0]
        : row.catalog_items;
      if (
        !catalog ||
        (provider && catalog.book_cover_provider !== provider) ||
        (onlyMissing &&
          Boolean(catalog.book_cover_url ?? catalog.google_books_cover_url)) ||
        (!refresh &&
          Boolean(catalog.book_cover_url ?? catalog.google_books_cover_url))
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
  return { apikey: serviceKey };
}

async function patchCatalogCover(
  baseUrl: string,
  serviceKey: string,
  isbn13: string,
  cover: ResolvedCover | null,
  googleChecked: boolean,
): Promise<void> {
  const body: Record<string, unknown> = {
    book_cover_url: cover?.url ?? null,
    book_cover_storage_path: cover?.storagePath ?? null,
    book_cover_content_hash: cover?.contentHash ?? null,
    book_cover_byte_size: cover?.byteSize ?? null,
    book_cover_width: cover?.width ?? null,
    book_cover_height: cover?.height ?? null,
    book_cover_source_variant: cover?.variant ?? null,
    book_cover_fetched_at: cover ? new Date().toISOString() : null,
    google_books_cover_url:
      cover?.provider === "GOOGLE_BOOKS" ? cover.url : null,
    google_books_volume_id:
      cover?.provider === "GOOGLE_BOOKS" ? cover.volumeId : null,
    google_books_source_isbn13:
      cover?.provider === "GOOGLE_BOOKS" ? cover.sourceIsbn13 : null,
    google_books_cover_variant:
      cover?.provider === "GOOGLE_BOOKS" ? cover.variant : null,
    google_books_cover_width:
      cover?.provider === "GOOGLE_BOOKS" ? cover.width : null,
    google_books_cover_height:
      cover?.provider === "GOOGLE_BOOKS" ? cover.height : null,
    google_books_cover_validated_at:
      cover?.provider === "GOOGLE_BOOKS" ? new Date().toISOString() : null,
    book_cover_provider: cover?.provider ?? null,
    book_cover_publisher: cover?.publisher ?? null,
    book_cover_checked_at: new Date().toISOString(),
  };
  if (googleChecked) body.google_books_cover_checked_at = new Date().toISOString();
  await fetchJson(
    `${baseUrl}/rest/v1/catalog_items?isbn13=eq.${encodeURIComponent(isbn13)}`,
    {
      method: "PATCH",
      headers: {
        ...serviceHeaders(serviceKey),
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body,
    },
  );
}

async function searchIsbnDbOriginal(
  isbn13: string,
  title: string,
  author: string,
  apiKey: string,
  baseUrl: string,
): Promise<ResolvedCover | null> {
  const searchQuery = new URLSearchParams({
    page: "1",
    pageSize: "100",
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

    const cover = await resolveIsbnDbOriginal(
      isbn13,
      book,
      baseUrl,
      title,
      author,
    );
    if (cover) return cover;
  }
  return null;
}

let lastIsbnDbRequestAt = 0;
let isbnDbRetryAt = 0;

async function fetchIsbnDb<T>(
  url: string,
  apiKey: string,
  options: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<T | null> {
  const waitUntil = Math.max(
    lastIsbnDbRequestAt + ISBNDB_REQUEST_DELAY_MS,
    isbnDbRetryAt,
  );
  const elapsed = waitUntil - Date.now();
  if (elapsed > 0) await sleep(elapsed);
  lastIsbnDbRequestAt = Date.now();
  const response = await fetch(url, {
    method: options.method ?? "GET",
    headers: {
      Authorization: apiKey,
      Accept: "application/json",
      ...(options.body !== undefined
        ? { "Content-Type": "application/json" }
        : {}),
    },
    body:
      options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ISBNdb`);
  }
  const waitSeconds = Number(
    response.headers.get("ratelimit")?.match(/;t=(\d+)/)?.[1] ?? 0,
  );
  if (Number.isFinite(waitSeconds) && waitSeconds > 0) {
    isbnDbRetryAt = Date.now() + waitSeconds * 1_000;
  }
  const text = await response.text();
  return text ? (JSON.parse(text) as T) : null;
}

async function bulkLookupIsbnDbBooks(
  isbn13s: string[],
  apiKey: string,
): Promise<IsbnDbBook[]> {
  const books: IsbnDbBook[] = [];
  for (const isbns of chunkIsbn13s(isbn13s)) {
    const response = await fetchIsbnDb<IsbnDbBulkResponse>(
      `${ISBNDB_BASE}/books`,
      apiKey,
      { method: "POST", body: { isbns } },
    );
    books.push(...(response?.data ?? []));
  }
  return books;
}

export function chunkIsbn13s(isbn13s: string[]): string[][] {
  const chunks: string[][] = [];
  for (let offset = 0; offset < isbn13s.length; offset += ISBNDB_BULK_SIZE) {
    chunks.push(isbn13s.slice(offset, offset + ISBNDB_BULK_SIZE));
  }
  return chunks;
}

async function resolveIsbnDbOriginal(
  catalogueIsbn13: string,
  book: IsbnDbBook,
  baseUrl: string,
  expectedTitle: string | null = null,
  expectedAuthor: string | null = null,
): Promise<ResolvedCover | null> {
  if (
    !book.image_original ||
    (expectedTitle !== null &&
      normalizeIdentity(book.title ?? "") !== normalizeIdentity(expectedTitle)) ||
    (expectedAuthor !== null &&
      !normalizeIdentity(book.authors?.join(" ") ?? "").includes(
        normalizeIdentity(expectedAuthor),
      ))
  ) {
    return null;
  }
  const image = await downloadAndOptimizeOriginal(book.image_original);
  if (!image) return null;
  const sourceIsbn13 =
    typeof book.isbn13 === "string" && /^\d{13}$/.test(book.isbn13)
      ? book.isbn13
      : catalogueIsbn13;
  const storagePath =
    `${catalogueIsbn13}/${sourceIsbn13}-${image.contentHash.slice(0, 16)}.webp`;
  return {
    url: `${baseUrl}/storage/v1/object/public/book-covers/${encodeObjectPath(storagePath)}`,
    volumeId: null,
    sourceIsbn13,
    variant: "image_original",
    provider: "ISBNDB",
    publisher: normalizeAttribution(book.publisher),
    width: image.width,
    height: image.height,
    storagePath,
    contentHash: image.contentHash,
    byteSize: image.byteSize,
    imageBytes: image.bytes,
  };
}

/**
 * Publisher attribution must describe the edition whose cover is shown, so it
 * is only taken from an edition record that lists that cover ID.
 */
export function openLibraryEditionPublisher(
  edition: OpenLibraryEdition | null | undefined,
): string | null {
  return edition ? normalizeAttribution(edition.publishers?.[0]) : null;
}

let lastOpenLibraryRequestAt = 0;

async function fetchOpenLibraryJson<T>(url: string): Promise<T | null> {
  const wait = lastOpenLibraryRequestAt + OPEN_LIBRARY_REQUEST_DELAY_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastOpenLibraryRequestAt = Date.now();
  return fetchJson<T>(url, { allow404: true, retries: 1 });
}

/**
 * Resolves Open Library covers by numeric cover ID: first from the exact ISBN
 * edition, then from a matching title/author search. Cover-ID image requests
 * avoid Open Library's per-IP ISBN cover lookup limit.
 */
export async function resolveOpenLibraryCovers(
  row: Pick<CatalogBook, "isbn13" | "book_title" | "author">,
  baseUrl: string,
  sourceIsbn13?: string,
): Promise<ResolvedCover[]> {
  const editionIsbn13 = sourceIsbn13 ?? row.isbn13;
  const candidates: {
    coverId: number;
    publisher: string | null;
    sourceIsbn13: string | null;
  }[] = [];
  const edition = await fetchOpenLibraryJson<OpenLibraryEdition>(
    `${OPEN_LIBRARY_BASE}/isbn/${encodeURIComponent(editionIsbn13)}.json`,
  );
  const exactEditionMatches =
    !sourceIsbn13 || edition?.isbn_13?.includes(sourceIsbn13);
  for (const coverId of exactEditionMatches ? (edition?.covers ?? []) : []) {
    if (Number.isInteger(coverId) && coverId > 0) {
      candidates.push({
        coverId,
        publisher: openLibraryEditionPublisher(edition),
        sourceIsbn13: editionIsbn13,
      });
    }
  }
  if (candidates.length === 0 && !sourceIsbn13) {
    const query = new URLSearchParams({
      title: row.book_title,
      author: row.author,
      fields: "title,author_name,cover_i,cover_edition_key",
      limit: "10",
    });
    const search = await fetchOpenLibraryJson<OpenLibrarySearchResponse>(
      `${OPEN_LIBRARY_BASE}/search.json?${query}`,
    );
    const expectedTitle = normalizeIdentity(row.book_title);
    const expectedAuthor = normalizeIdentity(row.author);
    for (const doc of search?.docs ?? []) {
      if (
        !doc.cover_i ||
        doc.cover_i <= 0 ||
        normalizeIdentity(doc.title ?? "") !== expectedTitle ||
        !normalizeIdentity(doc.author_name?.join(" ") ?? "").includes(expectedAuthor) ||
        candidates.some((candidate) => candidate.coverId === doc.cover_i)
      ) {
        continue;
      }
      const coverEdition = doc.cover_edition_key
        ? await fetchOpenLibraryJson<OpenLibraryEdition>(
            `${OPEN_LIBRARY_BASE}/books/${encodeURIComponent(doc.cover_edition_key)}.json`,
          )
        : null;
      const verifiedEdition = coverEdition?.covers?.includes(doc.cover_i)
        ? coverEdition
        : null;
      candidates.push({
        coverId: doc.cover_i,
        publisher: openLibraryEditionPublisher(verifiedEdition),
        sourceIsbn13:
          verifiedEdition?.isbn_13?.find((isbn) => /^\d{13}$/.test(isbn)) ?? null,
      });
      if (candidates.length >= OPEN_LIBRARY_MAX_COVER_CANDIDATES) break;
    }
  }

  const covers: ResolvedCover[] = [];
  for (const candidate of candidates.slice(0, OPEN_LIBRARY_MAX_COVER_CANDIDATES)) {
    const image = await downloadAndOptimizeOriginal(
      `${OPEN_LIBRARY_COVERS_BASE}/b/id/${candidate.coverId}-L.jpg?default=false`,
    );
    if (!image) continue;
    const storagePath =
      `${row.isbn13}/openlibrary-${candidate.coverId}-${image.contentHash.slice(0, 16)}.webp`;
    covers.push({
      url: `${baseUrl}/storage/v1/object/public/book-covers/${encodeObjectPath(storagePath)}`,
      volumeId: null,
      sourceIsbn13: candidate.sourceIsbn13,
      variant: `cover_id:${candidate.coverId}`,
      provider: "OPEN_LIBRARY",
      publisher: candidate.publisher,
      width: image.width,
      height: image.height,
      storagePath,
      contentHash: image.contentHash,
      byteSize: image.byteSize,
      imageBytes: image.bytes,
    });
  }
  return covers;
}

let lastHardcoverRequestAt = 0;

export async function resolveHardcoverCovers(
  row: Pick<CatalogBook, "isbn13" | "book_title" | "author">,
  baseUrl: string,
  apiKey: string,
): Promise<ResolvedCover[]> {
  const wait = lastHardcoverRequestAt + HARDCOVER_REQUEST_DELAY_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastHardcoverRequestAt = Date.now();
  const response = await fetchJson<unknown>(HARDCOVER_API, {
    method: "POST",
    headers: {
      Authorization: apiKey.startsWith("Bearer ") ? apiKey : `Bearer ${apiKey}`,
    },
    body: {
      query: `query CoverByIsbn($isbn: String!) {
        editions(where: {isbn_13: {_eq: $isbn}}, limit: 10) {
          id isbn_13 title subtitle publisher { name }
          image { id url } images { id url }
          book { title contributions { author { name } } }
        }
      }`,
      variables: { isbn: row.isbn13 },
    },
    retries: 0,
  });
  const parsed = HardcoverResponseSchema.safeParse(response);
  if (!parsed.success || parsed.data.errors?.length || !parsed.data.data) {
    throw new Error("Hardcover GraphQL request failed");
  }

  const expectedTitle = normalizeIdentity(row.book_title);
  const expectedAuthor = normalizeIdentity(row.author);
  const seen = new Set<string>();
  const covers: ResolvedCover[] = [];
  let missingImage = false;
  for (const edition of parsed.data.data.editions) {
    const titles = [
      edition.book.title,
      edition.title ?? "",
      [edition.title, edition.subtitle].filter(Boolean).join(" "),
    ];
    const authors = edition.book.contributions
      .map((contribution) => contribution.author?.name ?? "")
      .join(" ");
    if (
      edition.isbn_13 !== row.isbn13 ||
      !expectedTitle ||
      !expectedAuthor ||
      !titles.some((title) => normalizeIdentity(title) === expectedTitle) ||
      !normalizeIdentity(authors).includes(expectedAuthor)
    ) {
      continue;
    }
    for (const image of [edition.image, ...edition.images]) {
      if (!image?.url || seen.has(image.url)) continue;
      seen.add(image.url);
      if (!URL.canParse(image.url)) {
        throw new Error("Hardcover image URL is invalid");
      }
      const url = new URL(image.url);
      if (
        url.protocol !== "https:" ||
        url.hostname !== "assets.hardcover.app"
      ) {
        throw new Error("Hardcover image URL is not an approved HTTPS host");
      }
      let imageResponse: Response;
      try {
        imageResponse = await fetch(url, {
          headers: { "User-Agent": "AdaptleSeeder/0.1" },
          redirect: "error",
        });
      } catch (error) {
        throw new Error("Hardcover image request failed", { cause: error });
      }
      if (imageResponse.status === 404) {
        missingImage = true;
        continue;
      }
      if (!imageResponse.ok) {
        throw new Error(
          `Hardcover image request failed (HTTP ${imageResponse.status})`,
        );
      }
      if (!imageResponse.headers.get("content-type")?.startsWith("image/")) {
        continue;
      }
      const contentLength = Number(imageResponse.headers.get("content-length"));
      if (contentLength > 10 * 1024 * 1024) continue;
      const bytes = new Uint8Array(await imageResponse.arrayBuffer());
      const optimized = await optimizeCoverBytes(bytes);
      if (!optimized) continue;
      const storagePath =
        `${row.isbn13}/hardcover-${edition.id}-${optimized.contentHash.slice(0, 16)}.webp`;
      covers.push({
        url: `${baseUrl}/storage/v1/object/public/book-covers/${encodeObjectPath(storagePath)}`,
        volumeId: null,
        sourceIsbn13: row.isbn13,
        variant: `edition_id:${edition.id}:image_id:${image.id}`,
        provider: "HARDCOVER",
        publisher: normalizeAttribution(edition.publisher?.name ?? undefined),
        width: optimized.width,
        height: optimized.height,
        storagePath,
        contentHash: optimized.contentHash,
        byteSize: optimized.byteSize,
        imageBytes: optimized.bytes,
      });
      if (covers.length >= 3) return covers;
    }
  }
  if (!covers.length && missingImage) {
    throw new Error("Hardcover image request failed (HTTP 404)");
  }
  return covers;
}

async function downloadAndOptimizeOriginal(
  signedUrl: string,
): Promise<{
  bytes: Uint8Array;
  contentHash: string;
  byteSize: number;
  width: number;
  height: number;
} | null> {
  try {
    const response = await fetch(signedUrl, {
      headers: { "User-Agent": "AdaptleSeeder/0.1" },
    });
    const contentType = response.headers.get("content-type");
    if (!response.ok || !contentType?.startsWith("image/")) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return await optimizeCoverBytes(bytes);
  } catch {
    return null;
  }
}

async function optimizeCoverBytes(bytes: Uint8Array): Promise<{
  bytes: Uint8Array;
  contentHash: string;
  byteSize: number;
  width: number;
  height: number;
} | null> {
  if (bytes.byteLength > 10 * 1024 * 1024) return null;
  const original = sharp(bytes);
  const metadata = await original.metadata();
  if (
    !metadata.width ||
    !metadata.height ||
    metadata.width < 250 ||
    metadata.height / metadata.width < 1.25 ||
    metadata.height / metadata.width > 2.1
  ) {
    return null;
  }
  const stats = await original.resize(64, 96, { fit: "inside" }).stats();
  const channels = stats.channels.slice(0, 3);
  if (
    channels.every((channel) => channel.mean >= 240) ||
    channels.every((channel) => channel.stdev <= 28)
  ) {
    return null;
  }
  const optimized = await sharp(bytes)
    .rotate()
    .resize(600, 900, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
  const output = await sharp(optimized).metadata();
  if (!output.width || !output.height || optimized.byteLength > 1024 * 1024) {
    return null;
  }
  return {
    bytes: optimized,
    contentHash: createHash("sha256").update(optimized).digest("hex"),
    byteSize: optimized.byteLength,
    width: output.width,
    height: output.height,
  };
}

function encodeObjectPath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

export function reportableCover(cover: ResolvedCover): ResolvedCover {
  const { imageBytes: _imageBytes, ...report } = cover;
  return report;
}

async function uploadCachedCover(
  baseUrl: string,
  serviceKey: string,
  cover: ResolvedCover,
): Promise<void> {
  if (!cover.storagePath || !cover.imageBytes) {
    throw new Error("Cached cover is missing upload data");
  }
  const existing = await fetch(cover.url, { method: "HEAD" });
  if (existing.ok) return;
  const response = await fetch(
    `${baseUrl}/storage/v1/object/book-covers/${encodeObjectPath(cover.storagePath)}`,
    {
      method: "PUT",
      headers: {
        apikey: serviceKey,
        "Content-Type": "image/webp",
        "x-upsert": "false",
        "cache-control": "public, max-age=31536000, immutable",
      },
      body: cover.imageBytes,
    },
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Supabase cover upload failed (${response.status}): ${detail.slice(0, 200)}`,
    );
  }
}

async function deleteSupabaseCover(
  baseUrl: string,
  serviceKey: string,
  path: string,
): Promise<void> {
  const response = await fetch(
    `${baseUrl}/storage/v1/object/book-covers/${encodeObjectPath(path)}`,
    {
      method: "DELETE",
      headers: {
        apikey: serviceKey,
      },
    },
  );
  if (!response.ok && response.status !== 404) {
    throw new Error(`Supabase cover cleanup failed (${response.status})`);
  }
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
        publisher: normalizeAttribution(volumeInfo.publisher),
        ...image,
      };
    }
  }
  return null;
}

async function validateUsableCoverImage(
  url: string,
): Promise<{ width: number; height: number; imageBytes: Uint8Array } | null> {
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
  return { width: metadata.width, height: metadata.height, imageBytes: bytes };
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

function coverLookupError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const status = message.match(/HTTP (\d{3})/)?.[1];
  if (message.includes("Hardcover") || message.includes("hardcover.app")) {
    return status ? `Hardcover request failed (${status})` : "Hardcover request failed";
  }
  if (message.includes("ISBNdb")) {
    return status ? `ISBNdb request failed (${status})` : "ISBNdb request failed";
  }
  if (message.includes("openlibrary.org")) {
    return status ? `Open Library request failed (${status})` : "Open Library request failed";
  }
  if (message.includes("Google") || message.includes("googleapis")) {
    return status ? `Google Books request failed (${status})` : "Google Books request failed";
  }
  return "Cover processing failed";
}

export function isQuotaError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("HTTP 429");
}

function isWithinNegativeCache(value: string | null | undefined): boolean {
  if (!value) return false;
  const checkedAt = Date.parse(value);
  return Number.isFinite(checkedAt) && Date.now() - checkedAt < NEGATIVE_CACHE_MS;
}
