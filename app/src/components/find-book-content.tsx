import * as Haptics from 'expo-haptics';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import Constants from 'expo-constants';
import {
  ActivityIndicator,
  Animated,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { OpenBookArchAppIcon } from '@/components/OpenBookArchAppIcon';
import { GiftIcon, TabFindIcon } from '@/components/tab-icons';
import {
  canUpdateSavedBook,
  findExistingLibraryMatch,
  findBestBookSearchMatch,
  type BookCandidate,
  type LibraryBook,
} from '@/data/library-data';
import {
  browseBookCatalog,
  getSurpriseBooks,
  searchBookCatalog,
} from '@/lib/supabase';
import { useLibraryData } from '@/providers/app-data-provider';
import { CompactBookCard, LibrarySyncNotice } from '@/components/library-card';
import { styles } from '@/components/library-styles';
import { Spacing, TabCapsuleHeight } from '@/constants/theme';
import { useDailyDiscovery } from '@/hooks/use-daily-discovery';

const DEFAULT_BROWSE_BATCH_SIZE = 50;
const BROWSE_BATCH_SIZES = [25, 50, 100] as const;
let cachedPickDateFormatter: Intl.DateTimeFormat | undefined;

export function FindAdaptationContent({
  onAdd,
  addedIsbn,
}: {
  onAdd: (candidate: BookCandidate) => void;
  addedIsbn?: string | null;
}) {
  const { books, pendingUpdateIsbns } = useLibraryData();
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [surpriseResults, setSurpriseResults] = useState<BookCandidate[]>([]);
  const [previousSurpriseIsbns, setPreviousSurpriseIsbns] = useState<string[]>([]);
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const [dailyRowWidth, setDailyRowWidth] = useState<number | null>(null);
  const dailyItemWidth =
    (dailyRowWidth ?? windowWidth - Spacing.three * 2 + Spacing.two) / 3;
  const floatingBottom = Math.max(insets.bottom, 6) + TabCapsuleHeight + Spacing.three;
  const [dismissedResults, setDismissedResults] = useState<Set<string>>(() => new Set());
  const [isSurprising, setIsSurprising] = useState(false);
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
  const results = (bestSearchMatch ? [bestSearchMatch] : []).filter(
    (candidate) => !dismissedResults.has(candidate.isbn13) && matchesFilters(candidate)
  );
  const dailyQuery = useDailyDiscovery();
  const dailyBooks = (dailyQuery.snapshot?.books ?? []).filter(matchesFilters);
  const dailyScroll = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    dailyScroll.current?.scrollTo({ x: 0, animated: false });
  }, [dailyQuery.snapshot?.pickDate]);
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
    surpriseResults.length === 0;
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
  const snapshotDate = dailyQuery.snapshot?.pickDate;
  const dailyTitle = snapshotDate && !dailyQuery.current
    ? `Picks · ${formatCachedPickDate(snapshotDate)}`
    : "Today's picks";
  const dailyUnavailable = dailyQuery.isError || dailyQuery.fetchStatus === 'paused';
  const dailyJustAdded = dailyBooks.some((book) => book.isbn13 === addedIsbn);

  const submitSearch = () => {
    if (query.trim().length < 2) return;
    setSurpriseResults([]);
    setSurpriseError(null);
    setDismissedResults(new Set());
    if (query.trim() === submittedQuery) {
      void searchQuery.refetch();
      return;
    }
    setSubmittedQuery(query.trim());
  };

  const showSurpriseBook = () =>
    loadSurpriseResults({
      books,
      previousSurpriseIsbns,
      coverFilter,
      libraryFilter,
      setIsSurprising,
      setSurpriseError,
      setSurpriseResults,
      setPreviousSurpriseIsbns,
      setDismissedResults,
      setSubmittedQuery,
    });

  const closeSearch = () => {
    setQuery('');
    setSubmittedQuery('');
    setDismissedResults(new Set());
    setSearchOpen(false);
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
          testID="find-scroll"
          contentContainerStyle={[
            styles.modalContent,
            styles.findContent,
            { paddingBottom: floatingBottom + 48 + Spacing.three },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.headingRow} testID="find-heading-row">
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
            <View style={styles.libraryHeaderActions}>
              {showDevelopmentFilters ? (
                <Pressable
                  accessibilityLabel="Filter adaptations"
                  accessibilityRole="button"
                  accessibilityState={{ expanded: filtersOpen }}
                  onPress={openFilters}
                  style={({ pressed }) => [
                    styles.libraryViewButton,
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
                </Pressable>
              ) : null}
              <Pressable
                accessibilityLabel={searchOpen ? 'Close search adaptations' : 'Search adaptations'}
                accessibilityRole="button"
                accessibilityState={{ expanded: searchOpen }}
                onPress={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
                style={({ pressed }) => [styles.libraryViewButton, pressed && styles.pressed]}>
                <TabFindIcon color="#163C32" size={28} />
              </Pressable>
            </View>
          </View>
          <ThemedText
            type="small"
            themeColor="textSecondary"
            style={[styles.libraryArtworkHelper, styles.findArtworkHelper]}>
            Tap a card to flip the artwork. Long-press to enlarge. Add it to library to explore.
          </ThemedText>
          {searchOpen ? (
            <View style={styles.shelfSearchRow}>
              <TextInput
                accessibilityLabel="Search book catalog"
                autoFocus
                onChangeText={setQuery}
                placeholder="Book, author, or film…"
                placeholderTextColor="#60646C"
                returnKeyType="search"
                onSubmitEditing={submitSearch}
                style={[styles.searchInput, styles.shelfSearchInput]}
                value={query}
              />
              <Pressable
                accessibilityLabel="Clear and close catalogue search"
                accessibilityRole="button"
                onPress={closeSearch}
                style={styles.shelfSearchClose}>
                <ThemedText type="subtitle">×</ThemedText>
              </Pressable>
            </View>
          ) : null}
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
          {showingBrowseResults || submittedQuery.length >= 2 ? (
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
                        <ThemedText
                          type="small"
                          themeColor="textSecondary"
                          style={styles.findNoticeText}>
                          Added to Library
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
          ) : null}
          {!showingBrowseResults ? (
            <View testID="daily-picks-section" style={[styles.popularSection, styles.findSection]}>
              <View style={[styles.popularHeadingRow, styles.dailyHeadingRow]}>
                <ThemedText
                  type="default"
                  accessibilityLabel={snapshotDate && !dailyQuery.current ? `Picks from ${snapshotDate}` : undefined}
                  accessibilityHint="A shared selection of six adaptations, refreshed every day."
                  style={styles.popularHeading}>
                  {dailyTitle}
                </ThemedText>
                {dailyUnavailable ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Retry daily picks"
                    accessibilityHint={dailyQuery.error instanceof Error ? dailyQuery.error.message : 'Today’s selection could not be loaded.'}
                    style={styles.dailyRetry}
                    onPress={() => void dailyQuery.refetch()}>
                    <ThemedText type="small" style={styles.dailyRefreshHint}>
                      {dailyQuery.fetchStatus === 'paused' ? 'Offline · Retry' : 'Unavailable · Retry'}
                    </ThemedText>
                  </Pressable>
                ) : (
                  <ThemedText
                    type="small"
                    accessibilityLiveRegion={dailyJustAdded ? 'polite' : undefined}
                    style={styles.dailyRefreshHint}>
                    {dailyJustAdded
                      ? 'Added to Library'
                      : dailyQuery.snapshot && !dailyQuery.current
                        ? 'Refreshing…'
                        : 'New picks every day'}
                  </ThemedText>
                )}
              </View>
              {!dailyQuery.snapshot ? (
                dailyQuery.isError || dailyQuery.fetchStatus === 'paused' ? (
                  <ThemedText accessibilityRole="alert" type="small" style={styles.errorText}>
                    {dailyQuery.error instanceof Error
                      ? dailyQuery.error.message
                      : "Today's picks are unavailable offline."}
                  </ThemedText>
                ) : <ActivityIndicator color="#117579" size="small" />
              ) : dailyBooks.length === 0 ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {dailyQuery.snapshot.books.length > 0
                    ? 'No daily picks match these filters.'
                    : 'No daily picks are available yet.'}
                </ThemedText>
              ) : (
                <ScrollView
                  ref={dailyScroll}
                  horizontal
                  onLayout={(event) => setDailyRowWidth(event.nativeEvent.layout.width)}
                  style={styles.findHorizontalScroll}
                  contentContainerStyle={styles.findHorizontalRow}
                  keyboardShouldPersistTaps="handled"
                  showsHorizontalScrollIndicator={false}
                  testID="daily-books-list">
                  {dailyBooks.map((book) => {
                    const savedBook = findExistingLibraryMatch(books, book);
                    return (
                      <View
                        key={book.isbn13}
                        style={[styles.libraryGridItem, { width: dailyItemWidth }]}>
                        <DailyPickCard
                          savedBook={savedBook}
                          pendingUpdate={
                            Boolean(savedBook && pendingUpdateIsbns.includes(savedBook.isbn13)) ||
                            pendingUpdateIsbns.includes(book.isbn13)
                          }
                          book={book}
                          onAdd={() => onAdd(book)}
                        />
                      </View>
                    );
                  })}
                </ScrollView>
              )}
            </View>
          ) : null}
          {surpriseResults.length > 0 ? (
            <View testID="surprise-section" style={[styles.popularSection, styles.findSection]}>
              <ThemedText style={styles.popularHeading}>Surprise me</ThemedText>
              <View style={styles.findGrid} testID="surprise-books-grid">
                {surpriseResults
                  .filter(
                    (candidate) =>
                      !dismissedResults.has(candidate.isbn13) && matchesFilters(candidate)
                  )
                  .map((candidate) => {
                    const savedBook = findExistingLibraryMatch(books, candidate);
                    const pendingUpdate =
                      Boolean(savedBook && pendingUpdateIsbns.includes(savedBook.isbn13)) ||
                      pendingUpdateIsbns.includes(candidate.isbn13);
                    return (
                      <View key={candidate.isbn13} style={styles.libraryGridItem}>
                        <SwipeableResult
                          onDismiss={() =>
                            setDismissedResults((current) => new Set(current).add(candidate.isbn13))
                          }>
                          <View testID={`find-result-${candidate.isbn13}`}>
                            <DiscoveryCard
                              layout="grid"
                              candidate={candidate}
                              savedBook={savedBook}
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
                                <ThemedText type="small" style={styles.findNoticeText}>
                                  Added to Library
                                </ThemedText>
                              ) : null}
                            </View>
                          </View>
                        </SwipeableResult>
                      </View>
                    );
                  })}
              </View>
            </View>
          ) : null}
        </ScrollView>
      </SafeAreaView>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Surprise me"
        accessibilityHint="Discover three random catalogue adaptations"
        accessibilityState={{ busy: isSurprising, disabled: isSurprising }}
        disabled={isSurprising}
        onPress={() => void showSurpriseBook()}
        style={({ pressed }) => [
          styles.searchButton,
          styles.findFloatingSurprise,
          { bottom: floatingBottom },
          pressed && styles.pressed,
        ]}>
        {isSurprising ? (
          <ActivityIndicator color="#173E32" size="small" />
        ) : (
          <GiftIcon color="#A84732" size={24} />
        )}
      </Pressable>
      {showDevelopmentFilters ? (
        <Modal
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
        </Modal>
      ) : null}
    </ThemedView>
  );
}

function formatCachedPickDate(pickDate: string): string {
  cachedPickDateFormatter ??= new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return cachedPickDateFormatter.format(new Date(`${pickDate}T12:00:00Z`));
}

// Keep try/finally outside the render function so React Compiler can optimize Find.
async function loadSurpriseResults({
  books,
  previousSurpriseIsbns,
  coverFilter,
  libraryFilter,
  setIsSurprising,
  setSurpriseError,
  setSurpriseResults,
  setPreviousSurpriseIsbns,
  setDismissedResults,
  setSubmittedQuery,
}: {
  books: LibraryBook[];
  previousSurpriseIsbns: string[];
  coverFilter: FilterChoice;
  libraryFilter: FilterChoice;
  setIsSurprising: (busy: boolean) => void;
  setSurpriseError: (message: string | null) => void;
  setSurpriseResults: (candidates: BookCandidate[]) => void;
  setPreviousSurpriseIsbns: (isbns: string[]) => void;
  setDismissedResults: (dismissed: Set<string>) => void;
  setSubmittedQuery: (query: string) => void;
}) {
  setIsSurprising(true);
  setSurpriseError(null);
  try {
    const candidates = await getSurpriseBooks({
      excludeIsbns: previousSurpriseIsbns,
      coverFilter,
      libraryFilter,
      libraryBooks:
        libraryFilter === 'any'
          ? []
          : books.map(({ isbn13, title, author }) => ({
              isbn13,
              title,
              author,
            })),
    });
    setSurpriseResults(candidates);
    setPreviousSurpriseIsbns(candidates.map((candidate) => candidate.isbn13));
    if (candidates.length) {
      setDismissedResults(new Set());
      setSubmittedQuery('');
    } else {
      setSurpriseError('No surprise adaptation is available right now.');
    }
  } catch (error) {
    setSurpriseError(error instanceof Error ? error.message : 'Surprise search failed.');
  } finally {
    setIsSurprising(false);
  }
}

type FilterChoice = 'any' | 'yes' | 'no';

export function filterFindCandidate(
  candidate: BookCandidate,
  libraryBooks: LibraryBook[],
  cover: FilterChoice,
  library: FilterChoice
) {
  const hasCover = Boolean(candidate.bookCoverUrl);
  if (cover !== 'any' && (cover === 'yes' ? !hasCover : hasCover)) return false;
  if (library === 'any') return true;
  const inLibrary = Boolean(findExistingLibraryMatch(libraryBooks, candidate));
  return library === 'yes' ? inLibrary : !inLibrary;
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
            style={[styles.findFilterOption, value === limit && styles.findFilterOptionSelected]}>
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
            style={[styles.findFilterOption, value === choice && styles.findFilterOptionSelected]}>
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

function DailyPickCard({
  book,
  savedBook,
  pendingUpdate,
  onAdd,
}: {
  book: BookCandidate;
  savedBook?: LibraryBook;
  pendingUpdate: boolean;
  onAdd: () => void;
}) {
  return (
    <View style={styles.popularCard} testID={`daily-book-${book.isbn13}`}>
      <DiscoveryCard
        layout="grid"
        candidate={book}
        savedBook={savedBook}
        leadingAction={
          <LibraryActionIcon
            candidate={book}
            savedBook={savedBook}
            pendingUpdate={pendingUpdate}
            onPress={onAdd}
          />
        }
      />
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
  leadingAction,
  layout = 'list',
}: {
  candidate: BookCandidate;
  savedBook?: LibraryBook;
  leadingAction?: React.ReactNode;
  layout?: 'list' | 'grid';
}) {
  return (
    <CompactBookCard
      layout={layout}
      book={{
        isbn13: candidate.isbn13,
        author: candidate.author,
        publicationYear: candidate.publicationYear ?? savedBook?.publicationYear,
        storyPremise: candidate.storyPremise || savedBook?.storyPremise,
        adaptationComparison:
          candidate.adaptationComparison || savedBook?.adaptationComparison,
        title: candidate.title,
        movieTitle: candidate.movieTitle ?? savedBook?.movieTitle,
        movieYear: candidate.releaseYear ?? savedBook?.movieYear,
        director: candidate.director ?? savedBook?.director,
        moviePosterPath: candidate.moviePosterPath ?? savedBook?.moviePosterPath,
        bookCoverUrl: candidate.bookCoverUrl ?? savedBook?.bookCoverUrl,
        bookCoverPublisher:
          candidate.bookCoverPublisher ?? savedBook?.bookCoverPublisher,
        recommendation: savedBook?.recommendation,
      }}
      enableArtworkPreview
      premiseAvailable
      leadingAction={leadingAction}
      directPremiseAction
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
