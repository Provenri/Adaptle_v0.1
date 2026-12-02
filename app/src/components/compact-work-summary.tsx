import { StyleSheet, View } from 'react-native';
import Svg, { Path, Polygon, Rect } from 'react-native-svg';

import { BookPosterCover } from './book-poster-cover';
import { ThemedText } from './themed-text';

export function MovieIcon({ color, size = 20 }: { color: string; size?: number }) {
  return (
    <Svg aria-hidden width={size} height={size} viewBox="0 0 24 24">
      <Rect x="3" y="9" width="18" height="11" rx="1" fill={color} />
      <Path d="M3 8 4 4l17-2 1 4L3 8ZM8 4l3 3m3-4 3 3" fill="none" stroke={color} strokeWidth={2} />
      <Polygon points="10,11 10,18 16,14.5" fill="#F8F4EE" />
    </Svg>
  );
}

export function CompactWorkSummary({
  title,
  movieTitle,
  movieYear,
  moviePosterPath,
  facts,
  variant = 'compact',
}: {
  title: string;
  movieTitle?: string | null;
  movieYear?: number | null;
  moviePosterPath?: string | null;
  facts?: {
    author: string;
    publicationYear: number | null;
    director: string;
    cast: string;
  };
  variant?: 'compact' | 'question';
}) {
  const isQuestion = variant === 'question';
  return (
    <>
      <BookPosterCover
        fallbackVariant={variant}
        title={title}
        moviePosterPath={moviePosterPath}
        movieTitle={movieTitle}
        width={isQuestion ? 110 : 48}
      />
      <View style={styles.copy}>
        <ThemedText
          numberOfLines={facts ? undefined : 2}
          style={[styles.title, isQuestion && styles.questionTitle]}>
          {title}
        </ThemedText>
        {facts && (facts.author || facts.publicationYear) ? (
          <ThemedText style={[styles.metadata, isQuestion && styles.questionMetadata]}>
            {[facts.author, facts.publicationYear].filter(Boolean).join(' · ')}
          </ThemedText>
        ) : null}
        <View
          style={[
            styles.filmRow,
            isQuestion &&
              Boolean(facts?.author || facts?.publicationYear) &&
              styles.questionFilmRow,
          ]}>
          <View style={[styles.filmIcon, isQuestion && styles.questionFilmIcon]} testID="film-icon">
            <MovieIcon color="#173E32" size={isQuestion ? 16 : 14} />
          </View>
          <ThemedText
            numberOfLines={facts ? undefined : 2}
            style={[styles.filmText, isQuestion && styles.questionFilmText]}>
            Film: {movieTitle ?? 'No known adaptation'}
            {movieTitle && movieYear ? ` (${movieYear})` : ''}
          </ThemedText>
        </View>
        {facts?.director ? (
          <ThemedText style={[styles.metadata, isQuestion && styles.questionMetadata]}>
            Dir. {facts.director}
          </ThemedText>
        ) : null}
        {facts?.cast ? (
          <ThemedText style={[styles.metadata, isQuestion && styles.questionMetadata]}>
            Cast: {facts.cast}
          </ThemedText>
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  copy: { flex: 1, minWidth: 0 },
  title: { color: '#17221D', fontSize: 17, fontWeight: '700', lineHeight: 21 },
  filmRow: { alignItems: 'flex-start', flexDirection: 'row', gap: 2 },
  filmIcon: { marginTop: 1 },
  filmText: { color: '#17221D', flex: 1, fontSize: 12, lineHeight: 16 },
  metadata: { color: '#60646C', fontSize: 12, lineHeight: 16 },
  questionTitle: { fontSize: 18, lineHeight: 24 },
  questionFilmRow: { marginTop: 4 },
  questionFilmIcon: { marginTop: 2 },
  questionFilmText: { fontSize: 14, lineHeight: 20 },
  questionMetadata: { fontSize: 14, lineHeight: 20 },
});
