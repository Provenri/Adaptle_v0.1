import { writeFileSync } from "node:fs";

import { z } from "zod";

import { checkpointPath, writeCheckpoint } from "../lib/checkpoint.js";
import { requireEnv } from "../lib/env.js";
import { fetchJson, sleep } from "../lib/http.js";
import { createLlmClient, type LlmJsonClient } from "../lib/llm.js";
import {
  composePremiseCast,
  extractCreditCandidates,
  identifyPremiseCast,
} from "./premise-cast.js";

const TMDB_BASE = "https://api.themoviedb.org/3";
const REQUEST_DELAY_MS = 150;
const PAGE_SIZE = 500;
const SELECT =
  "isbn13,book_title,author,tmdb_id,story_premise,lead_actors,lead_characters,lead_profile_paths,lead_actor_genders";

const PremiseCastRowSchema = z.object({
  isbn13: z.string(),
  book_title: z.string(),
  author: z.string(),
  tmdb_id: z.number().int().positive().nullable(),
  story_premise: z.string().nullable(),
  lead_actors: z.unknown(),
  lead_characters: z.unknown(),
  lead_profile_paths: z.unknown(),
  lead_actor_genders: z.unknown(),
});

type PremiseCastRow = z.infer<typeof PremiseCastRowSchema>;
type CastLine = { actor: string; character: string };
type ReportItem = {
  isbn13: string;
  bookTitle: string;
  premise: string;
  before: CastLine[];
  after: CastLine[];
  premiseCharacters: { bookCharacter: string; credit: string }[];
};

export async function backfillPremiseCast(options: {
  apply: boolean;
  limit?: number;
  isbn13?: string;
  isbn13s?: string[];
  client?: LlmJsonClient;
}): Promise<void> {
  const baseUrl = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const apiKey = requireEnv("TMDB_API_KEY");
  const client = options.client ?? createLlmClient();
  const isbns = options.isbn13 ? [options.isbn13] : options.isbn13s;
  const rows = isbns
    ? await readRows(baseUrl, serviceKey, isbns)
    : await readAllRows(baseUrl, serviceKey, options.limit ?? 2_000);
  const report = {
    matched: rows.length,
    changed: [] as ReportItem[],
    unchanged: [] as string[],
    billingFallback: [] as ReportItem[],
    skipped: [] as { isbn13: string; reason: string }[],
    updated: [] as string[],
    failed: [] as { isbn13: string; error: string }[],
    applied: options.apply,
    model: client.model,
  };

  const processRow = async (row: PremiseCastRow) => {
    if (!row.tmdb_id || !row.story_premise) {
      report.skipped.push({ isbn13: row.isbn13, reason: "Missing TMDB id or story premise" });
      return;
    }
    try {
      const movie = await fetchJson<Parameters<typeof extractCreditCandidates>[0]>(
        tmdbUrl(apiKey, `/movie/${row.tmdb_id}?append_to_response=credits`),
        { headers: tmdbHeaders(apiKey), allow404: true },
      );
      await sleep(REQUEST_DELAY_MS);
      const credits = movie ? extractCreditCandidates(movie) : [];
      if (credits.length < 2) {
        report.skipped.push({ isbn13: row.isbn13, reason: "Fewer than two usable TMDB credits" });
        return;
      }
      const matches = await identifyPremiseCast(
        client,
        { bookTitle: row.book_title, author: row.author, premise: row.story_premise },
        credits,
      );
      const cast = composePremiseCast(credits, matches);
      const before = zipCast(strings(row.lead_actors), strings(row.lead_characters));
      const after = cast.members.map(({ actor, character }) => ({ actor, character }));
      const item: ReportItem = {
        isbn13: row.isbn13,
        bookTitle: row.book_title,
        premise: row.story_premise,
        before,
        after,
        premiseCharacters: cast.matches.map((match) => ({
          bookCharacter: match.bookCharacter,
          credit: `${match.credit.character} (${match.credit.actor})`,
        })),
      };
      if (cast.fallback) report.billingFallback.push(item);
      if (sameCast(before, after)) {
        report.unchanged.push(row.isbn13);
        return;
      }
      report.changed.push(item);
      if (!options.apply) return;
      await fetchJson(
        `${baseUrl}/rest/v1/catalog_items?isbn13=eq.${encodeURIComponent(row.isbn13)}`,
        {
          method: "PATCH",
          headers: {
            ...serviceHeaders(serviceKey),
            "Content-Type": "application/json",
            Prefer: "return=minimal",
          },
          body: {
            lead_actors: cast.members.map((member) => member.actor),
            lead_characters: cast.members.map((member) => member.character),
            lead_profile_paths: cast.members.map((member) => member.profilePath),
            lead_actor_genders: cast.members.map((member) => member.gender),
          },
        },
      );
      report.updated.push(row.isbn13);
    } catch (error) {
      report.failed.push({
        isbn13: row.isbn13,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };

  let next = 0;
  let completed = 0;
  const worker = async () => {
    while (next < rows.length) {
      await processRow(rows[next++]!);
      completed += 1;
      if (completed % 25 === 0 || completed === rows.length) {
        console.log(`  ${completed}/${rows.length} processed`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, rows.length) }, () => worker()));

  const name = "premise-cast-backfill";
  const json = writeCheckpoint(name, report);
  const human = checkpointPath(name).replace(/\.json$/, "-human.md");
  writeFileSync(human, humanReport(report), "utf8");
  console.log(
    JSON.stringify(
      {
        matched: report.matched,
        changed: report.changed.length,
        unchanged: report.unchanged.length,
        billingFallback: report.billingFallback.length,
        skipped: report.skipped.length,
        updated: report.updated.length,
        failed: report.failed.length,
        applied: report.applied,
        reports: { json, human },
      },
      null,
      2,
    ),
  );
}

function humanReport(report: {
  changed: ReportItem[];
  billingFallback: ReportItem[];
  failed: { isbn13: string; error: string }[];
  applied: boolean;
}): string {
  const castText = (cast: CastLine[]) =>
    cast.map((line) => `${line.actor} as ${line.character}`).join("; ") || "none";
  const escape = (value: string) => value.replace(/\|/g, "\\|");
  const lines = [
    `# Premise cast ${report.applied ? "update" : "dry run"}`,
    "",
    `## Changed (${report.changed.length})`,
    "",
    "| Book | Premise | Before | After |",
    "|---|---|---|---|",
    ...report.changed.map(
      (item) =>
        `| ${escape(item.bookTitle)} (${item.isbn13}) | ${escape(item.premise)} | ${escape(castText(item.before))} | ${escape(castText(item.after))} |`,
    ),
    "",
    `## Needs review: no premise character matched, billing order used (${report.billingFallback.length})`,
    "",
    "| Book | Premise | Cast |",
    "|---|---|---|",
    ...report.billingFallback.map(
      (item) =>
        `| ${escape(item.bookTitle)} (${item.isbn13}) | ${escape(item.premise)} | ${escape(castText(item.after))} |`,
    ),
    "",
    `## Failed (${report.failed.length})`,
    "",
    ...report.failed.map((item) => `- ${item.isbn13}: ${item.error}`),
    "",
  ];
  return lines.join("\n");
}

function sameCast(left: CastLine[], right: CastLine[]): boolean {
  return (
    left.length === right.length &&
    left.every(
      (line, index) =>
        line.actor === right[index]!.actor && line.character === right[index]!.character,
    )
  );
}

function zipCast(actors: string[], characters: string[]): CastLine[] {
  return actors.map((actor, index) => ({ actor, character: characters[index] ?? "" }));
}

async function readAllRows(
  baseUrl: string,
  serviceKey: string,
  limit: number,
): Promise<PremiseCastRow[]> {
  const collected: PremiseCastRow[] = [];
  for (let offset = 0; offset < 20_000 && collected.length < limit; offset += PAGE_SIZE) {
    const page = parseRows(
      (await fetchJson<unknown[]>(
        `${baseUrl}/rest/v1/catalog_items?select=${SELECT}&story_premise=not.is.null&tmdb_id=not.is.null&order=isbn13.asc&offset=${offset}&limit=${PAGE_SIZE}`,
        { headers: serviceHeaders(serviceKey) },
      )) ?? [],
    );
    collected.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return collected.slice(0, limit);
}

async function readRows(
  baseUrl: string,
  serviceKey: string,
  isbn13s: string[],
): Promise<PremiseCastRow[]> {
  const isbnList = isbn13s
    .filter((isbn13) => /^\d{13}$/.test(isbn13))
    .slice(0, 500)
    .join(",");
  if (!isbnList) return [];
  return parseRows(
    (await fetchJson<unknown[]>(
      `${baseUrl}/rest/v1/catalog_items?select=${SELECT}&isbn13=in.(${isbnList})`,
      { headers: serviceHeaders(serviceKey) },
    )) ?? [],
  );
}

function parseRows(rows: unknown[]): PremiseCastRow[] {
  return rows.map((row) => PremiseCastRowSchema.parse(row));
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
}

function serviceHeaders(serviceKey: string): Record<string, string> {
  return { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
}

function tmdbHeaders(apiKey: string): Record<string, string> {
  return apiKey.startsWith("eyJ") ? { Authorization: `Bearer ${apiKey}` } : {};
}

function tmdbUrl(apiKey: string, path: string): string {
  if (apiKey.startsWith("eyJ")) return `${TMDB_BASE}${path}`;
  const separator = path.includes("?") ? "&" : "?";
  return `${TMDB_BASE}${path}${separator}api_key=${encodeURIComponent(apiKey)}`;
}
