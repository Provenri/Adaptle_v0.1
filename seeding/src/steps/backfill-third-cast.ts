import { z } from "zod";

import { createLlmClient, type LlmJsonClient } from "../lib/llm.js";
import { requireEnv } from "../lib/env.js";
import { fetchJson, sleep } from "../lib/http.js";
import { TmdbCastCandidateSchema } from "../types.js";
import {
  extractThirdCastCandidates,
  rankThirdCastCandidates,
  selectThirdCastCandidate,
} from "./third-cast-selection.js";

const TMDB_BASE = "https://api.themoviedb.org/3";
const REQUEST_DELAY_MS = 150;
const PAGE_SIZE = 500;

const ThirdCastRowSchema = z.object({
  isbn13: z.string(),
  tmdb_id: z.number().int().positive().nullable(),
  story_premise: z.string().nullable(),
  lead_actors: z.unknown(),
  lead_characters: z.unknown(),
  lead_profile_paths: z.unknown(),
  lead_actor_genders: z.unknown(),
});

type ThirdCastRow = z.infer<typeof ThirdCastRowSchema>;
type TmdbMovie = Parameters<typeof extractThirdCastCandidates>[0];

type ThirdCastReportItem = {
  isbn13: string;
  actor: string;
  character: string;
  displayOrder: number;
  gender: number;
  profilePath: string | null;
  relevance: number;
  reason: string;
};

export async function backfillThirdCast(options: {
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
  const limit = Math.min(options.limit ?? 25, 2_000);
  const rows = options.isbn13
    ? await readRows(baseUrl, serviceKey, [options.isbn13])
    : options.isbn13s
      ? await readRows(baseUrl, serviceKey, options.isbn13s, limit)
      : await readEligibleRows(baseUrl, serviceKey, limit);
  const report = {
    requested: limit,
    matched: rows.length,
    prepared: [] as ThirdCastReportItem[],
    updated: [] as string[],
    twoMemberOnly: [] as string[],
    changedCredits: [] as string[],
    noCandidate: [] as string[],
    failed: [] as { isbn13: string; error: string }[],
    applied: options.apply,
    model: client.model,
  };

  const processRow = async (row: ThirdCastRow) => {
    const actors = strings(row.lead_actors);
    const characters = strings(row.lead_characters);
    const profiles = profilePaths(row.lead_profile_paths);
    if (
      !row.tmdb_id ||
      !row.story_premise ||
      actors.length !== 2 ||
      characters.length !== 2 ||
      (profiles.length !== 0 && profiles.length !== 2)
    ) {
      return;
    }
    try {
      const movie = await fetchJson<TmdbMovie>(
        tmdbUrl(apiKey, `/movie/${row.tmdb_id}?append_to_response=credits`),
        { headers: tmdbHeaders(apiKey) },
      );
      const context = movie
        ? extractThirdCastCandidates(movie, actors, characters)
        : null;
      if (!context) {
        report.changedCredits.push(row.isbn13);
        return;
      }
      if (!context.candidates.length) {
        report.noCandidate.push(row.isbn13);
        report.twoMemberOnly.push(row.isbn13);
        return;
      }
      const scores = await rankThirdCastCandidates(
        row.story_premise,
        context.candidates,
        client,
      );
      const selected = selectThirdCastCandidate(
        context.candidates,
        scores,
        context.existingGenders,
      );
      if (!selected) {
        report.noCandidate.push(row.isbn13);
        report.twoMemberOnly.push(row.isbn13);
        return;
      }
      const candidate = TmdbCastCandidateSchema.parse(selected.candidate);
      report.prepared.push({
        isbn13: row.isbn13,
        actor: candidate.actor,
        character: candidate.character,
        displayOrder: candidate.displayOrder,
        gender: candidate.gender,
        profilePath: candidate.profilePath,
        relevance: selected.score.relevance,
        reason: selected.score.reason,
      });
      if (options.apply) {
        const genders = gendersFrom(row.lead_actor_genders);
        const existingProfiles =
          profiles.length === 2 ? profiles : [null, null];
        await fetchJson(
          `${baseUrl}/rest/v1/catalog_items?isbn13=eq.${encodeURIComponent(row.isbn13)}`,
          {
            method: "PATCH",
            headers: {
              apikey: serviceKey,
              Authorization: `Bearer ${serviceKey}`,
              "Content-Type": "application/json",
              Prefer: "return=minimal",
            },
            body: {
              lead_actors: [...actors, candidate.actor],
              lead_characters: [...characters, candidate.character],
              lead_profile_paths: [
                ...existingProfiles,
                candidate.profilePath,
              ],
              lead_actor_genders: [
                ...(genders.length === 2
                  ? genders
                  : context.existingGenders),
                candidate.gender,
              ],
            },
          },
        );
        report.updated.push(row.isbn13);
      }
    } catch (error) {
      report.failed.push({
        isbn13: row.isbn13,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    await sleep(REQUEST_DELAY_MS);
  };

  let next = 0;
  const worker = async () => {
    while (next < rows.length) {
      const row = rows[next++];
      await processRow(row!);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(8, rows.length) }, () => worker()),
  );

  console.log(JSON.stringify(report, null, 2));
}

async function readEligibleRows(
  baseUrl: string,
  serviceKey: string,
  limit: number,
): Promise<ThirdCastRow[]> {
  const collected: ThirdCastRow[] = [];
  for (let offset = 0; offset < 10_000 && collected.length < limit; offset += PAGE_SIZE) {
    const rows = await readPage(baseUrl, serviceKey, offset);
    if (!rows.length) break;
    for (const row of rows) {
      if (
        strings(row.lead_actors).length === 2 &&
        strings(row.lead_characters).length === 2 &&
        row.story_premise
      ) {
        collected.push(row);
        if (collected.length === limit) break;
      }
    }
    if (rows.length < PAGE_SIZE) break;
  }
  return collected;
}

async function readRows(
  baseUrl: string,
  serviceKey: string,
  isbn13s: string[],
  limit = 500,
): Promise<ThirdCastRow[]> {
  const isbnList = isbn13s
    .filter((isbn13) => /^\d{13}$/.test(isbn13))
    .slice(0, limit)
    .map(encodeURIComponent)
    .join(",");
  if (!isbnList) return [];
  return parseRows(
    (await fetchJson<unknown[]>(
      `${baseUrl}/rest/v1/catalog_items?select=isbn13,tmdb_id,story_premise,lead_actors,lead_characters,lead_profile_paths,lead_actor_genders&isbn13=in.(${isbnList})`,
      { headers: serviceHeaders(serviceKey) },
    )) ?? [],
  );
}

async function readPage(
  baseUrl: string,
  serviceKey: string,
  offset: number,
): Promise<ThirdCastRow[]> {
  return parseRows(
    (await fetchJson<unknown[]>(
      `${baseUrl}/rest/v1/catalog_items?select=isbn13,tmdb_id,story_premise,lead_actors,lead_characters,lead_profile_paths,lead_actor_genders&story_premise=not.is.null&order=release_year.desc,book_title.asc&offset=${offset}&limit=${PAGE_SIZE}`,
      { headers: serviceHeaders(serviceKey) },
    )) ?? [],
  );
}

function parseRows(rows: unknown[]): ThirdCastRow[] {
  return rows.map((row) => ThirdCastRowSchema.parse(row));
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
}

function profilePaths(value: unknown): (string | null)[] {
  return Array.isArray(value)
    ? value.map((item) => (typeof item === "string" ? item : null))
    : [];
}

function gendersFrom(value: unknown): number[] {
  return Array.isArray(value)
    ? value
        .filter(
          (item): item is number =>
            typeof item === "number" && Number.isInteger(item) && item >= 0 && item <= 3,
        )
        .slice(0, 2)
    : [];
}

function serviceHeaders(serviceKey: string): Record<string, string> {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  };
}

function tmdbHeaders(apiKey: string): Record<string, string> {
  return apiKey.startsWith("eyJ")
    ? { Authorization: `Bearer ${apiKey}` }
    : {};
}

function tmdbUrl(apiKey: string, path: string): string {
  if (apiKey.startsWith("eyJ")) return `${TMDB_BASE}${path}`;
  const separator = path.includes("?") ? "&" : "?";
  return `${TMDB_BASE}${path}${separator}api_key=${encodeURIComponent(apiKey)}`;
}
