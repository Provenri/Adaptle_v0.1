import {
  BarcodeScanningResult,
  CameraView,
  useCameraPermissions,
  type PermissionResponse,
} from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BookPosterCover } from '@/components/book-poster-cover';
import { TypographicCover } from '@/components/typographic-cover';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { OpenBookArchAppIcon } from '@/components/OpenBookArchAppIcon';
import { BarcodeIcon, GiftIcon, TabFindIcon } from '@/components/tab-icons';
import { BottomTabInset, Depth, MaxContentWidth, Spacing } from '@/constants/theme';
import {
  hasPlayableAdaptation,
  SHELF_LABELS,
  type BookCandidate,
  type LibraryBook,
  type ShelfStatus,
} from '@/data/library-data';
import {
  fetchPuzzlePreparationStatus,
  fetchPopularBooks,
  getSurpriseBook,
  searchBookCatalog,
  startPuzzlePreparation,
  type PuzzlePreparationStatus,
  type PopularBook,
} from '@/lib/supabase';
import { useLibraryData } from '@/providers/app-data-provider';
import { AdaptationPractice } from '@/components/adaptation-practice';

type ShelfFilter = ShelfStatus | 'ALL';

export default function LibraryScreen() {
  const { books, isLibraryLoading, libraryError, removeBook, reorderBook, updateStatus } =
    useLibraryData();
  const [filter, setFilter] = useState<ShelfFilter>('ALL');
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [draggingIsbn, setDraggingIsbn] = useState<string | null>(null);
  const listRef = useRef<FlatList<LibraryBook>>(null);
  const viewportRef = useRef<React.ComponentRef<typeof View>>(null);
  const cardRefs = useRef(new Map<string, React.ComponentRef<typeof View>>());
  const scrollOffset = useRef(0);
  const contentHeight = useRef(0);
  const viewport = useRef({ top: 0, height: 0 });
  const drag = useRef<{
    startY: number;
    pageY: number;
    startOffset: number;
    moved: boolean;
  } | null>(null);
  const dragGeneration = useRef(0);
  const scrollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const translateY = useRef(new Animated.Value(0)).current;
  const stopAutoScroll = useCallback(() => {
    if (scrollTimer.current) clearInterval(scrollTimer.current);
    scrollTimer.current = null;
  }, []);
  useEffect(
    () => () => {
      dragGeneration.current += 1;
      stopAutoScroll();
    },
    [stopAutoScroll]
  );

  const startDrag = (isbn13: string, pageY: number) => {
    dragGeneration.current += 1;
    viewportRef.current?.measureInWindow((_x, top, _width, height) => {
      viewport.current = { top, height };
    });
    drag.current = { startY: pageY, pageY, startOffset: scrollOffset.current, moved: false };
    setDraggingIsbn(isbn13);
    stopAutoScroll();
    scrollTimer.current = setInterval(() => {
      const current = drag.current;
      const { top, height } = viewport.current;
      if (!current?.moved || height <= 0) return;
      const edge = 64;
      const bottom = top + height - BottomTabInset;
      const direction = current.pageY < top + edge ? -1 : current.pageY > bottom - edge ? 1 : 0;
      if (!direction) return;
      const maxOffset = Math.max(0, contentHeight.current - height);
      const next = Math.max(0, Math.min(maxOffset, scrollOffset.current + direction * 12));
      listRef.current?.scrollToOffset({ offset: next, animated: false });
    }, 50);
  };

  const moveDrag = (pageY: number) => {
    if (!drag.current) return;
    drag.current.pageY = pageY;
    drag.current.moved = true;
    translateY.setValue(pageY - drag.current.startY + scrollOffset.current - drag.current.startOffset);
  };

  const endDrag = (isbn13: string, pageY: number | null) => {
    stopAutoScroll();
    drag.current = null;
    translateY.setValue(0);
    setDraggingIsbn(null);
    if (pageY === null) return;
    const generation = dragGeneration.current;
    const measurements = [...cardRefs.current.entries()].map(
      ([id, view]) =>
        new Promise<{ id: string; center: number }>((resolve) => {
          view.measureInWindow((_x, y, _width, height) => resolve({ id, center: y + height / 2 }));
        })
    );
    void Promise.all(measurements).then((positions) => {
      if (generation !== dragGeneration.current) return;
      const closest = positions.reduce<{ id: string; distance: number } | null>((best, position) => {
        const distance = Math.abs(position.center - pageY);
        return !best || distance < best.distance ? { id: position.id, distance } : best;
      }, null);
      if (closest) reorderBook(isbn13, closest.id);
    });
  };
  const [practiceBook, setPracticeBook] = useState<{
    isbn13: string;
    title: string;
    author: string;
    tmdbId?: number;
  } | null>(null);
  const counts = useMemo(
    () => ({
      TO_BE_READ: books.filter((book) => book.status === 'TO_BE_READ').length,
      FINISHED: books.filter((book) => book.status === 'FINISHED').length,
      READING: books.filter((book) => book.status === 'READING').length,
    }),
    [books]
  );
  const visibleBooks = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return books.filter(
      (book) =>
        (filter === 'ALL' || book.status === filter) &&
        (!normalizedQuery || `${book.title} ${book.author}`.toLowerCase().includes(normalizedQuery))
    );
  }, [books, filter, query]);

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView ref={viewportRef} style={styles.safeArea}>
        <FlatList
          ref={listRef}
          testID="library-list"
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={(_width, height) => { contentHeight.current = height; }}
          onScroll={(event) => {
            scrollOffset.current = event.nativeEvent.contentOffset.y;
            if (drag.current?.moved) {
              translateY.setValue(
                drag.current.pageY - drag.current.startY +
                  scrollOffset.current - drag.current.startOffset
              );
            }
          }}
          scrollEventThrottle={16}
          scrollEnabled={draggingIsbn === null}
          showsVerticalScrollIndicator={false}
          data={visibleBooks}
          keyExtractor={(book) => book.isbn13}
          renderItem={({ item: book }) => (
            <LibraryBookCard
              book={book}
              dragging={draggingIsbn === book.isbn13}
              translateY={translateY}
              onCardRef={(view) => {
                if (view) cardRefs.current.set(book.isbn13, view);
                else cardRefs.current.delete(book.isbn13);
              }}
              onDragEnd={(pageY) => endDrag(book.isbn13, pageY)}
              onDragMove={moveDrag}
              onDragStart={(pageY) => startDrag(book.isbn13, pageY)}
              onStatusChange={(status) => updateStatus(book.isbn13, status)}
              onRemove={() =>
                Alert.alert(
                  'Remove from library?',
                  `Remove “${book.title}” from your shelf? You can add it again later.`,
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Remove',
                      style: 'destructive',
                      onPress: () => removeBook(book.isbn13),
                    },
                  ]
                )
              }
              onPractice={
                hasPlayableAdaptation(book)
                  ? () =>
                      setPracticeBook({
                        isbn13: book.isbn13,
                        title: book.title,
                        author: book.author,
                        tmdbId: book.tmdbId,
                      })
                  : undefined
              }
            />
          )}
          ListHeaderComponent={
            <>
          <View style={styles.headingRow}>
            <View style={styles.brandRow}>
              <View style={styles.headerLogoSlot}>
                <OpenBookArchAppIcon size={48} />
              </View>
              <ThemedText numberOfLines={1} style={styles.headerTitle} type="subtitle">
                Library
              </ThemedText>
            </View>
            <View style={styles.headingAction}>
              <Pressable
                    accessibilityLabel={
                      searchOpen ? 'Close search my library' : 'Search my library'
                    }
                accessibilityRole="button"
                accessibilityState={{ expanded: searchOpen }}
                onPress={() => {
                  setSearchOpen((open) => !open);
                  if (searchOpen) setQuery('');
                }}
                    style={({ pressed }) => [
                      styles.librarySearchButton,
                      pressed && styles.pressed,
                    ]}>
                <TabFindIcon color="#163C32" size={28} />
              </Pressable>
            </View>
          </View>

          <View style={styles.filters}>
            <ShelfFilterButton
              count={books.length}
              label="All"
              selected={filter === 'ALL'}
              onPress={() => setFilter('ALL')}
            />
            {(Object.keys(SHELF_LABELS) as ShelfStatus[]).map((status) => (
              <ShelfFilterButton
                count={counts[status]}
                key={status}
                label={
                  status === 'TO_BE_READ'
                    ? 'To read'
                    : status === 'READING'
                      ? 'Reading'
                      : 'Finished'
                }
                selected={filter === status}
                onPress={() => setFilter(status)}
              />
            ))}
          </View>

          {searchOpen ? (
            <View style={styles.shelfSearchRow}>
              <TextInput
                accessibilityLabel="Search my library"
                autoFocus
                onChangeText={setQuery}
                placeholder="Search my shelf…"
                placeholderTextColor="#60646C"
                style={[styles.searchInput, styles.shelfSearchInput]}
                value={query}
              />
              <Pressable
                accessibilityLabel="Clear and close shelf search"
                accessibilityRole="button"
                onPress={() => {
                  setQuery('');
                  setSearchOpen(false);
                }}
                style={styles.shelfSearchClose}>
                <ThemedText type="subtitle">×</ThemedText>
              </Pressable>
            </View>
          ) : null}

          {isLibraryLoading && books.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
              Loading your shelf…
            </ThemedText>
          ) : libraryError && books.length === 0 ? (
            <View style={styles.emptyState}>
              <ThemedText type="small" accessibilityRole="alert" style={styles.errorText}>
                {libraryError}
              </ThemedText>
            </View>
          ) : null}
            </>
          }
          ListEmptyComponent={
            isLibraryLoading && books.length === 0 ? undefined : libraryError &&
              books.length === 0 ? undefined : (
              <EmptyShelf query={query} />
            )
          }
        />

        <Modal
          animationType="slide"
          onRequestClose={() => setPracticeBook(null)}
          presentationStyle="fullScreen"
          visible={practiceBook !== null}>
          {practiceBook ? (
            <SafeAreaView style={styles.modalSafeArea}>
              <AdaptationPractice
                isbn13={practiceBook.isbn13}
                title={practiceBook.title}
                author={practiceBook.author}
                tmdbId={practiceBook.tmdbId}
                onClose={() => setPracticeBook(null)}
              />
            </SafeAreaView>
          ) : null}
        </Modal>
      </SafeAreaView>
    </ThemedView>
  );
}

function ShelfFilterButton({
  count,
  label,
  selected,
  onPress,
}: {
  count: number;
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <View style={styles.filterItem}>
    <Pressable
      accessibilityLabel={`${label} ${count}`}
      accessibilityRole="button"
      accessibilityState={{ selected }}
        hitSlop={7}
      onPress={onPress}
      style={({ pressed }) => [
        styles.filterButton,
        selected && styles.filterButtonSelected,
        pressed && styles.pressed,
      ]}>
      <ThemedText
        type="smallBold"
        style={selected ? styles.filterButtonSelectedText : styles.filterButtonText}
        numberOfLines={1}>
        {label}
      </ThemedText>
      </Pressable>
      <ThemedText type="small" style={styles.filterCount}>
        {count}
      </ThemedText>
    </View>
  );
}

function LibraryBookCard({
  book,
  onStatusChange,
  onRemove,
  onPractice,
  dragging,
  translateY,
  onCardRef,
  onDragEnd,
  onDragMove,
  onDragStart,
}: {
  book: LibraryBook;
  onStatusChange: (status: ShelfStatus) => void;
  onRemove: () => void;
  onPractice?: () => void;
  dragging: boolean;
  translateY: Animated.Value;
  onCardRef: (view: React.ComponentRef<typeof View> | null) => void;
  onDragEnd: (pageY: number | null) => void;
  onDragMove: (pageY: number) => void;
  onDragStart: (pageY: number) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editingStatus, setEditingStatus] = useState(false);
  const dragStarted = useRef(false);
  const panActive = useRef(false);
  const callbacks = useRef({ onDragEnd, onDragMove });
  useEffect(() => {
    callbacks.current = { onDragEnd, onDragMove };
  }, [onDragEnd, onDragMove]);
  useEffect(
    () => () => {
      if (dragStarted.current) callbacks.current.onDragEnd(null);
    },
    []
  );
  const [panResponder, setPanResponder] = useState<ReturnType<typeof PanResponder.create> | null>(null);
  useEffect(() => {
    setPanResponder(
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          dragStarted.current && Math.abs(gesture.dy) > 4,
        onPanResponderGrant: () => { panActive.current = true; },
        onPanResponderMove: (event) => callbacks.current.onDragMove(event.nativeEvent.pageY),
        onPanResponderRelease: (event) => {
          dragStarted.current = false;
          panActive.current = false;
          callbacks.current.onDragEnd(event.nativeEvent.pageY);
        },
        onPanResponderTerminate: () => {
          dragStarted.current = false;
          panActive.current = false;
          callbacks.current.onDragEnd(null);
        },
      })
    );
  }, []);
  const statusLabel =
    book.status === 'READING' ? 'Reading' : book.status === 'FINISHED' ? 'Finished' : 'To read';

  return (
    <View ref={onCardRef} collapsable={false} testID={`library-book-${book.isbn13}`}>
    <Animated.View
      {...(!expanded ? panResponder?.panHandlers : {})}
      testID={`library-drag-${book.isbn13}`}
      style={[
        styles.bookCard,
        dragging && styles.bookCardDragging,
        dragging && { transform: [{ translateY }] },
      ]}>
      <Pressable
        accessibilityLabel={`${expanded ? 'Collapse' : 'Expand'} details for ${book.title}`}
        accessibilityHint={expanded ? undefined : 'Long press and drag to reorder this card'}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => {
          if (dragStarted.current) return;
          setExpanded((current) => !current);
          setEditingStatus(false);
        }}
        onLongPress={(event) => {
          if (expanded) return;
          dragStarted.current = true;
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
          onDragStart(event.nativeEvent.pageY);
        }}
        onPressOut={() => {
          if (!dragStarted.current || panActive.current) return;
          setTimeout(() => {
            if (dragStarted.current && !panActive.current) {
              dragStarted.current = false;
              callbacks.current.onDragEnd(null);
            }
          }, 0);
        }}
        style={({ pressed }) => [styles.libraryCardSummary, pressed && styles.pressed]}>
        <ThemedText numberOfLines={1} type="smallBold" style={styles.libraryCardTitle}>
          {book.title}
        </ThemedText>
        <ThemedText numberOfLines={1} type="small" themeColor="textSecondary">
          {statusLabel}
        </ThemedText>
        <ThemedText type="smallBold" style={styles.libraryCardChevron}>
          {expanded ? '▴' : '▾'}
        </ThemedText>
      </Pressable>
      {expanded ? (
        <>
      <View style={styles.bookCardTop}>
        <View style={styles.libraryWorkColumn}>
          <ThemedText type="smallBold" style={styles.libraryWorkLabel}>
            SOURCE BOOK
          </ThemedText>
          <TypographicCover
            author={book.author}
            coverTheme={book.coverTheme}
            genre={book.genre}
            title={book.title}
            style={styles.libraryWorkImage}
            width={112}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Change status for ${book.title}`}
            onPress={() => setEditingStatus((current) => !current)}
            style={({ pressed }) => [styles.libraryActionButton, pressed && styles.pressed]}>
            <ThemedText type="smallBold">
              {book.status === 'READING'
                ? 'Reading'
                : book.status === 'FINISHED'
                  ? 'Finished'
                  : 'To read'}{' '}
              ▾
            </ThemedText>
          </Pressable>
        </View>
        <View style={styles.libraryWorkColumn}>
          <ThemedText type="smallBold" style={styles.libraryWorkLabel}>
            SCREEN
          </ThemedText>
          <BookPosterCover
            title={book.title}
            moviePosterPath={book.moviePosterPath}
            movieTitle={book.movieTitle}
            width={112}
          />
          {onPractice ? (
            <Pressable
              accessibilityLabel="Practice"
              accessibilityRole="button"
              onPress={onPractice}
              style={({ pressed }) => [styles.libraryActionButton, pressed && styles.pressed]}>
              <ThemedText type="smallBold">
                Practice
              </ThemedText>
            </Pressable>
          ) : null}
          {!book.movieTitle ? (
            <ThemedText type="small" themeColor="textSecondary" style={styles.manualNote}>
              Added manually · No known adaptation
            </ThemedText>
          ) : null}
            </View>
      </View>
      {editingStatus ? (
        <View style={styles.statusMenu}>
          <View style={styles.statusOptions}>
            {(Object.keys(SHELF_LABELS) as ShelfStatus[]).map((status) => (
              <Pressable
                accessibilityRole="button"
                key={status}
                onPress={() => {
                  onStatusChange(status);
                  setEditingStatus(false);
                }}
                style={({ pressed }) => [styles.statusOption, pressed && styles.pressed]}>
                <ThemedText type="small" style={styles.darkText}>
                  {status === 'TO_BE_READ'
                    ? 'To read'
                    : status === 'READING'
                      ? 'Reading'
                      : 'Finished'}
                </ThemedText>
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              onPress={onRemove}
              style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}>
              <ThemedText type="smallBold" style={styles.removeText}>
                Remove
              </ThemedText>
            </Pressable>
          </View>
        </View>
      ) : null}
        </>
      ) : null}
    </Animated.View>
    </View>
  );
}

function EmptyShelf({ query }: { query: string }) {
  return (
    <View style={styles.emptyState}>
      <ThemedText style={styles.emptyIcon}>📚 + 🎬</ThemedText>
      <ThemedText type="subtitle" style={styles.centered}>
        {query ? 'No matching books' : 'Your reading shelf is empty'}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
        {query
          ? 'Try another title or author, or use Find to add a book.'
          : 'Use Find to search or scan a book, or save favorites while playing the daily puzzle.'}
      </ThemedText>
    </View>
  );
}

export function AddBookContent({
  isBookAdded = () => false,
  onAdd,
  onPuzzlePrepared,
}: {
  isBookAdded?: (candidate: BookCandidate) => boolean;
  onAdd: (candidate: BookCandidate) => void;
  onPuzzlePrepared?: () => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [transientResult, setTransientResult] = useState<BookCandidate | null>(null);
  const [transientResultSource, setTransientResultSource] = useState<'scan' | 'surprise' | null>(
    null
  );
  const [dismissedResults, setDismissedResults] = useState<Set<string>>(() => new Set());
  const [isSurprising, setIsSurprising] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [adaptationsOnly, setAdaptationsOnly] = useState(false);
  const [popularWindow, setPopularWindow] = useState<'all' | 'week'>('all');
  const [scanError, setScanError] = useState<string | null>(null);
  const [preparationJobs, setPreparationJobs] = useState<
    Record<string, PuzzlePreparationStatus>
  >({});
  const [practiceCandidate, setPracticeCandidate] = useState<BookCandidate | null>(null);
  const notifiedPuzzleReadyRef = useRef(new Set<string>());
  const [permission, requestPermission] = useCameraPermissions();
  const searchQuery = useQuery({
    queryKey: ['book-search', submittedQuery, adaptationsOnly],
    queryFn: ({ signal }) => searchBookCatalog(submittedQuery, adaptationsOnly, false, signal),
    enabled: submittedQuery.length >= 2,
    staleTime: 5 * 60 * 1000,
  });
  const results = (transientResult ? [transientResult] : (searchQuery.data ?? []))
    .filter((candidate) => !dismissedResults.has(candidate.isbn13))
    .filter((candidate) => Boolean(transientResult) || !adaptationsOnly || candidate.hasAdaptation)
    .filter(
      (candidate, index, all) => all.findIndex((item) => item.isbn13 === candidate.isbn13) === index
    );
  const incompleteAdaptationsKey = results
    .filter((candidate) => candidate.hasAdaptation && !hasPlayableAdaptation(candidate))
    .map((candidate) => candidate.isbn13)
    .sort()
    .join('|');
  const popularQuery = useQuery({
    queryKey: ['popular-books', popularWindow],
    queryFn: ({ signal }) => fetchPopularBooks(popularWindow === 'week' ? 7 : null, signal),
    staleTime: 15 * 60 * 1000,
  });
  const popularBooks = popularQuery.data ?? [];
  const popularTitle = popularBooks.some((book) => book.rankingSource === 'organic')
    ? 'Popular on Adaptle'
    : 'Recommended to get started';

  useEffect(() => {
    const isbns = incompleteAdaptationsKey.split('|').filter(Boolean);
    if (isbns.length === 0) return;
    let disposed = false;
    void Promise.all(
      isbns.map(async (isbn13) => {
        try {
          const job = await fetchPuzzlePreparationStatus(isbn13);
          return job ? ([isbn13, job] as const) : null;
        } catch (error) {
          console.warn('Unable to load puzzle preparation status', error);
          return null;
        }
      })
    ).then((entries) => {
      if (disposed) return;
      const jobs = Object.fromEntries(
        entries.filter(
          (entry): entry is readonly [string, PuzzlePreparationStatus] => entry !== null
        )
      ) as Record<
        string,
        PuzzlePreparationStatus
      >;
      setPreparationJobs((current) => ({ ...current, ...jobs }));
    });
    return () => {
      disposed = true;
    };
  }, [incompleteAdaptationsKey]);

  useEffect(() => {
    const pendingIsbns = Object.values(preparationJobs)
      .filter((job) => job.status === 'QUEUED' || job.status === 'PROCESSING')
      .map((job) => job.isbn13);
    if (pendingIsbns.length === 0) return;
    let disposed = false;
    const timer = setInterval(() => {
      void Promise.all(
        pendingIsbns.map(async (isbn13) => {
          try {
            return await fetchPuzzlePreparationStatus(isbn13);
          } catch (error) {
            console.warn('Unable to refresh puzzle preparation status', error);
            return null;
          }
        })
      ).then((jobs) => {
        if (disposed) return;
        setPreparationJobs((current) => ({
          ...current,
          ...Object.fromEntries(
            jobs
              .filter((job): job is PuzzlePreparationStatus => job !== null)
              .map((job) => [job.isbn13, job])
          ),
        }));
      });
    }, 3_000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [preparationJobs]);

  useEffect(() => {
    for (const job of Object.values(preparationJobs)) {
      if (
        job.status === 'READY' &&
        !notifiedPuzzleReadyRef.current.has(job.isbn13)
      ) {
        notifiedPuzzleReadyRef.current.add(job.isbn13);
        void onPuzzlePrepared?.().catch((error) => {
          console.warn('Unable to refresh library after puzzle preparation', error);
        });
      }
    }
  }, [onPuzzlePrepared, preparationJobs]);

  const preparePuzzle = async (candidate: BookCandidate) => {
    setPreparationJobs((current) => ({
      ...current,
      [candidate.isbn13]: {
        isbn13: candidate.isbn13,
        status: 'QUEUED',
        errorMessage: null,
        updatedAt: new Date().toISOString(),
      },
    }));
    try {
      const job = await startPuzzlePreparation(candidate);
      setPreparationJobs((current) => ({ ...current, [candidate.isbn13]: job }));
    } catch (error) {
      setPreparationJobs((current) => ({
        ...current,
        [candidate.isbn13]: {
          isbn13: candidate.isbn13,
          status: 'FAILED',
          errorMessage:
            error instanceof Error ? error.message : 'Unable to prepare this puzzle right now.',
          updatedAt: new Date().toISOString(),
        },
      }));
    }
  };

  const startScanning = async () => {
    setScanError(null);
    const response: PermissionResponse | undefined = permission?.granted
      ? permission
      : await requestPermission();
    if (response?.granted) setScanning(true);
  };

  const submitSearch = () => {
    if (query.trim().length < 2) return;
    setTransientResult(null);
    setTransientResultSource(null);
    setDismissedResults(new Set());
    if (query.trim() === submittedQuery) {
      void searchQuery.refetch();
      return;
    }
    setSubmittedQuery(query.trim());
  };

  const showSurpriseBook = async () => {
    setIsSurprising(true);
    setScanError(null);
    try {
      const candidate = await getSurpriseBook();
      if (candidate) {
        setDismissedResults(new Set());
        setTransientResult(candidate);
        setTransientResultSource('surprise');
        setSubmittedQuery('');
      } else {
        setScanError('No surprise adaptation is available right now.');
      }
    } catch (error) {
      setScanError(error instanceof Error ? error.message : 'Surprise search failed.');
    } finally {
      setIsSurprising(false);
    }
  };

  const handleBarcode = async ({ data }: BarcodeScanningResult) => {
    setScanning(false);
    const isbn13 = data.replace(/[^0-9]/g, '');
    setQuery(isbn13);
    try {
      const candidates = await searchBookCatalog(isbn13);
      if (candidates[0]) {
        setDismissedResults(new Set());
        setTransientResult(candidates[0]);
        setTransientResultSource('scan');
        setSubmittedQuery('');
      } else {
        setScanError('No book was found for that ISBN.');
      }
    } catch (error) {
      setScanError(error instanceof Error ? error.message : 'ISBN lookup failed.');
    }
  };

  return (
    <ThemedView style={styles.modalRoot}>
      <SafeAreaView style={styles.modalSafeArea}>
        {scanning ? (
            <View style={styles.cameraContainer}>
              <CameraView
                barcodeScannerSettings={{ barcodeTypes: ['ean13'] }}
                onBarcodeScanned={handleBarcode}
                style={StyleSheet.absoluteFill}
              />
              <View style={styles.cameraOverlay}>
                <ThemedText type="subtitle" style={styles.cameraTitle}>
                  Scan an ISBN-13 barcode
                </ThemedText>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setScanning(false)}
                  style={styles.cameraClose}>
                  <ThemedText type="smallBold" style={styles.lightText}>
                    Cancel scan
                  </ThemedText>
                </Pressable>
              </View>
            </View>
        ) : (
            <ScrollView
              contentContainerStyle={styles.modalContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}>
              <View style={styles.headingRow}>
                <View style={styles.brandRow}>
                  <View style={styles.headerLogoSlot}>
                    <OpenBookArchAppIcon size={48} />
                  </View>
                  <ThemedText numberOfLines={1} style={styles.headerTitle} type="subtitle">
                    Find a Book
                  </ThemedText>
                </View>
                <View style={styles.headingAction}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Scan barcode"
                    onPress={startScanning}
                    style={({ pressed }) => [
                      styles.headerScanButton,
                      pressed && styles.pressed,
                    ]}>
                    <BarcodeIcon color="#163C32" size={28} />
                  </Pressable>
                </View>
              </View>
              <View style={styles.searchRow}>
                <TextInput
                  accessibilityLabel="Search book catalog"
                  onChangeText={setQuery}
                  placeholder="Title, author, or ISBN…"
                  placeholderTextColor="#60646C"
                  returnKeyType="search"
                  onSubmitEditing={submitSearch}
                  style={[styles.searchInput, styles.modalSearchInput]}
                  value={query}
                />
                <View style={styles.adaptationControl}>
                  <Pressable
                    accessibilityLabel="About adaptations-only search"
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() =>
                      Alert.alert(
                        'Adaptations only',
                        'Turn this on to search only for books with a known screen adaptation.'
                      )
                    }
                    style={({ pressed }) => [
                      styles.adaptationInfoButton,
                      pressed && styles.pressed,
                    ]}>
                    <ThemedText type="smallBold" style={styles.adaptationInfoText}>
                      i
                    </ThemedText>
                  </Pressable>
                  <Pressable
                    accessibilityLabel="Show search results with screen adaptations only"
                    accessibilityRole="switch"
                    accessibilityState={{ checked: adaptationsOnly }}
                    onPress={() => {
                      setTransientResult(null);
                      setTransientResultSource(null);
                      setDismissedResults(new Set());
                      setAdaptationsOnly((current) => !current);
                    }}
                    style={({ pressed }) => [
                      styles.adaptationToggle,
                      pressed && styles.pressed,
                    ]}>
                    <View
                      style={[
                        styles.toggleTrack,
                        adaptationsOnly && styles.toggleTrackActive,
                      ]}>
                      <View
                        style={[
                          styles.toggleThumb,
                          adaptationsOnly && styles.toggleThumbActive,
                        ]}
                      />
                    </View>
                  </Pressable>
                </View>
                <Pressable
                  accessibilityLabel="Surprise me"
                  accessibilityRole="button"
                  accessibilityState={{ busy: isSurprising }}
                  disabled={isSurprising}
                  onPress={() => void showSurpriseBook()}
                  style={({ pressed }) => [
                    styles.surpriseButton,
                    pressed && styles.pressed,
                  ]}>
                  {isSurprising ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <GiftIcon color="#FFFFFF" size={24} />
                  )}
                </Pressable>
              </View>
              {permission?.granted === false && (
                <ThemedText type="small" style={styles.permissionText}>
                  Camera permission is required to scan. You can still search above.
                </ThemedText>
              )}
              {scanError ? (
                <ThemedText accessibilityRole="alert" type="small" style={styles.errorText}>
                  {scanError}
                </ThemedText>
              ) : null}
              {searchQuery.isFetching ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator color="#117579" size="small" />
                  <ThemedText type="small" themeColor="textSecondary">
                    Searching the catalog…
                  </ThemedText>
                </View>
              ) : null}
              {searchQuery.isError ? (
                <ThemedText accessibilityRole="alert" type="small" style={styles.errorText}>
                  {searchQuery.error instanceof Error
                    ? searchQuery.error.message
                    : 'Book search failed.'}
                </ThemedText>
              ) : null}
              <View style={styles.results}>
                {!searchQuery.isFetching &&
                !searchQuery.isError &&
                submittedQuery.length >= 2 &&
                results.length === 0 ? (
                  <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
                    No books found. Check the title, author, or ISBN.
                  </ThemedText>
                ) : null}
                {results.map((candidate) => {
                  const added = isBookAdded(candidate);
                  const preparationJob = preparationJobs[candidate.isbn13];
                  const puzzleReady =
                    candidate.inCatalog === false &&
                    (hasPlayableAdaptation(candidate) || preparationJob?.status === 'READY');
                  const puzzlePending =
                    preparationJob?.status === 'QUEUED' ||
                    preparationJob?.status === 'PROCESSING';
                  const canPrepare =
                    candidate.inCatalog === false &&
                    Boolean(candidate.hasAdaptation && candidate.tmdbId && candidate.movieTitle) &&
                    !puzzleReady;
                  return (
                    <SwipeableResult
                      onDismiss={() =>
                        setDismissedResults((current) => new Set(current).add(candidate.isbn13))
                      }
                      key={candidate.isbn13}>
                      <View style={styles.resultCard}>
                        {transientResultSource === 'surprise' ? (
                          <View style={styles.surpriseHint}>
                            <ThemedText
                              numberOfLines={1}
                              type="small"
                              themeColor="textSecondary"
                              style={styles.surpriseHintText}>
                              Surprise pick, press
                            </ThemedText>
                            <GiftIcon color="#A84732" size={16} />
                            <ThemedText
                              numberOfLines={1}
                              type="small"
                              themeColor="textSecondary"
                              style={styles.surpriseHintText}>
                              to refresh
                            </ThemedText>
                          </View>
                        ) : null}
                        <View style={styles.bookCardTop}>
                          <View style={styles.libraryWorkColumn}>
                            <ThemedText type="smallBold" style={styles.libraryWorkLabel}>
                              SOURCE BOOK
                            </ThemedText>
                            <TypographicCover
                              author={candidate.author}
                              coverTheme={candidate.coverTheme}
                              genre={candidate.genre}
                              title={candidate.title}
                              style={styles.libraryWorkImage}
                              width={112}
                            />
                          </View>
                          <View style={styles.libraryWorkColumn}>
                            <ThemedText type="smallBold" style={styles.libraryWorkLabel}>
                              SCREEN
                            </ThemedText>
                            <BookPosterCover
                              title={candidate.title}
                              moviePosterPath={candidate.moviePosterPath}
                              movieTitle={candidate.movieTitle}
                              width={112}
                            />
                          </View>
                        </View>
                        <View style={styles.resultActions}>
                          {puzzleReady ? (
                            <Pressable
                              accessibilityLabel="Practice"
                              accessibilityRole="button"
                              onPress={() => setPracticeCandidate(candidate)}
                              style={({ pressed }) => [
                                styles.resultPuzzleButton,
                                pressed && styles.pressed,
                              ]}>
                              <ThemedText type="smallBold" style={styles.resultAddText}>
                                Practice
                              </ThemedText>
                            </Pressable>
                          ) : canPrepare ? (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityState={{
                                busy: puzzlePending,
                                disabled: puzzlePending,
                              }}
                              disabled={puzzlePending}
                              onPress={() => void preparePuzzle(candidate)}
                              style={({ pressed }) => [
                                styles.resultPuzzleButton,
                                puzzlePending && styles.disabledButton,
                                pressed && !puzzlePending && styles.pressed,
                              ]}>
                              <ThemedText type="smallBold" style={styles.resultAddText}>
                                {puzzlePending
                                  ? 'Preparing puzzle…'
                                  : preparationJob?.status === 'FAILED'
                                    ? 'Retry puzzle preparation'
                                    : 'Prepare Puzzle'}
                              </ThemedText>
                            </Pressable>
                          ) : null}
                          <Pressable
                            accessibilityRole="button"
                            accessibilityState={{ disabled: added }}
                            disabled={added}
                            onPress={() => onAdd(candidate)}
                            style={({ pressed }) => [
                              styles.resultAddButton,
                              added && styles.resultAddButtonAdded,
                              pressed && !added && styles.pressed,
                            ]}>
                            <ThemedText
                              type="smallBold"
                              style={added ? styles.resultAddTextAdded : styles.resultAddText}>
                              {added ? 'Added to library' : 'Add to library'}
                            </ThemedText>
                          </Pressable>
                        </View>
                        {puzzlePending ? (
                          <ThemedText
                            accessibilityLiveRegion="polite"
                            type="small"
                            themeColor="textSecondary"
                            style={styles.centered}>
                            Preparing your puzzle. This can take about a minute.
                          </ThemedText>
                        ) : preparationJob?.status === 'FAILED' &&
                          preparationJob.errorMessage ? (
                          <ThemedText
                            accessibilityRole="alert"
                            type="small"
                            style={styles.errorText}>
                            {preparationJob.errorMessage}
                          </ThemedText>
                        ) : null}
                      </View>
                    </SwipeableResult>
                  );
                })}
              </View>
              <View style={styles.popularSection}>
                <View style={styles.popularHeadingRow}>
                  <ThemedText type="default" style={styles.popularHeading}>
                    {popularTitle}
                  </ThemedText>
                  <View style={styles.popularWindowControl}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: popularWindow === 'all' }}
                      onPress={() => setPopularWindow('all')}
                      style={[
                        styles.popularWindowButton,
                        popularWindow === 'all' && styles.popularWindowButtonSelected,
                      ]}>
                      <ThemedText
                        type="smallBold"
                        style={
                          popularWindow === 'all'
                            ? styles.popularWindowTextSelected
                            : styles.popularWindowText
                        }>
                        All time
                      </ThemedText>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: popularWindow === 'week' }}
                      onPress={() => setPopularWindow('week')}
                      style={[
                        styles.popularWindowButton,
                        popularWindow === 'week' && styles.popularWindowButtonSelected,
                      ]}>
                      <ThemedText
                        type="smallBold"
                        style={
                          popularWindow === 'week'
                            ? styles.popularWindowTextSelected
                            : styles.popularWindowText
                        }>
                        This week
                      </ThemedText>
                    </Pressable>
                  </View>
                </View>
                {popularQuery.isPending ? (
                  <ActivityIndicator color="#117579" size="small" />
                ) : popularQuery.isError ? (
                  <ThemedText accessibilityRole="alert" type="small" style={styles.errorText}>
                    {popularQuery.error instanceof Error
                      ? popularQuery.error.message
                      : 'Recommendations are unavailable.'}
                  </ThemedText>
                ) : (
                  <FlatList
                    horizontal
                    data={popularBooks}
                    keyExtractor={(book) => book.isbn13}
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.popularList}
                    renderItem={({ item: book }) => (
                      <PopularBookCard
                        added={isBookAdded(book)}
                        book={book}
                        onAdd={() => onAdd(book)}
                      />
                    )}
                  />
                )}
              </View>
            </ScrollView>
                  )}
      </SafeAreaView>
      <Modal
        animationType="slide"
        onRequestClose={() => setPracticeCandidate(null)}
        presentationStyle="fullScreen"
        visible={practiceCandidate !== null}>
        {practiceCandidate ? (
          <SafeAreaView style={styles.modalSafeArea}>
            <AdaptationPractice
              author={practiceCandidate.author}
              isbn13={practiceCandidate.isbn13}
              onClose={() => setPracticeCandidate(null)}
              title={practiceCandidate.title}
              tmdbId={practiceCandidate.tmdbId}
            />
          </SafeAreaView>
        ) : null}
      </Modal>
    </ThemedView>
  );
}

function PopularBookCard({
  book,
  added,
  onAdd,
}: {
  book: PopularBook;
  added: boolean;
  onAdd: () => void;
}) {
  return (
    <View style={styles.popularCard} testID={`popular-book-${book.isbn13}`}>
      <TypographicCover
        author={book.author}
        coverTheme={book.coverTheme}
        genre={book.genre}
        title={book.title}
        width={104}
      />
      <ThemedText numberOfLines={1} type="smallBold" style={styles.popularAuthor}>
        {book.author}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {book.publicationYear ?? 'Year unknown'}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={styles.popularCount}>
        {book.readerCount
          ? `${book.readerCount} ${book.readerCount === 1 ? 'reader' : 'readers'}`
          : 'Adaptle pick'}
      </ThemedText>
                <Pressable
                  accessibilityRole="button"
        accessibilityState={{ disabled: added }}
        onPress={added ? undefined : onAdd}
        style={({ pressed }) => [
          styles.popularAddButton,
          added && styles.popularAddButtonAdded,
          pressed && !added && styles.pressed,
        ]}>
        <ThemedText
          type="smallBold"
          style={added ? styles.popularAddTextAdded : styles.popularAddText}>
          {added ? 'Added' : '+ Add'}
        </ThemedText>
                </Pressable>
              </View>
  );
}

function SwipeableResult({
  children,
  onDismiss,
}: {
  children: React.ReactNode;
  onDismiss: () => void;
}) {
  const [translateX] = useState(() => new Animated.Value(0));
  const opacity = translateX.interpolate({
    inputRange: [-180, 0],
    outputRange: [0.35, 1],
    extrapolate: 'clamp',
  });
  const dismissProgress = translateX.interpolate({
    inputRange: [-100, 0],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });
  const [panResponder] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) =>
        gesture.dx < -8 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
      onPanResponderMove: (_event, gesture) => {
        translateX.setValue(Math.min(0, gesture.dx));
      },
      onPanResponderRelease: (_event, gesture) => {
        if (gesture.dx < -90 || gesture.vx < -0.55) {
          Animated.timing(translateX, {
            duration: 120,
            toValue: -420,
            useNativeDriver: true,
          }).start(({ finished }) => {
            if (finished) onDismiss();
          });
          return;
        }
        Animated.spring(translateX, {
          speed: 24,
          toValue: 0,
          useNativeDriver: true,
        }).start();
      },
      onPanResponderTerminate: () => {
        Animated.spring(translateX, {
          toValue: 0,
          useNativeDriver: true,
        }).start();
      },
    })
  );

  return (
    <View style={styles.swipeableResult}>
      <Animated.View style={[styles.dismissTarget, { opacity: dismissProgress }]}>
        <ThemedText type="smallBold" style={styles.dismissText}>
          Dismiss
        </ThemedText>
      </Animated.View>
      <Animated.View
        {...panResponder.panHandlers}
        style={[styles.swipeableResultContent, { opacity, transform: [{ translateX }] }]}>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center' },
  safeArea: { flex: 1, maxWidth: MaxContentWidth, width: '100%' },
  content: {
    gap: Spacing.two,
    padding: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.six,
  },
  headingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'space-between',
    width: '100%',
  },
  brandRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
  },
  headerTitle: {
    color: '#143326',
    fontSize: 24,
    fontWeight: 800,
    lineHeight: 32,
  },
  headerLogoSlot: {
    alignItems: 'center',
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  headingAction: {
    alignItems: 'center',
    flexShrink: 0,
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  librarySearchButton: {
    alignItems: 'center',
    borderRadius: 22,
    flexShrink: 0,
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  filters: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
    marginBottom: Spacing.two,
    marginTop: Spacing.one,
  },
  filterItem: {
    alignItems: 'center',
    flex: 1,
    gap: Spacing.one,
  },
  discoveryActions: { flexDirection: 'row', gap: Spacing.two },
  popularSection: { gap: Spacing.two },
  popularHeadingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'space-between',
  },
  popularHeading: { color: '#173E32', flex: 1, fontWeight: '700' },
  popularWindowControl: {
    backgroundColor: '#F4EEE6',
    borderRadius: 999,
    flexDirection: 'row',
    padding: 2,
  },
  popularWindowButton: {
    borderRadius: 999,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  popularWindowButtonSelected: { backgroundColor: '#E6F1ED' },
  popularWindowText: { color: '#60646C', fontSize: 12, lineHeight: 16 },
  popularWindowTextSelected: { color: '#163C32', fontSize: 12, lineHeight: 16 },
  popularList: { gap: Spacing.two },
  popularCard: {
    alignItems: 'stretch',
    backgroundColor: '#F8F4EE',
    borderRadius: 14,
    gap: Spacing.one,
    padding: Spacing.two,
    width: 120,
  },
  popularAuthor: { color: '#173E32', marginTop: Spacing.one },
  popularCount: { fontSize: 12, lineHeight: 16 },
  popularAddButton: {
    alignItems: 'center',
    backgroundColor: '#163C32',
    borderRadius: 999,
    minHeight: 36,
    justifyContent: 'center',
    marginTop: Spacing.one,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  popularAddButtonAdded: { backgroundColor: '#E6F1ED' },
  popularAddText: { color: '#FFFFFF' },
  popularAddTextAdded: { color: '#163C32' },
  filterButton: {
    ...Depth.surface,
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderColor: '#D9DFDB',
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 34,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two - Spacing.one,
    width: '100%',
  },
  filterButtonSelected: {
    ...Depth.raised,
    backgroundColor: '#A84732',
    borderColor: '#A84732',
  },
  filterButtonText: { color: '#173E32', fontSize: 13, lineHeight: 16, textAlign: 'center' },
  filterButtonSelectedText: {
    color: '#FFFFFF',
    fontSize: 13,
    lineHeight: 16,
    textAlign: 'center',
  },
  filterCount: {
    color: '#60646C',
    fontSize: 12,
    lineHeight: 14,
    textAlign: 'center',
  },
  searchInput: {
    backgroundColor: '#F4EEE6',
    borderRadius: 14,
    color: '#1B2924',
    fontSize: 16,
    padding: Spacing.three,
  },
  shelfSearchRow: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two },
  shelfSearchInput: { flex: 1 },
  shelfSearchClose: {
    alignItems: 'center',
    height: 48,
    justifyContent: 'center',
    width: 40,
  },
  bookList: { gap: Spacing.three },
  bookCard: {
    ...Depth.raised,
    backgroundColor: '#F8F4EE',
    borderRadius: 18,
    gap: Spacing.three,
    padding: Spacing.three,
  },
  libraryCardSummary: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two },
  libraryCardTitle: { flex: 1 },
  bookCardDragging: { opacity: 0.75, transform: [{ scale: 0.98 }] },
  libraryCardChevron: { color: '#117579', width: 16 },
  bookCardTop: { flexDirection: 'row', gap: Spacing.three },
  libraryWorkColumn: { alignItems: 'center', flex: 1, gap: Spacing.two },
  libraryWorkLabel: {
    color: '#117579',
    fontSize: 12,
    letterSpacing: 0.8,
    lineHeight: 16,
    textTransform: 'uppercase',
  },
  libraryWorkImage: { aspectRatio: 2 / 3 },
  manualNote: { marginTop: Spacing.one },
  libraryActionButton: {
    ...Depth.surface,
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    width: 112,
  },
  statusMenu: { gap: Spacing.two },
  statusOptions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.one,
  },
  removeButton: {
    alignItems: 'center',
    borderColor: '#A84732',
    borderRadius: 999,
    borderWidth: 1,
    flex: 1,
    justifyContent: 'center',
    minHeight: 36,
    paddingHorizontal: 1,
    paddingVertical: Spacing.one,
  },
  removeText: { color: '#A84732' },
  statusOption: {
    alignItems: 'center',
    backgroundColor: '#E8E1D7',
    borderRadius: 999,
    flex: 1,
    justifyContent: 'center',
    minHeight: 36,
    paddingHorizontal: 1,
    paddingVertical: Spacing.one,
  },
  emptyState: { alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.six },
  emptyIcon: { fontSize: 48, lineHeight: 58 },
  centered: { textAlign: 'center' },
  modalRoot: { flex: 1 },
  modalSafeArea: { flex: 1 },
  modalContent: {
    gap: Spacing.three,
    padding: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.three,
  },
  searchRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
  },
  modalSearchInput: {
    flex: 1,
    minWidth: 0,
  },
  headerScanButton: {
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderColor: '#D9DFDB',
    borderRadius: 999,
    borderWidth: 1,
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  loadingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'center',
    padding: Spacing.three,
  },
  surpriseButton: {
    ...Depth.raised,
    alignItems: 'center',
    backgroundColor: '#A84732',
    borderRadius: 999,
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  adaptationControl: {
    alignItems: 'center',
    flexShrink: 0,
    gap: 2,
    height: 64,
    justifyContent: 'center',
  },
  adaptationInfoButton: {
    alignItems: 'center',
    borderColor: '#60646C',
    borderRadius: 999,
    borderWidth: 1,
    height: 16,
    justifyContent: 'center',
    width: 16,
  },
  adaptationInfoText: {
    color: '#60646C',
    fontSize: 10,
    lineHeight: 12,
  },
  adaptationToggle: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  toggleTrack: {
    backgroundColor: '#C8CECB',
    borderRadius: 999,
    height: 40,
    justifyContent: 'flex-end',
    padding: 2,
    width: 24,
  },
  toggleTrackActive: { backgroundColor: '#117579' },
  toggleThumb: {
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    height: 20,
    width: 20,
  },
  toggleThumbActive: { transform: [{ translateY: -16 }] },
  results: { gap: Spacing.three },
  swipeableResult: { overflow: 'hidden' },
  swipeableResultContent: { backgroundColor: '#FFFFFF' },
  dismissTarget: {
    alignItems: 'flex-end',
    backgroundColor: '#A84732',
    bottom: 0,
    justifyContent: 'center',
    left: 0,
    paddingHorizontal: Spacing.four,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  dismissText: { color: '#FFFFFF' },
  resultCard: {
    ...Depth.surface,
    backgroundColor: '#F8F4EE',
    borderRadius: 18,
    gap: Spacing.three,
    padding: Spacing.three,
  },
  surpriseHint: {
    alignItems: 'center',
    alignSelf: 'stretch',
    flexDirection: 'row',
    flexWrap: 'nowrap',
    gap: Spacing.one,
    justifyContent: 'center',
    minHeight: 20,
    width: '100%',
  },
  surpriseHintText: { flexShrink: 0, flexWrap: 'nowrap' },
  resultActions: { gap: Spacing.two },
  resultPuzzleButton: {
    alignItems: 'center',
    backgroundColor: '#173E32',
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: Spacing.three,
    width: '100%',
  },
  disabledButton: { opacity: 0.6 },
  resultAddButton: {
    alignItems: 'center',
    backgroundColor: '#117579',
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: Spacing.three,
    width: '100%',
  },
  resultAddButtonAdded: { backgroundColor: '#E6F1ED' },
  resultAddText: { color: '#FFFFFF' },
  resultAddTextAdded: { color: '#2F7D5D' },
  cameraContainer: { backgroundColor: '#000000', flex: 1 },
  cameraOverlay: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'space-between',
    padding: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
  },
  cameraTitle: { color: '#FFFFFF', textAlign: 'center' },
  cameraClose: {
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: 999,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
  },
  permissionText: { color: '#A84732' },
  errorText: { color: '#A84732', textAlign: 'center' },
  lightText: { color: '#FFFFFF' },
  darkText: { color: '#173E32' },
  pressed: { opacity: 0.65 },
});
