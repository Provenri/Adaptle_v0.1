import { Image } from 'expo-image';
import { useState } from 'react';
import type { DimensionValue } from 'react-native';
import { StyleSheet, View } from 'react-native';

import { TypographicCover, type CoverTheme } from './typographic-cover';

export function BookPosterCover({
  moviePosterPath,
  movieTitle,
  title,
  author,
  genre,
  coverTheme,
  width,
}: {
  moviePosterPath?: string | null;
  movieTitle?: string | null;
  title: string;
  author: string;
  genre?: string | null;
  coverTheme: CoverTheme;
  width: DimensionValue;
}) {
  const [failed, setFailed] = useState(false);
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
    <TypographicCover
      author={author}
      coverTheme={coverTheme}
      genre={genre}
      title={title}
      width={width}
    />
  );
}

const styles = StyleSheet.create({
  poster: { aspectRatio: 2 / 3, borderRadius: 8, overflow: 'hidden' },
  image: { height: '100%', width: '100%' },
});
