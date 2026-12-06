import { assertEquals, assertMatch } from 'jsr:@std/assert@1';
import { handleRefresh } from './handler.ts';
import type { BookCandidate } from '../booksearch-proxy/normalize.ts';

const service = { url: 'https://supabase.invalid', key: 'test-service-key' };
const isbn13 = '9780000000001';
const row = {
  isbn13,
  book_title: 'Server title',
  author: 'Server author',
  publication_year: 1990,
  genre: null,
  cover_theme: 'literary_terracotta',
  tmdb_id: null,
  movie_title: null,
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const request = (
  body: unknown = { isbn13, operationId: 'update-1', tmdbId: 42, movieTitle: null },
  authorization = 'Bearer test-user',
) =>
  new Request('https://edge.invalid', {
    method: 'POST',
    headers: { Authorization: authorization },
    body: JSON.stringify(body),
  });

Deno.test('requires authentication and ownership before resolving or updating', async () => {
  let resolutionCalled = false;
  const resolve = (_candidate: BookCandidate) => {
    resolutionCalled = true;
    return Promise.resolve(null);
  };
  let calls = 0;
  const fetcher: typeof fetch = (_url, _init) => {
    calls++;
    return Promise.resolve(calls === 1 ? json({ id: 'user-1' }) : json([]));
  };
  const missingAuth = await handleRefresh(
    new Request('https://edge.invalid', { method: 'POST' }),
    service,
    resolve,
    fetcher,
  );
  assertEquals(missingAuth.status, 401);
  assertEquals(calls, 0);
  const forbidden = await handleRefresh(request(), service, resolve, fetcher);
  assertEquals(forbidden.status, 403);
  assertEquals(calls, 2);
  assertEquals(resolutionCalled, false);
});

Deno.test('uses stored identity and only verified adaptation fields', async () => {
  let resolved: BookCandidate | undefined;
  let update: Record<string, unknown> | undefined;
  const fetcher: typeof fetch = (input, init) => {
    const url = input.toString();
    if (url.endsWith('/auth/v1/user')) return Promise.resolve(json({ id: 'user-1' }));
    if (url.includes('/user_library')) {
      assertMatch(url, /user_id=eq\.user-1/);
      return Promise.resolve(json([{ isbn13 }]));
    }
    if (url.includes('/catalog_items')) {
      assertEquals(new Headers(init?.headers).get('Authorization'), 'Bearer test-user');
      return Promise.resolve(json([row]));
    }
    if (url.endsWith('/rpc/fill_verified_adaptation')) {
      update = JSON.parse(String(init?.body));
      return Promise.resolve(json(true));
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  const response = await handleRefresh(
    request({
      isbn13,
      operationId: 'update-1',
      title: 'Forged title',
      tmdbId: 42,
      storyPremise: 'forged',
    }),
    service,
    (candidate) => {
      resolved = candidate;
      return Promise.resolve({
        ...candidate,
        tmdbId: 42,
        movieTitle: 'Verified film',
        leadActors: ['Actor A', 'Actor B'],
      });
    },
    fetcher,
  );
  assertEquals(response.status, 200);
  assertEquals(resolved?.title, row.book_title);
  assertEquals(resolved?.author, row.author);
  assertEquals(update, {
    p_user_id: 'user-1',
    p_isbn13: isbn13,
    p_operation_id: 'update-1',
    p_book_title: 'Server title',
    p_author: 'Server author',
    p_tmdb_id: 42,
    p_movie_title: 'Verified film',
    p_release_year: null,
    p_director: null,
    p_poster_path: null,
    p_lead_actors: ['Actor A', 'Actor B'],
    p_lead_characters: null,
    p_lead_profile_paths: null,
    p_lead_actor_genders: null,
  });
});

Deno.test('does not claim success when verification or the conditional update fails', async () => {
  let updateCalls = 0;
  const fetcher: typeof fetch = (input) => {
    const url = input.toString();
    if (url.endsWith('/auth/v1/user')) return Promise.resolve(json({ id: 'user-1' }));
    if (url.includes('/user_library')) return Promise.resolve(json([{ isbn13 }]));
    if (url.includes('/catalog_items')) return Promise.resolve(json([row]));
    updateCalls++;
    return Promise.resolve(json(false));
  };
  const unresolved = await handleRefresh(request(), service, () => Promise.resolve(null), fetcher);
  assertEquals(unresolved.status, 422);
  assertEquals(updateCalls, 0);
  const conflict = await handleRefresh(
    request(),
    service,
    (candidate) => Promise.resolve({ ...candidate, tmdbId: 42, movieTitle: 'Verified film' }),
    fetcher,
  );
  assertEquals(conflict.status, 409);
  assertEquals(updateCalls, 1);
});

Deno.test('leaves existing or partial adaptation facts alone', async () => {
  let resolved = false;
  const resolve = (_candidate: BookCandidate) => {
    resolved = true;
    return Promise.resolve(null);
  };
  const makeFetcher = (catalog: object): typeof fetch => (input) => {
    const url = input.toString();
    if (url.endsWith('/auth/v1/user')) return Promise.resolve(json({ id: 'user-1' }));
    if (url.includes('/user_library')) return Promise.resolve(json([{ isbn13 }]));
    return Promise.resolve(json([catalog]));
  };
  assertEquals(
    (await handleRefresh(
      request(),
      service,
      resolve,
      makeFetcher({
        ...row,
        tmdb_id: 42,
        movie_title: 'Existing film',
      }),
    )).status,
    200,
  );
  assertEquals(
    (await handleRefresh(
      request(),
      service,
      resolve,
      makeFetcher({ ...row, movie_title: 'Existing' }),
    ))
      .status,
    409,
  );
  assertEquals(resolved, false);
});

Deno.test('rejects a resolved or existing film that differs from the selected adaptation', async () => {
  const fetcher: typeof fetch = (input) => {
    const url = input.toString();
    if (url.endsWith('/auth/v1/user')) return Promise.resolve(json({ id: 'user-1' }));
    if (url.includes('/user_library')) return Promise.resolve(json([{ isbn13 }]));
    if (url.includes('/catalog_items')) return Promise.resolve(json([row]));
    throw new Error('Unverified film must not be written');
  };
  const response = await handleRefresh(
    request(),
    service,
    (candidate) => Promise.resolve({ ...candidate, tmdbId: 99, movieTitle: 'Different film' }),
    fetcher,
  );
  assertEquals(response.status, 422);
});
