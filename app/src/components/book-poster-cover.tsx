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
  fallbackVariant = 'default',
  actionBandAttached = false,
}: {
  moviePosterPath?: string | null;
  movieTitle?: string | null;
  title: string;
  width: DimensionValue;
  fallbackVariant?: 'default' | 'compact' | 'question';
  actionBandAttached?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const unavailableText = movieTitle
    ? 'Screen poster unavailable'
    : 'No screen adaptation available';
  if (moviePosterPath && !failed) {
    return (
      <View
        style={[
          styles.poster,
          actionBandAttached && styles.actionBandAttached,
          { width },
        ]}>
        <Image
          accessibilityLabel={`${movieTitle ?? title} poster`}
          contentFit="cover"
          onError={() => setFailed(true)}
          source={{ uri: `https://image.tmdb.org/t/p/w342${moviePosterPath}` }}
          style={[styles.image, actionBandAttached && styles.imageActionBandAttached]}
        />
      </View>
    );
  }
  return (
    <View
      accessibilityLabel={unavailableText}
      accessibilityRole="image"
      style={[
        styles.unavailable,
        actionBandAttached && styles.actionBandAttached,
        fallbackVariant === 'compact' && styles.compactUnavailable,
        fallbackVariant === 'question' && styles.questionUnavailable,
        fallbackVariant === 'question' &&
          typeof width === 'number' && { aspectRatio: undefined, minHeight: width * 1.5 },
        { width },
      ]}>
      <ThemedText
        type="smallBold"
        style={[
          styles.unavailableText,
          fallbackVariant === 'compact' && styles.compactUnavailableText,
          fallbackVariant === 'question' && styles.questionUnavailableText,
        ]}>
        {unavailableText}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  poster: {
    aspectRatio: 2 / 3,
    borderRadius: 8,
    elevation: 7,
    overflow: 'visible',
    shadowColor: '#173E32',
    shadowOffset: { height: 5, width: 0 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
  },
  image: { borderRadius: 8, height: '100%', width: '100%', overflow: 'hidden' },
  imageActionBandAttached: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  actionBandAttached: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  unavailable: {
    alignItems: 'center',
    aspectRatio: 2 / 3,
    backgroundColor: '#F4EEE6',
    borderColor: '#D9DFDB',
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    padding: 12,
    elevation: 7,
    shadowColor: '#173E32',
    shadowOffset: { height: 5, width: 0 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
  },
  unavailableText: { color: '#60646C', textAlign: 'center' },
  compactUnavailable: { padding: 2 },
  compactUnavailableText: { fontSize: 9, lineHeight: 11 },
  questionUnavailable: { padding: 4 },
  questionUnavailableText: { fontSize: 11, lineHeight: 14 },
});
