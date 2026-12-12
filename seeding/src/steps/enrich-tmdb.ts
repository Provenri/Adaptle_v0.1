import { readCheckpoint, writeCheckpoint } from '../lib/checkpoint.js';
import { requireEnv } from '../lib/env.js';
import { fetchJson, sleep } from '../lib/http.js';
import { EnrichedBookSchema, TmdbEnrichedSchema, type TmdbEnriched } from '../types.js';

const TMDB_BASE = 'https://api.themoviedb.org/3';
/** Stay well under TMDB's ~50 req/s limit. */
const REQUEST_DELAY_MS = 150;

/**
 * TMDB movie details with credits. Only factual metadata is read;
 * the `overview` text field is deliberately never stored or passed to an LLM.
 */
interface TmdbMovie {
  title?: string;
  release_date?: string;
  poster_path?: string | null;
  credits?: {
    cast?: {
      name?: string;
      character?: string;
      order?: number;
      profile_path?: string | null;
      gender?: number;
    }[];
    crew?: { name?: string; job?: string }[];
  };
}

/** Strips credit annotations like "(voice)" or "(uncredited)" from character names. */
export function cleanCharacterName(raw: string): string {
  return raw
    .replace(/\s*\((?:voice|uncredited|archive footage|singing voice)\)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractMovieFacts(movie: TmdbMovie): {
  title: string | null;
  releaseYear: number | null;
  director: string | null;
  posterPath: string | null;
  leadCharacters: string[];
  leadActors: string[];
  leadProfilePaths: (string | null)[];
  leadActorGenders: number[];
  thirdCastCandidates: {
    actor: string;
    character: string;
    displayOrder: number;
    gender: number;
    profilePath: string | null;
  }[];
} {
  const yearRaw = movie.release_date?.slice(0, 4);
  const year = yearRaw ? Number.parseInt(yearRaw, 10) : NaN;

  const director =
    movie.credits?.crew?.find((member) => member.job === 'Director' && member.name)?.name ?? null;

  const cast = [...(movie.credits?.cast ?? [])].sort(
    (a, b) => (a.order ?? 999) - (b.order ?? 999)
  );
  const leadCharacters: string[] = [];
  const leadActors: string[] = [];
  const leadProfilePaths: (string | null)[] = [];
  const leadActorGenders: number[] = [];
  const validCast: {
    actor: string;
    character: string;
    displayOrder: number;
    gender: number;
    profilePath: string | null;
  }[] = [];
  for (const member of cast) {
    const character = member.character ? cleanCharacterName(member.character) : '';
    if (!character || !member.name) continue;
    const castMember = {
      actor: member.name,
      character,
      displayOrder: member.order ?? 999,
      gender: normalizeGender(member.gender),
      profilePath: member.profile_path ?? null,
    };
    validCast.push(castMember);
    if (leadCharacters.length < 2) {
      leadCharacters.push(character);
      leadActors.push(member.name);
      leadProfilePaths.push(member.profile_path ?? null);
      leadActorGenders.push(castMember.gender);
    }
    if (validCast.length === 15) break;
  }

  return {
    title: movie.title?.trim() || null,
    releaseYear: Number.isFinite(year) ? year : null,
    director,
    posterPath: movie.poster_path ?? null,
    leadCharacters,
    leadActors,
    leadProfilePaths,
    leadActorGenders: leadActorGenders.slice(0, 2),
    thirdCastCandidates: validCast.slice(2, 15),
  };
}

function normalizeGender(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 3
    ? value
    : 0;
}

function tmdbAuth(apiKey: string): { url: (path: string) => string; headers: Record<string, string> } {
  // v4 Read Access Tokens are JWTs ("eyJ..."); v3 keys go in the query string.
  if (apiKey.startsWith('eyJ')) {
    return { url: (path) => `${TMDB_BASE}${path}`, headers: { Authorization: `Bearer ${apiKey}` } };
  }
  return {
    url: (path) => `${TMDB_BASE}${path}${path.includes('?') ? '&' : '?'}api_key=${apiKey}`,
    headers: {},
  };
}

export async function enrichTmdb(options: { limit?: number }): Promise<string> {
  const apiKey = requireEnv('TMDB_API_KEY');
  const { url, headers } = tmdbAuth(apiKey);

  const books = readCheckpoint('02-enriched-books', EnrichedBookSchema);
  const slice = options.limit ? books.slice(0, options.limit) : books;
  console.log(`Enriching ${slice.length}/${books.length} items via TMDB...`);

  const enriched: TmdbEnriched[] = [];
  let skipped = 0;

  for (const [index, book] of slice.entries()) {
    const movie = await fetchJson<TmdbMovie>(
      url(`/movie/${book.tmdbId}?append_to_response=credits`),
      { headers, allow404: true }
    );
    await sleep(REQUEST_DELAY_MS);

    const facts = movie ? extractMovieFacts(movie) : null;
    // A puzzle needs exactly two lead characters for the matching round.
    if (!facts || !facts.title || facts.leadCharacters.length !== 2) {
      skipped++;
      continue;
    }

    enriched.push(
      TmdbEnrichedSchema.parse({
        ...book,
        tmdbTitle: facts.title,
        releaseYear: facts.releaseYear,
        director: facts.director,
        moviePosterPath: facts.posterPath,
        leadCharacters: facts.leadCharacters,
        leadActors: facts.leadActors,
        leadProfilePaths: facts.leadProfilePaths,
        leadActorGenders: facts.leadActorGenders,
        tmdbThirdCastCandidates: facts.thirdCastCandidates,
      })
    );

    if ((index + 1) % 25 === 0 || index + 1 === slice.length) {
      console.log(`  ${index + 1}/${slice.length} processed (${skipped} skipped)`);
    }
  }

  console.log(`${enriched.length} playable items (${skipped} skipped: missing movie/characters).`);
  const path = writeCheckpoint('03-tmdb-enriched', enriched);
  console.log(`Checkpoint written: ${path}`);
  return path;
}
