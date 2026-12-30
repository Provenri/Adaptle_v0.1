import { createClient } from '@supabase/supabase-js';
import { act, render, waitFor } from '@testing-library/react-native';
import { useEffect } from 'react';
import { AppState, Text } from 'react-native';

import type { BookCandidate, LibraryBook } from '@/data/library-data';
import type { WallFeed } from '@/data/wall-data';
import { createLibraryStorage } from '@/lib/library-storage';
import { localStorage } from '@/lib/local-storage';
import {
  clearOfflineMutations,
  enqueueOfflineMutation,
  getOfflineMutations,
  PermanentMutationError,
} from '@/lib/offline-queue';
import { queryClient, wallFeedKey } from '@/lib/query-client';
import * as supabase from '@/lib/supabase';
import { AppDataProvider, useLibraryData } from '@/providers/app-data-provider';

jest.mock('react-native-mmkv', () => {
  const values = new Map<string, string>();
  return {
    createMMKV: () => ({
      getString: (key: string) => values.get(key),
      set: (key: string, value: string) => values.set(key, value),
      remove: (key: string) => values.delete(key),
      getAllKeys: () => [...values.keys()],
    }),
  };
});

jest.mock('@/lib/supabase', () => ({
  getSupabaseClient: jest.fn(),
  initializeAnonymousSession: jest.fn(),
  syncOfflineMutation: jest.fn(),
  fetchDailyScores: jest.fn(),
  fetchPracticeScores: jest.fn(),
  fetchUserLibrary: jest.fn(),
  fetchLibraryIsbns: jest.fn(),
  cancelLibraryReplacement: jest.fn(),
  cancelLibraryAdaptationUpdate: jest.fn(),
  deleteDailyScore: jest.fn(),
}));

const first: LibraryBook = {
  isbn13: '9780000000001',
  title: 'First work',
  author: 'First author',
  genre: null,
  coverTheme: 'scifi_teal',
  recommendation: 'BOOK',
};
const second: LibraryBook = { ...first, isbn13: '9780000000003', title: 'Second work' };
const third: LibraryBook = { ...first, isbn13: '9780000000004', title: 'Third work' };
const added: LibraryBook = { ...first, isbn13: '9780000000005', title: 'Added work' };
const replacement: LibraryBook = {
  ...first,
  isbn13: '9780000000002',
  tmdbId: 42,
  movieTitle: 'First film',
  storyPremise: 'The canonical premise.',
};
const adapted: LibraryBook = { ...second, tmdbId: 43, movieTitle: 'Second film' };
const initialBooks = [first, second, third];
const replacedBooks = [replacement, second, third];
const client = createClient('https://test.invalid', 'test-key', {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const authenticated = {
  data: {
    user: {
      id: 'test-user',
      aud: 'authenticated',
      app_metadata: {},
      user_metadata: {},
      created_at: '2026-11-20T00:00:00.000Z',
    },
  },
  error: null,
} satisfies Awaited<ReturnType<typeof client.auth.getUser>>;

function candidate(book: LibraryBook): BookCandidate {
  return {
    ...book,
    numberOfPages: null,
    publicationYear: book.publicationYear ?? null,
    subjects: [],
    source: 'openlibrary_manual',
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

let library: ReturnType<typeof useLibraryData>;
let view: Awaited<ReturnType<typeof render>> | undefined;
let environment: ReturnType<typeof jest.replaceProperty>;

function Probe() {
  const value = useLibraryData();
  useEffect(() => {
    library = value;
  }, [value]);
  return <Text>{value.isLibraryLoading ? 'Syncing' : 'Ready'}</Text>;
}

async function mount() {
  view = await render(
    <AppDataProvider>
      <Probe />
    </AppDataProvider>
  );
  await view.findByText('Ready');
}

async function queueReplacement() {
  await act(() => library.updateSavedBook(first, candidate(replacement)));
}

async function syncSuccessfully() {
  await act(() => library.retrySync());
  await waitFor(() => {
    expect(getOfflineMutations()).toEqual([]);
    expect(library.libraryError).toBeNull();
  });
}

function expectShelf(expected: LibraryBook[]) {
  expect(library.books).toHaveLength(expected.length);
  for (const book of expected) {
    expect(library.books.find((saved) => saved.isbn13 === book.isbn13)).toMatchObject(book);
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  for (const value of Object.values(supabase)) {
    if (jest.isMockFunction(value)) value.mockReset();
  }
  view = undefined;
  environment = jest.replaceProperty(process.env, 'NODE_ENV', 'development');
  createLibraryStorage().write(initialBooks);
  clearOfflineMutations();
  localStorage.set('daily-scores-v1', []);
  localStorage.set('practice-scores-v1', []);
  jest.spyOn(queryClient, 'prefetchQuery').mockResolvedValue(undefined);
  jest.spyOn(client.auth, 'getUser').mockResolvedValue(authenticated);
  jest.mocked(supabase.getSupabaseClient).mockReturnValue(client);
  jest.mocked(supabase.initializeAnonymousSession).mockResolvedValue(false);
  jest.mocked(supabase.syncOfflineMutation).mockResolvedValue(undefined);
  jest.mocked(supabase.fetchDailyScores).mockResolvedValue([]);
  jest.mocked(supabase.fetchPracticeScores).mockResolvedValue([]);
  jest.mocked(supabase.fetchUserLibrary).mockResolvedValue(initialBooks);
  jest
    .mocked(supabase.fetchLibraryIsbns)
    .mockResolvedValue(initialBooks.map((book) => book.isbn13));
  jest.mocked(supabase.cancelLibraryReplacement).mockResolvedValue(false);
  jest.mocked(supabase.cancelLibraryAdaptationUpdate).mockResolvedValue(false);
});

afterEach(async () => {
  await view?.unmount();
  await queryClient.cancelQueries();
  queryClient.clear();
  environment.restore();
  jest.restoreAllMocks();
});

describe('canonical Library sync snapshots', () => {
  it('updates a matching Wall count immediately when a Library recommendation is cleared', async () => {
    await mount();
    queryClient.setQueryData<WallFeed>(wallFeedKey, {
      slotStart: '2026-12-30T11:00:00.000Z',
      serverTime: '2026-12-30T11:00:00.000Z',
      pairs: [
        {
          id: 'wall:9780000000001',
          source: 'ADAPTLE',
          sharedByAliases: [],
          book: first,
          latestSnippetAt: '2026-12-30T11:00:00.000Z',
          snippets: [],
          hasMoreSnippets: false,
          recommendationCount: 3,
        },
      ],
    });

    await act(() => library.updateRecommendation(first.isbn13, null));

    expect(queryClient.getQueryData<WallFeed>(wallFeedKey)?.pairs[0]?.recommendationCount).toBe(2);
    expect(library.books.find((book) => book.isbn13 === first.isbn13)?.recommendation).toBeNull();
  });

  it.each(['replacement', 'adaptation'])(
    'reuses the validated %s snapshot instead of downloading it again',
    async (kind) => {
      await mount();
      const fetch = jest.mocked(supabase.fetchUserLibrary).mockClear();
      const remote = kind === 'replacement' ? replacedBooks : [first, adapted, third];
      fetch.mockResolvedValue(remote);
      await act(() =>
        library.updateSavedBook(
          kind === 'replacement' ? first : second,
          candidate(kind === 'replacement' ? replacement : adapted)
        )
      );
      await syncSuccessfully();
      expect(fetch).toHaveBeenCalledTimes(1);
      expectShelf(remote);
      expect(library.pendingUpdateIsbns).toEqual([]);
    }
  );

  it('reuses only the last snapshot when several verified updates share a batch', async () => {
    await mount();
    const fetch = jest.mocked(supabase.fetchUserLibrary).mockClear();
    fetch.mockResolvedValueOnce(replacedBooks).mockResolvedValue([replacement, adapted, third]);
    await queueReplacement();
    await act(() => library.updateSavedBook(second, candidate(adapted)));
    await syncSuccessfully();
    expect(fetch).toHaveBeenCalledTimes(2);
    expectShelf([replacement, adapted, third]);
  });

  it.each(['upsert', 'delete', 'recommendation'])(
    'downloads a fresh snapshot after a later %s in the batch',
    async (kind) => {
      await mount();
      const canonicalAdded = { ...added, bookCoverUrl: 'https://example.invalid/canonical.webp' };
      const canonicalThird = { ...third, recommendation: 'MOVIE' as const };
      const remote =
        kind === 'upsert'
          ? [...replacedBooks, canonicalAdded]
          : kind === 'delete'
            ? [replacement, second]
            : [replacement, second, canonicalThird];
      const fetch = jest.mocked(supabase.fetchUserLibrary).mockClear();
      fetch.mockResolvedValueOnce(replacedBooks).mockResolvedValue(remote);
      await queueReplacement();
      if (kind === 'upsert') {
        enqueueOfflineMutation({ type: 'library-upsert', payload: { ...candidate(added) } });
      } else if (kind === 'delete') {
        enqueueOfflineMutation({ type: 'library-delete', payload: { isbn13: third.isbn13 } });
      } else {
        enqueueOfflineMutation({
          type: 'library-recommendation-update',
          payload: { isbn13: third.isbn13, recommendation: 'MOVIE' },
        });
      }
      await syncSuccessfully();
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(library.books.find((book) => book.isbn13 === replacement.isbn13)).toEqual(replacement);
      if (kind === 'upsert') {
        expect(library.books.find((book) => book.isbn13 === added.isbn13)).toMatchObject(
          canonicalAdded
        );
      } else if (kind === 'delete') {
        expect(library.books.some((book) => book.isbn13 === third.isbn13)).toBe(false);
      } else {
        expect(library.books.find((book) => book.isbn13 === third.isbn13)?.recommendation).toBe(
          'MOVIE'
        );
      }
    }
  );

  it('reuses a verified snapshot when only score writes follow it', async () => {
    await mount();
    const fetch = jest
      .mocked(supabase.fetchUserLibrary)
      .mockClear()
      .mockResolvedValue(replacedBooks);
    const scores = jest.mocked(supabase.fetchPracticeScores).mockClear();
    await queueReplacement();
    enqueueOfflineMutation({
      type: 'practice-score-upsert',
      payload: { isbn13: third.isbn13, points: 3, completedAt: '2026-11-20T18:00:00.000Z' },
    });
    await syncSuccessfully();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(scores).toHaveBeenCalledTimes(1);
  });

  it('does not treat a permanently discarded later write as snapshot coverage', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await mount();
    const fresh = { ...replacement, storyPremise: 'The latest canonical premise.' };
    const fetch = jest.mocked(supabase.fetchUserLibrary).mockClear();
    fetch.mockResolvedValueOnce(replacedBooks).mockResolvedValue([fresh, second, third]);
    jest.mocked(supabase.syncOfflineMutation).mockImplementation(async (mutation) => {
      if (mutation.type === 'library-upsert') throw new PermanentMutationError('Rejected save');
    });
    await queueReplacement();
    enqueueOfflineMutation({ type: 'library-upsert', payload: { ...candidate(added) } });
    await syncSuccessfully();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(library.books.find((book) => book.isbn13 === replacement.isbn13)?.storyPremise).toBe(
      fresh.storyPremise
    );
    expect(warn).toHaveBeenCalled();
  });

  it('retains failed reconciliation for retry and clears the error after fresh recovery', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await mount();
    const fetch = jest.mocked(supabase.fetchUserLibrary).mockClear();
    fetch.mockResolvedValueOnce(initialBooks).mockResolvedValue(replacedBooks);
    await queueReplacement();
    await act(() => library.retrySync());
    await waitFor(() =>
      expect(library.libraryError).toContain('Some changes could not be synced.')
    );
    expect(getOfflineMutations()).toHaveLength(1);
    expect(library.books.some((book) => book.isbn13 === first.isbn13)).toBe(true);
    await syncSuccessfully();
    expect(fetch).toHaveBeenCalledTimes(3);
    expectShelf(replacedBooks);
    expect(warn).toHaveBeenCalled();
  });

  it('keeps concurrent local changes when an update snapshot becomes stale', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await mount();
    const snapshot = deferred<LibraryBook[]>();
    const fetch = jest.mocked(supabase.fetchUserLibrary).mockClear();
    fetch
      .mockReturnValueOnce(snapshot.promise)
      .mockResolvedValueOnce(replacedBooks)
      .mockResolvedValue([replacement, second]);
    await queueReplacement();
    await act(() => library.retrySync());
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await act(() => library.removeBook(third.isbn13));
    await act(() => snapshot.resolve(replacedBooks));
    await waitFor(() =>
      expect(library.libraryError).toContain('The library changed while updating.')
    );
    expect(library.books.some((book) => book.isbn13 === third.isbn13)).toBe(false);
    expect(getOfflineMutations()).toHaveLength(2);
    await syncSuccessfully();
    expect(fetch).toHaveBeenCalledTimes(3);
    expectShelf([replacement, second]);
    expect(warn).toHaveBeenCalled();
  });

  it('checks snapshot coverage again after other refreshes await concurrent edits', async () => {
    await mount();
    const scores = deferred<Awaited<ReturnType<typeof supabase.fetchPracticeScores>>>();
    jest.mocked(supabase.fetchPracticeScores).mockReturnValueOnce(scores.promise);
    const fresh = { ...replacement, storyPremise: 'Refreshed after a concurrent edit.' };
    const fetch = jest.mocked(supabase.fetchUserLibrary).mockClear();
    fetch.mockResolvedValueOnce(replacedBooks).mockResolvedValue([fresh, second]);
    await queueReplacement();
    enqueueOfflineMutation({
      type: 'practice-score-upsert',
      payload: { isbn13: third.isbn13, points: 3, completedAt: '2026-11-20T18:00:00.000Z' },
    });
    const practiceFetch = jest.mocked(supabase.fetchPracticeScores).mockClear();
    await act(() => library.retrySync());
    await waitFor(() => expect(practiceFetch).toHaveBeenCalledTimes(1));
    await act(() => library.removeBook(third.isbn13));
    await act(() => scores.resolve([]));
    await waitFor(() =>
      expect(library.books.find((book) => book.isbn13 === replacement.isbn13)?.storyPremise).toBe(
        fresh.storyPremise
      )
    );
    expect(getOfflineMutations()).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(library.books.some((book) => book.isbn13 === third.isbn13)).toBe(false);
  });

  it('refreshes canonical metadata for a Library write queued late during authentication', async () => {
    await mount();
    const authentication = deferred<typeof authenticated>();
    jest.spyOn(client.auth, 'getUser').mockReturnValueOnce(authentication.promise);
    const canonical = { ...added, bookCoverUrl: 'https://example.invalid/server.webp' };
    const fetch = jest
      .mocked(supabase.fetchUserLibrary)
      .mockClear()
      .mockResolvedValue([...initialBooks, canonical]);
    enqueueOfflineMutation({
      type: 'daily-score-upsert',
      payload: { puzzleDate: '2026-11-20', totalPoints: 15, roundBreakdown: [3, 2, 1, 3, 3, 3] },
    });
    await act(() => library.retrySync());
    await act(() => library.saveBook(candidate(added)));
    await act(() => authentication.resolve(authenticated));
    await waitFor(() =>
      expect(library.books.find((book) => book.isbn13 === added.isbn13)?.bookCoverUrl).toBe(
        canonical.bookCoverUrl
      )
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(getOfflineMutations()).toEqual([]);
  });

  it('reconciles an already-committed replacement when its failed read is cancelled', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await mount();
    const fetch = jest.mocked(supabase.fetchUserLibrary).mockClear();
    fetch.mockRejectedValueOnce(new Error('Read interrupted')).mockResolvedValue(replacedBooks);
    await queueReplacement();
    const operation = getOfflineMutations()[0];
    await act(() => library.retrySync());
    await waitFor(() => expect(library.libraryError).toContain('Read interrupted'));
    jest.mocked(supabase.cancelLibraryReplacement).mockResolvedValue(true);
    jest
      .mocked(supabase.fetchLibraryIsbns)
      .mockResolvedValue(replacedBooks.map((book) => book.isbn13));
    await act(() => library.cancelPendingUpdate(first.isbn13));
    await waitFor(() => expect(library.libraryError).toBeNull());
    expect(supabase.cancelLibraryReplacement).toHaveBeenCalledWith(
      first.isbn13,
      replacement.isbn13,
      operation.id
    );
    expectShelf(replacedBooks);
    expect(getOfflineMutations()).toEqual([]);
    expect(warn).toHaveBeenCalled();
  });

  it('keeps launch, foreground, and explicit Library refreshes as fresh reads', async () => {
    enqueueOfflineMutation({
      type: 'library-replace',
      payload: { ...candidate(replacement), oldIsbn13: first.isbn13 },
    });
    const fetch = jest.mocked(supabase.fetchUserLibrary).mockResolvedValue(replacedBooks);
    const subscription = jest.spyOn(AppState, 'addEventListener');
    await mount();
    expect(fetch).toHaveBeenCalledTimes(2);
    const listener = subscription.mock.calls.find(([event]) => event === 'change')?.[1];
    if (!listener) throw new Error('Missing foreground listener');
    await act(() => listener('active'));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    await act(() => library.refreshLibrary());
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('clears a stale error after an empty successful sync without downloading the shelf', async () => {
    await mount();
    const fetch = jest.mocked(supabase.fetchUserLibrary).mockClear();
    await act(() => library.updateSavedBook(first, candidate(first)));
    expect(library.libraryError).not.toBeNull();
    await syncSuccessfully();
    expect(fetch).not.toHaveBeenCalled();
  });
});
