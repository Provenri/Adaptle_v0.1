import { useState, type ReactNode } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { BookPosterCover } from '@/components/book-poster-cover';
import { LibraryActionIcon } from '@/components/library-action-icon';
import { ARTWORK_PREVIEW_WIDTH, styles as libraryStyles } from '@/components/library-styles';
import { OpenBookArchAppIcon } from '@/components/OpenBookArchAppIcon';
import { PageTransition } from '@/components/page-transition';
import { AdaptationComparisonDialog, PremiseDialog } from '@/components/premise-dialog';
import { ThemedText } from '@/components/themed-text';
import { useLibraryAdd } from '@/components/use-library-add';
import { BottomTabInset, Colors, Depth, MaxContentWidth, Spacing } from '@/constants/theme';
import {
  findExistingLibraryMatch,
  type BookCandidate,
  type LibraryBook,
} from '@/data/library-data';
import {
  wallWorkToCandidate,
  type WallPair,
  type WallSnippet,
  type WallSnippetType,
} from '@/data/wall-data';
import { useWallFeed } from '@/hooks/use-wall-feed';
import { useLibraryData } from '@/providers/app-data-provider';

export default function WallScreen() {
  const feedQuery = useWallFeed();
  const feed = feedQuery.data;
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const { books, pendingUpdateIsbns } = useLibraryData();
  const { addBook, confirmation } = useLibraryAdd();
  const library: WallLibrary = { books, pendingUpdateIsbns, onAdd: addBook };

  return (
    <PageTransition style={styles.root}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              colors={['#163C32']}
              onRefresh={() => {
                setPullRefreshing(true);
                void feedQuery.refetch().finally(() => setPullRefreshing(false));
              }}
              refreshing={pullRefreshing}
              tintColor="#163C32"
            />
          }
          showsVerticalScrollIndicator={false}
          testID="wall-scroll-view">
          <View style={styles.headingRow}>
            <View style={styles.brandRow}>
              <View style={styles.headerLogoSlot}>
                <OpenBookArchAppIcon size={48} />
              </View>
              <View style={styles.headingCopy}>
                <ThemedText numberOfLines={1} style={styles.headerTitle} type="subtitle">
                  Wall
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  New updates every 30 minutes
                </ThemedText>
              </View>
            </View>
          </View>

          <ThemedText
            type="small"
            themeColor="textSecondary"
            style={libraryStyles.libraryArtworkHelper}>
            Tap a card to flip the artwork. Long-press to enlarge.
          </ThemedText>

          {feedQuery.error && feed ? (
            <View style={styles.refreshMessage}>
              <ThemedText accessibilityRole="alert" type="small" themeColor="textSecondary">
                The Wall could not refresh. Showing the latest saved feed.
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                onPress={() => void feedQuery.refetch()}
                style={styles.retryLink}>
                <ThemedText type="smallBold" style={styles.retryText}>
                  Retry
                </ThemedText>
              </Pressable>
            </View>
          ) : null}

          {!feed && feedQuery.isPending ? (
            <WallStatus
              accessibilityLabel="Loading Wall"
              title="Loading the Wall"
              description="Finding the newest book-to-screen snippet…"
            />
          ) : null}

          {!feed && feedQuery.error ? (
            <WallStatus
              accessibilityLabel="Wall unavailable"
              title="The Wall is unavailable"
              description={
                feedQuery.error instanceof Error
                  ? feedQuery.error.message
                  : 'The latest adaptation snippets could not be loaded.'
              }
              onRetry={() => void feedQuery.refetch()}
            />
          ) : null}

          {feed && feed.pairs.length === 0 ? (
            <WallStatus
              accessibilityLabel="Wall has no snippets"
              title="No snippets yet"
              description="The first reviewed adaptation snippet has not been published."
              onRetry={() => void feedQuery.refetch()}
            />
          ) : null}

          {feed?.pairs.map((pair) => (
            <WallCard key={pair.book.isbn13} library={library} pair={pair} />
          ))}
        </ScrollView>
        {confirmation}
      </SafeAreaView>
    </PageTransition>
  );
}

export type WallLibrary = {
  books: LibraryBook[];
  pendingUpdateIsbns: string[];
  onAdd: (candidate: BookCandidate) => void;
};

function WallLibraryAction({
  compact,
  library,
  size,
  work,
}: {
  compact?: boolean;
  library: WallLibrary;
  size?: number;
  work: LibraryBook;
}) {
  const candidate = wallWorkToCandidate(work);
  const savedBook = findExistingLibraryMatch(library.books, candidate);
  const pendingUpdate =
    Boolean(savedBook && library.pendingUpdateIsbns.includes(savedBook.isbn13)) ||
    library.pendingUpdateIsbns.includes(candidate.isbn13);
  return (
    <LibraryActionIcon
      candidate={candidate}
      onPress={() => library.onAdd(candidate)}
      pendingUpdate={pendingUpdate}
      compact={compact}
      savedBook={savedBook}
      size={size}
    />
  );
}

export function WallCard({ library, pair }: { library?: WallLibrary; pair: WallPair }) {
  const [showBookCover, setShowBookCover] = useState(false);
  const [openPanel, setOpenPanel] = useState<
    'premise' | 'comparison' | 'threads' | 'artwork' | null
  >(null);
  const comparisons = pair.snippets.filter((snippet) => snippet.type !== 'COMMON_THREAD');
  const threads = pair.snippets.filter((snippet) => snippet.type === 'COMMON_THREAD');
  const close = () => setOpenPanel(null);

  return (
    <View style={styles.card} testID={`wall-card-${pair.book.isbn13}`}>
      <View style={styles.cardHeader}>
        <ThemedText numberOfLines={1} type="smallBold" style={styles.cardEyebrow}>
          {formatPublishedAt(pair.latestSnippetAt)}
        </ThemedText>
        <View style={styles.cardHeaderActions}>
          {library ? <WallLibraryAction compact library={library} work={pair.book} /> : null}
        </View>
      </View>

      <View style={styles.artworkButton}>
        <BookPosterCover
          aspectRatio={5 / 2}
          banner
          bookCoverPublisher={pair.book.bookCoverPublisher}
          bookCoverUrl={pair.book.bookCoverUrl}
          moviePosterPath={pair.book.moviePosterPath}
          movieTitle={pair.book.movieTitle}
          onLongPress={() => setOpenPanel('artwork')}
          onVisibleFaceChange={setShowBookCover}
          showBookCover={showBookCover}
          showAttribution={false}
          showFlipHint={false}
          title={pair.book.title}
          width="100%"
        />
      </View>

      <View style={styles.identity}>
        <ThemedText style={styles.identityLabel} type="smallBold">
          {showBookCover ? 'BOOK' : 'MOVIE'}
        </ThemedText>
        <ThemedText style={styles.identityTitle} type="subtitle">
          {showBookCover ? pair.book.title : pair.book.movieTitle}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
          {showBookCover
            ? `${pair.book.author} · ${pair.book.publicationYear}`
            : `${pair.book.director} · ${pair.book.movieYear}`}
        </ThemedText>
      </View>

      <View style={styles.actionBar}>
        <WallActionButton icon="premise" label="Premise" onPress={() => setOpenPanel('premise')} />
        <WallActionButton
          count={comparisons.length}
          icon="comparison"
          label="Comparison"
          onPress={() => setOpenPanel('comparison')}
        />
        <WallActionButton
          count={threads.length}
          icon="threads"
          label="Threads"
          onPress={() => setOpenPanel('threads')}
        />
      </View>

      <ArtworkPreview
        onClose={close}
        onFaceChange={setShowBookCover}
        showBookCover={showBookCover}
        testID={`wall-artwork-preview-${pair.book.isbn13}`}
        visible={openPanel === 'artwork'}
        work={pair.book}
      />
      <PremiseDialog
        isbn13={pair.book.isbn13}
        onClose={close}
        title={pair.book.title}
        visible={openPanel === 'premise'}
      />
      {openPanel === 'comparison' ? (
        <AdaptationComparisonDialog
          bookCoverUrl={pair.book.bookCoverUrl}
          comparison={publishedComparison(comparisons)}
          isbn13={pair.book.isbn13}
          moviePosterPath={pair.book.moviePosterPath}
          movieTitle={pair.book.movieTitle}
          onClose={close}
          title={pair.book.title}
          visible
        />
      ) : null}
      <WallSnippetsModal
        heading="Threads"
        onClose={close}
        visible={openPanel === 'threads'}
        work={pair.book}>
        {threads.map((snippet) => (
          <ThreadSnippet key={snippet.id} library={library} snippet={snippet} />
        ))}
      </WallSnippetsModal>
    </View>
  );
}

function WallActionButton({
  count,
  icon,
  label,
  onPress,
}: {
  count?: number;
  icon: 'premise' | 'comparison' | 'threads';
  label: string;
  onPress: () => void;
}) {
  const disabled = count === 0;
  const color = disabled ? '#A9B1AD' : '#163C32';
  return (
    <Pressable
      accessibilityLabel={count ? `${label}, ${count}` : label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.actionButton, pressed && !disabled && styles.actionPressed]}>
      <WallActionIcon color={color} name={icon} />
      {count ? (
        <View style={styles.actionCount}>
          <ThemedText style={styles.actionCountText}>{count}</ThemedText>
        </View>
      ) : null}
    </Pressable>
  );
}

function WallActionIcon({
  color,
  name,
}: {
  color: string;
  name: 'premise' | 'comparison' | 'threads';
}) {
  return (
    <Svg aria-hidden fill="none" height={22} viewBox="0 0 24 24" width={22}>
      {name === 'premise' ? (
        <Path
          d="M3.5 5.5c3-1.2 5.8-.7 8.5 1.5v13c-2.7-2.2-5.5-2.7-8.5-1.5ZM20.5 5.5c-3-1.2-5.8-.7-8.5 1.5v13c2.7-2.2 5.5-2.7 8.5-1.5Z"
          stroke={color}
          strokeLinejoin="round"
          strokeWidth={1.8}
        />
      ) : name === 'comparison' ? (
        <Path
          d="M12 3.5v17M7 20.5h10M4.5 7h15M7 7l-3 6.5a3 3 0 0 0 6 0ZM17 7l-3 6.5a3 3 0 0 0 6 0Z"
          stroke={color}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={1.8}
        />
      ) : (
        <>
          <Circle cx={8.5} cy={12} r={5} stroke={color} strokeWidth={1.8} />
          <Circle cx={15.5} cy={12} r={5} stroke={color} strokeWidth={1.8} />
        </>
      )}
    </Svg>
  );
}

function WallSnippetsModal({
  children,
  heading,
  onClose,
  visible,
  work,
}: {
  children: ReactNode;
  heading: string;
  onClose: () => void;
  visible: boolean;
  work: LibraryBook;
}) {
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.modalBackdrop}>
        <View
          accessibilityLabel={`${heading} for ${work.title}`}
          accessibilityViewIsModal
          style={styles.modalDialog}
          testID={`wall-${heading.toLowerCase()}-${work.isbn13}`}>
          <View style={styles.modalHeading}>
            <ThemedText type="smallBold" style={styles.modalEyebrow}>
              {heading.toUpperCase()}
            </ThemedText>
            <ThemedText style={styles.modalTitle}>{work.title}</ThemedText>
            {work.movieTitle && work.movieTitle !== work.title ? (
              <ThemedText type="small" themeColor="textSecondary">
                Film: {work.movieTitle}
              </ThemedText>
            ) : null}
          </View>
          <ScrollView contentContainerStyle={styles.modalList}>{children}</ScrollView>
          <Pressable
            accessibilityLabel={`Close ${heading.toLowerCase()}`}
            accessibilityRole="button"
            onPress={onClose}
            style={styles.modalClose}>
            <ThemedText type="smallBold" style={styles.modalCloseText}>
              Close
            </ThemedText>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function publishedComparison(snippets: WallSnippet[]) {
  const body = (type: WallSnippetType) => snippets.find((snippet) => snippet.type === type)?.body;
  return {
    readFirstIf: body('WHY_READ'),
    watchFirstIf: body('WHY_WATCH'),
    oneLineVerdict: body('MAIN_DIFFERENCE'),
  };
}

function ThreadSnippet({ library, snippet }: { library?: WallLibrary; snippet: WallSnippet }) {
  const partnerTitle =
    snippet.connectionMode === 'BOOK' ? snippet.partner?.title : snippet.partner?.movieTitle;
  return (
    <View style={styles.threadItem}>
      <ThemedText type="smallBold" style={styles.snippetLabel}>
        In common with <ThemedText style={styles.partnerTitle}>{partnerTitle}</ThemedText>
      </ThemedText>
      <View style={styles.connectionRow} testID="common-thread-row">
        {snippet.partner ? <PartnerThumbnail partner={snippet.partner} /> : null}
        <View style={styles.connectionText}>
          {snippet.connectionCategory ? (
            <ThemedText type="small" style={styles.connectionLabel}>
              {snippet.connectionCategory}
            </ThemedText>
          ) : null}
          <ThemedText style={styles.snippetBody}>{snippet.body}</ThemedText>
        </View>
        {library && snippet.partner ? (
          <WallLibraryAction library={library} size={24} work={snippet.partner} />
        ) : null}
      </View>
    </View>
  );
}

function PartnerThumbnail({ partner }: { partner: LibraryBook }) {
  const [showBookCover, setShowBookCover] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const showsBook = Boolean(partner.bookCoverUrl && (showBookCover || !partner.moviePosterPath));

  return (
    <>
      <Pressable
        accessibilityHint="Tap to flip between movie poster and book cover, or long press to enlarge"
        accessibilityLabel={`${showsBook ? 'Show movie poster' : 'Show book cover'} for ${partner.title}`}
        accessibilityRole="button"
        delayLongPress={350}
        onLongPress={() => setPreviewOpen(true)}
        onPress={() => setShowBookCover((visible) => !visible)}
        style={({ pressed }) => [styles.partnerThumbnail, pressed && styles.pressed]}
        testID={`partner-thumbnail-${partner.isbn13}`}>
        <BookPosterCover
          bookCoverPublisher={partner.bookCoverPublisher}
          bookCoverUrl={partner.bookCoverUrl}
          fallbackVariant="compact"
          interactive={false}
          moviePosterPath={partner.moviePosterPath}
          movieTitle={partner.movieTitle}
          showBookCover={showBookCover}
          showFlipHint={false}
          title={partner.title}
          width={44}
        />
      </Pressable>
      <ArtworkPreview
        onClose={() => setPreviewOpen(false)}
        onFaceChange={setShowBookCover}
        showBookCover={showBookCover}
        testID={`partner-preview-${partner.isbn13}`}
        visible={previewOpen}
        work={partner}
      />
    </>
  );
}

/** Library's centred enlarge popup for the currently visible artwork face. */
function ArtworkPreview({
  onClose,
  onFaceChange,
  showBookCover,
  testID,
  visible,
  work,
}: {
  onClose: () => void;
  onFaceChange: (showBookCover: boolean) => void;
  showBookCover: boolean;
  testID: string;
  visible: boolean;
  work: LibraryBook;
}) {
  const showsBook = Boolean(work.bookCoverUrl && (showBookCover || !work.moviePosterPath));
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      {visible ? (
        <Pressable
          accessibilityLabel={`Close artwork preview for ${work.title}`}
          accessibilityRole="button"
          onPress={onClose}
          style={libraryStyles.libraryArtworkPreviewBackdrop}>
          <View
            accessibilityLabel={`Artwork preview for ${work.title}`}
            accessibilityViewIsModal
            style={libraryStyles.libraryArtworkPreviewDialog}
            testID={testID}>
            <BookPosterCover
              bookCoverPublisher={work.bookCoverPublisher}
              bookCoverUrl={work.bookCoverUrl}
              moviePosterPath={work.moviePosterPath}
              movieTitle={work.movieTitle}
              onVisibleFaceChange={onFaceChange}
              showAttribution
              showBookCover={showBookCover}
              title={work.title}
              width={ARTWORK_PREVIEW_WIDTH}
            />
            <View style={libraryStyles.libraryArtworkPreviewDetails}>
              <ThemedText type="smallBold" style={libraryStyles.libraryArtworkPreviewMedium}>
                {showsBook ? 'Book' : 'Movie'}
              </ThemedText>
              <ThemedText type="smallBold" style={libraryStyles.libraryArtworkPreviewTitle}>
                {showsBook ? work.title : (work.movieTitle ?? work.title)}
              </ThemedText>
              <ThemedText type="small" style={libraryStyles.libraryArtworkPreviewMetadata}>
                {(showsBook ? [work.author, work.publicationYear] : [work.director, work.movieYear])
                  .filter(Boolean)
                  .join(' · ')}
              </ThemedText>
            </View>
            <Pressable
              accessibilityLabel={`Close enlarged artwork for ${work.title}`}
              accessibilityRole="button"
              onPress={onClose}
              style={libraryStyles.dialogClose}>
              <ThemedText type="smallBold" style={libraryStyles.dialogSecondaryText}>
                Close
              </ThemedText>
            </Pressable>
          </View>
        </Pressable>
      ) : null}
    </Modal>
  );
}

function WallStatus({
  accessibilityLabel,
  description,
  onRetry,
  title,
}: {
  accessibilityLabel: string;
  description: string;
  onRetry?: () => void;
  title: string;
}) {
  return (
    <View accessibilityLabel={accessibilityLabel} style={styles.status}>
      <ThemedText style={styles.statusIcon}>🎬 📖</ThemedText>
      <ThemedText type="subtitle" style={styles.centered}>
        {title}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
        {description}
      </ThemedText>
      {onRetry ? (
        <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retryButton}>
          <ThemedText type="smallBold" style={styles.lightText}>
            Try again
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

function formatPublishedAt(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    month: 'short',
  }).format(new Date(value));
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', flex: 1 },
  safeArea: { flex: 1, maxWidth: MaxContentWidth, width: '100%' },
  content: {
    gap: 12,
    padding: Spacing.four,
    paddingHorizontal: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.six,
  },
  headingRow: { minHeight: 56, justifyContent: 'center' },
  brandRow: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two },
  headerLogoSlot: {
    alignItems: 'center',
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  headingCopy: { flex: 1, gap: 1 },
  headerTitle: {
    color: '#143326',
    fontSize: 24,
    fontWeight: 800,
    lineHeight: 32,
  },
  refreshMessage: {
    alignItems: 'center',
    backgroundColor: '#F4EEE6',
    borderRadius: 12,
    flexDirection: 'row',
    gap: Spacing.two,
    padding: Spacing.two,
  },
  retryLink: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.one },
  retryText: { color: '#117579' },
  card: {
    ...Depth.raised,
    alignSelf: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    gap: 6,
    maxWidth: 560,
    overflow: 'hidden',
    paddingBottom: Spacing.half,
    paddingHorizontal: 12,
    paddingTop: Spacing.two,
    width: '100%',
  },
  cardHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
    minHeight: 32,
  },
  cardEyebrow: { color: '#117579', flex: 1 },
  cardHeaderActions: { alignItems: 'flex-end', flex: 1 },
  artworkButton: { alignSelf: 'center', borderRadius: 10, width: '100%' },
  identity: { alignItems: 'center' },
  identityLabel: { color: '#A84732', fontSize: 12, letterSpacing: 1.1, lineHeight: 16 },
  identityTitle: { fontSize: 19, lineHeight: 24, textAlign: 'center' },
  centered: { textAlign: 'center' },
  snippetLabel: { color: '#163C32' },
  partnerTitle: {
    color: '#A84732',
    fontSize: 14,
    fontStyle: 'italic',
    fontWeight: '700',
    lineHeight: 20,
  },
  connectionLabel: { color: '#117579' },
  connectionRow: {
    alignItems: 'center',
    backgroundColor: '#F4EEE6',
    borderRadius: 12,
    flexDirection: 'row',
    gap: Spacing.two,
    padding: Spacing.two,
  },
  connectionText: { flex: 1, gap: 2 },
  partnerThumbnail: { borderRadius: 6 },
  snippetBody: { lineHeight: 22 },
  actionBar: {
    borderColor: '#E3DDD3',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
  },
  actionButton: {
    alignItems: 'center',
    borderRadius: 10,
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'center',
    minHeight: 40,
  },
  actionPressed: { backgroundColor: '#EAE4DA' },
  actionCount: {
    alignItems: 'center',
    backgroundColor: '#117579',
    borderRadius: 999,
    height: 18,
    justifyContent: 'center',
    minWidth: 18,
    paddingHorizontal: 5,
  },
  actionCountText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700', lineHeight: 14 },
  modalBackdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.4)',
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  modalDialog: {
    ...Depth.floating,
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    maxHeight: '82%',
    maxWidth: 520,
    padding: Spacing.three,
    width: '100%',
  },
  modalHeading: { gap: 2, paddingBottom: Spacing.two },
  modalEyebrow: { color: '#117579', letterSpacing: 1.1 },
  modalTitle: { color: '#17221D', fontSize: 20, fontWeight: '700', lineHeight: 28 },
  modalList: { gap: Spacing.two, paddingBottom: Spacing.one },
  modalClose: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    marginTop: Spacing.two,
  },
  modalCloseText: { color: '#173E32' },
  threadItem: { gap: Spacing.one },
  status: {
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    gap: Spacing.two,
    maxWidth: 480,
    padding: Spacing.four,
    width: '100%',
  },
  statusIcon: { fontSize: 30, lineHeight: 38 },
  retryButton: {
    alignItems: 'center',
    backgroundColor: '#173E32',
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: Spacing.four,
  },
  lightText: { color: '#FFFFFF' },
  pressed: { opacity: 0.68 },
});
