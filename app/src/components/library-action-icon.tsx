import * as Haptics from 'expo-haptics';
import { Pressable } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { styles } from '@/components/library-styles';
import { canUpdateSavedBook, type BookCandidate, type LibraryBook } from '@/data/library-data';

export function LibraryActionIcon({
  candidate,
  savedBook,
  pendingUpdate,
  onPress,
  size = 28,
  compact = false,
}: {
  candidate: BookCandidate;
  savedBook?: LibraryBook;
  pendingUpdate: boolean;
  onPress: () => void;
  size?: number;
  /** Shrinks the 44px control to 32px while keeping a 44px touch target. */
  compact?: boolean;
}) {
  const { disabled, label, canUpdate, added } = getLibraryActionState(
    candidate,
    savedBook,
    pendingUpdate
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy: pendingUpdate }}
      disabled={disabled}
      hitSlop={compact ? 6 : undefined}
      onPress={() => {
        void Haptics.selectionAsync().catch((error) =>
          console.warn('Unable to provide library action haptic feedback', error)
        );
        onPress();
      }}
      style={({ pressed }) => [
        styles.resultAddIcon,
        compact && { height: 32, width: 32 },
        disabled && styles.disabledControl,
        pressed && !disabled && styles.pressed,
      ]}>
      <Svg aria-hidden width={size} height={size} viewBox="0 0 24 24">
        <Circle cx={12} cy={12} r={9} fill="none" stroke="#173E32" strokeWidth={1.8} />
        <Path
          d={
            pendingUpdate
              ? 'M12 7v5l3 2'
              : canUpdate
                ? 'M7 12a5 5 0 0 1 8.5-3.5L17 10M17 7v3h-3M17 12a5 5 0 0 1-8.5 3.5L7 14M7 17v-3h3'
                : added
                  ? 'm8 12 3 3 5-6'
                  : 'M12 7v10M7 12h10'
          }
          fill="none"
          stroke="#173E32"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}

function getLibraryActionState(
  candidate: BookCandidate,
  savedBook: LibraryBook | undefined,
  pendingUpdate: boolean
) {
  const added = Boolean(savedBook);
  const canUpdate = canUpdateSavedBook(savedBook, candidate);
  const disabled = pendingUpdate || (added && !canUpdate);
  const label = pendingUpdate
    ? 'Update pending'
    : canUpdate
      ? 'Update saved book'
      : added
        ? 'Added to library'
        : 'Add to library';
  return { added, canUpdate, disabled, label };
}
