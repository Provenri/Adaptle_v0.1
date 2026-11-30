import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { PremiseQuestion } from './premise-question';
import { StoryPremise } from './story-premise';
import { ThemedText } from './themed-text';

import { Depth, Spacing } from '@/constants/theme';
import { fetchAdaptationPractice, shouldResolvePracticeAdaptation } from '@/lib/daily-puzzle';
import { resolvePracticeAdaptation } from '@/lib/supabase';
import { getRoundPotential } from '@/lib/game-engine';
import { sharePracticeChallenge } from '@/lib/practice-sharing';
import { useScores } from '@/providers/app-data-provider';
import { localStorage } from '@/lib/local-storage';

export function AdaptationPractice({
  isbn13,
  title,
  author,
  tmdbId,
  onClose,
}: {
  isbn13: string;
  title: string;
  author: string;
  tmdbId?: number;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: ['adaptation-practice', isbn13, title, author, tmdbId],
    queryFn: async ({ signal }) => {
      try {
        return await fetchAdaptationPractice(isbn13, title, author, tmdbId, undefined, signal);
      } catch (error) {
        if (!shouldResolvePracticeAdaptation(error)) throw error;
        const resolved = await resolvePracticeAdaptation(isbn13, title, author, signal);
        if (!resolved) throw new Error('This book does not have a playable screen adaptation.');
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
  const [reaction, setReaction] = useState<'like' | 'dislike' | null>(() =>
    localStorage.get<'like' | 'dislike'>(`practice-reaction-${isbn13}`)
  );
  const { savePracticeScore } = useScores();
  const scoreSaved = useRef(false);

  useEffect(() => {
    if (!selected || !query.data || scoreSaved.current) return;
    scoreSaved.current = true;
    savePracticeScore({
      id: `${query.data.details.isbn13}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      isbn13: query.data.details.isbn13,
      points:
        selected === query.data.correctChoiceId ? getRoundPotential(hintsUsed) : 0,
      completedAt: new Date().toISOString(),
    });
  }, [hintsUsed, query.data, savePracticeScore, selected]);

  if (query.isPending) {
    return <PracticeStatus text="Preparing adaptation practice…" onClose={onClose} />;
  }
  if (query.isError || !query.data) {
    return (
      <PracticeStatus
        text={query.error instanceof Error ? query.error.message : 'Practice is unavailable.'}
        onClose={onClose}
      />
    );
  }

  const { choices, correctChoiceId, details } = query.data;
  if (selected) {
    const correct = selected === correctChoiceId;
    const points = correct ? getRoundPotential(hintsUsed) : 0;
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <ThemedText type="smallBold" style={styles.label}>
          PRACTICE RESULT
        </ThemedText>
        <ThemedText type="subtitle" style={styles.centered}>
          {correct ? 'Correct match!' : 'Not quite this time'}
        </ThemedText>
        <ThemedText type="smallBold" style={correct ? styles.correct : styles.wrong}>
          +{points} / 3 practice points
        </ThemedText>
        <View style={styles.reveal}>
          {details.moviePosterPath ? (
            <Image
              contentFit="cover"
              source={{ uri: `https://image.tmdb.org/t/p/w342${details.moviePosterPath}` }}
              style={styles.poster}
            />
          ) : null}
          <View style={styles.revealCopy}>
            <ThemedText type="smallBold">
              {details.movieTitle} ({details.releaseYear})
            </ThemedText>
            {details.cast ? <ThemedText type="small">Cast: {details.cast}</ThemedText> : null}
            {details.characters ? (
              <ThemedText type="small">Characters: {details.characters}</ThemedText>
            ) : null}
          </View>
        </View>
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
          <PracticeAction
            accessibilityLabel="Like practice"
            icon="like"
            label="Like"
            selected={reaction === 'like'}
            onPress={() => {
              const next = reaction === 'like' ? null : 'like';
              setReaction(next);
              if (next) localStorage.set(`practice-reaction-${details.isbn13}`, next);
              else localStorage.remove(`practice-reaction-${details.isbn13}`);
            }}
          />
          <PracticeAction
            accessibilityLabel="Dislike practice"
            icon="dislike"
            label="Dislike"
            selected={reaction === 'dislike'}
            onPress={() => {
              const next = reaction === 'dislike' ? null : 'dislike';
              setReaction(next);
              if (next) localStorage.set(`practice-reaction-${details.isbn13}`, next);
              else localStorage.remove(`practice-reaction-${details.isbn13}`);
            }}
          />
          <PracticeAction
            accessibilityLabel="Share practice"
            icon="share"
            label="Share"
            accent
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
          <PracticeAction
            accessibilityLabel="Close practice"
            icon="close"
            label="Close"
            onPress={onClose}
          />
        </View>
        {shareError ? (
          <ThemedText accessibilityRole="alert" type="small" style={styles.wrong}>
            {shareError}
          </ThemedText>
        ) : null}
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <ThemedText type="smallBold" style={styles.label}>
        PRACTICE · {getRoundPotential(hintsUsed)} PTS
      </ThemedText>
      <PremiseQuestion
        details={details}
        hintsUsed={hintsUsed}
        key={details.isbn13}
        choices={choices}
        onHint={() => setHintsUsed((used) => used + 1)}
        onAnswer={setSelected}
      />
      <PracticeButton label="Cancel practice" onPress={onClose} secondary />
    </ScrollView>
  );
}

function PracticeStatus({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <View style={styles.status}>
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
      style={[
        styles.button,
        accent && styles.buttonAccent,
        secondary && styles.buttonSecondary,
      ]}>
      <ThemedText
        type="smallBold"
        style={secondary ? styles.buttonSecondaryText : styles.buttonText}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

function PracticeAction({
  accessibilityLabel,
  icon,
  label,
  onPress,
  accent = false,
  selected = false,
}: {
  accessibilityLabel: string;
  icon: 'like' | 'dislike' | 'share' | 'close';
  label: string;
  onPress: () => void;
  accent?: boolean;
  selected?: boolean;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        accent && styles.actionButtonAccent,
        selected && styles.actionButtonSelected,
        pressed && styles.actionButtonPressed,
      ]}>
      <PracticeActionIcon type={icon} />
      <ThemedText type="smallBold" style={styles.actionButtonText}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

function PracticeActionIcon({ type }: { type: 'like' | 'dislike' | 'share' | 'close' }) {
  if (type === 'close') {
    return (
      <Svg aria-hidden fill="none" height={20} viewBox="0 0 24 24" width={20}>
        <Path d="m6 6 12 12M18 6 6 18" stroke="#FFFFFF" strokeLinecap="round" strokeWidth="2" />
      </Svg>
    );
  }
  if (type === 'share') {
    return (
      <Svg aria-hidden fill="none" height={20} viewBox="0 0 24 24" width={20}>
        <Path d="m8.7 10.6 6.6-3.8M8.7 13.4l6.6 3.8" stroke="#FFFFFF" strokeWidth="2" />
        <Circle cx="6" cy="12" r="3" stroke="#FFFFFF" strokeWidth="2" />
        <Circle cx="18" cy="5" r="3" stroke="#FFFFFF" strokeWidth="2" />
        <Circle cx="18" cy="19" r="3" stroke="#FFFFFF" strokeWidth="2" />
      </Svg>
    );
  }
  return (
    <Svg
      aria-hidden
      fill="none"
      height={20}
      style={type === 'dislike' ? styles.dislikeIcon : undefined}
      viewBox="0 0 24 24"
      width={20}>
      <Path
        d="M7 10v10H3V10h4Zm0 0 4-7c.8 0 2 .7 2 2v3h5.2a2 2 0 0 1 2 2.4l-1.4 7A3.2 3.2 0 0 1 15.7 20H7"
        stroke="#FFFFFF"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  content: { gap: Spacing.three, padding: Spacing.four },
  status: {
    alignItems: 'center',
    flex: 1,
    gap: Spacing.four,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  label: { color: '#117579', letterSpacing: 0.8, textTransform: 'uppercase' },
  centered: { textAlign: 'center' },
  correct: { color: '#2F7D5D', textAlign: 'center' },
  wrong: { color: '#A84732', textAlign: 'center' },
  reveal: {
    ...Depth.raised,
    backgroundColor: '#F8F4EE',
    borderRadius: 16,
    flexDirection: 'row',
    gap: Spacing.three,
    padding: Spacing.three,
  },
  poster: { ...Depth.surface, aspectRatio: 2 / 3, borderRadius: 8, width: 90 },
  revealCopy: { flex: 1, gap: Spacing.one },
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
  actionButton: {
    ...Depth.surface,
    alignItems: 'center',
    backgroundColor: '#173E32',
    borderRadius: 14,
    flex: 1,
    gap: Spacing.one,
    justifyContent: 'center',
    minHeight: 64,
    paddingHorizontal: Spacing.one,
    paddingVertical: Spacing.two,
  },
  actionButtonAccent: { backgroundColor: '#A84732' },
  actionButtonSelected: { backgroundColor: '#117579' },
  actionButtonPressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
  actionButtonText: { color: '#FFFFFF', textAlign: 'center' },
  dislikeIcon: { transform: [{ rotate: '180deg' }] },
});
