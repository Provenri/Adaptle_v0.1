import { describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", () => ({
  execFileSync: vi.fn(() => {
    throw new Error("Unexpected database access");
  }),
}));

import {
  buildPromotionManifest,
  prepareProductionPromotion,
  PRODUCTION_PROJECT,
  STAGING_PROJECT,
  type PromotionSnapshot,
} from "../steps/prepare-production-promotion.js";

const first = "9780000000001";
const second = "9780000000002";
const third = "9780000000003";
const digest = "a".repeat(64);
const path = `${first}/${digest}.webp`;
const assetUrl = (project: string) =>
  `https://${project}.supabase.co/storage/v1/object/public/book-covers/${path}`;

function snapshot(project: string): PromotionSnapshot {
  return {
    project,
    puzzleDate: "2026-12-12",
    catalogue: [],
    bonuses: [],
    assets: [],
    columns: [
      "isbn13",
      "book_title",
      "author",
      "cover_theme",
      "scheduled_date",
    ],
    tables: ["catalog_items", "common_thread_pairs"],
    comparisons: [],
    connections: [],
  };
}

function book(isbn13 = first) {
  return {
    isbn13,
    book_title: "A reviewed work",
    author: "An author",
    cover_theme: "scifi_teal",
    scheduled_date: null,
  };
}

function coveredBook() {
  return {
    ...book(),
    book_cover_url: assetUrl(STAGING_PROJECT),
    book_cover_storage_path: path,
    book_cover_content_hash: digest,
    book_cover_byte_size: 100,
    book_cover_provider: "isbndb",
    book_cover_publisher: "Publisher",
  };
}

function comparison(isbn13 = first) {
  return {
    isbn13,
    editorial_status: "APPROVED" as const,
    reviewed_at: "2026-12-01T00:00:00Z",
    one_line_verdict: "An approved comparison.",
  };
}

function connection() {
  return {
    isbn13: first,
    partner_isbn13: second,
    mode: "BOOK" as const,
    rank: 1,
    connection_category: "The Author",
    connection_detail: "The same author",
  };
}

describe("production promotion preparation", () => {
  it("preserves production-only books and never imports staging schedules or unrelated columns", () => {
    const source = snapshot(STAGING_PROJECT);
    const target = snapshot(PRODUCTION_PROJECT);
    source.catalogue = [
      {
        ...book(),
        scheduled_date: "2027-01-01",
        created_at: "source-time",
        unexpected: "excluded",
      },
    ];
    target.catalogue = [book(second)];
    const manifest = buildPromotionManifest(source, target);
    expect(manifest.catalogue).toEqual([
      {
        key: first,
        beforeHash: null,
        values: { ...book(), scheduled_date: null },
      },
    ]);
    expect(manifest.productionOnlyIsbns).toEqual([second]);
    expect(manifest.productionOnlyBooks).toEqual([
      {
        isbn13: second,
        book_title: "A reviewed work",
        author: "An author",
        scheduled_date: null,
      },
    ]);
    expect(manifest.summary.preservedProductionOnlyBooks).toBe(1);
  });

  it("holds scheduled answer changes but permits safe artwork updates", () => {
    const source = snapshot(STAGING_PROJECT);
    const target = snapshot(PRODUCTION_PROJECT);
    source.catalogue = [
      {
        ...book(),
        scheduled_date: "2027-02-01",
        premise_short: "Changed answer",
        movie_poster_path: "/new.webp",
        lead_actors: ["Updated actor"],
        lead_profile_paths: ["/updated-actor.webp"],
        lead_actor_genders: ["female"],
      },
    ];
    target.catalogue = [
      {
        ...book(),
        scheduled_date: "2026-12-01",
        premise_short: "Original answer",
        lead_actors: ["Original actor"],
        lead_profile_paths: ["/original-actor.webp"],
        lead_actor_genders: ["male"],
      },
    ];
    const manifest = buildPromotionManifest(source, target);
    expect(manifest.catalogue[0]?.values).toEqual({
      isbn13: first,
      movie_poster_path: "/new.webp",
    });
    expect(manifest.held[0]).toMatchObject({
      fields: [
        "lead_actors",
        "lead_profile_paths",
        "lead_actor_genders",
        "premise_short",
      ],
      source: { premise_short: "Changed answer" },
      target: { premise_short: "Original answer" },
    });
    expect(manifest.preservedScheduleDifferences).toEqual([
      { isbn13: first, source: "2027-02-01", target: "2026-12-01" },
    ]);
  });

  it("quarantines identity corrections and their comparisons/connections rather than attaching them to another work", () => {
    const source = snapshot(STAGING_PROJECT);
    const target = snapshot(PRODUCTION_PROJECT);
    source.catalogue = [
      {
        ...book(),
        book_title: "A different work",
        movie_poster_path: "/other.webp",
        scheduled_date: "2027-01-01",
      },
      book(second),
    ];
    target.catalogue = [
      { ...book(), scheduled_date: "2026-12-01" },
      book(second),
    ];
    source.comparisons = [comparison()];
    source.connections = [connection()];
    const manifest = buildPromotionManifest(source, target);
    expect(manifest.catalogue).toEqual([]);
    expect(manifest.comparisons).toEqual([]);
    expect(manifest.connections).toEqual([]);
    expect(manifest.held).toHaveLength(3);
    expect(manifest.held[0]?.fields).toEqual(["book_title"]);
    expect(manifest.preservedScheduleDifferences).toEqual([
      { isbn13: first, source: "2027-01-01", target: "2026-12-01" },
    ]);
  });

  it("rewrites referenced cover URLs and records byte/hash verification without copying orphan objects", () => {
    const source = snapshot(STAGING_PROJECT);
    const target = snapshot(PRODUCTION_PROJECT);
    source.catalogue = [coveredBook()];
    source.assets = [
      { path, bytes: 100, contentType: "image/webp" },
      { path: "orphan.webp", bytes: 20, contentType: "image/webp" },
    ];
    const manifest = buildPromotionManifest(source, target);
    expect(manifest.catalogue[0]?.values.book_cover_url).toBe(
      assetUrl(PRODUCTION_PROJECT),
    );
    expect(manifest.assets).toEqual([
      expect.objectContaining({
        path,
        sha256: digest,
        bytes: 100,
        action: "copy-after-approval",
        references: [
          { isbn13: first, provider: "isbndb", publisher: "Publisher" },
        ],
      }),
    ]);
    expect(manifest.summary.coverBytes).toBe(100);
    expect(manifest.blockers).toEqual([]);
  });

  it("reports missing or inconsistent cover objects as explicit release blockers", () => {
    const source = snapshot(STAGING_PROJECT);
    source.catalogue = [coveredBook()];
    const manifest = buildPromotionManifest(
      source,
      snapshot(PRODUCTION_PROJECT),
    );
    expect(manifest.blockers).toEqual([expect.stringContaining(first)]);
    expect(manifest.assets).toEqual([]);
  });

  it("does not leave an unexplained staging-hosted cover URL in a proposed row", () => {
    const source = snapshot(STAGING_PROJECT);
    source.catalogue = [
      { ...book(), book_cover_url: assetUrl(STAGING_PROJECT) },
    ];
    const manifest = buildPromotionManifest(
      source,
      snapshot(PRODUCTION_PROJECT),
    );
    expect(manifest.blockers).toHaveLength(1);
    expect(manifest.catalogue[0]?.values).not.toHaveProperty("book_cover_url");
  });

  it("rejects unsafe cover paths and incorrect source/destination projects", () => {
    const source = snapshot(STAGING_PROJECT);
    source.catalogue = [
      { ...coveredBook(), book_cover_storage_path: "../escape.webp" },
    ];
    expect(() =>
      buildPromotionManifest(source, snapshot(PRODUCTION_PROJECT)),
    ).toThrow("Invalid cover object path");
    expect(() =>
      buildPromotionManifest(snapshot(PRODUCTION_PROJECT), source),
    ).toThrow("explicit staging source");
  });

  it("excludes unapproved comparisons and detects invalid connection references", () => {
    const source = snapshot(STAGING_PROJECT);
    source.catalogue = [book()];
    source.comparisons = [{ ...comparison(), editorial_status: "DRAFT" }];
    const manifest = buildPromotionManifest(
      source,
      snapshot(PRODUCTION_PROJECT),
    );
    expect(manifest.comparisons).toEqual([]);
    expect(manifest.excludedComparisons).toEqual([first]);
    source.connections = [connection()];
    expect(() =>
      buildPromotionManifest(source, snapshot(PRODUCTION_PROJECT)),
    ).toThrow("Invalid Library connection references");
  });

  it("holds conflicting connection slots and partners instead of proposing unsafe rank upserts", () => {
    const source = snapshot(STAGING_PROJECT);
    const target = snapshot(PRODUCTION_PROJECT);
    source.catalogue = target.catalogue = [book(), book(second), book(third)];
    source.connections = [connection()];
    target.connections = [{ ...connection(), rank: 2 }];
    const manifest = buildPromotionManifest(source, target);
    expect(manifest.connections).toEqual([]);
    expect(manifest.held[0]?.reason).toContain("uniqueness/rank");
  });

  it("produces no content changes on a rerun against already promoted data", () => {
    const source = snapshot(STAGING_PROJECT);
    const target = snapshot(PRODUCTION_PROJECT);
    source.catalogue = [coveredBook(), book(second)];
    target.catalogue = [
      { ...coveredBook(), book_cover_url: assetUrl(PRODUCTION_PROJECT) },
      book(second),
    ];
    source.assets = target.assets = [
      { path, bytes: 100, contentType: "image/webp" },
    ];
    source.comparisons = target.comparisons = [comparison()];
    source.connections = target.connections = [connection()];
    const manifest = buildPromotionManifest(source, target);
    expect(manifest.catalogue).toEqual([]);
    expect(manifest.comparisons).toEqual([]);
    expect(manifest.connections).toEqual([]);
    expect(manifest.summary.coverCopies).toBe(0);
    expect(manifest.assets[0]?.action).toBe("verify-existing-bytes");
    expect(buildPromotionManifest(source, target)).toEqual(manifest);
  });

  it("guards production schedules and bonuses while reporting staging differences", () => {
    const source = snapshot(STAGING_PROJECT);
    const target = snapshot(PRODUCTION_PROJECT);
    source.bonuses = [
      { scheduled_date: "2027-01-01", connection_detail: "Staging bonus" },
    ];
    target.bonuses = [
      { scheduled_date: "2027-01-01", connection_detail: "Production bonus" },
    ];
    const manifest = buildPromotionManifest(source, target);
    expect(manifest.preservedBonusDifferences).toEqual(["2027-01-01"]);
    target.bonuses.push({
      scheduled_date: "2027-02-01",
      connection_detail: "Production-only bonus",
    });
    expect(
      buildPromotionManifest(source, target).preservedBonusDifferences,
    ).toEqual(["2027-01-01", "2027-02-01"]);
    target.bonuses[0]!.connection_detail = "Changed production bonus";
    expect(buildPromotionManifest(source, target).scheduleGuardHash).not.toBe(
      manifest.scheduleGuardHash,
    );
    source.puzzleDate = "2026-12-13";
    expect(() => buildPromotionManifest(source, target)).toThrow(
      "Puzzle day changed",
    );
  });

  it("rejects duplicate identities and refuses --apply before accessing a database", async () => {
    const source = snapshot(STAGING_PROJECT);
    source.catalogue = [book(), book()];
    expect(() =>
      buildPromotionManifest(source, snapshot(PRODUCTION_PROJECT)),
    ).toThrow("Duplicate shared-content key");
    await expect(prepareProductionPromotion({ apply: true })).rejects.toThrow(
      "--apply is not supported",
    );
  });
});
