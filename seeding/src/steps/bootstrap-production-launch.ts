import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import { writeCheckpoint } from "../lib/checkpoint.js";
import { STAGING_PROJECT, PRODUCTION_PROJECT } from "./prepare-production-promotion.js";

const PAGE_SIZE = 1_000;
const UPSERT_BATCH_SIZE = 250;
const SEEDING_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const EnvSchema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
});

type Environment = z.infer<typeof EnvSchema>;
type Row = Record<string, unknown>;

const CONTENT_TABLES = [
  "catalog_items",
  "common_thread_pairs",
  "adaptation_comparisons",
  "adaptation_differences",
  "book_connections",
  "popular_seed_items",
  "google_books_cover_overrides",
] as const;

const DELETE_ORDER = [
  ["wall_snippets", "id"],
  ["user_wall_shares", "id"],
  ["library_recommendations", "user_id"],
  ["practice_scores", "id"],
  ["daily_scores", "id"],
  ["user_library", "id"],
  ["daily_discovery_snapshots", "pick_date"],
  ["popular_seed_items", "isbn13"],
  ["book_connections", "isbn13"],
  ["adaptation_differences", "isbn13"],
  ["adaptation_comparisons", "isbn13"],
  ["common_thread_pairs", "id"],
  ["google_books_cover_overrides", "isbn13"],
  ["catalog_items", "isbn13"],
] as const;

function readEnvironment(name: "staging" | "production"): Environment {
  const text = readFileSync(join(SEEDING_ROOT, `.env.${name}`), "utf8");
  const values = Object.fromEntries(
    text
      .split(/\r?\n/)
      .filter((line) => line.trim() && !line.trim().startsWith("#"))
      .map((line) => {
        const separator = line.indexOf("=");
        return separator < 0
          ? [line.trim(), ""]
          : [line.slice(0, separator).trim(), line.slice(separator + 1).trim()];
      }),
  );
  const parsed = EnvSchema.parse(values);
  const expectedProject = name === "staging" ? STAGING_PROJECT : PRODUCTION_PROJECT;
  if (!new URL(parsed.SUPABASE_URL).hostname.startsWith(`${expectedProject}.`)) {
    throw new Error(`Refusing to use unexpected ${name} Supabase project.`);
  }
  return parsed;
}

function headers(
  environment: Environment,
  includeContentType = false,
): Record<string, string> {
  return {
    apikey: environment.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${environment.SUPABASE_SERVICE_ROLE_KEY}`,
    ...(includeContentType ? { "Content-Type": "application/json" } : {}),
  };
}

async function readRows(environment: Environment, table: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const url = new URL(`${environment.SUPABASE_URL}/rest/v1/${table}`);
    url.searchParams.set("select", "*");
    const response = await fetch(url, {
      headers: {
        ...headers(environment),
        Range: `${offset}-${offset + PAGE_SIZE - 1}`,
      },
    });
    if (!response.ok) {
      throw new Error(`Unable to read ${table}: ${response.status} ${await response.text()}`);
    }
    const page = (await response.json()) as Row[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

async function deleteRows(
  environment: Environment,
  table: string,
  column: string,
): Promise<void> {
  const url = new URL(`${environment.SUPABASE_URL}/rest/v1/${table}`);
  url.searchParams.set(column, "not.is.null");
  const response = await fetch(url, {
    method: "DELETE",
    headers: { ...headers(environment), Prefer: "return=minimal" },
  });
  if (!response.ok) {
    throw new Error(`Unable to clear ${table}: ${response.status} ${await response.text()}`);
  }
}

export function rewriteProductionUrls(row: Row, source: Environment, target: Environment): Row {
  const rewritten = { ...row };
  for (const [key, value] of Object.entries(rewritten)) {
    if (typeof value === "string" && value.includes(source.SUPABASE_URL)) {
      rewritten[key] = value.replaceAll(source.SUPABASE_URL, target.SUPABASE_URL);
    }
  }
  return rewritten;
}

async function upsertRows(
  environment: Environment,
  table: string,
  rows: readonly Row[],
): Promise<void> {
  for (let offset = 0; offset < rows.length; offset += UPSERT_BATCH_SIZE) {
    const response = await fetch(`${environment.SUPABASE_URL}/rest/v1/${table}`, {
      method: "POST",
      headers: {
        ...headers(environment, true),
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify(rows.slice(offset, offset + UPSERT_BATCH_SIZE)),
    });
    if (!response.ok) {
      throw new Error(`Unable to seed ${table}: ${response.status} ${await response.text()}`);
    }
  }
}

function referencedCoverPaths(rows: readonly Row[]): string[] {
  return [
    ...new Set(
      rows
        .map((row) => row.book_cover_storage_path)
        .filter((path): path is string => typeof path === "string" && path.trim().length > 0),
    ),
  ].sort();
}

function encodedStoragePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

async function copyCoverAssets(
  source: Environment,
  target: Environment,
  paths: readonly string[],
): Promise<{ path: string; sha256: string; bytes: number }[]> {
  const copied: { path: string; sha256: string; bytes: number }[] = [];
  for (const path of paths) {
    const sourceUrl = `${source.SUPABASE_URL}/storage/v1/object/book-covers/${encodedStoragePath(path)}`;
    const download = await fetch(sourceUrl, { headers: headers(source) });
    if (!download.ok) {
      throw new Error(`Unable to download cover ${path}: ${download.status}`);
    }
    const bytes = new Uint8Array(await download.arrayBuffer());
    const targetUrl = `${target.SUPABASE_URL}/storage/v1/object/book-covers/${encodedStoragePath(path)}`;
    const upload = await fetch(targetUrl, {
      method: "POST",
      headers: {
        ...headers(target),
        "Content-Type": download.headers.get("content-type") ?? "application/octet-stream",
        "x-upsert": "true",
      },
      body: bytes,
    });
    if (!upload.ok) {
      throw new Error(`Unable to upload cover ${path}: ${upload.status} ${await upload.text()}`);
    }
    copied.push({
      path,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      bytes: bytes.byteLength,
    });
  }
  return copied;
}

async function verifyProduction(
  target: Environment,
  expected: Readonly<Record<(typeof CONTENT_TABLES)[number], Row[]>>,
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of CONTENT_TABLES) {
    const rows = await readRows(target, table);
    counts[table] = rows.length;
    if (rows.length !== expected[table].length) {
      throw new Error(`${table} count mismatch: expected ${expected[table].length}, got ${rows.length}`);
    }
  }
  return counts;
}

export async function bootstrapProductionLaunch(options: {
  apply: boolean;
}): Promise<string> {
  const staging = readEnvironment("staging");
  const production = readEnvironment("production");
  const stagedRows = Object.fromEntries(
    await Promise.all(CONTENT_TABLES.map(async (table) => [table, await readRows(staging, table)])),
  ) as Record<(typeof CONTENT_TABLES)[number], Row[]>;
  const rewritten = Object.fromEntries(
    CONTENT_TABLES.map((table) => [
      table,
      stagedRows[table].map((row) => rewriteProductionUrls(row, staging, production)),
    ]),
  ) as Record<(typeof CONTENT_TABLES)[number], Row[]>;
  const assets = referencedCoverPaths(stagedRows.catalog_items);
  const manifest = {
    generatedAt: new Date().toISOString(),
    sourceProject: STAGING_PROJECT,
    targetProject: PRODUCTION_PROJECT,
    applied: options.apply,
    counts: Object.fromEntries(
      CONTENT_TABLES.map((table) => [table, rewritten[table].length]),
    ),
    coverAssets: assets,
  };
  writeCheckpoint("first-launch-production-bootstrap", [manifest]);

  if (!options.apply) return "first-launch-production-bootstrap";

  for (const [table, column] of DELETE_ORDER) {
    await deleteRows(production, table, column);
  }
  for (const table of CONTENT_TABLES) {
    await upsertRows(production, table, rewritten[table]);
  }
  const copiedAssets = await copyCoverAssets(staging, production, assets);
  const verifiedCounts = await verifyProduction(production, rewritten);
  writeCheckpoint("first-launch-production-bootstrap", [
    { ...manifest, copiedAssets, verifiedCounts },
  ]);
  return "first-launch-production-bootstrap";
}
