import { useRouter, usePathname } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Depth, Spacing } from '@/constants/theme';
import {
  isFloatingGuideEnabled,
  setFloatingGuideEnabled,
  subscribeFloatingGuideEnabled,
} from '@/lib/user-guide-preference';
import { ThemedText } from './themed-text';

const BUTTON_SIZE = 48;
const EDGE_MARGIN = Spacing.three;
const HEADER_ACTION_OFFSET = 60;

export function defaultFloatingGuidePosition(
  pathname: string,
  width: number,
  topInset: number
): { x: number; y: number } {
  const rightOffset =
    pathname === '/wall' || pathname === '/library'
      ? EDGE_MARGIN + BUTTON_SIZE + HEADER_ACTION_OFFSET
      : EDGE_MARGIN;
  return {
    x: width - BUTTON_SIZE - rightOffset,
    y: Math.max(topInset, EDGE_MARGIN) + EDGE_MARGIN,
  };
}

function clampPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  topInset: number,
  bottomInset: number
) {
  return {
    x: Math.min(Math.max(x, EDGE_MARGIN), width - BUTTON_SIZE - EDGE_MARGIN),
    y: Math.min(
      Math.max(y, Math.max(topInset, EDGE_MARGIN) + EDGE_MARGIN),
      height - BUTTON_SIZE - Math.max(bottomInset, EDGE_MARGIN) - EDGE_MARGIN
    ),
  };
}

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

export function FloatingUserGuide() {
  const pathname = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [enabled, setEnabled] = useState(isFloatingGuideEnabled);
  const { width, height } = useWindowDimensions();
  const [position] = useState(
    () => new Animated.ValueXY(defaultFloatingGuidePosition(pathname, width, insets.top))
  );

  const guide = useMemo(
    () =>
      GUIDE_BY_PATH[pathname] ?? {
        title: 'Adaptle help',
        description: 'Use the main tabs to play, discover, save, and track your progress.',
        tips: ['Open the full User Guide for a complete overview.'],
      },
    [pathname]
  );

  useEffect(() => subscribeFloatingGuideEnabled(() => setEnabled(isFloatingGuideEnabled())), []);

  useEffect(() => {
    position.stopAnimation((value) => {
      const shouldResetDefault =
        pathname === '/wall' || pathname === '/library';
      const next = shouldResetDefault
        ? defaultFloatingGuidePosition(pathname, width, insets.top)
        : { x: value.x, y: value.y };
      position.setValue(
        clampPosition(next.x, next.y, width, height, insets.top, insets.bottom)
      );
    });
  }, [height, insets.bottom, insets.top, pathname, position, width]);

  const dragControls = useMemo(() => {
    let startX = 0;
    let startY = 0;
    const panResponder = PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dx) > 4 || Math.abs(gesture.dy) > 4,
        onPanResponderGrant: () => {
          position.stopAnimation((value) => {
            startX = value.x;
            startY = value.y;
          });
        },
        onPanResponderMove: (_event, gesture) => {
          position.setValue(
            clampPosition(
              startX + gesture.dx,
              startY + gesture.dy,
              width,
              height,
              insets.top,
              insets.bottom
            )
          );
        },
        onPanResponderRelease: () => {
          position.stopAnimation((value) => {
            position.setValue(
              clampPosition(value.x, value.y, width, height, insets.top, insets.bottom)
            );
          });
        },
        onPanResponderTerminate: () => undefined,
      });
    return panResponder.panHandlers;
  }, [height, insets.bottom, insets.top, position, width]);

  if (!enabled || pathname === '/guide') return null;

  return (
    <>
      <Animated.View
        {...dragControls}
        accessibilityLabel={`Drag ${guide.title} button`}
        style={[styles.buttonPosition, position.getLayout()]}>
        <Pressable
          accessibilityHint="Drag to move. Tap for page help."
          accessibilityLabel={`Open help for ${guide.title.replace(/ help$/, '')}`}
          accessibilityRole="button"
          onPress={() => {
            setOpen(true);
          }}
          style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}>
          <ThemedText style={styles.buttonText}>?</ThemedText>
        </Pressable>
      </Animated.View>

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
              accessibilityLabel="Hide floating helper"
              accessibilityRole="button"
              onPress={() => {
                setOpen(false);
                setFloatingGuideEnabled(false);
              }}
              style={({ pressed }) => [styles.hideButton, pressed && styles.pressed]}>
              <ThemedText type="smallBold" style={styles.hideText}>
                Hide helper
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
  buttonPosition: {
    elevation: 12,
    height: BUTTON_SIZE,
    position: 'absolute',
    width: BUTTON_SIZE,
    zIndex: 50,
  },
  button: {
    ...Depth.floating,
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderColor: '#BFD5CC',
    borderRadius: BUTTON_SIZE / 2,
    borderWidth: 1,
    height: BUTTON_SIZE,
    justifyContent: 'center',
    width: BUTTON_SIZE,
  },
  buttonPressed: { opacity: 0.72 },
  buttonText: { color: '#173E32', fontSize: 25, fontWeight: '800', lineHeight: 28 },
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
  hideButton: {
    alignItems: 'center',
    borderColor: '#173E32',
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
  },
  hideText: { color: '#173E32' },
  closeButton: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  closeText: { color: '#173E32' },
  pressed: { opacity: 0.72 },
});
