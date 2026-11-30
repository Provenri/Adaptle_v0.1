export type GeneratedPuzzle = {
  story_premise: string;
  setting_hint: string;
  character_hint: string;
  premise_short: string;
  premise_decoys: string[];
  premise_keywords: string[];
};

export function validateGeneratedPuzzle(
  value: unknown,
  options: { validateDecoyLength?: boolean } = {},
): GeneratedPuzzle {
  if (!value || typeof value !== 'object') throw new Error('Generated puzzle is not an object');
  const raw = value as Record<string, unknown>;
  const puzzle: GeneratedPuzzle = {
    story_premise: requiredLine(raw.story_premise, 240),
    setting_hint: requiredLine(raw.setting_hint, 120),
    character_hint: requiredLine(raw.character_hint, 160),
    premise_short: requiredLine(raw.premise_short, 70),
    premise_decoys: requiredStringArray(
      raw.premise_decoys,
      2,
      options.validateDecoyLength === false ? 240 : 70,
    ),
    premise_keywords: requiredStringArray(raw.premise_keywords, 4, 24),
  };
  const labels = [puzzle.premise_short, ...puzzle.premise_decoys].map(normalizeLabel);
  if (
    wordCount(puzzle.story_premise) < 14 ||
    wordCount(puzzle.story_premise) > 24 ||
    puzzle.setting_hint.length < 3 ||
    puzzle.character_hint.length < 3 ||
    puzzle.premise_short.length < 8 ||
    puzzle.premise_decoys.length !== 2 ||
    puzzle.premise_keywords.length < 2 ||
    new Set(labels).size !== 3 ||
    (options.validateDecoyLength !== false &&
      puzzle.premise_decoys.some((decoy) => {
        const ratio = decoy.length / puzzle.premise_short.length;
        return ratio < 0.6 || ratio > 1.5;
      })) ||
    (options.validateDecoyLength !== false &&
      puzzle.premise_decoys.some(
        (decoy) =>
          !hasRelevantAnchor(
            decoy,
            `${puzzle.premise_short} ${puzzle.setting_hint} ${puzzle.character_hint}`,
          ),
      ))
  ) {
    throw new Error('Generated puzzle content failed validation');
  }
  return puzzle;
}

function requiredLine(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') throw new Error('Generated puzzle contains a non-string field');
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (!normalized || normalized.length > maxLength) {
    throw new Error('Generated puzzle contains an invalid field length');
  }
  return normalized;
}

function requiredStringArray(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > maxItems) {
    throw new Error('Generated puzzle contains an invalid list');
  }
  return value.map((item) => requiredLine(item, maxLength));
}

function normalizeLabel(value: string): string {
  return value.toLocaleLowerCase().trim();
}

function wordCount(value: string): number {
  return value.trim().split(/\s+/).filter(Boolean).length;
}

function hasRelevantAnchor(decoy: string, reference: string): boolean {
  const stopWords = new Set([
    'about',
    'after',
    'alone',
    'another',
    'before',
    'being',
    'broad',
    'could',
    'from',
    'have',
    'into',
    'must',
    'only',
    'their',
    'there',
    'these',
    'they',
    'through',
    'using',
    'with',
    'world',
  ]);
  const stems = (value: string) =>
    new Set(
      value
        .toLocaleLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .split(/\s+/)
        .filter((word) => word.length >= 5 && !stopWords.has(word))
        .map((word) => word.replace(/(?:ing|ers|ies|ed|s)$/u, '')),
    );
  const referenceStems = stems(reference);
  return [...stems(decoy)].some((word) => referenceStems.has(word));
}
