import { assertEquals } from 'jsr:@std/assert@1';

import { chooseTmdbFallbackId } from './adaptation-resolver.ts';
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
