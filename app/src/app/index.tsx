import { useEffect, useReducer, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type GestureResponderEvent,
} from 'react-native';
import ViewShot, { captureRef, type ViewShotRef } from 'react-native-view-shot';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TypographicCover } from '@/components/typographic-cover';
import { BookPosterCover } from '@/components/book-poster-cover';
import { ArtworkAttribution } from '@/components/artwork-attribution';
import { StoryPremise } from '@/components/story-premise';
import { PremiseQuestion } from '@/components/premise-question';
import { ResultAnnouncement } from '@/components/result-announcement';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { OpenBookArchAppIcon } from '@/components/OpenBookArchAppIcon';
import { OpenBookArchLogo } from '@/components/OpenBookArchLogo';
import { PageHelpButton } from '@/components/floating-user-guide';
import { BottomTabInset, Colors, Depth, MaxContentWidth, Spacing } from '@/constants/theme';
import type { BonusItem, DailyRoundDetails, ProductionDailyPuzzle } from '@/lib/daily-puzzle';
import {
  createGameState,
  gameReducer,
  getRoundBreakdown,
  getRoundPotential,
  getTotalPoints,
  type DailyPuzzle,
} from '@/lib/game-engine';
import {
  createSavedLine,
  createScoreEmojiGrid,
  createScoreShareText,
  shareScoreImage,
} from '@/lib/score-sharing';
import { createDailyScore } from '@/lib/scores';
import { localStorage } from '@/lib/local-storage';
import {
  useCurrentPuzzleDate,
  useDailyPuzzle,
  useLibraryData,
  usePlayablePuzzleDates,
  useScores,
} from '@/providers/app-data-provider';
import { CompletionAction } from '@/components/completion-action';
import { trackAppEvent } from '@/lib/analytics';

export default function PlayScreen() {
  const today = useCurrentPuzzleDate();
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const puzzleQuery = useDailyPuzzle(selectedDate ?? today);
  const playableDatesQuery = usePlayablePuzzleDates(today, 7);
  const { currentStreak, scores } = useScores();
  const [previousLandingDate, setPreviousLandingDate] = useState<string | null>(() =>
    Platform.OS === 'web' ? null : localStorage.get<string>('play-landing-seen')
  );
  const [forceReturning, setForceReturning] = useState(false);
  const completedScore = scores.find((score) => score.puzzleDate === today);
  const practiceMode = selectedDate !== null && selectedDate !== today;
  const puzzleStartKey = useRef<string | null>(null);

  useEffect(() => {
    if (!selectedDate || !puzzleQuery.data) return;
    const key = `${practiceMode ? 'practice' : 'daily'}:${selectedDate}`;
    if (puzzleStartKey.current === key) return;
    puzzleStartKey.current = key;
    trackAppEvent('puzzle_started', {
      mode: practiceMode ? 'practice' : 'daily',
      ...(practiceMode ? { puzzleDate: selectedDate } : { puzzleDate: today }),
    });
  }, [practiceMode, puzzleQuery.data, selectedDate, today]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    queueMicrotask(() => setPreviousLandingDate(localStorage.get<string>('play-landing-seen')));
  }, [today]);

  if (!selectedDate) {
    return (
      <PlayLandingScreen
        completedScore={completedScore}
        firstVisit={!previousLandingDate && !forceReturning}
        onContinue={() => {
          localStorage.set('play-landing-seen', today);
          setSelectedDate(today);
        }}
        onSelectPrevious={setSelectedDate}
        previousDates={playableDatesQuery.data ?? []}
        previousDatesLoading={playableDatesQuery.isPending}
        streak={currentStreak}
      />
    );
  }

  if (puzzleQuery.data) {
    return (
      <DailyGame
        key={puzzleQuery.data.puzzleDate}
        dailyPuzzle={puzzleQuery.data}
        onClose={() => setSelectedDate(null)}
        onDevelopmentReplay={() => {
          localStorage.set('play-landing-seen', '2000-01-01');
          setForceReturning(true);
          setSelectedDate(null);
        }}
        practiceMode={practiceMode}
      />
    );
  }
  const puzzleLabel = practiceMode ? formatPuzzleDate(selectedDate) : "today's puzzle";
  if (puzzleQuery.isPending) {
    return (
      <PuzzleStatus
        description={`Loading ${puzzleLabel}…`}
        onClose={() => setSelectedDate(null)}
        title="Preparing puzzle"
      />
    );
  }
  const description =
    puzzleQuery.error instanceof Error
      ? puzzleQuery.error.message
      : `The puzzle for ${puzzleLabel} could not be loaded.`;

  return (
    <PuzzleStatus
      description={description}
      onClose={() => setSelectedDate(null)}
      onRetry={() => void puzzleQuery.refetch()}
      title="Puzzle is not ready"
    />
  );
}

function PlayLandingScreen({
  completedScore,
  firstVisit,
  onContinue,
  onSelectPrevious,
  previousDates,
  previousDatesLoading,
  streak,
}: {
  completedScore?: { totalPoints: number };
  firstVisit: boolean;
  onContinue: () => void;
  onSelectPrevious: (date: string) => void;
  previousDates: string[];
  previousDatesLoading: boolean;
  streak: number;
}) {
  const [instructionsOpen, setInstructionsOpen] = useState(firstVisit);

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.welcomeSafeArea}>
        <ScrollView
          contentContainerStyle={styles.welcomeScroll}
          showsVerticalScrollIndicator={false}>
          <View style={styles.welcomeCard}>
            <PageHelpButton path="/" style={styles.welcomeHelpButton} />
            <OpenBookArchLogo size={88} />
            <ThemedText type="subtitle" style={styles.welcomeWordmark}>
              ADAPTLE
            </ThemedText>
            <ThemedText type="smallBold" style={styles.welcomeEyebrow}>
              TODAY
            </ThemedText>
            <ThemedText type="subtitle" style={styles.welcomeTitle}>
              {completedScore ? "You've completed today's Adaptle" : "Today's puzzle is ready"}
            </ThemedText>
            <ThemedText type="default" style={styles.welcomeStatement}>
              {completedScore
                ? `${completedScore.totalPoints} / 18 points · ${streak}-day streak`
                : '5 adaptations. 1 common thread. 18 points to play for.'}
            </ThemedText>
            <PrimaryButton
              label={completedScore ? "View today's results" : 'Play today’s puzzle'}
              onPress={onContinue}
            />
            {!completedScore ? (
              <View style={styles.instructions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: instructionsOpen }}
                  onPress={() => setInstructionsOpen((open) => !open)}
                  style={styles.instructionsToggle}>
                  <ThemedText type="smallBold" style={styles.instructionsLabel}>
                    {instructionsOpen ? 'How to play ▴' : 'How to play ▾'}
                  </ThemedText>
                </Pressable>
                {instructionsOpen ? (
                  <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
                    Identify each book-to-screen story from its one-line premise, unlock clues when
                    needed, then find the shared connection in the bonus round. Save interesting
                    books and their screen adaptations to your shelf as you play.
                  </ThemedText>
                ) : null}
              </View>
            ) : null}
          </View>

          <View style={styles.historySection} testID="play-history">
            <ThemedText type="smallBold" style={styles.historyEyebrow}>
              PREVIOUS PUZZLES · PRACTICE
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
              Replay a full past puzzle. Practice does not change scores or your streak.
            </ThemedText>
            {previousDatesLoading ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
                Loading playable dates…
              </ThemedText>
            ) : previousDates.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
                No previous playable puzzles yet.
              </ThemedText>
            ) : previousDates.map((date) => (
              <Pressable
                accessibilityLabel={`Play ${formatPuzzleDate(date)} as practice`}
                accessibilityRole="button"
                key={date}
                onPress={() => onSelectPrevious(date)}
                style={({ pressed }) => [styles.historyRow, pressed && styles.pressed]}>
                <View style={styles.historyDate}>
                  <ThemedText type="smallBold">{formatPuzzleDate(date)}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    5 rounds + Common Thread
                  </ThemedText>
                </View>
                <ThemedText type="smallBold" style={styles.historyAction}>
                  Play ›
                </ThemedText>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function DailyGame({
  dailyPuzzle,
  onClose,
  onDevelopmentReplay,
  practiceMode,
}: {
  dailyPuzzle: ProductionDailyPuzzle;
  onClose: () => void;
  onDevelopmentReplay: () => void;
  practiceMode: boolean;
}) {
  const enginePuzzle = dailyPuzzle.puzzle;
  const [state, dispatch] = useReducer(gameReducer, enginePuzzle, createGameState);
  const [savedThisSession, setSavedThisSession] = useState<Record<string, true>>({});
  const [streakDetailsOpen, setStreakDetailsOpen] = useState(false);
  const { books, saveBook } = useLibraryData();
  const { currentStreak, scores, saveScore, resetTodayScore } = useScores();
  const round = enginePuzzle.rounds[state.roundIndex];
  const details = dailyPuzzle.roundDetails[round.id];
  const lastResult = state.results.at(-1);
  const completedScoreSaved = useRef(false);
  const scrollView = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    if (!practiceMode && state.phase === 'complete' && !completedScoreSaved.current) {
      completedScoreSaved.current = true;
      saveScore(createDailyScore(enginePuzzle, state, new Date(), dailyPuzzle.puzzleDate));
    }
  }, [dailyPuzzle.puzzleDate, enginePuzzle, practiceMode, saveScore, state]);

  const completedScore = practiceMode
    ? undefined
    : scores.find((score) => score.puzzleDate === dailyPuzzle.puzzleDate);
  if (completedScore) {
    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.safeArea}>
          <ScrollView contentContainerStyle={styles.content} testID="scorecard-scroll-view">
            <View style={styles.headingRow}>
              <View style={styles.brandRow}>
                <View style={styles.headerLogoSlot}>
                  <OpenBookArchAppIcon
                    accessibilityLabel="Adaptle Daily complete header"
                    size={48}
                  />
                </View>
                <ThemedText numberOfLines={1} style={styles.headerTitle} type="subtitle">
                  Daily complete
                </ThemedText>
              </View>
              <View style={styles.headingAction}>
                <Pressable
                  accessibilityLabel={`Current streak: ${currentStreak} days. Show streak details.`}
                  accessibilityRole="button"
                  onPress={() => setStreakDetailsOpen(true)}
                  style={styles.streak}>
                  <ThemedText type="smallBold">🔥 {currentStreak}</ThemedText>
                </Pressable>
              </View>
            </View>
            <Modal
              animationType="fade"
              onRequestClose={() => setStreakDetailsOpen(false)}
              transparent
              visible={streakDetailsOpen}>
              <View style={styles.streakModalBackdrop}>
                <View style={styles.streakModal}>
                  <ThemedText type="smallBold" style={styles.centered}>
                    🔥 {currentStreak}-day streak
                  </ThemedText>
                  <ThemedText type="subtitle" style={styles.centered}>
                    {completedScore ? 'Streak extended!' : 'Keep your streak going'}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
                    Complete one daily Adaptle puzzle each day to extend your streak.
                    {completedScore
                      ? ' Come back tomorrow for the next puzzle.'
                      : ' Finish today’s puzzle before midnight in Europe/Berlin.'}
                  </ThemedText>
                  <PrimaryButton label="Got it" onPress={() => setStreakDetailsOpen(false)} />
                </View>
              </View>
            </Modal>
            <SummaryView
              total={completedScore.totalPoints}
              breakdown={completedScore.roundBreakdown}
              puzzleNumber={completedScore.puzzleNumber}
              puzzleDate={completedScore.puzzleDate}
              savedCount={Object.keys(savedThisSession).length}
              streak={currentStreak}
              practiceMode={practiceMode}
              onClose={onClose}
              onReplay={
                __DEV__ && !practiceMode
                  ? async () => {
                      await resetTodayScore(completedScore.puzzleDate);
                      onDevelopmentReplay();
                      completedScoreSaved.current = false;
                      dispatch({ type: 'reset-game' });
                    }
                  : undefined
              }
            />
          </ScrollView>
        </SafeAreaView>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          ref={scrollView}
          contentContainerStyle={[
            styles.content,
            state.phase !== 'complete' && styles.activeContent,
          ]}
          showsVerticalScrollIndicator={false}
          testID="play-scroll-view">
          <ResultAnnouncement
            message={
              (state.phase === 'reveal' || state.phase === 'bonus-reveal') && lastResult
                ? `${lastResult.correct ? 'Correct' : 'Not quite'}. ${lastResult.points} points.`
                : undefined
            }
          />
          <View style={styles.headingRow}>
            <View style={styles.brandRow}>
              <View style={styles.headerLogoSlot}>
                <OpenBookArchAppIcon size={48} />
              </View>
              {practiceMode ? (
                <View
                  accessibilityLabel={
                    state.phase === 'bonus' || state.phase === 'bonus-reveal'
                      ? 'Practice, Common Thread bonus round'
                      : `Practice, Round ${state.roundIndex + 1} of 5, ${getRoundPotential(
                          state.hintsUsed
                        )} points available`
                  }
                  style={styles.headerCopy}>
                  <ThemedText numberOfLines={1} style={styles.headerTitle} type="subtitle">
                    Practice
                  </ThemedText>
                  <ThemedText numberOfLines={1} style={styles.headerSubtitle}>
                    {state.phase === 'bonus' || state.phase === 'bonus-reveal'
                      ? 'Common Thread'
                      : state.phase === 'complete'
                        ? 'Complete'
                        : `Round ${state.roundIndex + 1} of 5`}
                  </ThemedText>
                </View>
              ) : (
                <ThemedText
                  accessibilityLabel={
                    state.phase === 'bonus' || state.phase === 'bonus-reveal'
                      ? 'Common Thread bonus round'
                      : `Round ${state.roundIndex + 1} of 5, ${getRoundPotential(
                          state.hintsUsed
                        )} points available`
                  }
                  numberOfLines={1}
                  style={styles.headerTitle}
                  type="subtitle">
                  {state.phase === 'bonus' || state.phase === 'bonus-reveal'
                    ? 'Common Thread'
                    : state.phase === 'complete'
                      ? 'Daily complete'
                      : `Round ${state.roundIndex + 1} of 5`}
                </ThemedText>
              )}
            </View>
            <View style={styles.headingAction}>
              {practiceMode ? (
                <Pressable
                  accessibilityLabel="Close practice puzzle"
                  accessibilityRole="button"
                  onPress={onClose}
                  style={styles.practiceClose}>
                  <ThemedText type="smallBold" style={styles.practiceCloseText}>
                    Close
                  </ThemedText>
                </Pressable>
              ) : (
                <Pressable
                  accessibilityLabel={`Current streak: ${currentStreak} days. Show streak details.`}
                  accessibilityRole="button"
                  onPress={() => setStreakDetailsOpen(true)}
                  style={styles.streak}>
                  <ThemedText type="smallBold">🔥 {currentStreak}</ThemedText>
                </Pressable>
              )}
            </View>
          </View>
          <Modal
            animationType="fade"
            onRequestClose={() => setStreakDetailsOpen(false)}
            transparent
            visible={streakDetailsOpen}>
            <View style={styles.streakModalBackdrop}>
              <View style={styles.streakModal}>
                <ThemedText type="smallBold" style={styles.centered}>
                  🔥 {currentStreak}-day streak
                </ThemedText>
                <ThemedText type="subtitle" style={styles.centered}>
                  Keep your streak going
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
                  Complete one daily Adaptle puzzle each day to extend your streak. Finish today’s
                  puzzle before midnight in Europe/Berlin.
                </ThemedText>
                <PrimaryButton label="Got it" onPress={() => setStreakDetailsOpen(false)} />
              </View>
            </View>
          </Modal>

          {state.phase === 'question' || state.phase === 'reveal' ? (
            <PremiseQuestion
              details={details}
              hintsUsed={state.hintsUsed}
              key={round.id}
              choices={round.choices}
              onHint={() => dispatch({ type: 'unlock-hint' })}
              onAnswer={(choiceId) => {
                scrollView.current?.scrollTo({ y: 0, animated: true });
                dispatch({ type: 'submit-answer', choiceId });
              }}
              result={
                state.phase === 'reveal' ? (
                  <RevealView
                    correct={lastResult?.correct ?? false}
                    correctPremise={
                      round.choices.find((choice) => choice.id === round.correctChoiceId)?.label ??
                      details.premiseShort
                    }
                    details={details}
                    hintsUsed={lastResult?.hintsUsed ?? 0}
                    points={lastResult?.points ?? 0}
                    onContinue={() => {
                      scrollView.current?.scrollTo({ y: 0, animated: false });
                      dispatch({ type: 'continue' });
                    }}
                    nextLabel={
                      state.roundIndex === enginePuzzle.rounds.length - 1
                        ? 'Start bonus round'
                        : `Next round (${state.roundIndex + 2} of 5)`
                    }
                    saved={books.some((book) => book.isbn13 === details.isbn13)}
                    onSave={() => {
                      if (books.some((book) => book.isbn13 === details.isbn13)) return;
                      saveBook(details);
                      setSavedThisSession((current) => ({ ...current, [details.isbn13]: true }));
                    }}
                  />
                ) : undefined
              }
            />
          ) : null}

          {state.phase === 'bonus' || state.phase === 'bonus-reveal' ? (
            <BonusView
              choices={enginePuzzle.bonus.choices}
              items={dailyPuzzle.bonusItems}
              onAnswer={(choiceId) => {
                scrollView.current?.scrollTo({ y: 0, animated: true });
                dispatch({ type: 'submit-bonus', choiceId });
              }}
              result={
                state.phase === 'bonus-reveal' ? (
                  <ResultPanel
                    correct={lastResult?.correct ?? false}
                    points={lastResult?.points ?? 0}
                    title={lastResult?.correct ? 'Common thread found!' : 'Not quite this time'}
                    description={`The shared connection was: ${
                      enginePuzzle.bonus.choices.find(
                        (choice) => choice.id === enginePuzzle.bonus.correctChoiceId
                      )?.label ?? 'the common thread'
                    }.`}
                    actionLabel={practiceMode ? 'See practice result' : 'See daily score'}
                    onAction={() => {
                      scrollView.current?.scrollTo({ y: 0, animated: false });
                      dispatch({ type: 'continue' });
                    }}
                  />
                ) : undefined
              }
            />
          ) : null}

          {state.phase === 'complete' ? (
            <SummaryView
              total={getTotalPoints(state)}
              breakdown={getRoundBreakdown(state)}
              puzzleNumber={dailyPuzzle.id}
              puzzleDate={dailyPuzzle.puzzleDate}
              savedCount={Object.keys(savedThisSession).length}
              streak={currentStreak}
              practiceMode={practiceMode}
              onClose={onClose}
              onReplay={
                __DEV__
                  ? async () => {
                      await resetTodayScore(dailyPuzzle.puzzleDate);
                      onDevelopmentReplay();
                      completedScoreSaved.current = false;
                      dispatch({ type: 'reset-game' });
                    }
                  : undefined
              }
            />
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function PuzzleStatus({
  title,
  description,
  onClose,
  onRetry,
}: {
  title: string;
  description: string;
  onClose?: () => void;
  onRetry?: () => void;
}) {
  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.statusSafeArea}>
        <View style={styles.statusPanel}>
          <ThemedText style={styles.statusIcon}>🎬 📖</ThemedText>
          <ThemedText type="subtitle" style={styles.centered}>
            {title}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
            {description}
          </ThemedText>
          {onRetry ? <PrimaryButton label="Try again" onPress={onRetry} /> : null}
          {onClose ? (
            <CompletionAction
              accessibilityLabel="Close puzzle"
              icon="close"
              label="Close"
              onPress={onClose}
              subtle
            />
          ) : null}
        </View>
      </SafeAreaView>
    </ThemedView>
  );
}

function RevealView({
  correct,
  correctPremise,
  details,
  hintsUsed,
  points,
  nextLabel,
  onContinue,
  saved,
  onSave,
}: {
  correct: boolean;
  correctPremise: string;
  details: DailyRoundDetails;
  hintsUsed: number;
  points: number;
  nextLabel: string;
  onContinue: () => void;
  saved: boolean;
  onSave: () => void;
}) {
  return (
    <View style={styles.stack}>
      <ResultBanner correct={correct} points={points} hintsUsed={hintsUsed} />
      <View style={styles.correctAnswer}>
        <ThemedText type="smallBold" style={styles.correctAnswerLabel}>
          Correct premise
        </ThemedText>
        <ThemedText type="small">{correctPremise}</ThemedText>
      </View>
      <StoryPremise text={details.storyPremise} />

      <View style={styles.section}>
        <ThemedText type="smallBold" style={styles.sectionTitle}>
          Save this book to your library
        </ThemedText>
        {saved ? (
          <ThemedText type="small" themeColor="textSecondary">
            Already in your library. You can recommend it there.
          </ThemedText>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: saved }}
          disabled={saved}
          onPress={onSave}
          style={({ pressed }) => [
            styles.shelfButton,
            saved && styles.shelfButtonSelected,
            pressed && styles.pressed,
          ]}>
          <ThemedText
            type="smallBold"
            style={saved ? styles.shelfButtonSelectedText : styles.shelfButtonText}>
            {saved ? '✓ Added to library' : 'Add to library'}
          </ThemedText>
        </Pressable>
      </View>
      <PrimaryButton label={nextLabel} onPress={onContinue} />
      <ArtworkAttribution publisher={details.bookCoverPublisher} />
    </View>
  );
}

function ResultBanner({
  correct,
  points,
  hintsUsed,
}: {
  correct: boolean;
  points: number;
  hintsUsed: number;
}) {
  return (
    <View style={[styles.resultBanner, !correct && styles.resultBannerWrong]}>
      <ThemedText type="smallBold" style={styles.lightText}>
        {correct ? '✓ Correct!' : '× Not quite'} · +{points} pts
      </ThemedText>
      <ThemedText type="small" style={styles.lightText}>
        {hintsUsed === 0 ? 'No hints used' : `${hintsUsed} hint${hintsUsed === 1 ? '' : 's'} used`}
      </ThemedText>
    </View>
  );
}

function BonusView({
  choices,
  items,
  onAnswer,
  result,
}: {
  choices: DailyPuzzle['bonus']['choices'];
  items: readonly [BonusItem, BonusItem];
  onAnswer: (choiceId: string) => void;
  result?: ReactNode;
}) {
  return (
    <View style={styles.stack}>
      <ThemedText type="smallBold" style={styles.centered}>
        BONUS ROUND · 3 PTS
      </ThemedText>
      <View style={styles.bonusBooks}>
        {items.map((book, index) => (
          <View key={book.title} style={styles.bonusBook}>
            {book.bookCoverUrl ? (
              <BookPosterCover
                bookCoverUrl={book.bookCoverUrl}
                bookCoverPublisher={book.bookCoverPublisher}
                showFlipHint={false}
                title={book.title}
                width="100%"
              />
            ) : (
              <TypographicCover
                title={book.title}
                author={book.author}
                genre={book.genre}
                coverTheme={book.coverTheme}
                width="100%"
              />
            )}
            {index === 0 ? <ThemedText style={styles.connector}>×</ThemedText> : null}
          </View>
        ))}
      </View>
      <ThemedText type="smallBold" style={styles.sectionTitle}>
        What do these two works have in common?
      </ThemedText>
      {result ??
        choices.map((choice, index) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Bonus answer ${String.fromCharCode(65 + index)}: ${choice.label}`}
            key={choice.id}
            onPress={() => onAnswer(choice.id)}
            style={({ pressed }) => [styles.choice, pressed && styles.pressed]}>
            <View style={styles.choiceBadge}>
              <ThemedText type="smallBold" style={styles.lightText}>
                {String.fromCharCode(65 + index)}
              </ThemedText>
            </View>
            <ThemedText style={styles.choiceText}>{choice.label}</ThemedText>
          </Pressable>
        ))}
    </View>
  );
}

function ResultPanel({
  correct,
  points,
  title,
  description,
  actionLabel,
  onAction,
}: {
  correct: boolean;
  points: number;
  title: string;
  description: string;
  actionLabel: string;
  onAction: (event: GestureResponderEvent) => void;
}) {
  return (
    <View style={styles.resultPanel}>
      <View style={[styles.resultIcon, !correct && styles.resultIconWrong]}>
        <ThemedText style={styles.resultIconText}>{correct ? '✓' : '×'}</ThemedText>
      </View>
      <ThemedText type="smallBold" style={correct ? styles.correctText : styles.wrongText}>
        +{points} PTS
      </ThemedText>
      <ThemedText type="subtitle" style={styles.centered}>
        {title}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
        {description}
      </ThemedText>
      <PrimaryButton label={actionLabel} onPress={onAction} />
    </View>
  );
}

function SummaryView({
  total,
  breakdown,
  savedCount,
  puzzleNumber,
  puzzleDate,
  streak,
  practiceMode = false,
  onClose,
  onReplay,
}: {
  total: number;
  breakdown: number[];
  savedCount: number;
  puzzleNumber: string;
  puzzleDate: string;
  streak: number;
  practiceMode?: boolean;
  onClose: () => void;
  onReplay?: () => Promise<void>;
}) {
  const scoreCard = useRef<ViewShotRef>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const shareText = createScoreShareText(puzzleDate, total, breakdown, streak, savedCount);

  const share = async () => {
    setShareError(null);
    try {
      const uri = await captureRef(scoreCard, { format: 'png', quality: 1 });
      await shareScoreImage(uri, shareText);
    } catch (error) {
      setShareError(error instanceof Error ? error.message : 'Unable to share your score.');
    }
  };

  return (
    <View style={styles.summaryStack}>
      <ViewShot ref={scoreCard} options={{ format: 'png', quality: 1 }}>
        <View style={styles.shareCard} testID="daily-score-card">
          <View style={styles.shareBrandRow}>
            <OpenBookArchAppIcon backgroundColor="#FFF8E7" glyphColor="#173E32" size={34} />
            <ThemedText type="smallBold" style={styles.shareBrand}>
              ADAPTLE · {formatPuzzleDate(puzzleDate)}
            </ThemedText>
          </View>
          <ThemedText style={styles.trophy}>🏆</ThemedText>
          <ThemedText type="subtitle" style={styles.shareScore}>
            {total} / 18 PTS
          </ThemedText>
          <ThemedText type="small" style={styles.shareCardText}>
            {practiceMode ? 'Practice · score not saved' : `🔥 ${streak}-day streak`}
          </ThemedText>
          <ThemedText type="small" style={styles.shareCardText}>
            {practiceMode ? `Practice result: ${total}/18` : `I scored ${total}/18`} 📖🎬
            {createSavedLine(savedCount)}.
          </ThemedText>
          <ThemedText type="default" style={styles.shareEmojiGrid}>
            {createScoreEmojiGrid(breakdown)}
          </ThemedText>
          <ThemedText type="small" style={styles.shareCardText}>
            {practiceMode
              ? 'Replay any past Adaptle puzzle for practice.'
              : 'Can you identify today’s book-to-movie story premises?'}
          </ThemedText>
        </View>
      </ViewShot>
      <View style={styles.dailyCompletionActions}>
        <CompletionAction
          accessibilityLabel="Share daily score card"
          accent
          icon="share"
          label="Share"
          onPress={() => void share()}
          subtle
        />
        <CompletionAction
          accessibilityLabel={practiceMode ? 'Close practice result' : 'Close daily score'}
          icon="close"
          label="Close"
          onPress={onClose}
          subtle
        />
      </View>
      {shareError ? (
        <ThemedText accessibilityRole="alert" type="small" style={styles.wrongText}>
          {shareError}
        </ThemedText>
      ) : null}
      <View style={styles.breakdownSection}>
        <View style={styles.shareDivider} />
        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.centered}>
          Round breakdown
        </ThemedText>
        <View style={styles.breakdown}>
          {breakdown.map((points, index) => (
            <View key={`${index}-${points}`} style={styles.scoreTile}>
              <ThemedText type="smallBold">{index === 5 ? '★' : index + 1}</ThemedText>
              <ThemedText type="small">{points}</ThemedText>
            </View>
          ))}
        </View>
        {savedCount > 0 ? (
          <ThemedText type="smallBold" style={styles.centered}>
            {savedCount} {savedCount === 1 ? 'book' : 'books'} saved to your shelf today
          </ThemedText>
        ) : null}
        <View style={styles.shareDivider} />
      </View>
      {onReplay ? (
        <Pressable accessibilityRole="button" onPress={() => void onReplay()}>
          <ThemedText type="smallBold" style={styles.devReplayButton}>
            Replay today (development)
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

function formatPuzzleDate(date: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(`${date}T12:00:00Z`));
}

function PrimaryButton({
  label,
  onPress,
}: {
  label: string;
  onPress: (event: GestureResponderEvent) => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
      <ThemedText type="smallBold" style={styles.lightText}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
  },
  welcomeSafeArea: {
    flex: 1,
    maxWidth: MaxContentWidth,
    padding: Spacing.four,
    paddingTop: Spacing.two,
    width: '100%',
  },
  welcomeScroll: {
    gap: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.six,
  },
  welcomeCard: {
    ...Depth.raised,
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: 24,
    gap: Spacing.three,
    padding: Spacing.five,
    position: 'relative',
  },
  welcomeHelpButton: { position: 'absolute', right: Spacing.three, top: Spacing.three },
  welcomeWordmark: {
    color: '#173E32',
    fontSize: 36,
    fontWeight: '800',
    letterSpacing: 0.5,
    lineHeight: 42,
    marginTop: -Spacing.two,
  },
  welcomeEyebrow: {
    color: '#117579',
    letterSpacing: 1.5,
  },
  welcomeTitle: {
    textAlign: 'center',
  },
  welcomeStatement: {
    color: '#173E32',
    fontWeight: '700',
    textAlign: 'center',
  },
  instructions: { alignItems: 'center', gap: Spacing.one, width: '100%' },
  instructionsToggle: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.one },
  instructionsLabel: { color: '#117579' },
  historySection: {
    ...Depth.surface,
    backgroundColor: Colors.light.surface,
    borderRadius: 20,
    gap: Spacing.two,
    padding: Spacing.three,
  },
  historyEyebrow: { color: '#117579', letterSpacing: 1.1, textAlign: 'center' },
  historyRow: {
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderColor: '#D9DFDB',
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 60,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  historyDate: { gap: 2 },
  historyAction: { color: '#117579' },
  statusSafeArea: {
    flex: 1,
    justifyContent: 'center',
    maxWidth: MaxContentWidth,
    padding: Spacing.four,
    paddingHorizontal: Spacing.three,
    width: '100%',
  },
  statusPanel: {
    ...Depth.raised,
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: 22,
    gap: Spacing.three,
    padding: Spacing.five,
  },
  statusIcon: {
    fontSize: 48,
    lineHeight: 58,
  },
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  content: {
    gap: Spacing.three,
    padding: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.six,
  },
  activeContent: { paddingHorizontal: Spacing.three },
  headingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'space-between',
    width: '100%',
  },
  brandRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
    gap: Spacing.two,
    minWidth: 0,
  },
  headerCopy: {
    flexShrink: 1,
    minWidth: 0,
  },
  headerTitle: {
    color: '#143326',
    fontSize: 24,
    fontWeight: 800,
    lineHeight: 32,
  },
  headerSubtitle: {
    color: '#60646C',
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 18,
  },
  headerLogoSlot: {
    alignItems: 'center',
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  headingAction: {
    alignItems: 'center',
    flexShrink: 0,
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  streak: {
    ...Depth.surface,
    backgroundColor: '#FFF1D5',
    borderRadius: 999,
    color: '#74421B',
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
  },
  practiceClose: {
    alignItems: 'center',
    borderColor: '#173E32',
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 36,
    minWidth: 56,
  },
  practiceCloseText: { color: '#173E32' },
  streakModalBackdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  streakModal: {
    ...Depth.floating,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    gap: Spacing.three,
    maxWidth: 420,
    padding: Spacing.five,
    width: '100%',
  },
  stack: {
    gap: Spacing.three,
  },
  section: {
    gap: Spacing.two,
  },
  sectionTitle: {
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  choice: {
    ...Depth.surface,
    alignItems: 'center',
    backgroundColor: '#F4EEE6',
    borderRadius: 14,
    flexDirection: 'row',
    gap: Spacing.three,
    padding: Spacing.three,
  },
  choiceBadge: {
    ...Depth.surface,
    alignItems: 'center',
    backgroundColor: '#173E32',
    borderRadius: 999,
    height: 30,
    justifyContent: 'center',
    width: 30,
  },
  choiceText: {
    color: '#1B2924',
    flex: 1,
  },
  pressed: {
    opacity: 0.65,
    transform: [{ scale: 0.99 }],
  },
  lightText: {
    color: '#FFFFFF',
  },
  resultPanel: {
    ...Depth.raised,
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: 22,
    gap: Spacing.three,
    padding: Spacing.five,
  },
  correctAnswer: {
    ...Depth.surface,
    backgroundColor: '#EDF3EC',
    borderRadius: 14,
    gap: Spacing.one,
    padding: Spacing.three,
  },
  correctAnswerLabel: {
    color: '#117579',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  resultBanner: {
    ...Depth.surface,
    alignItems: 'center',
    backgroundColor: '#2F7D5D',
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: Spacing.three,
  },
  resultBannerWrong: {
    backgroundColor: '#A84732',
  },
  shelfButton: {
    alignItems: 'center',
    borderColor: '#173E32',
    borderRadius: 999,
    borderWidth: 1,
    flexGrow: 1,
    minWidth: 95,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
  },
  shelfButtonSelected: {
    ...Depth.surface,
    backgroundColor: '#173E32',
  },
  shelfButtonText: {
    color: '#173E32',
  },
  shelfButtonSelectedText: {
    color: '#FFFFFF',
  },
  resultIcon: {
    ...Depth.raised,
    alignItems: 'center',
    backgroundColor: '#2F7D5D',
    borderRadius: 999,
    height: 64,
    justifyContent: 'center',
    width: 64,
  },
  resultIconWrong: {
    backgroundColor: '#A84732',
  },
  resultIconText: {
    color: '#FFFFFF',
    fontSize: 34,
    lineHeight: 40,
  },
  correctText: {
    color: '#2F7D5D',
  },
  wrongText: {
    color: '#A84732',
  },
  centered: {
    textAlign: 'center',
  },
  primaryButton: {
    ...Depth.raised,
    alignItems: 'center',
    alignSelf: 'stretch',
    backgroundColor: '#173E32',
    borderRadius: 999,
    paddingVertical: Spacing.three,
  },
  bonusBooks: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: Spacing.four,
    justifyContent: 'center',
  },
  bonusBook: {
    maxWidth: 180,
    position: 'relative',
    width: '42%',
  },
  connector: {
    ...Depth.surface,
    alignItems: 'center',
    backgroundColor: '#F2A65A',
    borderRadius: 999,
    color: '#173E32',
    fontWeight: '700',
    height: 36,
    justifyContent: 'center',
    lineHeight: 34,
    position: 'absolute',
    right: -28,
    textAlign: 'center',
    top: '42%',
    width: 36,
    zIndex: 1,
  },
  trophy: {
    fontSize: 56,
    lineHeight: 64,
  },
  summaryStack: {
    gap: Spacing.four,
  },
  dailyCompletionActions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.one,
    paddingHorizontal: Spacing.two,
  },
  shareCard: {
    alignItems: 'center',
    alignSelf: 'stretch',
    backgroundColor: '#173E32',
    borderRadius: 22,
    gap: Spacing.three,
    padding: Spacing.five,
  },
  shareBrand: {
    color: '#B9D29C',
    letterSpacing: 1.8,
  },
  shareBrandRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
  },
  shareScore: {
    color: '#FFF8E7',
  },
  shareCardText: {
    color: '#C9DCCB',
    textAlign: 'center',
  },
  shareEmojiGrid: {
    color: '#FFF8E7',
    fontSize: 19,
    lineHeight: 28,
    textAlign: 'center',
  },
  devReplayButton: {
    color: '#A84732',
    padding: Spacing.two,
    textAlign: 'center',
  },
  breakdown: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    justifyContent: 'center',
  },
  breakdownSection: {
    gap: Spacing.two,
  },
  shareDivider: {
    alignSelf: 'stretch',
    backgroundColor: '#D8DADD',
    height: 1,
    marginVertical: Spacing.two,
  },
  scoreTile: {
    alignItems: 'center',
    backgroundColor: '#FFF1D5',
    borderRadius: 12,
    minWidth: 48,
    padding: Spacing.two,
  },
});
