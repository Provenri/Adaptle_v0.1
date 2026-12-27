import { z } from "zod";

/** A verified book-to-movie adaptation pair straight from Wikidata. */
export const WikidataPairSchema = z.object({
  bookQid: z.string().regex(/^Q\d+$/),
  filmQid: z.string().regex(/^Q\d+$/),
  bookTitle: z.string().min(1),
  author: z.string().min(1),
  /** Normalized: digits only, no hyphens. */
  isbn13: z.string().regex(/^\d{13}$/),
  /** Film label from Wikidata (CC0) — the only movie title used in LLM prompts. */
  movieTitle: z.string().min(1),
  /** Film director from Wikidata P57 (CC0) — safe for LLM prompts. */
  movieDirector: z.string().nullable(),
  /** Film release year from Wikidata P577 (CC0) — safe for LLM prompts. */
  movieReleaseYear: z.number().int().nullable(),
  sourceNotability: z.number().nonnegative().default(0),
  tmdbId: z.number().int().positive(),
  bookPublicationYear: z.number().int().nullable(),
});
export type WikidataPair = z.infer<typeof WikidataPairSchema>;

export const RELATIONSHIP_VERIFICATION_METHODS = [
  "WIKIDATA_P144",
  "CROSS_SOURCE_APPROVED",
  "REJECTED_UNVERIFIED",
] as const;
export const RelationshipVerificationMethodSchema = z.enum(
  RELATIONSHIP_VERIFICATION_METHODS,
);

export const CrossSourceCandidateSchema = z.object({
  bookTitle: z.string().trim().min(1),
  author: z.string().trim().min(1),
  isbn13: z.string().regex(/^\d{13}$/),
  movieTitle: z.string().trim().min(1),
  releaseYear: z.number().int().min(1800).nullable(),
  tmdbId: z.number().int().positive(),
  relationshipSourceUrls: z
    .array(
      z
        .string()
        .url()
        .refine((url) => url.startsWith("https://"), {
          message: "Relationship evidence URLs must use HTTPS",
        }),
    )
    .min(1),
  editorialStatus: z.enum(["DRAFT", "APPROVED", "REJECTED"]).default("DRAFT"),
  reviewedAt: z.string().datetime().nullable().default(null),
  verificationMethod: RelationshipVerificationMethodSchema.default(
    "REJECTED_UNVERIFIED",
  ),
});
export type CrossSourceCandidate = z.infer<typeof CrossSourceCandidateSchema>;

export const COVER_THEMES = [
  "scifi_teal",
  "thriller_navy",
  "fantasy_plum",
  "literary_terracotta",
  "romance_rose",
  "nonfiction_forest",
] as const;
export const CoverThemeSchema = z.enum(COVER_THEMES);
export type CoverTheme = z.infer<typeof CoverThemeSchema>;

/** A pair enriched with CC0 bibliographic facts from Open Library. */
export const EnrichedBookSchema = WikidataPairSchema.extend({
  /** CC0 subject strings from Open Library (uncopyrightable facts only). */
  subjects: z.array(z.string()),
  genre: z.string().nullable(),
  coverTheme: CoverThemeSchema,
  numberOfPages: z.number().int().positive().nullable(),
  openLibraryWorkKey: z.string().nullable(),
  readingLogCount: z.number().int().nonnegative().default(0),
  ratingsCount: z.number().int().nonnegative().default(0),
  ratingsAverage: z.number().min(0).max(5).nullable().default(null),
  editionCount: z.number().int().nonnegative().default(0),
  popularityScore: z.number().nonnegative().default(0),
});
export type EnrichedBook = z.infer<typeof EnrichedBookSchema>;

export const TmdbCastCandidateSchema = z.object({
  actor: z.string().min(1),
  character: z.string().min(1),
  displayOrder: z.number().int().nonnegative(),
  gender: z.number().int().min(0).max(3),
  profilePath: z.string().nullable(),
});
export type TmdbCastCandidate = z.infer<typeof TmdbCastCandidateSchema>;

/**
 * Movie facts from TMDB — for app display only (reveal card, hangman hint).
 * TMDB-origin fields are prefixed `tmdb` and must never reach an LLM prompt;
 * the `overview` text field is never read at all.
 */
export const TmdbEnrichedSchema = EnrichedBookSchema.extend({
  /** TMDB canonical movie title (display + hangman masking only). */
  tmdbTitle: z.string().min(1),
  /** TMDB release year (display only). */
  releaseYear: z.number().int().nullable(),
  /** TMDB credits director (display only). */
  director: z.string().nullable(),
  moviePosterPath: z.string().nullable(),
  /** Lead character names from TMDB credits, e.g. ["Rick Deckard", "Rachael"]. */
  leadCharacters: z.array(z.string().min(1)).min(2).max(3),
  /** Lead actor names for the reveal card. */
  leadActors: z.array(z.string().min(1)).min(2).max(3),
  /** TMDB gender values aligned with leadActors: 0 unknown, 1 female, 2 male, 3 non-binary. */
  leadActorGenders: z
    .array(z.number().int().min(0).max(3))
    .min(2)
    .max(3)
    .default([0, 0]),
  /** TMDB profile paths aligned with leadActors; null means no portrait is available. */
  leadProfilePaths: z.array(z.string().nullable()).min(2).max(3),
  /** Later billed credits used to match premise characters to the cast shown. */
  tmdbThirdCastCandidates: z.array(TmdbCastCandidateSchema).max(13).default([]),
});
export type TmdbEnriched = z.infer<typeof TmdbEnrichedSchema>;

/** A fully hinted puzzle item, ready for upload. */
export const HintedBookSchema = TmdbEnrichedSchema.extend({
  settingHint: z.string().min(1),
  characterHint: z.string().min(1),
  storyPremise: z.string().min(1).max(240),
  premiseShort: z.string().min(1).max(70),
  premiseDecoys: z.array(z.string().min(1).max(70)).length(2),
  premiseKeywords: z.array(z.string().min(1).max(24)).min(2).max(6),
}).refine(
  (book) =>
    new Set(
      [book.premiseShort, ...book.premiseDecoys].map((value) =>
        value.trim().toLocaleLowerCase(),
      ),
    ).size === 3,
  { message: "Premise answer and decoys must be distinct" },
);
export type HintedBook = z.infer<typeof HintedBookSchema>;

export const ADAPTATION_ARCHETYPES = [
  "TWIST_TRAP",
  "GLOW_UP",
  "REMIX",
  "LORE_ICEBERG",
  "FAITHFUL_CONDENSED",
  "VIBE_SHIFT",
] as const;
export const AdaptationArchetypeSchema = z.enum(ADAPTATION_ARCHETYPES);
export type AdaptationArchetype = z.infer<typeof AdaptationArchetypeSchema>;

export const RECOMMENDED_ORDERS = [
  "BOOK_FIRST",
  "MOVIE_FIRST",
  "EITHER",
] as const;
export const RecommendedOrderSchema = z.enum(RECOMMENDED_ORDERS);
export type RecommendedOrder = z.infer<typeof RecommendedOrderSchema>;

export const DIFFERENCE_CATEGORIES = [
  "CHARACTER",
  "PLOT",
  "ENDING",
  "SETTING",
  "TIMELINE",
  "TONE",
  "SUBPLOT",
] as const;
export const DifferenceCategorySchema = z.enum(DIFFERENCE_CATEGORIES);
export const AdaptationDifferenceSchema = z.object({
  category: DifferenceCategorySchema,
  detail: z.string().trim().min(20).max(180),
});

export const AdaptationComparisonSchema = z
  .object({
    isbn13: z.string().regex(/^\d{13}$/),
    bookTitle: z.string().min(1),
    author: z.string().min(1),
    movieTitle: z.string().min(1),
    releaseYear: z.number().int().nullable(),
    bookSource: z.enum(["GOOGLE_BOOKS", "OPEN_LIBRARY", "ISBNDB", "CATALOGUE_PREMISE"]),
    movieSource: z.enum(["TMDB", "MANUAL_RESEARCH"]),
    sourcesRetrievedAt: z.string().datetime(),
    archetype: AdaptationArchetypeSchema,
    badgeLabel: z.string().trim().min(1).max(40),
    recommendedOrder: RecommendedOrderSchema,
    readFirstIf: z.string().trim().min(8).max(150),
    watchFirstIf: z.string().trim().min(8).max(150),
    oneLineVerdict: z.string().trim().min(8).max(120),
    specificDifferences: z.array(AdaptationDifferenceSchema).max(3).default([]),
    updateScope: z
      .enum(["FULL", "DIFFERENCES_ONLY"])
      .default("FULL"),
    editorialStatus: z.enum(["DRAFT", "APPROVED", "REJECTED"]),
    contentVersion: z.number().int().positive().default(1),
    generatedAt: z.string().datetime(),
    reviewedAt: z.string().datetime().nullable(),
  })
  .refine(
    (comparison) =>
      comparison.editorialStatus !== "APPROVED" ||
      comparison.reviewedAt !== null,
    { message: "Approved comparisons require a reviewedAt timestamp" },
  );
export type AdaptationComparison = z.infer<typeof AdaptationComparisonSchema>;

export const THREAD_CATEGORIES = [
  "The Setting",
  "The Plot",
  "The Characters",
  "The Director",
  "The Author",
] as const;
export const ThreadCategorySchema = z.enum(THREAD_CATEGORIES);
export type ThreadCategory = z.infer<typeof ThreadCategorySchema>;

export const PAIR_MODES = ["BOOK_PAIR", "MOVIE_PAIR", "CROSSOVER"] as const;
export const PairModeSchema = z.enum(PAIR_MODES);
export type PairMode = z.infer<typeof PairModeSchema>;

/** A Round 6 Common Thread bonus puzzle. */
export const CommonThreadSchema = z
  .object({
    pairMode: PairModeSchema,
    itemAIsbn13: z.string().regex(/^\d{13}$/),
    itemBIsbn13: z.string().regex(/^\d{13}$/),
    connectionCategory: ThreadCategorySchema,
    connectionDetail: z.string().min(1),
    decoy1Category: ThreadCategorySchema,
    decoy1Detail: z.string().min(1),
    decoy2Category: ThreadCategorySchema,
    decoy2Detail: z.string().min(1),
  })
  .refine((t) => t.itemAIsbn13 !== t.itemBIsbn13, {
    message: "pair items must differ",
  })
  .refine(
    (t) =>
      t.decoy1Category !== t.connectionCategory &&
      t.decoy2Category !== t.connectionCategory &&
      t.decoy1Category !== t.decoy2Category,
    {
      message:
        "decoy categories must be distinct from each other and the answer",
    },
  );
export type CommonThread = z.infer<typeof CommonThreadSchema>;
