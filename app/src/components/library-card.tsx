import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import { Dimensions, Modal, Pressable, View } from 'react-native';
import Svg, { Circle, Path, Polygon } from 'react-native-svg';
import { CompactWorkSummary } from '@/components/compact-work-summary';
import { BookPosterCover } from '@/components/book-poster-cover';
import { ComparisonBalanceIcon } from '@/components/comparison-balance-icon';
import { ThemedText } from '@/components/themed-text';
import type { BookCandidate, LibraryBook, Recommendation } from '@/data/library-data';
import type {
  CommonThreadMode,
  WallRecommendationDetail,
} from '@/lib/supabase';
import { useLibraryData } from '@/providers/app-data-provider';
import { ARTWORK_PREVIEW_WIDTH, recommendationColors, styles } from './library-styles';
import { AdaptationComparisonDialog, PremiseDialog } from './premise-dialog';
import { CommonThreadDialog } from './common-thread-dialog';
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
  candidate,
  showRemove = true,
  wallMode = false,
  recommendationDetails = [],
  recommendationDetailsLoading = false,
  recommendationDetailsError,
  guestAlias,
  onRecommendationChange,
}: {
  book?: LibraryBook;
  onClose: () => void;
  candidate?: BookCandidate;
  showRemove?: boolean;
  wallMode?: boolean;
  recommendationDetails?: WallRecommendationDetail[];
  recommendationDetailsLoading?: boolean;
  recommendationDetailsError?: string | null;
  guestAlias?: string | null;
  onRecommendationChange?: (recommendation: Recommendation | null) => void;
}) {
  const { removeBook, saveBook, updateRecommendation, pendingUpdateIsbns } = useLibraryData();
  const pendingUpdate = Boolean(book && pendingUpdateIsbns.includes(book.isbn13));
  const [removeConfirmationOpen, setRemoveConfirmationOpen] = useState(false);
  return (
    <>
      <Modal animationType="fade" transparent onRequestClose={onClose} visible={Boolean(book)}>
        {book ? (
          <View style={styles.recommendationBackdrop}>
            <View accessibilityViewIsModal style={styles.recommendationDialog}>
              <ThemedText style={styles.recommendationTitle}>Which would you recommend?</ThemedText>
              {wallMode ? (
                <View style={styles.recommendationSummary}>
                  {recommendationDetailsLoading ? (
                    <ThemedText type="small" style={styles.centered}>
                      Loading recommendations…
                    </ThemedText>
                  ) : recommendationDetailsError ? (
                    <ThemedText accessibilityRole="alert" type="small" style={styles.centered}>
                      {recommendationDetailsError}
                    </ThemedText>
                  ) : recommendationDetails.length === 0 ? (
                    <ThemedText type="small" style={styles.centered}>
                      No recommendations yet.
                    </ThemedText>
                  ) : (
                    (['BOOK', 'MOVIE', 'BOTH'] as const).map((option) => {
                      const entries = recommendationDetails.filter(
                        (detail) => detail.recommendation === option
                      );
                      if (!entries.length) return null;
                      return (
                        <View key={option} style={styles.recommendationGroup}>
                          <ThemedText type="smallBold" style={styles.recommendationGroupTitle}>
                            {{ BOOK: 'Book', MOVIE: 'Movie', BOTH: 'Both' }[option]} ·{' '}
                            {entries.length}
                          </ThemedText>
                          {entries.map((entry, index) => (
                            <ThemedText
                              key={`${option}-${entry.alias ?? 'guest'}-${index}`}
                              type="small"
                              style={styles.recommendationAlias}>
                              {entry.isCurrentUser
                                ? 'You'
                                : entry.alias?.trim() || 'Anonymous reader'}
                            </ThemedText>
                          ))}
                        </View>
                      );
                    })
                  )}
                </View>
              ) : null}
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
                      accessibilityState={{
                        disabled,
                        selected: book.recommendation === option,
                      }}
                      disabled={disabled}
                      onPress={() => {
                        if (wallMode) {
                          if (book.recommendation && candidate) {
                            updateRecommendation(book.isbn13, option, guestAlias ?? undefined);
                          } else if (candidate) {
                            saveBook(candidate, option, guestAlias ?? undefined);
                          }
                        } else if (showRemove) {
                          updateRecommendation(book.isbn13, option);
                        } else if (candidate) {
                          saveBook(candidate, option);
                        }
                        onRecommendationChange?.(option);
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
                  if (wallMode) {
                    if (book.recommendation) updateRecommendation(book.isbn13, null);
                  } else if (showRemove) {
                    updateRecommendation(book.isbn13, null);
                  }
                  onRecommendationChange?.(null);
                  onClose();
                }}
                style={[styles.dialogTextButton, pendingUpdate && styles.disabledControl]}>
                <ThemedText style={styles.dialogSecondaryText}>Clear recommendation</ThemedText>
              </Pressable>
              {showRemove ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${book.title} from library`}
                  accessibilityState={{ disabled: pendingUpdate }}
                  disabled={pendingUpdate}
                  onPress={() => setRemoveConfirmationOpen(true)}
                  style={[styles.dialogTextButton, pendingUpdate && styles.disabledControl]}>
                  <ThemedText style={styles.removeText}>Remove from library</ThemedText>
                </Pressable>
              ) : null}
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
      <LibraryRemovalDialog
        book={book}
        onCancel={() => setRemoveConfirmationOpen(false)}
        onConfirm={() => {
          if (!book) return;
          removeBook(book.isbn13);
          setRemoveConfirmationOpen(false);
          onClose();
        }}
        visible={Boolean(book && removeConfirmationOpen)}
      />
    </>
  );
}

export function LibraryRemovalDialog({
  book,
  onCancel,
  onConfirm,
  visible,
}: {
  book?: Pick<LibraryBook, 'title'>;
  onCancel: () => void;
  onConfirm: () => void;
  visible: boolean;
}) {
  return (
    <Modal animationType="fade" onRequestClose={onCancel} transparent visible={visible}>
      {book ? (
        <View style={styles.recommendationBackdrop}>
          <View accessibilityViewIsModal style={styles.wallShareDialog}>
            <ThemedText type="subtitle" style={styles.recommendationTitle}>
              Remove from library?
            </ThemedText>
            <ThemedText type="small" style={styles.wallShareText}>
              Remove “{book.title}” from your shelf? You can add it again later.
            </ThemedText>
            <View style={styles.wallShareActions}>
              <Pressable
                accessibilityLabel="Cancel Library removal"
                accessibilityRole="button"
                onPress={onCancel}
                style={({ pressed }) => [styles.wallShareCancel, pressed && styles.pressed]}>
                <ThemedText type="smallBold">Cancel</ThemedText>
              </Pressable>
              <Pressable
                accessibilityLabel="Confirm Library removal"
                accessibilityRole="button"
                onPress={onConfirm}
                style={({ pressed }) => [styles.libraryRemoveConfirm, pressed && styles.pressed]}>
                <ThemedText type="smallBold" style={styles.wallShareConfirmText}>
                  Remove
                </ThemedText>
              </Pressable>
            </View>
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
  directPremiseAction = false,
  layout = 'list',
  listOverflow = false,
  listMenuOpen = false,
  onListMenuOpenChange,
  enableArtworkPreview = false,
  commonThread = false,
  onCommonThread,
  onShare,
}: {
  book: Pick<
    LibraryBook,
    'title' | 'movieTitle' | 'movieYear' | 'moviePosterPath' | 'recommendation'
  > &
    Pick<
      Partial<LibraryBook>,
      | 'isbn13'
      | 'author'
      | 'publicationYear'
      | 'storyPremise'
      | 'adaptationComparison'
      | 'bookCoverUrl'
      | 'bookCoverPublisher'
      | 'director'
      | 'coverTheme'
      | 'genre'
    >;
  onRecommend?: () => void;
  recommendationHint?: string;
  onPractice?: () => void;
  onSummaryPress?: () => boolean | void;
  onSummaryLongPress?: React.ComponentProps<typeof Pressable>['onLongPress'];
  onSummaryPressOut?: React.ComponentProps<typeof Pressable>['onPressOut'];
  leadingAction?: React.ReactNode;
  premiseAvailable?: boolean;
  directPremiseAction?: boolean;
  layout?: 'list' | 'grid';
  listOverflow?: boolean;
  listMenuOpen?: boolean;
  onListMenuOpenChange?: (open: boolean) => void;
  enableArtworkPreview?: boolean;
  commonThread?: boolean;
  onCommonThread?: (initialMode: CommonThreadMode) => void;
  onShare?: () => void;
}) {
  const [premiseOpen, setPremiseOpen] = useState(false);
  const [commonThreadOpen, setCommonThreadOpen] = useState(false);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [artworkPreviewOpen, setArtworkPreviewOpen] = useState(false);
  const [showBookCover, setShowBookCover] = useState(false);
  const [internalMenuOpen, setInternalMenuOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<{ left: number; top: number } | null>(null);
  const menuButtonRef = useRef<React.ComponentRef<typeof View>>(null);
  const canViewPremise = premiseAvailable ?? Boolean(book.storyPremise?.trim());
  const canViewComparison = Boolean(book.adaptationComparison) || Boolean(premiseAvailable);
  const canPreviewArtwork = Boolean(book.moviePosterPath || book.bookCoverUrl);
  const previewShowsBook = Boolean(book.bookCoverUrl && (showBookCover || !book.moviePosterPath));
  const actionIconColor = book.recommendation
    ? recommendationColors[book.recommendation]
    : '#858783';
  const showCommonThread = commonThread && Boolean(book.isbn13);
  const actionMenuOpen = onListMenuOpenChange ? listMenuOpen : internalMenuOpen;
  const setActionMenuOpen = (open: boolean) => {
    if (onListMenuOpenChange) onListMenuOpenChange(open);
    else setInternalMenuOpen(open);
  };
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
    if (actionMenuOpen) {
      setActionMenuOpen(false);
      return;
    }
    const window = Dimensions.get('window');
    setMenuAnchor({
      left: Math.max(Spacing.three, window.width - 192),
      top: 96,
    });
    menuButtonRef.current?.measureInWindow((x, y, width, height) => {
      const menuWidth = 176;
      const menuHeight = (3 + Number(showCommonThread) + Number(Boolean(onShare))) * 46;
      setMenuAnchor({
        left: Math.max(
          Spacing.three,
          Math.min(window.width - menuWidth - Spacing.three, x + width - menuWidth)
        ),
        top:
          y + height + menuHeight <= window.height - BottomTabInset
            ? y + height + Spacing.one
            : Math.max(Spacing.three, y - menuHeight - Spacing.one),
      });
    });
    setActionMenuOpen(true);
  };
  const recommendationButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Recommendation for ${book.title}: ${book.recommendation?.toLowerCase() ?? 'unrated'}`}
      accessibilityHint={
        recommendationHint ??
        (onRecommend ? 'Choose a recommendation' : 'Save this book before recommending it')
      }
      accessibilityState={{ disabled: !onRecommend }}
      disabled={!onRecommend}
      hitSlop={layout === 'grid' ? 8 : undefined}
      onPress={() => {
        setActionMenuOpen(false);
        void Haptics.selectionAsync().catch((error) =>
          console.warn('Unable to provide recommendation haptic feedback', error)
        );
        onRecommend?.();
      }}
      style={({ pressed }) => [
        styles.recommendationHeart,
        layout === 'grid' && styles.libraryGridActionButton,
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
  );
  const moreButton =
    !directPremiseAction && (layout === 'grid' || listOverflow) ? (
      <Pressable
        ref={menuButtonRef}
        accessibilityRole="button"
        accessibilityLabel={`More actions for ${book.title}`}
        accessibilityHint={`Open Premise, Play, and Which first?${showCommonThread ? ', Threads' : ''}${onShare ? ', and Share to Wall' : ''} actions`}
        accessibilityState={{ expanded: actionMenuOpen }}
        hitSlop={layout === 'grid' ? 8 : 4}
        onPress={() => {
          void Haptics.selectionAsync().catch((error) =>
            console.warn('Unable to provide Library menu haptic feedback', error)
          );
          toggleActionMenu();
        }}
        style={({ pressed }) => [
          styles.libraryMore,
          layout === 'grid' && styles.libraryGridActionButton,
          pressed && styles.pressed,
        ]}>
        <LibraryIcon name="more" color="#173E32" size={22} />
      </Pressable>
    ) : null;
  const premiseButton = directPremiseAction ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Premise for ${book.title}`}
      accessibilityState={{ disabled: !canViewPremise }}
      disabled={!canViewPremise}
      onPress={openPremise}
      style={({ pressed }) => [
        styles.libraryMore,
        styles.findPremiseActionSpacing,
        !canViewPremise && styles.disabledControl,
        pressed && canViewPremise && styles.pressed,
      ]}>
      <LibraryIcon name="book" color="#173E32" size={22} />
    </Pressable>
  ) : null;
  return (
    <>
      <View style={[layout === 'grid' ? styles.libraryGridCard : styles.bookCard]}>
        <Pressable
          accessibilityLabel={
            book.moviePosterPath && book.bookCoverUrl
              ? `${showBookCover ? 'Show movie poster' : 'Show book cover'} for ${book.title}`
              : book.title
          }
          accessibilityHint={
            onSummaryLongPress
              ? 'Long press and drag to reorder this card'
              : enableArtworkPreview
                ? book.moviePosterPath && book.bookCoverUrl
                  ? 'Tap to rotate the artwork, or long press to enlarge it'
                  : 'Long press to enlarge the artwork'
                : book.moviePosterPath && book.bookCoverUrl
                  ? 'Tap to rotate between the movie poster and book cover'
                  : undefined
          }
          accessibilityRole="button"
          accessibilityState={{
            disabled:
              !onSummaryLongPress &&
              (enableArtworkPreview
                ? !canPreviewArtwork
                : !book.moviePosterPath || !book.bookCoverUrl),
          }}
          disabled={
            !onSummaryLongPress &&
            (enableArtworkPreview
              ? !canPreviewArtwork
              : !book.moviePosterPath || !book.bookCoverUrl)
          }
          onPress={() => {
            if (onSummaryPress?.() === false) return;
            setActionMenuOpen(false);
            if (book.moviePosterPath && book.bookCoverUrl) {
              void Haptics.selectionAsync().catch((error) =>
                console.warn('Unable to provide cover rotation haptic feedback', error)
              );
              setShowBookCover((visible) => !visible);
            }
          }}
          onLongPress={
            enableArtworkPreview
              ? () => {
                  void Haptics.selectionAsync().catch((error) =>
                    console.warn('Unable to provide artwork preview haptic feedback', error)
                  );
                  setActionMenuOpen(false);
                  setArtworkPreviewOpen(true);
                }
              : onSummaryLongPress
          }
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
              bookCoverUrl={book.bookCoverUrl}
              bookCoverPublisher={book.bookCoverPublisher}
              showBookCover={showBookCover}
              interactive={false}
              width="100%"
              fallbackVariant="compact"
              actionBandAttached
            />
          ) : (
            <CompactWorkSummary
              title={book.title}
              moviePosterPath={book.moviePosterPath}
              bookCoverUrl={book.bookCoverUrl}
              bookCoverPublisher={book.bookCoverPublisher}
              movieTitle={book.movieTitle}
              movieYear={book.movieYear}
              showBookCover={showBookCover}
            />
          )}
        </Pressable>
        {layout === 'grid' ? (
          <View
            testID={`library-grid-action-band-${book.isbn13 ?? book.title}`}
            style={styles.libraryGridActionBand}>
            {directPremiseAction ? premiseButton : recommendationButton}
            {directPremiseAction ? leadingAction : (premiseButton ?? moreButton)}
          </View>
        ) : (
          <View style={styles.libraryCardActions}>
            {directPremiseAction
              ? premiseButton
              : !listOverflow
                ? (leadingAction ?? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Practice ${book.title}`}
                      accessibilityHint={
                        onPractice
                          ? 'Play this adaptation'
                          : 'Practice is unavailable for this book'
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
                        !onPractice && styles.disabledControl,
                        pressed && styles.pressed,
                      ]}>
                      <LibraryIcon name="play" color={actionIconColor} size={22} />
                    </Pressable>
                  ))
                : null}
            {directPremiseAction ? leadingAction : recommendationButton}
            {!directPremiseAction ? (premiseButton ?? moreButton) : null}
          </View>
        )}
        {!directPremiseAction &&
        (layout === 'grid' || listOverflow) &&
        actionMenuOpen &&
        menuAnchor ? (
          <Modal
            animationType="fade"
            transparent
            visible
            onRequestClose={() => setActionMenuOpen(false)}>
            <View style={styles.libraryActionMenuOverlay}>
              <Pressable
                accessibilityLabel={`Close actions for ${book.title}`}
                onPress={() => setActionMenuOpen(false)}
                style={styles.libraryActionMenuBackdrop}
              />
              <View
                accessibilityLabel={`Actions for ${book.title}`}
                style={[styles.libraryActionMenu, menuAnchor]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Premise for ${book.title}`}
                  accessibilityState={{ disabled: !canViewPremise }}
                  disabled={!canViewPremise}
                  onPress={() => {
                    setActionMenuOpen(false);
                    openPremise();
                  }}
                  style={({ pressed }) => [
                    styles.libraryActionMenuRow,
                    !canViewPremise && styles.disabledControl,
                    pressed && styles.pressed,
                  ]}>
                  <LibraryIcon name="book" color={actionIconColor} size={20} />
                  <ThemedText type="smallBold" style={styles.libraryActionMenuText}>
                    Premise
                  </ThemedText>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Play ${book.title}`}
                  accessibilityState={{ disabled: !onPractice }}
                  disabled={!onPractice}
                  onPress={() => {
                    setActionMenuOpen(false);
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
                  accessibilityLabel={`Which first? ${book.title}`}
                  accessibilityState={{ disabled: !canViewComparison }}
                  disabled={!canViewComparison}
                  onPress={() => {
                    setActionMenuOpen(false);
                    openComparison();
                  }}
                  style={({ pressed }) => [
                    styles.libraryActionMenuRow,
                    !showCommonThread && !onShare && styles.libraryActionMenuLastRow,
                    !canViewComparison && styles.disabledControl,
                    pressed && styles.pressed,
                  ]}>
                  <View testID="which-first-balance-icon">
                    <ComparisonBalanceIcon color={actionIconColor} size={20} />
                  </View>
                  <ThemedText type="smallBold" style={styles.libraryActionMenuText}>
                    Which first?
                  </ThemedText>
                </Pressable>
                {showCommonThread ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Threads for ${book.title}`}
                    onPress={() => {
                      setActionMenuOpen(false);
                      void Haptics.selectionAsync().catch((error) =>
                        console.warn('Unable to provide Common Thread haptic feedback', error)
                      );
                      if (onCommonThread) onCommonThread(previewShowsBook ? 'BOOK' : 'MOVIE');
                      else setCommonThreadOpen(true);
                    }}
                    style={({ pressed }) => [
                      styles.libraryActionMenuRow,
                      !onShare && styles.libraryActionMenuLastRow,
                      pressed && styles.pressed,
                    ]}>
                    <LibraryIcon name="thread" color={actionIconColor} size={20} />
                    <ThemedText type="smallBold" style={styles.libraryActionMenuText}>
                      Threads
                    </ThemedText>
                  </Pressable>
                ) : null}
                {onShare ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Share ${book.title} to Wall`}
                    onPress={() => {
                      setActionMenuOpen(false);
                      void Haptics.selectionAsync().catch((error) =>
                        console.warn('Unable to provide Wall share haptic feedback', error)
                      );
                      onShare();
                    }}
                    style={({ pressed }) => [
                      styles.libraryActionMenuRow,
                      styles.libraryActionMenuLastRow,
                      pressed && styles.pressed,
                    ]}>
                    <LibraryIcon name="share" color={actionIconColor} size={20} />
                    <ThemedText type="smallBold" style={styles.libraryActionMenuText}>
                      Share to Wall
                    </ThemedText>
                  </Pressable>
                ) : null}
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
      {!onCommonThread && commonThreadOpen && book.isbn13 ? (
        <CommonThreadDialog
          book={book}
          isbn13={book.isbn13}
          initialMode={previewShowsBook ? 'BOOK' : 'MOVIE'}
          onClose={() => setCommonThreadOpen(false)}
        />
      ) : null}
      {comparisonOpen ? (
        <AdaptationComparisonDialog
          title={book.title}
          movieTitle={book.movieTitle}
          moviePosterPath={book.moviePosterPath}
          bookCoverUrl={book.bookCoverUrl}
          isbn13={book.isbn13}
          comparison={book.adaptationComparison}
          visible
          onClose={() => setComparisonOpen(false)}
        />
      ) : null}
      <Modal
        animationType="fade"
        transparent
        visible={artworkPreviewOpen}
        onRequestClose={() => setArtworkPreviewOpen(false)}>
        {artworkPreviewOpen ? (
          <Pressable
            accessibilityLabel={`Close artwork preview for ${book.title}`}
            accessibilityRole="button"
            onPress={() => setArtworkPreviewOpen(false)}
            style={styles.libraryArtworkPreviewBackdrop}>
            <View
              accessibilityLabel={`Artwork preview for ${book.title}`}
              accessibilityViewIsModal
              testID={`artwork-preview-${book.isbn13 ?? book.title}`}
              style={styles.libraryArtworkPreviewDialog}>
              <BookPosterCover
                title={book.title}
                moviePosterPath={book.moviePosterPath}
                movieTitle={book.movieTitle}
                bookCoverUrl={book.bookCoverUrl}
                bookCoverPublisher={book.bookCoverPublisher}
                showBookCover={showBookCover}
                onVisibleFaceChange={setShowBookCover}
                showAttribution
                width={ARTWORK_PREVIEW_WIDTH}
              />
              <View style={styles.libraryArtworkPreviewDetails}>
                <ThemedText type="smallBold" style={styles.libraryArtworkPreviewMedium}>
                  {previewShowsBook ? 'Book' : 'Movie'}
                </ThemedText>
                <ThemedText type="smallBold" style={styles.libraryArtworkPreviewTitle}>
                  {previewShowsBook ? book.title : (book.movieTitle ?? book.title)}
                </ThemedText>
                {previewShowsBook ? (
                  book.author || book.publicationYear ? (
                    <ThemedText type="small" style={styles.libraryArtworkPreviewMetadata}>
                      {[book.author, book.publicationYear].filter(Boolean).join(' · ')}
                    </ThemedText>
                  ) : null
                ) : book.director || book.movieYear ? (
                  <ThemedText type="small" style={styles.libraryArtworkPreviewMetadata}>
                    {[book.director, book.movieYear].filter(Boolean).join(' · ')}
                  </ThemedText>
                ) : null}
              </View>
              <Pressable
                accessibilityLabel={`Close enlarged artwork for ${book.title}`}
                accessibilityRole="button"
                onPress={() => setArtworkPreviewOpen(false)}
                style={styles.dialogClose}>
                <ThemedText type="smallBold" style={styles.dialogSecondaryText}>
                  Close
                </ThemedText>
              </Pressable>
            </View>
          </Pressable>
        ) : null}
      </Modal>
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

export function LibraryIcon({
  name,
  color,
  size = 20,
}: {
  name: 'book' | 'bookmark' | 'heart' | 'heart-outline' | 'more' | 'play' | 'share' | 'thread';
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
      ) : name === 'book' ? (
        <Path
          testID="premise-book-icon"
          d="M3.5 5.5c3-1.2 5.8-.7 8.5 1.5v13c-2.7-2.2-5.5-2.7-8.5-1.5ZM20.5 5.5c-3-1.2-5.8-.7-8.5 1.5v13c2.7-2.2 5.5-2.7 8.5-1.5Z"
          fill="none"
          stroke={color}
          strokeWidth={1.7}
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
      ) : name === 'thread' ? (
        <>
          <Circle cx={8.5} cy={12} r={5} fill="none" stroke={color} strokeWidth={1.8} />
          <Circle cx={15.5} cy={12} r={5} fill="none" stroke={color} strokeWidth={1.8} />
        </>
      ) : name === 'more' ? (
        <>
          <Circle cx={12} cy={5} r={1.7} fill={color} />
          <Circle cx={12} cy={12} r={1.7} fill={color} />
          <Circle cx={12} cy={19} r={1.7} fill={color} />
        </>
      ) : name === 'share' ? (
        <>
          <Circle cx={5} cy={12} r={2.2} fill="none" stroke={color} strokeWidth={1.8} />
          <Circle cx={18} cy={5} r={2.2} fill="none" stroke={color} strokeWidth={1.8} />
          <Circle cx={18} cy={19} r={2.2} fill="none" stroke={color} strokeWidth={1.8} />
          <Path d="m7 11 9-5M7 13l9 5" fill="none" stroke={color} strokeWidth={1.8} />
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
