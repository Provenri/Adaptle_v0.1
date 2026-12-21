import { useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OpenBookArchAppIcon } from '@/components/OpenBookArchAppIcon';
import { ThemedText } from '@/components/themed-text';
import { PageTransition } from '@/components/page-transition';
import { BottomTabInset, Colors, Depth, MaxContentWidth, Spacing } from '@/constants/theme';
import {
  createGuestAlias,
  getGuestIdentity,
  isValidGuestAlias,
  saveGuestAlias,
  type GuestIdentity,
} from '@/lib/guest-identity';
import { useScores } from '@/providers/app-data-provider';

const PROFILE_LINKS = [
  { label: "Play today's puzzle", href: '/play' },
  { label: 'Contact', href: '/contact' },
  { label: 'Privacy Policy', href: '/privacy' },
  { label: 'Attributions', href: '/attributions' },
  { label: 'Impressum', href: '/impressum' },
] as const;

export default function ProfileScreen() {
  const router = useRouter();
  const [identity, setIdentity] = useState<GuestIdentity | null>(null);
  const [identityError, setIdentityError] = useState(false);
  const [aliasEditorOpen, setAliasEditorOpen] = useState(false);
  const [aliasDraft, setAliasDraft] = useState('');
  const [aliasError, setAliasError] = useState<string | null>(null);
  const { currentStreak, practiceScores, scores } = useScores();
  const puzzleTotalPoints = scores.reduce((total, score) => total + score.totalPoints, 0);
  const practiceTotalPoints = practiceScores.reduce((total, score) => total + score.points, 0);

  useEffect(() => {
    void getGuestIdentity()
      .then(setIdentity)
      .catch(() => setIdentityError(true));
  }, []);

  return (
    <PageTransition style={styles.root}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          testID="profile-scroll-view">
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
              {identity ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setAliasDraft(identity.alias);
                    setAliasError(null);
                    setAliasEditorOpen(true);
                  }}
                  style={styles.aliasEditButton}>
                  <ThemedText type="smallBold" style={styles.aliasEditText}>
                    Change
                  </ThemedText>
                </Pressable>
              ) : null}
            </View>
            <ThemedText type="small" themeColor="textSecondary" style={styles.statLabel}>
              Your book-inspired alias stays on this device.
            </ThemedText>
            <View style={styles.statsRow}>
              <View style={styles.stat}>
                <ThemedText type="subtitle" style={styles.statValue}>
                  {puzzleTotalPoints}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.statLabel}>
                  Puzzle total points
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
            <View style={styles.practicePointsRow}>
              <ThemedText
                type="smallBold"
                themeColor="textSecondary"
                style={styles.practicePointsLabel}>
                Practice total points
              </ThemedText>
              <ThemedText type="subtitle" style={styles.practicePointsValue}>
                {practiceTotalPoints}
              </ThemedText>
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

          <Modal
            animationType="fade"
            onRequestClose={() => setAliasEditorOpen(false)}
            transparent
            visible={aliasEditorOpen}>
            <View style={styles.aliasModalBackdrop}>
              <View style={styles.aliasModal}>
                <ThemedText type="subtitle" style={styles.centered}>
                  Change your alias
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
                  This name stays on this device and can be changed anytime.
                </ThemedText>
                <TextInput
                  accessibilityLabel="Guest alias"
                  autoCapitalize="words"
                  maxLength={24}
                  onChangeText={(value) => {
                    setAliasDraft(value);
                    setAliasError(null);
                  }}
                  placeholder="Enter an alias"
                  style={styles.aliasInput}
                  value={aliasDraft}
                />
                {aliasError ? (
                  <ThemedText accessibilityRole="alert" type="small" style={styles.aliasError}>
                    {aliasError}
                  </ThemedText>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setAliasDraft(createGuestAlias());
                    setAliasError(null);
                  }}
                  style={styles.suggestButton}>
                  <ThemedText type="smallBold" style={styles.aliasEditText}>
                    Suggest a book-inspired alias
                  </ThemedText>
                </Pressable>
                <View style={styles.aliasActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setAliasEditorOpen(false)}
                    style={styles.aliasCancelButton}>
                    <ThemedText type="smallBold" style={styles.aliasEditText}>
                      Cancel
                    </ThemedText>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      if (!isValidGuestAlias(aliasDraft)) {
                        setAliasError(
                          'Use 3–24 letters, numbers, spaces, apostrophes, or hyphens.'
                        );
                        return;
                      }
                      if (!identity) return;
                      const alias = saveGuestAlias(aliasDraft);
                      setIdentity({ ...identity, alias });
                      setAliasEditorOpen(false);
                    }}
                    style={styles.aliasSaveButton}>
                    <ThemedText type="smallBold" style={styles.lightText}>
                      Save alias
                    </ThemedText>
                  </Pressable>
                </View>
              </View>
            </View>
          </Modal>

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
    paddingHorizontal: Spacing.three,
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
  aliasEditButton: {
    borderColor: '#163C32',
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  aliasEditText: { color: '#163C32' },
  aliasModalBackdrop: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    backgroundColor: '#00000066',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  aliasModal: {
    ...Depth.raised,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    gap: Spacing.three,
    maxWidth: 480,
    padding: Spacing.four,
    width: '100%',
  },
  aliasInput: {
    backgroundColor: '#F4EEE6',
    borderRadius: 14,
    color: '#1B2924',
    fontSize: 16,
    padding: Spacing.three,
  },
  aliasError: { color: '#A84732' },
  suggestButton: { alignItems: 'center', paddingVertical: Spacing.one },
  aliasActions: { flexDirection: 'row', gap: Spacing.two },
  aliasCancelButton: {
    alignItems: 'center',
    borderColor: '#163C32',
    borderRadius: 999,
    borderWidth: 1,
    flex: 1,
    minHeight: 48,
    justifyContent: 'center',
  },
  aliasSaveButton: {
    alignItems: 'center',
    backgroundColor: '#163C32',
    borderRadius: 999,
    flex: 1,
    justifyContent: 'center',
    minHeight: 48,
  },
  centered: { textAlign: 'center' },
  lightText: { color: '#FFFFFF' },
  statsRow: { flexDirection: 'row', gap: Spacing.two },
  stat: {
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    flex: 1,
    padding: Spacing.two,
  },
  statValue: { color: '#163C32', fontSize: 24, lineHeight: 32, textAlign: 'center' },
  statLabel: { textAlign: 'center' },
  practicePointsRow: {
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    flexDirection: 'row',
    gap: Spacing.three,
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  practicePointsLabel: { flex: 1 },
  practicePointsValue: {
    color: '#163C32',
    flexShrink: 0,
    fontSize: 24,
    lineHeight: 32,
  },
  userIdBlock: {
    borderTopColor: '#E0D8CF',
    borderTopWidth: 1,
    gap: Spacing.one,
    paddingTop: Spacing.two,
  },
  userId: { color: '#163C32', flexShrink: 1 },
  links: {
    ...Depth.raised,
    backgroundColor: Colors.light.surface,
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
