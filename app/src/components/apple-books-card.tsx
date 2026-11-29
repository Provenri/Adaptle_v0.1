import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from './themed-text';
import { Depth, Spacing } from '@/constants/theme';
import type { AppleBooksListing } from '@/lib/apple-books';

export function AppleBooksCard({
  listing,
  onCheck,
  onCheckUS,
  loading,
  country,
}: {
  listing: AppleBooksListing | null | undefined;
  onCheck: () => void;
  onCheckUS: () => void;
  loading: boolean;
  country: string;
}) {
  if (!listing || !listing.available) {
    return (
      <View style={styles.empty}>
        <ThemedText type="small" themeColor="textSecondary">
          Apple Books availability is checked only when requested.
        </ThemedText>
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            disabled={loading}
            onPress={onCheck}
            style={[styles.checkButton, loading && styles.disabled]}>
            <ThemedText type="smallBold" style={styles.checkButtonText}>
              {loading ? 'Checking Apple Books…' : `Check Apple Books (${country})`}
            </ThemedText>
          </Pressable>
          {country !== 'US' ? (
            <Pressable
              accessibilityRole="button"
              disabled={loading}
              onPress={onCheckUS}
              style={[styles.secondaryButton, loading && styles.disabled]}>
              <ThemedText type="smallBold" style={styles.secondaryText}>
                Check US store
              </ThemedText>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  }
  if (!listing.productUrl) return null;

  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => void Linking.openURL(listing.productUrl!)}
      style={styles.card}>
      <View style={styles.copy}>
        <ThemedText type="smallBold" style={styles.eyebrow}>
          APPLE BOOKS
        </ThemedText>
        <ThemedText type="default" style={styles.title}>
          {listing.appleTitle ?? 'Available on Apple Books'}
        </ThemedText>
        {listing.appleAuthor ? (
          <ThemedText type="small" themeColor="textSecondary">
            {listing.appleAuthor}
          </ThemedText>
        ) : null}
        <View style={styles.badge}>
          <ThemedText type="smallBold" style={styles.badgeText}>
            View on Apple Books ↗
          </ThemedText>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  empty: {
    backgroundColor: '#F4EEE6',
    borderRadius: 14,
    gap: Spacing.two,
    padding: Spacing.three,
  },
  actions: { flexDirection: 'row', gap: Spacing.two },
  checkButton: {
    alignItems: 'center',
    backgroundColor: '#173E32',
    borderRadius: 999,
    flex: 1,
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
  },
  checkButtonText: { color: '#FFFFFF' },
  secondaryButton: {
    alignItems: 'center',
    borderColor: '#173E32',
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: Spacing.three,
  },
  secondaryText: { color: '#173E32' },
  disabled: { opacity: 0.5 },
  card: {
    ...Depth.surface,
    backgroundColor: '#000000',
    borderRadius: 16,
    flexDirection: 'row',
    gap: Spacing.three,
    overflow: 'hidden',
    padding: Spacing.three,
  },
  copy: { flex: 1, justifyContent: 'center', gap: Spacing.one },
  eyebrow: { color: '#FFFFFF', letterSpacing: 0.8 },
  title: { color: '#FFFFFF', fontWeight: '700' },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    marginTop: Spacing.one,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  badgeText: { color: '#000000' },
});
