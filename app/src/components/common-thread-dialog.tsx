import { useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { Colors, Depth, Spacing } from '@/constants/theme';
import {
  fetchBookCommonThreads,
  type CommonThreadConnection,
  type CommonThreadMode,
} from '@/lib/supabase';
import { useLibraryData } from '@/providers/app-data-provider';
import { CommonThreadIcon } from './common-thread-icon';
import { BookPosterCover } from './book-poster-cover';
import { ThemedText } from './themed-text';
import { TypographicCover, type CoverTheme } from './typographic-cover';

type ThreadWork = {
  title: string;
  author?: string;
  genre?: string | null;
  coverTheme?: CoverTheme;
  bookCoverUrl?: string | null;
  bookCoverPublisher?: string | null;
  movieTitle?: string | null;
  moviePosterPath?: string | null;
};

function workKey(
  title: string,
  author?: string | null,
  movieTitle?: string | null
): string | null {
  const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!author?.trim()) return null;
  const bookKey = `${normalize(title)}\u0000${normalize(author)}`;
  const movieKey = movieTitle?.trim() ? normalize(movieTitle) : '';
  return `${bookKey}\u0000${movieKey}`;
}

export function distinctThreadWorks(
  threads: readonly CommonThreadConnection[],
  source: ThreadWork
): CommonThreadConnection[] {
  const seen = new Set<string>();
  const sourceKey = workKey(source.title, source.author, source.movieTitle);
  if (sourceKey) seen.add(sourceKey);
  return threads.filter(({ partner }) => {
    const key = workKey(partner.title, partner.author, partner.movieTitle);
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function CommonThreadDialog({
  book,
  isbn13,
  initialMode,
  onClose,
}: {
  book: ThreadWork;
  isbn13: string;
  initialMode: CommonThreadMode;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<CommonThreadMode>(initialMode);
  const [index, setIndex] = useState(0);
  const { books, saveBook } = useLibraryData();
  const query = useQuery({
    queryKey: ['book-common-threads', 'unified-v1', isbn13],
    queryFn: ({ signal }) => fetchBookCommonThreads(isbn13, signal),
    staleTime: 60 * 60 * 1000,
    refetchOnMount: (query) =>
      Array.isArray(query.state.data) && query.state.data.length === 0 ? 'always' : false,
  });
  const threads = useMemo(() => distinctThreadWorks(query.data ?? [], book), [query.data, book]);
  const count = threads.length;
  const currentIndex = Math.min(index, Math.max(0, count - 1));
  const [dragX] = useState(() => new Animated.Value(0));
  const prefetched = useRef(new Set<string>());
  useEffect(() => {
    const urls = [threads[currentIndex - 1], threads[currentIndex + 1]].flatMap((thread) => {
      if (!thread) return [];
      const { partner } = thread;
      const url =
        mode === 'BOOK'
          ? partner.bookCoverUrl
          : partner.moviePosterPath
            ? `https://image.tmdb.org/t/p/w342${partner.moviePosterPath}`
            : null;
      if (!url || prefetched.current.has(url)) return [];
      prefetched.current.add(url);
      return [url];
    });
    if (urls.length === 0) return;
    const reportFailure = (error: unknown) => {
      urls.forEach((url) => prefetched.current.delete(url));
      console.warn('Unable to prefetch adjacent Common Thread artwork.', error);
    };
    void Image.prefetch(urls, { cachePolicy: 'memory-disk' }).then((success) => {
      if (!success) reportFailure(new Error('Artwork prefetch did not complete.'));
    }, reportFailure);
  }, [currentIndex, mode, threads]);
  const resetDrag = useCallback(() => {
    Animated.timing(dragX, {
      toValue: 0,
      duration: 120,
      useNativeDriver: true,
    }).start();
  }, [dragX]);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          count > 1 &&
          Math.abs(gesture.dx) > 8 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
        onPanResponderGrant: () => dragX.stopAnimation(),
        onPanResponderMove: (_event, gesture) => {
          const atBoundary =
            (currentIndex === 0 && gesture.dx > 0) ||
            (currentIndex === count - 1 && gesture.dx < 0);
          dragX.setValue(Math.max(-32, Math.min(32, gesture.dx * (atBoundary ? 0.1 : 0.3))));
        },
        onPanResponderRelease: (_event, gesture) => {
          resetDrag();
          const horizontal = Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5;
          const deliberate =
            Math.abs(gesture.dx) >= 32 ||
            (Math.abs(gesture.dx) >= 12 &&
              Math.abs(gesture.vx) >= 0.35 &&
              gesture.dx * gesture.vx > 0);
          if (!horizontal || !deliberate) return;
          const nextIndex =
            gesture.dx < 0 ? Math.min(currentIndex + 1, count - 1) : Math.max(currentIndex - 1, 0);
          if (nextIndex === currentIndex) return;
          setIndex(nextIndex);
          void Haptics.selectionAsync().catch((error) =>
            console.warn('Unable to provide Common Thread swipe haptic feedback', error)
          );
        },
        onPanResponderTerminate: resetDrag,
      }),
    [count, currentIndex, dragX, resetDrag]
  );
  const thread = threads[currentIndex];
  const detail = thread
    ? thread.category === 'The Director' || thread.category === 'The Author'
      ? `${thread.mode === 'BOOK' ? 'Books' : 'Movies'} ${thread.detail.charAt(0).toLowerCase()}${thread.detail.slice(1)}`
      : `In both ${thread.mode === 'BOOK' ? 'books' : 'movies'}: ${thread.detail}`
    : '';
  const partner = thread?.partner;
  const partnerSaved = Boolean(partner && books.some((item) => item.isbn13 === partner.isbn13));
  const flipArtwork = useCallback(() => {
    void Haptics.selectionAsync().catch((error) =>
      console.warn('Unable to provide Common Thread haptic feedback', error)
    );
    setMode((value) => (value === 'BOOK' ? 'MOVIE' : 'BOOK'));
  }, []);

  return (
    <Modal animationType="fade" transparent visible onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          accessibilityViewIsModal
          accessibilityLabel={`Threads for ${book.title}`}
          style={styles.dialog}>
          <ScrollView contentContainerStyle={styles.content}>
            <View testID="library-common-thread-heading-icon" style={styles.headingRow}>
              <CommonThreadIcon color="#117579" size={20} />
              <ThemedText accessibilityRole="header" type="smallBold" style={styles.headingText}>
                Threads
              </ThemedText>
            </View>
            {thread && partner ? (
              <>
                {count > 1 ? (
                  <View style={styles.navigation}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Previous Thread"
                      accessibilityState={{ disabled: currentIndex === 0 }}
                      disabled={currentIndex === 0}
                      onPress={() => setIndex(currentIndex - 1)}
                      style={[styles.navButton, currentIndex === 0 && styles.disabledNavigation]}>
                      <ThemedText style={styles.title}>‹</ThemedText>
                    </Pressable>
                    <View style={styles.counter}>
                      <ThemedText accessibilityLiveRegion="polite" type="smallBold">
                        {currentIndex + 1} of {count}
                      </ThemedText>
                      <ThemedText type="small" style={styles.navigationHint}>
                        Swipe to explore more connections
                      </ThemedText>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Next Thread"
                      accessibilityState={{ disabled: currentIndex === count - 1 }}
                      disabled={currentIndex === count - 1}
                      onPress={() => setIndex(currentIndex + 1)}
                      style={[
                        styles.navButton,
                        currentIndex === count - 1 && styles.disabledNavigation,
                      ]}>
                      <ThemedText style={styles.title}>›</ThemedText>
                    </Pressable>
                  </View>
                ) : null}
                <Animated.View
                  {...pan.panHandlers}
                  testID="common-thread-artwork-pair"
                  style={[styles.pair, { transform: [{ translateX: dragX }] }]}>
                  <ThreadArtwork work={book} mode={mode} onFlip={flipArtwork} />
                  <ThemedText style={styles.connector}>×</ThemedText>
                  <ThreadArtwork
                    key={partner.isbn13}
                    work={partner}
                    mode={mode}
                    onFlip={flipArtwork}
                  />
                </Animated.View>
                <ThemedText type="small" themeColor="textSecondary">
                  Tap either image to flip to {mode === 'BOOK' ? 'movie posters' : 'book covers'}
                </ThemedText>
                <View
                  accessibilityLabel={`${thread.category}: ${detail}`}
                  style={styles.connection}>
                  <ThemedText type="smallBold" style={styles.category}>
                    {thread.category}
                  </ThemedText>
                  <ThemedText style={styles.detail}>{detail}</ThemedText>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    partnerSaved
                      ? `${partner.title} is in your Library`
                      : `Save ${partner.title} to Library`
                  }
                  accessibilityState={{ disabled: partnerSaved }}
                  disabled={partnerSaved}
                  onPress={() => {
                    void Haptics.selectionAsync().catch((error) =>
                      console.warn('Unable to provide save haptic feedback', error)
                    );
                    saveBook(partner);
                  }}
                  style={({ pressed }) => [
                    styles.save,
                    partnerSaved && styles.saved,
                    pressed && styles.pressed,
                  ]}>
                  <ThemedText
                    type="smallBold"
                    style={partnerSaved ? styles.savedText : styles.saveText}>
                    {partnerSaved ? 'In your Library' : 'Save to Library'}
                  </ThemedText>
                </Pressable>
              </>
            ) : query.isError ? (
              <View style={styles.notice}>
                <ThemedText accessibilityRole="alert" type="small">
                  {query.error instanceof Error
                    ? query.error.message
                    : 'Unable to load Threads.'}
                </ThemedText>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void query.refetch()}
                  style={styles.retry}>
                  <ThemedText type="smallBold">Try again</ThemedText>
                </Pressable>
              </View>
            ) : (
              <ThemedText type="small" themeColor="textSecondary">
                {query.isFetching ? 'Loading Threads…' : 'No Threads are available yet.'}
              </ThemedText>
            )}
          </ScrollView>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close Threads"
            onPress={onClose}
            style={styles.close}>
            <ThemedText type="smallBold" style={styles.title}>
              Close
            </ThemedText>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const ThreadArtwork = memo(function ThreadArtwork({
  work,
  mode,
  onFlip,
}: {
  work: ThreadWork;
  mode: CommonThreadMode;
  onFlip: () => void;
}) {
  const caption = mode === 'BOOK' ? work.title : work.movieTitle || work.title;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${caption}, show ${mode === 'BOOK' ? 'movie posters' : 'book covers'} for both`}
      onPress={onFlip}
      style={styles.work}>
      {mode === 'MOVIE' ? (
        <BookPosterCover
          title={work.title}
          movieTitle={work.movieTitle}
          moviePosterPath={work.moviePosterPath}
          interactive={false}
          showFlipHint={false}
          width="100%"
        />
      ) : work.bookCoverUrl ? (
        <BookPosterCover
          title={work.title}
          bookCoverUrl={work.bookCoverUrl}
          bookCoverPublisher={work.bookCoverPublisher}
          showBookCover
          interactive={false}
          showFlipHint={false}
          width="100%"
        />
      ) : (
        <TypographicCover
          title={work.title}
          author={work.author ?? ''}
          genre={work.genre}
          coverTheme={work.coverTheme ?? 'literary_terracotta'}
          width="100%"
        />
      )}
      <ThemedText numberOfLines={2} type="smallBold" style={styles.caption}>
        {caption}
      </ThemedText>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  dialog: {
    ...Depth.floating,
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    padding: Spacing.three,
    maxWidth: 520,
    maxHeight: '86%',
    width: '100%',
  },
  content: { gap: Spacing.three },
  headingRow: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two },
  headingText: { color: '#117579' },
  navigation: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  navButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    width: 44,
    flexShrink: 0,
  },
  counter: { alignItems: 'center', flex: 1, minWidth: 0 },
  navigationHint: { textAlign: 'center', alignSelf: 'stretch' },
  disabledNavigation: { opacity: 0.35 },
  title: { color: '#173E32' },
  pair: { alignItems: 'flex-start', flexDirection: 'row', gap: Spacing.two },
  work: { flex: 1, gap: Spacing.one },
  caption: { color: '#17221D', textAlign: 'center' },
  connector: { alignSelf: 'center', color: '#A84732', fontSize: 22, fontWeight: '700' },
  connection: {
    backgroundColor: '#EDF3EC',
    borderRadius: 14,
    gap: Spacing.one,
    padding: Spacing.three,
  },
  category: { color: '#173E32' },
  detail: { color: '#17221D', fontSize: 18, fontWeight: '700', lineHeight: 24 },
  save: {
    alignItems: 'center',
    backgroundColor: '#173E32',
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 44,
  },
  saved: { backgroundColor: '#E6F1ED' },
  saveText: { color: '#FFFFFF' },
  savedText: { color: '#173E32' },
  notice: { gap: Spacing.two },
  retry: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  close: { alignItems: 'center', justifyContent: 'center', minHeight: 44, marginTop: Spacing.one },
  pressed: { opacity: 0.75 },
});
