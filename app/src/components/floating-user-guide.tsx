import { usePathname, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { Depth, Spacing } from '@/constants/theme';
import { ThemedText } from './themed-text';

const BUTTON_SIZE = 44;

type GuideSection = {
  title: string;
  description: string;
  tips: string[];
};

const GUIDE_BY_PATH: Record<string, GuideSection> = {
  '/': {
    title: 'Play help',
    description: 'Identify each book-to-screen premise, then finish the Common Thread bonus.',
    tips: [
      'Answer all five rounds. Extra hints reduce the available points.',
      'Save any revealed book to your Library.',
      'Use earlier dates to replay in Practice without changing scores or streaks.',
    ],
  },
  '/wall': {
    title: 'Wall help',
    description:
      'Discover the hourly book–movie feed, compare each adaptation, and follow connected works.',
    tips: [
      'Every UTC hour adds a new pair or another Difference/Thread. New pairs include Premise, three comparison sections, and one Thread.',
      'Tap artwork to flip between poster and cover; long-press to enlarge it.',
      'Search the entire book–movie catalogue, not only pairs on the Wall. Use + to save a result to Library.',
      'From Library, Share to Wall publishes a complete saved pair under your guest alias.',
      'Open a Wall heart to recommend Book, Movie, or Both. Recommending an unsaved pair also saves it to Library. On web, use Refresh Wall for the latest feed.',
    ],
  },
  '/library': {
    title: 'Library help',
    description:
      'Organize saved books and revisit their adaptation, recommendation, and discovery actions.',
    tips: [
      'Search your shelf, switch grid/list view, and filter by All, Unrated, Book, or Movie.',
      'Tap artwork to flip; long-press to enlarge it.',
      'Open More for Premise, Play, Which first?, Threads, and Share to Wall when the pair is complete.',
      'Use the heart to recommend Book, Movie, or Both. Sharing uses your guest alias.',
      'In list view, swipe left and confirm to remove a book.',
    ],
  },
  '/profile': {
    title: 'Profile help',
    description: 'Review your guest alias, puzzle totals, Practice points, and streak.',
    tips: [
      'Your guest alias stays on this device and can be changed anytime.',
      'Complete one daily puzzle to extend your streak.',
      'Use the Profile links for help, support, and app information.',
    ],
  },
  '/practice': {
    title: 'Practice help',
    description: 'Practice runs the full puzzle without changing your daily score or streak.',
    tips: [
      'Choose a previous puzzle or a shared adaptation to replay.',
      'Practice still shows reveals and lets you save books.',
    ],
  },
  '/privacy': {
    title: 'Privacy help',
    description:
      'Review how Adaptle handles anonymous identity, saved progress, and provider data.',
    tips: [
      'Use Back to return to your previous screen.',
      'Data-rights requests are available here.',
    ],
  },
  '/contact': {
    title: 'Contact help',
    description: 'Send support, privacy, rights, or legal requests to the Adaptle team.',
    tips: [
      'Do not include passwords or other secrets.',
      'Confirm the privacy notice before sending.',
    ],
  },
  '/attributions': {
    title: 'Attributions help',
    description: 'See the providers that supply selected movie and book data or artwork.',
    tips: ['Tap a provider link to visit its website.'],
  },
  '/impressum': {
    title: 'Legal help',
    description: 'Review the legal and publisher information for Adaptle.',
    tips: ['Use Back to return to your previous screen.'],
  },
};

export function PageHelpButton({
  path,
  style,
}: {
  path?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const currentPathname = usePathname();
  const pathname = path ?? currentPathname;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const guide = useMemo(
    () =>
      GUIDE_BY_PATH[pathname] ?? {
        title: 'Adaptle help',
        description: 'Use the main tabs to play, discover, save, and track your progress.',
        tips: ['Open the full User Guide for a complete overview.'],
      },
    [pathname]
  );

  return (
    <>
      <Pressable
        accessibilityHint="Open page help."
        accessibilityLabel={`Open help for ${guide.title.replace(/ help$/, '')}`}
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.button, style, pressed && styles.pressed]}>
        <View style={styles.buttonCircle}>
          <ThemedText style={styles.buttonText}>?</ThemedText>
        </View>
      </Pressable>

      <Modal animationType="fade" transparent visible={open} onRequestClose={() => setOpen(false)}>
        <Pressable
          accessibilityLabel="Close page help"
          accessibilityRole="button"
          onPress={() => setOpen(false)}
          style={styles.backdrop}>
          <View accessibilityViewIsModal style={styles.dialog}>
            <View style={styles.dialogHeader}>
              <View style={styles.dialogQuestion}>
                <ThemedText style={styles.dialogQuestionText}>?</ThemedText>
              </View>
              <View style={styles.dialogHeading}>
                <ThemedText type="smallBold" style={styles.eyebrow}>
                  Page help
                </ThemedText>
                <ThemedText type="subtitle" style={styles.title}>
                  {guide.title}
                </ThemedText>
              </View>
            </View>
            <ScrollView
              contentContainerStyle={styles.dialogScrollContent}
              showsVerticalScrollIndicator={false}
              style={styles.dialogScroll}>
              <ThemedText>{guide.description}</ThemedText>
              <View style={styles.tips}>
                {guide.tips.map((tip) => (
                  <View key={tip} style={styles.tipRow}>
                    <ThemedText style={styles.tipBullet}>•</ThemedText>
                    <ThemedText type="small" style={styles.tipText}>
                      {tip}
                    </ThemedText>
                  </View>
                ))}
              </View>
            </ScrollView>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setOpen(false);
                router.push('/guide');
              }}
              style={({ pressed }) => [styles.moreButton, pressed && styles.pressed]}>
              <ThemedText type="smallBold" style={styles.moreText}>
                More…
              </ThemedText>
            </Pressable>
            <Pressable
              accessibilityLabel="Close help"
              accessibilityRole="button"
              onPress={() => setOpen(false)}
              style={styles.closeButton}>
              <ThemedText type="smallBold" style={styles.closeText}>
                Close
              </ThemedText>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    height: BUTTON_SIZE,
    justifyContent: 'center',
    width: BUTTON_SIZE,
  },
  buttonCircle: {
    alignItems: 'center',
    borderColor: '#173E32',
    borderRadius: 15,
    borderWidth: 1.5,
    height: 30,
    justifyContent: 'center',
    width: 30,
  },
  buttonText: { color: '#173E32', fontSize: 20, fontWeight: '800', lineHeight: 23 },
  backdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.42)',
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  dialog: {
    ...Depth.floating,
    backgroundColor: '#F5F0E8',
    borderRadius: 18,
    gap: Spacing.three,
    maxHeight: '90%',
    maxWidth: 420,
    padding: Spacing.three,
    width: '100%',
  },
  dialogHeader: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two },
  dialogQuestion: {
    alignItems: 'center',
    backgroundColor: '#173E32',
    borderRadius: 20,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  dialogQuestionText: { color: '#FFFFFF', fontSize: 21, fontWeight: '800', lineHeight: 24 },
  dialogHeading: { flex: 1 },
  dialogScroll: { flexShrink: 1 },
  dialogScrollContent: { gap: Spacing.three },
  eyebrow: { color: '#117579' },
  title: { color: '#173E32', fontSize: 24, lineHeight: 32 },
  tips: { gap: Spacing.two },
  tipRow: { flexDirection: 'row', gap: Spacing.two },
  tipBullet: { color: '#117579', fontWeight: '700' },
  tipText: { flex: 1 },
  moreButton: {
    alignItems: 'center',
    backgroundColor: '#173E32',
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 44,
  },
  moreText: { color: '#FFFFFF' },
  closeButton: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  closeText: { color: '#173E32' },
  pressed: { opacity: 0.72 },
});
