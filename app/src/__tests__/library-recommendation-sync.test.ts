import { fetchUserLibrary, syncOfflineMutation } from '@/lib/supabase';
import { FunctionsHttpError } from '@supabase/supabase-js';

const mockUpsert = jest.fn();
const mockRange = jest.fn();
const mockOrder = jest.fn();
const mockSelect = jest.fn();
const mockFrom = jest.fn();
const mockGetSession = jest.fn();
const mockRpc = jest.fn();
const mockInvoke = jest.fn();

jest.mock('@supabase/supabase-js', () => ({
  ...jest.requireActual<typeof import('@supabase/supabase-js')>('@supabase/supabase-js'),
  createClient: () => ({
    from: mockFrom,
    rpc: mockRpc,
    functions: { invoke: mockInvoke },
    auth: { getSession: mockGetSession },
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
  mockGetSession.mockResolvedValue({ data: { session: {} }, error: null });
  mockUpsert.mockResolvedValue({ error: null });
  mockRpc.mockResolvedValue({ error: null });
  mockInvoke.mockResolvedValue({ error: null });
  mockSelect.mockReturnValue({ order: mockOrder });
  mockOrder.mockReturnValue({ order: mockOrder, range: mockRange });
  mockFrom.mockImplementation((table: string) =>
    table === 'library_recommendations' ? { upsert: mockUpsert } : { select: mockSelect }
  );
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
      { user_id: 'user-1', isbn13: '9780000000001', recommendation: 'BOTH' },
      { onConflict: 'user_id,isbn13' },
    ],
    [
      { user_id: 'user-1', isbn13: '9780000000001', recommendation: null },
      { onConflict: 'user_id,isbn13' },
    ],
  ]);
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
    tmdb_id: null,
    movie_title: null,
    release_year: null,
    director: null,
    movie_poster_path: null,
    lead_actors: null,
    lead_characters: null,
    setting_hint: null,
    character_hint: null,
    story_premise: null,
    premise_short: null,
    premise_decoys: null,
    premise_keywords: null,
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
