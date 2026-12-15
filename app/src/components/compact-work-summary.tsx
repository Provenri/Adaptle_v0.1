import { Image } from 'expo-image';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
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
  bookCoverUrl,
  bookCoverPublisher,
  showBookCover,
  facts,
  variant = 'compact',
}: {
  title: string;
  movieTitle?: string | null;
  movieYear?: number | null;
  moviePosterPath?: string | null;
  bookCoverUrl?: string | null;
  bookCoverPublisher?: string | null;
  facts?: {
    author: string;
    publicationYear: number | null;
    director: string;
    cast: string;
    characters?: string;
    castProfilePaths?: (string | null)[];
    castMembers?: {
      actor: string;
      character?: string;
      profilePath: string | null;
      gender: number;
    }[];
  };
  variant?: 'compact' | 'question';
  showBookCover?: boolean;
}) {
  const isQuestion = variant === 'question';
  if (isQuestion) {
    const sameTitle = movieTitle?.trim().toLocaleLowerCase() === title.trim().toLocaleLowerCase();
    const castNames = facts?.cast
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean)
      .slice(0, 2);
    const characterNames = facts?.characters
      ?.split(/\s+&\s+/)
      .map((name) => name.trim())
      .filter(Boolean);
    const castMembers =
      facts?.castMembers ??
      castNames?.map((actor, index) => ({
        actor,
        character: characterNames?.[index],
        profilePath: facts?.castProfilePaths?.[index] ?? null,
        gender: 0,
      }));

    return (
      <>
        <BookPosterCover
          fallbackVariant="question"
          title={title}
          moviePosterPath={moviePosterPath}
          bookCoverUrl={bookCoverUrl}
          bookCoverPublisher={bookCoverPublisher}
          showBookCover={showBookCover}
          movieTitle={movieTitle}
          width={120}
        />
        <View style={styles.copy}>
          <ThemedText style={[styles.title, styles.questionTitle]}>{title}</ThemedText>
          {facts && (facts.author || facts.publicationYear) ? (
            <View style={styles.questionBookRow}>
              <ThemedText
                accessibilityLabel="Book"
                style={styles.questionBookIcon}
                testID="book-icon">
                📖
              </ThemedText>
              <ThemedText style={[styles.metadata, styles.questionMetadata]}>
                {[facts.author, facts.publicationYear].filter(Boolean).join(' · ')}
              </ThemedText>
            </View>
          ) : null}
          <View style={[styles.filmRow, styles.questionFilmRow]}>
            <View style={[styles.filmIcon, styles.questionFilmIcon]} testID="film-icon">
              <MovieIcon color="#173E32" size={14} />
            </View>
            <ThemedText style={[styles.filmText, styles.questionFilmText]}>
              {movieTitle
                ? sameTitle
                  ? ['Film', movieYear].filter(Boolean).join(' · ')
                  : [`Film: ${movieTitle}`, movieYear].filter(Boolean).join(' · ')
                : 'Film: No known adaptation'}
            </ThemedText>
          </View>
          {facts?.director ? (
            <ThemedText style={[styles.metadata, styles.questionMetadata]}>
              Dir. {facts.director}
            </ThemedText>
          ) : null}
          {castMembers?.length ? <CastAvatars members={castMembers} /> : null}
        </View>
      </>
    );
  }
  return (
    <>
      <BookPosterCover
        fallbackVariant={variant}
        title={title}
        moviePosterPath={moviePosterPath}
        bookCoverUrl={bookCoverUrl}
        bookCoverPublisher={bookCoverPublisher}
        showBookCover={showBookCover}
        interactive={false}
        movieTitle={movieTitle}
        width={isQuestion ? 110 : 48}
        showFlipHint={false}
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

function CastAvatars({
  members,
}: {
  members: { actor: string; character?: string; profilePath: string | null }[];
}) {
  const [selected, setSelected] = useState<(typeof members)[number] | null>(null);

  return (
    <>
      <View style={styles.castRow}>
        <ThemedText style={styles.castLabel}>Cast:</ThemedText>
        {members.map((member, index) => (
          <Pressable
            accessibilityLabel={
              member.character
                ? `View ${member.actor} as ${member.character}`
                : `View ${member.actor}`
            }
            accessibilityRole="button"
            key={`${member.actor}-${member.character ?? index}`}
            onPress={() => setSelected(member)}
            style={({ pressed }) => [styles.castTouchTarget, pressed && styles.pressed]}>
            <CastPortrait member={member} alternate={index === 1} />
          </Pressable>
        ))}
      </View>
      <Modal
        animationType="fade"
        onRequestClose={() => setSelected(null)}
        transparent
        visible={selected !== null}>
        <Pressable
          accessibilityLabel="Dismiss cast details"
          accessibilityRole="button"
          onPress={() => setSelected(null)}
          style={styles.modalBackdrop}>
          <Pressable
            accessibilityLabel="Cast details"
            accessibilityViewIsModal
            onPress={(event) => event.stopPropagation()}
            style={styles.castDialog}>
            {selected ? <CastPortrait member={selected} large /> : null}
            <ThemedText type="smallBold" style={styles.dialogCharacter}>
              {selected?.character ?? 'Character unavailable'}
            </ThemedText>
            <ThemedText themeColor="textSecondary" type="small">
              {selected?.actor ?? ''}
            </ThemedText>
            <Pressable
              accessibilityLabel="Close cast details"
              accessibilityRole="button"
              onPress={() => setSelected(null)}
              style={styles.dialogClose}>
              <ThemedText type="smallBold" style={styles.dialogCloseText}>
                Close
              </ThemedText>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

function CastPortrait({
  member,
  alternate = false,
  large = false,
}: {
  member: { actor: string; profilePath: string | null };
  alternate?: boolean;
  large?: boolean;
}) {
  const [failedPath, setFailedPath] = useState<string | null>(null);
  if (member.profilePath && failedPath !== member.profilePath) {
    const uri = member.profilePath.startsWith('http')
      ? member.profilePath
      : `https://image.tmdb.org/t/p/w185${member.profilePath}`;
    return (
      <Image
        cachePolicy="memory-disk"
        contentFit="cover"
        key={uri}
        onError={() => setFailedPath(member.profilePath)}
        source={{ uri }}
        testID={`cast-avatar-${member.actor}-${large ? 'large' : 'small'}`}
        style={[
          styles.castAvatar,
          alternate && styles.castAvatarAlternate,
          large && styles.dialogAvatar,
        ]}
      />
    );
  }
  return (
    <View
      style={[
        styles.castAvatar,
        alternate && styles.castAvatarAlternate,
        large && styles.dialogAvatar,
      ]}>
      <ThemedText type="smallBold" style={large ? styles.dialogInitials : styles.castInitials}>
        {initials(member.actor)}
      </ThemedText>
    </View>
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toLocaleUpperCase();
}

const styles = StyleSheet.create({
  copy: { flex: 1, minWidth: 0 },
  title: { color: '#17221D', fontSize: 17, fontWeight: '700', lineHeight: 21 },
  filmRow: { alignItems: 'flex-start', flexDirection: 'row', gap: 2 },
  filmIcon: { marginTop: 1 },
  filmText: { color: '#17221D', flex: 1, fontSize: 12, lineHeight: 16 },
  metadata: { color: '#60646C', fontSize: 12, lineHeight: 16 },
  questionTitle: { fontSize: 18, lineHeight: 24 },
  questionBookRow: { alignItems: 'flex-start', flexDirection: 'row', gap: 3 },
  questionBookIcon: { fontSize: 13, lineHeight: 20, marginTop: 0 },
  questionFilmRow: { marginTop: 8 },
  questionFilmIcon: { marginTop: 2 },
  questionFilmText: { fontSize: 14, lineHeight: 20 },
  questionMetadata: { fontSize: 14, lineHeight: 20 },
  castRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'nowrap',
    gap: 0,
    marginTop: 2,
  },
  castLabel: { color: '#60646C', fontSize: 14, lineHeight: 20, marginRight: 0 },
  castTouchTarget: {
    alignItems: 'center',
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  castAvatar: {
    alignItems: 'center',
    backgroundColor: '#173E32',
    borderColor: '#FBF9F5',
    borderRadius: 999,
    borderWidth: 2,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  castAvatarAlternate: { backgroundColor: '#117579' },
  castInitials: { color: '#FFFFFF', fontSize: 12, lineHeight: 16 },
  modalBackdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(23, 34, 29, 0.42)',
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  castDialog: {
    alignItems: 'center',
    backgroundColor: '#FBF9F5',
    borderRadius: 18,
    elevation: 8,
    gap: 4,
    maxWidth: 280,
    padding: 20,
    shadowColor: '#173E32',
    shadowOffset: { height: 8, width: 0 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    width: '100%',
  },
  dialogAvatar: {
    alignItems: 'center',
    backgroundColor: '#173E32',
    borderRadius: 999,
    height: 72,
    justifyContent: 'center',
    marginBottom: 4,
    width: 72,
  },
  dialogInitials: { color: '#FFFFFF', fontSize: 18, lineHeight: 24 },
  dialogCharacter: { color: '#17221D', textAlign: 'center' },
  dialogClose: {
    alignItems: 'center',
    borderColor: '#173E32',
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 8,
    minHeight: 44,
    paddingHorizontal: 20,
    justifyContent: 'center',
  },
  dialogCloseText: { color: '#173E32' },
  pressed: { opacity: 0.65, transform: [{ scale: 0.96 }] },
});
