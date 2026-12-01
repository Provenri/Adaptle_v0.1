import {
  BarcodeScanningResult,
  CameraView,
  useCameraPermissions,
  type PermissionResponse,
} from 'expo-camera';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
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
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { OpenBookArchAppIcon } from '@/components/OpenBookArchAppIcon';
import { BarcodeIcon, GiftIcon } from '@/components/tab-icons';
import {
  canUpdateSavedBook,
  hasPlayableAdaptation,
  findExistingLibraryMatch,
  type BookCandidate,
  type LibraryBook,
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
import {
  CompactBookCard,
  LibrarySyncNotice,
  RecommendationDialog,
} from '@/components/library-card';
import { styles } from '@/components/library-styles';

export function AddBookContent({
  onAdd,
  onPuzzlePrepared,
}: {
  onAdd: (candidate: BookCandidate) => void;
  onPuzzlePrepared?: () => Promise<void>;
}) {
  const { books, pendingUpdateIsbns } = useLibraryData();
  const [recommendationIsbn, setRecommendationIsbn] = useState<string | null>(null);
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
  const [preparationJobs, setPreparationJobs] = useState<Record<string, PuzzlePreparationStatus>>(
    {}
  );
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
      ) as Record<string, PuzzlePreparationStatus>;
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
      if (job.status === 'READY' && !notifiedPuzzleReadyRef.current.has(job.isbn13)) {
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
              testID="find-camera"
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
                  style={({ pressed }) => [styles.headerScanButton, pressed && styles.pressed]}>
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
                  style={({ pressed }) => [styles.adaptationInfoButton, pressed && styles.pressed]}>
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
                  style={({ pressed }) => [styles.adaptationToggle, pressed && styles.pressed]}>
                  <View style={[styles.toggleTrack, adaptationsOnly && styles.toggleTrackActive]}>
                    <View
                      style={[styles.toggleThumb, adaptationsOnly && styles.toggleThumbActive]}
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
                style={({ pressed }) => [styles.surpriseButton, pressed && styles.pressed]}>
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
            <LibrarySyncNotice />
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
                const savedBook = findExistingLibraryMatch(books, candidate);
                const added = Boolean(savedBook);
                const pendingUpdate =
                  Boolean(savedBook && pendingUpdateIsbns.includes(savedBook.isbn13)) ||
                  pendingUpdateIsbns.includes(candidate.isbn13);
                const canUpdate = canUpdateSavedBook(savedBook, candidate);
                const disabled = pendingUpdate || (added && !canUpdate);
                const preparationJob = preparationJobs[candidate.isbn13];
                const puzzleReady =
                  candidate.inCatalog === false &&
                  (hasPlayableAdaptation(candidate) || preparationJob?.status === 'READY');
                const puzzlePending =
                  preparationJob?.status === 'QUEUED' || preparationJob?.status === 'PROCESSING';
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
                      <DiscoveryCard
                        candidate={candidate}
                        savedBook={savedBook}
                        onRecommend={
                          savedBook ? () => setRecommendationIsbn(savedBook.isbn13) : undefined
                        }
                        onPractice={puzzleReady ? () => setPracticeCandidate(candidate) : undefined}
                      />
                      <View style={styles.resultActions}>
                        {canPrepare ? (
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
                          accessibilityState={{ disabled }}
                          disabled={disabled}
                          onPress={() => onAdd(candidate)}
                          style={({ pressed }) => [
                            styles.resultAddButton,
                            disabled && styles.resultAddButtonAdded,
                            pressed && !disabled && styles.pressed,
                          ]}>
                          <ThemedText
                            type="smallBold"
                            style={disabled ? styles.resultAddTextAdded : styles.resultAddText}>
                            {pendingUpdate
                              ? 'Update pending'
                              : canUpdate
                                ? 'Update saved book'
                                : added
                                  ? 'Added to library'
                                  : 'Add to library'}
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
                      ) : preparationJob?.status === 'FAILED' && preparationJob.errorMessage ? (
                        <ThemedText accessibilityRole="alert" type="small" style={styles.errorText}>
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
                  renderItem={({ item: book }) => {
                    const savedBook = findExistingLibraryMatch(books, book);
                    return (
                      <PopularBookCard
                        savedBook={savedBook}
                        pendingUpdate={
                          Boolean(savedBook && pendingUpdateIsbns.includes(savedBook.isbn13)) ||
                          pendingUpdateIsbns.includes(book.isbn13)
                        }
                        book={book}
                        onAdd={() => onAdd(book)}
                        onRecommend={
                          savedBook ? () => setRecommendationIsbn(savedBook.isbn13) : undefined
                        }
                      />
                    );
                  }}
                />
              )}
            </View>
          </ScrollView>
        )}
      </SafeAreaView>
      <RecommendationDialog
        book={books.find((book) => book.isbn13 === recommendationIsbn)}
        onClose={() => setRecommendationIsbn(null)}
      />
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
  savedBook,
  pendingUpdate,
  onAdd,
  onRecommend,
}: {
  book: PopularBook;
  savedBook?: LibraryBook;
  pendingUpdate: boolean;
  onAdd: () => void;
  onRecommend?: () => void;
}) {
  const added = Boolean(savedBook);
  const canUpdate = canUpdateSavedBook(savedBook, book);
  const disabled = pendingUpdate || (added && !canUpdate);
  return (
    <View style={styles.popularCard} testID={`popular-book-${book.isbn13}`}>
      <DiscoveryCard candidate={book} savedBook={savedBook} onRecommend={onRecommend} />
      <ThemedText type="small" themeColor="textSecondary" style={styles.popularCount}>
        {book.readerCount
          ? `${book.readerCount} ${book.readerCount === 1 ? 'reader' : 'readers'}`
          : 'Adaptle pick'}
      </ThemedText>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onAdd}
        style={({ pressed }) => [
          styles.popularAddButton,
          disabled && styles.popularAddButtonAdded,
          pressed && !disabled && styles.pressed,
        ]}>
        <ThemedText
          type="smallBold"
          style={disabled ? styles.popularAddTextAdded : styles.popularAddText}>
          {pendingUpdate
            ? 'Update pending'
            : canUpdate
              ? 'Update saved book'
              : added
                ? 'Added'
                : '+ Add'}
        </ThemedText>
      </Pressable>
    </View>
  );
}

function DiscoveryCard({
  candidate,
  savedBook,
  onRecommend,
  onPractice,
}: {
  candidate: BookCandidate;
  savedBook?: LibraryBook;
  onRecommend?: () => void;
  onPractice?: () => void;
}) {
  return (
    <CompactBookCard
      book={{
        title: candidate.title,
        movieTitle: candidate.movieTitle ?? savedBook?.movieTitle,
        movieYear: candidate.releaseYear ?? savedBook?.movieYear,
        moviePosterPath: candidate.moviePosterPath ?? savedBook?.moviePosterPath,
        recommendation: savedBook?.recommendation,
      }}
      onRecommend={onRecommend}
      onSummaryPress={onRecommend}
      onPractice={onPractice}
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
