import { readFileSync } from "node:fs";
import { z } from "zod";

import { writeCheckpoint } from "../lib/checkpoint.js";
import { requireEnv } from "../lib/env.js";
import { fetchJson } from "../lib/http.js";
import { normalizeWork } from "./catalog-expansion.js";

const CandidateSchema = z.object({
  index: z.number().int().positive(),
  bookTitle: z.string().trim().min(1),
  author: z.string().trim().min(1),
  isbn13: z.string().regex(/^\d{13}$/),
  status: z.enum(["APPROVED", "REJECTED", "PENDING"]),
  reason: z.string().optional(),
});

const ApprovalSchema = z.object({
  reviewedAt: z.string().nullable(),
  status: z.string(),
  catalogueStagingAllowed: z.boolean(),
  candidates: z.array(CandidateSchema),
});

const KNOWN_FILMS: Record<string, { tmdbId: number; movieTitle: string }> = {
  "9780316382014": { tmdbId: 1184918, movieTitle: "The Wild Robot" },
  "9781641296885": { tmdbId: 1087891, movieTitle: "The Amateur" },
  "9781838957193": { tmdbId: 872585, movieTitle: "Oppenheimer" },
  "9780571384273": { tmdbId: 994108, movieTitle: "All of Us Strangers" },
  "9781526633088": { tmdbId: 726209, movieTitle: "Leave the World Behind" },
  "9781429995207": { tmdbId: 1241983, movieTitle: "Train Dreams" },
  "9781509839117": { tmdbId: 973778, movieTitle: "The End We Start From" },
};

interface ExistingRow {
  isbn13: string;
  book_title: string;
  author: string;
}

export interface ApprovedCoverBatchResult {
  status: "READY_FOR_RELATIONSHIP_REVIEW" | "BLOCKED";
  approvedCount: number;
  rejectedCount: number;
  candidates: Array<{
    isbn13: string;
    bookTitle: string;
    author: string;
    movieTitle: string | null;
    tmdbId: number | null;
    coverStatus: "APPROVED" | "REJECTED" | "PENDING";
    exactIsbnPresent: boolean;
    workIdentityPresent: boolean;
    relationshipStatus: "PENDING";
    stageAllowed: boolean;
  }>;
  stagedCount: 0;
  applied: false;
}

export async function prepareApprovedCoverBatch(options: {
  approvalPath: string;
}): Promise<string> {
  const baseUrl = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const approval = ApprovalSchema.parse(
    JSON.parse(readFileSync(options.approvalPath, "utf8")),
  );

  const existingRows: ExistingRow[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const page =
      (await fetchJson<ExistingRow[]>(
        `${baseUrl}/rest/v1/catalog_items?select=isbn13,book_title,author&order=isbn13&offset=${offset}&limit=${pageSize}`,
        { headers: { apikey: serviceKey } },
      )) ?? [];
    existingRows.push(...page);
    if (page.length < pageSize) break;
  }

  const existingIsbns = new Set(existingRows.map((row) => row.isbn13));
  const existingWorks = new Set(
    existingRows.map((row) => normalizeWork(row.book_title, row.author)),
  );

  const candidates = approval.candidates.map((candidate) => {
    const film = KNOWN_FILMS[candidate.isbn13];
    const exactIsbnPresent = existingIsbns.has(candidate.isbn13);
    const workIdentityPresent = existingWorks.has(
      normalizeWork(candidate.bookTitle, candidate.author),
    );
    const stageAllowed =
      candidate.status === "APPROVED" &&
      !exactIsbnPresent &&
      !workIdentityPresent;

    return {
      isbn13: candidate.isbn13,
      bookTitle: candidate.bookTitle,
      author: candidate.author,
      movieTitle: film?.movieTitle ?? null,
      tmdbId: film?.tmdbId ?? null,
      coverStatus: candidate.status,
      exactIsbnPresent,
      workIdentityPresent,
      relationshipStatus: "PENDING" as const,
      stageAllowed,
    };
  });

  const approvedCount = candidates.filter(
    (candidate) => candidate.coverStatus === "APPROVED",
  ).length;
  const rejectedCount = candidates.filter(
    (candidate) => candidate.coverStatus === "REJECTED",
  ).length;
  const readyCount = candidates.filter((candidate) => candidate.stageAllowed).length;

  const report: ApprovedCoverBatchResult = {
    status: readyCount === approvedCount && approvedCount > 0
      ? "READY_FOR_RELATIONSHIP_REVIEW"
      : "BLOCKED",
    approvedCount,
    rejectedCount,
    candidates,
    stagedCount: 0,
    applied: false,
  };

  const path = writeCheckpoint("approved-cover-batch", [report]);
  console.log(
    `Approved-cover batch written: ${path}; ${approvedCount} approved, ${rejectedCount} rejected, ${readyCount} exact/work absent and pending relationship evidence; 0 staged.`,
  );
  return path;
}
