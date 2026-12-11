import { StyleSheet, View } from 'react-native';

import { ThemedText } from './themed-text';

export function ArtworkAttribution({
  publisher,
}: {
  publisher?: string | null;
}) {
  return (
    <View style={styles.attribution}>
      {publisher?.trim() ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.text}>
          Book publisher: {publisher.trim()}
        </ThemedText>
      ) : null}
      <ThemedText type="small" themeColor="textSecondary" style={styles.text}>
        Movie artwork supplied by TMDB. This product uses the TMDB API but is not endorsed or
        certified by TMDB.
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  attribution: {
    borderTopColor: '#D9DFDB',
    borderTopWidth: 1,
    gap: 2,
    paddingTop: 8,
  },
  text: { fontSize: 11, lineHeight: 15, textAlign: 'center' },
});
