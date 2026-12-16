import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import sharp from "sharp";

import { readCheckpoint, writeCheckpoint } from "../lib/checkpoint.js";
import { requireEnv } from "../lib/env.js";
import { fetchJson } from "../lib/http.js";
import { HintedBookSchema, WikidataPairSchema, type HintedBook } from "../types.js";
import { enrichOpenLibrary } from "./enrich-openlibrary.js";
import { enrichTmdb } from "./enrich-tmdb.js";
import { generateHints } from "./generate-hints.js";

const APPROVED_ISBNS = [
  "9780316382014",
  "9781641296885",
  "9780571384273",
  "9781526633088",
  "9781429995207",
] as const;

const COVER_FILES: Record<string, { file: string; publisher: string }> = {
  "9780316382014": { file: "02-wild-robot.jpg", publisher: "Hachette UK" },
  "9781641296885": { file: "03-amateur.jpg", publisher: "Soho Press Inc" },
  "9780571384273": { file: "05-strangers.jpg", publisher: "Faber & Faber" },
  "9781526633088": { file: "06-leave-world.jpg", publisher: "Bloomsbury Publishing" },
  "9781429995207": { file: "08-train-dreams.jpg", publisher: "Farrar, Straus and Giroux" },
};

interface CrossSourceReview {
  isbn13: string;
  bookTitle: string;
  author: string;
  movieTitle: string;
  releaseYear: number;
  tmdbId: number;
  verificationStatus: "VERIFIED_PENDING_REVIEW" | "REJECTED_UNVERIFIED";
  editorialStatus: "DRAFT" | "APPROVED" | "REJECTED";
  reviewedAt: string | null;
  verificationMethod: "WIKIDATA_P144" | "CROSS_SOURCE_APPROVED" | "REJECTED_UNVERIFIED";
}

function serviceHeaders(serviceKey: string): Record<string, string> {
  return { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
}

async function uploadCover(
  baseUrl: string,
  serviceKey: string,
  isbn13: string,
  candidate: { file: string; publisher: string },
): Promise<void> {
  const sourcePath = resolve("..", ".cover-review/ten-book-candidates", candidate.file);
  const image = await sharp(sourcePath)
    .resize(570, 900, { fit: "contain", background: "#FBF9F5" })
    .webp({ quality: 88 })
    .toBuffer();
  const storagePath = `${isbn13}/human-approved.webp`;

  const upload = await fetch(
    `${baseUrl}/storage/v1/object/book-covers/${storagePath}`,
    {
      method: "POST",
      headers: {
        ...serviceHeaders(serviceKey),
        "Content-Type": "image/webp",
        "x-upsert": "true",
      },
      body: new Uint8Array(image),
    },
  );
  if (!upload.ok) throw new Error(`Cover upload failed for ${isbn13}: ${await upload.text()}`);

  const publicUrl = `${baseUrl}/storage/v1/object/public/book-covers/${storagePath}`;
  await fetchJson(
    `${baseUrl}/rest/v1/catalog_items?isbn13=eq.${isbn13}`,
    {
      method: "PATCH",
      headers: { ...serviceHeaders(serviceKey), "Content-Type": "application/json" },
      body: {
        book_cover_url: publicUrl,
        book_cover_storage_path: storagePath,
        book_cover_provider: "GOOGLE_BOOKS",
        book_cover_publisher: candidate.publisher,
        book_cover_source_variant: "human_approved",
        google_books_source_isbn13: isbn13,
      },
    },
  );
}

export async function stageApprovedCrossSourceBatch(options: {
  apply: boolean;
}): Promise<string> {
  if (process.env.SUPABASE_ENV !== "staging") {
    throw new Error("Cross-source staging requires SUPABASE_ENV=staging.");
  }
  const baseUrl = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const reviewPath = "out/cross-source-candidate-review.json";
  const review = JSON.parse(readFileSync(reviewPath, "utf8")) as CrossSourceReview[];

  const approved = review.filter((candidate) =>
    APPROVED_ISBNS.includes(candidate.isbn13 as typeof APPROVED_ISBNS[number]) &&
    candidate.verificationStatus === "VERIFIED_PENDING_REVIEW" &&
    candidate.verificationMethod === "CROSS_SOURCE_APPROVED",
  );
  if (approved.length !== APPROVED_ISBNS.length) {
    throw new Error(
      `Only ${approved.length} of ${APPROVED_ISBNS.length} candidates are relationship-verifiable.`,
    );
  }

  const syntheticPairs = approved.map((candidate) => ({
    bookQid: "Q0",
    filmQid: "Q0",
    bookTitle: candidate.bookTitle,
    author: candidate.author,
    isbn13: candidate.isbn13,
    movieTitle: candidate.movieTitle,
    movieDirector: null,
    movieReleaseYear: candidate.releaseYear,
    sourceNotability: 0,
    tmdbId: candidate.tmdbId,
    bookPublicationYear: null,
  }));
  for (const pair of syntheticPairs) WikidataPairSchema.parse(pair);
  writeCheckpoint("01-wikidata-pairs", syntheticPairs);

  await enrichOpenLibrary({});
  await enrichTmdb({});
  await generateHints({ limit: approved.length });
  const hinted = readCheckpoint("04-hinted-books", HintedBookSchema);
  if (hinted.length !== approved.length) {
    throw new Error(`Only ${hinted.length} of ${approved.length} premise packages completed.`);
  }

  if (!options.apply) {
    const reportPath = writeCheckpoint("cross-source-stage-preview", [
      ...hinted.map((book) => ({
        isbn13: book.isbn13,
        bookTitle: book.bookTitle,
        author: book.author,
        movieTitle: book.tmdbTitle,
        releaseYear: book.releaseYear,
        tmdbId: book.tmdbId,
        scheduledDate: null,
        premiseReady: true,
      })),
    ]);
    return reportPath;
  }

  for (const book of hinted) {
    const row = {
      isbn13: book.isbn13,
      book_title: book.bookTitle,
      author: book.author,
      genre: book.genre,
      cover_theme: book.coverTheme,
      metadata_source: "cross_source_approved",
      number_of_pages: book.numberOfPages,
      publication_year: book.bookPublicationYear,
      tmdb_id: book.tmdbId,
      movie_title: book.tmdbTitle,
      release_year: book.releaseYear,
      director: book.director,
      movie_poster_path: book.moviePosterPath,
      lead_characters: book.leadCharacters,
      lead_actors: book.leadActors,
      lead_profile_paths: book.leadProfilePaths,
      lead_actor_genders: book.leadActorGenders,
      setting_hint: book.settingHint,
      character_hint: book.characterHint,
      story_premise: book.storyPremise,
      premise_short: book.premiseShort,
      premise_decoys: book.premiseDecoys,
      premise_keywords: book.premiseKeywords,
      scheduled_date: null,
    };
    await fetchJson(
      `${baseUrl}/rest/v1/catalog_items?on_conflict=isbn13`,
      {
        method: "POST",
        headers: {
          ...serviceHeaders(serviceKey),
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: [row],
      },
    );
    await uploadCover(baseUrl, serviceKey, book.isbn13, COVER_FILES[book.isbn13]!);
  }

  const reportPath = writeCheckpoint("cross-source-stage-applied", hinted.map((book) => ({
    isbn13: book.isbn13,
    bookTitle: book.bookTitle,
    author: book.author,
    scheduledDate: null,
    coverStatus: "human-approved",
  })));
  return reportPath;
}
