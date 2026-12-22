import { useQuery } from '@tanstack/react-query';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Colors, Depth, Spacing } from '@/constants/theme';
import type { AdaptationComparison } from '@/data/library-data';
import { fetchCatalogAdaptationPreview, fetchCatalogStoryPremise } from '@/lib/supabase';
import { BookPosterCover } from './book-poster-cover';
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
  bookCoverUrl,
  isbn13,
  comparison,
  specificDifferencesOnly = false,
  visible,
  onClose,
}: {
  title: string;
  movieTitle?: string;
  moviePosterPath?: string | null;
  bookCoverUrl?: string | null;
  isbn13?: string;
  /** Any subset of parts may be supplied; only supplied parts are shown. */
  comparison?: Partial<
    Pick<
      AdaptationComparison,
      'readFirstIf' | 'watchFirstIf' | 'oneLineVerdict' | 'specificDifferences'
    >
  >;
  specificDifferencesOnly?: boolean;
  visible: boolean;
  onClose: () => void;
}) {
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
  return (
    <Modal animationType="fade" transparent visible={visible} onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View accessibilityViewIsModal style={styles.dialog}>
          <ScrollView contentContainerStyle={styles.content}>
            <View style={styles.heading}>
              <ThemedText type="smallBold" style={styles.title}>
                Book ↔ Movie
              </ThemedText>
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
                            <BookPosterCover
                              title={title}
                              bookCoverUrl={bookCoverUrl}
                              showBookCover
                              interactive={false}
                              showFlipHint={false}
                              width={48}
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
                            <BookPosterCover
                              title={title}
                              movieTitle={movieTitle}
                              moviePosterPath={moviePosterPath}
                              interactive={false}
                              showFlipHint={false}
                              width={48}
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

function formatDifferenceCategory(category: string): string {
  return category.toLocaleLowerCase().replace(/^./, (letter) => letter.toLocaleUpperCase());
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
