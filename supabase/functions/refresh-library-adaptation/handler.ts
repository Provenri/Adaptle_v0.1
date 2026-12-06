import { corsHeaders, errorResponse, jsonResponse } from '../_shared/http.ts';
import type { BookCandidate } from '../booksearch-proxy/normalize.ts';

type Service = { url: string; key: string };
type Resolver = (
  candidate: BookCandidate,
  expectedTmdbId?: number,
) => Promise<BookCandidate | null>;

export async function handleRefresh(
  request: Request,
  service: Service,
  resolve: Resolver,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405);

  try {
    const bearer = request.headers.get('Authorization');
    if (!bearer) return errorResponse('A signed-in session is required', 401);
    const auth = await fetcher(`${service.url}/auth/v1/user`, {
      headers: { apikey: service.key, Authorization: bearer },
    });
    if (!auth.ok) return errorResponse('A signed-in session is required', 401);
    const user = await auth.json();
    if (typeof user.id !== 'string') return errorResponse('A signed-in session is required', 401);

    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 1024) {
      return errorResponse('Request too large', 413);
    }
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      return errorResponse('Invalid request', 400);
    }
    const isbn = input && typeof input === 'object' && 'isbn13' in input ? input.isbn13 : null;
    if (typeof isbn !== 'string' || !/^\d{13}$/.test(isbn)) {
      return errorResponse('A valid ISBN-13 is required', 400);
    }
    const operationId = input && typeof input === 'object' && 'operationId' in input
      ? input.operationId
      : null;
    if (typeof operationId !== 'string' || !/^[A-Za-z0-9._-]{1,100}$/.test(operationId)) {
      return errorResponse('A valid operation ID is required', 400);
    }
    const tmdbId = input && typeof input === 'object' && 'tmdbId' in input ? input.tmdbId : null;
    const movieTitle = input && typeof input === 'object' && 'movieTitle' in input
      ? input.movieTitle
      : null;
    if (
      (tmdbId !== null &&
        (typeof tmdbId !== 'number' || !Number.isSafeInteger(tmdbId) || tmdbId <= 0)) ||
      (movieTitle !== null &&
        (typeof movieTitle !== 'string' || !movieTitle.trim() || movieTitle.length > 300)) ||
      (tmdbId === null && movieTitle === null)
    ) return errorResponse('A valid adaptation selection is required', 400);
    const headers = { apikey: service.key, Authorization: `Bearer ${service.key}` };
    const shelf = new URL(`${service.url}/rest/v1/user_library`);
    shelf.searchParams.set('user_id', `eq.${user.id}`);
    shelf.searchParams.set('isbn13', `eq.${isbn}`);
    shelf.searchParams.set('select', 'isbn13');
    const shelfResponse = await fetcher(shelf, { headers });
    if (!shelfResponse.ok) throw new Error(`Shelf lookup failed: ${shelfResponse.status}`);
    if (!(await shelfResponse.json()).length) {
      return errorResponse('Book is not in your library', 403);
    }

    const catalog = new URL(`${service.url}/rest/v1/catalog_items`);
    catalog.searchParams.set('isbn13', `eq.${isbn}`);
    catalog.searchParams.set(
      'select',
      'isbn13,book_title,author,publication_year,genre,cover_theme,tmdb_id,movie_title',
    );
    const catalogResponse = await fetcher(catalog, {
      headers: { apikey: service.key, Authorization: bearer },
    });
    if (!catalogResponse.ok) throw new Error(`Catalog lookup failed: ${catalogResponse.status}`);
    const row = (await catalogResponse.json())[0];
    if (!row) return errorResponse('Catalog book not found', 404);
    const matchesSelection = (id: number, title: string) =>
      tmdbId !== null ? id === tmdbId : title.trim().toLocaleLowerCase('en') ===
        String(movieTitle).trim().toLocaleLowerCase('en');
    if (row.tmdb_id && row.movie_title) {
      return matchesSelection(row.tmdb_id, row.movie_title)
        ? jsonResponse({ isbn13: isbn })
        : errorResponse('A different adaptation is already in the catalog', 409);
    }
    if (row.tmdb_id || row.movie_title) {
      return errorResponse('Existing adaptation data needs review', 409);
    }
    const candidate: BookCandidate = {
      isbn13: isbn,
      title: row.book_title,
      author: row.author,
      publicationYear: row.publication_year,
      genre: row.genre,
      coverTheme: row.cover_theme,
      numberOfPages: null,
      subjects: [],
      source: 'openlibrary_manual',
    };
    const verified = await resolve(candidate, typeof tmdbId === 'number' ? tmdbId : undefined);
    if (!verified?.tmdbId || !verified.movieTitle) {
      return errorResponse('Unable to verify an adaptation for this book', 422);
    }
    if (!matchesSelection(verified.tmdbId, verified.movieTitle)) {
      return errorResponse('Unable to verify the selected adaptation for this book', 422);
    }
    const updateResponse = await fetcher(`${service.url}/rest/v1/rpc/fill_verified_adaptation`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_user_id: user.id,
        p_isbn13: isbn,
        p_operation_id: operationId,
        p_book_title: row.book_title,
        p_author: row.author,
        p_tmdb_id: verified.tmdbId,
        p_movie_title: verified.movieTitle,
        p_release_year: verified.releaseYear ?? null,
        p_director: verified.director ?? null,
        p_poster_path: verified.moviePosterPath ?? null,
        p_lead_actors: verified.leadActors ?? null,
        p_lead_characters: verified.leadCharacters ?? null,
        p_lead_profile_paths: verified.leadProfilePaths ?? null,
        p_lead_actor_genders: verified.leadActorGenders ?? null,
      }),
    });
    if (!updateResponse.ok) throw new Error(`Catalog update failed: ${updateResponse.status}`);
    if (!(await updateResponse.json())) {
      return errorResponse('The catalog changed during verification; please retry', 409);
    }
    return jsonResponse({ isbn13: isbn });
  } catch (error) {
    console.error('Unable to refresh library adaptation', error);
    return errorResponse('Unable to refresh library adaptation', 502);
  }
}
