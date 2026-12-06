import type { BookCandidate } from './normalize.ts';

const WIKIDATA = 'https://query.wikidata.org/sparql';
const TMDB = 'https://api.themoviedb.org/3';
const UA = 'Adaptle/0.1 (https://github.com/Provenri/Adaptle_v0.1)';

export async function resolveVerifiedAdaptation(
  candidate: BookCandidate,
  expectedTmdbId?: number,
): Promise<BookCandidate | null> {
  const title = sparqlString(candidate.title);
  const author = sparqlString(candidate.author);
  const query = `
SELECT ?tmdb WHERE {
  ?book rdfs:label ?bookLabel ;
        wdt:P50 ?author .
  ?author rdfs:label ?authorLabel .
  ?film wdt:P144 ?book ;
        wdt:P4947 ?tmdb .
  FILTER(
    LANG(?bookLabel) = "en" &&
    LCASE(REPLACE(REPLACE(STR(?bookLabel), "\\\\s+", " "), "^ | $", "")) = ${title}
  )
  FILTER(
    LANG(?authorLabel) = "en" &&
    LCASE(REPLACE(REPLACE(STR(?authorLabel), "\\\\s+", " "), "^ | $", "")) = ${author}
  )
  ${expectedTmdbId ? `FILTER(STR(?tmdb) = "${expectedTmdbId}")` : ''}
}
LIMIT 1`.trim();
  const response = await fetch(
    `${WIKIDATA}?query=${encodeURIComponent(query)}&format=json`,
    {
      headers: { 'User-Agent': UA, Accept: 'application/sparql-results+json' },
      signal: AbortSignal.timeout(5_000),
    },
  );
  if (!response.ok) throw new Error(`Wikidata verification failed: ${response.status}`);
  const data = await response.json();
  const raw = data.results?.bindings?.[0]?.tmdb?.value;
  const tmdbId = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(tmdbId) || tmdbId < 1) return null;
  const facts = await fetchTmdbFacts(tmdbId);
  return facts ? { ...candidate, hasAdaptation: true, ...facts } : null;
}

async function fetchTmdbFacts(tmdbId: number) {
  const apiKey = Deno.env.get('TMDB_API_KEY');
  if (!apiKey) throw new Error('TMDB is not configured');
  const url = `${TMDB}/movie/${tmdbId}?append_to_response=credits`;
  const headers: Record<string, string> = { Accept: 'application/json' };
  const requestUrl = apiKey.startsWith('eyJ')
    ? url
    : `${url}&api_key=${encodeURIComponent(apiKey)}`;
  if (apiKey.startsWith('eyJ')) headers.Authorization = `Bearer ${apiKey}`;
  const response = await fetch(requestUrl, { headers, signal: AbortSignal.timeout(5_000) });
  if (!response.ok) throw new Error(`TMDB verification failed: ${response.status}`);
  const movie = await response.json();
  const cast = [...(movie.credits?.cast ?? [])]
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
    .filter((member) => member.character && member.name)
    .slice(0, 2);
  if (cast.length !== 2 || !movie.title) return null;
  return {
    tmdbId,
    movieTitle: movie.title,
    releaseYear: movie.release_date ? Number.parseInt(movie.release_date.slice(0, 4), 10) : null,
    director: movie.credits?.crew?.find(
      (member: { job?: string; name?: string }) => member.job === 'Director' && member.name,
    )?.name ?? null,
    moviePosterPath: movie.poster_path ?? null,
    leadActors: cast.map((member) => member.name),
    leadCharacters: cast.map((member) =>
      String(member.character)
        .replace(/\s*\((?:voice|uncredited|archive footage)\)\s*/gi, '')
        .trim()
    ),
    leadProfilePaths: cast.map((member) =>
      typeof member.profile_path === 'string' ? member.profile_path : null
    ),
    leadActorGenders: cast.map((member) => typeof member.gender === 'number' ? member.gender : 0),
  };
}

function sparqlString(value: string): string {
  return `"${
    value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en')
      .replaceAll('\\', '\\\\').replaceAll('"', '\\"')
  }"`;
}
