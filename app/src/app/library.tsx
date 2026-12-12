import * as Haptics from 'expo-haptics';
import { useMemo, useState } from 'react';
import { Animated, FlatList, Modal, PanResponder, Pressable, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path, Rect } from 'react-native-svg';

import {
  CompactBookCard,
  confirmLibraryBookRemoval,
  LibrarySyncNotice,
  RecommendationDialog,
} from '@/components/library-card';
import { styles } from '@/components/library-styles';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { OpenBookArchAppIcon } from '@/components/OpenBookArchAppIcon';
import { TabFindIcon } from '@/components/tab-icons';
import {
  hasPlayableAdaptation,
  type BookCandidate,
  type LibraryBook,
} from '@/data/library-data';
import { useLibraryData } from '@/providers/app-data-provider';
import { AdaptationPractice } from '@/components/adaptation-practice';

type LibraryFilter = 'ALL' | 'UNRATED' | 'BOOK' | 'MOVIE';

export default function LibraryScreen() {
  const { books, isLibraryLoading, libraryError, removeBook } = useLibraryData();
  const [filter, setFilter] = useState<LibraryFilter>('ALL');
  const [recommendationIsbn, setRecommendationIsbn] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('grid');
  const [listActionsIsbn, setListActionsIsbn] = useState<string | null>(null);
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
      <SafeAreaView style={styles.safeArea}>
        <FlatList
          key={viewMode}
          testID="library-list"
          numColumns={viewMode === 'grid' ? 3 : 1}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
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
                  enableArtworkPreview
                  commonThread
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
                listMenuOpen={listActionsIsbn === book.isbn13}
                onListMenuOpenChange={(open) =>
                  setListActionsIsbn(open ? book.isbn13 : null)
                }
                onRecommend={() => setRecommendationIsbn(book.isbn13)}
                onRemove={() =>
                  confirmLibraryBookRemoval(book, () => removeBook(book.isbn13))
                }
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

              <ThemedText
                type="small"
                themeColor="textSecondary"
                style={styles.libraryArtworkHelper}>
                Tap a card to flip the artwork. Long-press to enlarge.
              </ThemedText>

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
  onRemove,
  onPractice,
  listMenuOpen,
  onListMenuOpenChange,
}: {
  book: LibraryBook;
  onRecommend: () => void;
  onRemove: () => void;
  onPractice?: () => void;
  listMenuOpen: boolean;
  onListMenuOpenChange: (open: boolean) => void;
}) {
  const [translateX] = useState(() => new Animated.Value(0));
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          gesture.dx < -8 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderMove: (_event, gesture) => {
          translateX.setValue(Math.max(-112, Math.min(0, gesture.dx)));
        },
        onPanResponderRelease: (_event, gesture) => {
          Animated.spring(translateX, {
            toValue: 0,
            speed: 24,
            bounciness: 0,
            useNativeDriver: true,
          }).start();
          if (shouldRemoveLibraryCardOnSwipe(gesture.dx, gesture.vx)) {
            void Haptics.selectionAsync().catch(() => undefined);
            onRemove();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(translateX, {
            toValue: 0,
            speed: 24,
            bounciness: 0,
            useNativeDriver: true,
          }).start();
        },
      }),
    [onRemove, translateX]
  );
  return (
    <View testID={`library-book-${book.isbn13}`}>
      <View style={styles.librarySwipeContainer}>
        <View
          pointerEvents="none"
          style={styles.libraryRemoveTarget}
          testID={`library-remove-target-${book.isbn13}`}>
          <ThemedText type="smallBold" style={styles.libraryRemoveText}>
            Remove
          </ThemedText>
        </View>
        <Animated.View
          {...panResponder.panHandlers}
          testID={`library-swipe-${book.isbn13}`}
          style={[styles.librarySwipeCard, { transform: [{ translateX }] }]}>
          <CompactBookCard
            book={book}
            enableArtworkPreview
            premiseAvailable={Boolean(book.storyPremise?.trim() || hasPlayableAdaptation(book))}
            commonThread
            onRecommend={onRecommend}
            onPractice={onPractice}
            listOverflow
            listMenuOpen={listMenuOpen}
            onListMenuOpenChange={onListMenuOpenChange}
            onSummaryPress={() => {
              onListMenuOpenChange(false);
            }}
          />
        </Animated.View>
      </View>
    </View>
  );
}

export function shouldRemoveLibraryCardOnSwipe(dx: number, vx: number) {
  return dx <= -96 || vx <= -0.75;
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
