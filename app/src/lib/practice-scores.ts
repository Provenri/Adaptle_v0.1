export type PracticeScore = {
  id: string;
  isbn13: string;
  points: number;
  completedAt: string;
};

export function mergePracticeScores<Local extends readonly PracticeScore[]>(
  local: Local,
  incoming: readonly PracticeScore[]
): Local | PracticeScore[] {
  const byId = new Map(local.map((score) => [score.id, score]));
  for (const score of incoming) {
    if (!byId.has(score.id)) byId.set(score.id, score);
  }
  const merged = [...byId.values()].sort((a, b) => b.completedAt.localeCompare(a.completedAt));
  return merged.length === local.length && merged.every((score, index) => score === local[index])
    ? local
    : merged;
}
