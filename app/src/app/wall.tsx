import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { BookPosterCover } from '@/components/book-poster-cover';
import { ComparisonBalanceIcon } from '@/components/comparison-balance-icon';
import { CommonThreadIcon } from '@/components/common-thread-icon';
import { LibraryActionIcon } from '@/components/library-action-icon';
import { DiscoveryCard, SwipeableResult } from '@/components/catalogue-result-card';
import { TabFindIcon } from '@/components/tab-icons';
import {
  ARTWORK_PREVIEW_WIDTH,
  recommendationColors,
  styles as libraryStyles,
} from '@/components/library-styles';
import { OpenBookArchAppIcon } from '@/components/OpenBookArchAppIcon';
import { PageTransition } from '@/components/page-transition';
import { PageHelpButton } from '@/components/floating-user-guide';
import { RecommendationDialog, LibraryIcon } from '@/components/library-card';
import { AdaptationComparisonDialog, PremiseDialog } from '@/components/premise-dialog';
import { ThemedText } from '@/components/themed-text';
import { useLibraryAdd } from '@/components/use-library-add';
import { BottomTabInset, Colors, Depth, MaxContentWidth, Spacing } from '@/constants/theme';
import {
  findExistingLibraryMatch,
  type BookCandidate,
  type LibraryBook,
  type Recommendation,
} from '@/data/library-data';
import {
  wallWorkToCandidate,
  type WallPair,
  type WallSnippet,
  type WallSnippetType,
} from '@/data/wall-data';
import { useWallFeed } from '@/hooks/use-wall-feed';
import { useCatalogueDiscovery } from '@/hooks/use-catalogue-discovery';
import { useLibraryData } from '@/providers/app-data-provider';
import { getGuestIdentity } from '@/lib/guest-identity';
import {
  fetchWallRecommendationDetails,
  type WallRecommendationDetail,
} from '@/lib/supabase';
import { trackAppEvent } from '@/lib/analytics';

const RECOMMENDATION_LOADING_MINIMUM_MS = 250;

export default function WallScreen() {
  const feedQuery = useWallFeed();
  const { refetch, refreshNow } = feedQuery;
  const feed = feedQuery.data;
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [pullRefreshError, setPullRefreshError] = useState<string | null>(null);
  const { books, pendingUpdateIsbns } = useLibraryData();
  const { addBook, confirmation } = useLibraryAdd();
  const refreshWall = useCallback(async () => {
    setPullRefreshing(true);
    setPullRefreshError(null);
    try {
      await refreshNow();
    } catch (error) {
      setPullRefreshError(error instanceof Error ? error.message : 'The Wall could not refresh.');
    } finally {
      setPullRefreshing(false);
    }
  }, [refreshNow]);
  const refreshRecommendations = useCallback(() => {
    void refetch();
    setTimeout(() => void refetch(), 800);
    setTimeout(() => void refetch(), 2500);
  }, [refetch]);
  const library = useMemo<WallLibrary>(
    () => ({
      books,
      pendingUpdateIsbns,
      onAdd: addBook,
      onRecommendationChange: refreshRecommendations,
    }),
    [addBook, books, pendingUpdateIsbns, refreshRecommendations]
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const discovery = useCatalogueDiscovery({ books });
  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    discovery.clear();
  }, [discovery]);
  const renderCard = useCallback(
    ({ item }: { item: WallPair }) => <WallCard library={library} pair={item} />,
    [library]
  );

  return (
    <PageTransition style={styles.root}>
      <SafeAreaView style={styles.safeArea}>
        <FlatList
          contentContainerStyle={styles.content}
          data={feed?.pairs ?? []}
          initialNumToRender={5}
          keyExtractor={(pair) => pair.id}
          maxToRenderPerBatch={4}
          refreshControl={
            <RefreshControl
              colors={['#163C32']}
              onRefresh={() => void refreshWall()}
              refreshing={pullRefreshing}
              tintColor="#163C32"
            />
          }
          removeClippedSubviews
          renderItem={renderCard}
          showsVerticalScrollIndicator={false}
          testID="wall-scroll-view"
          windowSize={5}
          ListHeaderComponent={
            <>
              <View style={styles.headingRow}>
                <View style={styles.brandRow}>
                  <View style={styles.headerLogoSlot}>
                    <OpenBookArchAppIcon size={48} />
                  </View>
                  <ThemedText numberOfLines={1} style={styles.headerTitle} type="subtitle">
                    Wall
                  </ThemedText>
                </View>
                <View style={styles.headerActions} testID="wall-header-actions">
                  {Platform.OS === 'web' ? (
                    <Pressable
                      accessibilityLabel="Refresh Wall"
                      accessibilityRole="button"
                      accessibilityState={{
                        busy: pullRefreshing,
                        disabled: pullRefreshing,
                      }}
                      disabled={pullRefreshing}
                      onPress={() => void refreshWall()}
                      style={({ pressed }) => [
                        styles.headerAction,
                        pullRefreshing && styles.disabledControl,
                        pressed && styles.pressed,
                      ]}>
                      <View style={styles.webRefreshCircle} testID="wall-refresh-circle">
                        {pullRefreshing ? (
                          <ActivityIndicator color="#163C32" size="small" />
                        ) : (
                          <RefreshIcon color="#163C32" size={20} />
                        )}
                      </View>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityLabel={
                      searchOpen ? 'Close search adaptations' : 'Search adaptations'
                    }
                    accessibilityRole="button"
                    accessibilityState={{ expanded: searchOpen }}
                    onPress={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
                    style={({ pressed }) => [styles.headerAction, pressed && styles.pressed]}>
                    <TabFindIcon color="#163C32" size={28} />
                  </Pressable>
                  <PageHelpButton path="/wall" />
                </View>
              </View>

              {searchOpen ? (
                <View style={libraryStyles.shelfSearchRow}>
                  <TextInput
                    accessibilityLabel="Search book catalog"
                    autoFocus
                    onChangeText={discovery.setQuery}
                    onSubmitEditing={() => {
                      if (discovery.query.trim().length >= 2) {
                        trackAppEvent('catalogue_searched', { surface: 'wall' });
                      }
                      discovery.submitSearch();
                    }}
                    placeholder="Book, author, or film…"
                    placeholderTextColor="#60646C"
                    returnKeyType="search"
                    style={[libraryStyles.searchInput, libraryStyles.shelfSearchInput]}
                    value={discovery.query}
                  />
                  <Pressable
                    accessibilityLabel="Clear and close catalogue search"
                    accessibilityRole="button"
                    onPress={closeSearch}
                    style={libraryStyles.shelfSearchClose}>
                    <ThemedText type="subtitle">×</ThemedText>
                  </Pressable>
                </View>
              ) : null}
              {discovery.searchQuery.isFetching ? (
                <View style={libraryStyles.loadingRow}>
                  <ActivityIndicator color="#117579" size="small" />
                  <ThemedText type="small" themeColor="textSecondary">
                    Searching the catalog…
                  </ThemedText>
                </View>
              ) : null}
              {discovery.searchQuery.isError ? (
                <ThemedText accessibilityRole="alert" type="small" style={styles.discoveryError}>
                  {discovery.searchQuery.error instanceof Error
                    ? discovery.searchQuery.error.message
                    : 'Catalogue search failed.'}
                </ThemedText>
              ) : null}
              {!discovery.searchQuery.isFetching &&
              !discovery.searchQuery.isError &&
              discovery.submittedQuery.length >= 2 &&
              discovery.searchResults.length === 0 ? (
                <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
                  {"This item isn't in Adaptle yet"}
                </ThemedText>
              ) : null}
              {discovery.searchResults.map((candidate) => (
                <View key={candidate.isbn13} testID={`wall-search-result-${candidate.isbn13}`}>
                  <WallDiscoveryCard
                    candidate={candidate}
                    discovery={discovery}
                    library={library}
                  />
                </View>
              ))}
              {(feedQuery.error || pullRefreshError) && feed ? (
                <View style={styles.refreshMessage}>
                  <ThemedText accessibilityRole="alert" type="small" themeColor="textSecondary">
                    {pullRefreshError ??
                      'The Wall could not refresh. Showing the latest saved feed.'}
                  </ThemedText>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void feedQuery.refetch()}
                    style={styles.retryLink}>
                    <ThemedText type="smallBold" style={styles.retryText}>
                      Retry
                    </ThemedText>
                  </Pressable>
                </View>
              ) : null}

              {!feed && feedQuery.isPending ? (
                <WallStatus
                  accessibilityLabel="Loading Wall"
                  title="Loading the Wall"
                  description="Finding the newest book-to-screen snippet…"
                />
              ) : null}

              {!feed && feedQuery.error ? (
                <WallStatus
                  accessibilityLabel="Wall unavailable"
                  title="The Wall is unavailable"
                  description={
                    feedQuery.error instanceof Error
                      ? feedQuery.error.message
                      : 'The latest adaptation snippets could not be loaded.'
                  }
                  onRetry={() => void feedQuery.refetch()}
                />
              ) : null}

              {feed && feed.pairs.length === 0 ? (
                <WallStatus
                  accessibilityLabel="Wall has no snippets"
                  title="No snippets yet"
                  description="The first reviewed adaptation snippet has not been published."
                  onRetry={() => void feedQuery.refetch()}
                />
              ) : null}
            </>
          }
        />
        {confirmation}
      </SafeAreaView>
    </PageTransition>
  );
}

export type WallLibrary = {
  books: LibraryBook[];
  pendingUpdateIsbns: string[];
  onAdd: (candidate: BookCandidate) => boolean;
  onRecommendationChange?: () => void;
};

function WallLibraryAction({
  compact,
  library,
  showAddedNotice = true,
  size,
  work,
}: {
  compact?: boolean;
  library: WallLibrary;
  showAddedNotice?: boolean;
  size?: number;
  work: LibraryBook;
}) {
  const candidate = wallWorkToCandidate(work);
  const [addedVisible, setAddedVisible] = useState(false);
  const addedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedBook = findExistingLibraryMatch(library.books, candidate);
  const pendingUpdate =
    Boolean(savedBook && library.pendingUpdateIsbns.includes(savedBook.isbn13)) ||
    library.pendingUpdateIsbns.includes(candidate.isbn13);

  useEffect(
    () => () => {
      if (addedTimer.current) clearTimeout(addedTimer.current);
    },
    []
  );

  const addToLibrary = () => {
    if (!library.onAdd(candidate)) return;
    if (!showAddedNotice) return;
    if (addedTimer.current) clearTimeout(addedTimer.current);
    setAddedVisible(true);
    addedTimer.current = setTimeout(() => {
      addedTimer.current = null;
      setAddedVisible(false);
    }, 1800);
  };

  return (
    <View style={styles.wallLibraryAction}>
      {addedVisible ? (
        <View accessibilityLiveRegion="polite" style={styles.addedNotice}>
          <ThemedText style={styles.addedNoticeText} type="smallBold">
            Added to Library
          </ThemedText>
        </View>
      ) : null}
      <LibraryActionIcon
        candidate={candidate}
        onPress={addToLibrary}
        pendingUpdate={pendingUpdate}
        compact={compact}
        savedBook={savedBook}
        size={size}
      />
    </View>
  );
}

function WallDiscoveryCard({
  candidate,
  discovery,
  layout = 'list',
  library,
}: {
  candidate: BookCandidate;
  discovery: ReturnType<typeof useCatalogueDiscovery>;
  layout?: 'list' | 'grid';
  library: WallLibrary;
}) {
  const savedBook = findExistingLibraryMatch(library.books, candidate);
  const pendingUpdate =
    Boolean(savedBook && library.pendingUpdateIsbns.includes(savedBook.isbn13)) ||
    library.pendingUpdateIsbns.includes(candidate.isbn13);
  return (
    <SwipeableResult onDismiss={() => discovery.dismiss(candidate.isbn13)}>
      <View style={libraryStyles.resultCard} testID={`find-result-${candidate.isbn13}`}>
        <DiscoveryCard
          candidate={candidate}
          layout={layout}
          leadingAction={
            <LibraryActionIcon
              candidate={candidate}
              onPress={() => library.onAdd(candidate)}
              pendingUpdate={pendingUpdate}
              savedBook={savedBook}
            />
          }
          savedBook={savedBook}
        />
      </View>
    </SwipeableResult>
  );
}

export const WallCard = memo(function WallCard({
  library,
  pair,
}: {
  library?: WallLibrary;
  pair: WallPair;
}) {
  const [showBookCover, setShowBookCover] = useState(false);
  const [recommendationCount, setRecommendationCount] = useState(pair.recommendationCount);
  const optimisticRecommendationCount = useRef<number | null>(null);
  const [recommendationDetails, setRecommendationDetails] = useState<
    WallRecommendationDetail[]
  >([]);
  const [recommendationDetailsLoading, setRecommendationDetailsLoading] = useState(false);
  const [recommendationDetailsError, setRecommendationDetailsError] = useState<string | null>(
    null
  );
  const [guestAlias, setGuestAlias] = useState<string | null>(null);
  useEffect(() => {
    if (optimisticRecommendationCount.current !== null) {
      if (pair.recommendationCount === optimisticRecommendationCount.current) {
        setRecommendationCount(pair.recommendationCount);
        optimisticRecommendationCount.current = null;
      }
      return;
    }
    setRecommendationCount(pair.recommendationCount);
  }, [pair.recommendationCount]);
  useEffect(() => {
    trackAppEvent('wall_card_viewed', { isbn13: pair.book.isbn13 });
  }, [pair.book.isbn13]);
  const [openPanel, setOpenPanel] = useState<
    'premise' | 'comparison' | 'threads' | 'recommendation' | 'artwork' | null
  >(null);
  const comparisons = useMemo(
    () => pair.snippets.filter((snippet) => snippet.type !== 'COMMON_THREAD'),
    [pair.snippets]
  );
  const visibleComparisonCount = comparisons.length;
  const threads = useMemo(
    () => pair.snippets.filter((snippet) => snippet.type === 'COMMON_THREAD'),
    [pair.snippets]
  );
  const close = () => setOpenPanel(null);
  useEffect(() => {
    if (openPanel !== 'recommendation') return;
    let active = true;
    const minimumLoadingTime = new Promise<void>((resolve) => {
      setTimeout(resolve, RECOMMENDATION_LOADING_MINIMUM_MS);
    });
    void Promise.all([
      fetchWallRecommendationDetails(pair.book.isbn13),
      getGuestIdentity(),
      minimumLoadingTime,
    ])
      .then(([details, identity]) => {
        if (!active) return;
        setRecommendationDetails(details);
        setGuestAlias(identity?.alias ?? null);
      })
      .catch(() => {
        if (!active) return;
        setRecommendationDetails([]);
        setGuestAlias(null);
        setRecommendationDetailsError('Recommendations could not be loaded. Please try again.');
      })
      .finally(() => {
        if (active) setRecommendationDetailsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [openPanel, pair.book.isbn13]);
  const sharedByAliases =
    pair.sharedByAliases ?? (pair.sharedByAlias ? [pair.sharedByAlias] : []);
  const savedRecommendation = findExistingLibraryMatch(
    library?.books ?? [],
    wallWorkToCandidate(pair.book)
  )?.recommendation;
  const [recommendation, setRecommendation] = useState<Recommendation | null>(
    savedRecommendation ?? null
  );
  useEffect(() => setRecommendation(savedRecommendation ?? null), [savedRecommendation]);

  return (
    <View style={styles.card} testID={`wall-card-${pair.id}`}>
      <View style={styles.cardHeader}>
        <View style={styles.cardAttribution}>
          {sharedByAliases.length > 0 ? (
            <ThemedText numberOfLines={1} type="smallBold" style={styles.cardEyebrow}>
              Shared by {sharedByAliases.join(', ')}
            </ThemedText>
          ) : null}
          <ThemedText
            numberOfLines={1}
            type={sharedByAliases.length > 0 ? 'small' : 'smallBold'}
            style={sharedByAliases.length > 0 ? styles.cardTimestamp : styles.cardEyebrow}>
            {formatPublishedAt(pair.latestSnippetAt)}
          </ThemedText>
        </View>
        <View style={styles.cardHeaderActions}>
          {library ? <WallLibraryAction compact library={library} work={pair.book} /> : null}
        </View>
      </View>

      <View style={styles.artworkButton}>
        <BookPosterCover
          aspectRatio={5 / 2}
          banner
          bookCoverPublisher={pair.book.bookCoverPublisher}
          bookCoverUrl={pair.book.bookCoverUrl}
          moviePosterPath={pair.book.moviePosterPath}
          movieTitle={pair.book.movieTitle}
          onLongPress={() => setOpenPanel('artwork')}
          onVisibleFaceChange={(visibleFace) => {
            setShowBookCover(visibleFace);
            trackAppEvent('wall_card_flipped', {
              isbn13: pair.book.isbn13,
              face: visibleFace ? 'book' : 'movie',
            });
          }}
          showBookCover={showBookCover}
          showAttribution={false}
          showFlipHint={false}
          title={pair.book.title}
          width="100%"
        />
      </View>

      <View style={styles.identity}>
        <ThemedText style={styles.identityLabel} type="smallBold">
          {showBookCover ? 'BOOK' : 'MOVIE'}
        </ThemedText>
        <ThemedText style={styles.identityTitle} type="subtitle">
          {showBookCover ? pair.book.title : pair.book.movieTitle}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
          {showBookCover
            ? `${pair.book.author} · ${pair.book.publicationYear}`
            : `${pair.book.director} · ${pair.book.movieYear}`}
        </ThemedText>
      </View>

      <View style={styles.actionBar}>
        <WallActionButton
          icon="premise"
          label="Premise"
          onPress={() => {
            trackAppEvent('wall_premise_opened', { isbn13: pair.book.isbn13 });
            setOpenPanel('premise');
          }}
        />
        <WallActionButton
          count={visibleComparisonCount}
          icon="comparison"
          label="Comparison"
          onPress={() => {
            trackAppEvent('wall_comparison_opened', { isbn13: pair.book.isbn13 });
            setOpenPanel('comparison');
          }}
        />
        <WallActionButton
          count={threads.length}
          icon="threads"
          label="Threads"
          onPress={() => {
            trackAppEvent('wall_thread_opened', { isbn13: pair.book.isbn13 });
            setOpenPanel('threads');
          }}
        />
        <WallActionButton
          alwaysCount
          count={recommendationCount}
          icon="recommendation"
          label="Recommendations"
          recommendation={recommendation}
          onPress={() => {
            setRecommendationDetails([]);
            setRecommendationDetailsError(null);
            setRecommendationDetailsLoading(true);
            setOpenPanel('recommendation');
          }}
        />
      </View>

      {openPanel === 'artwork' ? (
        <ArtworkPreview
          onClose={close}
          onFaceChange={setShowBookCover}
          showBookCover={showBookCover}
          testID={`wall-artwork-preview-${pair.book.isbn13}`}
          visible
          work={pair.book}
        />
      ) : null}
      {openPanel === 'premise' ? (
        <PremiseDialog
          isbn13={pair.book.isbn13}
          onClose={close}
          text={pair.book.storyPremise}
          title={pair.book.title}
          visible
        />
      ) : null}
      {openPanel === 'comparison' ? (
        <AdaptationComparisonDialog
          author={pair.book.author}
          bookCoverUrl={pair.book.bookCoverUrl}
          bookCoverPublisher={pair.book.bookCoverPublisher}
          comparison={publishedComparison(comparisons)}
          director={pair.book.director}
          enlargeThumbnails
          isbn13={pair.book.isbn13}
          moviePosterPath={pair.book.moviePosterPath}
          movieTitle={pair.book.movieTitle}
          movieYear={pair.book.movieYear}
          onClose={close}
          publicationYear={pair.book.publicationYear}
          title={pair.book.title}
          visible
        />
      ) : null}
      {openPanel === 'threads' ? (
        <WallSnippetsModal heading="Threads" onClose={close} visible work={pair.book}>
          {threads.map((snippet) => (
            <ThreadSnippet key={snippet.id} library={library} snippet={snippet} />
          ))}
        </WallSnippetsModal>
      ) : null}
      {openPanel === 'recommendation' ? (
        <RecommendationDialog
          book={{ ...pair.book, recommendation }}
          candidate={wallWorkToCandidate(pair.book)}
          recommendationDetails={recommendationDetails}
          recommendationDetailsError={recommendationDetailsError}
          recommendationDetailsLoading={recommendationDetailsLoading}
          guestAlias={guestAlias}
          showRemove={false}
          wallMode
          onRecommendationChange={(nextRecommendation) => {
            setRecommendation(nextRecommendation);
            if (!recommendation && nextRecommendation) {
              setRecommendationCount((count) => {
                const nextCount = count + 1;
                optimisticRecommendationCount.current = nextCount;
                return nextCount;
              });
            } else if (recommendation && !nextRecommendation) {
              setRecommendationCount((count) => {
                const nextCount = Math.max(0, count - 1);
                optimisticRecommendationCount.current = nextCount;
                return nextCount;
              });
            }
            library?.onRecommendationChange?.();
          }}
          onClose={close}
        />
      ) : null}
    </View>
  );
});

function WallActionButton({
  alwaysCount = false,
  count,
  icon,
  label,
  recommendation,
  onPress,
}: {
  alwaysCount?: boolean;
  count?: number;
  icon: 'premise' | 'comparison' | 'threads' | 'recommendation';
  label: string;
  recommendation?: LibraryBook['recommendation'];
  onPress: () => void;
}) {
  const disabled = icon === 'recommendation' ? false : count === 0;
  const color = disabled ? '#A9B1AD' : '#163C32';
  return (
    <Pressable
      accessibilityLabel={
        alwaysCount ? `${label}, ${count ?? 0}` : count ? `${label}, ${count}` : label
      }
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.actionButton, pressed && !disabled && styles.actionPressed]}>
      <WallActionIcon
        color={icon === 'recommendation' && recommendation ? recommendationColors[recommendation] : color}
        name={icon}
        recommendation={recommendation}
      />
      {(count || alwaysCount) ? (
        <View style={styles.actionCount}>
          <ThemedText style={styles.actionCountText}>{count}</ThemedText>
        </View>
      ) : null}
    </Pressable>
  );
}

function WallActionIcon({
  color,
  name,
  recommendation,
}: {
  color: string;
  name: 'premise' | 'comparison' | 'threads' | 'recommendation';
  recommendation?: LibraryBook['recommendation'];
}) {
  if (name === 'comparison') {
    return <ComparisonBalanceIcon color={color} size={22} />;
  }
  if (name === 'threads') {
    return <CommonThreadIcon color={color} size={22} />;
  }
  if (name === 'recommendation') {
    return (
      <LibraryIcon
        name={recommendation ? 'heart' : 'heart-outline'}
        color={recommendation ? recommendationColors[recommendation] : '#858783'}
        size={22}
      />
    );
  }
  return (
    <Svg aria-hidden fill="none" height={22} viewBox="0 0 24 24" width={22}>
      {name === 'premise' ? (
        <Path
          d="M3.5 5.5c3-1.2 5.8-.7 8.5 1.5v13c-2.7-2.2-5.5-2.7-8.5-1.5ZM20.5 5.5c-3-1.2-5.8-.7-8.5 1.5v13c2.7-2.2 5.5-2.7 8.5-1.5Z"
          stroke={color}
          strokeLinejoin="round"
          strokeWidth={1.8}
        />
      ) : null}
    </Svg>
  );
}

function RefreshIcon({ color, size }: { color: string; size: number }) {
  return (
    <Svg aria-hidden fill="none" height={size} viewBox="0 0 24 24" width={size}>
      <Path
        d="M20 7v5h-5M4 17v-5h5M18.5 11a6.5 6.5 0 0 0-11-4.6L4 9m2 4a6.5 6.5 0 0 0 11 4.6L20 15"
        stroke={color}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.8}
      />
    </Svg>
  );
}

function WallSnippetsModal({
  children,
  heading,
  onClose,
  visible,
  work,
}: {
  children: ReactNode;
  heading: string;
  onClose: () => void;
  visible: boolean;
  work: LibraryBook;
}) {
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.modalBackdrop}>
        <View
          accessibilityLabel={`${heading} for ${work.title}`}
          accessibilityViewIsModal
          style={styles.modalDialog}
          testID={`wall-${heading.toLowerCase()}-${work.isbn13}`}>
          <View style={styles.modalHeading}>
            <View accessibilityLabel={`${heading} heading`} style={styles.modalEyebrowRow}>
              <CommonThreadIcon color="#117579" size={22} />
              <ThemedText type="smallBold" style={styles.modalEyebrow}>
                {heading}
              </ThemedText>
            </View>
            <ThemedText style={styles.modalTitle}>{work.title}</ThemedText>
            {work.movieTitle && work.movieTitle !== work.title ? (
              <ThemedText type="small" themeColor="textSecondary">
                Film: {work.movieTitle}
              </ThemedText>
            ) : null}
          </View>
          <ScrollView contentContainerStyle={styles.modalList}>{children}</ScrollView>
          <Pressable
            accessibilityLabel={`Close ${heading.toLowerCase()}`}
            accessibilityRole="button"
            onPress={onClose}
            style={styles.modalClose}>
            <ThemedText type="smallBold" style={styles.modalCloseText}>
              Close
            </ThemedText>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function publishedComparison(snippets: WallSnippet[]) {
  const body = (type: WallSnippetType) => snippets.find((snippet) => snippet.type === type)?.body;
  return {
    readFirstIf: body('WHY_READ'),
    watchFirstIf: body('WHY_WATCH'),
    oneLineVerdict: body('MAIN_DIFFERENCE'),
    specificDifferences: snippets
      .filter((snippet) => snippet.type === 'SPECIFIC_DIFFERENCE')
      .map((snippet, index) => ({
        category: snippet.connectionCategory as
          'CHARACTER' | 'PLOT' | 'ENDING' | 'SETTING' | 'TIMELINE' | 'TONE' | 'SUBPLOT',
        detail: snippet.body,
        position: index + 1,
      })),
  };
}

function ThreadSnippet({ library, snippet }: { library?: WallLibrary; snippet: WallSnippet }) {
  const partnerTitle =
    snippet.connectionMode === 'BOOK' ? snippet.partner?.title : snippet.partner?.movieTitle;
  return (
    <View style={styles.threadItem}>
      <ThemedText type="smallBold" style={styles.snippetLabel}>
        In common with <ThemedText style={styles.partnerTitle}>{partnerTitle}</ThemedText>
      </ThemedText>
      <View style={styles.connectionRow} testID="common-thread-row">
        {snippet.partner ? <PartnerThumbnail partner={snippet.partner} /> : null}
        <View style={styles.connectionText}>
          {snippet.connectionCategory ? (
            <ThemedText type="small" style={styles.connectionLabel}>
              {snippet.connectionCategory}
            </ThemedText>
          ) : null}
          <ThemedText style={styles.snippetBody}>{snippet.body}</ThemedText>
        </View>
        {library && snippet.partner ? (
          <WallLibraryAction
            library={library}
            showAddedNotice={false}
            size={24}
            work={snippet.partner}
          />
        ) : null}
      </View>
    </View>
  );
}

function PartnerThumbnail({ partner }: { partner: LibraryBook }) {
  const [showBookCover, setShowBookCover] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const showsBook = Boolean(partner.bookCoverUrl && (showBookCover || !partner.moviePosterPath));

  return (
    <>
      <Pressable
        accessibilityHint="Tap to flip between movie poster and book cover, or long press to enlarge"
        accessibilityLabel={`${showsBook ? 'Show movie poster' : 'Show book cover'} for ${partner.title}`}
        accessibilityRole="button"
        delayLongPress={350}
        onLongPress={() => {
          void Haptics.selectionAsync().catch((error) =>
            console.warn('Unable to provide artwork preview haptic feedback', error)
          );
          setPreviewOpen(true);
        }}
        onPress={() => {
          void Haptics.selectionAsync().catch((error) =>
            console.warn('Unable to provide cover rotation haptic feedback', error)
          );
          setShowBookCover((visible) => !visible);
        }}
        style={({ pressed }) => [styles.partnerThumbnail, pressed && styles.pressed]}
        testID={`partner-thumbnail-${partner.isbn13}`}>
        <BookPosterCover
          bookCoverPublisher={partner.bookCoverPublisher}
          bookCoverUrl={partner.bookCoverUrl}
          fallbackVariant="compact"
          interactive={false}
          moviePosterPath={partner.moviePosterPath}
          movieTitle={partner.movieTitle}
          showBookCover={showBookCover}
          showFlipHint={false}
          title={partner.title}
          width={44}
        />
      </Pressable>
      {previewOpen ? (
        <ArtworkPreview
          onClose={() => setPreviewOpen(false)}
          onFaceChange={setShowBookCover}
          showBookCover={showBookCover}
          testID={`partner-preview-${partner.isbn13}`}
          visible
          work={partner}
        />
      ) : null}
    </>
  );
}

/** Library's centred enlarge popup for the currently visible artwork face. */
function ArtworkPreview({
  onClose,
  onFaceChange,
  showBookCover,
  testID,
  visible,
  work,
}: {
  onClose: () => void;
  onFaceChange: (showBookCover: boolean) => void;
  showBookCover: boolean;
  testID: string;
  visible: boolean;
  work: LibraryBook;
}) {
  const showsBook = Boolean(work.bookCoverUrl && (showBookCover || !work.moviePosterPath));
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      {visible ? (
        <Pressable
          accessibilityLabel={`Close artwork preview for ${work.title}`}
          accessibilityRole="button"
          onPress={onClose}
          style={libraryStyles.libraryArtworkPreviewBackdrop}>
          <View
            accessibilityLabel={`Artwork preview for ${work.title}`}
            accessibilityViewIsModal
            style={libraryStyles.libraryArtworkPreviewDialog}
            testID={testID}>
            <BookPosterCover
              bookCoverPublisher={work.bookCoverPublisher}
              bookCoverUrl={work.bookCoverUrl}
              moviePosterPath={work.moviePosterPath}
              movieTitle={work.movieTitle}
              onVisibleFaceChange={onFaceChange}
              showAttribution
              showBookCover={showBookCover}
              title={work.title}
              width={ARTWORK_PREVIEW_WIDTH}
            />
            <View style={libraryStyles.libraryArtworkPreviewDetails}>
              <ThemedText type="smallBold" style={libraryStyles.libraryArtworkPreviewMedium}>
                {showsBook ? 'Book' : 'Movie'}
              </ThemedText>
              <ThemedText type="smallBold" style={libraryStyles.libraryArtworkPreviewTitle}>
                {showsBook ? work.title : (work.movieTitle ?? work.title)}
              </ThemedText>
              <ThemedText type="small" style={libraryStyles.libraryArtworkPreviewMetadata}>
                {(showsBook ? [work.author, work.publicationYear] : [work.director, work.movieYear])
                  .filter(Boolean)
                  .join(' · ')}
              </ThemedText>
            </View>
            <Pressable
              accessibilityLabel={`Close enlarged artwork for ${work.title}`}
              accessibilityRole="button"
              onPress={onClose}
              style={libraryStyles.dialogClose}>
              <ThemedText type="smallBold" style={libraryStyles.dialogSecondaryText}>
                Close
              </ThemedText>
            </Pressable>
          </View>
        </Pressable>
      ) : null}
    </Modal>
  );
}

function WallStatus({
  accessibilityLabel,
  description,
  onRetry,
  title,
}: {
  accessibilityLabel: string;
  description: string;
  onRetry?: () => void;
  title: string;
}) {
  return (
    <View accessibilityLabel={accessibilityLabel} style={styles.status}>
      <ThemedText style={styles.statusIcon}>🎬 📖</ThemedText>
      <ThemedText type="subtitle" style={styles.centered}>
        {title}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
        {description}
      </ThemedText>
      {onRetry ? (
        <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retryButton}>
          <ThemedText type="smallBold" style={styles.lightText}>
            Try again
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

function formatPublishedAt(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    month: 'short',
  }).format(new Date(value));
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', flex: 1 },
  safeArea: { flex: 1, maxWidth: MaxContentWidth, width: '100%' },
  content: {
    gap: 12,
    padding: Spacing.four,
    paddingHorizontal: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.six,
  },
  headingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'space-between',
    minHeight: 56,
    width: '100%',
  },
  webRefreshCircle: {
    alignItems: 'center',
    borderColor: '#173E32',
    borderRadius: 15,
    borderWidth: 1.5,
    height: 30,
    justifyContent: 'center',
    width: 30,
  },
  brandRow: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two },
  headerLogoSlot: {
    alignItems: 'center',
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  headerTitle: {
    color: '#143326',
    fontSize: 24,
    fontWeight: 800,
    lineHeight: 32,
  },
  headerActions: { alignItems: 'center', flexDirection: 'row', gap: 0 },
  headerAction: {
    alignItems: 'center',
    borderRadius: 999,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  refreshMessage: {
    alignItems: 'center',
    backgroundColor: '#F4EEE6',
    borderRadius: 12,
    flexDirection: 'row',
    gap: Spacing.two,
    padding: Spacing.two,
  },
  retryLink: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.one },
  retryText: { color: '#117579' },
  discoveryError: { color: '#A84732', textAlign: 'center' },
  disabled: { opacity: 0.45 },
  card: {
    ...Depth.raised,
    alignSelf: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    gap: 6,
    maxWidth: 560,
    overflow: 'hidden',
    paddingBottom: Spacing.half,
    paddingHorizontal: 12,
    paddingTop: Spacing.two,
    width: '100%',
  },
  cardHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
    minHeight: 32,
  },
  cardAttribution: { flex: 1, gap: 0 },
  cardEyebrow: { color: '#117579', flex: 1 },
  cardTimestamp: { color: '#60646C', fontSize: 12, lineHeight: 16 },
  cardHeaderActions: { alignItems: 'flex-end', flex: 1 },
  wallLibraryAction: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.one,
    justifyContent: 'flex-end',
  },
  addedNotice: { alignItems: 'center', justifyContent: 'center' },
  addedNoticeText: { color: '#173E32', fontSize: 12, lineHeight: 16 },
  artworkButton: { alignSelf: 'center', borderRadius: 10, width: '100%' },
  identity: { alignItems: 'center' },
  identityLabel: { color: '#A84732', fontSize: 12, letterSpacing: 1.1, lineHeight: 16 },
  identityTitle: { fontSize: 19, lineHeight: 24, textAlign: 'center' },
  centered: { textAlign: 'center' },
  snippetLabel: { color: '#163C32' },
  partnerTitle: {
    color: '#A84732',
    fontSize: 14,
    fontStyle: 'italic',
    fontWeight: '700',
    lineHeight: 20,
  },
  connectionLabel: { color: '#117579' },
  connectionRow: {
    alignItems: 'center',
    backgroundColor: '#F4EEE6',
    borderRadius: 12,
    flexDirection: 'row',
    gap: Spacing.two,
    padding: Spacing.two,
  },
  connectionText: { flex: 1, gap: 2 },
  partnerThumbnail: { borderRadius: 6 },
  snippetBody: { lineHeight: 22 },
  actionBar: {
    borderColor: '#E3DDD3',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
  },
  actionButton: {
    alignItems: 'center',
    borderRadius: 10,
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'center',
    minHeight: 40,
  },
  actionPressed: { backgroundColor: '#EAE4DA' },
  actionCount: {
    alignItems: 'center',
    backgroundColor: '#117579',
    borderRadius: 999,
    height: 18,
    justifyContent: 'center',
    minWidth: 18,
    paddingHorizontal: 5,
  },
  actionCountText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700', lineHeight: 14 },
  modalBackdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.4)',
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  modalDialog: {
    ...Depth.floating,
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    maxHeight: '82%',
    maxWidth: 520,
    padding: Spacing.three,
    width: '100%',
  },
  modalHeading: { gap: 2, paddingBottom: Spacing.two },
  modalEyebrowRow: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two },
  modalEyebrow: { color: '#117579' },
  modalTitle: { color: '#17221D', fontSize: 20, fontWeight: '700', lineHeight: 28 },
  modalList: { gap: Spacing.two, paddingBottom: Spacing.one },
  modalClose: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    marginTop: Spacing.two,
  },
  modalCloseText: { color: '#173E32' },
  threadItem: { gap: Spacing.one },
  status: {
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    gap: Spacing.two,
    maxWidth: 480,
    padding: Spacing.four,
    width: '100%',
  },
  statusIcon: { fontSize: 30, lineHeight: 38 },
  retryButton: {
    alignItems: 'center',
    backgroundColor: '#173E32',
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: Spacing.four,
  },
  lightText: { color: '#FFFFFF' },
  disabledControl: { opacity: 0.4 },
  pressed: { opacity: 0.68 },
});
