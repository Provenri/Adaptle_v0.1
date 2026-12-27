import { existsSync, readFileSync } from "node:fs";

import { z } from "zod";

import { checkpointPath, writeCheckpoint } from "../lib/checkpoint.js";
import { mapConcurrent } from "../lib/concurrency.js";
import { requireEnv } from "../lib/env.js";
import { fetchJson, sleep } from "../lib/http.js";
import { createLlmClient, type LlmJsonClient } from "../lib/llm.js";
import {
  ADAPTATION_ARCHETYPES,
  DIFFERENCE_CATEGORIES,
  RECOMMENDED_ORDERS,
  AdaptationComparisonSchema,
  type AdaptationComparison,
} from "../types.js";

const LLM_CONCURRENCY = 4;
const SOURCE_DELAY_MS = 300;
const BANNED_CLICHES = [
  "internal monologue",
  "deeper character development",
  "faster pacing",
  "visual spectacle",
  "imagination",
] as const;
const SPOILER_PATTERNS = [
  /\bthe (ending|finale)\b/i,
  /\b(who|what) (?:really )?dies\b/i,
  /\breveals? that\b/i,
  /\bsecretly (?:kills|is|was|does)\b/i,
  /\bturns out\b/i,
  /\bin the end\b/i,
] as const;
const BANNED_VERDICTS = [
  "better than the book",
  "better than the movie",
  "definitive version",
  "superior to",
] as const;
const BANNED_COMPLEX_TERMS = [
  "diverge",
  "divergence",
  "narrative scope",
  "structural",
  "reframed",
  "reframes",
  "thematically",
  "source material",
  "supplied source",
  "available source",
  "available excerpt",
  "excerpts",
  "excerpt",
  "film summary",
  "book summary",
  "source description",
  "not confirmed",
  "unverified",
  "tentative",
  "cautious comparison",
] as const;
const SOURCE_META_TERMS = [
  "source",
  "source material",
  "synopsis",
  "summary",
  "excerpt",
  "description",
  "described as",
] as const;
const BANNED_EDITORIAL_STYLE = [
  "framing",
  "framed as",
  "frames its",
  "presents the story",
  "presents its story",
  "centers on",
] as const;

function wordCount(value: string): number {
  return value.trim().split(/\s+/).filter(Boolean).length;
}

export const COMPARISON_SYSTEM_PROMPT =
  "You are an editorial expert on book-to-screen adaptation differences. " +
  "Write original, factual, spoiler-aware comparisons in neutral language. " +
  "Never copy publisher blurbs or film synopses, invent differences, or name outcomes, " +
  "deaths, twists, or endings. Prefer uncertainty or decline to classify when evidence is weak.";

export const DIFFERENCE_SYSTEM_PROMPT =
  "You are an editorial expert on book-to-screen adaptation differences. " +
  "Write original, concrete, factual, spoiler-free differences in neutral language. " +
  "Never copy source prose, invent a change, reveal an outcome, or mention an ending.";

export function buildComparisonPrompt(input: {
  bookTitle: string;
  author: string;
  movieTitle: string;
  releaseYear: number | null;
  bookSynopsis: string;
  movieSynopsis: string;
  bookSource: string;
}, includeDifferences = true): string {
  return `Compare the book "${input.bookTitle}" by ${input.author} with its screen adaptation "${input.movieTitle}"${
    input.releaseYear ? ` (${input.releaseYear})` : ""
  }.

Use these source excerpts as the factual basis for the comparison:

BOOK SOURCE (${input.bookSource}):
"""${input.bookSynopsis}"""

MOVIE SOURCE (TMDB):
"""${input.movieSynopsis}"""

Choose exactly one adaptation archetype:
- TWIST_TRAP: one medium can substantially spoil the other
- GLOW_UP: the adaptation meaningfully streamlines or reworks the source
- REMIX: premise or identity is shared, but plot, structure, or conclusion is substantially different
- LORE_ICEBERG: the screen version helps orient viewers before dense world-building
- FAITHFUL_CONDENSED: the central story remains faithful while subplots or material are removed
- VIBE_SHIFT: similar story material receives a different tone, genre, or message

Then write:
- badge_label: a short neutral label, at most 40 characters
- recommended_order: BOOK_FIRST, MOVIE_FIRST, or EITHER
- read_first_if: a story-specific reason of at most 150 characters
- read_first_if: a plain-language reason of 6-18 words and at most 150 characters
- watch_first_if: a plain-language reason of 6-18 words and at most 150 characters
- one_line_verdict: a plain-language comparison of 6-16 words and at most 120 characters${
    includeDifferences
      ? "\n- specific_differences: up to 3 concrete differences, each with a fixed category and one short sentence"
      : ""
  }

STRICT RULES:
- Never use: "internal monologue", "deeper character development", "faster pacing", "visual spectacle", or "imagination"
- Do not state that one medium is objectively better
- Do not reveal outcomes, deaths, twists, secret identities, or endings
- Explain this adaptation's actual structural, tonal, or thematic differences
- Write for an ordinary reader: short sentences, common words, and one clear idea per field
- Avoid academic, industry, or reviewer language such as "narrative," "thematically," "reframed," and "structural"
- Prefer direct wording such as "The book..." and "The film..."
- Ground every factual claim in the supplied source excerpts; do not rely on uncited prior knowledge
${
    includeDifferences
      ? `- A specific difference must name a concrete change in ${"`"}category${"`"} detail, such as a combined character, changed location, omitted subplot, shortened timeline, or shifted tone`
      : "- Do not propose or return specific differences"
  }
${
    includeDifferences
      ? `- Specific differences must not repeat the same idea or category
- Write specific differences as concise, social-media-ready contrasts, without editorial setup
- If the excerpts do not support a concrete difference, return fewer bullets or an empty array`
      : ""
  }
- Analyze and transform the excerpts; never quote, copy, closely paraphrase, or reproduce their wording
- If evidence for a specific archetype is insufficient, still choose the closest supported category but keep the wording cautious
- Never mention source summaries, excerpts, supplied text, evidence, or uncertainty about the research
- If the sources do not support a useful comparison, do not invent one; the generator will reject weak output
- Return only the requested JSON object`;
}

export function buildDifferencePrompt(
  input: Parameters<typeof buildComparisonPrompt>[0],
): string {
  return `Identify concrete differences between the book "${input.bookTitle}" by ${
    input.author
  } and its screen adaptation "${input.movieTitle}"${
    input.releaseYear ? ` (${input.releaseYear})` : ""
  }.

Use these source excerpts as the factual basis:

BOOK SOURCE (${input.bookSource}):
"""${input.bookSynopsis}"""

MOVIE SOURCE (TMDB):
"""${input.movieSynopsis}"""

Write up to 3 entries. Each entry must contain:
- category: exactly one of ${DIFFERENCE_CATEGORIES.join(", ")}
- detail: one short, concrete book-versus-film sentence of 20-180 characters

STRICT RULES:
- Name a supported change such as a combined character, changed location, omitted subplot, shortened timeline, or shifted tone
- Prefer direct wording such as "The book..." and "The film..."
- Do not repeat the same idea or category
- Do not disclose outcomes, deaths, twists, secret identities, or endings
- Do not use vague phrases such as "more detailed", "deeper", "faster", or "different pacing"
- Do not repeat general medium facts or fidelity claims; focus on story, characters, setting, timeline, or tone
- Ground every claim in the supplied excerpts and do not rely on prior knowledge
- A detail being absent from one excerpt is not evidence that the medium lacks it
- Analyze and transform the excerpts; do not copy or closely paraphrase their wording
- Never use the words source, synopsis, summary, excerpt, description, or "described as"
- Use a concise, social-media-ready contrast: direct subject, concrete change, no setup paragraph
- Avoid editorial phrases such as "the framing," "centers on," or "presents its story"
- If the excerpts do not support a concrete difference, return fewer entries or an empty array
- Return only {"specific_differences":[...]}`
}

export const COMPARISON_JSON_SCHEMA = {
  type: "object",
  properties: {
    archetype: { type: "string", enum: ADAPTATION_ARCHETYPES },
    badge_label: { type: "string", minLength: 1, maxLength: 40 },
    recommended_order: { type: "string", enum: RECOMMENDED_ORDERS },
    read_first_if: { type: "string", minLength: 8, maxLength: 150 },
    watch_first_if: { type: "string", minLength: 8, maxLength: 150 },
    one_line_verdict: { type: "string", minLength: 8, maxLength: 120 },
    specific_differences: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        properties: {
          category: { type: "string", enum: DIFFERENCE_CATEGORIES },
          detail: { type: "string", minLength: 20, maxLength: 180 },
        },
        required: ["category", "detail"],
        additionalProperties: false,
      },
    },
  },
  required: [
    "archetype",
    "badge_label",
    "recommended_order",
    "read_first_if",
    "watch_first_if",
    "one_line_verdict",
    "specific_differences",
  ],
  additionalProperties: false,
} as const;

export const COMPARISON_ONLY_JSON_SCHEMA = {
  type: "object",
  properties: {
    archetype: COMPARISON_JSON_SCHEMA.properties.archetype,
    badge_label: COMPARISON_JSON_SCHEMA.properties.badge_label,
    recommended_order: COMPARISON_JSON_SCHEMA.properties.recommended_order,
    read_first_if: COMPARISON_JSON_SCHEMA.properties.read_first_if,
    watch_first_if: COMPARISON_JSON_SCHEMA.properties.watch_first_if,
    one_line_verdict: COMPARISON_JSON_SCHEMA.properties.one_line_verdict,
  },
  required: [
    "archetype",
    "badge_label",
    "recommended_order",
    "read_first_if",
    "watch_first_if",
    "one_line_verdict",
  ],
  additionalProperties: false,
} as const;

export const DIFFERENCE_JSON_SCHEMA = {
  type: "object",
  properties: {
    specific_differences: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        properties: {
          category: { type: "string", enum: DIFFERENCE_CATEGORIES },
          detail: { type: "string", minLength: 20, maxLength: 180 },
        },
        required: ["category", "detail"],
        additionalProperties: false,
      },
    },
  },
  required: ["specific_differences"],
  additionalProperties: false,
} as const;

const LlmDifferencesSchema = z.object({
  specific_differences: z
    .array(
      z.object({
        category: z.enum(DIFFERENCE_CATEGORIES),
        detail: z.string().trim().min(20).max(180),
      }),
    )
    .max(3),
});

const LlmComparisonSchema = z.object({
  archetype: z.enum(ADAPTATION_ARCHETYPES),
  badge_label: z.string().trim().min(1).max(40),
  recommended_order: z.enum(RECOMMENDED_ORDERS),
  read_first_if: z.string().trim().min(8).max(150),
  watch_first_if: z.string().trim().min(8).max(150),
  one_line_verdict: z.string().trim().min(8).max(120),
  specific_differences: z
    .array(
      z.object({
        category: z.enum(DIFFERENCE_CATEGORIES),
        detail: z.string().trim().min(20).max(180),
      }),
    )
    .max(3)
    .default([]),
});

function validateSpecificDifferences(
  specificDifferences: z.infer<typeof LlmDifferencesSchema>["specific_differences"],
) {
  const categories = specificDifferences.map((difference) => difference.category);
  if (new Set(categories).size !== categories.length) {
    throw new Error("Specific differences must use distinct categories");
  }
  const differenceDetails = specificDifferences.map((difference) =>
    difference.detail.toLocaleLowerCase(),
  );
  const complexDifference = differenceDetails.find((detail) =>
    [
      ...BANNED_COMPLEX_TERMS,
      ...SOURCE_META_TERMS,
      ...BANNED_EDITORIAL_STYLE,
    ].some((term) => detail.includes(term)),
  );
  if (complexDifference) {
    throw new Error(
      "Specific differences must not mention supplied sources or use research language",
    );
  }
  const differenceSpoiler = differenceDetails.find((detail) =>
    SPOILER_PATTERNS.some((pattern) => pattern.test(detail)),
  );
  if (differenceSpoiler) {
    throw new Error(
      "Specific differences may not disclose a story outcome or ending",
    );
  }
  const vagueDifference = differenceDetails.find((detail) =>
    [
      "more detailed",
      "deeper",
      "faster",
      "slower",
      "different pacing",
      "more complex",
      "loosely based",
      "looser liberties",
      "takes liberties",
      "epic retelling",
      "moving images",
      "collected comic",
    ].some((phrase) => detail.includes(phrase)),
  );
  if (vagueDifference) {
    throw new Error(`Specific difference is too vague: "${vagueDifference}"`);
  }
}

export function validateSpecificDifferenceCopy(value: unknown) {
  const parsed = LlmDifferencesSchema.parse(value);
  validateSpecificDifferences(parsed.specific_differences);
  return parsed;
}

export function validateComparisonCopy(value: unknown) {
  const parsed = LlmComparisonSchema.parse(value);
  if (
    ADAPTATION_ARCHETYPES.includes(
      parsed.badge_label as (typeof ADAPTATION_ARCHETYPES)[number],
    ) ||
    /_/.test(parsed.badge_label)
  ) {
    throw new Error(
      "Badge labels must be user-facing text, not internal archetype names",
    );
  }
  const copy = [
    parsed.badge_label,
    parsed.read_first_if,
    parsed.watch_first_if,
    parsed.one_line_verdict,
  ].join(" ");
  const normalized = copy.toLocaleLowerCase();
  const banned = BANNED_CLICHES.find((phrase) => normalized.includes(phrase));
  if (banned)
    throw new Error(`Comparison uses banned generic language: "${banned}"`);
  const opinionated = BANNED_VERDICTS.find((phrase) =>
    normalized.includes(phrase),
  );
  if (opinionated)
    throw new Error(
      `Comparison presents a subjective claim as fact: "${opinionated}"`,
    );
  const complex = BANNED_COMPLEX_TERMS.find((phrase) =>
    normalized.includes(phrase),
  );
  if (complex)
    throw new Error(
      `Comparison uses needlessly complex language: "${complex}"`,
    );
  if (
    wordCount(parsed.read_first_if) > 18 ||
    wordCount(parsed.watch_first_if) > 18
  ) {
    throw new Error("Comparison reasons must contain no more than 18 words");
  }
  if (wordCount(parsed.one_line_verdict) > 16) {
    throw new Error("Comparison verdict must contain no more than 16 words");
  }
  const spoiler = SPOILER_PATTERNS.find((pattern) => pattern.test(copy));
  if (spoiler)
    throw new Error("Comparison may disclose a story outcome or ending");
  const distinct = new Set([
    parsed.read_first_if.toLocaleLowerCase(),
    parsed.watch_first_if.toLocaleLowerCase(),
    parsed.one_line_verdict.toLocaleLowerCase(),
  ]);
  if (distinct.size !== 3)
    throw new Error("Comparison fields must be distinct");
  validateSpecificDifferences(parsed.specific_differences);
  return parsed;
}

type CatalogComparisonSource = {
  isbn13: string;
  book_title: string;
  author: string;
  movie_title: string;
  release_year: number | null;
  tmdb_id: number;
  story_premise?: string | null;
  setting_hint?: string | null;
  character_hint?: string | null;
};

type StoredComparison = {
  isbn13: string;
  archetype: string;
  badge_label: string;
  recommended_order: string;
  read_first_if: string;
  watch_first_if: string;
  one_line_verdict: string;
  content_version: number;
  editorial_status: "DRAFT" | "APPROVED" | "REJECTED";
};

type GoogleBooksVolume = {
  items?: Array<{ volumeInfo?: { description?: string } }>;
};

type OpenLibraryDescription = {
  description?: string | { value?: string };
};

type TmdbMovieDescription = {
  overview?: string;
  keywords?: { keywords?: Array<{ name?: string }> };
};

type TmdbTranslations = {
  translations?: Array<{
    data?: { overview?: string };
  }>;
};

type IsbnDbBook = {
  book?: {
    synopsis?: string;
    overview?: string;
  };
};

type IsbnDbBooks = {
  books?: Array<{
    title?: string;
    authors?: string[];
    synopsis?: string;
    overview?: string;
  }>;
};

type ComparisonSourceEvidence = {
  bookSynopsis: string;
  bookSource: "GOOGLE_BOOKS" | "OPEN_LIBRARY" | "ISBNDB" | "CATALOGUE_PREMISE";
  movieSynopsis: string;
  retrievedAt: string;
};

type ComparisonFailure = {
  stage: "SOURCE" | "GENERATION";
  isbn13: string;
  title: string;
  reason: string;
};

export function selectComparisonCandidates(
  books: readonly CatalogComparisonSource[],
  existingIsbns: ReadonlySet<string>,
  sourceFailureIsbns: ReadonlySet<string>,
  limit: number | undefined,
  retrySourceFailures = false,
): CatalogComparisonSource[] {
  const available = books.filter(
    (book) =>
      !existingIsbns.has(book.isbn13) &&
      (retrySourceFailures || !sourceFailureIsbns.has(book.isbn13)),
  );
  return limit ? available.slice(0, limit) : available;
}

export function selectDifferenceBackfillCandidates(
  books: readonly CatalogComparisonSource[],
  approvedComparisons: ReadonlySet<string>,
  existingDifferences: ReadonlySet<string>,
  limit: number | undefined,
  explicitSelection = false,
): CatalogComparisonSource[] {
  const available = books.filter(
    (book) =>
      approvedComparisons.has(book.isbn13) &&
      (explicitSelection || !existingDifferences.has(book.isbn13)),
  );
  return limit ? available.slice(0, limit) : available;
}

export function prioritizeWallDifferenceCandidates(
  books: readonly CatalogComparisonSource[],
  wallIsbns: ReadonlySet<string>,
): CatalogComparisonSource[] {
  return [...books].sort((left, right) => {
    const wallPriority =
      Number(!wallIsbns.has(left.isbn13)) -
      Number(!wallIsbns.has(right.isbn13));
    return wallPriority || 0;
  });
}

function readSourceFailures(): Map<string, ComparisonFailure> {
  const path = checkpointPath("adaptation-comparison-failures");
  if (!existsSync(path)) return new Map();
  try {
    const rows = JSON.parse(readFileSync(path, "utf8"));
    if (!Array.isArray(rows)) return new Map();
    return new Map(
      rows
        .filter(
          (row): row is ComparisonFailure =>
            row?.stage === "SOURCE" &&
            typeof row.isbn13 === "string" &&
            typeof row.title === "string" &&
            typeof row.reason === "string",
        )
        .map((row) => [row.isbn13, row]),
    );
  } catch {
    return new Map();
  }
}

function cleanSourceText(value: string, maxLength: number): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength)
    .trim();
}

function tmdbRequestUrl(
  path: string,
  apiKey: string,
): {
  url: string;
  headers: Record<string, string>;
} {
  if (apiKey.startsWith("eyJ")) {
    return {
      url: `https://api.themoviedb.org/3${path}`,
      headers: { Authorization: `Bearer ${apiKey}` },
    };
  }
  const separator = path.includes("?") ? "&" : "?";
  return {
    url: `https://api.themoviedb.org/3${path}${separator}api_key=${encodeURIComponent(apiKey)}`,
    headers: {},
  };
}

async function fetchBookSynopsis(
  isbn13: string,
  googleBooksApiKey: string | undefined,
  isbnDbApiKey: string | undefined,
  bookTitle: string,
  author: string,
): Promise<{
  text: string;
  source: "GOOGLE_BOOKS" | "OPEN_LIBRARY" | "ISBNDB";
}> {
  if (googleBooksApiKey) {
    const google = await fetchJson<GoogleBooksVolume>(
      `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn13}&key=${encodeURIComponent(googleBooksApiKey)}`,
    );
    const description = google?.items?.[0]?.volumeInfo?.description;
    if (description?.trim()) {
      const text = cleanSourceText(description, 1_600);
      if (text.length >= 80) return { text, source: "GOOGLE_BOOKS" };
    }
  }

  const edition = await fetchJson<{ works?: Array<{ key?: string }> }>(
    `https://openlibrary.org/isbn/${isbn13}.json`,
    { allow404: true, retries: 3 },
  );
  const workKey = edition?.works?.[0]?.key;
  if (workKey) {
    await sleep(1_100);
    const work = await fetchJson<OpenLibraryDescription>(
      `https://openlibrary.org${workKey}.json`,
      { allow404: true, retries: 3 },
    );
    const raw =
      typeof work?.description === "string"
        ? work.description
        : work?.description?.value;
    const text = raw ? cleanSourceText(raw, 1_600) : "";
    if (text.length >= 80) return { text, source: "OPEN_LIBRARY" };
  }

  if (isbnDbApiKey) {
    const isbnDb = await fetchJson<IsbnDbBook>(
      `https://api2.isbndb.com/book/${isbn13}`,
      { headers: { Authorization: isbnDbApiKey }, allow404: true },
    );
    const synopsis = isbnDb?.book?.synopsis || isbnDb?.book?.overview;
    const isbnDbText = synopsis ? cleanSourceText(synopsis, 1_600) : "";
    if (isbnDbText.length >= 80) return { text: isbnDbText, source: "ISBNDB" };

    const search = await fetchJson<IsbnDbBooks>(
      `https://api2.isbndb.com/books/${encodeURIComponent(bookTitle)}?page=1&pageSize=20&column=title`,
      { headers: { Authorization: isbnDbApiKey }, allow404: true },
    );
    const normalizedAuthor = author.normalize("NFKD").toLocaleLowerCase();
    const alternate = search?.books?.find((candidate) => {
      const candidateAuthors =
        candidate.authors?.join(" ").normalize("NFKD").toLocaleLowerCase() ??
        "";
      const description = candidate.synopsis || candidate.overview;
      return (
        candidateAuthors.includes(normalizedAuthor.split(/\s+/).at(-1) ?? "") &&
        Boolean(description && cleanSourceText(description, 1_600).length >= 80)
      );
    });
    const alternateSynopsis = alternate?.synopsis || alternate?.overview;
    const alternateText = alternateSynopsis
      ? cleanSourceText(alternateSynopsis, 1_600)
      : "";
    if (alternateText.length >= 80)
      return { text: alternateText, source: "ISBNDB" };
  }

  throw new Error(`No usable book synopsis is available for ISBN ${isbn13}.`);
}

export async function fetchComparisonSourceEvidence(input: {
  isbn13: string;
  tmdbId: number;
  tmdbApiKey: string;
  googleBooksApiKey?: string;
  isbnDbApiKey?: string;
  bookTitle: string;
  author: string;
  cataloguePremise?: string | null;
  settingHint?: string | null;
  characterHint?: string | null;
  allowComparisonFallback?: boolean;
}): Promise<ComparisonSourceEvidence> {
  let book;
  try {
    book = await fetchBookSynopsis(
      input.isbn13,
      input.googleBooksApiKey,
      input.isbnDbApiKey,
      input.bookTitle,
      input.author,
    );
  } catch (error) {
    const fallback = [
      input.cataloguePremise,
      input.settingHint ? `Setting: ${input.settingHint}.` : null,
      input.characterHint ? `Characters: ${input.characterHint}.` : null,
    ]
      .filter((value): value is string => Boolean(value?.trim()))
      .join(" ");
    if (!input.allowComparisonFallback || fallback.length < 40) throw error;
    book = { text: fallback, source: "CATALOGUE_PREMISE" as const };
  }
  const movieRequest = tmdbRequestUrl(
    `/movie/${input.tmdbId}${input.allowComparisonFallback ? "?append_to_response=keywords" : ""}`,
    input.tmdbApiKey,
  );
  const movie = await fetchJson<TmdbMovieDescription>(movieRequest.url, {
    headers: movieRequest.headers,
    allow404: true,
  });
  let movieSynopsis = movie?.overview
    ? cleanSourceText(movie.overview, 1_600)
    : "";
  if (movieSynopsis.length < 80 && input.allowComparisonFallback) {
    const translationsRequest = tmdbRequestUrl(
      `/movie/${input.tmdbId}/translations`,
      input.tmdbApiKey,
    );
    const translations = await fetchJson<TmdbTranslations>(
      translationsRequest.url,
      { headers: translationsRequest.headers, allow404: true },
    );
    movieSynopsis =
      (translations?.translations ?? [])
        .map((translation) => translation.data?.overview?.trim() ?? "")
        .filter((overview) => overview.length >= 80)
        .sort((left, right) => right.length - left.length)
        .map((overview) => cleanSourceText(overview, 1_600))[0] ?? "";
  }
  if (movieSynopsis.length < 80 && input.allowComparisonFallback) {
    const compactOverview = [
      movie?.overview?.trim() ?? "",
      ...(movie?.keywords?.keywords ?? [])
        .map((keyword) => keyword.name?.trim() ?? "")
        .filter(Boolean)
        .slice(0, 5),
    ]
      .filter(Boolean)
      .join(". ");
    movieSynopsis = cleanSourceText(compactOverview, 1_600);
  }
  if (
    movieSynopsis.length <
    (input.allowComparisonFallback ? 40 : 80)
  ) {
    throw new Error(
      `No usable TMDB synopsis is available for TMDB ID ${input.tmdbId}.`,
    );
  }
  return {
    bookSynopsis: book.text,
    bookSource: book.source,
    movieSynopsis,
    retrievedAt: new Date().toISOString(),
  };
}

async function fetchAllComparisonRows<T>(
  url: string,
  serviceKey: string,
): Promise<T[]> {
  const pageSize = 1_000;
  const rows: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const page = await fetchJson<T[]>(url, {
      headers: {
        apikey: serviceKey,
        Range: `${offset}-${offset + pageSize - 1}`,
      },
    });
    rows.push(...(page ?? []));
    if (!page || page.length < pageSize) return rows;
  }
}

export async function generateAdaptationComparisons(options: {
  limit?: number;
  isbn13?: string;
  isbn13s?: readonly string[];
  retrySourceFailures?: boolean;
  differencesOnly?: boolean;
  comparisonsOnly?: boolean;
  checkpointName?: string;
  client?: LlmJsonClient;
}): Promise<string> {
  const client = options.client ?? createLlmClient();
  const baseUrl = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const tmdbApiKey = requireEnv("TMDB_API_KEY");
  const googleBooksApiKey = process.env.GOOGLE_BOOKS_API_KEY;
  const isbnDbApiKey = process.env.ISBNDB_API_KEY;
  const filter = options.isbn13
    ? `&isbn13=eq.${options.isbn13}`
    : options.isbn13s?.length
      ? `&isbn13=in.(${options.isbn13s.join(",")})`
      : "";
  const catalogueBooks = await fetchAllComparisonRows<CatalogComparisonSource>(
    `${baseUrl}/rest/v1/catalog_items?select=isbn13,book_title,author,movie_title,release_year,tmdb_id,story_premise,setting_hint,character_hint&tmdb_id=not.is.null&movie_title=not.is.null${filter}`,
    serviceKey,
  );
  if (!catalogueBooks?.length)
    throw new Error(
      "No adapted catalogue books matched the comparison request.",
    );
  const existingRows = await fetchAllComparisonRows<StoredComparison>(
    `${baseUrl}/rest/v1/adaptation_comparisons?select=isbn13,archetype,badge_label,recommended_order,read_first_if,watch_first_if,one_line_verdict,content_version,editorial_status`,
    serviceKey,
  );
  const existingByIsbn = new Map(
    (existingRows ?? [])
      .filter((row) => row.editorial_status === "APPROVED")
      .map((row) => [row.isbn13, row]),
  );
  const allExistingIsbns = new Set((existingRows ?? []).map((row) => row.isbn13));
  const existingDifferencesRows = options.differencesOnly
    ? await fetchAllComparisonRows<{ isbn13: string }>(
        `${baseUrl}/rest/v1/adaptation_differences?select=isbn13&editorial_status=eq.APPROVED`,
        serviceKey,
      )
    : [];
  const existingDifferences = new Set(
    (existingDifferencesRows ?? []).map((row) => row.isbn13),
  );
  const wallRows = options.differencesOnly
    ? await fetchAllComparisonRows<{ isbn13: string }>(
      `${baseUrl}/rest/v1/wall_snippets?select=isbn13`,
        serviceKey,
      )
    : [];
  const wallIsbns = new Set((wallRows ?? []).map((row) => row.isbn13));
  const rememberedSourceFailures = readSourceFailures();
  const sourceFailureIsbns =
    options.isbn13 || options.isbn13s
      ? new Set<string>()
      : new Set(rememberedSourceFailures.keys());
  const explicitSelection = Boolean(options.isbn13 || options.isbn13s?.length);
  const differenceSourceBooks =
    explicitSelection || options.retrySourceFailures
      ? catalogueBooks
      : catalogueBooks.filter((book) => !sourceFailureIsbns.has(book.isbn13));
  const books = options.differencesOnly
    ? selectDifferenceBackfillCandidates(
        prioritizeWallDifferenceCandidates(differenceSourceBooks, wallIsbns),
        new Set(existingByIsbn.keys()),
        existingDifferences,
        options.limit,
        explicitSelection,
      )
    : selectComparisonCandidates(
        catalogueBooks,
        allExistingIsbns,
        sourceFailureIsbns,
        options.limit,
        options.retrySourceFailures,
      );
  if (!books.length)
    throw new Error(
      options.differencesOnly
        ? "No matched approved comparisons are missing specific differences."
        : "Every matched adapted catalogue book already has a comparison.",
    );

  const prepared: Array<{
    book: CatalogComparisonSource;
    evidence: ComparisonSourceEvidence;
  }> = [];
  const sourceFailures: Array<{
    isbn13: string;
    title: string;
    reason: string;
  }> = [];
  for (const [index, book] of books.entries()) {
    try {
      const evidence = await fetchComparisonSourceEvidence({
        isbn13: book.isbn13,
        tmdbId: book.tmdb_id,
        tmdbApiKey,
        googleBooksApiKey,
        isbnDbApiKey,
        bookTitle: book.book_title,
        author: book.author,
        cataloguePremise: book.story_premise,
        settingHint: book.setting_hint,
        characterHint: book.character_hint,
        allowComparisonFallback: options.comparisonsOnly,
      });
      prepared.push({ book, evidence });
      rememberedSourceFailures.delete(book.isbn13);
    } catch (error) {
      sourceFailures.push({
        isbn13: book.isbn13,
        title: book.book_title,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
    if (index < books.length - 1) await sleep(SOURCE_DELAY_MS);
  }
  console.log(
    `Source evidence ready for ${prepared.length}/${books.length} comparisons (${sourceFailures.length} missing or unavailable).`,
  );

  const generated: AdaptationComparison[] = [];
  const generationFailures: Array<{
    isbn13: string;
    title: string;
    reason: string;
  }> = [];
  const results = await mapConcurrent(
    prepared,
    LLM_CONCURRENCY,
    async ({ book, evidence }) => {
      try {
        const promptInput = {
          bookTitle: book.book_title,
          author: book.author,
          movieTitle: book.movie_title,
          releaseYear: book.release_year,
          bookSynopsis: evidence.bookSynopsis,
          movieSynopsis: evidence.movieSynopsis,
          bookSource: evidence.bookSource,
        };
        if (options.differencesOnly) {
          const raw = await client.completeJson({
            system: DIFFERENCE_SYSTEM_PROMPT,
            prompt: buildDifferencePrompt(promptInput),
            schemaName: "adaptation_differences",
            jsonSchema: DIFFERENCE_JSON_SCHEMA as unknown as Record<
              string,
              unknown
            >,
          });
          const copy = validateSpecificDifferenceCopy(raw);
          const existing = existingByIsbn.get(book.isbn13);
          if (!existing)
            throw new Error(
              `No approved base comparison exists for ISBN ${book.isbn13}.`,
            );
          return AdaptationComparisonSchema.parse({
            isbn13: book.isbn13,
            bookTitle: book.book_title,
            author: book.author,
            movieTitle: book.movie_title,
            releaseYear: book.release_year,
            bookSource: evidence.bookSource,
            movieSource: "TMDB",
            sourcesRetrievedAt: evidence.retrievedAt,
            archetype: existing.archetype,
            badgeLabel: existing.badge_label,
            recommendedOrder: existing.recommended_order,
            readFirstIf: existing.read_first_if,
            watchFirstIf: existing.watch_first_if,
            oneLineVerdict: existing.one_line_verdict,
            specificDifferences: copy.specific_differences,
            updateScope: "DIFFERENCES_ONLY",
            editorialStatus: "DRAFT",
            contentVersion: existing.content_version,
            generatedAt: new Date().toISOString(),
            reviewedAt: null,
          });
        }
        const raw = await client.completeJson({
          system: COMPARISON_SYSTEM_PROMPT,
          prompt: buildComparisonPrompt(promptInput, !options.comparisonsOnly),
          schemaName: "adaptation_comparison",
          jsonSchema: (options.comparisonsOnly
            ? COMPARISON_ONLY_JSON_SCHEMA
            : COMPARISON_JSON_SCHEMA) as unknown as Record<
            string,
            unknown
          >,
        });
        const copy = validateComparisonCopy(raw);
        return AdaptationComparisonSchema.parse({
          isbn13: book.isbn13,
          bookTitle: book.book_title,
          author: book.author,
          movieTitle: book.movie_title,
          releaseYear: book.release_year,
          bookSource: evidence.bookSource,
          movieSource: "TMDB",
          sourcesRetrievedAt: evidence.retrievedAt,
          archetype: copy.archetype,
          badgeLabel: copy.badge_label,
          recommendedOrder: copy.recommended_order,
          readFirstIf: copy.read_first_if,
          watchFirstIf: copy.watch_first_if,
          oneLineVerdict: copy.one_line_verdict,
          specificDifferences: copy.specific_differences.map((difference) => ({
            category: difference.category,
            detail: difference.detail,
          })),
          updateScope: "FULL",
          editorialStatus: "DRAFT",
          contentVersion: 1,
          generatedAt: new Date().toISOString(),
          reviewedAt: null,
        });
      } catch (error) {
        generationFailures.push({
          isbn13: book.isbn13,
          title: book.book_title,
          reason: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    },
    (completed, failed) =>
      console.log(
        `  ${completed}/${prepared.length} generated (${failed} failed)`,
      ),
  );
  for (const result of results) if (result) generated.push(result);

  const checkpointName =
    options.checkpointName ??
    (options.differencesOnly
      ? "adaptation-difference-candidates"
      : "adaptation-comparison-candidates");
  const path = writeCheckpoint(checkpointName, generated);
  for (const failure of sourceFailures) {
    rememberedSourceFailures.set(failure.isbn13, {
      stage: "SOURCE",
      ...failure,
    });
  }
  writeCheckpoint("adaptation-comparison-failures", [
    ...rememberedSourceFailures.values(),
    ...generationFailures.map((failure) => ({
      stage: "GENERATION",
      ...failure,
    })),
  ]);
  console.log(`Draft candidates written: ${path}`);
  console.log(
    `Failures recorded for ${sourceFailures.length + generationFailures.length} titles.`,
  );
  console.log(
    "Review this checkpoint, set editorialStatus to APPROVED and reviewedAt, then upload it.",
  );
  return path;
}

export async function uploadApprovedAdaptationComparisons(options: {
  apply: boolean;
  differencesOnly?: boolean;
  comparisonsOnly?: boolean;
  checkpointName?: string;
}): Promise<{ uploaded: number; skipped: number }> {
  const checkpointName =
    options.checkpointName ??
    (options.differencesOnly
      ? "adaptation-difference-candidates"
      : "adaptation-comparison-candidates");
  const raw = JSON.parse(
    readFileSync(checkpointPath(checkpointName), "utf8"),
  );
  if (!Array.isArray(raw))
    throw new Error("Comparison checkpoint must contain an array.");
  const comparisons = raw.map((item) => AdaptationComparisonSchema.parse(item));
  if (
    options.differencesOnly &&
    comparisons.some((item) => item.updateScope !== "DIFFERENCES_ONLY")
  ) {
    throw new Error(
      "The difference-only checkpoint contains a full comparison update.",
    );
  }
  if (
    !options.differencesOnly &&
    comparisons.some((item) => item.updateScope !== "FULL")
  ) {
    throw new Error(
      "The full-comparison checkpoint contains a difference-only update.",
    );
  }
  for (const item of comparisons) {
    validateComparisonCopy({
      archetype: item.archetype,
      badge_label: item.badgeLabel,
      recommended_order: item.recommendedOrder,
      read_first_if: item.readFirstIf,
      watch_first_if: item.watchFirstIf,
      one_line_verdict: item.oneLineVerdict,
      specific_differences: item.specificDifferences,
    });
  }
  const approved = comparisons.filter(
    (item) => item.editorialStatus === "APPROVED",
  );
  const skipped = comparisons.length - approved.length;
  if (!options.apply) {
    console.log(
      `Dry run: ${approved.length} approved comparison updates would be uploaded; ${skipped} skipped.`,
    );
    return { uploaded: 0, skipped };
  }
  if (!approved.length)
    throw new Error("No approved comparisons are ready to upload.");
  const baseUrl = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const upload = buildAdaptationUploadRows(approved);
  if (upload.comparisonRows.length) {
    await fetchJson(
      `${baseUrl}/rest/v1/adaptation_comparisons?on_conflict=isbn13`,
      {
        method: "POST",
        headers: {
          apikey: serviceKey,
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: upload.comparisonRows,
      },
    );
  }
  const approvedIsbns = approved.map((item) => item.isbn13);
  if (!options.comparisonsOnly) {
    await fetchJson(
      `${baseUrl}/rest/v1/adaptation_differences?isbn13=in.(${approvedIsbns.join(",")})`,
      {
        method: "DELETE",
        headers: { apikey: serviceKey, Prefer: "return=minimal" },
      },
    );
  }
  if (!options.comparisonsOnly && upload.differenceRows.length) {
    await fetchJson(`${baseUrl}/rest/v1/adaptation_differences`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Prefer: "return=minimal",
      },
      body: upload.differenceRows,
    });
  }
  return { uploaded: approved.length, skipped };
}

export function buildAdaptationUploadRows(
  approved: readonly AdaptationComparison[],
) {
  return {
    comparisonRows: approved
      .filter((item) => item.updateScope === "FULL")
      .map((item) => ({
        isbn13: item.isbn13,
        archetype: item.archetype,
        badge_label: item.badgeLabel,
        recommended_order: item.recommendedOrder,
        read_first_if: item.readFirstIf,
        watch_first_if: item.watchFirstIf,
        one_line_verdict: item.oneLineVerdict,
        book_source: item.bookSource,
        movie_source: item.movieSource,
        sources_retrieved_at: item.sourcesRetrievedAt,
        editorial_status: "APPROVED",
        content_version: item.contentVersion,
        generated_at: item.generatedAt,
        reviewed_at: item.reviewedAt,
      })),
    differenceRows: approved.flatMap((item) =>
      item.specificDifferences.map((difference, index) => ({
        isbn13: item.isbn13,
        position: index + 1,
        category: difference.category,
        detail: difference.detail,
        editorial_status: "APPROVED",
        book_source: item.bookSource,
        movie_source: item.movieSource,
        sources_retrieved_at: item.sourcesRetrievedAt,
        content_version: item.contentVersion,
        generated_at: item.generatedAt,
        reviewed_at: item.reviewedAt,
      })),
    ),
  };
}
