import { useQuery } from '@tanstack/react-query';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Colors, Depth, Spacing } from '@/constants/theme';
import type { AdaptationComparison, RecommendedOrder } from '@/data/library-data';
import { fetchCatalogAdaptationPreview, fetchCatalogStoryPremise } from '@/lib/supabase';
import { StoryPremise } from './story-premise';
import { ThemedText } from './themed-text';

const orderLabels: Record<RecommendedOrder, string> = {
  BOOK_FIRST: 'Book first',
  MOVIE_FIRST: 'Movie first',
  EITHER: 'Either order',
};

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
                  {query.error instanceof Error ? query.error.message : 'Unable to load the premise.'}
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
  isbn13,
  text,
  comparison,
  visible,
  onClose,
}: {
  title: string;
  movieTitle?: string;
  isbn13?: string;
  text?: string;
  comparison?: AdaptationComparison;
  visible: boolean;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: ['catalog-adaptation-preview', isbn13],
    queryFn: ({ signal }) => {
      if (!isbn13) throw new Error('An ISBN is required to load this adaptation comparison.');
      return fetchCatalogAdaptationPreview(isbn13, signal);
    },
    enabled: visible && Boolean(isbn13) && (!text?.trim() || !comparison),
    staleTime: 5 * 60 * 1000,
  });
  const premise = text?.trim() || query.data?.storyPremise;
  const resolvedComparison = comparison ?? query.data?.adaptationComparison;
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
            {resolvedComparison ? (
              <>
                <View style={styles.summaryRow}>
                  <View style={styles.badge}>
                    <ThemedText type="smallBold" style={styles.badgeText}>
                      {resolvedComparison.badgeLabel}
                    </ThemedText>
                  </View>
                  <ThemedText type="smallBold" style={styles.order}>
                    {orderLabels[resolvedComparison.recommendedOrder]}
                  </ThemedText>
                </View>
                <View style={styles.reasons}>
                  <View accessibilityLabel="When to read first" style={styles.reasonBook}>
                    <ThemedText type="smallBold" style={styles.reasonLabel}>
                      Read first if…
                    </ThemedText>
                    <ThemedText type="small">{resolvedComparison.readFirstIf}</ThemedText>
                  </View>
                  <View accessibilityLabel="When to watch first" style={styles.reasonMovie}>
                    <ThemedText type="smallBold" style={styles.reasonLabel}>
                      Watch first if…
                    </ThemedText>
                    <ThemedText type="small">{resolvedComparison.watchFirstIf}</ThemedText>
                  </View>
                </View>
                <View style={styles.verdict}>
                  <ThemedText type="smallBold" style={styles.verdictLabel}>
                    Adaptation takeaway
                  </ThemedText>
                  <ThemedText>{resolvedComparison.oneLineVerdict}</ThemedText>
                </View>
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
            {premise ? (
              <View style={styles.premiseSection}>
                <ThemedText type="smallBold" style={styles.sectionLabel}>
                  Story premise
                </ThemedText>
                <StoryPremise text={premise} />
              </View>
            ) : null}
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
  summaryRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    justifyContent: 'space-between',
  },
  badge: {
    backgroundColor: '#E6F1ED',
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  badgeText: { color: '#163C32' },
  order: { color: '#A84732' },
  reasons: { gap: Spacing.two },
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
  verdict: {
    borderColor: '#D9DFDB',
    borderRadius: 14,
    borderWidth: 1,
    gap: Spacing.one,
    padding: Spacing.three,
  },
  verdictLabel: { color: '#60646C' },
  premiseSection: { gap: Spacing.two },
  sectionLabel: { color: '#173E32' },
  notice: { gap: Spacing.two },
  retry: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  close: { alignItems: 'center', justifyContent: 'center', minHeight: 44, marginTop: Spacing.two },
});
