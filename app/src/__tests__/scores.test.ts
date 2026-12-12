import type { DailyPuzzle, GameState } from '@/lib/game-engine';
import {
  calculateStreak,
  createDailyScore,
  currentPuzzleDate,
  mergeDailyScores,
  type DailyScore,
} from '@/lib/scores';

describe('score history', () => {
  it('recognizes a persisted score as already completed for today', () => {
    const score = {
      puzzleDate: '2026-11-20',
      puzzleNumber: '1',
      totalPoints: 15,
      roundBreakdown: [3, 2, 1, 3, 3, 3],
      completedAt: '2026-11-20T18:00:00.000Z',
    };

    expect([score].find((item) => item.puzzleDate === '2026-11-20')).toEqual(score);
  });

  it.each([
    [['2026-11-19', '2026-11-18', '2026-11-17'], '2026-11-19', 3],
    [['2026-11-18', '2026-11-17'], '2026-11-19', 2],
    [['2026-11-17', '2026-11-16'], '2026-11-19', 0],
    [[], '2026-11-19', 0],
  ] as const)('calculates the current streak', (dates, today, expected) => {
    expect(
      calculateStreak(
        dates.map((puzzleDate) => ({ puzzleDate })),
        today
      )
    ).toBe(expected);
  });

  it('merges newer remote scores into local history by puzzle date', () => {
    const oldScore = {
      puzzleDate: '2026-11-18',
      puzzleNumber: '13',
      totalPoints: 10,
      roundBreakdown: [3, 2, 1, 0, 3, 1],
      completedAt: '2026-11-18T18:00:00.000Z',
    };
    const newerScore = { ...oldScore, totalPoints: 15, completedAt: '2026-11-18T19:00:00.000Z' };

    expect(mergeDailyScores([oldScore], [newerScore])).toEqual([newerScore]);
  });

  it('uses the Europe/Berlin calendar date near midnight UTC', () => {
    expect(currentPuzzleDate(new Date('2026-11-19T23:30:00.000Z'))).toBe('2026-11-20');
  });

  it('lazily reuses one formatter across Berlin midnight and daylight-saving changes', () => {
    const formatter = jest.spyOn(Intl, 'DateTimeFormat');
    try {
      jest.isolateModules(() => {
        const { currentPuzzleDate: getDate } =
          jest.requireActual<typeof import('@/lib/scores')>('@/lib/scores');
        expect(formatter).not.toHaveBeenCalled();
        const cases = [
          ['2026-01-14T22:59:59.999Z', '2026-01-14'],
          ['2026-01-14T23:00:00.000Z', '2026-01-15'],
          ['2026-07-14T21:59:59.999Z', '2026-07-14'],
          ['2026-07-14T22:00:00.000Z', '2026-07-15'],
          ['2026-03-29T00:59:59.999Z', '2026-03-29'],
          ['2026-03-29T01:00:00.000Z', '2026-03-29'],
          ['2026-03-29T21:59:59.999Z', '2026-03-29'],
          ['2026-03-29T22:00:00.000Z', '2026-03-30'],
          ['2026-10-25T00:59:59.999Z', '2026-10-25'],
          ['2026-10-25T01:00:00.000Z', '2026-10-25'],
          ['2026-10-25T22:59:59.999Z', '2026-10-25'],
          ['2026-10-25T23:00:00.000Z', '2026-10-26'],
        ] as const;
        for (const [instant, expected] of cases) {
          expect(getDate(new Date(instant))).toBe(expected);
        }
        expect(formatter).toHaveBeenCalledTimes(1);
      });
    } finally {
      formatter.mockRestore();
    }
  });

  it('reuses normalized history for identical, older, or empty incoming scores', () => {
    const score: DailyScore = {
      puzzleDate: '2026-11-20',
      puzzleNumber: '1',
      totalPoints: 15,
      roundBreakdown: [3, 2, 1, 3, 3, 3],
      completedAt: '2026-11-20T18:00:00.000Z',
    };
    const local: readonly DailyScore[] = [score];
    expect(mergeDailyScores(local, [{ ...score, roundBreakdown: [...score.roundBreakdown] }])).toBe(
      local
    );
    expect(mergeDailyScores(local, [{ ...score, completedAt: '2026-11-20T17:00:00.000Z' }])).toBe(
      local
    );
    expect(mergeDailyScores(local, [])).toBe(local);
    const empty: DailyScore[] = [];
    expect(mergeDailyScores(empty, [])).toBe(empty);
  });

  it('still sorts and deduplicates unchanged local history before reusing it', () => {
    const older: DailyScore = {
      puzzleDate: '2026-11-19',
      puzzleNumber: '1',
      totalPoints: 15,
      roundBreakdown: [3, 2, 1, 3, 3, 3],
      completedAt: '2026-11-19T18:00:00.000Z',
    };
    const newer = { ...older, puzzleDate: '2026-11-20' };
    const duplicate = { ...older, totalPoints: 12 };
    const local = [older, newer, duplicate];
    const result = mergeDailyScores(local, [{ ...newer }]);
    expect(result).toEqual([newer, duplicate]);
    expect(result).not.toBe(local);
    expect(local).toEqual([older, newer, duplicate]);
    expect(mergeDailyScores(result, [])).toBe(result);
  });

  it("attributes an overnight completion to the puzzle's scheduled date", () => {
    const puzzle = {
      id: '42',
      rounds: [],
      bonus: { id: 'bonus', correctChoiceId: 'connection', choices: [] },
    } satisfies DailyPuzzle;
    const state = {
      puzzle,
      phase: 'complete',
      roundIndex: 4,
      hintsUsed: 0,
      results: Array.from({ length: 6 }, (_, roundIndex) => ({
        roundIndex,
        correct: true,
        hintsUsed: 0,
        points: 3,
        selectedChoiceId: 'correct',
      })),
    } satisfies GameState;

    const score = createDailyScore(
      puzzle,
      state,
      new Date('2026-11-20T00:05:00.000Z'),
      '2026-11-19'
    );

    expect(score.puzzleDate).toBe('2026-11-19');
    expect(score.completedAt).toBe('2026-11-20T00:05:00.000Z');
  });
});
