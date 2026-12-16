import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import sharp from "sharp";

import { writeCheckpoint } from "../lib/checkpoint.js";
import { requireEnv } from "../lib/env.js";
import { fetchJson } from "../lib/http.js";
import { WikidataPairSchema } from "../types.js";
import { enrichOpenLibrary } from "./enrich-openlibrary.js";
import { enrichTmdb } from "./enrich-tmdb.js";
import { generateHints } from "./generate-hints.js";

export async function previewAmericanPrometheus(options: { apply?: boolean } = {}): Promise<string> {
  process.env.SUPABASE_ENV = "staging";
  requireEnv("SUPABASE_URL");
  requireEnv("SUPABASE_SERVICE_ROLE_KEY");

  const pair = WikidataPairSchema.parse({
    bookQid: "Q0",
    filmQid: "Q0",
    bookTitle: "American Prometheus",
    author: "Kai Bird and Martin J. Sherwin",
    isbn13: "9780375726262",
    movieTitle: "Oppenheimer",
    movieDirector: "Christopher Nolan",
    movieReleaseYear: 2023,
    sourceNotability: 0,
    tmdbId: 872585,
    bookPublicationYear: 2005,
  });
  writeCheckpoint("01-wikidata-pairs", [pair]);
  await enrichOpenLibrary({});
  await enrichTmdb({});
  await generateHints({ limit: 1 });
  const checkpointPath = "out/04-hinted-books.json";
  if (!options.apply) {
  const path = writeCheckpoint("american-prometheus-preview", [
    { isbn13: pair.isbn13, bookTitle: pair.bookTitle, movieTitle: pair.movieTitle, staged: false, checkpointPath },
  ]);
  return path;
  }

  const baseUrl = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const books = JSON.parse(readFileSync(checkpointPath, "utf8"));
  const book = Array.isArray(books)
    ? books.find((entry: { isbn13: string }) => entry.isbn13 === pair.isbn13)
    : null;
  if (!book) throw new Error("American Prometheus premise checkpoint is missing.");

  const row = {
    isbn13: pair.isbn13,
    book_title: pair.bookTitle,
    author: pair.author,
    genre: book.genre,
    cover_theme: book.coverTheme,
    metadata_source: "cross_source_approved",
    number_of_pages: book.numberOfPages,
    publication_year: book.bookPublicationYear,
    tmdb_id: pair.tmdbId,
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
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Prefer: "resolution=merge-duplicates,return=minimal",
        "Content-Type": "application/json",
      },
      body: [row],
    },
  );

  const sourcePath = resolve("..", ".cover-review/american-prometheus-9780375726262.jpg");
  const image = await sharp(sourcePath)
    .resize(570, 900, { fit: "contain", background: "#FBF9F5" })
    .webp({ quality: 88 })
    .toBuffer();
  const storagePath = `${pair.isbn13}/human-approved.webp`;
  const upload = await fetch(
    `${baseUrl}/storage/v1/object/book-covers/${storagePath}`,
    {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "image/webp",
        "x-upsert": "true",
      },
      body: new Uint8Array(image),
    },
  );
  if (!upload.ok) throw new Error(`Cover upload failed: ${await upload.text()}`);

  await fetchJson(
    `${baseUrl}/rest/v1/catalog_items?isbn13=eq.${pair.isbn13}`,
    {
      method: "PATCH",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: {
        book_cover_url: `${baseUrl}/storage/v1/object/public/book-covers/${storagePath}`,
        book_cover_storage_path: storagePath,
        book_cover_provider: "GOOGLE_BOOKS",
        book_cover_publisher: "Vintage",
        book_cover_source_variant: "human_approved",
        google_books_source_isbn13: pair.isbn13,
      },
    },
  );

  const path = writeCheckpoint("american-prometheus-applied", [{
    isbn13: pair.isbn13,
    bookTitle: pair.bookTitle,
    movieTitle: pair.movieTitle,
    scheduledDate: null,
    coverStatus: "human-approved",
  }]);
  return path;
}
