import { resolve } from "node:path";
import sharp from "sharp";

import { readCheckpoint, writeCheckpoint } from "../lib/checkpoint.js";
import { requireEnv } from "../lib/env.js";
import { fetchJson } from "../lib/http.js";
import { HintedBookSchema } from "../types.js";

const CANDIDATES: Record<string, { file: string; publisher: string; provider: string }> = {
  "9781641296885": { file: "03-amateur.jpg", publisher: "Soho Press Inc", provider: "GOOGLE_BOOKS" },
  "9780571384273": { file: "05-strangers.jpg", publisher: "Faber & Faber", provider: "GOOGLE_BOOKS" },
  "9781526633088": { file: "06-leave-world.jpg", publisher: "Bloomsbury Publishing", provider: "GOOGLE_BOOKS" },
  "9781429995207": { file: "08-train-dreams.jpg", publisher: "Farrar, Straus and Giroux", provider: "GOOGLE_BOOKS" },
  "9781509839117": { file: "09-end-start.jpg", publisher: "Pan Macmillan", provider: "GOOGLE_BOOKS" },
};

function serviceHeaders(serviceKey: string): Record<string, string> {
  return { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
}

export async function stageOneApproved(options: { isbn13: string }): Promise<string> {
  if (process.env.SUPABASE_ENV !== "staging") {
    throw new Error("One-book staging requires SUPABASE_ENV=staging.");
  }
  const candidate = CANDIDATES[options.isbn13];
  if (!candidate) throw new Error(`No approved cover candidate for ${options.isbn13}.`);

  const existing = await fetchJson<Array<{ isbn13: string }>>(
    `${requireEnv("SUPABASE_URL").replace(/\/$/, "")}/rest/v1/catalog_items?select=isbn13&isbn13=eq.${options.isbn13}`,
    { headers: serviceHeaders(requireEnv("SUPABASE_SERVICE_ROLE_KEY")) },
  );
  if (existing?.length) throw new Error(`${options.isbn13} is already staged.`);

  const hinted = readCheckpoint("04-hinted-books", HintedBookSchema);
  const book = hinted.find((entry) => entry.isbn13 === options.isbn13);
  if (!book) throw new Error(`No complete premise checkpoint for ${options.isbn13}.`);

  const baseUrl = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const coverSource = resolve("..", ".cover-review/ten-book-candidates", candidate.file);
  const image = await sharp(coverSource)
    .resize(570, 900, { fit: "contain", background: "#FBF9F5" })
    .webp({ quality: 88 })
    .toBuffer();

  const storagePath = `${options.isbn13}/human-approved.webp`;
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
  if (!upload.ok) throw new Error(`Cover upload failed: ${await upload.text()}`);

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

  try {
    await fetchJson(
      `${baseUrl}/rest/v1/catalog_items?on_conflict=isbn13`,
      {
        method: "POST",
        headers: {
          ...serviceHeaders(serviceKey),
          Prefer: "resolution=merge-duplicates,return=minimal",
          "Content-Type": "application/json",
        },
        body: [row],
      },
    );
  } catch (error) {
    await fetch(`${baseUrl}/storage/v1/object/book-covers/${storagePath}`, {
      method: "DELETE",
      headers: serviceHeaders(serviceKey),
    });
    throw error;
  }

  await fetchJson(
    `${baseUrl}/rest/v1/catalog_items?isbn13=eq.${book.isbn13}`,
    {
      method: "PATCH",
      headers: {
        ...serviceHeaders(serviceKey),
        "Content-Type": "application/json",
      },
      body: {
        book_cover_url: `${baseUrl}/storage/v1/object/public/book-covers/${storagePath}`,
        book_cover_storage_path: storagePath,
        book_cover_provider: candidate.provider,
        book_cover_publisher: candidate.publisher,
        book_cover_source_variant: "human_approved",
        google_books_source_isbn13: book.isbn13,
      },
    },
  );

  const path = writeCheckpoint("one-approved-stage", [{
    isbn13: book.isbn13,
    bookTitle: book.bookTitle,
    movieTitle: book.tmdbTitle,
    scheduledDate: null,
    coverStatus: "human-approved",
  }]);
  return path;
}
