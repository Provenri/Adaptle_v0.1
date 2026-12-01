import { Pressable, StyleSheet } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import * as Haptics from 'expo-haptics';

import { ThemedText } from './themed-text';

export type CompletionActionKind = 'share' | 'close';

export function CompletionAction({
  accessibilityLabel,
  icon,
  label,
  onPress,
  accent = false,
  subtle = false,
}: {
  accessibilityLabel: string;
  icon: CompletionActionKind;
  label: string;
  onPress: () => void;
  accent?: boolean;
  subtle?: boolean;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      onPress={() => {
        void Haptics.selectionAsync?.();
        onPress();
      }}
      style={({ pressed }) => [
        styles.actionButton,
        subtle && styles.actionButtonSubtle,
        accent && (subtle ? styles.actionButtonAccentSubtle : styles.actionButtonAccent),
        pressed && styles.actionButtonPressed,
      ]}>
      <CompletionActionIcon
        type={icon}
        color={subtle ? (accent ? '#A84732' : '#60646C') : '#FFFFFF'}
      />
      <ThemedText
        type="smallBold"
        style={[
          styles.actionButtonText,
          subtle && (accent ? styles.actionButtonTextAccent : styles.actionButtonTextSubtle),
        ]}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

function CompletionActionIcon({ type, color }: { type: CompletionActionKind; color: string }) {
  if (type === 'close') {
    return (
      <Svg aria-hidden fill="none" height={20} viewBox="0 0 24 24" width={20}>
        <Path d="m6 6 12 12M18 6 6 18" stroke={color} strokeLinecap="round" strokeWidth="2" />
      </Svg>
    );
  }
  return (
    <Svg aria-hidden fill="none" height={20} viewBox="0 0 24 24" width={20}>
      <Path d="m8.7 10.6 6.6-3.8M8.7 13.4l6.6 3.8" stroke={color} strokeWidth="2" />
      <Circle cx="6" cy="12" r="3" stroke={color} strokeWidth="2" />
      <Circle cx="18" cy="5" r="3" stroke={color} strokeWidth="2" />
      <Circle cx="18" cy="19" r="3" stroke={color} strokeWidth="2" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  actionButton: {
    alignItems: 'center',
    backgroundColor: '#173E32',
    borderRadius: 14,
    flex: 1,
    gap: 4,
    justifyContent: 'center',
    minHeight: 64,
    paddingHorizontal: 4,
    paddingVertical: 8,
  },
  actionButtonSubtle: {
    backgroundColor: 'transparent',
    minHeight: 52,
    paddingVertical: 4,
  },
  actionButtonAccent: { backgroundColor: '#A84732' },
  actionButtonAccentSubtle: { backgroundColor: 'transparent' },
  actionButtonPressed: { opacity: 0.65, transform: [{ scale: 0.98 }] },
  actionButtonText: { color: '#FFFFFF', textAlign: 'center' },
  actionButtonTextSubtle: { color: '#60646C' },
  actionButtonTextAccent: { color: '#A84732' },
});
