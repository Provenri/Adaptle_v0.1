import { describe, expect, it } from "vitest";

import { normalizeWork } from "../steps/catalog-expansion.js";
import {
  rankNewestPair,
  selectNewestAbsentPairs,
} from "../steps/popular-catalog-batch.js";

export function classifyCandidate(
  title: string,
  author: string,
  isbn13: string,
  existing: Array<{ isbn13: string; book_title: string; author: string }>,
): "WORK_ALREADY_PRESENT" | "ISBN_ALREADY_PRESENT" | "NEW_WORK" {
  const existingIsbns = new Set(existing.map((row) => row.isbn13));
  const existingWorks = new Set(
    existing.map((row) => normalizeWork(row.book_title, row.author)),
  );
  const identity = normalizeWork(title, author);
  if (existingWorks.has(identity)) return "WORK_ALREADY_PRESENT";
  if (existingIsbns.has(isbn13)) return "ISBN_ALREADY_PRESENT";
  return "NEW_WORK";
}

describe("popular catalogue work-level deduplication", () => {
  it("rejects an alternate ISBN for an existing normalized title and author", () => {
    const existing = [
      {
        isbn13: "9780698170919",
        book_title: "A Christmas Carol",
        author: "Charles Dickens",
      },
    ];

    expect(
      classifyCandidate(
        "A Christmas Carol",
        "Charles Dickens",
        "9780143122494",
        existing,
      ),
    ).toBe("WORK_ALREADY_PRESENT");
  });

  it("ranks genuinely absent works by newest release year", () => {
    const pairs = selectNewestAbsentPairs([
      { movieReleaseYear: 2024, sourceNotability: 90 },
      { movieReleaseYear: 2026, sourceNotability: 10 },
      { movieReleaseYear: 2025, sourceNotability: 80 },
    ], 3);

    expect(pairs.map((pair) => pair.movieReleaseYear)).toEqual([2026, 2025, 2024]);
  });

  it("uses popularity only to break equal release years", () => {
    const newer = { movieReleaseYear: 2026, sourceNotability: 10 };
    const popular = { movieReleaseYear: 2026, sourceNotability: 100 };

    expect(rankNewestPair(newer, popular)).toBeGreaterThan(0);
  });
});
