import { corsHeaders, errorResponse, jsonResponse } from '../_shared/http.ts';
import { type GeneratedPuzzle, validateGeneratedPuzzle } from './quality.ts';

const MAX_BODY_BYTES = 16_384;
const RATE_LIMIT = 5;
const RATE_WINDOW_MS = 24 * 60 * 60 * 1000;
const GENERATION_TIMEOUT_MS = 60_000;
const GENERATION_ATTEMPTS = 2;
const STALE_JOB_MS = 3 * 60 * 1000;

type JobStatus = 'QUEUED' | 'PROCESSING' | 'READY' | 'FAILED';

type PreparationJob = {
  isbn13: string;
  status: JobStatus;
  attempt_count: number;
  error_message: string | null;
  updated_at: string;
};

type CandidatePayload = {
  isbn13: string;
  title: string;
  author: string;
  genre?: string | null;
  coverTheme: string;
  publicationYear?: number | null;
  numberOfPages?: number | null;
  tmdbId: number;
  movieTitle: string;
  releaseYear?: number | null;
  director?: string | null;
  moviePosterPath?: string | null;
  leadActors?: string[];
  leadCharacters?: string[];
};

type CatalogRow = CandidatePayload & {
  setting_hint: string | null;
  character_hint: string | null;
  story_premise: string | null;
  premise_short: string | null;
  premise_decoys: unknown;
  premise_keywords: unknown;
};

const JSON_SCHEMA = {
  type: 'object',
  properties: {
    story_premise: { type: 'string', maxLength: 240 },
    setting_hint: { type: 'string', maxLength: 120 },
    character_hint: { type: 'string', maxLength: 160 },
    premise_short: { type: 'string', maxLength: 70 },
    premise_decoys: {
      type: 'array',
      items: { type: 'string', maxLength: 240 },
      minItems: 2,
      maxItems: 2,
    },
    premise_keywords: {
      type: 'array',
      items: { type: 'string', maxLength: 24 },
      minItems: 2,
      maxItems: 4,
    },
  },
  required: [
    'story_premise',
    'setting_hint',
    'character_hint',
    'premise_short',
    'premise_decoys',
    'premise_keywords',
  ],
  additionalProperties: false,
} as const;

const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    premise_decoys: {
      type: 'array',
      items: { type: 'string', maxLength: 70 },
      minItems: 2,
      maxItems: 2,
    },
  },
  required: ['premise_decoys'],
  additionalProperties: false,
} as const;

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method === 'GET') {
    try {
      const service = serviceConfiguration();
      const userId = await authenticateUser(request, service);
      if (!userId) return errorResponse('A signed-in session is required', 401);
      const isbn13 = new URL(request.url).searchParams.get('isbn13')?.trim() ?? '';
      if (!/^\d{13}$/.test(isbn13)) return errorResponse('A valid ISBN-13 is required', 400);
      const catalog = await getCatalogRow(isbn13, service);
      if (catalog && isCompletePuzzle(catalog)) {
        return jsonResponse({
          isbn13,
          status: 'READY',
          errorMessage: null,
          updatedAt: new Date().toISOString(),
        });
      }
      const job = await getJob(isbn13, service);
      return jsonResponse(
        job
          ? {
            isbn13,
            status: job.status,
            errorMessage: job.error_message,
            updatedAt: job.updated_at,
          }
          : null,
      );
    } catch (error) {
      console.error('Puzzle preparation status failed', error);
      return errorResponse('Unable to load puzzle preparation status.', 502);
    }
  }
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405);

  try {
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
      return errorResponse('Request is too large', 413);
    }
    const candidate = parseCandidate(rawBody);
    if (!candidate) return errorResponse('Invalid puzzle preparation request', 400);

    const service = serviceConfiguration();
    const userId = await authenticateUser(request, service);
    if (!userId) return errorResponse('A signed-in session is required', 401);

    const existing = await getCatalogRow(candidate.isbn13, service);
    if (!existing) {
      await insertCatalogCandidate(candidate, service);
    } else if (isCompletePuzzle(existing)) {
      return jsonResponse({ isbn13: candidate.isbn13, status: 'READY', ready: true });
    }

    const existingJob = await getJob(candidate.isbn13, service);
    if (existingJob?.status === 'READY') {
      return jsonResponse({
        isbn13: candidate.isbn13,
        status: 'READY',
        ready: true,
      });
    }
    const existingJobIsActive = existingJob?.status === 'QUEUED' ||
      existingJob?.status === 'PROCESSING';
    if (
      existingJobIsActive &&
      Date.parse(existingJob.updated_at) > Date.now() - STALE_JOB_MS
    ) {
      return jsonResponse({
        isbn13: candidate.isbn13,
        status: existingJob.status,
        ready: false,
      });
    }
    if (existingJob?.status === 'FAILED' && existingJob.attempt_count >= 8) {
      return errorResponse('Puzzle preparation failed after multiple attempts.', 409);
    }
    if (await isRateLimited(userId, service)) {
      return errorResponse('Puzzle preparation limit reached. Please try again tomorrow.', 429);
    }

    if (existingJob) {
      await patchJob(existingJob.isbn13, {
        status: 'QUEUED',
        error_message: null,
        completed_at: null,
        updated_at: new Date().toISOString(),
      }, service);
    } else {
      await insertJob(candidate.isbn13, userId, service);
    }

    scheduleProcessing(candidate.isbn13, service);
    return jsonResponse({ isbn13: candidate.isbn13, status: 'QUEUED', ready: false }, 202);
  } catch (error) {
    console.error('Puzzle preparation request failed', error);
    return errorResponse('Unable to prepare this puzzle right now.', 502);
  }
});

function parseCandidate(rawBody: string): CandidatePayload | null {
  try {
    const value = JSON.parse(rawBody) as Record<string, unknown>;
    const coverThemes = new Set([
      'scifi_teal',
      'thriller_navy',
      'fantasy_plum',
      'literary_terracotta',
      'romance_rose',
      'nonfiction_forest',
    ]);
    const isbn13 = typeof value.isbn13 === 'string' ? value.isbn13 : '';
    const title = singleLine(value.title, 300);
    const author = singleLine(value.author, 300);
    const movieTitle = singleLine(value.movieTitle, 300);
    const coverTheme = singleLine(value.coverTheme, 40);
    const tmdbId = typeof value.tmdbId === 'number' ? value.tmdbId : NaN;
    if (
      !/^\d{13}$/.test(isbn13) ||
      !title ||
      !author ||
      !movieTitle ||
      !Number.isInteger(tmdbId) ||
      tmdbId <= 0 ||
      !coverThemes.has(coverTheme)
    ) {
      return null;
    }
    return {
      isbn13,
      title,
      author,
      movieTitle,
      tmdbId,
      coverTheme,
      genre: optionalLine(value.genre, 100),
      publicationYear: optionalNumber(value.publicationYear),
      numberOfPages: optionalNumber(value.numberOfPages),
      releaseYear: optionalNumber(value.releaseYear),
      director: optionalLine(value.director, 200),
      moviePosterPath: optionalLine(value.moviePosterPath, 500),
      leadActors: stringArray(value.leadActors, 10, 200),
      leadCharacters: stringArray(value.leadCharacters, 10, 200),
    };
  } catch {
    return null;
  }
}

function serviceConfiguration() {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/$/, '');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) throw new Error('Supabase service configuration is incomplete');
  return { supabaseUrl, serviceKey };
}

function serviceHeaders(service: ReturnType<typeof serviceConfiguration>) {
  return {
    apikey: service.serviceKey,
    Authorization: `Bearer ${service.serviceKey}`,
    'Content-Type': 'application/json',
  };
}

async function authenticateUser(
  request: Request,
  service: ReturnType<typeof serviceConfiguration>,
): Promise<string | null> {
  const bearer = request.headers.get('Authorization');
  if (!bearer) return null;
  const response = await fetch(`${service.supabaseUrl}/auth/v1/user`, {
    headers: { apikey: service.serviceKey, Authorization: bearer },
  });
  if (!response.ok) return null;
  const payload = await response.json();
  return typeof payload?.id === 'string' ? payload.id : null;
}

async function getCatalogRow(
  isbn13: string,
  service: ReturnType<typeof serviceConfiguration>,
): Promise<Record<string, unknown> | null> {
  const url = new URL(`${service.supabaseUrl}/rest/v1/catalog_items`);
  url.searchParams.set('isbn13', `eq.${isbn13}`);
  url.searchParams.set('select', '*');
  const response = await fetch(url, { headers: serviceHeaders(service) });
  if (!response.ok) throw new Error(`Catalog lookup failed: ${response.status}`);
  return (await response.json())[0] ?? null;
}

async function insertCatalogCandidate(
  candidate: CandidatePayload,
  service: ReturnType<typeof serviceConfiguration>,
): Promise<void> {
  const response = await fetch(`${service.supabaseUrl}/rest/v1/catalog_items`, {
    method: 'POST',
    headers: { ...serviceHeaders(service), Prefer: 'resolution=ignore-duplicates' },
    body: JSON.stringify({
      isbn13: candidate.isbn13,
      book_title: candidate.title,
      author: candidate.author,
      genre: candidate.genre ?? null,
      cover_theme: candidate.coverTheme,
      metadata_source: 'openlibrary_manual',
      publication_year: candidate.publicationYear ?? null,
      number_of_pages: candidate.numberOfPages ?? null,
      tmdb_id: candidate.tmdbId,
      movie_title: candidate.movieTitle,
      release_year: candidate.releaseYear ?? null,
      director: candidate.director ?? null,
      movie_poster_path: candidate.moviePosterPath ?? null,
      lead_actors: candidate.leadActors ?? null,
      lead_characters: candidate.leadCharacters ?? null,
    }),
  });
  if (!response.ok) throw new Error(`Catalog insert failed: ${response.status}`);
}

async function getJob(
  isbn13: string,
  service: ReturnType<typeof serviceConfiguration>,
): Promise<PreparationJob | null> {
  const url = new URL(`${service.supabaseUrl}/rest/v1/puzzle_preparation_jobs`);
  url.searchParams.set('isbn13', `eq.${isbn13}`);
  url.searchParams.set(
    'select',
    'isbn13,status,attempt_count,error_message,updated_at',
  );
  const response = await fetch(url, { headers: serviceHeaders(service) });
  if (!response.ok) throw new Error(`Job lookup failed: ${response.status}`);
  return (await response.json())[0] ?? null;
}

async function insertJob(
  isbn13: string,
  userId: string,
  service: ReturnType<typeof serviceConfiguration>,
): Promise<void> {
  const response = await fetch(`${service.supabaseUrl}/rest/v1/puzzle_preparation_jobs`, {
    method: 'POST',
    headers: {
      ...serviceHeaders(service),
      Prefer: 'resolution=ignore-duplicates',
    },
    body: JSON.stringify({
      isbn13,
      requested_by: userId,
      status: 'QUEUED',
    }),
  });
  if (!response.ok) throw new Error(`Job creation failed: ${response.status}`);
}

async function patchJob(
  isbn13: string,
  changes: Record<string, unknown>,
  service: ReturnType<typeof serviceConfiguration>,
): Promise<number> {
  const url = new URL(`${service.supabaseUrl}/rest/v1/puzzle_preparation_jobs`);
  url.searchParams.set('isbn13', `eq.${isbn13}`);
  const response = await fetch(url, {
    method: 'PATCH',
    headers: { ...serviceHeaders(service), Prefer: 'return=representation' },
    body: JSON.stringify(changes),
  });
  if (!response.ok) throw new Error(`Job update failed: ${response.status}`);
  return (await response.json()).length;
}

async function isRateLimited(
  userId: string,
  service: ReturnType<typeof serviceConfiguration>,
): Promise<boolean> {
  const url = new URL(`${service.supabaseUrl}/rest/v1/puzzle_preparation_jobs`);
  url.searchParams.set('requested_by', `eq.${userId}`);
  url.searchParams.set('created_at', `gte.${new Date(Date.now() - RATE_WINDOW_MS).toISOString()}`);
  url.searchParams.set('select', 'attempt_count');
  const response = await fetch(url, { headers: serviceHeaders(service) });
  if (!response.ok) throw new Error(`Rate-limit query failed: ${response.status}`);
  const attempts = (await response.json()) as Array<{ attempt_count: number }>;
  return attempts.reduce((total, job) => total + Math.max(1, job.attempt_count), 0) >= RATE_LIMIT;
}

function scheduleProcessing(
  isbn13: string,
  service: ReturnType<typeof serviceConfiguration>,
): void {
  const processing = processJob(isbn13, service);
  const runtime = globalThis as unknown as {
    EdgeRuntime?: { waitUntil: (promise: Promise<unknown>) => void };
  };
  if (runtime.EdgeRuntime) {
    runtime.EdgeRuntime.waitUntil(processing);
  }
}

async function processJob(
  isbn13: string,
  service: ReturnType<typeof serviceConfiguration>,
): Promise<void> {
  const claimedUrl = new URL(`${service.supabaseUrl}/rest/v1/puzzle_preparation_jobs`);
  claimedUrl.searchParams.set('isbn13', `eq.${isbn13}`);
  claimedUrl.searchParams.set('status', 'eq.QUEUED');
  const claimResponse = await fetch(claimedUrl, {
    method: 'PATCH',
    headers: { ...serviceHeaders(service), Prefer: 'return=representation' },
    body: JSON.stringify({
      status: 'PROCESSING',
      started_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }),
  });
  if (!claimResponse.ok) {
    throw new Error(`Unable to claim puzzle job: ${claimResponse.status}`);
  }
  const claimed = await claimResponse.json();
  if (!Array.isArray(claimed) || claimed.length === 0) return;

  try {
    const row = await getCatalogRow(isbn13, service);
    if (!row) throw new Error('Catalog item no longer exists');
    const catalog = catalogFromRow(row);
    await verifyTmdbAdaptation(catalog.tmdbId, catalog.movieTitle);
    const generated = await generatePuzzleWithRetry(catalog);
    await saveGeneratedPuzzle(isbn13, generated, service);
    await patchJob(isbn13, {
      status: 'READY',
      error_message: null,
      completed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      attempt_count: Number(claimed[0].attempt_count ?? 0) + 1,
    }, service);
  } catch (error) {
    console.error(`Puzzle preparation failed for ${isbn13}`, error);
    await patchJob(isbn13, {
      status: 'FAILED',
      error_message: 'The puzzle could not be generated. Please try again later.',
      completed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      attempt_count: Number(claimed[0].attempt_count ?? 0) + 1,
    }, service);
  }
}

async function verifyTmdbAdaptation(tmdbId: number, expectedTitle: string): Promise<void> {
  const apiKey = Deno.env.get('TMDB_API_KEY');
  if (!apiKey) throw new Error('TMDB is not configured');
  const headers: Record<string, string> = { Accept: 'application/json' };
  let url = `https://api.themoviedb.org/3/movie/${tmdbId}`;
  if (apiKey.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${apiKey}`;
  } else {
    url += `?api_key=${encodeURIComponent(apiKey)}`;
  }
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(GENERATION_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`TMDB verification failed: ${response.status}`);
  const movie = await response.json();
  if (
    typeof movie?.title !== 'string' ||
    normalizeTitle(movie.title) !== normalizeTitle(expectedTitle)
  ) {
    throw new Error('TMDB adaptation identity did not match the catalog item');
  }
}

async function generatePuzzle(catalog: CatalogRow): Promise<GeneratedPuzzle> {
  const apiKey = Deno.env.get('OPENAI_API_KEY');
  if (!apiKey) throw new Error('OpenAI is not configured');
  const model = Deno.env.get('OPENAI_MODEL') ?? 'gpt-5-mini';
  const generated = await openAiJson<GeneratedPuzzle>({
    apiKey,
    model,
    schemaName: 'puzzle_content',
    schema: JSON_SCHEMA as unknown as Record<string, unknown>,
    system:
      'Create original, spoiler-free, factual adaptation puzzle content. Never copy publisher blurbs or movie synopses.',
    prompt: buildGenerationPrompt(catalog),
  });
  const validated = validateGeneratedPuzzle(generated, { validateDecoyLength: false });
  const review = await openAiJson<{ premise_decoys: string[] }>({
    apiKey,
    model,
    schemaName: 'premise_decoy_review',
    schema: REVIEW_SCHEMA as unknown as Record<string, unknown>,
    system:
      'Critically review false puzzle premises. Reject synonyms, alternate truths, spoilers, and unrelated choices.',
    prompt: buildReviewPrompt(catalog, validated),
  });
  return validateGeneratedPuzzle({ ...validated, premise_decoys: review.premise_decoys });
}

async function generatePuzzleWithRetry(catalog: CatalogRow): Promise<GeneratedPuzzle> {
  let lastError: unknown;
  for (let attempt = 0; attempt < GENERATION_ATTEMPTS; attempt += 1) {
    try {
      return await generatePuzzle(catalog);
    } catch (error) {
      lastError = error;
      if (attempt + 1 < GENERATION_ATTEMPTS) {
        console.warn(
          `Puzzle generation retry ${attempt + 1} for ${catalog.isbn13}`,
          error,
        );
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Puzzle generation failed after retries');
}

async function openAiJson<T>(options: {
  apiKey: string;
  model: string;
  schemaName: string;
  schema: Record<string, unknown>;
  system: string;
  prompt: string;
}): Promise<T> {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${options.apiKey}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(GENERATION_TIMEOUT_MS),
    body: JSON.stringify({
      model: options.model,
      messages: [
        { role: 'system', content: options.system },
        { role: 'user', content: options.prompt },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: options.schemaName,
          strict: true,
          schema: options.schema,
        },
      },
    }),
  });
  if (!response.ok) throw new Error(`OpenAI generation failed: ${response.status}`);
  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('OpenAI returned no puzzle content');
  return JSON.parse(content) as T;
}

function buildGenerationPrompt(catalog: CatalogRow): string {
  return `Create puzzle content for "${catalog.title}" by ${catalog.author}.
Return:
- story_premise: 14-24 spoiler-free words
- setting_hint: 4-8 words
- character_hint: 6-12 words without character names
- premise_short: one factual sentence no longer than 70 characters
- premise_decoys: exactly two false premises, each plausible for the ${
    catalog.genre ?? 'book genre'
  }; each must preserve the same broad setting and protagonist category as the correct story while changing only the central conflict, objective, or story role; each must be 60%-150% of the correct premise length
- premise_keywords: two to four concise spoiler-free phrases
Do not use the title, author, director, character names, creators, twists, or endings in the answer.
Reject decoys that would let a reader identify the answer merely because only one choice belongs to the same story world.`;
}

function buildReviewPrompt(catalog: CatalogRow, puzzle: GeneratedPuzzle): string {
  return `Review the two false premises for "${catalog.title}" by ${catalog.author}.
Correct premise: "${puzzle.premise_short}"
Decoy 1: "${puzzle.premise_decoys[0]}"
Decoy 2: "${puzzle.premise_decoys[1]}"
Setting: "${puzzle.setting_hint}"
Characters: "${puzzle.character_hint}"
Return exactly two final false premises. Each decoy must plausibly belong to the same broad setting and protagonist category as the correct story, while changing its central conflict, objective, or role. If either candidate moves to an obviously different story world, rewrite it completely.
Reject anything that could also be true, synonyms with the answer, cross-genre choices, spoilers, creator/character names, or choices that make the correct answer obvious through setting alone. Keep each within 60%-150% of the correct premise length and 70 characters.`;
}

async function saveGeneratedPuzzle(
  isbn13: string,
  puzzle: GeneratedPuzzle,
  service: ReturnType<typeof serviceConfiguration>,
): Promise<void> {
  const url = new URL(`${service.supabaseUrl}/rest/v1/catalog_items`);
  url.searchParams.set('isbn13', `eq.${isbn13}`);
  const response = await fetch(url, {
    method: 'PATCH',
    headers: serviceHeaders(service),
    body: JSON.stringify(puzzle),
  });
  if (!response.ok) throw new Error(`Puzzle update failed: ${response.status}`);
}

function catalogFromRow(row: Record<string, unknown>): CatalogRow {
  return {
    isbn13: String(row.isbn13),
    title: String(row.book_title),
    author: String(row.author),
    genre: typeof row.genre === 'string' ? row.genre : null,
    coverTheme: String(row.cover_theme),
    publicationYear: typeof row.publication_year === 'number' ? row.publication_year : null,
    numberOfPages: typeof row.number_of_pages === 'number' ? row.number_of_pages : null,
    tmdbId: Number(row.tmdb_id),
    movieTitle: String(row.movie_title),
    releaseYear: typeof row.release_year === 'number' ? row.release_year : null,
    director: typeof row.director === 'string' ? row.director : null,
    moviePosterPath: typeof row.movie_poster_path === 'string' ? row.movie_poster_path : null,
    leadActors: Array.isArray(row.lead_actors)
      ? row.lead_actors.filter((item): item is string => typeof item === 'string')
      : undefined,
    leadCharacters: Array.isArray(row.lead_characters)
      ? row.lead_characters.filter((item): item is string => typeof item === 'string')
      : undefined,
    setting_hint: typeof row.setting_hint === 'string' ? row.setting_hint : null,
    character_hint: typeof row.character_hint === 'string' ? row.character_hint : null,
    story_premise: typeof row.story_premise === 'string' ? row.story_premise : null,
    premise_short: typeof row.premise_short === 'string' ? row.premise_short : null,
    premise_decoys: row.premise_decoys,
    premise_keywords: row.premise_keywords,
  };
}

function isCompletePuzzle(row: Record<string, unknown>): boolean {
  return Boolean(
    row.tmdb_id &&
      row.movie_title &&
      row.setting_hint &&
      row.character_hint &&
      row.premise_short &&
      Array.isArray(row.premise_decoys) &&
      row.premise_decoys.length === 2 &&
      Array.isArray(row.premise_keywords) &&
      row.premise_keywords.length >= 2,
  );
}

function singleLine(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, maxLength) : '';
}

function optionalLine(value: unknown, maxLength: number): string | null {
  const normalized = singleLine(value, maxLength);
  return normalized || null;
}

function optionalNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

function stringArray(value: unknown, maxItems: number, maxLength: number): string[] {
  return Array.isArray(value)
    ? value
      .map((item) => singleLine(item, maxLength))
      .filter(Boolean)
      .slice(0, maxItems)
    : [];
}

function normalizeTitle(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
