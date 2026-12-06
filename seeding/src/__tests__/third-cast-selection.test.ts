import { describe, expect, it } from "vitest";

import {
  extractThirdCastCandidates,
  selectThirdCastCandidate,
  type ThirdCastRanking,
} from "../steps/third-cast-selection.js";
import type { TmdbCastCandidate } from "../types.js";

const candidates: TmdbCastCandidate[] = [
  { actor: "A", character: "Mentor", displayOrder: 2, gender: 2, profilePath: "/a.jpg" },
  { actor: "B", character: "Doctor", displayOrder: 3, gender: 1, profilePath: "/b.jpg" },
  { actor: "C", character: "Friend", displayOrder: 4, gender: 0, profilePath: "/c.jpg" },
  { actor: "D", character: "Guard", displayOrder: 5, gender: 1, profilePath: "/d.jpg" },
  { actor: "E", character: "Rival", displayOrder: 6, gender: 2, profilePath: "/e.jpg" },
  { actor: "F", character: "Extra", displayOrder: 7, gender: 1, profilePath: "/f.jpg" },
];

describe("extractThirdCastCandidates", () => {
  it("keeps the first two display credits and returns only the next five candidates", () => {
    const context = extractThirdCastCandidates(
      {
        credits: {
          cast: [
            { name: "Lead One", character: "Hero", order: 0, gender: 2 },
            { name: "Lead Two", character: "Partner", order: 1, gender: 2 },
            ...candidates.map((candidate) => ({
              name: candidate.actor,
              character: candidate.character,
              order: candidate.displayOrder,
              gender: candidate.gender,
              profile_path: candidate.profilePath,
            })),
          ],
        },
      },
      ["Lead One", "Lead Two"],
      ["Hero", "Partner"],
    );

    expect(context?.existingGenders).toEqual([2, 2]);
    expect(context?.candidates.map((candidate) => candidate.actor)).toEqual([
      "A",
      "B",
      "C",
      "D",
      "E",
    ]);
  });

  it("rejects changed lead credits instead of selecting a mismatched third actor", () => {
    expect(
      extractThirdCastCandidates(
        { credits: { cast: [{ name: "Different", character: "Hero", order: 0 }] } },
        ["Lead One", "Lead Two"],
        ["Hero", "Partner"],
      ),
    ).toBeNull();
  });
});

describe("selectThirdCastCandidate", () => {
  const scores = (values: number[]): ThirdCastRanking[] =>
    values.map((relevance, candidate_index) => ({
      candidate_index,
      relevance,
      reason: `candidate ${candidate_index}`,
    }));

  it("never lets gender diversity override higher premise relevance", () => {
    const selected = selectThirdCastCandidate(
      candidates.slice(0, 5),
      scores([3, 2, 1, 0, 0]),
      [2, 2],
    );
    expect(selected?.candidate.actor).toBe("A");
  });

  it("uses a different known gender as a tie-break and then display order", () => {
    const selected = selectThirdCastCandidate(
      candidates.slice(0, 5),
      scores([3, 3, 2, 1, 0]),
      [2, 2],
    );
    expect(selected?.candidate.actor).toBe("B");
  });

  it("uses TMDB display order when the top candidate gender is unknown", () => {
    const selected = selectThirdCastCandidate(
      candidates.slice(0, 5),
      scores([2, 1, 3, 2, 0]),
      [2, 2],
    );
    expect(selected?.candidate.actor).toBe("C");
  });

  it("does not add a third actor when every candidate is irrelevant", () => {
    expect(
      selectThirdCastCandidate(
        candidates.slice(0, 5),
        scores([0, 0, 0, 0, 0]),
        [2, 2],
      ),
    ).toBeNull();
  });

  it("does not add a third actor for only a weak premise match", () => {
    expect(
      selectThirdCastCandidate(
        candidates.slice(0, 5),
        scores([1, 1, 0, 0, 0]),
        [2, 2],
      ),
    ).toBeNull();
  });
});
