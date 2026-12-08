import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { PremiseQuestion } from './premise-question';
import { ResultAnnouncement } from './result-announcement';
import { StoryPremise } from './story-premise';
import { ThemedText } from './themed-text';

import { Depth, Spacing } from '@/constants/theme';
import { fetchAdaptationPractice, shouldResolvePracticeAdaptation } from '@/lib/daily-puzzle';
import { resolvePracticeAdaptation, restoreLibraryBookForPractice } from '@/lib/supabase';
import { getRoundPotential } from '@/lib/game-engine';
import { sharePracticeChallenge } from '@/lib/practice-sharing';
import { useScores } from '@/providers/app-data-provider';
import { CompletionAction } from './completion-action';
import { ArtworkAttribution } from './artwork-attribution';
import type { BookCandidate, Recommendation } from '@/data/library-data';

export function AdaptationPractice({
  isbn13,
  title,
  author,
  tmdbId,
  savedInLibrary = false,
  recommendation,
  preparedTarget,
  embedded = false,
  onClose,
}: {
  isbn13: string;
  title: string;
  author: string;
  tmdbId?: number;
  savedInLibrary?: boolean;
  recommendation?: Recommendation | null;
  preparedTarget?: BookCandidate;
  embedded?: boolean;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: ['adaptation-practice', isbn13, title, author, tmdbId, savedInLibrary],
    queryFn: async ({ signal }) => {
      try {
        return await fetchAdaptationPractice(
          isbn13,
          title,
          author,
          tmdbId,
          preparedTarget,
          signal
        );
      } catch (error) {
        if (!shouldResolvePracticeAdaptation(error)) throw error;
        let lookupError = error;
        if (savedInLibrary) {
          await restoreLibraryBookForPractice(isbn13, signal, recommendation);
          try {
            return await fetchAdaptationPractice(
              isbn13,
              title,
              author,
              tmdbId,
              preparedTarget,
              signal
            );
          } catch (retryError) {
            if (!shouldResolvePracticeAdaptation(retryError)) throw retryError;
            lookupError = retryError;
          }
        }
        const resolved = await resolvePracticeAdaptation(isbn13, title, author, signal);
        if (!resolved) throw lookupError;
        return fetchAdaptationPractice(
          resolved.isbn13,
          resolved.title,
          resolved.author,
          resolved.tmdbId,
          resolved,
          signal
        );
      }
    },
  });
  const [hintsUsed, setHintsUsed] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const { savePracticeScore } = useScores();
  const scoreSaved = useRef(false);
  const scrollView = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    if (!selected || !query.data || scoreSaved.current) return;
    scoreSaved.current = true;
    const correct = selected === query.data.correctChoiceId;
    const points = correct ? getRoundPotential(hintsUsed) : 0;
    savePracticeScore({
      id: `${query.data.details.isbn13}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      isbn13: query.data.details.isbn13,
      points,
      completedAt: new Date().toISOString(),
    });
  }, [hintsUsed, query.data, savePracticeScore, selected]);

  if (query.isPending) {
    return (
      <PracticeStatus text="Preparing adaptation practice…" onClose={onClose} embedded={embedded} />
    );
  }
  if (query.isError || !query.data) {
    return (
      <PracticeStatus
        text={query.error instanceof Error ? query.error.message : 'Practice is unavailable.'}
        onClose={onClose}
        embedded={embedded}
      />
    );
  }

  const { choices, correctChoiceId, details } = query.data;
  const correct = selected === correctChoiceId;
  const points = correct ? getRoundPotential(hintsUsed) : 0;
  const result = selected ? (
    <View style={styles.result}>
      <ThemedText type="subtitle" style={styles.centered}>
        {correct ? 'Correct match!' : 'Not quite this time'}
      </ThemedText>
      <ThemedText type="smallBold" style={correct ? styles.correct : styles.wrong}>
        +{points} / 3 practice points
      </ThemedText>
      <View style={styles.correctAnswer}>
        <ThemedText type="smallBold" style={styles.correctAnswerLabel}>
          Correct premise
        </ThemedText>
        <ThemedText type="small">
          {choices.find((choice) => choice.id === correctChoiceId)?.label ?? details.premiseShort}
        </ThemedText>
      </View>
      <StoryPremise text={details.storyPremise} />
      <View style={styles.completionActions}>
        <CompletionAction
          accessibilityLabel="Share practice"
          icon="share"
          label="Share"
          accent
          subtle
          onPress={() => {
            setShareError(null);
            void sharePracticeChallenge({
              isbn13: details.isbn13,
              title: details.title,
              author: details.author,
              movieTitle: details.movieTitle,
              tmdbId: details.tmdbId ?? undefined,
            }).catch((error) =>
              setShareError(error instanceof Error ? error.message : 'Unable to share practice.')
            );
          }}
        />
        <CompletionAction
          accessibilityLabel="Close practice"
          icon="close"
          label="Close"
          subtle
          onPress={onClose}
        />
      </View>
      <ArtworkAttribution publisher={details.bookCoverPublisher} />
      {shareError ? (
        <ThemedText accessibilityRole="alert" type="small" style={styles.wrong}>
          {shareError}
        </ThemedText>
      ) : null}
    </View>
  ) : undefined;

  return (
    <ScrollView
      ref={scrollView}
      contentContainerStyle={[styles.content, embedded && styles.embeddedContent]}>
      <ResultAnnouncement
        message={
          selected
            ? `${correct ? 'Correct match' : 'Not quite this time'}. ${points} practice points.`
            : undefined
        }
      />
      <ThemedText type="smallBold" style={styles.label}>
        {selected ? 'PRACTICE RESULT' : `PRACTICE · ${getRoundPotential(hintsUsed)} PTS`}
      </ThemedText>
      <PremiseQuestion
        details={details}
        hintsUsed={hintsUsed}
        key={details.isbn13}
        choices={choices}
        onHint={() => setHintsUsed((used) => used + 1)}
        onAnswer={(choiceId) => {
          scrollView.current?.scrollTo({ y: 0, animated: true });
          setSelected(choiceId);
        }}
        result={result}
      />
      {!selected ? (
        <View style={styles.completionActions}>
          <CompletionAction
            accessibilityLabel="Close practice"
            icon="close"
            label="Close"
            subtle
            onPress={onClose}
          />
        </View>
      ) : null}
    </ScrollView>
  );
}

function PracticeStatus({
  text,
  onClose,
  embedded,
}: {
  text: string;
  onClose: () => void;
  embedded: boolean;
}) {
  return (
    <View style={[styles.status, embedded && styles.embeddedContent]}>
      <ThemedText type="subtitle" style={styles.centered}>
        {text}
      </ThemedText>
      <PracticeButton label="Close" onPress={onClose} />
    </View>
  );
}

function PracticeButton({
  label,
  onPress,
  accent = false,
  secondary = false,
}: {
  label: string;
  onPress: () => void;
  accent?: boolean;
  secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.button, accent && styles.buttonAccent, secondary && styles.buttonSecondary]}>
      <ThemedText
        type="smallBold"
        style={secondary ? styles.buttonSecondaryText : styles.buttonText}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { gap: Spacing.three, padding: Spacing.four, paddingHorizontal: Spacing.three },
  embeddedContent: { paddingHorizontal: 0 },
  status: {
    alignItems: 'center',
    flex: 1,
    gap: Spacing.four,
    justifyContent: 'center',
    padding: Spacing.four,
    paddingHorizontal: Spacing.three,
  },
  label: { color: '#117579', letterSpacing: 0.8, textTransform: 'uppercase' },
  centered: { textAlign: 'center' },
  correct: { color: '#2F7D5D', textAlign: 'center' },
  wrong: { color: '#A84732', textAlign: 'center' },
  result: { gap: Spacing.three },
  correctAnswer: {
    ...Depth.surface,
    backgroundColor: '#E6F1ED',
    borderColor: '#B8C9BD',
    borderRadius: 14,
    borderWidth: 1,
    gap: Spacing.one,
    padding: Spacing.three,
  },
  correctAnswerLabel: {
    color: '#117579',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  button: {
    ...Depth.raised,
    alignItems: 'center',
    backgroundColor: '#173E32',
    borderRadius: 999,
    padding: Spacing.three,
  },
  buttonText: { color: '#FFFFFF' },
  buttonAccent: { backgroundColor: '#A84732' },
  buttonSecondary: { backgroundColor: 'transparent', borderColor: '#173E32', borderWidth: 1 },
  buttonSecondaryText: { color: '#173E32' },
  completionActions: { flexDirection: 'row', gap: Spacing.two },
});
