import type { CoverTheme } from '@/components/typographic-cover';

import type { DailyPuzzle, GameChoice } from './game-engine';
import type { BookCandidate } from '@/data/library-data';
import { shuffleChoices } from './game-engine';
import { currentPuzzleDate } from './scores';
import { getSupabaseClient, initializeAnonymousSession } from './supabase';

export type CatalogRow = {
  isbn13: string;
  book_title: string;
  author: string;
  publication_year: number | null;
  genre: string | null;
  cover_theme: CoverTheme;
  book_cover_url?: string | null;
  book_cover_publisher?: string | null;
  google_books_cover_url?: string | null;
  tmdb_id: number | null;
  movie_title: string | null;
  release_year: number | null;
  director: string | null;
  movie_poster_path: string | null;
  lead_characters: unknown;
  lead_actors: unknown;
  lead_profile_paths?: unknown;
  lead_actor_genders?: unknown;
  setting_hint: string | null;
  character_hint: string | null;
  story_premise: string | null;
  premise_short: string | null;
  premise_decoys: unknown;
  premise_keywords: unknown;
};

export type ThreadRow = {
  pair_mode: 'BOOK_PAIR' | 'MOVIE_PAIR' | 'CROSSOVER';
  item_a_isbn13: string;
  item_b_isbn13: string;
  connection_category: string;
  connection_detail: string;
  decoy_1_category: string;
  decoy_1_detail: string;
  decoy_2_category: string;
  decoy_2_detail: string;
};

export type DailyRoundDetails = {
  isbn13: string;
  title: string;
  author: string;
  publicationYear: number | null;
  genre: string | null;
  coverTheme: CoverTheme;
  bookCoverUrl?: string | null;
  bookCoverPublisher?: string | null;
  settingHint: string;
  characterHint: string;
  storyPremise: string;
  premiseShort: string;
  premiseKeywords: string[];
  movieTitle: string;
  releaseYear: number;
  director: string;
  cast: string;
  characters: string;
  castProfilePaths?: (string | null)[];
  castMembers?: CastMember[];
  tmdbId: number | null;
  moviePosterPath: string | null;
};

export type CastMember = {
  actor: string;
  character?: string;
  profilePath: string | null;
  gender: number;
};

export type BonusItem = {
  isbn13: string;
  kind: 'book' | 'movie';
  title: string;
  author: string;
  genre: string | null;
  coverTheme: CoverTheme;
  movieTitle: string | null;
  moviePosterPath: string | null;
  bookCoverUrl?: string | null;
  bookCoverPublisher?: string | null;
};

export type ProductionDailyPuzzle = {
  id: string;
  puzzleDate: string;
  puzzle: DailyPuzzle;
  roundDetails: Record<string, DailyRoundDetails>;
  bonusItems: readonly [BonusItem, BonusItem];
  pairMode: ThreadRow['pair_mode'];
};

export class PuzzleUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PuzzleUnavailableError';
  }
}

export function shouldResolvePracticeAdaptation(error: unknown): boolean {
  return (
    error instanceof PuzzleUnavailableError &&
    (error.message.includes('does not have a playable screen adaptation') ||
      error.message.includes('adaptation is not ready for premise practice'))
  );
}

export type AdaptationPractice = {
  details: DailyRoundDetails;
  choices: GameChoice[];
  correctChoiceId: string;
};

export async function fetchAdaptationPractice(
  isbn13: string,
  title?: string,
  author?: string,
  tmdbId?: number,
  resolvedTarget?: BookCandidate,
  signal?: AbortSignal
): Promise<AdaptationPractice> {
  const requestSignal = signal ?? new AbortController().signal;
  const select =
    'isbn13,book_title,author,genre,cover_theme,book_cover_url,book_cover_publisher,google_books_cover_url,publication_year,tmdb_id,movie_title,release_year,director,movie_poster_path,lead_characters,lead_actors,lead_profile_paths,lead_actor_genders,setting_hint,character_hint,story_premise,premise_short,premise_decoys,premise_keywords';
  let target = resolvedTarget ? catalogRowFromCandidate(resolvedTarget) : null;
  let supabase = getSupabaseClient();
  if (!target) {
    if (!supabase) throw new PuzzleUnavailableError('Adaptle is not connected to Supabase yet.');
    await initializeAnonymousSession();
    const result = await supabase
      .from('catalog_items')
      .select(select)
      .eq('isbn13', isbn13)
      .abortSignal(requestSignal)
      .maybeSingle();
    if (result.error) throw result.error;
    target = result.data;
  }
  if ((!target || !target.tmdb_id) && tmdbId) {
    if (!supabase) throw new PuzzleUnavailableError('Adaptle is not connected to Supabase yet.');
    await initializeAnonymousSession();
    const byTmdb = await supabase
      .from('catalog_items')
      .select(select)
      .eq('tmdb_id', tmdbId)
      .limit(1)
      .abortSignal(requestSignal)
      .maybeSingle();
    if (byTmdb.error) throw byTmdb.error;
    target = byTmdb.data;
  }
  if ((!target || !target.tmdb_id) && title && author) {
    if (!supabase) throw new PuzzleUnavailableError('Adaptle is not connected to Supabase yet.');
    await initializeAnonymousSession();
    const fallback = await supabase
      .from('catalog_items')
      .select(select)
      .ilike('book_title', `%${normalizeCatalogLabel(title).replace(/^the /i, '')}%`)
      .ilike('author', `%${normalizeCatalogLabel(author).split(/\s+/).at(-1) ?? ''}%`)
      .not('tmdb_id', 'is', null)
      .limit(1)
      .abortSignal(requestSignal)
      .maybeSingle();
    if (fallback.error) throw fallback.error;
    target = fallback.data;
  }
  if (!target || !target.tmdb_id) {
    throw new PuzzleUnavailableError('This book does not have a playable screen adaptation.');
  }
  if (!hasCompletePracticeData(target as CatalogRow)) {
    throw new PuzzleUnavailableError('This adaptation is not ready for premise practice yet.');
  }
  const targetDetails = toRoundDetails(target as CatalogRow);

  let selected = tailoredPremiseDecoys(target as CatalogRow);
  if (!selected) {
    if (!supabase) supabase = getSupabaseClient();
    if (!supabase) throw new PuzzleUnavailableError('Adaptle is not connected to Supabase yet.');
    await initializeAnonymousSession();
    const { data: decoyRows, error: decoyError } = await supabase
      .from('catalog_items')
      .select(select)
      .neq('isbn13', target.isbn13)
      .not('tmdb_id', 'is', null)
      .not('premise_short', 'is', null)
      .not('premise_keywords', 'is', null)
      .limit(30)
      .abortSignal(requestSignal);
    if (decoyError) throw decoyError;
    const validDecoys = (decoyRows as CatalogRow[]).filter(hasPremiseChoice);
    if (validDecoys.length < 2)
      throw new PuzzleUnavailableError('Practice choices are not ready yet.');
    selected = selectPremiseDecoys(target as CatalogRow, validDecoys, `${isbn13}:practice`);
  }
  const correct = toPremiseChoice(target as CatalogRow);

  return {
    details: targetDetails,
    correctChoiceId: correct.id,
    choices: shuffleChoices([correct, ...selected], `${isbn13}:practice-choices`),
  };
}

export async function fetchDailyPuzzle(
  signal?: AbortSignal,
  puzzleDate = currentPuzzleDate()
): Promise<ProductionDailyPuzzle> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new PuzzleUnavailableError('Adaptle is not connected to Supabase yet.');
  }

  await initializeAnonymousSession();
  const request = supabase.rpc('get_daily_puzzle', { puzzle_date: puzzleDate });
  if (signal) request.abortSignal(signal);
  const { data: payload, error } = await request;
  if (error) throw error;
  if (!payload || typeof payload !== 'object') {
    throw new PuzzleUnavailableError("Today's puzzle is not ready yet.");
  }

  const batched = payload as {
    books?: unknown;
    thread?: unknown;
    bonusRows?: unknown;
  };
  const rows = Array.isArray(batched.books) ? batched.books : null;
  if (!rows || rows.length !== 5) {
    throw new PuzzleUnavailableError(
      `Today's puzzle is not ready yet. Expected 5 published books but found ${rows?.length ?? 0}.`
    );
  }

  const books = rows as CatalogRow[];
  validateBooks(books);

  const thread = batched.thread as ThreadRow | null;
  if (!thread) {
    throw new PuzzleUnavailableError(
      "Today's five books are published, but its common-thread bonus is not ready yet."
    );
  }

  const threadRow = thread;
  const bonusRows = Array.isArray(batched.bonusRows) ? batched.bonusRows : null;
  if (!bonusRows || bonusRows.length !== 2) {
    throw new PuzzleUnavailableError("Today's common-thread works are not available yet.");
  }

  return buildDailyPuzzle(puzzleDate, books, threadRow, bonusRows as CatalogRow[]);
}

export async function fetchPlayablePuzzleDates(
  beforeDate = currentPuzzleDate(),
  limit = 7,
  signal?: AbortSignal
): Promise<string[]> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new PuzzleUnavailableError('Adaptle is not connected to Supabase yet.');
  await initializeAnonymousSession();
  const request = supabase.rpc('get_playable_puzzle_dates', {
    p_before: beforeDate,
    p_limit: limit,
  });
  if (signal) request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  return (Array.isArray(data) ? data : [])
    .map((row) =>
      typeof row === 'string'
        ? row
        : row &&
            typeof row === 'object' &&
            'get_playable_puzzle_dates' in row &&
            typeof row.get_playable_puzzle_dates === 'string'
          ? row.get_playable_puzzle_dates
          : null
    )
    .filter((date): date is string => Boolean(date && /^\d{4}-\d{2}-\d{2}$/.test(date)));
}

export function buildDailyPuzzle(
  puzzleDate: string,
  books: CatalogRow[],
  thread: ThreadRow,
  bonusRows: CatalogRow[]
): ProductionDailyPuzzle {
  if (books.length !== 5) {
    throw new PuzzleUnavailableError(
      `Today's puzzle is not ready yet. Expected 5 published books but found ${books.length}.`
    );
  }
  validateBooks(books);
  if (bonusRows.length !== 2) {
    throw new PuzzleUnavailableError("Today's common-thread works are not available yet.");
  }

  const bonusBooksByIsbn = new Map(bonusRows.map((book) => [book.isbn13, book]));
  const firstBonus = bonusBooksByIsbn.get(thread.item_a_isbn13);
  const secondBonus = bonusBooksByIsbn.get(thread.item_b_isbn13);
  if (!firstBonus || !secondBonus) {
    throw new PuzzleUnavailableError("Today's common-thread works are not available yet.");
  }

  return {
    id: puzzleSequenceForDate(puzzleDate),
    puzzleDate,
    puzzle: toGamePuzzle(puzzleDate, books, thread),
    roundDetails: Object.fromEntries(books.map((book) => [book.isbn13, toRoundDetails(book)])),
    bonusItems: [
      toBonusItem(firstBonus, thread.pair_mode, 0),
      toBonusItem(secondBonus, thread.pair_mode, 1),
    ],
    pairMode: thread.pair_mode,
  };
}

function toGamePuzzle(date: string, books: CatalogRow[], thread: ThreadRow): DailyPuzzle {
  return {
    id: puzzleSequenceForDate(date),
    rounds: books.map((book, index) => {
      const correct = toPremiseChoice(book);
      const decoys = selectPremiseDecoys(
        book,
        books.filter((candidate) => candidate.isbn13 !== book.isbn13),
        `${date}:${book.isbn13}:decoys`
      );
      return {
        id: book.isbn13,
        correctChoiceId: correct.id,
        choices: shuffleChoices([correct, ...decoys], `${date}:${book.isbn13}:${index}`),
      };
    }),
    bonus: {
      id: `${thread.item_a_isbn13}-${thread.item_b_isbn13}`,
      correctChoiceId: 'connection',
      choices: shuffleChoices(
        [
          {
            id: 'connection',
            label: `${thread.connection_category} — ${thread.connection_detail}`,
          },
          {
            id: 'decoy-1',
            label: `${thread.decoy_1_category} — ${thread.decoy_1_detail}`,
          },
          {
            id: 'decoy-2',
            label: `${thread.decoy_2_category} — ${thread.decoy_2_detail}`,
          },
        ],
        `${date}:bonus`
      ),
    },
  };
}

function toRoundDetails(book: CatalogRow): DailyRoundDetails {
  return {
    isbn13: book.isbn13,
    title: book.book_title,
    author: book.author,
    publicationYear: book.publication_year,
    genre: book.genre,
    coverTheme: book.cover_theme,
    bookCoverUrl: book.book_cover_url ?? book.google_books_cover_url ?? null,
    bookCoverPublisher: book.book_cover_publisher ?? null,
    settingHint: requireText(book.setting_hint, 'setting_hint'),
    characterHint: requireText(book.character_hint, 'character_hint'),
    storyPremise: optionalText(book.story_premise) ?? requirePremise(book.premise_short),
    premiseShort: requirePremise(book.premise_short),
    premiseKeywords: readPremiseKeywords(book.premise_keywords),
    movieTitle: requireText(book.movie_title, 'movie_title'),
    releaseYear: requireNumber(book.release_year, 'release_year'),
    director: requireText(book.director, 'director'),
    cast: readOptionalStringArray(book.lead_actors).join(', '),
    characters: readOptionalStringArray(book.lead_characters).join(' & '),
    castProfilePaths: readOptionalProfilePaths(book.lead_profile_paths),
    castMembers: toCastMembers(
      readOptionalStringArray(book.lead_actors),
      readOptionalStringArray(book.lead_characters),
      readOptionalProfilePaths(book.lead_profile_paths),
      readOptionalGenders(book.lead_actor_genders)
    ),
    tmdbId: book.tmdb_id,
    moviePosterPath: book.movie_poster_path,
  };
}

function toBonusItem(book: CatalogRow, pairMode: ThreadRow['pair_mode'], index: number): BonusItem {
  return {
    isbn13: book.isbn13,
    kind: pairMode === 'BOOK_PAIR' || (pairMode === 'CROSSOVER' && index === 0) ? 'book' : 'movie',
    title: book.book_title,
    author: book.author,
    genre: book.genre,
    coverTheme: book.cover_theme,
    movieTitle: book.movie_title,
    moviePosterPath: book.movie_poster_path,
    bookCoverUrl: book.book_cover_url ?? book.google_books_cover_url ?? null,
    bookCoverPublisher: book.book_cover_publisher ?? null,
  };
}

function catalogRowFromCandidate(candidate: BookCandidate): CatalogRow {
  return {
    isbn13: candidate.isbn13,
    book_title: candidate.title,
    author: candidate.author,
    publication_year: candidate.publicationYear,
    genre: candidate.genre,
    cover_theme: candidate.coverTheme,
    book_cover_url: candidate.bookCoverUrl ?? null,
    book_cover_publisher: candidate.bookCoverPublisher ?? null,
    tmdb_id: candidate.tmdbId ?? null,
    movie_title: candidate.movieTitle ?? null,
    release_year: candidate.releaseYear ?? null,
    director: candidate.director ?? null,
    movie_poster_path: candidate.moviePosterPath ?? null,
    lead_actors: candidate.leadActors ?? null,
    lead_characters: candidate.leadCharacters ?? null,
    lead_profile_paths: candidate.leadProfilePaths ?? null,
    lead_actor_genders: candidate.leadActorGenders ?? null,
    setting_hint: candidate.settingHint ?? null,
    character_hint: candidate.characterHint ?? null,
    story_premise: candidate.storyPremise ?? null,
    premise_short: candidate.premiseShort ?? null,
    premise_decoys: candidate.premiseDecoys ?? null,
    premise_keywords: candidate.premiseKeywords ?? null,
  };
}

function validateBooks(books: CatalogRow[]): void {
  for (const book of books) {
    requireText(book.book_title, 'book_title');
    requireText(book.author, 'author');
    toRoundDetails(book);
  }
}

function toPremiseChoice(book: CatalogRow): GameChoice {
  return {
    id: `${book.isbn13}-premise`,
    label: requirePremise(book.premise_short),
  };
}

function selectPremiseDecoys(
  target: CatalogRow,
  candidates: CatalogRow[],
  seed: string
): GameChoice[] {
  const tailored = tailoredPremiseDecoys(target);
  if (tailored) return tailored;
  const correctLabel = normalizeCatalogLabel(requirePremise(target.premise_short));
  const eligible = candidates
    .filter((candidate) => candidate.isbn13 !== target.isbn13)
    .filter(hasPremiseChoice)
    .filter(
      (candidate) =>
        normalizeCatalogLabel(toPremiseChoice(candidate).label).toLowerCase() !==
        correctLabel.toLowerCase()
    );
  const selected: GameChoice[] = [];
  const seenLabels = new Set([correctLabel.toLowerCase()]);
  const ordered = [
    ...shuffleChoices(
      eligible.filter((candidate) => candidate.genre === target.genre).map(toPremiseChoice),
      `${seed}:same-genre`
    ),
    ...shuffleChoices(
      eligible.filter((candidate) => candidate.genre !== target.genre).map(toPremiseChoice),
      `${seed}:other-genres`
    ),
  ];
  for (const candidate of ordered) {
    const normalized = normalizeCatalogLabel(candidate.label).toLowerCase();
    if (seenLabels.has(normalized)) continue;
    seenLabels.add(normalized);
    selected.push(candidate);
    if (selected.length === 2) break;
  }
  if (selected.length < 2) {
    throw new PuzzleUnavailableError('Premise choices are not ready yet.');
  }
  return selected;
}

function tailoredPremiseDecoys(target: CatalogRow): GameChoice[] | null {
  const correctLabel = normalizeCatalogLabel(requirePremise(target.premise_short));
  const tailored = readPremiseDecoys(target.premise_decoys)
    .filter((label) => normalizeCatalogLabel(label).toLowerCase() !== correctLabel.toLowerCase())
    .filter(
      (label, index, labels) =>
        labels.findIndex(
          (candidate) =>
            normalizeCatalogLabel(candidate).toLowerCase() ===
            normalizeCatalogLabel(label).toLowerCase()
        ) === index
    );
  if (tailored.length === 2) {
    return tailored.map((label, index) => ({
      id: `${target.isbn13}-premise-decoy-${index + 1}`,
      label,
    }));
  }
  return null;
}

function readPremiseDecoys(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const labels = value.filter(
    (item): item is string =>
      typeof item === 'string' && item.trim().length > 0 && item.length <= 70
  );
  return labels.length === 2 ? labels : [];
}

function readOptionalStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function readOptionalProfilePaths(value: unknown): (string | null)[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((item) => (typeof item === 'string' && item.trim().length > 0 ? item : null));
}

function readOptionalGenders(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) =>
    typeof item === 'number' && Number.isInteger(item) && item >= 0 && item <= 3 ? item : 0
  );
}

function toCastMembers(
  actors: string[],
  characters: string[],
  profilePaths: (string | null)[] | undefined,
  genders: number[]
): CastMember[] {
  return actors.slice(0, 3).map((actor, index) => ({
    actor,
    character: characters[index],
    profilePath: profilePaths?.[index] ?? null,
    gender: genders[index] ?? 0,
  }));
}

function hasPremiseChoice(book: CatalogRow): boolean {
  return (
    typeof book.premise_short === 'string' &&
    book.premise_short.trim().length > 0 &&
    book.premise_short.length <= 70
  );
}

function hasCompletePracticeData(book: CatalogRow): boolean {
  return (
    hasPremiseChoice(book) &&
    typeof book.setting_hint === 'string' &&
    book.setting_hint.trim().length > 0 &&
    typeof book.character_hint === 'string' &&
    book.character_hint.trim().length > 0 &&
    Array.isArray(book.premise_keywords) &&
    book.premise_keywords.length >= 2 &&
    typeof book.movie_title === 'string' &&
    book.movie_title.trim().length > 0 &&
    typeof book.release_year === 'number' &&
    typeof book.director === 'string' &&
    book.director.trim().length > 0
  );
}

function readPremiseKeywords(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > 6) {
    throw new PuzzleUnavailableError("Today's puzzle has invalid premise_keywords data.");
  }
  const keywords = value.map((item) => (typeof item === 'string' ? item.trim() : ''));
  if (keywords.some((keyword) => keyword.length === 0 || keyword.length > 24)) {
    throw new PuzzleUnavailableError("Today's puzzle has invalid premise_keywords data.");
  }
  return keywords;
}

function requirePremise(value: unknown): string {
  const premise = requireText(value, 'premise_short');
  if (premise.length > 70) {
    throw new PuzzleUnavailableError("Today's puzzle has invalid premise_short data.");
  }
  return premise;
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new PuzzleUnavailableError(`Today's puzzle is missing ${field}.`);
  }
  return value.trim();
}

function optionalText(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function normalizeCatalogLabel(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function requireNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new PuzzleUnavailableError(`Today's puzzle is missing ${field}.`);
  }
  return value;
}

function puzzleSequenceForDate(date: string): string {
  const launch = Date.parse('2026-11-20T00:00:00Z');
  const day = Math.floor((Date.parse(`${date}T00:00:00Z`) - launch) / 86_400_000);
  return String(Math.max(1, day + 1));
}
