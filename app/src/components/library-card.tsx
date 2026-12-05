import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import { Alert, Dimensions, Modal, Pressable, View } from 'react-native';
import Svg, { Circle, Path, Polygon } from 'react-native-svg';
import { CompactWorkSummary } from '@/components/compact-work-summary';
import { BookPosterCover } from '@/components/book-poster-cover';
import { ThemedText } from '@/components/themed-text';
import type { LibraryBook, Recommendation } from '@/data/library-data';
import { useLibraryData } from '@/providers/app-data-provider';
import { recommendationColors, styles } from './library-styles';
import { AdaptationComparisonDialog, PremiseDialog } from './premise-dialog';
import { BottomTabInset, Spacing } from '@/constants/theme';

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
  recommendationHint,
  onPractice,
  onSummaryPress,
  onSummaryLongPress,
  onSummaryPressOut,
  leadingAction,
  premiseAvailable,
  layout = 'list',
  listOverflow = false,
  listMenuOpen = false,
  onListMenuOpenChange,
}: {
  book: Pick<
    LibraryBook,
    'title' | 'movieTitle' | 'movieYear' | 'moviePosterPath' | 'recommendation'
  > &
    Pick<Partial<LibraryBook>, 'isbn13' | 'storyPremise' | 'adaptationComparison'>;
  onRecommend?: () => void;
  recommendationHint?: string;
  onPractice?: () => void;
  onSummaryPress?: () => boolean | void;
  onSummaryLongPress?: React.ComponentProps<typeof Pressable>['onLongPress'];
  onSummaryPressOut?: React.ComponentProps<typeof Pressable>['onPressOut'];
  leadingAction?: React.ReactNode;
  premiseAvailable?: boolean;
  layout?: 'list' | 'grid';
  listOverflow?: boolean;
  listMenuOpen?: boolean;
  onListMenuOpenChange?: (open: boolean) => void;
}) {
  const [premiseOpen, setPremiseOpen] = useState(false);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<{ left: number; top: number } | null>(null);
  const menuButtonRef = useRef<React.ComponentRef<typeof View>>(null);
  const canViewPremise = premiseAvailable ?? Boolean(book.storyPremise?.trim());
  const canViewComparison =
    Boolean(book.adaptationComparison) || Boolean(premiseAvailable);
  const actionIconColor = book.recommendation
    ? recommendationColors[book.recommendation]
    : '#858783';
  const openPremise = () => {
    if (!canViewPremise) return;
    void Haptics.selectionAsync().catch((error) =>
      console.warn('Unable to provide premise haptic feedback', error)
    );
    setPremiseOpen(true);
  };
  const openComparison = () => {
    if (!canViewComparison) return;
    void Haptics.selectionAsync().catch((error) =>
      console.warn('Unable to provide comparison haptic feedback', error)
    );
    setComparisonOpen(true);
  };
  const toggleActionMenu = () => {
    if (listMenuOpen) {
      onListMenuOpenChange?.(false);
      return;
    }
    const window = Dimensions.get('window');
    setMenuAnchor({
      left: Math.max(Spacing.three, window.width - 192),
      top: 96,
    });
    menuButtonRef.current?.measureInWindow((x, y, width, height) => {
      const menuWidth = 176;
      const menuHeight = 96;
      setMenuAnchor({
        left: Math.max(Spacing.three, Math.min(window.width - menuWidth - Spacing.three, x + width - menuWidth)),
        top:
          y + height + menuHeight <= window.height - BottomTabInset
            ? y + height + Spacing.one
            : Math.max(Spacing.three, y - menuHeight - Spacing.one),
      });
    });
    onListMenuOpenChange?.(true);
  };
  return (
    <>
      <View
        style={[
          layout === 'grid' ? styles.libraryGridCard : styles.bookCard,
        ]}>
        <Pressable
          accessibilityLabel={`View premise for ${book.title}`}
          accessibilityHint={
            onSummaryLongPress
              ? 'Long press and drag to reorder this card'
              : canViewPremise
                ? 'Compare the book and movie'
                : 'Comparison is not available yet'
          }
          accessibilityRole="button"
          accessibilityState={{ disabled: !canViewPremise && !onSummaryLongPress }}
          disabled={!canViewPremise && !onSummaryLongPress}
          onPress={() => {
            if (onSummaryPress?.() === false) return;
            if (listOverflow) onListMenuOpenChange?.(false);
            openPremise();
          }}
          onLongPress={onSummaryLongPress}
          onPressOut={onSummaryPressOut}
          style={({ pressed }) => [
            layout === 'grid' ? styles.libraryGridPoster : styles.libraryCardSummary,
            pressed && styles.pressed,
          ]}>
          {layout === 'grid' ? (
            <BookPosterCover
              title={book.title}
              moviePosterPath={book.moviePosterPath}
              movieTitle={book.movieTitle}
              width="100%"
              fallbackVariant="compact"
            />
          ) : (
            <CompactWorkSummary
              title={book.title}
              moviePosterPath={book.moviePosterPath}
              movieTitle={book.movieTitle}
              movieYear={book.movieYear}
            />
          )}
        </Pressable>
        <View style={[styles.libraryCardActions, layout === 'grid' && styles.libraryGridActions]}>
          {layout === 'grid' || !listOverflow ? (
            leadingAction ?? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Practice ${book.title}`}
              accessibilityHint={
                onPractice ? 'Play this adaptation' : 'Practice is unavailable for this book'
              }
              accessibilityState={{ disabled: !onPractice }}
              disabled={!onPractice}
              onPress={() => {
                void Haptics.selectionAsync().catch((error) =>
                  console.warn('Unable to provide practice haptic feedback', error)
                );
                onPractice?.();
              }}
              style={({ pressed }) => [
                styles.libraryPlay,
                layout === 'grid' && styles.libraryGridAction,
                !onPractice && styles.disabledControl,
                pressed && styles.pressed,
              ]}>
              <LibraryIcon name="play" color={actionIconColor} size={22} />
            </Pressable>
            )
          ) : null}
          {layout === 'grid' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Read or Watch ${book.title}`}
              accessibilityHint={
                canViewComparison
                  ? 'Open the book and movie comparison'
                  : 'Comparison is unavailable for this book'
              }
              accessibilityState={{ disabled: !canViewComparison }}
              disabled={!canViewComparison}
              hitSlop={4}
              onPress={openComparison}
              style={({ pressed }) => [
                styles.libraryCompare,
                styles.libraryGridAction,
                !canViewComparison && styles.disabledControl,
                pressed && styles.pressed,
              ]}>
              <LibraryIcon name="bookmark" color={actionIconColor} size={22} />
            </Pressable>
          ) : null}
          <Pressable
            ref={menuButtonRef}
            accessibilityRole="button"
            accessibilityLabel={`Recommendation for ${book.title}: ${book.recommendation?.toLowerCase() ?? 'unrated'}`}
            accessibilityHint={
              recommendationHint ??
              (onRecommend ? 'Choose a recommendation' : 'Save this book before recommending it')
            }
            accessibilityState={{ disabled: !onRecommend }}
            disabled={!onRecommend}
            onPress={() => {
              if (listOverflow) onListMenuOpenChange?.(false);
              void Haptics.selectionAsync().catch((error) =>
                console.warn('Unable to provide recommendation haptic feedback', error)
              );
              onRecommend?.();
            }}
            style={({ pressed }) => [
              styles.recommendationHeart,
              layout === 'grid' && styles.libraryGridAction,
              !onRecommend && styles.disabledControl,
              pressed && styles.pressed,
            ]}>
            <View style={listOverflow && styles.libraryListHeartIcon}>
              <LibraryIcon
                name={book.recommendation ? 'heart' : 'heart-outline'}
                color={book.recommendation ? recommendationColors[book.recommendation] : '#858783'}
                size={22}
              />
            </View>
          </Pressable>
          {layout === 'list' && listOverflow ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`More actions for ${book.title}`}
              accessibilityHint="Open Play and Read or Watch actions"
              accessibilityState={{ expanded: listMenuOpen }}
              hitSlop={4}
              onPress={() => {
                void Haptics.selectionAsync().catch((error) =>
                  console.warn('Unable to provide Library menu haptic feedback', error)
                );
                toggleActionMenu();
              }}
              style={({ pressed }) => [
                styles.libraryMore,
                pressed && styles.pressed,
              ]}>
              <LibraryIcon name="more" color="#173E32" size={22} />
            </Pressable>
          ) : null}
        </View>
        {layout === 'list' && listOverflow && listMenuOpen && menuAnchor ? (
          <Modal
            animationType="fade"
            transparent
            visible
            onRequestClose={() => onListMenuOpenChange?.(false)}>
            <View style={styles.libraryActionMenuOverlay}>
              <Pressable
                accessibilityLabel={`Close actions for ${book.title}`}
                onPress={() => onListMenuOpenChange?.(false)}
                style={styles.libraryActionMenuBackdrop}
              />
              <View
                accessibilityLabel={`Actions for ${book.title}`}
                style={[styles.libraryActionMenu, menuAnchor]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Play ${book.title}`}
              accessibilityState={{ disabled: !onPractice }}
              disabled={!onPractice}
              onPress={() => {
                onListMenuOpenChange?.(false);
                void Haptics.selectionAsync().catch((error) =>
                  console.warn('Unable to provide practice haptic feedback', error)
                );
                onPractice?.();
              }}
              style={({ pressed }) => [
                styles.libraryActionMenuRow,
                !onPractice && styles.disabledControl,
                pressed && styles.pressed,
              ]}>
              <LibraryIcon name="play" color={actionIconColor} size={20} />
              <ThemedText type="smallBold" style={styles.libraryActionMenuText}>
                Play
              </ThemedText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Read or Watch ${book.title}`}
              accessibilityState={{ disabled: !canViewComparison }}
              disabled={!canViewComparison}
              onPress={() => {
                onListMenuOpenChange?.(false);
                openComparison();
              }}
              style={({ pressed }) => [
                styles.libraryActionMenuRow,
                styles.libraryActionMenuLastRow,
                !canViewComparison && styles.disabledControl,
                pressed && styles.pressed,
              ]}>
              <LibraryIcon name="bookmark" color={actionIconColor} size={20} />
              <ThemedText type="smallBold" style={styles.libraryActionMenuText}>
                Read or Watch
              </ThemedText>
            </Pressable>
              </View>
            </View>
          </Modal>
        ) : null}
      </View>
      {premiseOpen ? (
        <PremiseDialog
          title={book.title}
          isbn13={book.isbn13}
          text={book.storyPremise}
          visible
          onClose={() => setPremiseOpen(false)}
        />
      ) : null}
      {comparisonOpen ? (
        <AdaptationComparisonDialog
          title={book.title}
          movieTitle={book.movieTitle}
          isbn13={book.isbn13}
          comparison={book.adaptationComparison}
          visible
          onClose={() => setComparisonOpen(false)}
        />
      ) : null}
    </>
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
  name: 'bookmark' | 'heart' | 'heart-outline' | 'more' | 'play';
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
      ) : name === 'bookmark' ? (
        <Path
          d="M6.5 3.5h11v17l-5.5-4-5.5 4Z"
          fill="none"
          stroke={color}
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
      ) : name === 'more' ? (
        <>
          <Circle cx={12} cy={5} r={1.7} fill={color} />
          <Circle cx={12} cy={12} r={1.7} fill={color} />
          <Circle cx={12} cy={19} r={1.7} fill={color} />
        </>
      ) : (
        <Polygon
          points="6,3 21,12 6,21"
          fill="none"
          stroke={color}
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
      )}
    </Svg>
  );
}
