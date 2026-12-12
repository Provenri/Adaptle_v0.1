import { requireEnv } from "../lib/env.js";
import { fetchJson, sleep } from "../lib/http.js";

const TMDB_BASE = "https://api.themoviedb.org/3";
const REQUEST_DELAY_MS = 150;

type PopularRow = {
  isbn13: string;
  tmdb_id: number | null;
  lead_actors: unknown;
  lead_characters: unknown;
};

type TmdbMovie = {
  credits?: {
    cast?: {
      name?: string;
      character?: string;
      order?: number;
      profile_path?: string | null;
    }[];
  };
};

export function extractPopularProfilePaths(
  movie: TmdbMovie,
  expectedActors: string[],
  expectedCharacters: string[],
): (string | null)[] | null {
  if (
    expectedActors.length !== 2 ||
    expectedCharacters.length !== expectedActors.length
  ) {
    return null;
  }

  const cast = [...(movie.credits?.cast ?? [])].sort(
    (a, b) => (a.order ?? 999) - (b.order ?? 999),
  );
  const matching = cast.filter((member) => {
    const character = cleanCharacterName(member.character ?? "");
    return Boolean(member.name && character);
  });
  const selected = matching.slice(0, 2);
  if (
    selected.length !== 2 ||
    selected.some(
      (member, index) =>
        member.name !== expectedActors[index] ||
        cleanCharacterName(member.character ?? "") !== expectedCharacters[index],
    )
  ) {
    return null;
  }

  return selected.map((member) =>
    typeof member.profile_path === "string" ? member.profile_path : null,
  );
}

export async function backfillPopularCastAvatars(options: {
  apply: boolean;
  limit?: number;
  isbn13?: string;
  isbn13s?: string[];
  catalogue?: boolean;
  libraries?: boolean;
}): Promise<void> {
  const baseUrl = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const apiKey = requireEnv("TMDB_API_KEY");
  const limit = Math.min(options.limit ?? 10, 500);
  const popular = options.isbn13
    ? await readCatalogRow(baseUrl, serviceKey, options.isbn13)
    : options.isbn13s
      ? await readCatalogRows(baseUrl, serviceKey, options.isbn13s)
      : options.catalogue
        ? await readPlayableCatalogueRows(baseUrl, serviceKey, limit)
        : options.libraries
          ? await readLibraryRows(baseUrl, serviceKey, limit)
          : await readPopularRows(baseUrl, serviceKey, limit);
  const rows = popular;

  const report = {
    requested: limit,
    matched: rows.length,
    updated: [] as string[],
    prepared: [] as { isbn13: string; profilePaths: (string | null)[] }[],
    missingProfiles: [] as string[],
    changedCredits: [] as string[],
    failed: [] as { isbn13: string; error: string }[],
    applied: options.apply,
  };

  for (const row of rows) {
    if (!row.tmdb_id) {
      report.failed.push({ isbn13: row.isbn13, error: "Missing TMDB ID" });
      continue;
    }
    try {
      const movie = await fetchJson<TmdbMovie>(
        tmdbUrl(apiKey, `/movie/${row.tmdb_id}?append_to_response=credits`),
        { headers: tmdbHeaders(apiKey) },
      );
      const actors = stringArray(row.lead_actors);
      const characters = stringArray(row.lead_characters);
      const paths = movie
        ? extractPopularProfilePaths(movie, actors, characters)
        : null;
      if (!paths) {
        report.changedCredits.push(row.isbn13);
        continue;
      }
      if (paths.every((path) => path === null)) {
        report.missingProfiles.push(row.isbn13);
        continue;
      }
      report.prepared.push({ isbn13: row.isbn13, profilePaths: paths });
      if (options.apply) {
        await fetchJson(
          `${baseUrl}/rest/v1/catalog_items?isbn13=eq.${encodeURIComponent(row.isbn13)}`,
          {
            method: "PATCH",
            headers: {
              apikey: serviceKey,
              Authorization: `Bearer ${serviceKey}`,
              "Content-Type": "application/json",
              Prefer: "return=minimal",
            },
            body: { lead_profile_paths: paths },
          },
        );
        report.updated.push(row.isbn13);
      }
    } catch (error) {
      report.failed.push({
        isbn13: row.isbn13,
        error: tmdbError(error),
      });
    }
    await sleep(REQUEST_DELAY_MS);
  }

  console.log(JSON.stringify(report, null, 2));
}

function cleanCharacterName(value: string): string {
  return value
    .replace(
      /\s*\((?:voice|uncredited|archive footage|singing voice)\)\s*/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

async function readPopularRows(
  baseUrl: string,
  serviceKey: string,
  limit: number,
): Promise<PopularRow[]> {
  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  };
  try {
    return (
      (await fetchJson<PopularRow[]>(`${baseUrl}/rest/v1/rpc/get_popular_books`, {
        method: "POST",
        headers,
        body: { p_period_days: null, p_limit: limit },
      })) ?? []
    );
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("HTTP 403")) {
      throw error;
    }
  }

  type SeedRow = {
    isbn13: string;
    catalog_items:
      | {
          tmdb_id: number | null;
          lead_actors: unknown;
          lead_characters: unknown;
        }
      | null;
  };
  const seeds =
    (await fetchJson<SeedRow[]>(
      `${baseUrl}/rest/v1/popular_seed_items?select=isbn13,catalog_items(tmdb_id,lead_actors,lead_characters)&active=eq.true&order=priority.asc&limit=20`,
      { headers },
    )) ?? [];
  return seeds
    .filter((row) => row.catalog_items?.tmdb_id)
    .slice(0, limit)
    .map((row) => ({
      isbn13: row.isbn13,
      tmdb_id: row.catalog_items?.tmdb_id ?? null,
      lead_actors: row.catalog_items?.lead_actors,
      lead_characters: row.catalog_items?.lead_characters,
    }));
}

async function readCatalogRow(
  baseUrl: string,
  serviceKey: string,
  isbn13: string,
): Promise<PopularRow[]> {
  return (
    (await fetchJson<PopularRow[]>(
      `${baseUrl}/rest/v1/catalog_items?select=isbn13,tmdb_id,lead_actors,lead_characters&isbn13=eq.${encodeURIComponent(isbn13)}`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
      },
    )) ?? []
  );
}

async function readCatalogRows(
  baseUrl: string,
  serviceKey: string,
  isbn13s: string[],
): Promise<PopularRow[]> {
  const isbnList = isbn13s
    .filter((isbn13) => /^\d{13}$/.test(isbn13))
    .map(encodeURIComponent)
    .join(",");
  if (!isbnList) return [];
  return (
    (await fetchJson<PopularRow[]>(
      `${baseUrl}/rest/v1/catalog_items?select=isbn13,tmdb_id,lead_actors,lead_characters&isbn13=in.(${isbnList})`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
      },
    )) ?? []
  );
}

async function readPlayableCatalogueRows(
  baseUrl: string,
  serviceKey: string,
  limit: number,
): Promise<PopularRow[]> {
  return (
    (await fetchJson<PopularRow[]>(
      `${baseUrl}/rest/v1/discoverable_adaptations?select=isbn13,tmdb_id,lead_actors,lead_characters,lead_profile_paths&lead_profile_paths=is.null&order=release_year.desc,book_title.asc&limit=${limit}`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
      },
    )) ?? []
  ).filter(
    (row) =>
      typeof row.tmdb_id === "number" &&
      stringArray(row.lead_actors).length === 2 &&
      stringArray(row.lead_characters).length === 2,
  );
}

async function readLibraryRows(
  baseUrl: string,
  serviceKey: string,
  limit: number,
): Promise<PopularRow[]> {
  type SavedRow = {
    isbn13: string;
    catalog_items: Omit<PopularRow, "isbn13"> | Omit<PopularRow, "isbn13">[] | null;
  };
  const rows =
    (await fetchJson<SavedRow[]>(
      `${baseUrl}/rest/v1/user_library?select=isbn13,catalog_items(tmdb_id,lead_actors,lead_characters)&limit=1000`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
      },
    )) ?? [];
  const byIsbn = new Map<string, PopularRow>();
  for (const row of rows) {
    const catalog = Array.isArray(row.catalog_items)
      ? row.catalog_items[0]
      : row.catalog_items;
    if (
      !catalog ||
      typeof catalog.tmdb_id !== "number" ||
      stringArray(catalog.lead_actors).length !== 2 ||
      stringArray(catalog.lead_characters).length !== 2
    ) {
      continue;
    }
    byIsbn.set(row.isbn13, { isbn13: row.isbn13, ...catalog });
  }
  return [...byIsbn.values()].slice(0, limit);
}

function tmdbHeaders(apiKey: string): Record<string, string> {
  return apiKey.startsWith("eyJ")
    ? { Authorization: `Bearer ${apiKey}` }
    : {};
}

function tmdbUrl(apiKey: string, path: string): string {
  if (apiKey.startsWith("eyJ")) return `${TMDB_BASE}${path}`;
  const separator = path.includes("?") ? "&" : "?";
  return `${TMDB_BASE}${path}${separator}api_key=${encodeURIComponent(apiKey)}`;
}

function tmdbError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const status = message.match(/^HTTP (\d{3})/)?.[1];
  return status ? `TMDB request failed (${status})` : "TMDB request failed";
}
