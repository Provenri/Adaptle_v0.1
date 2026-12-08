import * as Haptics from 'expo-haptics';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import Constants from 'expo-constants';
import {
  ActivityIndicator,
  Animated,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { OpenBookArchAppIcon } from '@/components/OpenBookArchAppIcon';
import { GiftIcon } from '@/components/tab-icons';
import {
  canUpdateSavedBook,
  findExistingLibraryMatch,
  findBestBookSearchMatch,
  type BookCandidate,
  type LibraryBook,
} from '@/data/library-data';
import {
  browseBookCatalog,
  fetchPopularBooks,
  getSurpriseBook,
  searchBookCatalog,
  type PopularBook,
} from '@/lib/supabase';
import { useLibraryData } from '@/providers/app-data-provider';
import {
  CompactBookCard,
  LibrarySyncNotice,
  RecommendationDialog,
} from '@/components/library-card';
import { styles } from '@/components/library-styles';

const DEFAULT_BROWSE_BATCH_SIZE = 50;
const BROWSE_BATCH_SIZES = [25, 50, 100] as const;

export function FindAdaptationContent({
  onAdd,
  addedIsbn,
}: {
  onAdd: (candidate: BookCandidate) => void;
  addedIsbn?: string | null;
}) {
  const { books, pendingUpdateIsbns } = useLibraryData();
  const [recommendationIsbn, setRecommendationIsbn] = useState<string | null>(null);
  const [recommendationPrompt, setRecommendationPrompt] = useState<{ isbn13: string } | null>(null);
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [transientResult, setTransientResult] = useState<BookCandidate | null>(null);
  const [dismissedResults, setDismissedResults] = useState<Set<string>>(() => new Set());
  const [isSurprising, setIsSurprising] = useState(false);
  const [popularWindow, setPopularWindow] = useState<'all' | 'week'>('all');
  const [surpriseError, setSurpriseError] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [coverFilter, setCoverFilter] = useState<FilterChoice>('any');
  const [libraryFilter, setLibraryFilter] = useState<FilterChoice>('any');
  const [draftCoverFilter, setDraftCoverFilter] = useState<FilterChoice>('any');
  const [draftLibraryFilter, setDraftLibraryFilter] = useState<FilterChoice>('any');
  const [browseBatchSize, setBrowseBatchSize] = useState<number>(
    DEFAULT_BROWSE_BATCH_SIZE
  );
  const [draftBrowseBatchSize, setDraftBrowseBatchSize] = useState<number>(
    DEFAULT_BROWSE_BATCH_SIZE
  );
  const [visibleBrowseCount, setVisibleBrowseCount] = useState(
    DEFAULT_BROWSE_BATCH_SIZE
  );
  const searchQuery = useQuery({
    queryKey: ['catalogue-search', submittedQuery],
    queryFn: ({ signal }) => searchBookCatalog(submittedQuery, signal),
    enabled: submittedQuery.length >= 2,
    staleTime: 5 * 60 * 1000,
  });
  const matchesFilters = (candidate: BookCandidate) =>
    filterFindCandidate(candidate, books, coverFilter, libraryFilter);
  const bestSearchMatch = findBestBookSearchMatch(
    (searchQuery.data ?? []).filter(matchesFilters),
    submittedQuery
  );
  const results = (
    transientResult ? [transientResult] : bestSearchMatch ? [bestSearchMatch] : []
  ).filter(
    (candidate) => !dismissedResults.has(candidate.isbn13) && matchesFilters(candidate)
  );
  const popularQuery = useQuery({
    queryKey: ['popular-adaptations', popularWindow],
    queryFn: ({ signal }) => fetchPopularBooks(popularWindow === 'week' ? 7 : null, signal),
    staleTime: 15 * 60 * 1000,
  });
  const popularBooks = (popularQuery.data ?? []).filter(matchesFilters);
  const activeFilterCount =
    Number(coverFilter !== 'any') +
    Number(libraryFilter !== 'any') +
    Number(browseBatchSize !== DEFAULT_BROWSE_BATCH_SIZE);
  const showDevelopmentFilters =
    Constants.expoConfig?.extra?.appVariant === 'development';
  const showingBrowseResults =
    showDevelopmentFilters &&
    activeFilterCount > 0 &&
    submittedQuery.length < 2 &&
    !transientResult;
  const browseQuery = useQuery({
    queryKey: ['catalogue-browse-filtered'],
    queryFn: ({ signal }) => browseBookCatalog(signal),
    enabled: showingBrowseResults,
    staleTime: 5 * 60 * 1000,
  });
  const matchingBrowseResults = (browseQuery.data ?? []).filter(matchesFilters);
  const browseResults = limitFindCandidates(matchingBrowseResults, visibleBrowseCount);
  const visibleResults = showingBrowseResults
    ? browseResults
    : results;
  const popularTitle = popularBooks.some((book) => book.rankingSource === 'organic')
    ? 'Popular on Adaptle'
    : 'Recommended to get started';

  useEffect(() => {
    if (!recommendationPrompt) return;
    const timer = setTimeout(() => setRecommendationPrompt(null), 3000);
    return () => clearTimeout(timer);
  }, [recommendationPrompt]);

  const recommendBook = (candidate: BookCandidate, savedBook?: LibraryBook) => {
    if (savedBook) {
      setRecommendationPrompt(null);
      setRecommendationIsbn(savedBook.isbn13);
    } else {
      setRecommendationPrompt({ isbn13: candidate.isbn13 });
    }
  };

  const submitSearch = () => {
    if (query.trim().length < 2) return;
    setTransientResult(null);
    setSurpriseError(null);
    setDismissedResults(new Set());
    if (query.trim() === submittedQuery) {
      void searchQuery.refetch();
      return;
    }
    setSubmittedQuery(query.trim());
  };

  const showSurpriseBook = async () => {
    setIsSurprising(true);
    setSurpriseError(null);
    try {
      const candidate = await getSurpriseBook();
      if (candidate) {
        setDismissedResults(new Set());
        setTransientResult(candidate);
        setSubmittedQuery('');
      } else {
        setSurpriseError('No surprise adaptation is available right now.');
      }
    } catch (error) {
      setSurpriseError(error instanceof Error ? error.message : 'Surprise search failed.');
    } finally {
      setIsSurprising(false);
    }
  };

  const openFilters = () => {
    setDraftCoverFilter(coverFilter);
    setDraftLibraryFilter(libraryFilter);
    setDraftBrowseBatchSize(browseBatchSize);
    setFiltersOpen(true);
  };

  return (
    <ThemedView style={styles.modalRoot}>
      <SafeAreaView style={styles.modalSafeArea}>
        <ScrollView
          contentContainerStyle={styles.modalContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.headingRow}>
            <View style={[styles.brandRow, styles.findBrandRow]}>
              <View style={styles.headerLogoSlot}>
                <OpenBookArchAppIcon size={48} />
              </View>
              <ThemedText
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={[styles.headerTitle, styles.findHeaderTitle]}
                type="subtitle">
                Find an Adaptation
              </ThemedText>
            </View>
            <View style={styles.headingAction}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Surprise me"
                accessibilityHint="Discover a random catalogue adaptation"
                accessibilityState={{ busy: isSurprising, disabled: isSurprising }}
                disabled={isSurprising}
                onPress={() => void showSurpriseBook()}
                style={({ pressed }) => [styles.searchButton, pressed && styles.pressed]}>
                {isSurprising ? (
                  <ActivityIndicator color="#173E32" size="small" />
                ) : (
                  <GiftIcon color="#173E32" size={24} />
                )}
              </Pressable>
            </View>
          </View>
          <View style={styles.searchRow}>
            <TextInput
              accessibilityLabel="Search book catalog"
              onChangeText={setQuery}
              placeholder="Book, author, or film…"
              placeholderTextColor="#60646C"
              returnKeyType="search"
              onSubmitEditing={submitSearch}
              style={[styles.searchInput, styles.modalSearchInput]}
              value={query}
            />
            <Pressable
              accessibilityLabel="Search adaptations"
              accessibilityRole="button"
              accessibilityState={{ disabled: query.trim().length < 2 }}
              disabled={query.trim().length < 2}
              onPress={submitSearch}
              style={({ pressed }) => [
                styles.searchButton,
                query.trim().length < 2 && styles.disabledControl,
                pressed && styles.pressed,
              ]}>
              <Svg aria-hidden width={24} height={24} viewBox="0 0 24 24">
                <Circle cx={10.5} cy={10.5} r={6.5} fill="none" stroke="#173E32" strokeWidth={2} />
                <Path d="m16 16 5 5" stroke="#173E32" strokeWidth={2} strokeLinecap="round" />
              </Svg>
            </Pressable>
            {showDevelopmentFilters ? <Pressable
              accessibilityLabel="Filter adaptations"
              accessibilityRole="button"
              accessibilityState={{ expanded: filtersOpen }}
              onPress={openFilters}
              style={({ pressed }) => [
                styles.searchButton,
                activeFilterCount > 0 && styles.findFilterActive,
                pressed && styles.pressed,
              ]}>
              <FilterIcon active={activeFilterCount > 0} />
              {activeFilterCount > 0 ? (
                <View style={styles.findFilterBadge}>
                  <ThemedText type="smallBold" style={styles.findFilterBadgeText}>
                    {activeFilterCount}
                  </ThemedText>
                </View>
              ) : null}
            </Pressable> : null}
          </View>
          {surpriseError ? (
            <ThemedText accessibilityRole="alert" type="small" style={styles.errorText}>
              {surpriseError}
            </ThemedText>
          ) : null}
          <LibrarySyncNotice />
          {searchQuery.isFetching || (showingBrowseResults && browseQuery.isFetching) ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator color="#117579" size="small" />
              <ThemedText type="small" themeColor="textSecondary">
                Searching the catalog…
              </ThemedText>
            </View>
          ) : null}
          {searchQuery.isError || (showingBrowseResults && browseQuery.isError) ? (
            <ThemedText accessibilityRole="alert" type="small" style={styles.errorText}>
              {(showingBrowseResults ? browseQuery.error : searchQuery.error) instanceof Error
                ? ((showingBrowseResults ? browseQuery.error : searchQuery.error) as Error).message
                : 'Book search failed.'}
            </ThemedText>
          ) : null}
          <View style={styles.results}>
            {showingBrowseResults ? (
              <ThemedText type="smallBold" style={styles.popularHeading}>
                Showing {browseResults.length} of {matchingBrowseResults.length} matching adaptations
              </ThemedText>
            ) : null}
            {!searchQuery.isFetching &&
            !searchQuery.isError &&
            submittedQuery.length >= 2 &&
            results.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
                {"This item isn't in Adaptle yet"}
              </ThemedText>
            ) : null}
            {visibleResults.map((candidate) => {
              const savedBook = findExistingLibraryMatch(books, candidate);
              const pendingUpdate =
                Boolean(savedBook && pendingUpdateIsbns.includes(savedBook.isbn13)) ||
                pendingUpdateIsbns.includes(candidate.isbn13);
              const card = (
                <>
                  <DiscoveryCard
                    candidate={candidate}
                    savedBook={savedBook}
                    onRecommend={() => recommendBook(candidate, savedBook)}
                    leadingAction={
                      <LibraryActionIcon
                        candidate={candidate}
                        savedBook={savedBook}
                        pendingUpdate={pendingUpdate}
                        onPress={() => onAdd(candidate)}
                      />
                    }
                  />
                  <View style={styles.addedNoticeRow}>
                    {addedIsbn === candidate.isbn13 ? (
                      <ThemedText type="small" themeColor="textSecondary">
                        Added to Library
                      </ThemedText>
                    ) : !savedBook && recommendationPrompt?.isbn13 === candidate.isbn13 ? (
                      <ThemedText
                        accessibilityLiveRegion="polite"
                        type="small"
                        themeColor="textSecondary">
                        Add to Library to recommend
                      </ThemedText>
                    ) : null}
                  </View>
                </>
              );
              return (
                <SwipeableResult
                  onDismiss={() =>
                    setDismissedResults((current) => new Set(current).add(candidate.isbn13))
                  }
                  key={candidate.isbn13}>
                  <View style={styles.resultCard} testID={`find-result-${candidate.isbn13}`}>
                    {transientResult ? (
                      <View style={styles.surpriseHint}>
                        <ThemedText
                          numberOfLines={1}
                          type="small"
                          themeColor="textSecondary"
                          style={styles.surpriseHintText}>
                          Surprise pick, press
                        </ThemedText>
                        <GiftIcon color="#173E32" size={16} />
                        <ThemedText
                          numberOfLines={1}
                          type="small"
                          themeColor="textSecondary"
                          style={styles.surpriseHintText}>
                          to refresh
                        </ThemedText>
                      </View>
                    ) : null}
                    {card}
                  </View>
                </SwipeableResult>
              );
            })}
            {showingBrowseResults &&
            browseResults.length < matchingBrowseResults.length ? (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  setVisibleBrowseCount((current) =>
                    Math.min(
                      current + browseBatchSize,
                      matchingBrowseResults.length
                    )
                  )
                }
                style={styles.findShowMoreAction}>
                <ThemedText type="smallBold" style={styles.dialogSecondaryText}>
                  Show{' '}
                  {Math.min(
                    browseBatchSize,
                    matchingBrowseResults.length - browseResults.length
                  )}{' '}
                  more
                </ThemedText>
              </Pressable>
            ) : null}
          </View>
          {!showingBrowseResults ? <View style={styles.popularSection}>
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
              <View style={styles.popularList} testID="popular-books-list">
                {popularBooks.map((book) => {
                  const savedBook = findExistingLibraryMatch(books, book);
                  return (
                    <PopularBookCard
                      key={book.isbn13}
                      added={addedIsbn === book.isbn13}
                      showRecommendationPrompt={
                        !savedBook && recommendationPrompt?.isbn13 === book.isbn13
                      }
                      savedBook={savedBook}
                      pendingUpdate={
                        Boolean(savedBook && pendingUpdateIsbns.includes(savedBook.isbn13)) ||
                        pendingUpdateIsbns.includes(book.isbn13)
                      }
                      book={book}
                      onAdd={() => onAdd(book)}
                      onRecommend={() => recommendBook(book, savedBook)}
                    />
                  );
                })}
              </View>
            )}
          </View> : null}
        </ScrollView>
      </SafeAreaView>
      <RecommendationDialog
        book={books.find((book) => book.isbn13 === recommendationIsbn)}
        onClose={() => setRecommendationIsbn(null)}
      />
      {showDevelopmentFilters ? <Modal
        animationType="fade"
        transparent
        visible={filtersOpen}
        onRequestClose={() => setFiltersOpen(false)}>
        <View style={styles.recommendationBackdrop}>
          <View accessibilityViewIsModal style={styles.findFilterDialog}>
            <ThemedText style={styles.recommendationTitle}>Filter adaptations</ThemedText>
            <FindFilterOptions
              label="Has book cover"
              value={draftCoverFilter}
              onChange={setDraftCoverFilter}
            />
            <FindFilterOptions
              label="In my library"
              value={draftLibraryFilter}
              onChange={setDraftLibraryFilter}
            />
            <FindBrowseLimitOptions
              value={draftBrowseBatchSize}
              onChange={setDraftBrowseBatchSize}
            />
            <View style={styles.findFilterActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setDraftCoverFilter('any');
                  setDraftLibraryFilter('any');
                  setDraftBrowseBatchSize(DEFAULT_BROWSE_BATCH_SIZE);
                }}
                style={styles.findFilterSecondaryAction}>
                <ThemedText type="smallBold" style={styles.dialogSecondaryText}>
                  Clear
                </ThemedText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setCoverFilter(draftCoverFilter);
                  setLibraryFilter(draftLibraryFilter);
                  setBrowseBatchSize(draftBrowseBatchSize);
                  setVisibleBrowseCount(draftBrowseBatchSize);
                  setFiltersOpen(false);
                }}
                style={styles.findFilterPrimaryAction}>
                <ThemedText type="smallBold" style={styles.lightText}>
                  Apply
                </ThemedText>
              </Pressable>
            </View>
            <Pressable
              accessibilityLabel="Close filters"
              accessibilityRole="button"
              onPress={() => setFiltersOpen(false)}
              style={styles.dialogClose}>
              <ThemedText style={styles.dialogSecondaryText}>Close</ThemedText>
            </Pressable>
          </View>
        </View>
      </Modal> : null}
    </ThemedView>
  );
}

type FilterChoice = 'any' | 'yes' | 'no';

export function filterFindCandidate(
  candidate: BookCandidate,
  libraryBooks: LibraryBook[],
  cover: FilterChoice,
  library: FilterChoice
) {
  const hasCover = Boolean(candidate.bookCoverUrl);
  const inLibrary = Boolean(findExistingLibraryMatch(libraryBooks, candidate));
  return (
    (cover === 'any' || (cover === 'yes' ? hasCover : !hasCover)) &&
    (library === 'any' || (library === 'yes' ? inLibrary : !inLibrary))
  );
}

export function limitFindCandidates(
  candidates: BookCandidate[],
  limit: number
): BookCandidate[] {
  return candidates.slice(0, Math.max(0, limit));
}

function FindBrowseLimitOptions({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <View style={styles.findFilterGroup}>
      <ThemedText type="smallBold">Results at a time</ThemedText>
      <View style={styles.findFilterOptions}>
        {BROWSE_BATCH_SIZES.map((limit) => (
          <Pressable
            accessibilityLabel={`Results at a time: ${limit}`}
            accessibilityRole="button"
            accessibilityState={{ selected: value === limit }}
            key={limit}
            onPress={() => onChange(limit)}
            style={[
              styles.findFilterOption,
              value === limit && styles.findFilterOptionSelected,
            ]}>
            <ThemedText
              type="smallBold"
              style={
                value === limit
                  ? styles.findFilterOptionTextSelected
                  : styles.findFilterOptionText
              }>
              {limit}
            </ThemedText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function FindFilterOptions({
  label,
  value,
  onChange,
}: {
  label: string;
  value: FilterChoice;
  onChange: (value: FilterChoice) => void;
}) {
  return (
    <View style={styles.findFilterGroup}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <View style={styles.findFilterOptions}>
        {(['any', 'yes', 'no'] as const).map((choice) => (
          <Pressable
            accessibilityLabel={`${label}: ${choice === 'any' ? 'Any' : choice}`}
            accessibilityRole="button"
            accessibilityState={{ selected: value === choice }}
            key={choice}
            onPress={() => onChange(choice)}
            style={[
              styles.findFilterOption,
              value === choice && styles.findFilterOptionSelected,
            ]}>
            <ThemedText
              type="smallBold"
              style={
                value === choice
                  ? styles.findFilterOptionTextSelected
                  : styles.findFilterOptionText
              }>
              {choice === 'any' ? 'Any' : choice === 'yes' ? 'Yes' : 'No'}
            </ThemedText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function FilterIcon({ active }: { active: boolean }) {
  return (
    <Svg aria-hidden width={24} height={24} viewBox="0 0 24 24">
      <Path
        d="M4 6h16M7 12h10M10 18h4"
        fill="none"
        stroke={active ? '#FFFFFF' : '#173E32'}
        strokeLinecap="round"
        strokeWidth={2}
      />
    </Svg>
  );
}

function PopularBookCard({
  book,
  savedBook,
  pendingUpdate,
  onAdd,
  onRecommend,
  added,
  showRecommendationPrompt,
}: {
  book: PopularBook;
  savedBook?: LibraryBook;
  pendingUpdate: boolean;
  onAdd: () => void;
  onRecommend?: () => void;
  added: boolean;
  showRecommendationPrompt: boolean;
}) {
  return (
    <View style={styles.popularCard} testID={`popular-book-${book.isbn13}`}>
      <DiscoveryCard
        candidate={book}
        savedBook={savedBook}
        onRecommend={onRecommend}
        leadingAction={
          <LibraryActionIcon
            candidate={book}
            savedBook={savedBook}
            pendingUpdate={pendingUpdate}
            onPress={onAdd}
          />
        }
      />
      {added || showRecommendationPrompt ? (
        <View style={styles.addedNoticeRow}>
          <ThemedText accessibilityLiveRegion="polite" type="small" themeColor="textSecondary">
            {added ? 'Added to Library' : 'Add to Library to recommend'}
          </ThemedText>
        </View>
      ) : null}
      <ThemedText type="small" themeColor="textSecondary" style={styles.popularCount}>
        {book.readerCount
          ? `${book.readerCount} ${book.readerCount === 1 ? 'reader' : 'readers'}`
          : 'Adaptle pick'}
      </ThemedText>
    </View>
  );
}

function LibraryActionIcon({
  candidate,
  savedBook,
  pendingUpdate,
  onPress,
}: {
  candidate: BookCandidate;
  savedBook?: LibraryBook;
  pendingUpdate: boolean;
  onPress: () => void;
}) {
  const { disabled, label, canUpdate, added } = getLibraryActionState(
    candidate,
    savedBook,
    pendingUpdate
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy: pendingUpdate }}
      disabled={disabled}
      onPress={() => {
        void Haptics.selectionAsync().catch((error) =>
          console.warn('Unable to provide library action haptic feedback', error)
        );
        onPress();
      }}
      style={({ pressed }) => [
        styles.resultAddIcon,
        disabled && styles.disabledControl,
        pressed && !disabled && styles.pressed,
      ]}>
      <Svg aria-hidden width={28} height={28} viewBox="0 0 24 24">
        <Circle cx={12} cy={12} r={9} fill="none" stroke="#173E32" strokeWidth={1.8} />
        <Path
          d={
            pendingUpdate
              ? 'M12 7v5l3 2'
              : canUpdate
                ? 'M7 12a5 5 0 0 1 8.5-3.5L17 10M17 7v3h-3M17 12a5 5 0 0 1-8.5 3.5L7 14M7 17v-3h3'
                : added
                  ? 'm8 12 3 3 5-6'
                  : 'M12 7v10M7 12h10'
          }
          fill="none"
          stroke="#173E32"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}

function getLibraryActionState(
  candidate: BookCandidate,
  savedBook: LibraryBook | undefined,
  pendingUpdate: boolean
) {
  const added = Boolean(savedBook);
  const canUpdate = canUpdateSavedBook(savedBook, candidate);
  const disabled = pendingUpdate || (added && !canUpdate);
  const label = pendingUpdate
    ? 'Update pending'
    : canUpdate
      ? 'Update saved book'
      : added
        ? 'Added to library'
        : 'Add to library';
  return { added, canUpdate, disabled, label };
}

function DiscoveryCard({
  candidate,
  savedBook,
  onRecommend,
  leadingAction,
}: {
  candidate: BookCandidate;
  savedBook?: LibraryBook;
  onRecommend?: () => void;
  leadingAction?: React.ReactNode;
}) {
  return (
    <CompactBookCard
      book={{
        isbn13: candidate.isbn13,
        storyPremise: candidate.storyPremise || savedBook?.storyPremise,
        adaptationComparison:
          candidate.adaptationComparison || savedBook?.adaptationComparison,
        title: candidate.title,
        movieTitle: candidate.movieTitle ?? savedBook?.movieTitle,
        movieYear: candidate.releaseYear ?? savedBook?.movieYear,
        moviePosterPath: candidate.moviePosterPath ?? savedBook?.moviePosterPath,
        bookCoverUrl: candidate.bookCoverUrl ?? savedBook?.bookCoverUrl,
        bookCoverPublisher:
          candidate.bookCoverPublisher ?? savedBook?.bookCoverPublisher,
        recommendation: savedBook?.recommendation,
      }}
      onRecommend={onRecommend}
      recommendationHint={savedBook ? undefined : 'Add to Library before recommending'}
      enableArtworkPreview
      premiseAvailable={Boolean(
        candidate.inCatalog ||
          candidate.storyPremise ||
          savedBook?.storyPremise ||
          candidate.adaptationComparison ||
          savedBook?.adaptationComparison
      )}
      leadingAction={leadingAction}
      showActionMenu
    />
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
    <View pointerEvents="box-none" style={styles.swipeableResult} testID="find-swipe-result">
      <Animated.View
        pointerEvents="none"
        style={[styles.dismissTarget, { opacity: dismissProgress }]}>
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
