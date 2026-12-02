import { useEffect } from 'react';
import { AccessibilityInfo, Platform, StyleSheet } from 'react-native';

import { ThemedText } from './themed-text';

export function ResultAnnouncement({ message }: { message?: string }) {
  useEffect(() => {
    if (message && Platform.OS !== 'web') {
      AccessibilityInfo.announceForAccessibility(message);
    }
  }, [message]);

  if (Platform.OS !== 'web') return null;

  return (
    <ThemedText accessibilityLiveRegion="polite" style={styles.visuallyHidden}>
      {message ?? ''}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  visuallyHidden: { height: 1, overflow: 'hidden', position: 'absolute', width: 1 },
});
