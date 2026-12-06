import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, FlatList, Modal, PanResponder, Pressable, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path, Rect } from 'react-native-svg';

import {
  CompactBookCard,
  LibrarySyncNotice,
  RecommendationDialog,
} from '@/components/library-card';
import { styles } from '@/components/library-styles';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { OpenBookArchAppIcon } from '@/components/OpenBookArchAppIcon';
import { TabFindIcon } from '@/components/tab-icons';
import { BottomTabInset } from '@/constants/theme';
import {
  hasPlayableAdaptation,
  type BookCandidate,
  type LibraryBook,
} from '@/data/library-data';
import { useLibraryData } from '@/providers/app-data-provider';
import { AdaptationPractice } from '@/components/adaptation-practice';

type LibraryFilter = 'ALL' | 'UNRATED' | 'BOOK' | 'MOVIE';

export default function LibraryScreen() {
  const { books, isLibraryLoading, libraryError, reorderBook } = useLibraryData();
  const [filter, setFilter] = useState<LibraryFilter>('ALL');
  const [recommendationIsbn, setRecommendationIsbn] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [listActionsIsbn, setListActionsIsbn] = useState<string | null>(null);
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
    translateY.setValue(
      pageY - drag.current.startY + scrollOffset.current - drag.current.startOffset
    );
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
      const closest = positions.reduce<{ id: string; distance: number } | null>(
        (best, position) => {
          const distance = Math.abs(position.center - pageY);
          return !best || distance < best.distance ? { id: position.id, distance } : best;
        },
        null
      );
      if (closest) reorderBook(isbn13, closest.id);
    });
  };
  const [practiceBook, setPracticeBook] = useState<{
    isbn13: string;
    title: string;
    author: string;
    tmdbId?: number;
    recommendation?: LibraryBook['recommendation'];
    preparedTarget: BookCandidate;
  } | null>(null);
  const counts = useMemo(
    () => ({
      ALL: books.length,
      UNRATED: books.filter((book) => !book.recommendation).length,
      BOOK: books.filter((book) => book.recommendation === 'BOOK' || book.recommendation === 'BOTH')
        .length,
      MOVIE: books.filter(
        (book) => book.recommendation === 'MOVIE' || book.recommendation === 'BOTH'
      ).length,
    }),
    [books]
  );
  const visibleBooks = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return books.filter(
      (book) =>
        (filter === 'ALL' ||
          (filter === 'UNRATED'
            ? !book.recommendation
            : book.recommendation === filter || book.recommendation === 'BOTH')) &&
        (!normalizedQuery || `${book.title} ${book.author}`.toLowerCase().includes(normalizedQuery))
    );
  }, [books, filter, query]);
  const recommendationBook = books.find((book) => book.isbn13 === recommendationIsbn);

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView ref={viewportRef} style={styles.safeArea}>
        <FlatList
          key={viewMode}
          ref={listRef}
          testID="library-list"
          numColumns={viewMode === 'grid' ? 3 : 1}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={(_width, height) => {
            contentHeight.current = height;
          }}
          onScroll={(event) => {
            scrollOffset.current = event.nativeEvent.contentOffset.y;
            if (drag.current?.moved) {
              translateY.setValue(
                drag.current.pageY -
                  drag.current.startY +
                  scrollOffset.current -
                  drag.current.startOffset
              );
            }
          }}
          scrollEventThrottle={16}
          scrollEnabled={draggingIsbn === null}
          showsVerticalScrollIndicator={false}
          data={visibleBooks}
          keyExtractor={(book) => book.isbn13}
          renderItem={({ item: book }) => {
            const onPractice = hasPlayableAdaptation(book)
              ? () =>
                  setPracticeBook({
                    isbn13: book.isbn13,
                    title: book.title,
                    author: book.author,
                    tmdbId: book.tmdbId,
                    recommendation: book.recommendation,
                    preparedTarget: {
                      ...book,
                      publicationYear: book.publicationYear ?? null,
                      releaseYear: book.movieYear ?? null,
                      numberOfPages: null,
                      subjects: [],
                      source: 'openlibrary_manual',
                    },
                  })
              : undefined;
            return viewMode === 'grid' ? (
              <View style={styles.libraryGridItem} testID={`library-book-${book.isbn13}`}>
                <CompactBookCard
                  layout="grid"
                  book={book}
                  listMenuOpen={listActionsIsbn === book.isbn13}
                  onListMenuOpenChange={(open) =>
                    setListActionsIsbn(open ? book.isbn13 : null)
                  }
                  premiseAvailable={Boolean(
                    book.storyPremise?.trim() || hasPlayableAdaptation(book)
                  )}
                  onRecommend={() => setRecommendationIsbn(book.isbn13)}
                  onPractice={onPractice}
                />
              </View>
            ) : (
              <LibraryBookCard
                book={book}
                dragging={draggingIsbn === book.isbn13}
                translateY={translateY}
                listMenuOpen={listActionsIsbn === book.isbn13}
                onListMenuOpenChange={(open) =>
                  setListActionsIsbn(open ? book.isbn13 : null)
                }
                onCardRef={(view) => {
                  if (view) cardRefs.current.set(book.isbn13, view);
                  else cardRefs.current.delete(book.isbn13);
                }}
                onDragEnd={(pageY) => endDrag(book.isbn13, pageY)}
                onDragMove={moveDrag}
                onDragStart={(pageY) => startDrag(book.isbn13, pageY)}
                onRecommend={() => setRecommendationIsbn(book.isbn13)}
                onPractice={onPractice}
              />
            );
          }}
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
                <View style={styles.libraryHeaderActions}>
                  <Pressable
                    accessibilityLabel={viewMode === 'list' ? 'Show grid view' : 'Show list view'}
                    accessibilityRole="button"
                    onPress={() => {
                      dragGeneration.current += 1;
                      stopAutoScroll();
                      drag.current = null;
                      setDraggingIsbn(null);
                      translateY.setValue(0);
                      scrollOffset.current = 0;
                      setListActionsIsbn(null);
                      setViewMode((mode) => (mode === 'list' ? 'grid' : 'list'));
                    }}
                    style={({ pressed }) => [styles.libraryViewButton, pressed && styles.pressed]}>
                    <Svg
                      aria-hidden
                      width={24}
                      height={24}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#163C32"
                      strokeWidth={1.8}>
                      {viewMode === 'list' ? (
                        <>
                          <Rect x={3} y={3} width={7} height={7} rx={1} />
                          <Rect x={14} y={3} width={7} height={7} rx={1} />
                          <Rect x={3} y={14} width={7} height={7} rx={1} />
                          <Rect x={14} y={14} width={7} height={7} rx={1} />
                        </>
                      ) : (
                        <Path d="M3 5h18M3 12h18M3 19h18" strokeLinecap="round" />
                      )}
                    </Svg>
                  </Pressable>
                  <Pressable
                    accessibilityLabel={
                      searchOpen ? 'Close search my library' : 'Search my library'
                    }
                    accessibilityRole="button"
                    accessibilityState={{ expanded: searchOpen }}
                    onPress={() => {
                      setListActionsIsbn(null);
                      setSearchOpen((open) => !open);
                      if (searchOpen) setQuery('');
                    }}
                    style={({ pressed }) => [styles.libraryViewButton, pressed && styles.pressed]}>
                    <TabFindIcon color="#163C32" size={28} />
                  </Pressable>
                </View>
              </View>

              <View style={styles.filters}>
                {(['ALL', 'UNRATED', 'BOOK', 'MOVIE'] as const).map((option) => (
                  <ShelfFilterButton
                    count={counts[option]}
                    key={option}
                    option={option}
                    label={{ ALL: 'All', UNRATED: 'Unrated', BOOK: 'Book', MOVIE: 'Movie' }[option]}
                    selected={filter === option}
                    onPress={() => {
                      setListActionsIsbn(null);
                      setFilter(option);
                    }}
                  />
                ))}
              </View>

              {searchOpen ? (
                <View style={styles.shelfSearchRow}>
                  <TextInput
                    accessibilityLabel="Search my library"
                    autoFocus
                    onChangeText={(value) => {
                      setListActionsIsbn(null);
                      setQuery(value);
                    }}
                    placeholder="Search my shelf…"
                    placeholderTextColor="#60646C"
                    style={[styles.searchInput, styles.shelfSearchInput]}
                    value={query}
                  />
                  <Pressable
                    accessibilityLabel="Clear and close shelf search"
                    accessibilityRole="button"
                    onPress={() => {
                      setListActionsIsbn(null);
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
              ) : (
                <LibrarySyncNotice />
              )}
            </>
          }
          ListEmptyComponent={
            isLibraryLoading && books.length === 0 ? undefined : libraryError &&
              books.length === 0 ? undefined : (
              <EmptyShelf query={query} filtered={filter !== 'ALL' && books.length > 0} />
            )
          }
        />

        <RecommendationDialog
          book={recommendationBook}
          onClose={() => setRecommendationIsbn(null)}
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
                savedInLibrary
                recommendation={practiceBook.recommendation}
                preparedTarget={practiceBook.preparedTarget}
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
  option,
  selected,
  onPress,
}: {
  count: number;
  label: string;
  option: LibraryFilter;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={`${label} ${count}`}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      hitSlop={7}
      onPress={onPress}
      style={({ pressed }) => [
        styles.filterButton,
        option === 'ALL'
          ? styles.filterAll
          : option === 'UNRATED'
            ? styles.filterUnrated
            : option === 'BOOK'
              ? styles.recommendBook
              : styles.recommendMovie,
        selected && styles.filterButtonSelected,
        pressed && styles.pressed,
      ]}>
      <ThemedText
        type="smallBold"
        style={[styles.filterButtonText, selected && styles.filterButtonTextSelected]}
        numberOfLines={1}>
        {label} {count}
      </ThemedText>
    </Pressable>
  );
}

function LibraryBookCard({
  book,
  onRecommend,
  onPractice,
  dragging,
  translateY,
  onCardRef,
  onDragEnd,
  onDragMove,
  onDragStart,
  listMenuOpen,
  onListMenuOpenChange,
}: {
  book: LibraryBook;
  onRecommend: () => void;
  onPractice?: () => void;
  dragging: boolean;
  translateY: Animated.Value;
  onCardRef: (view: React.ComponentRef<typeof View> | null) => void;
  onDragEnd: (pageY: number | null) => void;
  onDragMove: (pageY: number) => void;
  onDragStart: (pageY: number) => void;
  listMenuOpen: boolean;
  onListMenuOpenChange: (open: boolean) => void;
}) {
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
  const [panResponder, setPanResponder] = useState<ReturnType<typeof PanResponder.create> | null>(
    null
  );
  useEffect(() => {
    setPanResponder(
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          dragStarted.current && Math.abs(gesture.dy) > 4,
        onPanResponderGrant: () => {
          panActive.current = true;
        },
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
  return (
    <View ref={onCardRef} collapsable={false} testID={`library-book-${book.isbn13}`}>
      <Animated.View
        {...panResponder?.panHandlers}
        testID={`library-drag-${book.isbn13}`}
        style={[dragging && styles.bookCardDragging, dragging && { transform: [{ translateY }] }]}>
        <CompactBookCard
          book={book}
          premiseAvailable={Boolean(book.storyPremise?.trim() || hasPlayableAdaptation(book))}
          onRecommend={onRecommend}
          onPractice={onPractice}
          listOverflow
          listMenuOpen={listMenuOpen}
          onListMenuOpenChange={onListMenuOpenChange}
          onSummaryPress={() => {
            onListMenuOpenChange(false);
            return !dragStarted.current;
          }}
          onSummaryLongPress={(event) => {
            dragStarted.current = true;
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
            onDragStart(event.nativeEvent.pageY);
          }}
          onSummaryPressOut={() => {
            if (!dragStarted.current || panActive.current) return;
            setTimeout(() => {
              if (dragStarted.current && !panActive.current) {
                dragStarted.current = false;
                callbacks.current.onDragEnd(null);
              }
            }, 0);
          }}
        />
      </Animated.View>
    </View>
  );
}

function EmptyShelf({ query, filtered }: { query: string; filtered: boolean }) {
  return (
    <View style={styles.emptyState}>
      <ThemedText style={styles.emptyIcon}>📚 + 🎬</ThemedText>
      <ThemedText type="subtitle" style={styles.centered}>
        {query || filtered ? 'No matching books' : 'Your reading shelf is empty'}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
        {query || filtered
          ? 'Try another search or filter, or use Find to add a book.'
          : 'Use Find to discover catalogue adaptations, or save favorites while playing the daily puzzle.'}
      </ThemedText>
    </View>
  );
}
