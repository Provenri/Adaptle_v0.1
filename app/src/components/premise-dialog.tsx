import { useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Colors, Depth, Spacing } from '@/constants/theme';
import type { AdaptationComparison } from '@/data/library-data';
import { fetchCatalogAdaptationPreview, fetchCatalogStoryPremise } from '@/lib/supabase';
import { BookPosterCover } from './book-poster-cover';
import { ARTWORK_PREVIEW_WIDTH, styles as libraryStyles } from './library-styles';
import { StoryPremise } from './story-premise';
import { ThemedText } from './themed-text';

export function PremiseDialog({
  title,
  isbn13,
  text,
  visible,
  onClose,
}: {
  title: string;
  isbn13?: string;
  text?: string;
  visible: boolean;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: ['catalog-story-premise', isbn13],
    queryFn: ({ signal }) => {
      if (!isbn13) throw new Error('An ISBN is required to load the premise.');
      return fetchCatalogStoryPremise(isbn13, signal);
    },
    enabled: visible && !text?.trim() && Boolean(isbn13),
    staleTime: 5 * 60 * 1000,
  });
  const premise = text?.trim() || query.data;
  return (
    <Modal animationType="fade" transparent visible={visible} onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View accessibilityViewIsModal style={styles.dialog}>
          <ScrollView contentContainerStyle={styles.content}>
            <ThemedText type="smallBold" style={styles.title}>
              {title}
            </ThemedText>
            {premise ? (
              <StoryPremise text={premise} />
            ) : query.isError ? (
              <View style={styles.notice}>
                <ThemedText accessibilityRole="alert" type="small">
                  {query.error instanceof Error
                    ? query.error.message
                    : 'Unable to load the premise.'}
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
                {query.isFetching ? 'Loading premise…' : 'The premise is not available yet.'}
              </ThemedText>
            )}
          </ScrollView>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close premise"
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

export function AdaptationComparisonDialog({
  title,
  movieTitle,
  moviePosterPath,
  director,
  movieYear,
  bookCoverUrl,
  bookCoverPublisher,
  author,
  publicationYear,
  isbn13,
  comparison,
  specificDifferencesOnly = false,
  enlargeThumbnails = false,
  visible,
  onClose,
}: {
  title: string;
  movieTitle?: string;
  moviePosterPath?: string | null;
  director?: string | null;
  movieYear?: number | null;
  bookCoverUrl?: string | null;
  bookCoverPublisher?: string | null;
  author?: string;
  publicationYear?: number | null;
  isbn13?: string;
  /** Any subset of parts may be supplied; only supplied parts are shown. */
  comparison?: Partial<
    Pick<
      AdaptationComparison,
      'readFirstIf' | 'watchFirstIf' | 'oneLineVerdict' | 'specificDifferences'
    >
  >;
  specificDifferencesOnly?: boolean;
  enlargeThumbnails?: boolean;
  visible: boolean;
  onClose: () => void;
}) {
  const [previewFace, setPreviewFace] = useState<'book' | 'movie' | null>(null);
  const query = useQuery({
    queryKey: ['catalog-adaptation-preview', isbn13],
    queryFn: ({ signal }) => {
      if (!isbn13) throw new Error('An ISBN is required to load this adaptation comparison.');
      return fetchCatalogAdaptationPreview(isbn13, signal);
    },
    enabled: visible && Boolean(isbn13) && (!comparison || !comparison.specificDifferences),
    staleTime: 5 * 60 * 1000,
  });
  const resolvedComparison = comparison ?? query.data?.adaptationComparison;
  const specificDifferences =
    comparison?.specificDifferences ??
    query.data?.adaptationDifferences ??
    resolvedComparison?.specificDifferences ??
    [];
  const hasSpecificDifferences = specificDifferences.length > 0;
  const hideBaseComparison = specificDifferencesOnly && hasSpecificDifferences;
  const closeComparison = () => {
    setPreviewFace(null);
    onClose();
  };
  return (
    <>
      <Modal animationType="fade" transparent visible={visible} onRequestClose={closeComparison}>
        <View style={styles.backdrop}>
          <View accessibilityViewIsModal style={styles.dialog}>
            <ScrollView contentContainerStyle={styles.content}>
              <View style={styles.heading}>
                {specificDifferencesOnly ? (
                  <View accessibilityLabel="Book and Movie comparison" style={styles.comparisonTitle}>
                    <ThemedText type="smallBold" style={styles.comparisonTitleText}>
                      Book
                    </ThemedText>
                    <ComparisonBalanceIcon />
                    <ThemedText type="smallBold" style={styles.comparisonTitleText}>
                      Movie
                    </ThemedText>
                  </View>
                ) : (
                  <ThemedText type="smallBold" style={styles.title}>
                    Book ↔ Movie
                  </ThemedText>
                )}
                <ThemedText style={styles.workTitle}>{title}</ThemedText>
                {movieTitle?.trim() ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    Film: {movieTitle}
                  </ThemedText>
                ) : null}
              </View>
              {resolvedComparison || hasSpecificDifferences ? (
              <>
                {!hideBaseComparison &&
                (resolvedComparison?.readFirstIf || resolvedComparison?.watchFirstIf) ? (
                  <View style={styles.reasons}>
                    {resolvedComparison.readFirstIf ? (
                      <View accessibilityLabel="When to read first" style={styles.reasonBook}>
                        <View style={styles.comparisonLabelRow}>
                          <ComparisonLabelIcon name="book" color="#173E32" />
                          <ThemedText type="smallBold" style={styles.reasonLabel}>
                            Read first if…
                          </ThemedText>
                        </View>
                        <View style={styles.reasonContent}>
                          {bookCoverUrl ? (
                            <ComparisonThumbnail
                              accessibilityLabel={`Enlarge book cover for ${title}`}
                              face="book"
                              onEnlarge={
                                enlargeThumbnails ? () => setPreviewFace('book') : undefined
                              }
                              title={title}
                              bookCoverUrl={bookCoverUrl}
                            />
                          ) : null}
                          <ThemedText type="small" style={styles.reasonCopy}>
                            {resolvedComparison.readFirstIf}
                          </ThemedText>
                        </View>
                      </View>
                    ) : null}
                    {resolvedComparison.watchFirstIf ? (
                      <View accessibilityLabel="When to watch first" style={styles.reasonMovie}>
                        <View style={styles.comparisonLabelRow}>
                          <ComparisonLabelIcon name="movie" color="#A84732" />
                          <ThemedText type="smallBold" style={styles.reasonLabel}>
                            Watch first if…
                          </ThemedText>
                        </View>
                        <View style={styles.reasonContent}>
                          {moviePosterPath ? (
                            <ComparisonThumbnail
                              accessibilityLabel={`Enlarge movie poster for ${movieTitle ?? title}`}
                              face="movie"
                              onEnlarge={
                                enlargeThumbnails ? () => setPreviewFace('movie') : undefined
                              }
                              title={title}
                              movieTitle={movieTitle}
                              moviePosterPath={moviePosterPath}
                            />
                          ) : null}
                          <ThemedText type="small" style={styles.reasonCopy}>
                            {resolvedComparison.watchFirstIf}
                          </ThemedText>
                        </View>
                      </View>
                    ) : null}
                  </View>
                ) : null}
                {!hideBaseComparison && resolvedComparison?.oneLineVerdict ? (
                  <View style={styles.verdict}>
                    <View style={styles.comparisonLabelRow}>
                      <ComparisonLabelIcon name="sparkle" color="#60646C" />
                      <ThemedText type="smallBold" style={styles.verdictLabel}>
                        Adaptation takeaway
                      </ThemedText>
                    </View>
                    <ThemedText>{resolvedComparison.oneLineVerdict}</ThemedText>
                  </View>
                ) : null}
                {hasSpecificDifferences ? (
                  <View style={styles.specificDifferences}>
                    <ThemedText type="smallBold" style={styles.title}>
                      Specific differences
                    </ThemedText>
                    {specificDifferences.map((difference) => (
                      <View key={difference.position} style={styles.specificDifference}>
                        <ThemedText type="smallBold" style={styles.specificDifferenceCategory}>
                          {formatDifferenceCategory(difference.category)}
                        </ThemedText>
                        <ThemedText type="small">{difference.detail}</ThemedText>
                      </View>
                    ))}
                  </View>
                ) : null}
              </>
            ) : query.isError ? (
              <View style={styles.notice}>
                <ThemedText accessibilityRole="alert" type="small">
                  {query.error instanceof Error
                    ? query.error.message
                    : 'Unable to load this adaptation comparison.'}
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
                {query.isFetching
                  ? 'Loading adaptation comparison…'
                  : 'This comparison is not available yet.'}
              </ThemedText>
            )}
            </ScrollView>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close adaptation comparison"
              onPress={closeComparison}
              style={styles.close}>
              <ThemedText type="smallBold" style={styles.title}>
                Close
              </ThemedText>
            </Pressable>
          </View>
        </View>
      </Modal>
      {enlargeThumbnails && previewFace ? (
        <ComparisonArtworkPreview
          author={author}
          bookCoverPublisher={bookCoverPublisher}
          bookCoverUrl={bookCoverUrl}
          director={director}
          face={previewFace}
          moviePosterPath={moviePosterPath}
          movieTitle={movieTitle}
          movieYear={movieYear}
          onClose={() => setPreviewFace(null)}
          publicationYear={publicationYear}
          title={title}
        />
      ) : null}
    </>
  );
}

function ComparisonThumbnail({
  accessibilityLabel,
  bookCoverUrl,
  face,
  moviePosterPath,
  movieTitle,
  onEnlarge,
  title,
}: {
  accessibilityLabel: string;
  bookCoverUrl?: string | null;
  face: 'book' | 'movie';
  moviePosterPath?: string | null;
  movieTitle?: string;
  onEnlarge?: () => void;
  title: string;
}) {
  const cover = (
    <BookPosterCover
      title={title}
      bookCoverUrl={bookCoverUrl}
      movieTitle={movieTitle}
      moviePosterPath={moviePosterPath}
      showBookCover={face === 'book'}
      interactive={false}
      showFlipHint={false}
      width={48}
    />
  );
  if (!onEnlarge) return cover;
  return (
    <Pressable
      accessibilityHint="Long press to enlarge the artwork"
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      delayLongPress={350}
      onLongPress={() => {
        void Haptics.selectionAsync().catch((error) =>
          console.warn('Unable to provide artwork preview haptic feedback', error)
        );
        onEnlarge();
      }}
      style={({ pressed }) => pressed && styles.comparisonThumbnailPressed}>
      {cover}
    </Pressable>
  );
}

function ComparisonArtworkPreview({
  author,
  bookCoverPublisher,
  bookCoverUrl,
  director,
  face,
  moviePosterPath,
  movieTitle,
  movieYear,
  onClose,
  publicationYear,
  title,
}: {
  author?: string;
  bookCoverPublisher?: string | null;
  bookCoverUrl?: string | null;
  director?: string | null;
  face: 'book' | 'movie';
  moviePosterPath?: string | null;
  movieTitle?: string;
  movieYear?: number | null;
  onClose: () => void;
  publicationYear?: number | null;
  title: string;
}) {
  const showsBook = face === 'book';
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible>
      <Pressable
        accessibilityLabel={`Close artwork preview for ${title}`}
        accessibilityRole="button"
        onPress={onClose}
        style={libraryStyles.libraryArtworkPreviewBackdrop}>
        <View
          accessibilityLabel={`Artwork preview for ${title}`}
          accessibilityViewIsModal
          style={libraryStyles.libraryArtworkPreviewDialog}
          testID={`comparison-artwork-preview-${showsBook ? 'book' : 'movie'}`}>
          <BookPosterCover
            bookCoverPublisher={bookCoverPublisher}
            bookCoverUrl={bookCoverUrl}
            interactive={false}
            moviePosterPath={moviePosterPath}
            movieTitle={movieTitle}
            showAttribution
            showBookCover={showsBook}
            showFlipHint={false}
            title={title}
            width={ARTWORK_PREVIEW_WIDTH}
          />
          <View style={libraryStyles.libraryArtworkPreviewDetails}>
            <ThemedText type="smallBold" style={libraryStyles.libraryArtworkPreviewMedium}>
              {showsBook ? 'Book' : 'Movie'}
            </ThemedText>
            <ThemedText type="smallBold" style={libraryStyles.libraryArtworkPreviewTitle}>
              {showsBook ? title : (movieTitle ?? title)}
            </ThemedText>
            <ThemedText type="small" style={libraryStyles.libraryArtworkPreviewMetadata}>
              {(showsBook ? [author, publicationYear] : [director, movieYear])
                .filter(Boolean)
                .join(' · ')}
            </ThemedText>
          </View>
          <Pressable
            accessibilityLabel={`Close enlarged artwork for ${title}`}
            accessibilityRole="button"
            onPress={onClose}
            style={libraryStyles.dialogClose}>
            <ThemedText type="smallBold" style={libraryStyles.dialogSecondaryText}>
              Close
            </ThemedText>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
}

function formatDifferenceCategory(category: string): string {
  return category.toLocaleLowerCase().replace(/^./, (letter) => letter.toLocaleUpperCase());
}

function ComparisonBalanceIcon() {
  return (
    <Svg aria-hidden fill="none" height={18} viewBox="0 0 24 24" width={18}>
      <Path
        d="M12 3.5v17M7 20.5h10M4.5 7h15M7 7l-3 6.5a3 3 0 0 0 6 0ZM17 7l-3 6.5a3 3 0 0 0 6 0Z"
        stroke="#117579"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.8}
      />
    </Svg>
  );
}

function ComparisonLabelIcon({
  name,
  color,
}: {
  name: 'book' | 'movie' | 'sparkle';
  color: string;
}) {
  return (
    <Svg aria-hidden height={20} viewBox="0 0 24 24" width={20}>
      {name === 'book' ? (
        <>
          <Path
            d="M3.5 5.5c3.2-.8 5.8-.2 8.5 1.8v12c-2.7-2-5.3-2.6-8.5-1.8Z"
            fill="none"
            stroke={color}
            strokeLinejoin="round"
            strokeWidth={1.7}
          />
          <Path
            d="M20.5 5.5c-3.2-.8-5.8-.2-8.5 1.8v12c2.7-2 5.3-2.6 8.5-1.8Z"
            fill="none"
            stroke={color}
            strokeLinejoin="round"
            strokeWidth={1.7}
          />
        </>
      ) : name === 'movie' ? (
        <>
          <Path
            d="M3.5 8h17v11.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1Z"
            fill="none"
            stroke={color}
            strokeLinejoin="round"
            strokeWidth={1.7}
          />
          <Path
            d="m3.8 8-1-3.1 16.4-2.6 1 3.1Z"
            fill="none"
            stroke={color}
            strokeLinejoin="round"
            strokeWidth={1.7}
          />
          <Path d="m8 7-2-3m7.5 2.2-2-3" fill="none" stroke={color} strokeWidth={1.7} />
        </>
      ) : (
        <Path
          d="m12 2.8 1.7 5.5 5.5 1.7-5.5 1.7-1.7 5.5-1.7-5.5L4.8 10l5.5-1.7Zm7 12.2.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8Z"
          fill="none"
          stroke={color}
          strokeLinejoin="round"
          strokeWidth={1.4}
        />
      )}
    </Svg>
  );
}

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
    maxHeight: '82%',
    width: '100%',
  },
  content: { gap: Spacing.three },
  heading: { gap: Spacing.one },
  title: { color: '#173E32' },
  comparisonTitle: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two },
  comparisonTitleText: { color: '#117579' },
  workTitle: { color: '#17221D', fontSize: 20, fontWeight: '700', lineHeight: 28 },
  reasons: { gap: Spacing.two },
  comparisonLabelRow: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two },
  reasonBook: {
    backgroundColor: '#EDF3EC',
    borderRadius: 14,
    gap: Spacing.one,
    padding: Spacing.three,
  },
  reasonMovie: {
    backgroundColor: 'rgba(168,71,50,0.08)',
    borderRadius: 14,
    gap: Spacing.one,
    padding: Spacing.three,
  },
  reasonLabel: { color: '#173E32' },
  reasonContent: { alignItems: 'flex-start', flexDirection: 'row', gap: Spacing.two },
  reasonCopy: { flex: 1 },
  comparisonThumbnailPressed: { opacity: 0.72 },
  verdict: {
    borderColor: '#D9DFDB',
    borderRadius: 14,
    borderWidth: 1,
    gap: Spacing.one,
    padding: Spacing.three,
  },
  verdictLabel: { color: '#60646C' },
  specificDifferences: { gap: Spacing.two },
  specificDifference: {
    backgroundColor: '#F4EEE6',
    borderRadius: 12,
    gap: 2,
    padding: Spacing.two,
  },
  specificDifferenceCategory: { color: '#A84732', letterSpacing: 0.4 },
  notice: { gap: Spacing.two },
  retry: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  close: { alignItems: 'center', justifyContent: 'center', minHeight: 44, marginTop: Spacing.two },
});
