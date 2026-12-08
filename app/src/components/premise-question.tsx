import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { DailyRoundDetails } from '@/lib/daily-puzzle';
import type { GameChoice } from '@/lib/game-engine';
import { Colors, Depth, Spacing } from '@/constants/theme';
import { ThemedText } from './themed-text';
import { CompactWorkSummary } from './compact-work-summary';

export function PremiseQuestion({
  details,
  hintsUsed,
  choices,
  onHint,
  onAnswer,
  result,
}: {
  details: DailyRoundDetails;
  hintsUsed: number;
  choices: readonly GameChoice[];
  onHint: () => void;
  onAnswer: (choiceId: string) => void;
  result?: ReactNode;
}) {
  const [hintsExpanded, setHintsExpanded] = useState(false);

  return (
    <View style={styles.stack}>
      <View style={styles.workCard} testID="question-work-card">
        <CompactWorkSummary
          variant="question"
          title={details.title}
          movieTitle={details.movieTitle}
          movieYear={details.releaseYear}
          moviePosterPath={details.moviePosterPath}
          bookCoverUrl={details.bookCoverUrl}
          bookCoverPublisher={details.bookCoverPublisher}
          facts={{
            author: details.author,
            publicationYear: details.publicationYear,
            director: details.director,
            cast: details.cast,
            characters: details.characters,
            castProfilePaths: details.castProfilePaths,
            castMembers: details.castMembers,
          }}
        />
      </View>

      <View style={styles.prompt}>
        <ThemedText type="smallBold" style={styles.kicker}>
          What is the story&apos;s one-line premise?
        </ThemedText>
        {!result ? (
          <ThemedText type="small" themeColor="textSecondary">
            Choose the premise that belongs to this book and screen adaptation.
          </ThemedText>
        ) : null}
      </View>

      {result ? (
        result
      ) : (
        <>
          <View style={styles.section}>
            <Pressable
              accessibilityLabel="Need a clue?"
              accessibilityRole="button"
              accessibilityState={{ expanded: hintsExpanded }}
              onPress={() => setHintsExpanded((expanded) => !expanded)}
              style={({ pressed }) => [styles.hintToggle, pressed && styles.pressed]}>
              <ThemedText type="smallBold" style={styles.sectionTitle}>
                Need a clue?
              </ThemedText>
              <ThemedText type="smallBold" style={styles.hintToggleIcon}>
                {hintsExpanded ? '−' : '+'}
              </ThemedText>
            </Pressable>
            {hintsExpanded ? (
              <View style={styles.hintList}>
                <HintCard
                  number={1}
                  title="Setting"
                  unlocked={hintsUsed >= 1}
                  value={details.settingHint}
                  action={hintsUsed === 0 ? onHint : undefined}
                />
                <HintCard
                  number={2}
                  title="Character roles"
                  unlocked={hintsUsed >= 2}
                  value={details.characterHint}
                  action={hintsUsed === 1 ? onHint : undefined}
                />
                <HintCard
                  number={3}
                  title="Premise keywords"
                  unlocked={hintsUsed >= 3}
                  value={details.premiseKeywords.join(' · ')}
                  action={hintsUsed === 2 ? onHint : undefined}
                  actionLabel="Unlock final clue · 1 pt"
                />
              </View>
            ) : null}
          </View>

          <View style={styles.section}>
            <ThemedText type="smallBold" style={styles.sectionTitle}>
              Select the story premise
            </ThemedText>
            {choices.map((choice, index) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Answer ${String.fromCharCode(65 + index)}: ${choice.label}`}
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
        </>
      )}
    </View>
  );
}

function HintCard({
  number,
  title,
  unlocked,
  value,
  action,
  actionLabel,
}: {
  number: number;
  title: string;
  unlocked: boolean;
  value: string;
  action?: () => void;
  actionLabel?: string;
}) {
  return (
    <View style={[styles.hintCard, unlocked && styles.hintUnlocked]}>
      <View style={styles.hintCopy}>
        <ThemedText type="smallBold">
          {unlocked ? '✓' : '○'} Hint {number}: {title}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {unlocked ? value : 'Locked'}
        </ThemedText>
      </View>
      {action ? (
        <Pressable accessibilityRole="button" onPress={action} style={styles.hintButton}>
          <ThemedText type="smallBold" style={styles.lightText}>
            {actionLabel ?? 'Unlock · -1 pt'}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: Spacing.four },
  workCard: {
    ...Depth.raised,
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    flexDirection: 'row',
    gap: Spacing.three,
    padding: Spacing.two,
  },
  prompt: { gap: Spacing.one },
  kicker: { color: '#A84732', fontSize: 13, lineHeight: 18, textTransform: 'uppercase' },
  section: { gap: Spacing.two },
  sectionTitle: {
    color: '#117579',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  hintToggle: {
    ...Depth.surface,
    alignItems: 'center',
    backgroundColor: '#F4EEE6',
    borderRadius: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  hintToggleIcon: { color: '#117579', fontSize: 20, lineHeight: 24 },
  hintList: { gap: Spacing.two },
  hintCard: {
    ...Depth.surface,
    alignItems: 'center',
    backgroundColor: '#F4EEE6',
    borderRadius: 14,
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'space-between',
    padding: Spacing.three,
  },
  hintUnlocked: { borderColor: '#B8C9BD', borderWidth: 1 },
  hintCopy: { flex: 1, gap: Spacing.one },
  hintButton: {
    ...Depth.surface,
    backgroundColor: '#173E32',
    borderRadius: 999,
    padding: Spacing.two,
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
    backgroundColor: '#A84732',
    borderRadius: 999,
    height: 30,
    justifyContent: 'center',
    width: 30,
  },
  choiceText: { flex: 1 },
  lightText: { color: '#FFFFFF' },
  pressed: { opacity: 0.65, transform: [{ scale: 0.98 }] },
});
