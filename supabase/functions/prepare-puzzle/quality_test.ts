import { assertThrows } from 'jsr:@std/assert';

import { validateGeneratedPuzzle } from './quality.ts';

const validPuzzle = {
  story_premise:
    'A stranded traveler must cross a dangerous wilderness before a distant rescue window closes for good.',
  setting_hint: 'A remote wilderness at night',
  character_hint: 'A determined traveler and a wary guide',
  premise_short: 'A stranded traveler seeks rescue across hostile terrain.',
  premise_decoys: [
    'A mountain guide protects a town from an invading army.',
    'A pilot uncovers a conspiracy inside a remote outpost.',
  ],
  premise_keywords: ['stranded traveler', 'hostile terrain'],
};

Deno.test('validates complete spoiler-safe puzzle structure', () => {
  const result = validateGeneratedPuzzle(validPuzzle);
  if (result.premise_decoys.length !== 2) throw new Error('Expected two decoys');
});

Deno.test('rejects duplicate premise choices', () => {
  assertThrows(() =>
    validateGeneratedPuzzle({
      ...validPuzzle,
      premise_decoys: [
        validPuzzle.premise_short,
        validPuzzle.premise_decoys[1],
      ],
    })
  );
});

Deno.test('rejects oversized generated fields instead of truncating them', () => {
  assertThrows(() =>
    validateGeneratedPuzzle({
      ...validPuzzle,
      premise_short: 'x'.repeat(71),
    })
  );
});

Deno.test('allows initial long decoys before the review pass', () => {
  const result = validateGeneratedPuzzle({
    ...validPuzzle,
    premise_decoys: [
      'A large expedition uncovers a forgotten civilization beneath an isolated polar station.',
      'A gifted engineer travels across a distant moon to rescue a stranded research crew.',
    ],
  }, { validateDecoyLength: false });
  if (result.premise_decoys.length !== 2) throw new Error('Expected two decoys');
});

Deno.test('rejects decoys from an unrelated story world', () => {
  assertThrows(() =>
    validateGeneratedPuzzle({
      ...validPuzzle,
      premise_decoys: [
        'A surgeon uncovers corruption inside a seaside hospital.',
        'A detective tracks art thieves through Victorian London.',
      ],
    })
  );
});
