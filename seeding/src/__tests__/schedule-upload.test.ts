import { describe, expect, it } from "vitest";

import {
  addDays,
  defaultStartDate,
  scheduleBooks,
  scheduleThreads,
  toCatalogRow,
  toThreadRow,
} from "../steps/schedule-upload.js";
import type { CommonThread, HintedBook } from "../types.js";

function makeBook(
  isbn13: string,
  overrides: Partial<HintedBook> = {},
): HintedBook {
  return {
    bookQid: "Q1",
    filmQid: "Q2",
    bookTitle: `Book ${isbn13}`,
    author: "Author",
    isbn13,
    movieTitle: "WD Movie",
    movieDirector: "WD Director",
    movieReleaseYear: 1990,
    sourceNotability: 0,
    tmdbId: 1,
    bookPublicationYear: 1980,
    subjects: [],
    genre: "Drama",
    coverTheme: "literary_terracotta",
    numberOfPages: 200,
    openLibraryWorkKey: "/works/OL1W",
    readingLogCount: 0,
    ratingsCount: 0,
    ratingsAverage: null,
    editionCount: 0,
    popularityScore: 0,
    tmdbTitle: "TMDB Movie",
    releaseYear: 1991,
    director: "TMDB Director",
    moviePosterPath: "/p.jpg",
    leadCharacters: ["A", "B"],
    leadActors: ["X", "Y"],
    leadProfilePaths: ["/x.jpg", null],
    leadActorGenders: [2, 1],
    tmdbThirdCastCandidates: [],
    settingHint: "setting",
    characterHint: "characters",
    storyPremise: "Two strangers pursue a dangerous truth.",
    premiseShort: "Two strangers pursue a dangerous truth.",
    premiseDecoys: [
      "Two rivals protect a secret from a dangerous enemy.",
      "Strangers race to recover what their town has lost.",
    ],
    premiseKeywords: ["strangers", "dangerous truth"],
    ...overrides,
  };
}

function makeThread(a: string, b: string): CommonThread {
  return {
    pairMode: "BOOK_PAIR",
    itemAIsbn13: a,
    itemBIsbn13: b,
    connectionCategory: "The Setting",
    connectionDetail: "Shared setting",
    decoy1Category: "The Plot",
    decoy1Detail: "decoy 1",
    decoy2Category: "The Author",
    decoy2Detail: "decoy 2",
  };
}

const isbn = (n: number) => `97800000000${String(n).padStart(2, "0")}`;

describe("addDays / defaultStartDate", () => {
  it("adds days across month boundaries", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("defaults to tomorrow in Berlin time", () => {
    // 23:30 UTC on Jan 1 is already Jan 2 in Berlin (UTC+1) -> tomorrow is Jan 3.
    expect(defaultStartDate(new Date("2026-01-01T23:30:00Z"))).toBe(
      "2026-01-03",
    );
    expect(defaultStartDate(new Date("2026-01-01T12:00:00Z"))).toBe(
      "2026-01-02",
    );
  });
});

describe("scheduleBooks", () => {
  it("schedules 5 books per day and excludes incomplete trailing days", () => {
    const books = Array.from({ length: 12 }, (_, i) => makeBook(isbn(i)));
    const { scheduled, leftover } = scheduleBooks(books, "2026-12-01");
    expect(scheduled).toHaveLength(10);
    expect(leftover).toHaveLength(2);
    expect(
      scheduled.slice(0, 5).every((s) => s.scheduledDate === "2026-12-01"),
    ).toBe(true);
    expect(
      scheduled.slice(5).every((s) => s.scheduledDate === "2026-12-02"),
    ).toBe(true);
  });
});

describe("scheduleThreads", () => {
  it("waits three days after both items are published", () => {
    const books = Array.from({ length: 10 }, (_, i) => makeBook(isbn(i)));
    const { scheduled } = scheduleBooks(books, "2026-12-01");
    const dates = new Map(
      scheduled.map((s) => [s.book.isbn13, s.scheduledDate]),
    );

    // isbn(7) is published on day 2 -> thread can't run on day 1.
    const threads = [makeThread(isbn(0), isbn(7))];
    const plan = scheduleThreads(threads, dates, "2026-12-01", 5);
    expect(plan.scheduled).toHaveLength(1);
    expect(plan.scheduled[0]?.scheduledDate).toBe("2026-12-05");
  });

  it("assigns at most one thread per day and reports unassignable threads", () => {
    const books = Array.from({ length: 5 }, (_, i) => makeBook(isbn(i)));
    const { scheduled } = scheduleBooks(books, "2026-12-01");
    const dates = new Map(
      scheduled.map((s) => [s.book.isbn13, s.scheduledDate]),
    );

    const threads = [
      makeThread(isbn(0), isbn(1)),
      makeThread(isbn(2), isbn(3)),
      makeThread(isbn(0), isbn(99)), // isbn(99) never scheduled -> unusable
    ];
    const plan = scheduleThreads(threads, dates, "2026-12-01", 4);
    expect(plan.scheduled).toHaveLength(1);
    expect(plan.unassigned).toHaveLength(2);
  });
});

describe("row mappers", () => {
  it("maps catalog rows with TMDB display fields and the scheduled date", () => {
    const row = toCatalogRow({
      book: makeBook(isbn(1)),
      scheduledDate: "2026-12-01",
    });

    expect(row).toMatchObject({
      isbn13: isbn(1),
      movie_title: "TMDB Movie",
      director: "TMDB Director",
      publication_year: 1980,
      release_year: 1991,
      lead_characters: ["A", "B"],
      lead_profile_paths: ["/x.jpg", null],
      lead_actor_genders: [2, 1],
      setting_hint: "setting",
      premise_short: "Two strangers pursue a dangerous truth.",
      premise_decoys: [
        "Two rivals protect a secret from a dangerous enemy.",
        "Strangers race to recover what their town has lost.",
      ],
      premise_keywords: ["strangers", "dangerous truth"],
      scheduled_date: "2026-12-01",
      metadata_source: "wikidata_openlibrary",
    });
  });

  describe("catalog expansion ranking", () => {
    it("prioritizes 2010+ releases before popular older adaptations", async () => {
      const { selectRecentFirstBatch } =
        await import("../steps/catalog-expansion.js");
      const books = [
        makeBook(isbn(900), {
          releaseYear: 1995,
          popularityScore: 6,
        }),
        makeBook(isbn(901), {
          releaseYear: 2012,
          popularityScore: 2,
        }),
        makeBook(isbn(902), {
          releaseYear: 2024,
          popularityScore: 1,
        }),
      ];

      expect(
        selectRecentFirstBatch(books, 3, 2010).map(
          (book) => book.isbn13,
        ),
      ).toEqual([isbn(902), isbn(901), isbn(900)]);
    });

    it("isolates expansion state by target, batch size, and film year", async () => {
      const { isExpansionStateCompatible } =
        await import("../steps/catalog-expansion.js");
      const state = {
        target: 1_500,
        batchSize: 100,
        filmYearFrom: 2010,
      };

      expect(
        isExpansionStateCompatible(state, 1_500, 100, 2010),
      ).toBe(true);
      expect(
        isExpansionStateCompatible(state, 1_500, 100, undefined),
      ).toBe(false);
      expect(
        isExpansionStateCompatible(state, 1_500, 50, 2010),
      ).toBe(false);
    });

    it("targets an eighty percent recent mix without excluding classics", async () => {
      const { isHybridMixReady, selectHybridBatch } =
        await import("../steps/catalog-expansion.js");
      const recent = Array.from({ length: 90 }, (_, index) =>
        makeBook(isbn(1000 + index), {
          releaseYear: 2000 + (index % 25),
          popularityScore: 4,
        }),
      );
      const classics = Array.from({ length: 20 }, (_, index) =>
        makeBook(isbn(2000 + index), {
          releaseYear: 1970 + index,
          popularityScore: 5.5,
        }),
      );
      const selected = selectHybridBatch([...classics, ...recent], 100);

      expect(isHybridMixReady(selected, 100)).toBe(true);
      expect(
        selected.filter((book) => (book.releaseYear ?? 0) >= 1996),
      ).toHaveLength(80);
      expect(
        selected.filter((book) => (book.releaseYear ?? 0) < 1996),
      ).toHaveLength(20);
      expect(isHybridMixReady([...recent.slice(0, 60), ...classics], 100)).toBe(
        false,
      );
    });

    describe("hybrid future scheduling", () => {
      it("creates complete 3 recent / 2 older days", async () => {
        const { createHybridPlan } =
          await import("../steps/hybrid-schedule.js");
        const recent = Array.from({ length: 9 }, (_, index) => ({
          isbn13: isbn(3000 + index),
          book_title: `Recent ${index}`,
          author: `Author ${index}`,
          genre: `Genre ${index}`,
          publication_year: 2000,
          release_year: 2000 + index,
          scheduled_date: null,
        }));
        const older = Array.from({ length: 6 }, (_, index) => ({
          isbn13: isbn(4000 + index),
          book_title: `Classic ${index}`,
          author: `Classic ${index}`,
          genre: `Classic genre ${index}`,
          publication_year: 1970 + index,
          release_year: 1970 + index,
          scheduled_date: null,
        }));
        const plan = createHybridPlan(
          [...recent, ...older],
          [],
          "2026-11-23",
          "test",
          3,
        );

        expect(plan.days).toHaveLength(3);
        for (const day of plan.days) {
          expect(day.books).toHaveLength(5);
          expect(day.recent).toBe(3);
          expect(day.older).toBe(2);
        }
      });
    });
  });

  it("maps thread rows", () => {
    const row = toThreadRow({
      thread: makeThread(isbn(1), isbn(2)),
      scheduledDate: "2026-12-03",
    });
    expect(row).toMatchObject({
      pair_mode: "BOOK_PAIR",
      item_a_isbn13: isbn(1),
      item_b_isbn13: isbn(2),
      connection_category: "The Setting",
      scheduled_date: "2026-12-03",
    });
  });
});
