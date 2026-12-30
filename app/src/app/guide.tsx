import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OpenBookArchAppIcon } from '@/components/OpenBookArchAppIcon';
import { PageTransition } from '@/components/page-transition';
import { ThemedText } from '@/components/themed-text';
import { BottomTabInset, Depth, MaxContentWidth, Spacing } from '@/constants/theme';
import { useStandaloneBack } from '@/hooks/use-standalone-back';
import {
  isFloatingGuideEnabled,
  setFloatingGuideEnabled,
  subscribeFloatingGuideEnabled,
} from '@/lib/user-guide-preference';

const GUIDE_SECTIONS = [
  {
    number: '01',
    title: 'Play',
    body: 'Open the daily puzzle and use each story clue to choose the matching premise. Unlock extra hints if needed, then finish the five rounds and the Common Thread bonus.',
    tip: 'You can replay the previous seven puzzles in Practice. Practice scores do not change your streak.',
  },
  {
    number: '02',
    title: 'Wall',
    body: 'Discover hourly editorial book–movie pairs and pairs shared by users. New pairs include Premise, Read first, Watch first, Adaptation takeaway, and one approved Thread; later updates add a specific difference or another Common Thread.',
    tip: 'Search the entire catalogue, save pairs with +, share complete saved Library pairs under your alias, or recommend Book, Movie, or Both. Recommending an unsaved pair also adds it to Library. On web, use Refresh Wall for the latest feed.',
  },
  {
    number: '03',
    title: 'Library',
    body: 'Keep pairs saved from Play or Wall in your personal shelf. Search, switch grid/list view, filter recommendations, flip artwork, and open More for Premise, Play, Which first?, Threads, or Share to Wall.',
    tip: 'Use the heart to recommend Book, Movie, or Both. Complete pairs can be shared once under your guest alias. In list view, swipe left and confirm to remove a book.',
  },
  {
    number: '04',
    title: 'Profile and progress',
    body: 'Your alias, puzzle totals, completed puzzles, practice points, and daily streak appear in Profile. Guest progress stays associated with this device.',
    tip: 'Complete one daily puzzle before midnight in Europe/Berlin to extend your streak.',
  },
] as const;

export default function GuideScreen() {
  return <GuideContent onBack={useStandaloneBack()} />;
}

export function GuideContent({ onBack }: { onBack: () => void }) {
  const [floatingGuideEnabled, setFloatingGuideEnabledState] = useState(isFloatingGuideEnabled);

  useEffect(
    () =>
      subscribeFloatingGuideEnabled(() => setFloatingGuideEnabledState(isFloatingGuideEnabled())),
    []
  );

  return (
    <PageTransition style={styles.root}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          testID="user-guide">
          <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
            <ThemedText type="smallBold">← Back</ThemedText>
          </Pressable>

          <View style={styles.header}>
            <OpenBookArchAppIcon size={52} />
            <View style={styles.headerCopy}>
              <ThemedText type="subtitle">User guide</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Start with Play, then explore, save, and compare.
              </ThemedText>
            </View>
          </View>

          <View style={styles.helperSetting}>
            <View style={styles.helperSettingCopy}>
              <ThemedText type="smallBold" style={styles.sectionTitle}>
                Floating page help
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {floatingGuideEnabled
                  ? 'The draggable ? helper is currently shown on app pages.'
                  : 'The draggable ? helper is currently hidden.'}
              </ThemedText>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => setFloatingGuideEnabled(!floatingGuideEnabled)}
              style={({ pressed }) => [styles.helperButton, pressed && styles.pressed]}>
              <ThemedText type="smallBold" style={styles.helperButtonText}>
                {floatingGuideEnabled ? 'Hide helper' : 'Show helper'}
              </ThemedText>
            </Pressable>
          </View>

          <View style={styles.sections}>
            {GUIDE_SECTIONS.map((section) => (
              <View
                accessibilityLabel={`${section.title} guide section`}
                key={section.number}
                style={styles.section}>
                <View style={styles.sectionHeading}>
                  <ThemedText type="smallBold" style={styles.number}>
                    {section.number}
                  </ThemedText>
                  <ThemedText type="smallBold" style={styles.sectionTitle}>
                    {section.title}
                  </ThemedText>
                </View>
                <ThemedText>{section.body}</ThemedText>
                <View style={styles.tip}>
                  <ThemedText type="smallBold" style={styles.tipLabel}>
                    Tip
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {section.tip}
                  </ThemedText>
                </View>
              </View>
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
  backButton: {
    alignSelf: 'flex-start',
    justifyContent: 'center',
    minHeight: 44,
    paddingVertical: Spacing.two,
  },
  header: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two },
  headerCopy: { flex: 1, minWidth: 0 },
  helperSetting: {
    ...Depth.surface,
    alignItems: 'center',
    backgroundColor: '#EDF3EC',
    borderRadius: 14,
    flexDirection: 'row',
    gap: Spacing.three,
    padding: Spacing.three,
  },
  helperSettingCopy: { flex: 1, gap: Spacing.half },
  helperButton: {
    alignItems: 'center',
    borderColor: '#173E32',
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: Spacing.three,
  },
  helperButtonText: { color: '#173E32' },
  sections: { gap: Spacing.three },
  section: {
    ...Depth.surface,
    backgroundColor: '#FFFFFF',
    borderColor: '#D9DFDB',
    borderRadius: 14,
    borderWidth: 1,
    gap: Spacing.two,
    padding: Spacing.three,
  },
  sectionHeading: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two },
  number: { color: '#117579', letterSpacing: 0.6 },
  sectionTitle: { color: '#173E32', fontSize: 17, lineHeight: 22 },
  tip: {
    backgroundColor: '#EDF3EC',
    borderRadius: 12,
    gap: Spacing.half,
    padding: Spacing.two,
  },
  tipLabel: { color: '#173E32' },
  pressed: { opacity: 0.72 },
});
