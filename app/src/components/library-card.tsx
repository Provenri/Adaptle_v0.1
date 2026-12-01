import { Alert, Modal, Pressable, View } from 'react-native';
import Svg, { Path, Polygon } from 'react-native-svg';
import { CompactWorkSummary } from '@/components/compact-work-summary';
import { ThemedText } from '@/components/themed-text';
import type { LibraryBook, Recommendation } from '@/data/library-data';
import { useLibraryData } from '@/providers/app-data-provider';
import { recommendationColors, styles } from './library-styles';

export function LibrarySyncNotice() {
  const { books, libraryError, pendingUpdateBooks, retrySync, cancelPendingUpdate } =
    useLibraryData();
  if (!libraryError && pendingUpdateBooks.length === 0) return null;
  return (
    <View style={styles.syncError}>
      <ThemedText type="small" accessibilityRole="alert" style={styles.errorText}>
        {libraryError ?? 'Book updates are waiting to sync.'}
      </ThemedText>
      {pendingUpdateBooks.length ? (
        <>
          <Pressable accessibilityRole="button" onPress={retrySync} style={styles.dialogTextButton}>
            <ThemedText type="smallBold">Retry sync</ThemedText>
          </Pressable>
          {pendingUpdateBooks.map((isbn13) => (
            <Pressable
              accessibilityRole="button"
              key={isbn13}
              onPress={() => void cancelPendingUpdate(isbn13)}
              style={styles.dialogTextButton}>
              <ThemedText type="smallBold">
                Cancel update for {books.find((book) => book.isbn13 === isbn13)?.title ?? isbn13}
              </ThemedText>
            </Pressable>
          ))}
        </>
      ) : null}
    </View>
  );
}

export function RecommendationDialog({
  book,
  onClose,
}: {
  book?: LibraryBook;
  onClose: () => void;
}) {
  const { removeBook, updateRecommendation, pendingUpdateIsbns } = useLibraryData();
  const pendingUpdate = Boolean(book && pendingUpdateIsbns.includes(book.isbn13));
  return (
    <Modal animationType="fade" transparent onRequestClose={onClose} visible={Boolean(book)}>
      {book ? (
        <View style={styles.recommendationBackdrop}>
          <View accessibilityViewIsModal style={styles.recommendationDialog}>
            <ThemedText style={styles.recommendationTitle}>Which would you recommend?</ThemedText>
            {pendingUpdate ? (
              <ThemedText type="small" style={styles.centered}>
                Changes are unavailable until this update is synced or cancelled.
              </ThemedText>
            ) : null}
            <View style={styles.recommendationOptions}>
              {(['BOOK', 'MOVIE', 'BOTH'] as const).map((option) => {
                const disabled =
                  pendingUpdate || (option !== 'BOOK' && !book.movieTitle && !book.tmdbId);
                return (
                  <Pressable
                    key={option}
                    accessibilityRole="button"
                    accessibilityLabel={`Recommend ${option === 'BOTH' ? 'both book and movie' : option.toLowerCase()}`}
                    accessibilityState={{ disabled, selected: book.recommendation === option }}
                    disabled={disabled}
                    onPress={() => {
                      updateRecommendation(book.isbn13, option);
                      onClose();
                    }}
                    style={({ pressed }) => [
                      styles.recommendationOption,
                      recommendationColor(option),
                      book.recommendation === option && styles.recommendationOptionSelected,
                      disabled && styles.disabledControl,
                      pressed && styles.pressed,
                    ]}>
                    <LibraryIcon name="heart" color="#FFFFFF" />
                    <ThemedText style={styles.recommendationOptionText}>
                      {{ BOOK: 'Book', MOVIE: 'Movie', BOTH: 'Both' }[option]}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear recommendation"
              accessibilityState={{ disabled: pendingUpdate }}
              disabled={pendingUpdate}
              onPress={() => {
                updateRecommendation(book.isbn13, null);
                onClose();
              }}
              style={[styles.dialogTextButton, pendingUpdate && styles.disabledControl]}>
              <ThemedText style={styles.dialogSecondaryText}>Clear recommendation</ThemedText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove ${book.title} from library`}
              accessibilityState={{ disabled: pendingUpdate }}
              disabled={pendingUpdate}
              onPress={() =>
                Alert.alert(
                  'Remove from library?',
                  `Remove “${book.title}” from your shelf? You can add it again later.`,
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Remove',
                      style: 'destructive',
                      onPress: () => {
                        removeBook(book.isbn13);
                        onClose();
                      },
                    },
                  ]
                )
              }
              style={[styles.dialogTextButton, pendingUpdate && styles.disabledControl]}>
              <ThemedText style={styles.removeText}>Remove from library</ThemedText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close recommendation dialog"
              onPress={onClose}
              style={styles.dialogClose}>
              <ThemedText style={styles.dialogSecondaryText}>×</ThemedText>
            </Pressable>
          </View>
        </View>
      ) : null}
    </Modal>
  );
}

export function CompactBookCard({
  book,
  onRecommend,
  onPractice,
  onSummaryPress,
  onSummaryLongPress,
  onSummaryPressOut,
}: {
  book: Pick<
    LibraryBook,
    'title' | 'movieTitle' | 'movieYear' | 'moviePosterPath' | 'recommendation'
  >;
  onRecommend?: () => void;
  onPractice?: () => void;
  onSummaryPress?: () => void;
  onSummaryLongPress?: React.ComponentProps<typeof Pressable>['onLongPress'];
  onSummaryPressOut?: React.ComponentProps<typeof Pressable>['onPressOut'];
}) {
  return (
    <View style={styles.bookCard}>
      <Pressable
        accessibilityLabel={`Recommend ${book.title}`}
        accessibilityHint={
          onSummaryLongPress
            ? 'Long press and drag to reorder this card'
            : onSummaryPress
              ? 'Choose a recommendation'
              : 'Save this book before recommending it'
        }
        accessibilityRole="button"
        accessibilityState={{ disabled: !onSummaryPress }}
        disabled={!onSummaryPress}
        onPress={onSummaryPress}
        onLongPress={onSummaryLongPress}
        onPressOut={onSummaryPressOut}
        style={({ pressed }) => [styles.libraryCardSummary, pressed && styles.pressed]}>
        <CompactWorkSummary
          title={book.title}
          moviePosterPath={book.moviePosterPath}
          movieTitle={book.movieTitle}
          movieYear={book.movieYear}
        />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Practice ${book.title}`}
        accessibilityHint={
          onPractice ? 'Play this adaptation' : 'Practice is unavailable for this book'
        }
        accessibilityState={{ disabled: !onPractice }}
        disabled={!onPractice}
        onPress={onPractice}
        style={({ pressed }) => [
          styles.libraryPlay,
          !onPractice && styles.disabledControl,
          pressed && styles.pressed,
        ]}>
        <LibraryIcon name="play" color="#173E32" size={22} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Recommendation for ${book.title}: ${book.recommendation?.toLowerCase() ?? 'unrated'}`}
        accessibilityHint={
          onRecommend ? 'Choose a recommendation' : 'Save this book before recommending it'
        }
        accessibilityState={{ disabled: !onRecommend }}
        disabled={!onRecommend}
        onPress={onRecommend}
        style={({ pressed }) => [
          styles.recommendationHeart,
          !onRecommend && styles.disabledControl,
          pressed && styles.pressed,
        ]}>
        <LibraryIcon
          name={book.recommendation ? 'heart' : 'heart-outline'}
          color={book.recommendation ? recommendationColors[book.recommendation] : '#858783'}
          size={28}
        />
      </Pressable>
    </View>
  );
}

export function recommendationColor(recommendation: Recommendation) {
  return recommendation === 'BOOK'
    ? styles.recommendBook
    : recommendation === 'MOVIE'
      ? styles.recommendMovie
      : styles.recommendBoth;
}

function LibraryIcon({
  name,
  color,
  size = 20,
}: {
  name: 'heart' | 'heart-outline' | 'play';
  color: string;
  size?: number;
}) {
  return (
    <Svg aria-hidden width={size} height={size} viewBox="0 0 24 24">
      {name === 'heart' || name === 'heart-outline' ? (
        <Path
          testID="recommendation-heart"
          d="M12 20.5 3.8 12.7C-1 7.9 5.3 1.4 10 5.5L12 7.3l2-1.8c4.7-4.1 11 2.4 6.2 7.2Z"
          fill={name === 'heart' ? color : 'none'}
          stroke={color}
          strokeWidth={2}
          strokeLinejoin="round"
        />
      ) : (
        <Polygon points="6,3 21,12 6,21" fill={color} />
      )}
    </Svg>
  );
}
