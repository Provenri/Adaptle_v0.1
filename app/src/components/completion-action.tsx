import { Pressable, StyleSheet } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import * as Haptics from 'expo-haptics';

import { ThemedText } from './themed-text';

export type CompletionActionKind = 'like' | 'dislike' | 'share' | 'close';

export function CompletionAction({
  accessibilityLabel,
  icon,
  label,
  onPress,
  accent = false,
  selected = false,
  subtle = false,
}: {
  accessibilityLabel: string;
  icon: CompletionActionKind;
  label: string;
  onPress: () => void;
  accent?: boolean;
  selected?: boolean;
  subtle?: boolean;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ selected }}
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
        color={
          selected ? '#117579' : subtle ? (accent ? '#A84732' : '#60646C') : '#FFFFFF'
        }
        filled={selected && (icon === 'like' || icon === 'dislike')}
      />
      <ThemedText
        type="smallBold"
        style={[
          styles.actionButtonText,
          subtle && (accent ? styles.actionButtonTextAccent : styles.actionButtonTextSubtle),
          selected && styles.actionButtonTextSelected,
        ]}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

function CompletionActionIcon({
  type,
  color,
  filled = false,
}: {
  type: CompletionActionKind;
  color: string;
  filled?: boolean;
}) {
  if (type === 'close') {
    return (
      <Svg aria-hidden fill="none" height={20} viewBox="0 0 24 24" width={20}>
        <Path d="m6 6 12 12M18 6 6 18" stroke={color} strokeLinecap="round" strokeWidth="2" />
      </Svg>
    );
  }
  if (type === 'share') {
    return (
      <Svg aria-hidden fill="none" height={20} viewBox="0 0 24 24" width={20}>
        <Path d="m8.7 10.6 6.6-3.8M8.7 13.4l6.6 3.8" stroke={color} strokeWidth="2" />
        <Circle cx="6" cy="12" r="3" stroke={color} strokeWidth="2" />
        <Circle cx="18" cy="5" r="3" stroke={color} strokeWidth="2" />
        <Circle cx="18" cy="19" r="3" stroke={color} strokeWidth="2" />
      </Svg>
    );
  }
  return (
    <Svg
      aria-hidden
      fill="none"
      height={20}
      style={type === 'dislike' ? styles.dislikeIcon : undefined}
      viewBox="0 0 24 24"
      width={20}>
      <Path
        d="M7 10v10H3V10h4Zm0 0 4-7c.8 0 2 .7 2 2v3h5.2a2 2 0 0 1 2 2.4l-1.4 7A3.2 3.2 0 0 1 15.7 20H7"
        fill={filled ? color : 'none'}
        stroke={filled ? '#FFFFFF' : color}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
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
  actionButtonTextSelected: { color: '#117579' },
  dislikeIcon: { transform: [{ rotate: '180deg' }] },
});
