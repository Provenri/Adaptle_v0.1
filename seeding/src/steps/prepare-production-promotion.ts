import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import { writeCheckpoint } from "../lib/checkpoint.js";

export const STAGING_PROJECT = "xzuvwlhuodjjcvvztafc";
export const PRODUCTION_PROJECT = "jjanptapcbijsdkdrvdy";
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const DateSchema = z.iso.date();
const IsbnSchema = z.string().regex(/^\d{13}$/);
const RowSchema = z.record(z.string(), z.unknown());
const CatalogueSchema = z
  .object({
    isbn13: IsbnSchema,
    book_title: z.string().min(1),
    author: z.string().min(1),
    scheduled_date: DateSchema.nullable(),
  })
  .catchall(z.unknown());
const ComparisonSchema = z
  .object({
    isbn13: IsbnSchema,
    editorial_status: z.enum(["DRAFT", "APPROVED", "REJECTED"]),
    reviewed_at: z.string().nullable(),
  })
  .catchall(z.unknown());
const ConnectionSchema = z
  .object({
    isbn13: IsbnSchema,
    partner_isbn13: IsbnSchema,
    mode: z.enum(["BOOK", "MOVIE"]),
    rank: z.number().int().min(1).max(3),
  })
  .catchall(z.unknown());
const DifferenceSchema = z
  .object({
    isbn13: IsbnSchema,
    position: z.number().int().min(1).max(3),
    category: z.enum([
      "CHARACTER",
      "PLOT",
      "ENDING",
      "SETTING",
      "TIMELINE",
      "TONE",
      "SUBPLOT",
    ]),
    editorial_status: z.enum(["DRAFT", "APPROVED", "REJECTED"]),
    reviewed_at: z.string().nullable(),
  })
  .catchall(z.unknown());
const AssetSchema = z.object({
  path: z.string().min(1),
  bytes: z.coerce.number().int().positive(),
  contentType: z.string(),
});
const SnapshotSchema = z.object({
  project: z.string(),
  puzzleDate: DateSchema,
  catalogue: z.array(CatalogueSchema),
  bonuses: z.array(RowSchema),
  assets: z.array(AssetSchema),
  tables: z.array(z.string()),
  columns: z.array(z.string()),
  comparisons: z.array(ComparisonSchema),
  differences: z.array(DifferenceSchema).optional(),
  connections: z.array(ConnectionSchema),
});
export type PromotionSnapshot = z.infer<typeof SnapshotSchema>;
type Row = z.infer<typeof RowSchema>;
type Change = { key: string; beforeHash: string | null; values: Row };
type HeldChange = {
  key: string;
  reason: string;
  fields: string[];
  source: Row;
  target: Row;
};
type CoverAsset = {
  path: string;
  sha256: string;
  bytes: number;
  sourceUrl: string;
  targetUrl: string;
  action: "copy-after-approval" | "verify-existing-bytes";
  references: { isbn13: string; provider: unknown; publisher: unknown }[];
};

const IDENTITY_FIELDS = ["book_title", "author", "tmdb_id", "movie_title"];
const PUZZLE_FIELDS = [
  ...IDENTITY_FIELDS,
  "release_year",
  "director",
  "lead_characters",
  "lead_actors",
  "lead_profile_paths",
  "lead_actor_genders",
  "setting_hint",
  "character_hint",
  "story_premise",
  "premise_short",
  "premise_decoys",
  "premise_keywords",
];
const CATALOGUE_FIELDS = [
  ...PUZZLE_FIELDS,
  "genre",
  "cover_theme",
  "metadata_source",
  "number_of_pages",
  "publication_year",
  "movie_poster_path",
  "google_books_cover_url",
  "google_books_volume_id",
  "google_books_source_isbn13",
  "google_books_cover_variant",
  "google_books_cover_width",
  "google_books_cover_height",
  "google_books_cover_validated_at",
  "google_books_cover_checked_at",
  "book_cover_provider",
  "book_cover_checked_at",
  "book_cover_url",
  "book_cover_storage_path",
  "book_cover_content_hash",
  "book_cover_byte_size",
  "book_cover_width",
  "book_cover_height",
  "book_cover_source_variant",
  "book_cover_fetched_at",
  "book_cover_publisher",
];
const COMPARISON_FIELDS = [
  "isbn13",
  "archetype",
  "badge_label",
  "recommended_order",
  "read_first_if",
  "watch_first_if",
  "one_line_verdict",
  "editorial_status",
  "content_version",
  "generated_at",
  "reviewed_at",
  "book_source",
  "movie_source",
  "sources_retrieved_at",
];
const CONNECTION_FIELDS = [
  "isbn13",
  "mode",
  "rank",
  "partner_isbn13",
  "connection_category",
  "connection_detail",
];
const DIFFERENCE_FIELDS = [
  "isbn13",
  "position",
  "category",
  "detail",
  "editorial_status",
  "book_source",
  "movie_source",
  "sources_retrieved_at",
  "content_version",
  "generated_at",
  "reviewed_at",
];
const BONUS_FIELDS = [
  "scheduled_date",
  "pair_mode",
  "item_a_isbn13",
  "item_b_isbn13",
  "connection_category",
  "connection_detail",
  "decoy_1_category",
  "decoy_1_detail",
  "decoy_2_category",
  "decoy_2_detail",
];

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, entry]) => [key, canonical(entry)]),
    );
  }
  return value;
}

function same(left: unknown, right: unknown): boolean {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

function hash(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
}

function pick(row: Row, fields: readonly string[]): Row {
  return Object.fromEntries(
    fields.filter((field) => field in row).map((field) => [field, row[field]]),
  );
}

function indexRows<T>(rows: T[], key: (row: T) => string): Map<string, T> {
  const result = new Map<string, T>();
  for (const row of rows) {
    const identity = key(row);
    if (result.has(identity))
      throw new Error(`Duplicate shared-content key: ${identity}`);
    result.set(identity, row);
  }
  return result;
}

function coverUrl(project: string, path: string): string {
  if (
    path.startsWith("/") ||
    path.split("/").some((part) => !part || part === "." || part === "..")
  ) {
    throw new Error(`Invalid cover object path: ${path}`);
  }
  return `https://${project}.supabase.co/storage/v1/object/public/book-covers/${path.split("/").map(encodeURIComponent).join("/")}`;
}

export function buildPromotionManifest(
  sourceInput: PromotionSnapshot,
  targetInput: PromotionSnapshot,
) {
  const source = SnapshotSchema.parse(sourceInput);
  const target = SnapshotSchema.parse(targetInput);
  if (
    source.project !== STAGING_PROJECT ||
    target.project !== PRODUCTION_PROJECT
  ) {
    throw new Error(
      "Promotion requires the explicit staging source and production destination.",
    );
  }
  if (source.puzzleDate !== target.puzzleDate) {
    throw new Error(
      "Puzzle day changed between snapshots; rerun the read-only preparation.",
    );
  }
  const sourceBooks = indexRows(source.catalogue, (row) => row.isbn13);
  const targetBooks = indexRows(target.catalogue, (row) => row.isbn13);
  const sourceAssets = indexRows(source.assets, (row) => row.path);
  const targetAssets = indexRows(target.assets, (row) => row.path);
  const catalogue: Change[] = [];
  const held: HeldChange[] = [];
  const blockers: string[] = [];
  const assets = new Map<string, CoverAsset>();
  const heldIdentities = new Set<string>();
  const scheduleDifferences: {
    isbn13: string;
    source: string | null;
    target: string | null;
  }[] = [];

  for (const book of [...sourceBooks.values()].sort((a, b) =>
    a.isbn13.localeCompare(b.isbn13),
  )) {
    const existing = targetBooks.get(book.isbn13);
    const values: Row = {
      isbn13: book.isbn13,
      ...pick(book, CATALOGUE_FIELDS),
    };
    const identityChanges = existing
      ? IDENTITY_FIELDS.filter(
          (field) => !same(book[field] ?? null, existing[field] ?? null),
        )
      : [];
    if (existing && book.scheduled_date !== existing.scheduled_date) {
      scheduleDifferences.push({
        isbn13: book.isbn13,
        source: book.scheduled_date,
        target: existing.scheduled_date,
      });
    }
    if (existing && identityChanges.length) {
      heldIdentities.add(book.isbn13);
      held.push({
        key: book.isbn13,
        reason:
          "Work identity differs; hold the entire book and its related content",
        fields: identityChanges,
        source: pick(book, identityChanges),
        target: pick(existing, identityChanges),
      });
      continue;
    }
    const path = book.book_cover_storage_path;
    if (typeof path === "string" && path) {
      const sourceUrl = coverUrl(STAGING_PROJECT, path);
      const targetUrl = coverUrl(PRODUCTION_PROJECT, path);
      const object = sourceAssets.get(path);
      if (
        book.book_cover_url !== sourceUrl ||
        !object ||
        object.contentType !== "image/webp" ||
        object.bytes !== book.book_cover_byte_size ||
        typeof book.book_cover_content_hash !== "string" ||
        !/^[a-f0-9]{64}$/.test(book.book_cover_content_hash)
      ) {
        blockers.push(
          `Cover metadata/object mismatch: ${book.isbn13} (${path})`,
        );
      } else {
        const previous = assets.get(path);
        if (previous && previous.sha256 !== book.book_cover_content_hash) {
          throw new Error(`Conflicting hashes for cover object: ${path}`);
        }
        const asset: CoverAsset = previous ?? {
          path,
          sha256: book.book_cover_content_hash,
          bytes: object.bytes,
          sourceUrl,
          targetUrl,
          action: targetAssets.has(path)
            ? "verify-existing-bytes"
            : "copy-after-approval",
          references: [],
        };
        asset.references.push({
          isbn13: book.isbn13,
          provider: book.book_cover_provider ?? null,
          publisher: book.book_cover_publisher ?? null,
        });
        assets.set(path, asset);
      }
      values.book_cover_url = targetUrl;
    } else if (
      typeof book.book_cover_url === "string" &&
      book.book_cover_url.includes(STAGING_PROJECT)
    ) {
      blockers.push(
        `Staging cover URL without an approved object path: ${book.isbn13}`,
      );
      delete values.book_cover_url;
    }

    if (!existing) {
      catalogue.push({
        key: book.isbn13,
        beforeHash: null,
        values: { ...values, scheduled_date: null },
      });
      continue;
    }
    const protectedFields = new Set(
      existing.scheduled_date ? PUZZLE_FIELDS : IDENTITY_FIELDS,
    );
    const withheld: string[] = [];
    const changed: Row = { isbn13: book.isbn13 };
    for (const field of CATALOGUE_FIELDS) {
      if (!(field in values) || same(values[field], existing[field] ?? null))
        continue;
      if (protectedFields.has(field)) withheld.push(field);
      else changed[field] = values[field];
    }
    if (withheld.length) {
      held.push({
        key: book.isbn13,
        reason: "Preserve scheduled puzzle content",
        fields: withheld,
        source: pick(book, withheld),
        target: pick(existing, withheld),
      });
    }
    if (Object.keys(changed).length > 1) {
      catalogue.push({
        key: book.isbn13,
        beforeHash: hash(
          pick(existing, ["isbn13", "scheduled_date", ...CATALOGUE_FIELDS]),
        ),
        values: changed,
      });
    }
  }

  const comparisonTargets = indexRows(target.comparisons, (row) => row.isbn13);
  const connectionKey = (row: z.infer<typeof ConnectionSchema>) =>
    `${row.isbn13}:${row.mode}:${row.rank}`;
  const differenceKey = (row: z.infer<typeof DifferenceSchema>) =>
    `${row.isbn13}:${row.position}`;
  const differenceTargets = indexRows(target.differences ?? [], differenceKey);
  const connectionTargets = indexRows(target.connections, connectionKey);
  indexRows(source.comparisons, (row) => row.isbn13);
  indexRows(source.connections, connectionKey);
  const availableBooks = new Set([
    ...targetBooks.keys(),
    ...sourceBooks.keys(),
  ]);
  const comparisons: Change[] = [];
  const differences: Change[] = [];
  const connections: Change[] = [];
  const excludedComparisons: string[] = [];
  for (const row of source.comparisons.toSorted((a, b) =>
    a.isbn13.localeCompare(b.isbn13),
  )) {
    if (row.editorial_status !== "APPROVED" || !row.reviewed_at) {
      excludedComparisons.push(row.isbn13);
      continue;
    }
    if (!availableBooks.has(row.isbn13))
      throw new Error(`Comparison references a missing book: ${row.isbn13}`);
    const existing = comparisonTargets.get(row.isbn13);
    const values = pick(row, COMPARISON_FIELDS);
    if (heldIdentities.has(row.isbn13)) {
      held.push({
        key: row.isbn13,
        reason: "Comparison depends on an unresolved work identity",
        fields: ["isbn13"],
        source: { isbn13: row.isbn13 },
        target: {},
      });
      continue;
    }
    if (!existing || !same(values, pick(existing, COMPARISON_FIELDS))) {
      comparisons.push({
        key: row.isbn13,
        beforeHash: existing ? hash(pick(existing, COMPARISON_FIELDS)) : null,
        values,
      });
    }
  }
  for (const row of source.connections.toSorted((a, b) =>
    connectionKey(a).localeCompare(connectionKey(b)),
  )) {
    if (
      row.isbn13 === row.partner_isbn13 ||
      !availableBooks.has(row.isbn13) ||
      !availableBooks.has(row.partner_isbn13)
    ) {
      throw new Error(
        `Invalid Library connection references: ${connectionKey(row)}`,
      );
    }
    const existing = connectionTargets.get(connectionKey(row));
    const values = pick(row, CONNECTION_FIELDS);
    const conflictingPartner = target.connections.find(
      (entry) =>
        entry.isbn13 === row.isbn13 &&
        entry.mode === row.mode &&
        entry.partner_isbn13 === row.partner_isbn13 &&
        entry.rank !== row.rank,
    );
    const conflict =
      conflictingPartner ??
      (existing && !same(values, pick(existing, CONNECTION_FIELDS))
        ? existing
        : undefined);
    if (
      heldIdentities.has(row.isbn13) ||
      heldIdentities.has(row.partner_isbn13)
    ) {
      held.push({
        key: connectionKey(row),
        reason: "Connection depends on an unresolved work identity",
        fields: ["isbn13", "partner_isbn13"],
        source: pick(row, ["isbn13", "partner_isbn13"]),
        target: {},
      });
    } else if (conflict) {
      held.push({
        key: connectionKey(row),
        reason:
          "Existing connection differs; review uniqueness/rank changes before replacement",
        fields: CONNECTION_FIELDS,
        source: values,
        target: pick(conflict, CONNECTION_FIELDS),
      });
    } else if (!existing) {
      connections.push({ key: connectionKey(row), beforeHash: null, values });
    }
  }
  for (const row of (source.differences ?? []).toSorted((a, b) =>
    differenceKey(a).localeCompare(differenceKey(b)),
  )) {
    if (row.editorial_status !== "APPROVED" || !row.reviewed_at) continue;
    if (!availableBooks.has(row.isbn13)) {
      throw new Error(
        `Specific difference references a missing book: ${row.isbn13}`,
      );
    }
    const existing = differenceTargets.get(differenceKey(row));
    const values = pick(row, DIFFERENCE_FIELDS);
    if (!existing || !same(values, pick(existing, DIFFERENCE_FIELDS))) {
      differences.push({
        key: differenceKey(row),
        beforeHash: existing ? hash(pick(existing, DIFFERENCE_FIELDS)) : null,
        values,
      });
    }
  }
  const bonusKey = (row: Row) => String(row.scheduled_date ?? row.id);
  const sourceBonuses = indexRows(source.bonuses, bonusKey);
  const targetBonuses = indexRows(target.bonuses, bonusKey);
  const bonusDifferences = [
    ...new Set([...sourceBonuses.keys(), ...targetBonuses.keys()]),
  ]
    .filter((key) => {
      const proposed = sourceBonuses.get(key);
      const existing = targetBonuses.get(key);
      return (
        !proposed ||
        !existing ||
        !same(pick(proposed, BONUS_FIELDS), pick(existing, BONUS_FIELDS))
      );
    })
    .sort();
  const newBooks = catalogue.filter(
    (change) => change.beforeHash === null,
  ).length;
  const coverObjects = [...assets.values()];
  return {
    formatVersion: 1,
    mode: "read-only-preparation",
    applied: false,
    requiresApproval: true,
    sourceProject: STAGING_PROJECT,
    targetProject: PRODUCTION_PROJECT,
    puzzleDate: target.puzzleDate,
    sourceHash: hash(source),
    targetHash: hash(target),
    scheduleGuardHash: hash({
      catalogue: target.catalogue
        .map((row) => ({
          isbn13: row.isbn13,
          scheduled_date: row.scheduled_date,
        }))
        .sort((a, b) => a.isbn13.localeCompare(b.isbn13)),
      bonuses: target.bonuses.map((row) => pick(row, BONUS_FIELDS)),
    }),
    summary: {
      sourceBooks: sourceBooks.size,
      targetBooks: targetBooks.size,
      newBooks,
      updatedBooks: catalogue.length - newBooks,
      preservedProductionOnlyBooks: target.catalogue.filter(
        (row) => !sourceBooks.has(row.isbn13),
      ).length,
      comparisonUpserts: comparisons.length,
      differenceUpserts: differences.length,
      connectionInserts: connections.length,
      referencedCoverObjects: coverObjects.length,
      coverBytes: coverObjects.reduce((sum, asset) => sum + asset.bytes, 0),
      coverCopies: coverObjects.filter(
        (asset) => asset.action === "copy-after-approval",
      ).length,
      heldChanges: held.length,
      preservedScheduleDifferences: scheduleDifferences.length,
      preservedBonusDifferences: bonusDifferences.length,
      blockers: blockers.length,
    },
    requiredTargetColumns: CATALOGUE_FIELDS.filter(
      (field) => !target.columns.includes(field),
    ),
    requiredTargetTables: [
      "adaptation_comparisons",
      "adaptation_differences",
      "book_connections",
    ].filter((table) => !target.tables.includes(table)),
    catalogue,
    comparisons,
    differences,
    connections,
    assets: coverObjects,
    held,
    blockers,
    excludedComparisons,
    productionOnlyIsbns: target.catalogue
      .filter((row) => !sourceBooks.has(row.isbn13))
      .map((row) => row.isbn13)
      .sort(),
    productionOnlyBooks: target.catalogue
      .filter((row) => !sourceBooks.has(row.isbn13))
      .map((row) =>
        pick(row, ["isbn13", ...IDENTITY_FIELDS, "scheduled_date"]),
      ),
    preservedScheduleDifferences: scheduleDifferences,
    preservedBonusDifferences: bonusDifferences,
  };
}

function query(project: string, sql: string): unknown {
  const output = execFileSync(
    "npx",
    [
      "--no-install",
      "supabase",
      "db",
      "query",
      `--remote=${project}`,
      "--read-only",
      sql,
    ],
    {
      cwd: REPO_ROOT,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      timeout: 120_000,
    },
  );
  const result = z
    .object({ rows: z.array(z.object({ snapshot: z.unknown() })).length(1) })
    .parse(JSON.parse(output));
  return result.rows[0]!.snapshot;
}

function readSnapshot(project: string): PromotionSnapshot {
  const base = z
    .object({
      puzzleDate: DateSchema,
      catalogue: z.array(CatalogueSchema),
      bonuses: z.array(RowSchema),
      assets: z.array(AssetSchema),
      tables: z.array(z.string()),
      columns: z.array(z.string()),
    })
    .parse(
      query(
        project,
        `select jsonb_build_object(
    'puzzleDate', public.current_puzzle_date(),
    'catalogue', (select coalesce(jsonb_agg(to_jsonb(item) order by isbn13), '[]'::jsonb) from public.catalog_items item),
    'bonuses', (select coalesce(jsonb_agg(to_jsonb(pair) order by scheduled_date, id), '[]'::jsonb) from public.common_thread_pairs pair),
    'assets', (select coalesce(jsonb_agg(jsonb_build_object('path', name, 'bytes', metadata->>'size', 'contentType', metadata->>'mimetype') order by name), '[]'::jsonb) from storage.objects where bucket_id='book-covers'),
    'tables', (select jsonb_agg(table_name order by table_name) from information_schema.tables where table_schema='public'),
    'columns', (select jsonb_agg(column_name order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='catalog_items')
  ) as snapshot`,
      ),
    );
  const comparisons = base.tables.includes("adaptation_comparisons")
    ? z
        .array(ComparisonSchema)
        .parse(
          query(
            project,
            "select coalesce(jsonb_agg(to_jsonb(item) order by isbn13), '[]'::jsonb) as snapshot from public.adaptation_comparisons item",
          ),
        )
    : [];
  const connections = base.tables.includes("book_connections")
    ? z
        .array(ConnectionSchema)
        .parse(
          query(
            project,
            "select coalesce(jsonb_agg(to_jsonb(item) order by isbn13, mode, rank), '[]'::jsonb) as snapshot from public.book_connections item",
          ),
        )
    : [];
  const differences = base.tables.includes("adaptation_differences")
    ? z
        .array(DifferenceSchema)
        .parse(
          query(
            project,
            "select coalesce(jsonb_agg(to_jsonb(item) order by isbn13, position), '[]'::jsonb) as snapshot from public.adaptation_differences item",
          ),
        )
    : [];
  return { project, ...base, comparisons, differences, connections };
}

export async function prepareProductionPromotion(
  options: { apply?: boolean } = {},
): Promise<void> {
  if (options.apply)
    throw new Error(
      "Production preparation is read-only; --apply is not supported.",
    );
  const source = readSnapshot(STAGING_PROJECT);
  const target = readSnapshot(PRODUCTION_PROJECT);
  const manifest = buildPromotionManifest(source, target);
  const path = writeCheckpoint("production-promotion-manifest", manifest);
  console.log(JSON.stringify(manifest.summary, null, 2));
  console.log(`Read-only production promotion manifest: ${path}`);
  if (manifest.blockers.length) {
    throw new Error(
      `Promotion manifest has ${manifest.blockers.length} asset blockers; review it before proceeding.`,
    );
  }
}
