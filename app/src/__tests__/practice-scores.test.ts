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
});
