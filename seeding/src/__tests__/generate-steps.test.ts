import { describe, expect, it } from "vitest";

import { buildPremisePrompt } from "../steps/backfill-story-premises.js";
import { buildHintPrompt, HINT_JSON_SCHEMA } from "../steps/generate-hints.js";
import {
  buildAdaptationUploadRows,
  buildComparisonPrompt,
  buildDifferencePrompt,
  COMPARISON_JSON_SCHEMA,
  COMPARISON_ONLY_JSON_SCHEMA,
  prioritizeWallDifferenceCandidates,
  selectDifferenceBackfillCandidates,
  selectComparisonCandidates,
  validateComparisonCopy,
  validateSpecificDifferenceCopy,
} from "../steps/adaptation-comparisons.js";
import {
  buildPremiseReviewPrompt,
  PREMISE_REVIEW_SCHEMA,
} from "../steps/premise-quality.js";
import {
  buildThreadPrompt,
  selectCandidatePairs,
  type CandidatePair,
} from "../steps/generate-threads.js";
import type { HintedBook } from "../types.js";
import { AdaptationComparisonSchema } from "../types.js";

function makeBook(overrides: Partial<HintedBook>): HintedBook {
  return {
    bookQid: "Q1",
    filmQid: "Q2",
    bookTitle: "Some Book",
    author: "Some Author",
    isbn13: "9780000000001",
    movieTitle: "Some Movie",
    movieDirector: "Some Director",
    movieReleaseYear: 1995,
    sourceNotability: 0,
    tmdbId: 1,
    bookPublicationYear: 1990,
    subjects: [],
    genre: null,
    coverTheme: "literary_terracotta",
    numberOfPages: null,
    openLibraryWorkKey: null,
    readingLogCount: 0,
    ratingsCount: 0,
    ratingsAverage: null,
    editionCount: 0,
    popularityScore: 0,
    tmdbTitle: "TMDB Canonical Title",
    releaseYear: 1996,
    director: "TMDB Credits Director",
    moviePosterPath: null,
    leadCharacters: ["Lead One", "Lead Two"],
    leadActors: ["Actor One"],
    leadProfilePaths: [null, null],
    leadActorGenders: [0, 0],
    tmdbThirdCastCandidates: [],
    settingHint: "A quiet town in 1990s America",
    characterHint: "A dreamer and a skeptic",
    storyPremise:
      "An unlikely pair confront a changing world and its hidden costs.",
    premiseShort: "A pair confronts a changing world and its hidden costs.",
    premiseDecoys: [
      "A pair hides a dangerous discovery from a changing world.",
      "Two rivals protect their home from an approaching disaster.",
    ],
    premiseKeywords: ["changing world", "hidden costs"],
    ...overrides,
  };
}

describe("buildHintPrompt", () => {
  it("builds story premises without third-party film metadata", () => {
    const prompt = buildPremisePrompt(
      "Do Androids Dream of Electric Sheep?",
      "Philip K. Dick",
    );
    expect(prompt).toContain("Do Androids Dream of Electric Sheep?");
    expect(prompt).toContain("Philip K. Dick");
    expect(prompt).not.toContain("Blade Runner");
    expect(prompt).toContain(
      "story_premise: a compelling spoiler-free premise",
    );
  });

  describe("adaptation comparisons", () => {
    const valid = {
      archetype: "REMIX",
      badge_label: "Different Stories",
      recommended_order: "EITHER",
      read_first_if: "You want its multi-voiced global account.",
      watch_first_if: "You want its focused survival mission.",
      one_line_verdict: "Shared premise, otherwise distinct stories.",
    };

    it("builds comparison prompts from trusted identity facts", () => {
      const prompt = buildComparisonPrompt({
        bookTitle: "World War Z",
        author: "Max Brooks",
        movieTitle: "World War Z",
        releaseYear: 2013,
        bookSynopsis:
          "A collection of interviews documents how people around the world confronted a global zombie crisis.",
        movieSynopsis:
          "A former investigator crosses countries seeking a way to contain a rapidly spreading outbreak.",
        bookSource: "GOOGLE_BOOKS",
      });
      expect(prompt).toContain('book "World War Z" by Max Brooks');
      expect(prompt).toContain('screen adaptation "World War Z" (2013)');
      expect(prompt).toContain("FAITHFUL_CONDENSED");
      expect(prompt).toContain("BOOK SOURCE (GOOGLE_BOOKS)");
      expect(prompt).toContain("MOVIE SOURCE (TMDB)");
      expect(prompt).toContain("global zombie crisis");
      expect(prompt).toContain(
        "Ground every factual claim in the supplied source excerpts",
      );
      expect(prompt).toContain("never quote, copy, closely paraphrase");
      expect(prompt).toContain("faster pacing");
    });

    it("requires the complete strict comparison schema", () => {
      expect(COMPARISON_JSON_SCHEMA.required).toEqual([
        "archetype",
        "badge_label",
        "recommended_order",
        "read_first_if",
        "watch_first_if",
        "one_line_verdict",
        "specific_differences",
      ]);
      expect(COMPARISON_JSON_SCHEMA.additionalProperties).toBe(false);
    });

    it("builds a comparison-only schema without specific differences", () => {
      const prompt = buildComparisonPrompt(
        {
          bookTitle: "World War Z",
          author: "Max Brooks",
          movieTitle: "World War Z",
          releaseYear: 2013,
          bookSynopsis: "A documented global zombie crisis.",
          movieSynopsis: "An investigator crosses countries during an outbreak.",
          bookSource: "GOOGLE_BOOKS",
        },
        false,
      );

      expect(prompt).toContain("Do not propose or return specific differences");
      expect(prompt).not.toContain("specific_differences:");
      expect(COMPARISON_ONLY_JSON_SCHEMA.required).not.toContain("specific_differences");
      expect(COMPARISON_ONLY_JSON_SCHEMA.additionalProperties).toBe(false);
    });

    it("rejects generic medium clichés and possible spoilers", () => {
      expect(() =>
        validateComparisonCopy({
          ...valid,
          watch_first_if:
            "You prefer faster pacing and a focused survival mission.",
        }),
      ).toThrow(/banned generic language/);
      expect(() =>
        validateComparisonCopy({
          ...valid,
          one_line_verdict: "In the end, the central character dies.",
        }),
      ).toThrow(/outcome or ending/);
      expect(() =>
        validateComparisonCopy({
          ...valid,
          one_line_verdict: "The movie is the definitive version.",
        }),
      ).toThrow(/subjective claim as fact/);
      expect(() =>
        validateComparisonCopy({
          ...valid,
          read_first_if:
            "You want the structurally complex narrative framework and its reframed thematic perspective in full.",
        }),
      ).toThrow(/complex language|18 words/);
      expect(() =>
        validateComparisonCopy({
          ...valid,
          one_line_verdict:
            "The supplied excerpts do not confirm later plot changes.",
        }),
      ).toThrow(/complex language/);
    });

    it("accepts specific spoiler-safe comparison copy", () => {
      expect(validateComparisonCopy(valid).archetype).toBe("REMIX");
    });

    it("validates concrete, distinct spoiler-free difference bullets", () => {
      const copy = validateComparisonCopy({
        ...valid,
        specific_differences: [
          {
            category: "CHARACTER",
            detail:
              "The film combines three interview subjects into one main investigator.",
          },
          {
            category: "TIMELINE",
            detail:
              "The book spans the worldwide outbreak; the film follows one week.",
          },
        ],
      });
      expect(copy.specific_differences).toHaveLength(2);

      expect(() =>
        validateComparisonCopy({
          ...valid,
          specific_differences: [
            {
              category: "PLOT",
              detail: "The story has a different structure in the film.",
            },
            {
              category: "PLOT",
              detail: "The film tells the same events in a shorter form.",
            },
          ],
        }),
      ).toThrow(/distinct categories/);
      expect(() =>
        validateComparisonCopy({
          ...valid,
          specific_differences: [
            {
              category: "ENDING",
              detail: "In the end, the central character dies.",
            },
          ],
        }),
      ).toThrow(/outcome or ending/);
      expect(() =>
        validateComparisonCopy({
          ...valid,
          specific_differences: [
            {
              category: "TONE",
              detail: "The film is faster and more detailed.",
            },
          ],
        }),
      ).toThrow(/too vague/);
    });

    it("rejects internal archetype names as user-facing badges", () => {
      expect(() =>
        validateComparisonCopy({
          ...valid,
          badge_label: "FAITHFUL_CONDENSED",
        }),
      ).toThrow(/user-facing text/);
    });

    it("skips existing comparisons and remembered source failures", () => {
      const books = ["one", "two", "three"].map((suffix) => ({
        isbn13: `978000000000${suffix}`,
        book_title: suffix,
        author: "Author",
        movie_title: "Movie",
        release_year: 2020,
        tmdb_id: 1,
      }));
      const selected = selectComparisonCandidates(
        books,
        new Set(["978000000000one"]),
        new Set(["978000000000two"]),
        20,
      );
      expect(selected.map((book) => book.book_title)).toEqual(["three"]);
    });

    it("can retry remembered source failures without selecting existing comparisons", () => {
      const books = ["one", "two", "three", "four"].map((suffix) => ({
        isbn13: `978000000000${suffix}`,
        book_title: suffix,
        author: "Author",
        movie_title: "Movie",
        release_year: 2020,
        tmdb_id: 1,
      }));
      const selected = selectComparisonCandidates(
        books,
        new Set(["978000000000one"]),
        new Set(["978000000000two"]),
        2,
        true,
      );

      expect(selected.map((book) => book.book_title)).toEqual(["two", "three"]);
    });

    it("selects only approved comparisons missing differences for a safe backfill", () => {
      const books = ["one", "two", "three"].map((suffix) => ({
        isbn13: `978000000000${suffix}`,
        book_title: suffix,
        author: "Author",
        movie_title: "Movie",
        release_year: 2020,
        tmdb_id: 1,
      }));
      const approved = new Set(["978000000000one", "978000000000two"]);
      const existingDifferences = new Set(["978000000000one"]);

      expect(
        selectDifferenceBackfillCandidates(
          books,
          approved,
          existingDifferences,
          undefined,
        ).map((book) => book.book_title),
      ).toEqual(["two"]);
      expect(
        selectDifferenceBackfillCandidates(
          books,
          approved,
          existingDifferences,
          undefined,
          true,
        ).map((book) => book.book_title),
      ).toEqual(["one", "two"]);
    });

    it("prioritizes existing Wall pairs for the pilot batch", () => {
      const books = ["one", "two", "three"].map((suffix) => ({
        isbn13: `978000000000${suffix}`,
        book_title: suffix,
        author: "Author",
        movie_title: "Movie",
        release_year: 2020,
        tmdb_id: 1,
      }));

      expect(
        prioritizeWallDifferenceCandidates(
          books,
          new Set(["978000000000three"]),
        ).map((book) => book.book_title),
      ).toEqual(["three", "one", "two"]);
    });

    it("builds a difference-only prompt and rejects spoiler details", () => {
      const prompt = buildDifferencePrompt({
        bookTitle: "Some Book",
        author: "Some Author",
        movieTitle: "Some Movie",
        releaseYear: 2020,
        bookSynopsis: "A book source synopsis with enough detail.",
        movieSynopsis: "A movie source synopsis with enough detail.",
        bookSource: "GOOGLE_BOOKS",
      });
      expect(prompt).toContain("up to 3 entries");
      expect(prompt).toContain("social-media-ready contrast");
      expect(prompt).toContain("Return only {\"specific_differences\":[...]}");
      expect(() =>
        validateSpecificDifferenceCopy({
          specific_differences: [
            {
              category: "ENDING",
              detail: "In the end, the central character survives.",
            },
          ],
        }),
      ).toThrow(/outcome or ending/);
      expect(() =>
        validateSpecificDifferenceCopy({
          specific_differences: [
            {
              category: "CHARACTER",
              detail:
                "The film adds a guide that the book excerpt does not mention.",
            },
          ],
        }),
      ).toThrow(/supplied sources/);
      expect(() =>
        validateSpecificDifferenceCopy({
          specific_differences: [
            {
              category: "PLOT",
              detail:
                "The film is loosely based on the same event but takes liberties with the comic.",
            },
          ],
        }),
      ).toThrow(/too vague/);
      expect(() =>
        validateSpecificDifferenceCopy({
          specific_differences: [
            {
              category: "TONE",
              detail:
                "The book's framing centers on family tension, while the film presents its story as a thriller.",
            },
          ],
        }),
      ).toThrow(/supplied sources/);
    });

    it("uploads difference-only checkpoints without replacing base comparison copy", () => {
      const approved = AdaptationComparisonSchema.parse({
        isbn13: "9780000000001",
        bookTitle: "Some Book",
        author: "Some Author",
        movieTitle: "Some Film",
        releaseYear: 2001,
        bookSource: "GOOGLE_BOOKS",
        movieSource: "TMDB",
        sourcesRetrievedAt: "2026-12-05T12:05:00.000Z",
        archetype: "REMIX",
        badgeLabel: "Different Stories",
        recommendedOrder: "EITHER",
        readFirstIf: "You want the source story's full structure.",
        watchFirstIf: "You want the film's focused structure.",
        oneLineVerdict: "Shared premise, distinct story structures.",
        specificDifferences: [
          {
            category: "CHARACTER",
            detail: "The film combines two investigators into one lead.",
          },
        ],
        updateScope: "DIFFERENCES_ONLY",
        editorialStatus: "APPROVED",
        contentVersion: 1,
        generatedAt: "2026-12-05T12:00:00.000Z",
        reviewedAt: "2026-12-05T13:00:00.000Z",
      });
      const upload = buildAdaptationUploadRows([approved]);

      expect(upload.comparisonRows).toEqual([]);
      expect(upload.differenceRows).toEqual([
        expect.objectContaining({
          isbn13: "9780000000001",
          category: "CHARACTER",
          detail: "The film combines two investigators into one lead.",
        }),
      ]);
      expect(
        buildAdaptationUploadRows([{ ...approved, updateScope: "FULL" }])
          .comparisonRows,
      ).toHaveLength(1);
    });

    it("requires an editorial review timestamp before approval", () => {
      const draft = {
        isbn13: "9780000000001",
        bookTitle: "Some Book",
        author: "Some Author",
        movieTitle: "Some Film",
        releaseYear: 2001,
        bookSource: "GOOGLE_BOOKS",
        movieSource: "TMDB",
        sourcesRetrievedAt: "2026-12-05T12:05:00.000Z",
        archetype: "REMIX",
        badgeLabel: "Different Stories",
        recommendedOrder: "EITHER",
        readFirstIf: "You want the source story's full structure.",
        watchFirstIf: "You want the film's focused structure.",
        oneLineVerdict: "Shared premise, distinct story structures.",
        editorialStatus: "APPROVED",
        contentVersion: 1,
        generatedAt: "2026-12-05T12:00:00.000Z",
        reviewedAt: null,
      };
      expect(() => AdaptationComparisonSchema.parse(draft)).toThrow(
        /reviewedAt/,
      );
      const approvedDraft = AdaptationComparisonSchema.parse({
        ...draft,
        reviewedAt: "2026-12-05T13:00:00.000Z",
      });
      expect(approvedDraft.editorialStatus).toBe("APPROVED");
      expect(approvedDraft.updateScope).toBe("FULL");
      expect(
        AdaptationComparisonSchema.parse({
          ...approvedDraft,
          movieSource: "MANUAL_RESEARCH",
        }).movieSource,
      ).toBe("MANUAL_RESEARCH");
    });
  });

  it("only contains book title and author — never TMDB movie data", () => {
    const prompt = buildHintPrompt(
      "Do Androids Dream of Electric Sheep?",
      "Philip K. Dick",
    );
    expect(prompt).toContain("Do Androids Dream of Electric Sheep?");
    expect(prompt).toContain("Philip K. Dick");
    expect(prompt).not.toContain("Blade Runner");
  });

  it("schema requires the premise and hints and forbids extras", () => {
    expect(HINT_JSON_SCHEMA.required).toEqual([
      "story_premise",
      "setting_hint",
      "character_hint",
      "premise_short",
      "premise_decoys",
      "premise_keywords",
    ]);
    expect(HINT_JSON_SCHEMA.additionalProperties).toBe(false);
  });

  it("reviews decoys for synonymous or unrelated false choices", () => {
    const prompt = buildPremiseReviewPrompt(
      "The Miseducation of Cameron Post",
      "Emily M. Danforth",
      "A teen is sent to a religious camp for being queer.",
      [
        "A teen is sent to a conversion clinic to change their sexuality.",
        "A teen is sent abroad after an argument with family.",
      ],
    );
    expect(prompt).toContain("could also be true");
    expect(prompt).toContain("alternate phrasing");
    expect(PREMISE_REVIEW_SCHEMA.required).toEqual(["premise_decoys"]);
  });
});

describe("selectCandidatePairs", () => {
  it("pairs books by shared author with The Author expectation", () => {
    const books = [
      makeBook({
        isbn13: "9780000000001",
        author: "Philip K. Dick",
        movieDirector: "A",
      }),
      makeBook({
        isbn13: "9780000000002",
        author: "Philip K. Dick",
        movieDirector: "B",
      }),
    ];
    const pairs = selectCandidatePairs(books, 10);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]?.expectedCategory).toBe("The Author");
    expect(pairs[0]?.knownFact).toContain("Philip K. Dick");
  });

  it("pairs books by shared Wikidata director with The Director expectation", () => {
    const books = [
      makeBook({
        isbn13: "9780000000001",
        author: "A",
        movieDirector: "Ridley Scott",
      }),
      makeBook({
        isbn13: "9780000000002",
        author: "B",
        movieDirector: "Ridley Scott",
      }),
    ];
    const pairs = selectCandidatePairs(books, 10);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]?.expectedCategory).toBe("The Director");
    expect(pairs[0]?.knownFact).toContain("Ridley Scott");
  });

  it("ignores the TMDB display director for grouping", () => {
    const books = [
      makeBook({
        isbn13: "9780000000001",
        author: "A",
        movieDirector: null,
        director: "Same TMDB Director",
      }),
      makeBook({
        isbn13: "9780000000002",
        author: "B",
        movieDirector: null,
        director: "Same TMDB Director",
      }),
    ];
    expect(selectCandidatePairs(books, 10)).toHaveLength(0);
  });

  it("pairs books by meaningful shared subject but ignores generic tags", () => {
    const generic = [
      makeBook({
        isbn13: "9780000000001",
        author: "A",
        movieDirector: "B",
        subjects: ["Fiction"],
      }),
      makeBook({
        isbn13: "9780000000002",
        author: "C",
        movieDirector: "D",
        subjects: ["Fiction"],
      }),
    ];
    expect(selectCandidatePairs(generic, 10)).toHaveLength(0);

    const meaningful = [
      makeBook({
        isbn13: "9780000000001",
        author: "A",
        movieDirector: "B",
        subjects: ["Space flight"],
      }),
      makeBook({
        isbn13: "9780000000002",
        author: "C",
        movieDirector: "D",
        subjects: ["Space flight"],
      }),
    ];
    const pairs = selectCandidatePairs(meaningful, 10);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]?.expectedCategory).toBeNull();
  });

  it("rotates pair modes and never repeats a pair", () => {
    const books = Array.from({ length: 8 }, (_, i) =>
      makeBook({
        isbn13: `978000000000${i}`,
        author: `Author ${Math.floor(i / 2)}`,
        movieDirector: `Director ${i}`,
      }),
    );
    const pairs = selectCandidatePairs(books, 10);
    expect(pairs.length).toBe(4);
    expect(pairs.map((p) => p.pairMode)).toEqual([
      "BOOK_PAIR",
      "MOVIE_PAIR",
      "CROSSOVER",
      "BOOK_PAIR",
    ]);
    const keys = pairs.map((p) => [p.a.isbn13, p.b.isbn13].sort().join("|"));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("respects the requested count", () => {
    const books = Array.from({ length: 20 }, (_, i) =>
      makeBook({
        isbn13: `97800000000${String(i).padStart(2, "0")}`,
        author: "Same Author",
      }),
    );
    expect(selectCandidatePairs(books, 3)).toHaveLength(3);
  });
});

describe("buildThreadPrompt", () => {
  const candidate: CandidatePair = {
    a: makeBook({
      bookTitle: "Dune",
      author: "Frank Herbert",
      movieTitle: "Dune Movie",
    }),
    b: makeBook({
      bookTitle: "The Martian",
      author: "Andy Weir",
      movieTitle: "Martian Movie",
    }),
    pairMode: "BOOK_PAIR",
    knownFact: 'Both works share the factual subject tag "desert planets".',
    expectedCategory: null,
  };

  it("describes both items as books for BOOK_PAIR", () => {
    const prompt = buildThreadPrompt(candidate);
    expect(prompt).toContain('"Dune" (book by Frank Herbert');
    expect(prompt).toContain('"The Martian" (book by Andy Weir');
    expect(prompt).not.toContain("Dune Movie");
  });

  it("describes items by movie title for MOVIE_PAIR and mixes for CROSSOVER", () => {
    const moviePrompt = buildThreadPrompt({
      ...candidate,
      pairMode: "MOVIE_PAIR",
    });
    expect(moviePrompt).toContain('"Dune Movie" (film');
    expect(moviePrompt).toContain('"Martian Movie" (film');

    const crossoverPrompt = buildThreadPrompt({
      ...candidate,
      pairMode: "CROSSOVER",
    });
    expect(crossoverPrompt).toContain('"Dune" (book by Frank Herbert');
    expect(crossoverPrompt).toContain('"Martian Movie" (film');
  });

  it("never leaks TMDB-origin fields into the prompt, using Wikidata facts instead", () => {
    for (const pairMode of ["BOOK_PAIR", "MOVIE_PAIR", "CROSSOVER"] as const) {
      const prompt = buildThreadPrompt({ ...candidate, pairMode });
      expect(prompt).not.toContain("TMDB Canonical Title");
      expect(prompt).not.toContain("TMDB Credits Director");
      expect(prompt).not.toContain("1996");
    }
    const moviePrompt = buildThreadPrompt({
      ...candidate,
      pairMode: "MOVIE_PAIR",
    });
    expect(moviePrompt).toContain("directed by Some Director");
    expect(moviePrompt).toContain("1995");
  });

  it("restricts categories to non-creator ones for subject-overlap pairs", () => {
    const subjectPrompt = buildThreadPrompt(candidate);
    expect(subjectPrompt).toContain(
      'Do NOT use "The Director" or "The Author"',
    );

    const authorPrompt = buildThreadPrompt({
      ...candidate,
      expectedCategory: "The Author",
    });
    expect(authorPrompt).not.toContain("Do NOT use");
  });
});
