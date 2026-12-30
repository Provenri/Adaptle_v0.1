import {
  fetchPopularBooks,
  fetchWallFeed,
  fetchUserLibrary,
  initializeAnonymousSession,
  restoreLibraryBookForPractice,
  searchBookCatalog,
  syncOfflineMutation,
} from '@/lib/supabase';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { fetchJson } from '@/lib/http';
import type { BookCandidate } from '@/data/library-data';
import * as offlineQueue from '@/lib/offline-queue';

jest.mock('@/lib/http', () => ({ fetchJson: jest.fn() }));

const mockUpsert = jest.fn();
const mockDelete = jest.fn();
const mockDeleteEq = jest.fn();
const mockDeleteEqSecond = jest.fn();
const mockRange = jest.fn();
const mockOrder = jest.fn();
const mockSelect = jest.fn();
const mockFrom = jest.fn();
const mockGetSession = jest.fn();
const mockGetUser = jest.fn();
const mockSignOut = jest.fn();
const mockSignInAnonymously = jest.fn();
const mockRpc = jest.fn();
const mockInvoke = jest.fn();

jest.mock('@supabase/supabase-js', () => ({
  ...jest.requireActual<typeof import('@supabase/supabase-js')>('@supabase/supabase-js'),
  createClient: () => ({
    from: mockFrom,
    rpc: mockRpc,
    functions: { invoke: mockInvoke },
    auth: {
      getSession: mockGetSession,
      getUser: mockGetUser,
      signOut: mockSignOut,
      signInAnonymously: mockSignInAnonymously,
    },
  }),
}));

jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: () => undefined,
    set: () => undefined,
    remove: () => undefined,
  }),
}));

beforeAll(() => {
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://test.invalid';
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'test-key';
});

beforeEach(() => {
  jest.clearAllMocks();
  mockRpc.mockReset();
  mockGetSession.mockResolvedValue({ data: { session: {} }, error: null });
  mockGetUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
  mockSignOut.mockResolvedValue({ error: null });
  mockSignInAnonymously.mockResolvedValue({
    data: { session: { access_token: 'fresh-token' } },
    error: null,
  });
  mockUpsert.mockResolvedValue({ error: null });
  mockDelete.mockReturnValue({ eq: mockDeleteEq });
  mockDeleteEq.mockReturnValue({ eq: mockDeleteEqSecond });
  mockDeleteEqSecond.mockReturnValue({ abortSignal: jest.fn().mockResolvedValue({ error: null }) });
  mockRpc.mockResolvedValue({ error: null });
  mockInvoke.mockResolvedValue({ error: null });
  mockSelect.mockReturnValue({ order: mockOrder });
  mockOrder.mockReturnValue({ order: mockOrder, range: mockRange });
  mockFrom.mockImplementation((table: string) =>
    table === 'library_recommendations'
      ? { upsert: mockUpsert, delete: mockDelete }
      : { select: mockSelect }
  );
});

it('recovers a cached session after its production anonymous user was deleted', async () => {
  mockGetSession.mockResolvedValueOnce({
    data: { session: { access_token: 'deleted-user-token' } },
    error: null,
  });
  mockGetUser.mockResolvedValueOnce({
    data: { user: null },
    error: { status: 403, code: 'user_not_found' },
  });

  await expect(initializeAnonymousSession()).resolves.toBe(true);
  expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' });
  expect(mockSignInAnonymously).toHaveBeenCalledTimes(1);
});

it('restores a locally saved book without overwriting an existing shelf entry', async () => {
  const abortSignal = jest.fn().mockResolvedValue({ error: null });
  mockFrom.mockReturnValue({ upsert: mockUpsert });
  mockUpsert.mockReturnValue({ abortSignal });
  const signal = new AbortController().signal;
  await restoreLibraryBookForPractice('9780000000001', signal);
  expect(mockUpsert).toHaveBeenCalledWith(
    { user_id: 'user-1', isbn13: '9780000000001' },
    { onConflict: 'user_id,isbn13', ignoreDuplicates: true }
  );
  expect(abortSignal).toHaveBeenCalledWith(signal);
});

it('reports failures restoring a local book rather than claiming it has no adaptation', async () => {
  const abortSignal = jest.fn().mockResolvedValue({ error: { message: 'Shelf unavailable' } });
  mockFrom.mockReturnValue({ upsert: mockUpsert });
  mockUpsert.mockReturnValue({ abortSignal });
  await expect(
    restoreLibraryBookForPractice('9780000000001', new AbortController().signal)
  ).rejects.toThrow('Unable to sync this saved book for practice: Shelf unavailable');
});

it('preserves a local recommendation without overwriting an existing server recommendation', async () => {
  const abortSignal = jest.fn().mockResolvedValue({ error: null });
  mockFrom.mockReturnValue({ upsert: mockUpsert });
  mockUpsert.mockReturnValue({ abortSignal });
  await restoreLibraryBookForPractice('9780000000001', new AbortController().signal, 'BOTH');
  expect(mockFrom).toHaveBeenCalledWith('library_recommendations');
  expect(mockUpsert).toHaveBeenLastCalledWith(
    { user_id: 'user-1', isbn13: '9780000000001', recommendation: 'BOTH' },
    { onConflict: 'user_id,isbn13', ignoreDuplicates: true }
  );
});

it('keeps a failed recommendation restoration queued for sync', async () => {
  const queue = jest.spyOn(offlineQueue, 'enqueueOfflineMutation');
  const abortSignal = jest
    .fn()
    .mockResolvedValueOnce({ error: null })
    .mockResolvedValueOnce({ error: { message: 'Recommendation unavailable' } });
  mockFrom.mockReturnValue({ upsert: mockUpsert });
  mockUpsert.mockReturnValue({ abortSignal });
  await expect(
    restoreLibraryBookForPractice('9780000000001', new AbortController().signal, 'BOTH')
  ).rejects.toThrow("Unable to sync this book's recommendation: Recommendation unavailable");
  expect(queue).toHaveBeenCalledWith({
    type: 'library-recommendation-update',
    payload: { isbn13: '9780000000001', recommendation: 'BOTH' },
  });
  queue.mockRestore();
});

describe('catalogue-only discovery client', () => {
  const book: BookCandidate = {
    isbn13: '9780000000001',
    title: 'Book',
    author: 'Author',
    coverTheme: 'scifi_teal',
    genre: null,
    numberOfPages: null,
    publicationYear: null,
    subjects: [],
    source: 'openlibrary_manual',
    inCatalog: true,
    tmdbId: 42,
    movieTitle: 'Film',
    settingHint: 'Setting',
    characterHint: 'Characters',
    premiseShort: 'Premise',
    premiseDecoys: ['Different premise', 'Another premise'],
    premiseKeywords: ['One', 'Two'],
  };

  it('returns catalogue adaptations even before their premise content is published', async () => {
    const signal = new AbortController().signal;
    const futureBook = {
      ...book,
      isbn13: '9780000000002',
      hasAdaptation: true,
      premiseAvailable: false,
      settingHint: undefined,
      characterHint: undefined,
      premiseShort: undefined,
      premiseDecoys: undefined,
      premiseKeywords: undefined,
    };
    jest.mocked(fetchJson).mockResolvedValueOnce({
      response: new Response(),
      payload: {
        items: [
          book,
          futureBook,
          { ...book, inCatalog: false },
          { ...book, tmdbId: undefined, hasAdaptation: false },
        ],
      },
    });
    expect(await searchBookCatalog('  Film  ', signal)).toEqual([book, futureBook]);
    expect(fetchJson).toHaveBeenCalledWith(
      'https://test.invalid/functions/v1/booksearch-proxy?action=search&q=Film',
      expect.objectContaining({ signal })
    );
  });

  it('keeps Popular adaptation-only even while an older server returns unadapted books', async () => {
    const row = {
      isbn13: book.isbn13,
      book_title: book.title,
      author: book.author,
      cover_theme: book.coverTheme,
      tmdb_id: 42,
      movie_title: 'Film',
      setting_hint: 'Setting',
      character_hint: 'Characters',
      premise_short: 'Premise',
      premise_decoys: book.premiseDecoys,
      premise_keywords: book.premiseKeywords,
      source: 'organic',
      reader_count: 6,
    };
    mockRpc.mockResolvedValueOnce({
      data: [row, { ...row, isbn13: '9780000000002', tmdb_id: null }],
      error: null,
    });
    expect(await fetchPopularBooks(null)).toEqual([
      expect.objectContaining({ isbn13: book.isbn13, readerCount: 6, rankingSource: 'organic' }),
    ]);
  });

  it('loads and validates a shared Wall feed', async () => {
    const book = {
      isbn13: '9780000000001',
      title: 'Wall book',
      author: 'Wall author',
      publicationYear: 2000,
      genre: 'Drama',
      coverTheme: 'literary_terracotta',
      bookCoverUrl: 'https://example.invalid/book.jpg',
      bookCoverPublisher: 'Publisher',
      tmdbId: 42,
      movieTitle: 'Wall film',
      movieYear: 2010,
      director: 'Director',
      moviePosterPath: '/poster.jpg',
    };
    const payload = {
      slotStart: '2026-12-21T14:00:00+00:00',
      serverTime: '2026-12-21T14:01:00+00:00',
      pairs: [
        {
          id: 'wall:9780000000001',
          source: 'ADAPTLE',
          sharedByAliases: [],
          book,
          latestSnippetAt: '2026-12-21T14:00:00+00:00',
          snippets: [
            {
              id: 'snippet-1',
              type: 'WHY_READ',
              body: 'Read the complete written story.',
              publishedAt: '2026-12-21T14:00:00+00:00',
              connectionCategory: null,
              connectionMode: null,
              partner: null,
            },
          ],
          hasMoreSnippets: false,
          recommendationCount: 0,
        },
      ],
    };
    mockRpc.mockResolvedValueOnce({ data: payload, error: null });

    expect(await fetchWallFeed()).toEqual(payload);
    expect(mockRpc).toHaveBeenCalledWith('get_wall_feed');

    mockRpc.mockResolvedValueOnce({ data: payload, error: null });
    expect(await fetchWallFeed(undefined, true)).toEqual(payload);
    expect(mockRpc).toHaveBeenCalledWith('refresh_wall_feed');
  });
});

it('replaces an edition using the atomic server operation and retries errors', async () => {
  const maybeSingle = jest
    .fn()
    .mockResolvedValue({ data: { isbn13: '9780000000002' }, error: null });
  mockFrom.mockImplementation(() => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }));
  const mutation = {
    id: 'replace',
    type: 'library-replace' as const,
    payload: { isbn13: '9780000000002', oldIsbn13: '9780000000001' },
    createdAt: 1,
  };
  await syncOfflineMutation(mutation, 'user-1');
  expect(mockRpc).toHaveBeenCalledWith('replace_library_edition', {
    p_old_isbn: '9780000000001',
    p_new_isbn: '9780000000002',
    p_operation_id: 'replace',
  });
  const error = new Error('transaction failed');
  mockRpc.mockResolvedValue({ error });
  await expect(syncOfflineMutation(mutation, 'user-1')).rejects.toBe(error);
});

it('sends only the selected adaptation for server verification and surfaces failure', async () => {
  const mutation = {
    id: 'verify',
    type: 'library-adaptation-update' as const,
    payload: { isbn13: '9780000000001', movieTitle: 'untrusted' },
    createdAt: 1,
  };
  await syncOfflineMutation(mutation, 'user-1');
  expect(mockInvoke).toHaveBeenCalledWith('refresh-library-adaptation', {
    body: {
      isbn13: '9780000000001',
      operationId: 'verify',
      tmdbId: null,
      movieTitle: 'untrusted',
    },
  });
  const error = new Error('verification failed');
  mockInvoke.mockResolvedValue({ error });
  await expect(syncOfflineMutation(mutation, 'user-1')).rejects.toBe(error);
  mockInvoke.mockResolvedValue({
    error: new FunctionsHttpError(
      new Response(JSON.stringify({ error: 'Unable to verify an adaptation for this book' }))
    ),
  });
  await expect(syncOfflineMutation(mutation, 'user-1')).rejects.toThrow(
    'Unable to verify an adaptation for this book'
  );
});

it('syncs recommendation changes and clears', async () => {
  await syncOfflineMutation(
    {
      id: 'one',
      type: 'library-recommendation-update',
      payload: { isbn13: '9780000000001', recommendation: 'BOTH' },
      createdAt: 1,
    },
    'user-1'
  );
  await syncOfflineMutation(
    {
      id: 'two',
      type: 'library-recommendation-update',
      payload: { isbn13: '9780000000001', recommendation: null },
      createdAt: 2,
    },
    'user-1'
  );
  expect(mockUpsert.mock.calls).toEqual([
    [
      { user_id: 'user-1', isbn13: '9780000000001', recommendation: 'BOTH', alias: null },
      { onConflict: 'user_id,isbn13' },
    ],
  ]);
  expect(mockDelete).toHaveBeenCalled();
  expect(mockDeleteEq).toHaveBeenCalledWith('user_id', 'user-1');
  expect(mockDeleteEqSecond).toHaveBeenCalledWith('isbn13', '9780000000001');
});

it('surfaces recommendation sync errors for retry', async () => {
  const error = { code: '42501', message: 'not permitted' };
  mockUpsert.mockResolvedValue({ error });
  await expect(
    syncOfflineMutation(
      {
        id: 'one',
        type: 'library-recommendation-update',
        payload: { isbn13: '9780000000001', recommendation: 'BOOK' },
        createdAt: 1,
      },
      'user-1'
    )
  ).rejects.toEqual(error);
});

it('restores a locally saved book before retrying an orphaned recommendation', async () => {
  const recommendationUpsert = jest
    .fn()
    .mockResolvedValueOnce({
      error: {
        code: '23503',
        message: 'violates foreign key constraint "library_recommendations_user_id_isbn13_fkey"',
      },
    })
    .mockResolvedValueOnce({ error: null });
  const shelfUpsert = jest.fn().mockResolvedValue({ error: null });
  mockFrom.mockImplementation((table: string) => {
    if (table === 'catalog_items') {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { isbn13: '9780000000001' }, error: null }),
          }),
        }),
      };
    }
    return { upsert: table === 'user_library' ? shelfUpsert : recommendationUpsert };
  });
  const book = {
    isbn13: '9780000000001',
    title: 'Book',
    author: 'Author',
    genre: null,
    coverTheme: 'literary_terracotta' as const,
    savedAt: 123,
  };
  await syncOfflineMutation(
    {
      id: 'one',
      type: 'library-recommendation-update',
      payload: { isbn13: book.isbn13, recommendation: 'MOVIE' },
      createdAt: 456,
    },
    'user-1',
    () => book
  );
  expect(shelfUpsert).toHaveBeenCalledWith(
    { user_id: 'user-1', isbn13: book.isbn13, saved_at: new Date(123).toISOString() },
    { onConflict: 'user_id,isbn13' }
  );
  expect(recommendationUpsert).toHaveBeenCalledTimes(2);
  expect(shelfUpsert.mock.invocationCallOrder[0]).toBeLessThan(
    recommendationUpsert.mock.invocationCallOrder[1]
  );
});

it('does not retry a recommendation removed while its shelf entry is being restored', async () => {
  const recommendationUpsert = jest.fn().mockResolvedValue({
    error: {
      code: '23503',
      message: 'violates foreign key constraint "library_recommendations_user_id_isbn13_fkey"',
    },
  });
  const shelfUpsert = jest.fn().mockResolvedValue({ error: null });
  mockFrom.mockImplementation((table: string) => {
    if (table === 'catalog_items') {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { isbn13: '9780000000001' }, error: null }),
          }),
        }),
      };
    }
    return { upsert: table === 'user_library' ? shelfUpsert : recommendationUpsert };
  });
  const getBook = jest
    .fn()
    .mockReturnValueOnce({
      isbn13: '9780000000001',
      title: 'Book',
      author: 'Author',
      genre: null,
      coverTheme: 'literary_terracotta',
    })
    .mockReturnValueOnce(undefined);
  await syncOfflineMutation(
    {
      id: 'one',
      type: 'library-recommendation-update',
      payload: { isbn13: '9780000000001', recommendation: 'BOOK' },
      createdAt: 1,
    },
    'user-1',
    getBook
  );
  expect(shelfUpsert).toHaveBeenCalledTimes(1);
  expect(recommendationUpsert).toHaveBeenCalledTimes(1);
});

it('leaves an orphaned recommendation pending when its local book is unavailable', async () => {
  const error = {
    code: '23503',
    message: 'violates foreign key constraint "library_recommendations_user_id_isbn13_fkey"',
  };
  mockUpsert.mockResolvedValue({ error });
  await expect(
    syncOfflineMutation(
      {
        id: 'one',
        type: 'library-recommendation-update',
        payload: { isbn13: '9780000000001', recommendation: 'BOOK' },
        createdAt: 1,
      },
      'user-1',
      () => undefined
    )
  ).rejects.toEqual(error);
  expect(mockFrom).toHaveBeenCalledTimes(1);
});

it('retains the recommendation for retry when restoring its shelf entry fails', async () => {
  const recommendationUpsert = jest.fn().mockResolvedValue({
    error: {
      code: '23503',
      message: 'violates foreign key constraint "library_recommendations_user_id_isbn13_fkey"',
    },
  });
  mockFrom.mockImplementation((table: string) => {
    if (table === 'catalog_items') {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { isbn13: '9780000000001' }, error: null }),
          }),
        }),
      };
    }
    return {
      upsert:
        table === 'user_library'
          ? jest.fn().mockResolvedValue({ error: { code: '42501', message: 'not permitted' } })
          : recommendationUpsert,
    };
  });
  await expect(
    syncOfflineMutation(
      {
        id: 'one',
        type: 'library-recommendation-update',
        payload: { isbn13: '9780000000001', recommendation: 'BOOK' },
        createdAt: 1,
      },
      'user-1',
      () => ({
        isbn13: '9780000000001',
        title: 'Book',
        author: 'Author',
        genre: null,
        coverTheme: 'literary_terracotta',
      })
    )
  ).rejects.toThrow('Unable to restore the saved book for recommendation sync.');
  expect(recommendationUpsert).toHaveBeenCalledTimes(1);
});

it('saves an existing catalog book without sending a reading status', async () => {
  const maybeSingle = jest
    .fn()
    .mockResolvedValue({ data: { isbn13: '9780000000001' }, error: null });
  mockFrom.mockImplementation((table: string) =>
    table === 'catalog_items'
      ? { select: () => ({ eq: () => ({ maybeSingle }) }) }
      : { upsert: mockUpsert }
  );
  await syncOfflineMutation(
    { id: 'save', type: 'library-upsert', payload: { isbn13: '9780000000001' }, createdAt: 1 },
    'user-1'
  );
  expect(mockUpsert).toHaveBeenCalledWith(
    { user_id: 'user-1', isbn13: '9780000000001', saved_at: new Date(1).toISOString() },
    { onConflict: 'user_id,isbn13' }
  );
});

it('loads recommendations and treats an existing shelf without one as unrated', async () => {
  const catalog = {
    book_title: 'Book',
    author: 'Author',
    genre: null,
    cover_theme: 'literary_terracotta',
    publication_year: null,
    tmdb_id: 317091,
    movie_title: 'November Criminals',
    release_year: null,
    director: null,
    movie_poster_path: null,
    lead_actors: ['Ansel Elgort'],
    lead_characters: ['Theo'],
    lead_profile_paths: ['/profile.jpg'],
    lead_actor_genders: [2],
    setting_hint: 'Washington, D.C.',
    character_hint: 'A high-school senior',
    story_premise: 'A student investigates a classmate’s death.',
    premise_short: 'A teen investigates a classmate’s death',
    premise_decoys: ['A false situation.', 'Another false situation.'],
    premise_keywords: ['teen', 'investigation'],
  };
  mockRange.mockResolvedValue({
    error: null,
    data: [
      {
        isbn13: '9780000000001',
        saved_at: '2026-01-01',
        catalog_items: catalog,
        library_recommendations: { recommendation: 'BOTH' },
      },
      {
        isbn13: '9780000000002',
        saved_at: '2026-01-01',
        catalog_items: catalog,
        library_recommendations: null,
      },
    ],
  });
  const books = await fetchUserLibrary();
  expect(books.map((book) => book.recommendation)).toEqual(['BOTH', null]);
  expect(books[0]).toMatchObject({
    tmdbId: 317091,
    movieTitle: 'November Criminals',
    leadActors: ['Ansel Elgort'],
    leadCharacters: ['Theo'],
    leadProfilePaths: ['/profile.jpg'],
    leadActorGenders: [2],
    settingHint: 'Washington, D.C.',
    characterHint: 'A high-school senior',
    storyPremise: 'A student investigates a classmate’s death.',
    premiseShort: 'A teen investigates a classmate’s death',
    premiseDecoys: ['A false situation.', 'Another false situation.'],
    premiseKeywords: ['teen', 'investigation'],
  });
  expect(mockSelect).toHaveBeenCalledWith(
    expect.stringMatching(
      /lead_actors.*setting_hint.*story_premise.*premise_short.*premise_decoys.*premise_keywords/
    )
  );
});

it('rejects invalid recommendation data instead of treating it as unrated', async () => {
  mockRange.mockResolvedValue({
    error: null,
    data: [
      {
        isbn13: '9780000000001',
        saved_at: '2026-01-01',
        catalog_items: { book_title: 'Book' },
        library_recommendations: { recommendation: 'INVALID' },
      },
    ],
  });
  await expect(fetchUserLibrary()).rejects.toThrow('Invalid library recommendation');
});
