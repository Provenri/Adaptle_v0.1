import { Image } from 'expo-image';
import { useState } from 'react';
import type { DimensionValue } from 'react-native';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from './themed-text';

export function BookPosterCover({
  moviePosterPath,
  movieTitle,
  title,
  width,
  compact = false,
}: {
  moviePosterPath?: string | null;
  movieTitle?: string | null;
  title: string;
  width: DimensionValue;
  compact?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const unavailableText = movieTitle
    ? 'Screen poster unavailable'
    : 'No screen adaptation available';
  if (moviePosterPath && !failed) {
    return (
      <View style={[styles.poster, { width }]}>
        <Image
          accessibilityLabel={`${movieTitle ?? title} poster`}
          contentFit="cover"
          onError={() => setFailed(true)}
          source={{ uri: `https://image.tmdb.org/t/p/w342${moviePosterPath}` }}
          style={styles.image}
        />
      </View>
    );
  }
  return (
    <View
      accessibilityLabel={unavailableText}
      accessibilityRole="image"
      style={[styles.unavailable, compact && styles.compactUnavailable, { width }]}>
      <ThemedText
        type="smallBold"
        style={[styles.unavailableText, compact && styles.compactUnavailableText]}>
        {unavailableText}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  poster: { aspectRatio: 2 / 3, borderRadius: 8, overflow: 'hidden' },
  image: { height: '100%', width: '100%' },
  unavailable: {
    alignItems: 'center',
    aspectRatio: 2 / 3,
    backgroundColor: '#F4EEE6',
    borderColor: '#D9DFDB',
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    padding: 12,
  },
  unavailableText: { color: '#60646C', textAlign: 'center' },
  compactUnavailable: { padding: 2 },
  compactUnavailableText: { fontSize: 9, lineHeight: 11 },
});
