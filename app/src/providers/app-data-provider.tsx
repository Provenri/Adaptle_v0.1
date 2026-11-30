import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, Platform } from 'react-native';

import { type BookCandidate, type LibraryBook, type ShelfStatus } from '@/data/library-data';
import { fetchDailyPuzzle, type ProductionDailyPuzzle } from '@/lib/daily-puzzle';
import {
  clearOfflineMutations,
  createSyncRunner,
  enqueueOfflineMutation,
  flushOfflineMutations,
  getOfflineMutations,
  type OfflineMutation,
} from '@/lib/offline-queue';
import { persistQueryCache, queryClient } from '@/lib/query-client';
import { localStorage } from '@/lib/local-storage';
import {
  fetchDailyScores,
  fetchPracticeScores,
  deleteDailyScore,
  fetchUserLibrary,
  getSupabaseClient,
  initializeAnonymousSession,
  syncOfflineMutation,
} from '@/lib/supabase';
import { calculateStreak, mergeDailyScores, type DailyScore } from '@/lib/scores';
import { mergePracticeScores, type PracticeScore } from '@/lib/practice-scores';

const LIBRARY_KEY = 'library-v1';
const SCORES_KEY = 'daily-scores-v1';
const PRACTICE_SCORES_KEY = 'practice-scores-v1';

type LibraryContextValue = {
  books: LibraryBook[];
  libraryError: string | null;
  isLibraryLoading: boolean;
  saveBook: (
    candidate: Omit<
      BookCandidate,
      'numberOfPages' | 'publicationYear' | 'subjects' | 'source' | 'tmdbId'
    > & {
      publicationYear?: number | null;
      tmdbId?: number | null;
    },
    status?: ShelfStatus
  ) => void;
  updateStatus: (isbn13: string, status: ShelfStatus) => void;
  removeBook: (isbn13: string) => void;
  reorderBook: (isbn13: string, targetIsbn13: string) => void;
  refreshLibrary: () => Promise<void>;
};

type ScoresContextValue = {
  scores: DailyScore[];
  practiceScores: PracticeScore[];
  currentStreak: number;
  saveScore: (score: DailyScore) => void;
  savePracticeScore: (score: PracticeScore) => void;
  resetTodayScore: (puzzleDate: string) => Promise<void>;
};

const LibraryContext = createContext<LibraryContextValue | null>(null);
const ScoresContext = createContext<ScoresContextValue | null>(null);

export function AppDataProvider({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <LibraryProvider>{children}</LibraryProvider>
    </QueryClientProvider>
  );
}

function LibraryProvider({ children }: { children: ReactNode }) {
  const [books, setBooks] = useState<LibraryBook[]>(() =>
    Platform.OS === 'web'
      ? []
      : (localStorage.get<LibraryBook[]>(LIBRARY_KEY) ?? []).filter(
          (book) => (book as { status: string }).status !== 'SNOOZE'
        )
  );
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [isLibraryLoading, setIsLibraryLoading] = useState(process.env.NODE_ENV !== 'test');
  const [scores, setScores] = useState<DailyScore[]>(
    () => (Platform.OS === 'web' ? [] : (localStorage.get<DailyScore[]>(SCORES_KEY) ?? []))
  );
  const [practiceScores, setPracticeScores] = useState<PracticeScore[]>(
    () =>
      Platform.OS === 'web' ? [] : (localStorage.get<PracticeScore[]>(PRACTICE_SCORES_KEY) ?? [])
  );
  const localDataHydratedRef = useRef(Platform.OS !== 'web');
  const syncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    queueMicrotask(() => {
      setBooks(
        (localStorage.get<LibraryBook[]>(LIBRARY_KEY) ?? []).filter(
          (book) => (book as { status: string }).status !== 'SNOOZE'
        )
      );
      setScores(localStorage.get<DailyScore[]>(SCORES_KEY) ?? []);
      setPracticeScores(localStorage.get<PracticeScore[]>(PRACTICE_SCORES_KEY) ?? []);
      localDataHydratedRef.current = true;
    });
  }, []);

  useEffect(() => {
    if (!localDataHydratedRef.current) return;
    localStorage.set(LIBRARY_KEY, books);
  }, [books]);

  useEffect(() => {
    if (!localDataHydratedRef.current) return;
    localStorage.set(SCORES_KEY, scores);
  }, [scores]);

  useEffect(() => {
    if (!localDataHydratedRef.current) return;
    localStorage.set(PRACTICE_SCORES_KEY, practiceScores);
  }, [practiceScores]);

  useEffect(() => {
    const unsubscribe = queryClient.getQueryCache().subscribe(() => {
      persistQueryCache();
    });
    void queryClient.prefetchQuery({
      queryKey: ['daily-puzzle', 'today'],
      queryFn: ({ signal }) => fetchDailyPuzzle(signal),
    });

    return unsubscribe;
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV === 'test' || !getSupabaseClient()) return;

    let disposed = false;
    let refreshRequested = true;
    const sync = async () => {
      const refresh = refreshRequested;
      refreshRequested = false;
      try {
        await initializeAnonymousSession();
        const pending = getOfflineMutations();
        if (pending.length > 0) {
          const supabase = getSupabaseClient();
          if (!supabase) throw new Error('Supabase is not configured');
          const {
            data: { user },
            error,
          } = await supabase.auth.getUser();
          if (error) throw error;
          if (!user) throw new Error('A signed-in user is required to sync local data');
          await flushOfflineMutations((mutation) => syncOfflineMutation(mutation, user.id));
        }
        const { refreshDaily, refreshPractice, refreshLibrary } = getSyncRefreshTargets(
          pending,
          refresh
        );
        if (!refreshDaily && !refreshPractice && !refreshLibrary) return;
        const [remoteScores, remotePracticeScores, remoteLibrary] = await Promise.all([
          refreshDaily ? fetchDailyScores() : null,
          refreshPractice ? fetchPracticeScores() : null,
          refreshLibrary ? fetchUserLibrary() : null,
        ]);
        if (disposed) return;
        if (remoteScores) setScores((localScores) => mergeDailyScores(localScores, remoteScores));
        if (remotePracticeScores) {
          setPracticeScores((localScores) => mergePracticeScores(localScores, remotePracticeScores));
        }
        if (remoteLibrary) {
          setBooks((localLibrary) =>
            preserveLibraryOrder(
              overlayPendingLibraryMutations(mergeRemoteLibrary(remoteLibrary, localLibrary)),
              localLibrary
            )
          );
        }
        setLibraryError(null);
      } catch (error) {
        refreshRequested = true;
        if (!disposed) {
          setLibraryError(error instanceof Error ? error.message : 'Unable to sync your library.');
        }
        console.warn('Unable to sync Adaptle local data; queued changes remain pending.', error);
      } finally {
        if (!disposed) setIsLibraryLoading(false);
      }
    };
    const runner = createSyncRunner(sync);
    syncRef.current = runner.request;
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        refreshRequested = true;
        syncRef.current();
      }
    });
    syncRef.current();
    return () => {
      disposed = true;
      runner.stop();
      syncRef.current = () => undefined;
      subscription.remove();
      if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
      syncTimeoutRef.current = null;
    };
  }, []);

  const scheduleSync = useCallback(() => {
    if (process.env.NODE_ENV === 'test') return;
    if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
    syncTimeoutRef.current = setTimeout(() => {
      syncTimeoutRef.current = null;
      syncRef.current();
    }, 500);
  }, []);

  const refreshLibrary = useCallback(async () => {
    const remoteLibrary = await fetchUserLibrary();
    setBooks((localLibrary) =>
      preserveLibraryOrder(
        overlayPendingLibraryMutations(mergeRemoteLibrary(remoteLibrary, localLibrary)),
        localLibrary
      )
    );
  }, []);

  const libraryValue = useMemo<LibraryContextValue>(
    () => ({
      books,
      libraryError,
      isLibraryLoading,
      saveBook: (candidate, status = 'TO_BE_READ') => {
        setBooks((current) => upsertBookAtFront(current, candidate, status));
        enqueueOfflineMutation({
          type: 'library-upsert',
          payload: { ...candidate, status },
        });
        scheduleSync();
      },
      updateStatus: (isbn13, status) => {
        setBooks((current) => updateBookStatus(current, isbn13, status));
        const book = books.find((item) => item.isbn13 === isbn13);
        if (book) {
          enqueueOfflineMutation({
            type: 'library-status-update',
            payload: { isbn13, status },
          });
          scheduleSync();
        }
      },
      removeBook: (isbn13) => {
        setBooks((current) => current.filter((book) => book.isbn13 !== isbn13));
        enqueueOfflineMutation({
          type: 'library-delete',
          payload: { isbn13 },
        });
        scheduleSync();
      },
      reorderBook: (isbn13, targetIsbn13) => {
        setBooks((current) => reorderLibraryBook(current, isbn13, targetIsbn13));
      },
      refreshLibrary,
    }),
    [books, isLibraryLoading, libraryError, refreshLibrary, scheduleSync]
  );

  const scoresValue = useMemo<ScoresContextValue>(
    () => ({
      scores,
      practiceScores,
      currentStreak: calculateStreak(scores),
      saveScore: (score) => {
        setScores((current) => mergeDailyScores(current, [score]));
        enqueueOfflineMutation({
          type: 'daily-score-upsert',
          payload: {
            puzzleDate: score.puzzleDate,
            totalPoints: score.totalPoints,
            roundBreakdown: score.roundBreakdown,
          },
        });
        scheduleSync();
      },
      savePracticeScore: (score) => {
        setPracticeScores((current) => mergePracticeScores(current, [score]));
        enqueueOfflineMutation({
          id: score.id,
          type: 'practice-score-upsert',
          payload: {
            isbn13: score.isbn13,
            points: score.points,
            completedAt: score.completedAt,
          },
        });
        scheduleSync();
      },
      resetTodayScore: async (puzzleDate) => {
        if (!__DEV__) return;
        await deleteDailyScore(puzzleDate);
        setScores((current) => current.filter((score) => score.puzzleDate !== puzzleDate));
        const pending = getOfflineMutations().filter(
          (mutation) =>
            mutation.type !== 'daily-score-upsert' || mutation.payload.puzzleDate !== puzzleDate
        );
        if (pending.length === getOfflineMutations().length) return;
        clearOfflineMutations();
        pending.forEach((mutation) => enqueueOfflineMutation(mutation));
      },
    }),
    [practiceScores, scores, scheduleSync]
  );

  return (
    <LibraryContext.Provider value={libraryValue}>
      <ScoresContext.Provider value={scoresValue}>{children}</ScoresContext.Provider>
    </LibraryContext.Provider>
  );
}

export function getSyncRefreshTargets(pending: OfflineMutation[], refresh: boolean) {
  return {
    refreshDaily: refresh || pending.some((mutation) => mutation.type === 'daily-score-upsert'),
    refreshPractice:
      refresh || pending.some((mutation) => mutation.type === 'practice-score-upsert'),
    refreshLibrary: refresh || pending.some((mutation) => mutation.type.startsWith('library-')),
  };
}

export function mergeRemoteLibrary(remote: LibraryBook[], local: LibraryBook[]): LibraryBook[] {
  const localByIsbn = new Map(local.map((book) => [book.isbn13, book]));
  const remoteByIsbn = new Map(remote.map((book) => [book.isbn13, book]));
  const merged = remote.map((remoteBook) => {
    const localBook = localByIsbn.get(remoteBook.isbn13);
    if (!localBook) return remoteBook;
    const savedAt = Math.max(remoteBook.savedAt ?? 0, localBook.savedAt ?? 0);
    return {
      ...remoteBook,
      ...(savedAt > 0 ? { savedAt } : {}),
      publicationYear: remoteBook.publicationYear ?? localBook.publicationYear,
      tmdbId: remoteBook.tmdbId ?? localBook.tmdbId,
      moviePosterPath: remoteBook.moviePosterPath ?? localBook.moviePosterPath,
      movieTitle: remoteBook.movieTitle ?? localBook.movieTitle,
      movieYear: remoteBook.movieYear ?? localBook.movieYear,
      director: remoteBook.director ?? localBook.director,
      leadActors: remoteBook.leadActors ?? localBook.leadActors,
      leadCharacters: remoteBook.leadCharacters ?? localBook.leadCharacters,
      settingHint: remoteBook.settingHint ?? localBook.settingHint,
      characterHint: remoteBook.characterHint ?? localBook.characterHint,
      storyPremise: remoteBook.storyPremise ?? localBook.storyPremise,
      premiseShort: remoteBook.premiseShort ?? localBook.premiseShort,
      premiseDecoys: remoteBook.premiseDecoys ?? localBook.premiseDecoys,
      premiseKeywords: remoteBook.premiseKeywords ?? localBook.premiseKeywords,
    };
  });
  for (const localBook of local) {
    if (!remoteByIsbn.has(localBook.isbn13)) merged.push(localBook);
  }
  const localOnly = new Map(
    local.filter((book) => !remoteByIsbn.has(book.isbn13)).map((book) => [book.isbn13, book])
  );
  const combined = [
    ...local.filter((book) => localOnly.has(book.isbn13)),
    ...merged.filter((book) => !localOnly.has(book.isbn13)),
  ];
  return combined.sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
}

export function upsertBookAtFront(
  books: LibraryBook[],
  candidate: Omit<
    BookCandidate,
    'numberOfPages' | 'publicationYear' | 'subjects' | 'source' | 'tmdbId'
  > & {
    publicationYear?: number | null;
    tmdbId?: number | null;
  },
  status: ShelfStatus = 'TO_BE_READ'
): LibraryBook[] {
  const existing = books.find((book) => book.isbn13 === candidate.isbn13);
  const savedBook: LibraryBook = {
    ...existing,
    ...candidate,
    tmdbId: candidate.tmdbId ?? existing?.tmdbId ?? undefined,
    publicationYear: candidate.publicationYear ?? existing?.publicationYear,
    movieYear: candidate.releaseYear ?? existing?.movieYear,
    director: candidate.director ?? existing?.director,
    savedAt: Date.now(),
    status,
  };
  return [savedBook, ...books.filter((book) => book.isbn13 !== candidate.isbn13)];
}

export function updateBookStatus(
  books: LibraryBook[],
  isbn13: string,
  status: ShelfStatus
): LibraryBook[] {
  return books.map((book) => (book.isbn13 === isbn13 ? { ...book, status } : book));
}

export function reorderLibraryBook(
  books: LibraryBook[],
  isbn13: string,
  targetIsbn13: string
): LibraryBook[] {
  const sourceIndex = books.findIndex((book) => book.isbn13 === isbn13);
  const targetIndex = books.findIndex((book) => book.isbn13 === targetIsbn13);
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return books;
  const reordered = [...books];
  const [moved] = reordered.splice(sourceIndex, 1);
  reordered.splice(targetIndex, 0, moved);
  return reordered;
}

export function preserveLibraryOrder(
  books: LibraryBook[],
  previouslyOrderedBooks: LibraryBook[]
): LibraryBook[] {
  const byIsbn = new Map(books.map((book) => [book.isbn13, book]));
  const reordered = previouslyOrderedBooks
    .map((book) => byIsbn.get(book.isbn13))
    .filter((book): book is LibraryBook => Boolean(book));
  const orderedIsbns = new Set(reordered.map((book) => book.isbn13));
  return [...reordered, ...books.filter((book) => !orderedIsbns.has(book.isbn13))];
}

function overlayPendingLibraryMutations(remote: LibraryBook[]): LibraryBook[] {
  const result = [...remote];
  for (const mutation of getOfflineMutations()) {
    if (mutation.type === 'daily-score-upsert') continue;
    const payload = mutation.payload;
    const isbn13 = typeof payload.isbn13 === 'string' ? payload.isbn13 : null;
    const status = payload.status;
    if (mutation.type === 'library-status-update') {
      if (!isbn13 || (status !== 'TO_BE_READ' && status !== 'READING' && status !== 'FINISHED')) {
        continue;
      }
      const index = result.findIndex((book) => book.isbn13 === isbn13);
      if (index >= 0) result[index] = { ...result[index], status };
      continue;
    }
    if (mutation.type === 'library-delete') {
      if (isbn13) {
        const index = result.findIndex((book) => book.isbn13 === isbn13);
        if (index >= 0) result.splice(index, 1);
      }
      continue;
    }
    if (!isbn13 || (status !== 'TO_BE_READ' && status !== 'READING' && status !== 'FINISHED')) {
      continue;
    }
    const index = result.findIndex((book) => book.isbn13 === isbn13);
    if (index >= 0) {
      const [updated] = result.splice(index, 1);
      result.unshift({ ...updated, savedAt: mutation.createdAt, status });
      continue;
    }
    if (
      typeof payload.title === 'string' &&
      typeof payload.author === 'string' &&
      typeof payload.coverTheme === 'string'
    ) {
      result.unshift({
        isbn13,
        title: payload.title,
        author: payload.author,
        publicationYear:
          typeof payload.publicationYear === 'number' ? payload.publicationYear : undefined,
        genre: typeof payload.genre === 'string' ? payload.genre : null,
        coverTheme: payload.coverTheme as LibraryBook['coverTheme'],
        status,
        savedAt: mutation.createdAt,
        tmdbId: typeof payload.tmdbId === 'number' ? payload.tmdbId : undefined,
        moviePosterPath:
          typeof payload.moviePosterPath === 'string' ? payload.moviePosterPath : null,
        movieTitle: typeof payload.movieTitle === 'string' ? payload.movieTitle : undefined,
        movieYear: typeof payload.releaseYear === 'number' ? payload.releaseYear : undefined,
        director: typeof payload.director === 'string' ? payload.director : undefined,
        settingHint: typeof payload.settingHint === 'string' ? payload.settingHint : undefined,
        characterHint:
          typeof payload.characterHint === 'string' ? payload.characterHint : undefined,
        storyPremise: typeof payload.storyPremise === 'string' ? payload.storyPremise : undefined,
        premiseShort: typeof payload.premiseShort === 'string' ? payload.premiseShort : undefined,
        premiseDecoys: Array.isArray(payload.premiseDecoys)
          ? payload.premiseDecoys.filter((value): value is string => typeof value === 'string')
          : undefined,
        premiseKeywords: Array.isArray(payload.premiseKeywords)
          ? payload.premiseKeywords.filter(
              (value): value is string => typeof value === 'string' && value.length > 0
            )
          : undefined,
        leadActors: Array.isArray(payload.leadActors)
          ? payload.leadActors.filter((value): value is string => typeof value === 'string')
          : undefined,
        leadCharacters: Array.isArray(payload.leadCharacters)
          ? payload.leadCharacters.filter((value): value is string => typeof value === 'string')
          : undefined,
      });
    }
  }
  return result.sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
}

export function useLibrary(): LibraryContextValue & ScoresContextValue {
  return { ...useLibraryData(), ...useScores() };
}

export function useLibraryData(): LibraryContextValue {
  const context = useContext(LibraryContext);
  if (!context) throw new Error('useLibraryData must be used inside AppDataProvider');
  return context;
}

export function useScores(): ScoresContextValue {
  const context = useContext(ScoresContext);
  if (!context) throw new Error('useScores must be used inside AppDataProvider');
  return context;
}

export function useDailyPuzzle() {
  return useQuery<ProductionDailyPuzzle>({
    queryKey: ['daily-puzzle', 'today'],
    queryFn: ({ signal }) => fetchDailyPuzzle(signal),
    staleTime: 10 * 60 * 1000,
  });
}
