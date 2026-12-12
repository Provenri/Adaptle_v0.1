import { useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Colors, Depth, Spacing } from '@/constants/theme';
import {
  fetchBookCommonThreads,
  type CommonThreadMode,
} from '@/lib/supabase';
import { useLibraryData } from '@/providers/app-data-provider';
import { BookPosterCover } from './book-poster-cover';
import { styles as libraryStyles } from './library-styles';
import { ThemedText } from './themed-text';
import { TypographicCover, type CoverTheme } from './typographic-cover';

type ThreadWork = {
  title: string;
  author?: string;
  genre?: string | null;
  coverTheme?: CoverTheme;
  bookCoverUrl?: string | null;
  bookCoverPublisher?: string | null;
  movieTitle?: string | null;
  moviePosterPath?: string | null;
};

const MODE_LABELS: Record<CommonThreadMode, string> = { BOOK: 'Book', MOVIE: 'Movie' };

export function CommonThreadDialog({
  book,
  isbn13,
  initialMode,
  onClose,
}: {
  book: ThreadWork;
  isbn13: string;
  initialMode: CommonThreadMode;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<CommonThreadMode>(initialMode);
  const { books, saveBook } = useLibraryData();
  const query = useQuery({
    queryKey: ['book-common-threads', isbn13],
    queryFn: ({ signal }) => fetchBookCommonThreads(isbn13, signal),
    staleTime: 60 * 60 * 1000,
  });
  const thread = query.data?.[mode];
  const partner = thread?.partner;
  const partnerSaved = Boolean(partner && books.some((item) => item.isbn13 === partner.isbn13));
  const label = `${MODE_LABELS[mode]} thread`;

  return (
    <Modal animationType="fade" transparent visible onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View accessibilityViewIsModal accessibilityLabel={`Common Thread for ${book.title}`} style={styles.dialog}>
          <ScrollView contentContainerStyle={styles.content}>
            <View accessibilityRole="radiogroup" style={libraryStyles.findFilterActions}>
              {(['BOOK', 'MOVIE'] as const).map((option) => {
                const selected = option === mode;
                return (
                  <Pressable
                    key={option}
                    accessibilityRole="radio"
                    accessibilityLabel={`${MODE_LABELS[option]} thread`}
                    accessibilityState={{ selected }}
                    onPress={() => {
                      if (selected) return;
                      void Haptics.selectionAsync().catch((error) =>
                        console.warn('Unable to provide Common Thread haptic feedback', error)
                      );
                      setMode(option);
                    }}
                    style={({ pressed }) => [
                      libraryStyles.findFilterOption,
                      selected && libraryStyles.findFilterOptionSelected,
                      pressed && styles.pressed,
                    ]}>
                    <ThemedText
                      type="smallBold"
                      style={[
                        libraryStyles.findFilterOptionText,
                        selected && libraryStyles.findFilterOptionTextSelected,
                      ]}>
                      {MODE_LABELS[option]}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
            <ThemedText accessibilityRole="header" type="smallBold" style={styles.title}>
              {label}
            </ThemedText>
            {thread && partner ? (
              <>
                <View style={styles.pair}>
                  <ThreadArtwork work={book} mode={mode} />
                  <ThemedText style={styles.connector}>×</ThemedText>
                  <ThreadArtwork
                    work={{
                      title: partner.title,
                      author: partner.author,
                      genre: partner.genre,
                      coverTheme: partner.coverTheme,
                      bookCoverUrl: partner.bookCoverUrl,
                      bookCoverPublisher: partner.bookCoverPublisher,
                      movieTitle: partner.movieTitle,
                      moviePosterPath: partner.moviePosterPath,
                    }}
                    mode={mode}
                  />
                </View>
                <View accessibilityLabel={`${thread.category}: ${thread.detail}`} style={styles.connection}>
                  <ThemedText type="smallBold" style={styles.category}>
                    {thread.category}
                  </ThemedText>
                  <ThemedText style={styles.detail}>{thread.detail}</ThemedText>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    partnerSaved
                      ? `${partner.title} is in your Library`
                      : `Save ${partner.title} to Library`
                  }
                  accessibilityState={{ disabled: partnerSaved }}
                  disabled={partnerSaved}
                  onPress={() => {
                    void Haptics.selectionAsync().catch((error) =>
                      console.warn('Unable to provide save haptic feedback', error)
                    );
                    saveBook(partner);
                  }}
                  style={({ pressed }) => [
                    styles.save,
                    partnerSaved && styles.saved,
                    pressed && styles.pressed,
                  ]}>
                  <ThemedText type="smallBold" style={partnerSaved ? styles.savedText : styles.saveText}>
                    {partnerSaved ? 'In your Library' : 'Save to Library'}
                  </ThemedText>
                </Pressable>
              </>
            ) : query.isError ? (
              <View style={styles.notice}>
                <ThemedText accessibilityRole="alert" type="small">
                  {query.error instanceof Error
                    ? query.error.message
                    : 'Unable to load the Common Thread.'}
                </ThemedText>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void query.refetch()}
                  style={styles.retry}>
                  <ThemedText type="smallBold">Try again</ThemedText>
                </Pressable>
              </View>
            ) : (
              <ThemedText type="small" themeColor="textSecondary">
                {query.isFetching
                  ? 'Loading Common Thread…'
                  : `No ${MODE_LABELS[mode].toLowerCase()} thread is available yet.`}
              </ThemedText>
            )}
          </ScrollView>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close Common Thread"
            onPress={onClose}
            style={styles.close}>
            <ThemedText type="smallBold" style={styles.title}>
              Close
            </ThemedText>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function ThreadArtwork({ work, mode }: { work: ThreadWork; mode: CommonThreadMode }) {
  const caption = mode === 'BOOK' ? work.title : work.movieTitle || work.title;
  return (
    <View style={styles.work}>
      {mode === 'MOVIE' ? (
        <BookPosterCover
          title={work.title}
          movieTitle={work.movieTitle}
          moviePosterPath={work.moviePosterPath}
          interactive={false}
          showFlipHint={false}
          width="100%"
        />
      ) : work.bookCoverUrl ? (
        <BookPosterCover
          title={work.title}
          bookCoverUrl={work.bookCoverUrl}
          bookCoverPublisher={work.bookCoverPublisher}
          showBookCover
          interactive={false}
          showFlipHint={false}
          width="100%"
        />
      ) : (
        <TypographicCover
          title={work.title}
          author={work.author ?? ''}
          genre={work.genre}
          coverTheme={work.coverTheme ?? 'literary_terracotta'}
          width="100%"
        />
      )}
      <ThemedText numberOfLines={2} type="smallBold" style={styles.caption}>
        {caption}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  dialog: {
    ...Depth.floating,
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    padding: Spacing.three,
    maxWidth: 520,
    maxHeight: '86%',
    width: '100%',
  },
  content: { gap: Spacing.three },
  title: { color: '#173E32' },
  pair: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two },
  work: { flex: 1, gap: Spacing.one },
  caption: { color: '#17221D', textAlign: 'center' },
  connector: { color: '#A84732', fontSize: 22, fontWeight: '700' },
  connection: {
    backgroundColor: '#EDF3EC',
    borderRadius: 14,
    gap: Spacing.one,
    padding: Spacing.three,
  },
  category: { color: '#173E32' },
  detail: { color: '#17221D', fontSize: 18, fontWeight: '700', lineHeight: 24 },
  save: {
    alignItems: 'center',
    backgroundColor: '#173E32',
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 44,
  },
  saved: { backgroundColor: '#E6F1ED' },
  saveText: { color: '#FFFFFF' },
  savedText: { color: '#173E32' },
  notice: { gap: Spacing.two },
  retry: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  close: { alignItems: 'center', justifyContent: 'center', minHeight: 44, marginTop: Spacing.one },
  pressed: { opacity: 0.75 },
});
