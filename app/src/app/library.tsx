import * as Haptics from 'expo-haptics';
import { useQueryClient } from '@tanstack/react-query';
import { usePathname } from 'expo-router';
import { memo, useCallback, useMemo, useState } from 'react';
import {
  Alert,
  Animated,
  FlatList,
  Modal,
  PanResponder,
  Pressable,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path, Rect } from 'react-native-svg';

import {
  CompactBookCard,
  LibraryRemovalDialog,
  LibrarySyncNotice,
  RecommendationDialog,
} from '@/components/library-card';
import { styles } from '@/components/library-styles';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { OpenBookArchAppIcon } from '@/components/OpenBookArchAppIcon';
import { TabFindIcon } from '@/components/tab-icons';
import {
  canStartAdaptationPractice,
  hasPlayableAdaptation,
  type BookCandidate,
  type LibraryBook,
} from '@/data/library-data';
import { useLibraryData } from '@/providers/app-data-provider';
import { AdaptationPractice } from '@/components/adaptation-practice';
import { CommonThreadDialog } from '@/components/common-thread-dialog';
import { PageHelpButton } from '@/components/floating-user-guide';
import { getGuestIdentity } from '@/lib/guest-identity';
import { wallFeedKey } from '@/lib/query-client';
import { shareWallPair, type CommonThreadMode } from '@/lib/supabase';

type LibraryFilter = 'ALL' | 'UNRATED' | 'BOOK' | 'MOVIE';
const LIBRARY_BATCH_SIZE = 12;

export default function LibraryScreen() {
  const library = useLibraryData();
  const pathname = usePathname();
  return <LibraryContent library={library} active={pathname === '/library'} />;
}

const LibraryContent = memo(
  function LibraryContent({
    library: { books, isLibraryLoading, libraryError, removeBook },
  }: {
    library: ReturnType<typeof useLibraryData>;
    active: boolean;
  }) {
    const queryClient = useQueryClient();
    const [filter, setFilter] = useState<LibraryFilter>('ALL');
    const [recommendationIsbn, setRecommendationIsbn] = useState<string | null>(null);
    const [query, setQuery] = useState('');
    const [visibleCount, setVisibleCount] = useState(LIBRARY_BATCH_SIZE);
    const [searchOpen, setSearchOpen] = useState(false);
    const [viewMode, setViewMode] = useState<'list' | 'grid'>('grid');
    const [listActionsIsbn, setListActionsIsbn] = useState<string | null>(null);
    const [wallShareRequest, setWallShareRequest] = useState<{
      book: LibraryBook;
      alias: string;
    } | null>(null);
    const [wallSharePending, setWallSharePending] = useState(false);
    const [wallShareError, setWallShareError] = useState<string | null>(null);
    const [commonThread, setCommonThread] = useState<{
      book: LibraryBook;
      initialMode: CommonThreadMode;
    } | null>(null);
    const openCommonThread = useCallback((book: LibraryBook, initialMode: CommonThreadMode) => {
      setCommonThread({ book, initialMode });
    }, []);
    const shareBookToWall = useCallback(
      (book: LibraryBook) => {
        void (async () => {
          try {
            const identity = await getGuestIdentity();
            if (!identity) throw new Error('Guest profile is unavailable.');
            setWallShareError(null);
            setWallShareRequest({ book, alias: identity.alias });
          } catch (error) {
            Alert.alert(
              'Unable to share',
              error instanceof Error ? error.message : 'Please try again.'
            );
          }
        })();
      },
      []
    );
    const confirmWallShare = useCallback(async () => {
      if (!wallShareRequest || wallSharePending) return;
      setWallSharePending(true);
      setWallShareError(null);
      try {
        const result = await shareWallPair(
          wallShareRequest.book.isbn13,
          wallShareRequest.alias
        );
        await queryClient.invalidateQueries({ queryKey: wallFeedKey });
        setWallShareRequest(null);
        Alert.alert(
          result.alreadyShared ? 'Already on the Wall' : 'Shared to the Wall',
          result.alreadyShared
            ? `You already shared this pair as ${result.sharedAlias}.`
            : `Your pair is now visible as ${result.sharedAlias}.`
        );
      } catch (error) {
        setWallShareError(
          error instanceof Error ? error.message : 'The pair could not be shared.'
        );
      } finally {
        setWallSharePending(false);
      }
    }, [queryClient, wallSharePending, wallShareRequest]);
    const [practiceBook, setPracticeBook] = useState<{
      isbn13: string;
      title: string;
      author: string;
      tmdbId?: number;
      recommendation?: LibraryBook['recommendation'];
      preparedTarget: BookCandidate;
    } | null>(null);
    const openPractice = useCallback((book: LibraryBook) => {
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
      });
    }, []);
    const changeListMenu = useCallback((isbn13: string, open: boolean) => {
      setListActionsIsbn(open ? isbn13 : null);
    }, []);
    const changeQuery = (value: string) => {
      if (value !== query) setVisibleCount(LIBRARY_BATCH_SIZE);
      setQuery(value);
    };
    const counts = useMemo(
      () => ({
        ALL: books.length,
        UNRATED: books.filter((book) => !book.recommendation).length,
        BOOK: books.filter(
          (book) => book.recommendation === 'BOOK' || book.recommendation === 'BOTH'
        ).length,
        MOVIE: books.filter(
          (book) => book.recommendation === 'MOVIE' || book.recommendation === 'BOTH'
        ).length,
      }),
      [books]
    );
    const matchingBooks = useMemo(() => {
      const normalizedQuery = query.trim().toLowerCase();
      return books.filter(
        (book) =>
          (filter === 'ALL' ||
            (filter === 'UNRATED'
              ? !book.recommendation
              : book.recommendation === filter || book.recommendation === 'BOTH')) &&
          (!normalizedQuery ||
            `${book.title} ${book.author} ${book.movieTitle ?? ''}`
              .toLowerCase()
              .includes(normalizedQuery))
      );
    }, [books, filter, query]);
    const visibleBooks = useMemo(
      () => matchingBooks.slice(0, visibleCount),
      [matchingBooks, visibleCount]
    );
    const rows = useMemo(() => {
      const columns = viewMode === 'grid' ? 3 : 1;
      return Array.from({ length: Math.ceil(visibleBooks.length / columns) }, (_, index) =>
        visibleBooks.slice(index * columns, (index + 1) * columns)
      );
    }, [visibleBooks, viewMode]);
    const nextBatchCount = Math.min(LIBRARY_BATCH_SIZE, matchingBooks.length - visibleBooks.length);
    const recommendationBook = books.find((book) => book.isbn13 === recommendationIsbn);

    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.safeArea}>
          <FlatList
            key={viewMode}
            testID="library-list"
            initialNumToRender={viewMode === 'grid' ? 3 : 8}
            maxToRenderPerBatch={viewMode === 'grid' ? 3 : 8}
            windowSize={7}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            data={rows}
            keyExtractor={(row, index) => {
              // Stable row slots preserve ISBN-keyed cards only within the same row.
              return viewMode === 'grid' ? `row-${index}` : row[0].isbn13;
            }}
            renderItem={({ item: row }) => (
              <View style={viewMode === 'grid' ? styles.libraryGridRow : undefined}>
                {row.map((book) => (
                  <LibraryShelfItem
                    key={book.isbn13}
                    book={book}
                    viewMode={viewMode}
                    listMenuOpen={listActionsIsbn === book.isbn13}
                    onListMenuOpenChange={changeListMenu}
                    onRecommend={setRecommendationIsbn}
                    onRemove={removeBook}
                    onPractice={openPractice}
                    onCommonThread={openCommonThread}
                    onShare={shareBookToWall}
                  />
                ))}
              </View>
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
                  <View style={styles.libraryHeaderActions}>
                    <Pressable
                      accessibilityLabel={viewMode === 'list' ? 'Show grid view' : 'Show list view'}
                      accessibilityRole="button"
                      onPress={() => {
                        setListActionsIsbn(null);
                        setViewMode((mode) => (mode === 'list' ? 'grid' : 'list'));
                      }}
                      style={({ pressed }) => [
                        styles.libraryViewButton,
                        pressed && styles.pressed,
                      ]}>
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
                        if (searchOpen) changeQuery('');
                      }}
                      style={({ pressed }) => [
                        styles.libraryViewButton,
                        pressed && styles.pressed,
                      ]}>
                      <TabFindIcon color="#163C32" size={28} />
                    </Pressable>
                    <PageHelpButton path="/library" />
                  </View>
                </View>

                <View style={styles.filters}>
                  {(['ALL', 'UNRATED', 'BOOK', 'MOVIE'] as const).map((option) => (
                    <ShelfFilterButton
                      count={counts[option]}
                      key={option}
                      option={option}
                      label={
                        { ALL: 'All', UNRATED: 'Unrated', BOOK: 'Book', MOVIE: 'Movie' }[option]
                      }
                      selected={filter === option}
                      onPress={() => {
                        setListActionsIsbn(null);
                        if (option !== filter) setVisibleCount(LIBRARY_BATCH_SIZE);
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
                        changeQuery(value);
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
                        changeQuery('');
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
            ListFooterComponent={
              nextBatchCount > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setListActionsIsbn(null);
                    setVisibleCount((count) => count + LIBRARY_BATCH_SIZE);
                  }}
                  style={({ pressed }) => [styles.findShowMoreAction, pressed && styles.pressed]}>
                  <ThemedText type="smallBold" style={styles.dialogSecondaryText}>
                    Show {nextBatchCount} more
                  </ThemedText>
                </Pressable>
              ) : undefined
            }
          />

          <RecommendationDialog
            book={recommendationBook}
            onClose={() => setRecommendationIsbn(null)}
          />

          <WallShareDialog
            alias={wallShareRequest?.alias ?? null}
            error={wallShareError}
            onClose={() => {
              if (wallSharePending) return;
              setWallShareRequest(null);
              setWallShareError(null);
            }}
            onConfirm={() => void confirmWallShare()}
            pending={wallSharePending}
            title={wallShareRequest?.book.title ?? null}
            visible={wallShareRequest !== null}
          />

          {commonThread ? (
            <CommonThreadDialog
              key={commonThread.book.isbn13}
              book={commonThread.book}
              isbn13={commonThread.book.isbn13}
              initialMode={commonThread.initialMode}
              onClose={() => setCommonThread(null)}
            />
          ) : null}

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
                  preparedTarget={
                    hasPlayableAdaptation(practiceBook.preparedTarget)
                      ? practiceBook.preparedTarget
                      : undefined
                  }
                  onClose={() => setPracticeBook(null)}
                />
              </SafeAreaView>
            ) : null}
          </Modal>
        </SafeAreaView>
      </ThemedView>
    );
  },
  (previous, next) => !next.active || previous.library === next.library
);

export function WallShareDialog({
  alias,
  error,
  onClose,
  onConfirm,
  pending,
  title,
  visible,
}: {
  alias: string | null;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
  pending: boolean;
  title: string | null;
  visible: boolean;
}) {
  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      transparent
      visible={visible}>
      <View style={styles.recommendationBackdrop}>
        <View style={styles.wallShareDialog}>
          <ThemedText style={styles.recommendationTitle} type="subtitle">
            Share to the Wall?
          </ThemedText>
          <ThemedText style={styles.wallShareText} type="default">
            Publish {title} to the public Wall as {alias}?
          </ThemedText>
          {error ? (
            <ThemedText accessibilityLiveRegion="polite" style={styles.wallShareError}>
              {error}
            </ThemedText>
          ) : null}
          <View style={styles.wallShareActions}>
            <Pressable
              accessibilityLabel="Cancel Wall share"
              accessibilityRole="button"
              disabled={pending}
              onPress={onClose}
              style={({ pressed }) => [
                styles.wallShareCancel,
                pending && styles.disabledControl,
                pressed && styles.pressed,
              ]}>
              <ThemedText style={styles.dialogSecondaryText} type="smallBold">
                Cancel
              </ThemedText>
            </Pressable>
            <Pressable
              accessibilityLabel="Confirm share to Wall"
              accessibilityRole="button"
              disabled={pending}
              onPress={onConfirm}
              style={({ pressed }) => [
                styles.wallShareConfirm,
                pending && styles.disabledControl,
                pressed && styles.pressed,
              ]}>
              <ThemedText style={styles.wallShareConfirmText} type="smallBold">
                {pending ? 'Sharing…' : 'Share'}
              </ThemedText>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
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

const LibraryShelfItem = memo(function LibraryShelfItem({
  book,
  viewMode,
  listMenuOpen,
  onListMenuOpenChange,
  onRecommend,
  onRemove,
  onPractice,
  onCommonThread,
  onShare,
}: {
  book: LibraryBook;
  viewMode: 'grid' | 'list';
  listMenuOpen: boolean;
  onListMenuOpenChange: (isbn13: string, open: boolean) => void;
  onRecommend: (isbn13: string) => void;
  onRemove: (isbn13: string) => void;
  onPractice: (book: LibraryBook) => void;
  onCommonThread: (book: LibraryBook, initialMode: CommonThreadMode) => void;
  onShare: (book: LibraryBook) => void;
}) {
  const practice = canStartAdaptationPractice(book) ? () => onPractice(book) : undefined;
  return viewMode === 'grid' ? (
    <View style={styles.libraryGridItem} testID={`library-book-${book.isbn13}`}>
      <CompactBookCard
        layout="grid"
        book={book}
        enableArtworkPreview
        commonThread
        onCommonThread={(initialMode) => onCommonThread(book, initialMode)}
        onShare={canShareBookToWall(book) ? () => onShare(book) : undefined}
        listMenuOpen={listMenuOpen}
        onListMenuOpenChange={(open) => onListMenuOpenChange(book.isbn13, open)}
        premiseAvailable={Boolean(book.storyPremise?.trim() || hasPlayableAdaptation(book))}
        onRecommend={() => onRecommend(book.isbn13)}
        onPractice={practice}
      />
    </View>
  ) : (
    <LibraryBookCard
      book={book}
      listMenuOpen={listMenuOpen}
      onListMenuOpenChange={(open) => onListMenuOpenChange(book.isbn13, open)}
      onRecommend={() => onRecommend(book.isbn13)}
      onRemove={() => onRemove(book.isbn13)}
      onPractice={practice}
      onCommonThread={(initialMode) => onCommonThread(book, initialMode)}
      onShare={canShareBookToWall(book) ? () => onShare(book) : undefined}
    />
  );
});

function LibraryBookCard({
  book,
  onRecommend,
  onRemove,
  onPractice,
  listMenuOpen,
  onListMenuOpenChange,
  onCommonThread,
  onShare,
}: {
  book: LibraryBook;
  onRecommend: () => void;
  onRemove: () => void;
  onPractice?: () => void;
  listMenuOpen: boolean;
  onListMenuOpenChange: (open: boolean) => void;
  onCommonThread: (initialMode: CommonThreadMode) => void;
  onShare?: () => void;
}) {
  const [translateX] = useState(() => new Animated.Value(0));
  const [removeConfirmationOpen, setRemoveConfirmationOpen] = useState(false);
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
            setRemoveConfirmationOpen(true);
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
    <>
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
              onCommonThread={onCommonThread}
              onShare={onShare}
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
      <LibraryRemovalDialog
        book={book}
        onCancel={() => setRemoveConfirmationOpen(false)}
        onConfirm={() => {
          onRemove();
          setRemoveConfirmationOpen(false);
        }}
        visible={removeConfirmationOpen}
      />
    </>
  );
}

export function canShareBookToWall(
  book: Pick<
    LibraryBook,
    | 'publicationYear'
    | 'bookCoverUrl'
    | 'tmdbId'
    | 'movieYear'
    | 'director'
    | 'moviePosterPath'
    | 'storyPremise'
  >
): boolean {
  return Boolean(
    book.publicationYear &&
    book.bookCoverUrl &&
    book.tmdbId &&
    book.movieYear &&
    book.director?.trim() &&
    book.moviePosterPath &&
    book.storyPremise?.trim()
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
          ? 'Try another search or filter, or use Wall to find a book.'
          : 'Use Wall to discover catalogue adaptations, or save favorites while playing the daily puzzle.'}
      </ThemedText>
    </View>
  );
}
