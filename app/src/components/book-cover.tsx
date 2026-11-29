import { Image } from 'expo-image';
import { useState } from 'react';
import type { DimensionValue, StyleProp, ImageStyle } from 'react-native';

import { TypographicCover } from './typographic-cover';
import type { CoverTheme } from './typographic-cover';
import { useBookCover } from '@/hooks/use-book-cover';

export function BookCover({
  isbn13,
  title,
  author,
  genre,
  coverTheme,
  width,
  style,
  size = 150,
}: {
  isbn13: string;
  title: string;
  author: string;
  genre?: string | null;
  coverTheme: CoverTheme;
  width?: DimensionValue;
  size?: 150 | 300;
  style?: StyleProp<ImageStyle>;
}) {
  const cover = useBookCover(isbn13, size);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (cover.data && cover.data !== failedUrl) {
    return (
      <Image
        accessibilityLabel={`${title} book cover`}
        contentFit="cover"
        onError={() => setFailedUrl(cover.data)}
        source={{ uri: cover.data }}
        style={[styles.image, { width }, style]}
      />
    );
  }

  return (
    <TypographicCover
      author={author}
      coverTheme={coverTheme}
      genre={genre}
      style={style}
      title={title}
      width={width}
    />
  );
}

const styles = {
  image: { aspectRatio: 2 / 3, borderRadius: 8 },
} as const;
