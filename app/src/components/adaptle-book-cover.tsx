import { Image } from 'expo-image';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View, type DimensionValue, type ViewStyle, type StyleProp } from 'react-native';

import { ThemedText } from './themed-text';
import { TypographicCover, type CoverTheme } from './typographic-cover';
import { useCachedAppleBooks } from '@/hooks/use-apple-books';
import { defaultAppleCountry } from '@/lib/apple-books';
import { Spacing } from '@/constants/theme';

export function AdaptleBookCover({
  isbn13,
  title,
  author,
  genre,
  coverTheme,
  width = 160,
  style,
  compact = false,
}: {
  isbn13: string;
  title: string;
  author: string;
  genre?: string | null;
  coverTheme: CoverTheme;
  width?: DimensionValue;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const apple = useCachedAppleBooks(isbn13, defaultAppleCountry());
  const listing = apple.data;
  const artworkUrl =
    listing?.available && listing.artworkUrl && listing.productUrl ? listing.artworkUrl : null;

  const cover =
    artworkUrl && artworkUrl !== failedUrl ? (
      <View style={[styles.cover, { width }]}>
        <Image
          accessibilityLabel={`${title} on Apple Books`}
          contentFit="cover"
          onError={() => setFailedUrl(artworkUrl)}
          source={{ uri: artworkUrl }}
          style={styles.image}
        />
      </View>
    ) : (
      <TypographicCover
        author={author}
        coverTheme={coverTheme}
        genre={genre}
        style={style}
        title={title}
        width={width}
      />
    );

  if (!artworkUrl || !listing?.productUrl || artworkUrl === failedUrl) return cover;

  return (
    <View style={[styles.container, style]}>
      {cover}
      <Pressable
        accessibilityRole="link"
        onPress={() => void Linking.openURL(listing.productUrl!)}
        style={styles.appleLink}>
        <ThemedText type="smallBold" style={styles.appleLinkText}>
          {compact ? 'Apple Books ↗' : 'View on Apple Books ↗'}
        </ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', gap: Spacing.one },
  cover: { aspectRatio: 2 / 3, borderRadius: 8, overflow: 'hidden' },
  image: { height: '100%', width: '100%' },
  appleLink: {
    alignItems: 'center',
    backgroundColor: '#000000',
    borderRadius: 6,
    minHeight: 30,
    justifyContent: 'center',
    paddingHorizontal: Spacing.two,
  },
  appleLinkText: { color: '#FFFFFF', fontSize: 11, lineHeight: 14 },
});
