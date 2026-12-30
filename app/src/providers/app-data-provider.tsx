import { QueryClientProvider, replaceEqualDeep, useQuery } from '@tanstack/react-query';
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
import { AppState } from 'react-native';

import {
  canUpdateSavedBook,
  findExistingLibraryMatch,
  isAdaptationComparison,
  isRecommendation,
  type BookCandidate,
  type LibraryBook,
  type Recommendation,
} from '@/data/library-data';
import {
  fetchDailyPuzzle,
  fetchPlayablePuzzleDates,
  type ProductionDailyPuzzle,
} from '@/lib/daily-puzzle';
import {
  clearOfflineMutations,
  createSyncRunner,
  enqueueOfflineMutation,
  flushOfflineMutations,
  getOfflineMutations,
  removeOfflineMutation,
  type OfflineMutation,
} from '@/lib/offline-queue';
import {
  persistQueryCacheOnChange,
  queryClient,
  updateCachedWallRecommendationCount,
  wallFeedKey,
} from '@/lib/query-client';
import { localStorage, removeLegacyReactions, resetLocalUserState } from '@/lib/local-storage';
import { createLibraryStorage } from '@/lib/library-storage';
import {
  fetchDailyScores,
  fetchPracticeScores,
  fetchLibraryIsbns,
  cancelLibraryReplacement,
  cancelLibraryAdaptationUpdate,
  deleteDailyScore,
  fetchUserLibrary,
  getSupabaseClient,
  initializeAnonymousSession,
  syncOfflineMutation,
} from '@/lib/supabase';
import {
  calculateStreak,
  currentPuzzleDate,
  mergeDailyScores,
  type DailyScore,
} from '@/lib/scores';
import { mergePracticeScores, type PracticeScore } from '@/lib/practice-scores';
import { getGuestIdentity } from '@/lib/guest-identity';
import { trackAppEvent } from '@/lib/analytics';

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
    recommendation?: Recommendation | null,
    alias?: string
  ) => void;
  updateRecommendation: (
    isbn13: string,
    recommendation: Recommendation | null,
    alias?: string
  ) => void;
  removeBook: (isbn13: string) => void;
  updateSavedBook: (existing: LibraryBook, candidate: BookCandidate) => void;
  pendingUpdateIsbns: string[];
  pendingUpdateBooks: string[];
  cancelPendingUpdate: (isbn13: string) => Promise<void>;
  retrySync: () => void;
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

export function removeLegacyBookStatus(
  book: LibraryBook & { status?: unknown; googleBooksCoverUrl?: string | null }
): LibraryBook {
  if (!('status' in book) && !('googleBooksCoverUrl' in book)) return book;
  const cleaned = { ...book };
  if (book.bookCoverUrl !== undefined || book.googleBooksCoverUrl !== undefined) {
    cleaned.bookCoverUrl = book.bookCoverUrl ?? book.googleBooksCoverUrl ?? null;
  }
  delete cleaned.status;
  delete cleaned.googleBooksCoverUrl;
  return cleaned;
}

export function AppDataProvider({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <LibraryProvider>{children}</LibraryProvider>
    </QueryClientProvider>
  );
}

function LibraryProvider({ children }: { children: ReactNode }) {
  const [libraryStorage] = useState(createLibraryStorage);
  const [books, setBooks] = useState<LibraryBook[]>([]);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [isLibraryLoading, setIsLibraryLoading] = useState(process.env.NODE_ENV !== 'test');
  const [scores, setScores] = useState<DailyScore[]>([]);
  const [practiceScores, setPracticeScores] = useState<PracticeScore[]>([]);
  const localDataHydratedRef = useRef(false);
  const booksRef = useRef(books);
  const booksRevisionRef = useRef(0);
  const [pendingUpdates, setPendingUpdates] = useState(readPendingLibraryUpdates);
  const { pendingUpdateIsbns, pendingUpdateBooks } = pendingUpdates;
  const syncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncRef = useRef<() => void>(() => undefined);
  const syncRunningRef = useRef(false);
  const cancellingUpdateRef = useRef(false);

  const commitBooks = useCallback(
    (update: (current: LibraryBook[]) => LibraryBook[]) => {
      const current = booksRef.current;
      const previousByIsbn = new Map(current.map((book) => [book.isbn13, book]));
      const next = update(current).map((book) =>
        replaceEqualDeep(previousByIsbn.get(book.isbn13), book)
      );
      if (next.length === current.length && next.every((book, index) => book === current[index]))
        return;
      if (localDataHydratedRef.current) libraryStorage.write(next);
      booksRef.current = next;
      booksRevisionRef.current += 1;
      setBooks(next);
    },
    [libraryStorage]
  );

  const refreshPendingUpdates = useCallback(() => {
    const pending = readPendingLibraryUpdates();
    setPendingUpdates((previous) => replaceEqualDeep(previous, pending));
  }, []);

  useEffect(() => {
    try {
      removeLegacyReactions();
    } catch (error) {
      console.warn('Unable to remove obsolete local reactions.', error);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      const saved = libraryStorage.read().map(removeLegacyBookStatus);
      booksRef.current = saved;
      booksRevisionRef.current += 1;
      setBooks(saved);
      setScores(localStorage.get<DailyScore[]>(SCORES_KEY) ?? []);
      setPracticeScores(localStorage.get<PracticeScore[]>(PRACTICE_SCORES_KEY) ?? []);
      localDataHydratedRef.current = true;
      libraryStorage.write(saved);
    });
  }, [libraryStorage]);

  useEffect(() => {
    if (!localDataHydratedRef.current) return;
    localStorage.set(SCORES_KEY, scores);
  }, [scores]);

  useEffect(() => {
    if (!localDataHydratedRef.current) return;
    localStorage.set(PRACTICE_SCORES_KEY, practiceScores);
  }, [practiceScores]);

  useEffect(() => {
    const unsubscribe = queryClient.getQueryCache().subscribe(persistQueryCacheOnChange);
    const puzzleDate = currentPuzzleDate();
    void queryClient.prefetchQuery({
      queryKey: ['daily-puzzle', puzzleDate],
      queryFn: ({ signal }) => fetchDailyPuzzle(signal, puzzleDate),
    });

    return unsubscribe;
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV === 'test' || !getSupabaseClient()) return;

    let disposed = false;
    let refreshRequested = true;
    const sync = async () => {
      if (cancellingUpdateRef.current) {
        refreshRequested = true;
        return;
      }
      syncRunningRef.current = true;
      const refresh = refreshRequested;
      refreshRequested = false;
      try {
        const recoveredDeletedSession = await initializeAnonymousSession();
        if (recoveredDeletedSession) {
          resetLocalUserState();
          queryClient.clear();
          localDataHydratedRef.current = true;
          commitBooks(() => []);
          setScores([]);
          setPracticeScores([]);
          refreshPendingUpdates();
        }
        const pending = getOfflineMutations();
        const attempted: OfflineMutation[] = [];
        let snapshot: { books: LibraryBook[]; revision: number } | undefined;
        if (pending.length > 0) {
          const supabase = getSupabaseClient();
          if (!supabase) throw new Error('Supabase is not configured');
          const {
            data: { user },
            error,
          } = await supabase.auth.getUser();
          if (error) throw error;
          if (!user) throw new Error('A signed-in user is required to sync local data');
          let syncFailure: unknown;
          await flushOfflineMutations(
            async (mutation) => {
              attempted.push(mutation);
              if (mutation.type.startsWith('library-')) snapshot = undefined;
              await syncOfflineMutation(mutation, user.id, () => {
                if (
                  mutation.type !== 'library-recommendation-update' ||
                  !getOfflineMutations().some(
                    (entry) =>
                      entry.id === mutation.id && JSON.stringify(entry) === JSON.stringify(mutation)
                  )
                ) {
                  return undefined;
                }
                return booksRef.current.find((book) => book.isbn13 === mutation.payload.isbn13);
              });
              if (
                mutation.type === 'library-replace' ||
                mutation.type === 'library-adaptation-update'
              ) {
                const revision = booksRevisionRef.current;
                const remote = await fetchUserLibrary();
                if (disposed || revision !== booksRevisionRef.current) {
                  throw new Error('The library changed while updating. Please retry sync.');
                }
                commitBooks((local) => reconcileCompletedLibraryUpdate(mutation, remote, local));
                snapshot = { books: remote, revision: booksRevisionRef.current };
              }
            },
            (error) => {
              syncFailure = error;
            }
          );
          if (!disposed) refreshPendingUpdates();
          if (getOfflineMutations().length > 0) {
            const detail =
              syncFailure &&
              typeof syncFailure === 'object' &&
              'message' in syncFailure &&
              typeof syncFailure.message === 'string'
                ? ` ${syncFailure.message}`
                : '';
            throw new Error(
              `Some changes could not be synced.${detail} They remain saved on this device.`
            );
          }
        }
        const { refreshDaily, refreshPractice, refreshLibrary } = getSyncRefreshTargets(
          [...pending, ...attempted],
          refresh
        );
        if (!refreshDaily && !refreshPractice && !refreshLibrary) {
          if (attempted.some((mutation) => mutation.type === 'library-recommendation-update')) {
            void queryClient.invalidateQueries({ queryKey: wallFeedKey });
          }
          if (!disposed) setLibraryError(null);
          return;
        }
        const libraryRevision = booksRevisionRef.current;
        const coveredLibrary =
          !refresh && snapshot?.revision === libraryRevision ? snapshot.books : undefined;
        const [remoteScores, remotePracticeScores, remoteLibrary] = await Promise.all([
          refreshDaily ? fetchDailyScores() : null,
          refreshPractice ? fetchPracticeScores() : null,
          refreshLibrary ? (coveredLibrary ?? fetchUserLibrary()) : null,
        ]);
        if (disposed) return;
        if (remoteScores) setScores((localScores) => mergeDailyScores(localScores, remoteScores));
        if (remotePracticeScores) {
          setPracticeScores((localScores) =>
            mergePracticeScores(localScores, remotePracticeScores)
          );
        }
        if (remoteLibrary && libraryRevision !== booksRevisionRef.current) {
          refreshRequested = true;
          syncRef.current();
        } else if (remoteLibrary) {
          commitBooks((localLibrary) =>
            preserveLibraryOrder(
              overlayPendingLibraryMutations(mergeRemoteLibrary(remoteLibrary, localLibrary)),
              localLibrary
            )
          );
        }
        if (attempted.some((mutation) => mutation.type === 'library-recommendation-update')) {
          void queryClient.invalidateQueries({ queryKey: wallFeedKey });
        }
        setLibraryError(null);
      } catch (error) {
        refreshRequested = true;
        if (!disposed) {
          setLibraryError(error instanceof Error ? error.message : 'Unable to sync your library.');
        }
        console.warn('Unable to sync Adaptle local data; queued changes remain pending.', error);
      } finally {
        syncRunningRef.current = false;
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
  }, [commitBooks, refreshPendingUpdates]);

  const scheduleSync = useCallback(() => {
    if (process.env.NODE_ENV === 'test') return;
    if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
    syncTimeoutRef.current = setTimeout(() => {
      syncTimeoutRef.current = null;
      syncRef.current();
    }, 500);
  }, []);

  const removeBook = useCallback(
    (isbn13: string) => {
      if (getPendingUpdateIsbns().includes(isbn13)) {
        setLibraryError('This book cannot be changed while its update is pending.');
        return;
      }
      commitBooks((current) => current.filter((book) => book.isbn13 !== isbn13));
      trackAppEvent('library_book_removed', { action: 'remove', isbn13 });
      enqueueOfflineMutation({
        type: 'library-delete',
        payload: { isbn13 },
      });
      scheduleSync();
    },
    [commitBooks, scheduleSync]
  );

  const refreshLibrary = useCallback(async () => {
    const revision = booksRevisionRef.current;
    const remoteLibrary = await fetchUserLibrary();
    if (revision !== booksRevisionRef.current) {
      syncRef.current();
      return;
    }
    commitBooks((localLibrary) =>
      preserveLibraryOrder(
        overlayPendingLibraryMutations(mergeRemoteLibrary(remoteLibrary, localLibrary)),
        localLibrary
      )
    );
  }, [commitBooks]);

  const libraryValue = useMemo<LibraryContextValue>(
    () => ({
      books,
      libraryError,
      isLibraryLoading,
      pendingUpdateIsbns,
      pendingUpdateBooks,
      retrySync: () => syncRef.current(),
      cancelPendingUpdate: async (isbn13) => {
        if (syncRunningRef.current || cancellingUpdateRef.current) {
          setLibraryError('Sync is in progress. Try cancelling the update again when it finishes.');
          return;
        }
        const mutation = getOfflineMutations().find(
          (entry) =>
            (entry.type === 'library-replace' && entry.payload.oldIsbn13 === isbn13) ||
            (entry.type === 'library-adaptation-update' && entry.payload.isbn13 === isbn13)
        );
        if (!mutation) return;
        cancellingUpdateRef.current = true;
        try {
          if (mutation.type === 'library-replace') {
            const newIsbn13 = mutation.payload.isbn13;
            if (typeof newIsbn13 !== 'string') throw new Error('Invalid replacement edition.');
            if (await cancelLibraryReplacement(isbn13, newIsbn13, mutation.id)) {
              const revision = booksRevisionRef.current;
              const shelf = await fetchLibraryIsbns();
              const remote = await fetchUserLibrary();
              if (revision !== booksRevisionRef.current) {
                throw new Error('The library changed while cancelling. Please retry.');
              }
              if (shelf.includes(newIsbn13) && !remote.some((book) => book.isbn13 === newIsbn13)) {
                throw new Error('The updated edition could not be loaded. Please retry.');
              }
              commitBooks((local) => {
                const retained = shelf.includes(isbn13)
                  ? local
                  : local.filter((book) => book.isbn13 !== isbn13);
                return preserveLibraryOrder(
                  overlayPendingLibraryMutations(mergeRemoteLibrary(remote, retained)),
                  retained
                );
              });
            }
          } else if (mutation.type === 'library-adaptation-update') {
            if (await cancelLibraryAdaptationUpdate(isbn13, mutation.id)) {
              const revision = booksRevisionRef.current;
              const remote = await fetchUserLibrary();
              if (revision !== booksRevisionRef.current) {
                throw new Error('The library changed while cancelling. Please retry.');
              }
              commitBooks((local) =>
                preserveLibraryOrder(
                  overlayPendingLibraryMutations(mergeRemoteLibrary(remote, local)),
                  local
                )
              );
            }
          }
          removeOfflineMutation(mutation.id);
          refreshPendingUpdates();
          setLibraryError(null);
        } catch (error) {
          setLibraryError(
            error instanceof Error
              ? error.message
              : 'Unable to cancel the update. Please retry when connected.'
          );
          console.warn('Unable to cancel library update.', error);
        } finally {
          cancellingUpdateRef.current = false;
          syncRef.current();
        }
      },
      updateSavedBook: (existing, candidate) => {
        const current = booksRef.current.find((book) => book.isbn13 === existing.isbn13);
        if (
          !canUpdateSavedBook(current, candidate) ||
          findExistingLibraryMatch(booksRef.current, candidate)?.isbn13 !== existing.isbn13 ||
          (existing.isbn13 !== candidate.isbn13 &&
            booksRef.current.some((book) => book.isbn13 === candidate.isbn13))
        ) {
          setLibraryError('This book can no longer be updated. Please refresh your library.');
          return;
        }
        const pending = getPendingUpdateIsbns();
        if (pending.includes(existing.isbn13) || pending.includes(candidate.isbn13)) {
          setLibraryError('This book already has an update waiting to sync.');
          return;
        }
        enqueueOfflineMutation({
          type:
            existing.isbn13 === candidate.isbn13 ? 'library-adaptation-update' : 'library-replace',
          payload:
            existing.isbn13 === candidate.isbn13
              ? {
                  isbn13: existing.isbn13,
                  tmdbId: candidate.tmdbId ?? null,
                  movieTitle: candidate.movieTitle ?? null,
                }
              : { ...candidate, oldIsbn13: existing.isbn13 },
        });
        refreshPendingUpdates();
        setLibraryError(
          getSupabaseClient()
            ? 'Book update queued. It will sync when a connection is available.'
            : 'Book update queued, but sync is not configured on this device.'
        );
        scheduleSync();
      },
      saveBook: (candidate, recommendation, alias) => {
        if (getPendingUpdateIsbns().includes(candidate.isbn13)) {
          setLibraryError('This book cannot be changed while its update is pending.');
          return;
        }
        const wasRemoved = getOfflineMutations().some(
          (mutation) =>
            mutation.type === 'library-delete' && mutation.payload.isbn13 === candidate.isbn13
        );
        const nextRecommendation =
          recommendation === undefined && wasRemoved ? null : recommendation;
        commitBooks((current) => upsertBookAtFront(current, candidate, nextRecommendation));
        updateCachedWallRecommendationCount(
          queryClient,
          candidate.isbn13,
          books.find((item) => item.isbn13 === candidate.isbn13)?.recommendation,
          nextRecommendation
        );
        trackAppEvent('library_book_saved', {
          action: 'save',
          isbn13: candidate.isbn13,
          ...(nextRecommendation ? { recommendation: nextRecommendation } : {}),
        });
        if (nextRecommendation) {
          trackAppEvent('recommendation_set', {
            isbn13: candidate.isbn13,
            recommendation: nextRecommendation,
          });
        }
        enqueueOfflineMutation({
          type: 'library-upsert',
          payload: { ...candidate },
        });
        if (nextRecommendation !== undefined) {
          enqueueOfflineMutation({
            type: 'library-recommendation-update',
            payload: {
              isbn13: candidate.isbn13,
              recommendation: nextRecommendation,
              ...(alias ? { alias } : {}),
            },
          });
        }
        scheduleSync();
      },
      updateRecommendation: (isbn13, recommendation, alias) => {
        if (getPendingUpdateIsbns().includes(isbn13)) {
          setLibraryError('This book cannot be changed while its update is pending.');
          return;
        }
        const book = books.find((item) => item.isbn13 === isbn13);
        if (!book) return;
        commitBooks((current) =>
          current.map((item) => (item.isbn13 === isbn13 ? { ...item, recommendation } : item))
        );
        updateCachedWallRecommendationCount(
          queryClient,
          isbn13,
          book.recommendation,
          recommendation
        );
        trackAppEvent(
          recommendation === null ? 'recommendation_cleared' : 'recommendation_set',
          {
            isbn13,
            ...(recommendation ? { recommendation } : {}),
          }
        );
        if (recommendation === null) {
          enqueueOfflineMutation({
            type: 'library-recommendation-update',
            payload: { isbn13, recommendation: null },
          });
          scheduleSync();
          return;
        }
        const resolvedAlias = alias;
        if (resolvedAlias) {
          enqueueOfflineMutation({
            type: 'library-recommendation-update',
            payload: { isbn13, recommendation, alias: resolvedAlias },
          });
          scheduleSync();
          return;
        }
        void getGuestIdentity()
          .then((identity) => {
            enqueueOfflineMutation({
              type: 'library-recommendation-update',
              payload: {
                isbn13,
                recommendation,
                ...(identity?.alias ? { alias: identity.alias } : {}),
              },
            });
            scheduleSync();
          })
          .catch(() => {
            enqueueOfflineMutation({
              type: 'library-recommendation-update',
              payload: { isbn13, recommendation },
            });
            scheduleSync();
          });
      },
      removeBook,
      reorderBook: (isbn13, targetIsbn13) => {
        commitBooks((current) => reorderLibraryBook(current, isbn13, targetIsbn13));
      },
      refreshLibrary,
    }),
    [
      books,
      commitBooks,
      isLibraryLoading,
      libraryError,
      pendingUpdateIsbns,
      pendingUpdateBooks,
      refreshPendingUpdates,
      refreshLibrary,
      removeBook,
      scheduleSync,
    ]
  );

  const scoresValue = useMemo<ScoresContextValue>(
    () => ({
      scores,
      practiceScores,
      currentStreak: calculateStreak(scores),
      saveScore: (score) => {
        setScores((current) => mergeDailyScores(current, [score]));
        trackAppEvent('puzzle_completed', {
          mode: 'daily',
          puzzleDate: score.puzzleDate,
          totalPoints: score.totalPoints,
          roundCount: score.roundBreakdown.length,
        });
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
        trackAppEvent('puzzle_completed', {
          mode: 'practice',
          isbn13: score.isbn13,
          points: score.points,
        });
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

function readPendingLibraryUpdates() {
  return {
    pendingUpdateIsbns: getPendingUpdateIsbns(),
    pendingUpdateBooks: getOfflineMutations().flatMap((mutation) => {
      if (mutation.type === 'library-replace' && typeof mutation.payload.oldIsbn13 === 'string') {
        return [mutation.payload.oldIsbn13];
      }
      return mutation.type === 'library-adaptation-update' &&
        typeof mutation.payload.isbn13 === 'string'
        ? [mutation.payload.isbn13]
        : [];
    }),
  };
}

export function getPendingUpdateIsbns(): string[] {
  return getOfflineMutations().flatMap((mutation) => {
    if (mutation.type !== 'library-replace' && mutation.type !== 'library-adaptation-update') {
      return [];
    }
    return [mutation.payload.isbn13, mutation.payload.oldIsbn13].filter(
      (value): value is string => typeof value === 'string'
    );
  });
}

export function reconcileCompletedLibraryUpdate(
  mutation: Extract<OfflineMutation, { type: 'library-replace' | 'library-adaptation-update' }>,
  remote: LibraryBook[],
  local: LibraryBook[]
): LibraryBook[] {
  const updated = remote.find((book) => book.isbn13 === mutation.payload.isbn13);
  if (
    !updated ||
    (mutation.type === 'library-adaptation-update' && (!updated.tmdbId || !updated.movieTitle))
  ) {
    throw new Error('The updated book could not be loaded. Please retry sync.');
  }
  const oldIsbn13 = mutation.payload.oldIsbn13;
  if (mutation.type === 'library-replace' && remote.some((book) => book.isbn13 === oldIsbn13)) {
    throw new Error('The original edition is still saved. Please retry sync.');
  }
  const retained =
    mutation.type === 'library-replace' ? local.filter((book) => book.isbn13 !== oldIsbn13) : local;
  return preserveLibraryOrder(
    overlayPendingLibraryMutations(mergeRemoteLibrary(remote, retained)),
    retained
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
  const normalizedText = (title: string) =>
    title.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
  const normalizedWorkTitle = (title: string) =>
    normalizedText(title)
      .replace(/^the\s+/, '')
      .replace(/^story\s+of\s+/, '');
  const isSameWork = (left: LibraryBook, right: LibraryBook) =>
    (normalizedWorkTitle(left.title) === normalizedWorkTitle(right.title) &&
      normalizedText(left.author) === normalizedText(right.author)) ||
    (left.tmdbId != null &&
      right.tmdbId != null &&
      left.tmdbId === right.tmdbId &&
      (normalizedWorkTitle(left.title) === normalizedWorkTitle(right.title) ||
        normalizedText(left.author) === normalizedText(right.author)));
  const findEditionMatch = (remoteBook: LibraryBook) =>
    local.find(
      (localBook) =>
        !remoteByIsbn.has(localBook.isbn13) &&
        isSameWork(localBook, remoteBook)
    );
  const merged = remote.map((remoteBook) => {
    const localBook =
      localByIsbn.get(remoteBook.isbn13) ?? findEditionMatch(remoteBook);
    if (!localBook) return remoteBook;
    const savedAt = Math.max(remoteBook.savedAt ?? 0, localBook.savedAt ?? 0);
    const mergedBook: LibraryBook = {
      ...remoteBook,
      ...(savedAt > 0 ? { savedAt } : {}),
      publicationYear: remoteBook.publicationYear ?? localBook.publicationYear,
      tmdbId: remoteBook.tmdbId ?? localBook.tmdbId,
      moviePosterPath: remoteBook.moviePosterPath ?? localBook.moviePosterPath,
      bookCoverUrl: remoteBook.bookCoverUrl,
      bookCoverPublisher: remoteBook.bookCoverPublisher,
      movieTitle: remoteBook.movieTitle ?? localBook.movieTitle,
      movieYear: remoteBook.movieYear ?? localBook.movieYear,
      director: remoteBook.director ?? localBook.director,
      leadActors: remoteBook.leadActors ?? localBook.leadActors,
      leadCharacters: remoteBook.leadCharacters ?? localBook.leadCharacters,
      leadProfilePaths: remoteBook.leadProfilePaths ?? localBook.leadProfilePaths,
      leadActorGenders: remoteBook.leadActorGenders ?? localBook.leadActorGenders,
      settingHint: remoteBook.settingHint ?? localBook.settingHint,
      characterHint: remoteBook.characterHint ?? localBook.characterHint,
      storyPremise: remoteBook.storyPremise ?? localBook.storyPremise,
      premiseShort: remoteBook.premiseShort ?? localBook.premiseShort,
      premiseDecoys: remoteBook.premiseDecoys ?? localBook.premiseDecoys,
      premiseKeywords: remoteBook.premiseKeywords ?? localBook.premiseKeywords,
      adaptationComparison: remoteBook.adaptationComparison ?? localBook.adaptationComparison,
    };
    for (const [key, value] of Object.entries(mergedBook)) {
      if (value === undefined && !(key in localBook)) Reflect.deleteProperty(mergedBook, key);
    }
    return replaceEqualDeep(localBook, mergedBook);
  });
  for (const localBook of local) {
    if (remoteByIsbn.has(localBook.isbn13)) continue;
    const replacedEdition = remote.some((remoteBook) => isSameWork(localBook, remoteBook));
    if (!replacedEdition) continue;
  }
  const localOnly = local.filter((localBook) => {
    if (remoteByIsbn.has(localBook.isbn13)) return false;
    return !remote.some((remoteBook) => isSameWork(localBook, remoteBook));
  });
  return [...localOnly, ...merged].sort((a, b) => {
    if (localOnly.includes(a) && !localOnly.includes(b)) return -1;
    if (!localOnly.includes(a) && localOnly.includes(b)) return 1;
    return (b.savedAt ?? 0) - (a.savedAt ?? 0);
  });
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
  recommendation?: Recommendation | null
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
    recommendation:
      recommendation === undefined ? (existing?.recommendation ?? null) : recommendation,
  };
  return [savedBook, ...books.filter((book) => book.isbn13 !== candidate.isbn13)];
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
  const normalizedText = (title: string) =>
    title.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
  const normalizedWorkTitle = (title: string) =>
    normalizedText(title).replace(/^the\s+/, '').replace(/^story\s+of\s+/, '');
  const isSameWork = (left: LibraryBook, right: LibraryBook) =>
    (normalizedWorkTitle(left.title) === normalizedWorkTitle(right.title) &&
      normalizedText(left.author) === normalizedText(right.author)) ||
    (left.tmdbId != null &&
      right.tmdbId != null &&
      left.tmdbId === right.tmdbId &&
      normalizedWorkTitle(left.title) === normalizedWorkTitle(right.title));
  const findSameWork = (previous: LibraryBook) =>
    byIsbn.get(previous.isbn13) ??
    books.find(
      (book) => isSameWork(book, previous)
    );
  const reordered: LibraryBook[] = [];
  const usedIsbns = new Set<string>();
  for (const previous of previouslyOrderedBooks) {
    const replacement = findSameWork(previous);
    if (!replacement || usedIsbns.has(replacement.isbn13)) continue;
    usedIsbns.add(replacement.isbn13);
    reordered.push(replacement);
  }
  const orderedIsbns = new Set(reordered.map((book) => book.isbn13));
  return [...reordered, ...books.filter((book) => !orderedIsbns.has(book.isbn13))];
}

export function overlayPendingLibraryMutations(remote: LibraryBook[]): LibraryBook[] {
  const result = [...remote];
  for (const mutation of getOfflineMutations()) {
    if (mutation.type === 'daily-score-upsert') continue;
    const payload = mutation.payload;
    const isbn13 = typeof payload.isbn13 === 'string' ? payload.isbn13 : null;
    if (mutation.type === 'library-recommendation-update') {
      if (
        !isbn13 ||
        (payload.recommendation !== null && !isRecommendation(payload.recommendation))
      ) {
        continue;
      }
      const index = result.findIndex((book) => book.isbn13 === isbn13);
      if (index >= 0) result[index] = { ...result[index], recommendation: payload.recommendation };
      continue;
    }
    if (mutation.type === 'library-delete') {
      if (isbn13) {
        const index = result.findIndex((book) => book.isbn13 === isbn13);
        if (index >= 0) result.splice(index, 1);
      }
      continue;
    }
    if (mutation.type !== 'library-upsert' || !isbn13) continue;
    const index = result.findIndex((book) => book.isbn13 === isbn13);
    if (index >= 0) {
      const [updated] = result.splice(index, 1);
      result.unshift({ ...updated, savedAt: mutation.createdAt });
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
        bookCoverUrl:
          typeof payload.bookCoverUrl === 'string'
            ? payload.bookCoverUrl
            : typeof payload.googleBooksCoverUrl === 'string'
              ? payload.googleBooksCoverUrl
              : null,
        bookCoverPublisher:
          typeof payload.bookCoverPublisher === 'string' ? payload.bookCoverPublisher : undefined,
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
        leadProfilePaths: Array.isArray(payload.leadProfilePaths)
          ? payload.leadProfilePaths.map((value) =>
              typeof value === 'string' && value.length > 0 ? value : null
            )
          : undefined,
        leadActorGenders: Array.isArray(payload.leadActorGenders)
          ? payload.leadActorGenders.filter(
              (value): value is number =>
                typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 3
            )
          : undefined,
        adaptationComparison: isAdaptationComparison(payload.adaptationComparison)
          ? payload.adaptationComparison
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

export function useCurrentPuzzleDate(): string {
  const [puzzleDate, setPuzzleDate] = useState(currentPuzzleDate);

  useEffect(() => {
    const refresh = () => setPuzzleDate(currentPuzzleDate());
    const interval = setInterval(refresh, 30 * 1000);
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') refresh();
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, []);

  return puzzleDate;
}

export function useDailyPuzzle(puzzleDate = currentPuzzleDate()) {
  return useQuery<ProductionDailyPuzzle>({
    queryKey: ['daily-puzzle', puzzleDate],
    queryFn: ({ signal }) => fetchDailyPuzzle(signal, puzzleDate),
    staleTime: 10 * 60 * 1000,
  });
}

export function usePlayablePuzzleDates(beforeDate = currentPuzzleDate(), limit = 7) {
  return useQuery({
    queryKey: ['playable-puzzle-dates', beforeDate, limit],
    queryFn: ({ signal }) => fetchPlayablePuzzleDates(beforeDate, limit, signal),
    staleTime: 10 * 60 * 1000,
  });
}
