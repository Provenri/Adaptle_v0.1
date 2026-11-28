import { useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OpenBookArchAppIcon } from '@/components/OpenBookArchAppIcon';
import { ThemedText } from '@/components/themed-text';
import { PageTransition } from '@/components/page-transition';
import { BottomTabInset, Depth, MaxContentWidth, Spacing } from '@/constants/theme';
import { getGuestIdentity, type GuestIdentity } from '@/lib/guest-identity';
import { useScores } from '@/providers/app-data-provider';

const PROFILE_LINKS = [
  { label: 'Contact', href: '/contact' },
  { label: 'Privacy Policy', href: '/privacy' },
  { label: 'Impressum', href: '/impressum' },
] as const;

export default function ProfileScreen() {
  const router = useRouter();
  const [identity, setIdentity] = useState<GuestIdentity | null>(null);
  const [identityError, setIdentityError] = useState(false);
  const { currentStreak, practiceScores, scores } = useScores();
  const accumulatedPoints =
    scores.reduce((total, score) => total + score.totalPoints, 0) +
    practiceScores.reduce((total, score) => total + score.points, 0);

  useEffect(() => {
    void getGuestIdentity()
      .then(setIdentity)
      .catch(() => setIdentityError(true));
  }, []);

  return (
    <PageTransition style={styles.root}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.headingRow}>
            <View style={styles.brandRow}>
              <View style={styles.headerLogoSlot}>
                <OpenBookArchAppIcon size={48} />
              </View>
              <ThemedText numberOfLines={1} style={styles.headerTitle} type="subtitle">
                Profile
              </ThemedText>
            </View>
          </View>

          <View style={styles.identityCard}>
            <View style={styles.guestRow}>
              <View style={styles.guestBadge}>
                <ThemedText type="smallBold" style={styles.guestBadgeText}>
                  GUEST
                </ThemedText>
              </View>
              <ThemedText type="default" style={styles.alias}>
                {identity?.alias ?? 'Choosing your alias…'}
              </ThemedText>
            </View>
            <ThemedText type="small" themeColor="textSecondary" style={styles.statLabel}>
              Your book-inspired alias stays on this device.
            </ThemedText>
            <View style={styles.statsRow}>
              <View style={styles.stat}>
                <ThemedText type="subtitle" style={styles.statValue}>
                  {accumulatedPoints}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.statLabel}>
                  Total points
                </ThemedText>
              </View>
              <View style={styles.stat}>
                <ThemedText type="subtitle" style={styles.statValue}>
                  {scores.length}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.statLabel}>
                  Puzzles completed
                </ThemedText>
              </View>
              <View style={styles.stat}>
                <ThemedText type="subtitle" style={styles.statValue}>
                  {currentStreak}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  Day streak
                </ThemedText>
              </View>
            </View>
            <View style={styles.userIdBlock}>
              <ThemedText type="smallBold" themeColor="textSecondary">
                Supabase user ID
              </ThemedText>
              <ThemedText selectable type="code" style={styles.userId}>
                {identity?.userId ?? (identityError ? 'Unavailable' : 'Loading…')}
              </ThemedText>
            </View>
          </View>

          <View style={styles.links}>
            {PROFILE_LINKS.map((item) => (
              <Pressable
                accessibilityLabel={item.label}
                accessibilityRole="button"
                key={item.href}
                onPress={() => router.push(item.href as Href)}
                style={({ pressed }) => [styles.linkRow, pressed && styles.pressed]}>
                <ThemedText type="smallBold" style={styles.linkLabel}>
                  {item.label}
                </ThemedText>
                <ThemedText style={styles.chevron} themeColor="textSecondary">
                  ›
                </ThemedText>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    </PageTransition>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', flex: 1 },
  safeArea: { flex: 1, maxWidth: MaxContentWidth, width: '100%' },
  content: {
    gap: Spacing.three,
    padding: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.six,
  },
  headingRow: { minHeight: 56, justifyContent: 'center' },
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
  identityCard: {
    backgroundColor: '#F4EEE6',
    borderRadius: 18,
    gap: Spacing.two,
    padding: Spacing.three,
  },
  guestRow: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two },
  guestBadge: {
    backgroundColor: '#E6F1ED',
    borderRadius: 999,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  guestBadgeText: { color: '#163C32', letterSpacing: 0.6 },
  alias: { color: '#173E32', flex: 1, fontWeight: '700' },
  statsRow: { flexDirection: 'row', gap: Spacing.two },
  stat: {
    alignItems: 'center',
    backgroundColor: '#F8F4EE',
    borderRadius: 14,
    flex: 1,
    padding: Spacing.two,
  },
  statValue: { color: '#163C32', fontSize: 24, lineHeight: 32, textAlign: 'center' },
  statLabel: { textAlign: 'center' },
  userIdBlock: {
    borderTopColor: '#E0D8CF',
    borderTopWidth: 1,
    gap: Spacing.one,
    paddingTop: Spacing.two,
  },
  userId: { color: '#163C32', flexShrink: 1 },
  links: {
    ...Depth.raised,
    backgroundColor: '#F8F4EE',
    borderRadius: 18,
    overflow: 'hidden',
  },
  linkRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    width: '100%',
  },
  linkLabel: { flex: 1 },
  chevron: { fontSize: 24, lineHeight: 24, textAlign: 'right' },
  pressed: { backgroundColor: '#EDF3EC' },
});
