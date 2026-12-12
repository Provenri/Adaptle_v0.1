import { corsHeaders, errorResponse, jsonResponse } from '../_shared/http.ts';
import { type BookCandidate, catalogRowToCandidate } from './normalize.ts';

type Service = { supabaseUrl: string; serviceKey: string };

type LibraryIdentity = { isbn13: string; title: string; author: string };
type BatchOptions = {
  excludeIsbns: string[];
  coverFilter: 'any' | 'yes' | 'no';
  libraryFilter: 'any' | 'yes' | 'no';
  libraryBooks: LibraryIdentity[];
};

function isBatchOptions(value: unknown): value is BatchOptions {
  if (!value || typeof value !== 'object') return false;
  const options = value as Record<string, unknown>;
  return Array.isArray(options.excludeIsbns) && options.excludeIsbns.length <= 3 &&
    options.excludeIsbns.every((isbn) => typeof isbn === 'string' && /^\d{13}$/.test(isbn)) &&
    ['any', 'yes', 'no'].includes(String(options.coverFilter)) &&
    ['any', 'yes', 'no'].includes(String(options.libraryFilter)) &&
    Array.isArray(options.libraryBooks) && options.libraryBooks.length <= 10_000 &&
    options.libraryBooks.every((book) =>
      book && typeof book === 'object' &&
      typeof book.isbn13 === 'string' && /^\d{13}$/.test(book.isbn13) &&
      typeof book.title === 'string' && book.title.length <= 1000 &&
      typeof book.author === 'string' && book.author.length <= 1000
    );
}

function bookIdentity(book: { title: string; author: string }): string {
  const normalize = (text: string) =>
    text.normalize('NFKD').toLocaleLowerCase().replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  return `${normalize(book.title)}|${normalize(book.author)}`;
}

function sample(items: BookCandidate[], count: number): BookCandidate[] {
  const remaining = [...items];
  const selected: BookCandidate[] = [];
  while (selected.length < count && remaining.length) {
    const index = Math.floor(Math.random() * remaining.length);
    selected.push(remaining[index]);
    remaining[index] = remaining[remaining.length - 1];
    remaining.pop();
  }
  return selected;
}

function searchTerm(value: string): string {
  return `"*${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}*"`;
}

export function createBookSearchHandler(service?: Service) {
  return async (request: Request): Promise<Response> => {
    if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (request.method !== 'GET' && request.method !== 'POST') {
      return errorResponse('Method not allowed', 405);
    }
    const bearer = request.headers.get('Authorization');
    if (!bearer) return errorResponse('A signed-in session is required', 401);
    try {
      const supabaseUrl = service?.supabaseUrl ?? Deno.env.get('SUPABASE_URL');
      const serviceKey = service?.serviceKey ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
      if (!supabaseUrl || !serviceKey) throw new Error('Supabase is not configured');
      const headers = { apikey: serviceKey, Authorization: bearer };
      const catalogUrl = (findScope = true) => {
        const view = findScope ? 'find_catalogue_adaptations' : 'discoverable_adaptations';
        const url = new URL(`${supabaseUrl}/rest/v1/${view}`);
        url.searchParams.set('select', '*');
        url.searchParams.set('order', 'book_title.asc,isbn13.asc');
        return url;
      };
      const readItems = async (url: URL): Promise<BookCandidate[]> => {
        const response = await fetch(url, { headers, signal: request.signal });
        if (!response.ok) throw new Error(`Catalogue lookup failed: ${response.status}`);
        const rows: Record<string, unknown>[] = await response.json();
        return rows.map(catalogRowToCandidate);
      };
      const params = new URL(request.url).searchParams;
      const action = params.get('action');
      if (request.method === 'POST' && action !== 'random') {
        return errorResponse('POST is only supported for random batches', 405);
      }
      let items: BookCandidate[];
      if (action === 'random' && request.method === 'POST') {
        let options: unknown;
        try {
          options = await request.json();
        } catch {
          return errorResponse('A valid random batch JSON body is required', 400);
        }
        if (!isBatchOptions(options)) {
          return errorResponse(
            'Invalid random batch filters, exclusions, or library identities',
            400,
          );
        }
        const candidates: BookCandidate[] = [];
        const pageSize = 500;
        for (let offset = 0;; offset += pageSize) {
          if (offset >= 10_000) throw new Error('Random batch catalogue exceeds supported size');
          const url = catalogUrl();
          url.searchParams.set(
            'select',
            'isbn13,book_title,author,book_cover_url,google_books_cover_url',
          );
          url.searchParams.set('limit', String(pageSize));
          url.searchParams.set('offset', String(offset));
          const page = await readItems(url);
          candidates.push(...page);
          if (page.length < pageSize) break;
        }
        const libraryIsbns = new Set(options.libraryBooks.map((book) => book.isbn13));
        const libraryIdentities = new Set(options.libraryBooks.map(bookIdentity));
        const seen = new Set<string>();
        const eligible = candidates.filter((candidate) => {
          const hasCover = Boolean(candidate.bookCoverUrl);
          const inLibrary = libraryIsbns.has(candidate.isbn13) ||
            libraryIdentities.has(bookIdentity(candidate));
          if (seen.has(candidate.isbn13)) return false;
          seen.add(candidate.isbn13);
          return (options.coverFilter === 'any' || hasCover === (options.coverFilter === 'yes')) &&
            (options.libraryFilter === 'any' || inLibrary === (options.libraryFilter === 'yes'));
        });
        const excluded = new Set(options.excludeIsbns);
        const picks = sample(eligible.filter((book) => !excluded.has(book.isbn13)), 3);
        picks.push(...sample(
          eligible.filter((book) => excluded.has(book.isbn13)),
          3 - picks.length,
        ));
        if (!picks.length) return jsonResponse({ items: [] });
        const url = catalogUrl();
        url.searchParams.set('isbn13', `in.(${picks.map((book) => book.isbn13).join(',')})`);
        items = await readItems(url);
        items = picks.flatMap((pick) => items.filter((book) => book.isbn13 === pick.isbn13));
      } else if (action === 'search') {
        const query = params.get('q')?.trim() ?? '';
        if (query.length < 2 || query.length > 300) {
          return errorResponse('q must contain 2-300 characters', 400);
        }
        const url = catalogUrl();
        const term = searchTerm(query);
        url.searchParams.set(
          'or',
          `(book_title.ilike.${term},author.ilike.${term},movie_title.ilike.${term})`,
        );
        url.searchParams.set('limit', '10');
        items = await readItems(url);
      } else if (action === 'browse') {
        items = [];
        const pageSize = 500;
        for (let offset = 0; offset < 10_000; offset += pageSize) {
          const url = catalogUrl();
          url.searchParams.set('limit', String(pageSize));
          url.searchParams.set('offset', String(offset));
          const page = await readItems(url);
          items.push(...page);
          if (page.length < pageSize) break;
        }
      } else if (action === 'random') {
        const url = catalogUrl();
        url.searchParams.set('select', 'isbn13');
        url.searchParams.set('limit', '1');
        const response = await fetch(url, {
          headers: { ...headers, Prefer: 'count=exact' },
          signal: request.signal,
        });
        if (!response.ok) throw new Error(`Catalogue count failed: ${response.status}`);
        const total = response.headers.get('content-range')?.split('/')[1];
        if (!total || !/^\d+$/.test(total)) throw new Error('Catalogue count is unavailable');
        const count = Number(total);
        if (count === 0) return jsonResponse({ items: [] });
        const itemUrl = catalogUrl();
        itemUrl.searchParams.set('limit', '1');
        itemUrl.searchParams.set('offset', String(Math.floor(Math.random() * count)));
        items = await readItems(itemUrl);
      } else if (action === 'resolve-adaptation') {
        const isbn13 = params.get('isbn')?.replace(/[^0-9]/g, '') ?? '';
        const title = params.get('title')?.trim();
        const author = params.get('author')?.trim();
        if (!/^\d{13}$/.test(isbn13) && (!title || !author)) {
          return errorResponse('isbn or title and author are required', 400);
        }
        items = [];
        if (/^\d{13}$/.test(isbn13)) {
          const url = catalogUrl();
          url.searchParams.set('isbn13', `eq.${isbn13}`);
          url.searchParams.set('limit', '1');
          items = await readItems(url);
        }
        if (!items.length && title && author) {
          const url = catalogUrl();
          url.searchParams.set('book_title', `ilike.${searchTerm(title.replace(/^the /i, ''))}`);
          url.searchParams.set('author', `ilike.${searchTerm(author.split(/\s+/).at(-1) ?? '')}`);
          url.searchParams.set('limit', '1');
          items = await readItems(url);
        }
      } else {
        return errorResponse('action must be browse, search, random, or resolve-adaptation', 400);
      }
      return jsonResponse({ items });
    } catch (error) {
      console.error('Adaptation catalogue lookup failed', error);
      return errorResponse('Unable to search the adaptation catalogue right now.', 502);
    }
  };
}
