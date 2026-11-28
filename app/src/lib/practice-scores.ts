export type PracticeScore = {
  id: string;
  isbn13: string;
  points: number;
  completedAt: string;
};

export function mergePracticeScores(
  local: readonly PracticeScore[],
  incoming: readonly PracticeScore[]
): PracticeScore[] {
  const byId = new Map(local.map((score) => [score.id, score]));
  for (const score of incoming) {
    if (!byId.has(score.id)) byId.set(score.id, score);
  }
  return [...byId.values()].sort((a, b) => b.completedAt.localeCompare(a.completedAt));
}
