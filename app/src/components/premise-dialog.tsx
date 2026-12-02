import { useQuery } from '@tanstack/react-query';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { fetchCatalogStoryPremise } from '@/lib/supabase';
import { Depth, Spacing } from '@/constants/theme';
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
    staleTime: 0,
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
              <>
                <ThemedText accessibilityRole="alert" type="small">
                  {query.error instanceof Error
                    ? query.error.message
                    : 'Unable to load the premise.'}
                </ThemedText>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void query.refetch()}
                  style={styles.close}>
                  <ThemedText type="smallBold">Try again</ThemedText>
                </Pressable>
              </>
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
    backgroundColor: '#F8F4EE',
    borderRadius: 18,
    padding: Spacing.three,
    maxWidth: 480,
    maxHeight: '80%',
    width: '100%',
  },
  content: { gap: Spacing.three },
  title: { color: '#173E32' },
  close: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
});
