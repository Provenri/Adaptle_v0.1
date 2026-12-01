import { assertEquals } from 'jsr:@std/assert@1';

import { chooseTmdbFallbackId, resolveVerifiedAdaptation } from './adaptation-resolver.ts';
import type { BookCandidate } from './normalize.ts';

const martian = {
  title: 'The Martian',
  publicationYear: 2011,
} as BookCandidate;

Deno.test('TMDB fallback selects one exact chronological title match', () => {
  assertEquals(
    chooseTmdbFallbackId(martian, [
      { id: 286217, title: 'The Martian', release_date: '2015-10-02' },
    ]),
    286217,
  );
});

Deno.test('TMDB fallback rejects ambiguous exact-title matches', () => {
  assertEquals(
    chooseTmdbFallbackId(martian, [
      { id: 286217, title: 'The Martian', release_date: '2015-10-02' },
      { id: 999, title: 'The Martian', release_date: '2016-01-01' },
    ]),
    null,
  );
});

Deno.test('TMDB fallback rejects pre-book releases and inexact titles', () => {
  assertEquals(
    chooseTmdbFallbackId(martian, [
      { id: 1, title: 'The Martian', release_date: '1960-01-01' },
      { id: 2, title: 'Martian', release_date: '2015-01-01' },
    ]),
    null,
  );
});

Deno.test('verified resolution requires a Wikidata book-to-film relationship', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = Deno.env.get('TMDB_API_KEY');
  Deno.env.set('TMDB_API_KEY', 'test-key');
  const urls: string[] = [];
  globalThis.fetch = (input) => {
    const url = input.toString();
    urls.push(url);
    if (url.includes('query.wikidata.org')) {
      const query = new URL(url).searchParams.get('query') ?? '';
      assertEquals(query.includes('wdt:P50'), true);
      assertEquals(query.includes('wdt:P144'), true);
      assertEquals(query.includes('FILTER(STR(?tmdb) = "42")'), true);
      return Promise.resolve(
        new Response(JSON.stringify({
          results: { bindings: [{ tmdb: { value: '42' } }] },
        })),
      );
    }
    return Promise.resolve(
      new Response(JSON.stringify({
        title: 'Verified film',
        release_date: '2000-01-01',
        credits: {
          cast: [
            { name: 'Actor A', character: 'Character A', order: 0 },
            { name: 'Actor B', character: 'Character B', order: 1 },
          ],
          crew: [],
        },
      })),
    );
  };
  try {
    const verified = await resolveVerifiedAdaptation({
      ...martian,
      isbn13: '9780000000001',
      author: 'Andy Weir',
      genre: null,
      coverTheme: 'scifi_teal',
      numberOfPages: null,
      subjects: [],
      source: 'openlibrary_manual',
    }, 42);
    assertEquals(verified?.tmdbId, 42);
    assertEquals(verified?.movieTitle, 'Verified film');
    assertEquals(urls.length, 2);
    urls.length = 0;
    globalThis.fetch = (input) => {
      urls.push(input.toString());
      return Promise.resolve(new Response(JSON.stringify({ results: { bindings: [] } })));
    };
    assertEquals(
      await resolveVerifiedAdaptation({
        ...martian,
        isbn13: '9780000000001',
        author: 'Andy Weir',
        genre: null,
        coverTheme: 'scifi_teal',
        numberOfPages: null,
        subjects: [],
        source: 'openlibrary_manual',
      }),
      null,
    );
    assertEquals(urls.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) Deno.env.delete('TMDB_API_KEY');
    else Deno.env.set('TMDB_API_KEY', originalKey);
  }
});
