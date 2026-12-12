import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { z } from "zod";

import { checkpointPath, writeCheckpoint } from "../lib/checkpoint.js";
import { requireEnv } from "../lib/env.js";
import { fetchJson } from "../lib/http.js";
import { createLlmClient, type LlmJsonClient } from "../lib/llm.js";

export const CONNECTION_MODES = ["BOOK", "MOVIE"] as const;
export type ConnectionMode = (typeof CONNECTION_MODES)[number];
export const MAX_CONNECTIONS = 3;
const SHORTLIST_SIZE = 20;
const PAGE_SIZE = 500;
const REPORT_NAME = "book-connections";

const CATEGORIES = [
  "The Setting",
  "The Plot",
  "The Characters",
  "The Director",
  "The Author",
] as const;
type Category = (typeof CATEGORIES)[number];

export type ConnectionBook = {
  isbn13: string;
  bookTitle: string;
  author: string;
  publicationYear: number | null;
  genre: string | null;
  movieTitle: string;
  releaseYear: number | null;
  director: string | null;
  storyPremise: string | null;
  settingHint: string | null;
  characterHint: string | null;
  scheduledDate: string | null;
  /** Meets the discoverable_adaptations content requirements, ignoring the date. */
  playable: boolean;
};

export type BookConnection = {
  isbn13: string;
  mode: ConnectionMode;
  rank: number;
  partnerIsbn13: string;
  category: Category;
  detail: string;
};

export type ShortlistEntry = {
  book: ConnectionBook;
  sameAuthor: boolean;
  sameDirector: boolean;
  /** The source's existing thread to this candidate in the other mode, used as a hint. */
  otherSide?: CrossModeHint;
};

export type CrossModeHint = { category: Category; detail: string };

export function otherMode(mode: ConnectionMode): ConnectionMode {
  return mode === "BOOK" ? "MOVIE" : "BOOK";
}

const STOPWORDS = new Set(
  (
    "a an and are as at be been but by for from has have he her his in into is it its of on or " +
    "she that the their them they this to was were when where which while who whom with " +
    "after before about between during over under through against among his hers him who's " +
    "one two three young old new must finds find becomes become set story life world"
  ).split(" "),
);

function normalize(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(value: string): string[] {
  return normalize(value)
    .split(" ")
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token));
}

/** Same written work, such as two editions of one novel, never counts as a connection. */
export function sameWork(left: ConnectionBook, right: ConnectionBook): boolean {
  return (
    normalize(left.bookTitle) === normalize(right.bookTitle) &&
    normalize(left.author) === normalize(right.author)
  );
}

function sameFilm(left: ConnectionBook, right: ConnectionBook): boolean {
  return (
    normalize(left.movieTitle) === normalize(right.movieTitle) &&
    left.releaseYear === right.releaseYear
  );
}

export function sameCreator(left: string | null, right: string | null): boolean {
  const a = normalize(left);
  return a.length > 0 && a === normalize(right);
}

/**
 * Pairs removed after editorial review because the link could read as
 * political, racial, antisemitic or religious commentary. Never re-seed them.
 */
export const EXCLUDED_PAIRS: readonly (readonly [string, string])[] = [
  ["9780679735779", "9780446353250"], // American Psycho × Art of the Deal
  ["9781400033416", "9780553212181"], // Beloved × Uncle Tom's Cabin
  ["9780553212181", "9780143107323"], // Uncle Tom's Cabin × Huckleberry Finn
  ["9780671028473", "9781499176810"], // Israel Rank × Duddy Kravitz
  ["9780446353250", "9788418022197"], // Art of the Deal × Glengarry Glen Ross
  ["9789695628546", "9780099845003"], // Anne Frank × I Capture the Castle
  ["9789695628546", "9780374169916"], // Anne Frank × Himmlers Hirn heißt Heydrich
  ["9780879759735", "9781869419578"], // Hitler and the Occult × Caging Skies
  ["9780879759735", "9782070374632"], // Hitler and the Occult × Reunion
  ["9780879759735", "9780449912423"], // Hitler and the Occult × Three Comrades
  ["9781592975068", "9781944757038"], // Book of Mormon × Bible
  ["9781592975068", "9783438051219"], // Book of Mormon × Bible
  ["9781592975068", "9780887847066"], // Book of Mormon × A Short History of Progress
  ["9789655179156", "9780393065039"], // The Angel × Body of Lies
  ["9789655179156", "9780143119746"], // The Angel × The Little Drummer Girl
  ["9780553271980", "9788025730294"], // Hannibal Rising × The Odessa File
  ["9780679311713", "9788439728597"], // Shake Hands with the Devil × Half of a Yellow Sun
  ["9780060809775", "9780553550610"], // Native Son × Just Mercy
  ["9780143107446", "9780312984922"], // The Centurions × The Green Berets
  ["9780871138545", "9780312984922"], // Charlie Wilson's War × The Green Berets
  ["9780141002323", "9782818014059"], // Chapayev and Void × Limonov
  ["9784087606232", "9780525156055"], // Kiss of the Spider Woman × Midnight Express
  ["9788492866090", "9788498381627"], // Kneller's Happy Campers × The Sea of Monsters (mismatched tone)
];

const EXCLUDED_PAIR_KEYS = new Set(
  EXCLUDED_PAIRS.flatMap(([a, b]) => [`${a}:${b}`, `${b}:${a}`]),
);

export function isExcludedPair(left: string, right: string): boolean {
  return EXCLUDED_PAIR_KEYS.has(`${left}:${right}`);
}

type Vector = Map<string, number>;

export function buildVectors(books: readonly ConnectionBook[]): Map<string, Vector> {
  const documents = books.map((book) => ({
    isbn13: book.isbn13,
    terms: tokens(
      [book.storyPremise, book.settingHint, book.characterHint, book.genre, book.genre]
        .filter(Boolean)
        .join(" "),
    ),
  }));
  const documentFrequency = new Map<string, number>();
  for (const document of documents) {
    for (const term of new Set(document.terms)) {
      documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    }
  }
  const vectors = new Map<string, Vector>();
  for (const document of documents) {
    const counts = new Map<string, number>();
    for (const term of document.terms) counts.set(term, (counts.get(term) ?? 0) + 1);
    const vector: Vector = new Map();
    let norm = 0;
    for (const [term, count] of counts) {
      const weight = count * Math.log(documents.length / (documentFrequency.get(term) ?? 1));
      vector.set(term, weight);
      norm += weight * weight;
    }
    norm = Math.sqrt(norm) || 1;
    for (const [term, weight] of vector) vector.set(term, weight / norm);
    vectors.set(document.isbn13, vector);
  }
  return vectors;
}

function cosine(left: Vector | undefined, right: Vector | undefined): number {
  if (!left || !right) return 0;
  const [small, large] = left.size < right.size ? [left, right] : [right, left];
  let total = 0;
  for (const [term, weight] of small) total += weight * (large.get(term) ?? 0);
  return total;
}

/**
 * Partners the LLM may choose from: playable books that are a different work
 * (and, for movies, a different film). Same-author and same-director partners
 * come first; the rest are ordered by premise similarity. Release dates are
 * ignored because threads are shown for every catalogue book. Partners in
 * `hints` (the source's threads in the other mode) are kept at the front.
 */
export function buildShortlist(
  source: ConnectionBook,
  books: readonly ConnectionBook[],
  mode: ConnectionMode,
  vectors: Map<string, Vector>,
  exclude: ReadonlySet<string> = new Set(),
  size = SHORTLIST_SIZE,
  hints: ReadonlyMap<string, CrossModeHint> = new Map(),
): ShortlistEntry[] {
  const scored = books
    .filter(
      (book) =>
        book.playable &&
        book.isbn13 !== source.isbn13 &&
        !exclude.has(book.isbn13) &&
        !isExcludedPair(source.isbn13, book.isbn13) &&
        !sameWork(source, book) &&
        (mode === "BOOK" || !sameFilm(source, book)),
    )
    .map((book) => {
      const sameAuthor = sameCreator(source.author, book.author);
      const sameDirector = mode === "MOVIE" && sameCreator(source.director, book.director);
      const similarity = cosine(vectors.get(source.isbn13), vectors.get(book.isbn13));
      const creator = sameAuthor || sameDirector ? 1 : 0;
      return { book, sameAuthor, sameDirector, score: creator + similarity };
    })
    .sort(
      (left, right) =>
        right.score - left.score ||
        left.book.isbn13.localeCompare(right.book.isbn13),
    );
  const hinted = scored.filter((entry) => hints.has(entry.book.isbn13));
  const rest = scored.filter((entry) => !hints.has(entry.book.isbn13));
  const creators = rest.filter((entry) => entry.sameAuthor || entry.sameDirector).slice(0, 5);
  const others = rest.filter((entry) => !entry.sameAuthor && !entry.sameDirector);
  return [...hinted, ...creators, ...others]
    .slice(0, size)
    .map(({ book, sameAuthor, sameDirector }) => {
      const otherSide = hints.get(book.isbn13);
      return otherSide
        ? { book, sameAuthor, sameDirector, otherSide }
        : { book, sameAuthor, sameDirector };
    });
}

function describe(book: ConnectionBook, mode: ConnectionMode): string {
  const premise = book.storyPremise?.trim() || "No premise available.";
  const setting = book.settingHint?.trim() ? ` Setting: ${book.settingHint.trim()}.` : "";
  return mode === "BOOK"
    ? `"${book.bookTitle}" by ${book.author}${book.publicationYear ? ` (${book.publicationYear})` : ""}. Premise: ${premise}${setting}`
    : `Film "${book.movieTitle}"${book.releaseYear ? ` (${book.releaseYear})` : ""}, adapted from "${book.bookTitle}" by ${book.author}. Story: ${premise}${setting}`;
}

export const CONNECTION_SYSTEM_PROMPT =
  "You find genuine, factual, spoiler-free connections between works for a book-and-movie discovery app. " +
  "Only choose connections you are confident are true. Use original wording and never copy blurbs or synopses.";

export function buildConnectionPrompt(
  source: ConnectionBook,
  shortlist: readonly ShortlistEntry[],
  mode: ConnectionMode,
  needed: number,
): string {
  const kind = mode === "BOOK" ? "book" : "film";
  const otherKind = mode === "BOOK" ? "film" : "book";
  const creatorNote = (entry: ShortlistEntry) =>
    entry.sameDirector
      ? " [same director]"
      : entry.sameAuthor
        ? mode === "BOOK"
          ? " [same author]"
          : " [adapted from the same author]"
        : "";
  const hintNote = (entry: ShortlistEntry) =>
    entry.otherSide
      ? ` [as ${otherKind}s these share ${entry.otherSide.category.replace(/^The /, "the ").toLowerCase()}: "${entry.otherSide.detail}"]`
      : "";
  const hinted = shortlist.some((entry) => entry.otherSide);
  return `Source ${kind}: ${describe(source, mode)}

Candidate ${kind}s:
${shortlist.map((entry, index) => `${index}: ${describe(entry.book, mode)}${creatorNote(entry)}${hintNote(entry)}`).join("\n")}

Choose up to ${needed} candidate ${kind}s that share a genuine element with the source ${kind}, strongest first.
Compare the ${kind}s${mode === "MOVIE" ? " as films" : " as books"}.
For each, give:
- candidate_index: the candidate number.
- category: "The Setting", "The Plot", or "The Characters"${
    shortlist.some((entry) => entry.sameAuthor || entry.sameDirector)
      ? `, or "The Author"${mode === "MOVIE" ? '/"The Director"' : ""} only for candidates marked as sharing that creator`
      : ""
  }.
- detail: a 3-to-6-word factual phrase true of both ${kind}s, e.g. "Victorian London orphan's survival" or "Small-town Maine horror". Do not end it with the category word.
- strength: "strong" when a fan of one would clearly recognise the shared element in the other, "weak" otherwise.

STRICT RULES:
- The shared element must be specific and true of both; skip vague links like "a journey", "love" or "a family in crisis".
- Prefer fewer strong connections over weak ones.${
    hinted
      ? `
- A candidate marked "as ${otherKind}s these share ..." is already linked to the source as ${otherKind}s. Choose it only if the ${kind}s genuinely share that element too, and write a new detail for the ${kind}s. Prefer a different candidate when it shares an equally strong element.`
      : ""
  }
- Do not name either title or any character, and reveal no twists or endings.
- Return an empty list if no candidate genuinely shares an element.`;
}

export const CONNECTION_JSON_SCHEMA = {
  type: "object",
  properties: {
    connections: {
      type: "array",
      maxItems: MAX_CONNECTIONS,
      items: {
        type: "object",
        properties: {
          candidate_index: { type: "integer" },
          category: { type: "string", enum: [...CATEGORIES] },
          detail: { type: "string" },
          strength: { type: "string", enum: ["strong", "weak"] },
        },
        required: ["candidate_index", "category", "detail", "strength"],
        additionalProperties: false,
      },
    },
  },
  required: ["connections"],
  additionalProperties: false,
} as const;

const ConnectionResponseSchema = z.object({
  connections: z
    .array(
      z.object({
        candidate_index: z.number().int(),
        category: z.enum(CATEGORIES),
        detail: z.string(),
        strength: z.enum(["strong", "weak"]),
      }),
    )
    .max(MAX_CONNECTIONS),
});

export type ProposedConnection = {
  candidateIndex: number;
  category: Category;
  detail: string;
  strength?: "strong" | "weak";
};

function cleanDetail(value: string): string {
  return value.replace(/\s+/g, " ").replace(/[.;:,]+$/, "").trim();
}

/**
 * Keeps only valid proposals: an existing, unused candidate; creator
 * categories only for machine-verified shared creators (with fixed wording);
 * a short detail that names neither title.
 */
export function acceptConnections(
  source: ConnectionBook,
  shortlist: readonly ShortlistEntry[],
  mode: ConnectionMode,
  proposals: readonly ProposedConnection[],
  needed: number,
): { partner: ConnectionBook; category: Category; detail: string }[] {
  const accepted: { partner: ConnectionBook; category: Category; detail: string }[] = [];
  const used = new Set<number>();
  for (const proposal of proposals) {
    if (accepted.length >= needed) break;
    const entry = shortlist[proposal.candidateIndex];
    if (!entry || used.has(proposal.candidateIndex) || proposal.strength === "weak") continue;
    let detail = cleanDetail(proposal.detail);
    if (proposal.category === "The Author") {
      if (!entry.sameAuthor) continue;
      detail = mode === "BOOK" ? `Written by ${source.author}` : `Adapted from ${source.author}`;
    } else if (proposal.category === "The Director") {
      if (mode !== "MOVIE" || !entry.sameDirector || !source.director) continue;
      detail = `Directed by ${source.director}`;
    } else {
      const words = detail.split(" ").length;
      if (detail.length < 3 || detail.length > 60 || words < 2 || words > 6) continue;
      const lower = normalize(detail);
      const titles = [source, entry.book].flatMap((book) =>
        mode === "BOOK" ? [book.bookTitle] : [book.movieTitle, book.bookTitle],
      );
      if (titles.some((title) => normalize(title).length > 3 && lower.includes(normalize(title)))) {
        continue;
      }
    }
    used.add(proposal.candidateIndex);
    accepted.push({ partner: entry.book, category: proposal.category, detail });
  }
  return accepted;
}

/**
 * Same-author threads hold in both modes ("Written by" / "Adapted from"), so
 * they carry across without an LLM call; acceptConnections still verifies them.
 */
export function carriedAuthorProposals(shortlist: readonly ShortlistEntry[]): ProposedConnection[] {
  return shortlist.flatMap((entry, candidateIndex) =>
    entry.otherSide?.category === "The Author" && entry.sameAuthor
      ? [{ candidateIndex, category: "The Author" as const, detail: "", strength: "strong" as const }]
      : [],
  );
}

export async function proposeConnections(
  client: LlmJsonClient,
  source: ConnectionBook,
  shortlist: readonly ShortlistEntry[],
  mode: ConnectionMode,
  needed: number,
): Promise<ProposedConnection[]> {
  if (!shortlist.length || needed <= 0) return [];
  const raw = await client.completeJson({
    system: CONNECTION_SYSTEM_PROMPT,
    prompt: buildConnectionPrompt(source, shortlist, mode, needed),
    schemaName: "book_connections",
    jsonSchema: CONNECTION_JSON_SCHEMA as unknown as Record<string, unknown>,
  });
  return ConnectionResponseSchema.parse(raw).connections.map((connection) => ({
    candidateIndex: connection.candidate_index,
    category: connection.category,
    detail: connection.detail,
    strength: connection.strength,
  }));
}

/** In-memory connection set that keeps ranks contiguous and adds reverse pairs. */
export class ConnectionStore {
  private readonly byKey = new Map<string, BookConnection[]>();
  readonly added: BookConnection[] = [];

  constructor(existing: readonly BookConnection[] = []) {
    for (const connection of existing) this.list(connection.isbn13, connection.mode).push(connection);
    for (const list of this.byKey.values()) list.sort((a, b) => a.rank - b.rank);
  }

  list(isbn13: string, mode: ConnectionMode): BookConnection[] {
    const key = `${isbn13}|${mode}`;
    let list = this.byKey.get(key);
    if (!list) {
      list = [];
      this.byKey.set(key, list);
    }
    return list;
  }

  count(isbn13: string, mode: ConnectionMode): number {
    return this.list(isbn13, mode).length;
  }

  partners(isbn13: string, mode: ConnectionMode): Set<string> {
    return new Set(this.list(isbn13, mode).map((connection) => connection.partnerIsbn13));
  }

  add(
    isbn13: string,
    mode: ConnectionMode,
    partnerIsbn13: string,
    category: Category,
    detail: string,
  ): boolean {
    const list = this.list(isbn13, mode);
    if (
      isbn13 === partnerIsbn13 ||
      list.length >= MAX_CONNECTIONS ||
      list.some((connection) => connection.partnerIsbn13 === partnerIsbn13)
    ) {
      return false;
    }
    const used = new Set(list.map((connection) => connection.rank));
    let rank = 1;
    while (used.has(rank)) rank += 1;
    const connection: BookConnection = { isbn13, mode, rank, partnerIsbn13, category, detail };
    list.push(connection);
    list.sort((a, b) => a.rank - b.rank);
    this.added.push(connection);
    return true;
  }

  /** Adds A→B and, when B still has room, the reverse B→A with the same shared element. */
  addPair(
    source: string,
    mode: ConnectionMode,
    partner: string,
    category: Category,
    detail: string,
  ): boolean {
    const added = this.add(source, mode, partner, category, detail);
    if (added) this.add(partner, mode, source, category, detail);
    return added;
  }
}

type ReportEntry = {
  isbn13: string;
  bookTitle: string;
  mode: ConnectionMode;
  partners: { isbn13: string; title: string; category: string; detail: string; via?: string }[];
};

type CrossModeConnection = {
  isbn13: string;
  mode: ConnectionMode;
  partnerIsbn13: string;
  /** carried: same-author copy without an LLM call; hinted: LLM chose the other mode's partner. */
  how: "carried" | "hinted";
};

export async function generateConnections(options: {
  apply: boolean;
  limit?: number;
  isbn13s?: string[];
  /** Only fill a mode that is empty while the other mode has a thread. */
  oneSided?: boolean;
  client?: LlmJsonClient;
}): Promise<void> {
  const baseUrl = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const client = options.client ?? createLlmClient();
  const books = await readCatalogue(baseUrl, serviceKey);
  const byIsbn = new Map(books.map((book) => [book.isbn13, book]));
  const existing = await readConnections(baseUrl, serviceKey);
  const store = new ConnectionStore(existing);
  const vectors = buildVectors(books);

  const wanted = options.isbn13s?.length ? new Set(options.isbn13s) : null;
  const sources = books
    .filter((book) => !wanted || wanted.has(book.isbn13))
    .sort((left, right) => left.isbn13.localeCompare(right.isbn13))
    .slice(0, options.limit ?? books.length);
  const jobs = sources
    .flatMap((book) => CONNECTION_MODES.map((mode) => ({ book, mode })))
    .filter(
      ({ book, mode }) =>
        !options.oneSided ||
        (store.count(book.isbn13, mode) === 0 && store.count(book.isbn13, otherMode(mode)) > 0),
    );
  const failed: { isbn13: string; mode: ConnectionMode; error: string }[] = [];
  const unpaired: { isbn13: string; bookTitle: string; mode: ConnectionMode }[] = [];
  const crossMode: CrossModeConnection[] = [];
  let llmCalls = 0;

  console.log(
    `Generating Common Thread connections for ${sources.length} books, ${jobs.length} book/mode slots (${existing.length} existing) via ${client.model}...`,
  );
  let next = 0;
  let completed = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const { book, mode } = jobs[next++]!;
      try {
        const needed = MAX_CONNECTIONS - store.count(book.isbn13, mode);
        if (needed > 0) {
          const hints = new Map<string, CrossModeHint>();
          if (store.count(book.isbn13, mode) === 0) {
            for (const connection of store.list(book.isbn13, otherMode(mode))) {
              hints.set(connection.partnerIsbn13, {
                category: connection.category,
                detail: connection.detail,
              });
            }
          }
          const shortlist = buildShortlist(
            book,
            books,
            mode,
            vectors,
            store.partners(book.isbn13, mode),
            SHORTLIST_SIZE,
            hints,
          );
          let accepted = acceptConnections(
            book,
            shortlist,
            mode,
            carriedAuthorProposals(shortlist),
            needed,
          );
          const carried = accepted.length > 0;
          if (!carried) {
            llmCalls += 1;
            const proposals = await proposeConnections(client, book, shortlist, mode, needed);
            accepted = acceptConnections(book, shortlist, mode, proposals, needed);
          }
          for (const connection of accepted) {
            const added = store.addPair(
              book.isbn13,
              mode,
              connection.partner.isbn13,
              connection.category,
              connection.detail,
            );
            if (added && hints.has(connection.partner.isbn13)) {
              crossMode.push({
                isbn13: book.isbn13,
                mode,
                partnerIsbn13: connection.partner.isbn13,
                how: carried ? "carried" : "hinted",
              });
            }
          }
        }
        if (store.count(book.isbn13, mode) === 0) {
          unpaired.push({ isbn13: book.isbn13, bookTitle: book.bookTitle, mode });
        }
      } catch (error) {
        failed.push({
          isbn13: book.isbn13,
          mode,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      completed += 1;
      if (completed % 50 === 0 || completed === jobs.length) {
        console.log(`  ${completed}/${jobs.length} processed (${failed.length} failed)`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, jobs.length) }, () => worker()));

  const coverage = summarizeCoverage(books, store);
  const report = {
    generatedAt: new Date().toISOString(),
    model: client.model,
    applied: false,
    sources: sources.length,
    llmCalls,
    existing: existing.length,
    added: store.added,
    crossMode,
    unpaired: unpaired.filter(({ isbn13, mode }) => store.count(isbn13, mode) === 0),
    failed,
    coverage,
  };
  if (options.apply) {
    await insertConnections(baseUrl, serviceKey, store.added);
    report.applied = true;
  }
  const json = writeCheckpoint(REPORT_NAME, report);
  const human = checkpointPath(REPORT_NAME).replace(/\.json$/, "-human.md");
  writeFileSync(human, humanReport(report, byIsbn), "utf8");
  console.log(
    JSON.stringify(
      {
        sources: report.sources,
        llmCalls,
        existing: existing.length,
        added: store.added.length,
        crossMode: {
          carried: crossMode.filter((item) => item.how === "carried").length,
          hinted: crossMode.filter((item) => item.how === "hinted").length,
        },
        unpaired: report.unpaired.length,
        failed: failed.length,
        coverage,
        applied: report.applied,
        reports: { json, human },
      },
      null,
      2,
    ),
  );
}

/** Uploads the connections from the last reviewed dry-run report. */
export async function uploadConnections(): Promise<void> {
  const baseUrl = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const path = checkpointPath(REPORT_NAME);
  if (!existsSync(path)) throw new Error(`No dry-run report at ${path}; run generate-connections first.`);
  const report = JSON.parse(readFileSync(path, "utf8")) as { applied: boolean; added: BookConnection[] };
  if (report.applied) throw new Error("This report has already been applied.");
  const existing = await readConnections(baseUrl, serviceKey);
  const taken = new Set(existing.map((row) => `${row.isbn13}|${row.mode}|${row.rank}`));
  const clash = report.added.find((row) => taken.has(`${row.isbn13}|${row.mode}|${row.rank}`));
  if (clash) {
    throw new Error(
      `Connections changed since the dry run (${clash.isbn13} ${clash.mode} rank ${clash.rank}); rerun generate-connections.`,
    );
  }
  await insertConnections(baseUrl, serviceKey, report.added);
  writeCheckpoint(REPORT_NAME, { ...report, applied: true });
  console.log(`Uploaded ${report.added.length} connections.`);
}

export function summarizeCoverage(
  books: readonly ConnectionBook[],
  store: ConnectionStore,
): Record<ConnectionMode, { withConnection: number; total: number }> {
  const summary = {} as Record<ConnectionMode, { withConnection: number; total: number }>;
  for (const mode of CONNECTION_MODES) {
    summary[mode] = {
      total: books.length,
      withConnection: books.filter((book) => store.count(book.isbn13, mode) > 0).length,
    };
  }
  return summary;
}

function humanReport(
  report: {
    applied: boolean;
    added: BookConnection[];
    crossMode: CrossModeConnection[];
    unpaired: { isbn13: string; bookTitle: string; mode: ConnectionMode }[];
    failed: { isbn13: string; mode: ConnectionMode; error: string }[];
    coverage: ReturnType<typeof summarizeCoverage>;
  },
  byIsbn: Map<string, ConnectionBook>,
): string {
  const escape = (value: string) => value.replace(/\|/g, "\\|");
  const via = new Map<string, string>();
  for (const item of report.crossMode) {
    via.set(`${item.isbn13}|${item.mode}|${item.partnerIsbn13}`, item.how);
    via.set(`${item.partnerIsbn13}|${item.mode}|${item.isbn13}`, item.how);
  }
  const grouped = new Map<string, ReportEntry>();
  for (const connection of report.added) {
    const key = `${connection.isbn13}|${connection.mode}`;
    const source = byIsbn.get(connection.isbn13);
    const partner = byIsbn.get(connection.partnerIsbn13);
    const entry = grouped.get(key) ?? {
      isbn13: connection.isbn13,
      bookTitle: source?.bookTitle ?? connection.isbn13,
      mode: connection.mode,
      partners: [],
    };
    entry.partners.push({
      isbn13: connection.partnerIsbn13,
      title:
        connection.mode === "BOOK"
          ? partner?.bookTitle ?? connection.partnerIsbn13
          : partner?.movieTitle ?? connection.partnerIsbn13,
      category: connection.category,
      detail: connection.detail,
      via: via.get(`${connection.isbn13}|${connection.mode}|${connection.partnerIsbn13}`),
    });
    grouped.set(key, entry);
  }
  const lines = [
    `# Common Thread connections ${report.applied ? "upload" : "dry run"}`,
    "",
    "| Mode | Books with a connection |",
    "|---|---|",
    ...CONNECTION_MODES.map(
      (mode) =>
        `| ${mode} | ${report.coverage[mode].withConnection}/${report.coverage[mode].total} |`,
    ),
    "",
    `## New connections (${report.added.length})`,
    "",
    "Partners marked [carried from other side] reuse a same-author thread; [hinted by other side] means the LLM chose the other mode's partner and wrote a new detail.",
    "",
    "| Book | Mode | Partners |",
    "|---|---|---|",
    ...[...grouped.values()].map(
      (entry) =>
        `| ${escape(entry.bookTitle)} (${entry.isbn13}) | ${entry.mode} | ${escape(
          entry.partners
            .map(
              (partner) =>
                `${partner.title} — ${partner.category}: ${partner.detail}${
                  partner.via ? ` [${partner.via} ${partner.via === "carried" ? "from" : "by"} other side]` : ""
                }`,
            )
            .join("; "),
        )} |`,
    ),
    "",
    `## Needs review: no connection (${report.unpaired.length})`,
    "",
    ...report.unpaired.map((item) => `- ${item.bookTitle} (${item.isbn13}) — ${item.mode}`),
    "",
    `## Failed (${report.failed.length})`,
    "",
    ...report.failed.map((item) => `- ${item.isbn13} ${item.mode}: ${item.error}`),
    "",
  ];
  return lines.join("\n");
}

const CatalogueRowSchema = z.object({
  isbn13: z.string(),
  book_title: z.string(),
  author: z.string(),
  publication_year: z.number().int().nullable(),
  genre: z.string().nullable(),
  movie_title: z.string(),
  release_year: z.number().int().nullable(),
  director: z.string().nullable(),
  story_premise: z.string().nullable(),
  setting_hint: z.string().nullable(),
  character_hint: z.string().nullable(),
  premise_short: z.string().nullable(),
  premise_decoys: z.array(z.string()).nullable(),
  premise_keywords: z.array(z.string()).nullable(),
  scheduled_date: z.string().nullable(),
});

const CATALOGUE_SELECT =
  "isbn13,book_title,author,publication_year,genre,movie_title,release_year,director,story_premise,setting_hint,character_hint,premise_short,premise_decoys,premise_keywords,scheduled_date";

function filled(value: string | null): boolean {
  return Boolean(value?.trim());
}

async function readCatalogue(baseUrl: string, serviceKey: string): Promise<ConnectionBook[]> {
  const books: ConnectionBook[] = [];
  for (let offset = 0; offset < 20_000; offset += PAGE_SIZE) {
    const page =
      (await fetchJson<unknown[]>(
        `${baseUrl}/rest/v1/catalog_items?select=${CATALOGUE_SELECT}&tmdb_id=not.is.null&movie_title=not.is.null&order=isbn13.asc&offset=${offset}&limit=${PAGE_SIZE}`,
        { headers: serviceHeaders(serviceKey) },
      )) ?? [];
    for (const raw of page) {
      const row = CatalogueRowSchema.parse(raw);
      if (!row.movie_title.trim()) continue;
      books.push({
        isbn13: row.isbn13,
        bookTitle: row.book_title,
        author: row.author,
        publicationYear: row.publication_year,
        genre: row.genre,
        movieTitle: row.movie_title,
        releaseYear: row.release_year,
        director: row.director,
        storyPremise: row.story_premise,
        settingHint: row.setting_hint,
        characterHint: row.character_hint,
        scheduledDate: row.scheduled_date,
        playable:
          row.release_year !== null &&
          filled(row.director) &&
          filled(row.setting_hint) &&
          filled(row.character_hint) &&
          filled(row.premise_short) &&
          (row.premise_decoys?.length ?? 0) === 2 &&
          (row.premise_keywords?.length ?? 0) >= 2,
      });
    }
    if (page.length < PAGE_SIZE) break;
  }
  return books;
}

const ConnectionRowSchema = z.object({
  isbn13: z.string(),
  mode: z.enum(CONNECTION_MODES),
  rank: z.number().int(),
  partner_isbn13: z.string(),
  connection_category: z.enum(CATEGORIES),
  connection_detail: z.string(),
});

async function readConnections(baseUrl: string, serviceKey: string): Promise<BookConnection[]> {
  const rows: BookConnection[] = [];
  for (let offset = 0; offset < 50_000; offset += PAGE_SIZE) {
    const page =
      (await fetchJson<unknown[]>(
        `${baseUrl}/rest/v1/book_connections?select=isbn13,mode,rank,partner_isbn13,connection_category,connection_detail&order=isbn13.asc,mode.asc,rank.asc&offset=${offset}&limit=${PAGE_SIZE}`,
        { headers: serviceHeaders(serviceKey) },
      )) ?? [];
    for (const raw of page) {
      const row = ConnectionRowSchema.parse(raw);
      rows.push({
        isbn13: row.isbn13,
        mode: row.mode,
        rank: row.rank,
        partnerIsbn13: row.partner_isbn13,
        category: row.connection_category,
        detail: row.connection_detail,
      });
    }
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

async function insertConnections(
  baseUrl: string,
  serviceKey: string,
  connections: readonly BookConnection[],
): Promise<void> {
  for (let index = 0; index < connections.length; index += PAGE_SIZE) {
    await fetchJson(`${baseUrl}/rest/v1/book_connections`, {
      method: "POST",
      headers: {
        ...serviceHeaders(serviceKey),
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: connections.slice(index, index + PAGE_SIZE).map((connection) => ({
        isbn13: connection.isbn13,
        mode: connection.mode,
        rank: connection.rank,
        partner_isbn13: connection.partnerIsbn13,
        connection_category: connection.category,
        connection_detail: connection.detail,
      })),
    });
  }
}


function serviceHeaders(serviceKey: string): Record<string, string> {
  return { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
}
