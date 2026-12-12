import { mergePracticeScores, type PracticeScore } from '@/lib/practice-scores';

describe('practice score merging', () => {
  it('keeps attempts by ID and sorts newest first', () => {
    const older: PracticeScore = {
      id: 'older',
      isbn13: '9780000000001',
      points: 2,
      completedAt: '2026-11-28T20:00:00.000Z',
    };
    const newer: PracticeScore = {
      id: 'newer',
      isbn13: '9780000000002',
      points: 3,
      completedAt: '2026-11-28T21:00:00.000Z',
    };
    expect(mergePracticeScores([older], [newer, older])).toEqual([newer, older]);
  });

  it('reuses normalized attempts when incoming IDs are already saved', () => {
    const score: PracticeScore = {
      id: 'saved',
      isbn13: '9780000000001',
      points: 2,
      completedAt: '2026-11-28T20:00:00.000Z',
    };
    const local: readonly PracticeScore[] = [score];
    expect(mergePracticeScores(local, [{ ...score }])).toBe(local);
    expect(mergePracticeScores(local, [{ ...score, points: 3 }])).toBe(local);
    expect(mergePracticeScores(local, [])).toBe(local);
    const empty: PracticeScore[] = [];
    expect(mergePracticeScores(empty, [])).toBe(empty);
  });

  it('still sorts and deduplicates local attempts on an otherwise unchanged merge', () => {
    const older: PracticeScore = {
      id: 'older',
      isbn13: '9780000000001',
      points: 2,
      completedAt: '2026-11-28T20:00:00.000Z',
    };
    const newer = { ...older, id: 'newer', completedAt: '2026-11-28T21:00:00.000Z' };
    const duplicate = { ...older, points: 3 };
    const local = [older, newer, duplicate];
    const result = mergePracticeScores(local, [{ ...newer }]);
    expect(result).toEqual([newer, duplicate]);
    expect(result).not.toBe(local);
    expect(local).toEqual([older, newer, duplicate]);
    expect(mergePracticeScores(result, [])).toBe(result);
  });
});
