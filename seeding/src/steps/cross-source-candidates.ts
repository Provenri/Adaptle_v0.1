import { readFileSync } from "node:fs";
import { z } from "zod";

import { writeCheckpoint } from "../lib/checkpoint.js";
import { requireEnv } from "../lib/env.js";
import { fetchJson } from "../lib/http.js";
import {
  CrossSourceCandidateSchema,
  type CrossSourceCandidate,
} from "../types.js";

const OPEN_LIBRARY_BASE = "https://openlibrary.org";
const TMDB_BASE = "https://api.themoviedb.org/3";

interface OpenLibrarySearchResult {
  docs?: Array<{ title?: string; author_name?: string[] }>;
}

interface TmdbMovieResult {
  title?: string;
  release_date?: string;
}

export interface CrossSourceReviewResult extends CrossSourceCandidate {
  openLibraryVerified: boolean;
  tmdbVerified: boolean;
  independentSourcesVerified: boolean;
  verificationStatus: "VERIFIED_PENDING_REVIEW" | "REJECTED_UNVERIFIED";
  verificationNotes: string[];
}

function normalizeIdentity(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function sourceHost(url: string): string {
  return new URL(url).hostname.toLocaleLowerCase().replace(/^www\./, "");
}

function isIndependentSource(url: string): boolean {
  const host = sourceHost(url);
  return !host.includes("openlibrary.org") &&
    !host.includes("tmdb.org") &&
    !host.includes("wikidata.org");
}

export async function reviewCrossSourceCandidates(options: {
  candidatesPath: string;
}): Promise<string> {
  const tmdbKey = requireEnv("TMDB_API_KEY");
  const raw = JSON.parse(readFileSync(options.candidatesPath, "utf8"));
  if (!Array.isArray(raw)) {
    throw new Error("Cross-source candidates file must contain a JSON array.");
  }

  const input = z.array(CrossSourceCandidateSchema).parse(raw);
  const tmdbHeaders = {
    Accept: "application/json",
  };
  const results: CrossSourceReviewResult[] = [];

  for (const candidate of input) {
    const notes: string[] = [];

    const openLibrary = await fetchJson<OpenLibrarySearchResult>(
      `${OPEN_LIBRARY_BASE}/search.json?${new URLSearchParams({
        q: `isbn:${candidate.isbn13}`,
        fields: "title,author_name",
        limit: "10",
      })}`,
      { allow404: true, retries: 3, retryDelayMs: 1_000 },
    );
    const openLibraryVerified = (openLibrary?.docs ?? []).some((doc) => {
      const titleMatches = normalizeIdentity(doc.title ?? "") ===
        normalizeIdentity(candidate.bookTitle);
      const authorMatches = (doc.author_name ?? []).some(
        (author) => normalizeIdentity(author) === normalizeIdentity(candidate.author),
      );
      return titleMatches && authorMatches;
    });
    if (!openLibraryVerified) {
      notes.push("Open Library ISBN result did not match the exact title and author.");
    }

    const tmdb = await fetchJson<TmdbMovieResult>(
      `${TMDB_BASE}/movie/${candidate.tmdbId}?language=en-US&api_key=${encodeURIComponent(tmdbKey)}`,
      { headers: tmdbHeaders, allow404: true, retries: 3, retryDelayMs: 1_000 },
    );
    const tmdbYear = tmdb?.release_date
      ? Number.parseInt(tmdb.release_date.slice(0, 4), 10)
      : null;
    const tmdbVerified = Boolean(
      tmdb?.title &&
      normalizeIdentity(tmdb.title) === normalizeIdentity(candidate.movieTitle) &&
      (candidate.releaseYear === null || candidate.releaseYear === tmdbYear),
    );
    if (!tmdbVerified) {
      notes.push("TMDB title or release year did not match the candidate.");
    }

    const independentUrls = candidate.relationshipSourceUrls.filter((url) => {
      if (!url.startsWith("https://")) return false;
      return isIndependentSource(url);
    });
    const independentSourcesVerified = independentUrls.length > 0;
    if (!independentSourcesVerified) {
      notes.push("At least one independent HTTPS relationship source is required.");
    }

    const verified = openLibraryVerified && tmdbVerified && independentSourcesVerified;
    results.push({
      ...candidate,
      openLibraryVerified,
      tmdbVerified,
      independentSourcesVerified,
      verificationStatus: verified
        ? "VERIFIED_PENDING_REVIEW"
        : "REJECTED_UNVERIFIED",
      verificationMethod: verified
        ? "CROSS_SOURCE_APPROVED"
        : "REJECTED_UNVERIFIED",
      verificationNotes: notes,
    });
  }

  const path = writeCheckpoint("cross-source-candidate-review", results);
  const approvedPending = results.filter(
    (candidate) => candidate.verificationStatus === "VERIFIED_PENDING_REVIEW",
  ).length;
  console.log(
    `Cross-source review written: ${path}; ${approvedPending} verified pending review; ${results.length - approvedPending} rejected or unverifiable. No Supabase rows changed.`,
  );
  return path;
}
