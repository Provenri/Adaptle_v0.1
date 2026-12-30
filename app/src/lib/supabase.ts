import { createClient, FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js';

import { mmkvSupabaseStorage } from './local-storage';
import type { OfflineMutation } from './offline-queue';
import {
  enqueueOfflineMutation,
  getOfflineMutations,
  PermanentMutationError,
} from './offline-queue';
import { fetchJson } from './http';
import type { DailyScore } from './scores';
import type { PracticeScore } from './practice-scores';
import { parseWallFeed, type WallFeed } from '@/data/wall-data';
import {
  hasPlayableAdaptation,
  isAdaptationComparison,
  isAdaptationDifference,
  isRecommendation,
  type BookCandidate,
  type AdaptationComparison,
  type AdaptationDifference,
  type LibraryBook,
  type Recommendation,
} from '@/data/library-data';
import type { ContactSubmission } from './contact';

let client: SupabaseClient | null = null;
let verifiedSessionToken: string | null = null;
const PAGE_SIZE = 500;

export async function collectPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await fetchPage(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    if (!data) throw new Error('Unable to load a page of synced data.');
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }
}

export function getSupabaseClient(): SupabaseClient | null {
  if (client) return client;

  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;

  client = createClient(url, anonKey, {
    auth: {
      storage: mmkvSupabaseStorage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
  return client;
}

function isDeletedAnonymousSessionError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    error.status === 403 &&
    'code' in error &&
    error.code === 'user_not_found'
  );
}

export async function initializeAnonymousSession(): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    console.warn('Supabase is not configured; the app will continue using local data.');
    return false;
  }

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (session) {
    if (verifiedSessionToken === session.access_token) return false;
    const { data, error: userError } = await supabase.auth.getUser();
    if (!userError && data.user) {
      verifiedSessionToken = session.access_token;
      return false;
    }
    if (!isDeletedAnonymousSessionError(userError)) {
      throw userError ?? new Error('The anonymous session has no authenticated user.');
    }
    const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
    if (signOutError) throw signOutError;
    verifiedSessionToken = null;
    const { data: signInData, error: signInError } = await supabase.auth.signInAnonymously();
    if (signInError) throw signInError;
    verifiedSessionToken = signInData.session?.access_token ?? null;
    return true;
  }

  const { data, error: signInError } = await supabase.auth.signInAnonymously();
  if (signInError) throw signInError;
  verifiedSessionToken = data.session?.access_token ?? null;
  return false;
}

export async function syncOfflineMutation(
  mutation: OfflineMutation,
  userId?: string,
  getRecoveryBook?: () => LibraryBook | undefined
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');

  if (!userId) {
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!user) throw new Error('A signed-in user is required to sync local data');
    userId = user.id;
  }

  if (mutation.type === 'library-adaptation-update') {
    const isbn13 = requiredString(mutation.payload.isbn13, 'isbn13');
    const { error } = await supabase.functions.invoke('refresh-library-adaptation', {
      body: {
        isbn13,
        operationId: mutation.id,
        tmdbId: mutation.payload.tmdbId ?? null,
        movieTitle: mutation.payload.movieTitle ?? null,
      },
    });
    if (error) {
      if (error instanceof FunctionsHttpError) {
        let response: unknown;
        try {
          response = await error.context.json();
        } catch (parseError) {
          console.warn('Unable to read adaptation verification error.', parseError);
        }
        if (
          response &&
          typeof response === 'object' &&
          'error' in response &&
          typeof response.error === 'string'
        ) {
          throw new Error(response.error);
        }
      }
      throw error;
    }
    return;
  }

  if (mutation.type === 'library-upsert' || mutation.type === 'library-replace') {
    try {
      const isbn13 = requiredString(mutation.payload.isbn13, 'isbn13');
      const { data: catalogItem, error: catalogReadError } = await supabase
        .from('catalog_items')
        .select('isbn13')
        .eq('isbn13', isbn13)
        .maybeSingle();
      if (catalogReadError) throw catalogReadError;

      if (!catalogItem) {
        const { error: catalogInsertError } = await supabase.from('catalog_items').insert({
          isbn13,
          book_title: requiredString(mutation.payload.title, 'title'),
          author: requiredString(mutation.payload.author, 'author'),
          genre: optionalString(mutation.payload.genre),
          cover_theme: requiredString(mutation.payload.coverTheme, 'coverTheme'),
          book_cover_url:
            typeof mutation.payload.bookCoverUrl === 'string'
              ? mutation.payload.bookCoverUrl
              : null,
          book_cover_publisher:
            typeof mutation.payload.bookCoverPublisher === 'string'
              ? mutation.payload.bookCoverPublisher
              : null,
          metadata_source: optionalString(mutation.payload.source) ?? 'openlibrary_manual',
          publication_year:
            typeof mutation.payload.publicationYear === 'number'
              ? mutation.payload.publicationYear
              : null,
          tmdb_id: typeof mutation.payload.tmdbId === 'number' ? mutation.payload.tmdbId : null,
          movie_title:
            typeof mutation.payload.movieTitle === 'string' ? mutation.payload.movieTitle : null,
          release_year:
            typeof mutation.payload.releaseYear === 'number' ? mutation.payload.releaseYear : null,
          director:
            typeof mutation.payload.director === 'string' ? mutation.payload.director : null,
          movie_poster_path:
            typeof mutation.payload.moviePosterPath === 'string'
              ? mutation.payload.moviePosterPath
              : null,
          lead_actors: Array.isArray(mutation.payload.leadActors)
            ? mutation.payload.leadActors
            : null,
          lead_characters: Array.isArray(mutation.payload.leadCharacters)
            ? mutation.payload.leadCharacters
            : null,
          lead_profile_paths: Array.isArray(mutation.payload.leadProfilePaths)
            ? mutation.payload.leadProfilePaths
            : null,
          lead_actor_genders: Array.isArray(mutation.payload.leadActorGenders)
            ? mutation.payload.leadActorGenders
            : null,
          premise_short:
            typeof mutation.payload.premiseShort === 'string'
              ? mutation.payload.premiseShort
              : null,
          premise_decoys: Array.isArray(mutation.payload.premiseDecoys)
            ? mutation.payload.premiseDecoys
            : null,
          premise_keywords: Array.isArray(mutation.payload.premiseKeywords)
            ? mutation.payload.premiseKeywords
            : null,
          number_of_pages:
            typeof mutation.payload.numberOfPages === 'number'
              ? mutation.payload.numberOfPages
              : null,
        });
        if (catalogInsertError && catalogInsertError.code !== '23505') {
          if (isPermanentDatabaseError(catalogInsertError)) {
            throw new PermanentMutationError(
              `Invalid catalog mutation: ${catalogInsertError.message}`
            );
          }
          throw catalogInsertError;
        }
      }

      if (mutation.type === 'library-replace') {
        const oldIsbn13 = requiredString(mutation.payload.oldIsbn13, 'oldIsbn13');
        const { error } = await supabase.rpc('replace_library_edition', {
          p_old_isbn: oldIsbn13,
          p_new_isbn: isbn13,
          p_operation_id: mutation.id,
        });
        if (error) throw error;
        return;
      }

      const { error: shelfError } = await supabase.from('user_library').upsert(
        {
          user_id: userId,
          isbn13,
          saved_at:
            mutation.createdAt > 0
              ? new Date(mutation.createdAt).toISOString()
              : new Date().toISOString(),
        },
        { onConflict: 'user_id,isbn13' }
      );
      if (shelfError) {
        if (isPermanentDatabaseError(shelfError)) {
          throw new PermanentMutationError(`Invalid shelf mutation: ${shelfError.message}`);
        }
        throw shelfError;
      }
      return;
    } catch (error) {
      if (mutation.type === 'library-replace' && error instanceof PermanentMutationError) {
        throw new Error(`Unable to replace the saved edition: ${error.message}`);
      }
      throw error;
    }
  }

  if (mutation.type === 'library-recommendation-update') {
    const isbn13 = requiredString(mutation.payload.isbn13, 'isbn13');
    const recommendation = mutation.payload.recommendation;
    const alias =
      typeof mutation.payload.alias === 'string' &&
      mutation.payload.alias.trim().length >= 3
        ? mutation.payload.alias.trim()
        : null;
    if (recommendation !== null && !isRecommendation(recommendation)) {
      throw new PermanentMutationError('Unsupported library recommendation');
    }
    if (recommendation === null) {
      const { error } = await supabase
        .from('library_recommendations')
        .delete()
        .eq('user_id', userId)
        .eq('isbn13', isbn13);
      if (error) throw error;
      return;
    }
    const { error } = await supabase
      .from('library_recommendations')
      .upsert(
        { user_id: userId, isbn13, recommendation, alias },
        { onConflict: 'user_id,isbn13' }
      );
    if (error) {
      const book =
        error.code === '23503' &&
        error.message.includes('library_recommendations_user_id_isbn13_fkey')
          ? getRecoveryBook?.()
          : undefined;
      if (!book || book.isbn13 !== isbn13) throw error;
      try {
        await syncOfflineMutation(
          {
            id: mutation.id,
            type: 'library-upsert',
            payload: { ...book, releaseYear: book.movieYear },
            createdAt: book.savedAt ?? mutation.createdAt,
          },
          userId
        );
      } catch (recoveryError) {
        throw new Error('Unable to restore the saved book for recommendation sync.', {
          cause: recoveryError,
        });
      }
      if (!getRecoveryBook?.()) return;
      const { error: retryError } = await supabase
        .from('library_recommendations')
        .upsert(
          { user_id: userId, isbn13, recommendation, alias },
          { onConflict: 'user_id,isbn13' }
        );
      if (retryError) throw retryError;
    }
    return;
  }

  if (mutation.type === 'library-delete') {
    const isbn13 = requiredString(mutation.payload.isbn13, 'isbn13');
    const { error: deleteError } = await supabase
      .from('user_library')
      .delete()
      .eq('user_id', userId)
      .eq('isbn13', isbn13);
    if (deleteError) throw deleteError;
    return;
  }

  if (mutation.type === 'practice-score-upsert') {
    const { error } = await supabase.from('practice_scores').upsert(
      {
        id: mutation.id,
        user_id: userId,
        isbn13: requiredString(mutation.payload.isbn13, 'isbn13'),
        points: requiredNumber(mutation.payload.points, 'points'),
        completed_at: requiredString(mutation.payload.completedAt, 'completedAt'),
      },
      { onConflict: 'id' }
    );
    if (error) throw error;
    return;
  }

  const { error: scoreError } = await supabase.from('daily_scores').upsert(
    {
      user_id: userId,
      puzzle_date: requiredString(mutation.payload.puzzleDate, 'puzzleDate'),
      total_points: requiredNumber(mutation.payload.totalPoints, 'totalPoints'),
      round_breakdown: requiredArray(mutation.payload.roundBreakdown, 'roundBreakdown'),
    },
    { onConflict: 'user_id,puzzle_date' }
  );
  if (scoreError) throw scoreError;
}

export async function fetchDailyScores(): Promise<DailyScore[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];

  const data = await collectPages((from, to) =>
    supabase
      .from('daily_scores')
      .select('puzzle_date,total_points,round_breakdown,completed_at')
      .order('puzzle_date', { ascending: false })
      .range(from, to)
  );

  return data.map((row) => ({
    puzzleDate: row.puzzle_date,
    puzzleNumber: row.puzzle_date.replaceAll('-', ''),
    totalPoints: row.total_points,
    roundBreakdown: Array.isArray(row.round_breakdown)
      ? row.round_breakdown.filter((value): value is number => typeof value === 'number')
      : [],
    completedAt: row.completed_at,
  }));
}

export async function fetchPracticeScores(): Promise<PracticeScore[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];
  const data = await collectPages((from, to) =>
    supabase
      .from('practice_scores')
      .select('id,isbn13,points,completed_at')
      .order('completed_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to)
  );
  return data.map((row) => ({
    id: row.id,
    isbn13: row.isbn13,
    points: row.points,
    completedAt: row.completed_at,
  }));
}

export async function deleteDailyScore(puzzleDate: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  await initializeAnonymousSession();

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!user) throw new Error('A signed-in user is required to reset a daily score');

  const { error } = await supabase
    .from('daily_scores')
    .delete()
    .eq('user_id', user.id)
    .eq('puzzle_date', puzzleDate);
  if (error) throw error;
}

export async function fetchLibraryIsbns(): Promise<string[]> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  await initializeAnonymousSession();
  const data = await collectPages((from, to) =>
    supabase.from('user_library').select('isbn13').order('isbn13').range(from, to)
  );
  return data.map((row) => row.isbn13);
}

export async function cancelLibraryReplacement(
  oldIsbn13: string,
  newIsbn13: string,
  operationId: string
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  await initializeAnonymousSession();
  const { data, error } = await supabase.rpc('cancel_library_edition_replacement', {
    p_old_isbn: oldIsbn13,
    p_new_isbn: newIsbn13,
    p_operation_id: operationId,
  });
  if (error) throw error;
  if (typeof data !== 'boolean') throw new Error('Invalid replacement status received.');
  return data;
}

export async function cancelLibraryAdaptationUpdate(
  isbn13: string,
  operationId: string
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  await initializeAnonymousSession();
  const { data, error } = await supabase.rpc('cancel_library_adaptation_update', {
    p_isbn13: isbn13,
    p_operation_id: operationId,
  });
  if (error) throw error;
  if (typeof data !== 'boolean') throw new Error('Invalid update status received.');
  return data;
}

export async function fetchUserLibrary(): Promise<LibraryBook[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];
  await initializeAnonymousSession();

  const data = await collectPages((from, to) =>
    supabase
      .from('user_library')
      .select(
        'isbn13,saved_at,library_recommendations(recommendation),catalog_items(isbn13,book_title,author,genre,cover_theme,book_cover_url,book_cover_publisher,google_books_cover_url,publication_year,tmdb_id,movie_title,release_year,director,movie_poster_path,lead_characters,lead_actors,lead_profile_paths,lead_actor_genders,setting_hint,character_hint,story_premise,premise_short,premise_decoys,premise_keywords)'
      )
      .order('saved_at', { ascending: false })
      .order('isbn13', { ascending: false })
      .range(from, to)
  );

  const books: LibraryBook[] = [];
  for (const row of data) {
    const catalog = Array.isArray(row.catalog_items) ? row.catalog_items[0] : row.catalog_items;
    const recommendationRow = Array.isArray(row.library_recommendations)
      ? row.library_recommendations[0]
      : row.library_recommendations;
    if (
      recommendationRow?.recommendation != null &&
      !isRecommendation(recommendationRow.recommendation)
    ) {
      throw new Error('Invalid library recommendation received from the server.');
    }
    if (!catalog) continue;
    books.push({
      isbn13: row.isbn13,
      title: catalog.book_title,
      author: catalog.author,
      publicationYear: catalog.publication_year ?? undefined,
      genre: catalog.genre,
      coverTheme: catalog.cover_theme,
      bookCoverUrl: catalog.book_cover_url ?? catalog.google_books_cover_url ?? null,
      bookCoverPublisher: catalog.book_cover_publisher ?? null,
      recommendation: isRecommendation(recommendationRow?.recommendation)
        ? recommendationRow.recommendation
        : null,
      savedAt: Date.parse(row.saved_at),
      movieTitle: catalog.movie_title ?? undefined,
      movieYear: catalog.release_year ?? undefined,
      director: catalog.director ?? undefined,
      tmdbId: catalog.tmdb_id ?? undefined,
      moviePosterPath: catalog.movie_poster_path ?? null,
      leadActors: Array.isArray(catalog.lead_actors)
        ? catalog.lead_actors.filter((value): value is string => typeof value === 'string')
        : undefined,
      leadCharacters: Array.isArray(catalog.lead_characters)
        ? catalog.lead_characters.filter((value): value is string => typeof value === 'string')
        : undefined,
      leadProfilePaths: readProfilePaths(catalog.lead_profile_paths),
      leadActorGenders: readGenders(catalog.lead_actor_genders),
      settingHint: catalog.setting_hint ?? undefined,
      characterHint: catalog.character_hint ?? undefined,
      storyPremise: catalog.story_premise ?? undefined,
      premiseShort: catalog.premise_short ?? undefined,
      premiseDecoys: Array.isArray(catalog.premise_decoys)
        ? catalog.premise_decoys.filter((value): value is string => typeof value === 'string')
        : undefined,
      premiseKeywords: Array.isArray(catalog.premise_keywords)
        ? catalog.premise_keywords.filter((value): value is string => typeof value === 'string')
        : undefined,
    });
  }

  return books;
}

export async function restoreLibraryBookForPractice(
  isbn13: string,
  signal: AbortSignal,
  recommendation?: Recommendation | null
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  await initializeAnonymousSession();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!user) throw new Error('A signed-in session is required to sync this saved book.');
  const { error } = await supabase
    .from('user_library')
    .upsert({ user_id: user.id, isbn13 }, { onConflict: 'user_id,isbn13', ignoreDuplicates: true })
    .abortSignal(signal);
  if (error) {
    throw new Error(`Unable to sync this saved book for practice: ${error.message}`);
  }
  if (recommendation) {
    const { error: recommendationError } = await supabase
      .from('library_recommendations')
      .upsert(
        { user_id: user.id, isbn13, recommendation },
        { onConflict: 'user_id,isbn13', ignoreDuplicates: true }
      )
      .abortSignal(signal);
    if (recommendationError) {
      if (
        !getOfflineMutations().some(
          (mutation) =>
            mutation.type === 'library-recommendation-update' && mutation.payload.isbn13 === isbn13
        )
      ) {
        enqueueOfflineMutation({
          type: 'library-recommendation-update',
          payload: { isbn13, recommendation },
        });
      }
      throw new Error(`Unable to sync this book's recommendation: ${recommendationError.message}`);
    }
  }
}

export type TmdbProvider = {
  name: string;
  logoPath: string | null;
  regionCount: number;
};

export type PopularBook = BookCandidate & {
  rankingSource: 'organic' | 'curated';
  readerCount: number | null;
};

type PopularBookRow = {
  isbn13: string;
  book_title: string;
  author: string;
  publication_year: number | null;
  genre: string | null;
  cover_theme: BookCandidate['coverTheme'];
  book_cover_url: string | null;
  book_cover_publisher: string | null;
  google_books_cover_url: string | null;
  tmdb_id: number | null;
  movie_title: string | null;
  release_year: number | null;
  director: string | null;
  movie_poster_path: string | null;
  lead_actors: unknown;
  lead_characters: unknown;
  lead_profile_paths: unknown;
  lead_actor_genders: unknown;
  setting_hint: string | null;
  character_hint: string | null;
  story_premise: string | null;
  premise_short: string | null;
  premise_decoys: unknown;
  premise_keywords: unknown;
  source: string;
  reader_count: number | null;
};

type CatalogBookRow = Omit<PopularBookRow, 'source' | 'reader_count'>;

function mapCatalogBookRow(row: CatalogBookRow): BookCandidate {
  return {
    isbn13: row.isbn13,
    title: row.book_title,
    author: row.author,
    publicationYear: row.publication_year,
    genre: row.genre,
    coverTheme: row.cover_theme,
    bookCoverUrl: row.book_cover_url ?? row.google_books_cover_url,
    bookCoverPublisher: row.book_cover_publisher,
    numberOfPages: null,
    subjects: [],
    source: 'openlibrary_manual',
    inCatalog: true,
    hasAdaptation: Boolean(row.tmdb_id && row.movie_title),
    tmdbId: row.tmdb_id ?? undefined,
    movieTitle: row.movie_title ?? undefined,
    releaseYear: row.release_year,
    moviePosterPath: row.movie_poster_path,
    director: row.director ?? undefined,
    leadActors: Array.isArray(row.lead_actors) ? row.lead_actors : undefined,
    leadCharacters: Array.isArray(row.lead_characters) ? row.lead_characters : undefined,
    leadProfilePaths: readProfilePaths(row.lead_profile_paths),
    leadActorGenders: readGenders(row.lead_actor_genders),
    settingHint: row.setting_hint ?? undefined,
    characterHint: row.character_hint ?? undefined,
    storyPremise: row.story_premise ?? undefined,
    premiseShort: row.premise_short ?? undefined,
    premiseDecoys: Array.isArray(row.premise_decoys)
      ? row.premise_decoys.filter((value): value is string => typeof value === 'string')
      : undefined,
    premiseKeywords: Array.isArray(row.premise_keywords)
      ? row.premise_keywords.filter((value): value is string => typeof value === 'string')
      : undefined,
  };
}

export async function fetchPopularBooks(
  periodDays: number | null,
  signal?: AbortSignal
): Promise<PopularBook[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];
  await initializeAnonymousSession();
  const request = supabase.rpc('get_popular_books', {
    p_period_days: periodDays,
    p_limit: 10,
  });
  if (signal) request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;

  return ((data ?? []) as PopularBookRow[])
    .map((row): PopularBook => ({
      ...mapCatalogBookRow(row),
      rankingSource: row.source === 'organic' ? 'organic' : 'curated',
      readerCount: typeof row.reader_count === 'number' ? row.reader_count : null,
    }))
    .filter(hasPlayableAdaptation);
}

export async function fetchWallFeed(
  signal?: AbortSignal,
  manualRefresh = false
): Promise<WallFeed> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  await initializeAnonymousSession();
  const request = supabase.rpc(manualRefresh ? 'refresh_wall_feed' : 'get_wall_feed');
  if (signal) request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  const feed = parseWallFeed(data);
  return feed;
}

export type WallShareResult = {
  shareId: string;
  sharedAt: string;
  sharedAlias: string;
  alreadyShared: boolean;
};

export async function shareWallPair(isbn13: string, alias: string): Promise<WallShareResult> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  await initializeAnonymousSession();
  const { data, error } = await supabase.rpc('share_wall_pair', {
    p_isbn13: isbn13,
    p_alias: alias,
  });
  if (error) throw error;
  if (
    !data ||
    typeof data !== 'object' ||
    typeof data.shareId !== 'string' ||
    !data.shareId ||
    typeof data.sharedAt !== 'string' ||
    !Number.isFinite(Date.parse(data.sharedAt)) ||
    typeof data.sharedAlias !== 'string' ||
    !data.sharedAlias.trim() ||
    typeof data.alreadyShared !== 'boolean'
  ) {
    throw new Error('Invalid Wall share response.');
  }
  return {
    shareId: data.shareId,
    sharedAt: data.sharedAt,
    sharedAlias: data.sharedAlias,
    alreadyShared: data.alreadyShared,
  };
}

export type WallRecommendationDetail = {
  recommendation: 'BOOK' | 'MOVIE' | 'BOTH';
  alias: string | null;
  isCurrentUser: boolean;
};

export async function fetchWallRecommendationDetails(
  isbn13: string,
  signal?: AbortSignal
): Promise<WallRecommendationDetail[]> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  await initializeAnonymousSession();
  const request = supabase.rpc('get_wall_recommendation_details', { p_isbn: isbn13 });
  if (signal) request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  return ((data ?? []) as unknown[]).flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const candidate = row as Record<string, unknown>;
    if (
      (candidate.recommendation !== 'BOOK' &&
        candidate.recommendation !== 'MOVIE' &&
        candidate.recommendation !== 'BOTH') ||
      (candidate.alias !== null &&
        (typeof candidate.alias !== 'string' || !candidate.alias.trim())) ||
      typeof candidate.is_current_user !== 'boolean'
    ) {
      return [];
    }
    return [{
      recommendation: candidate.recommendation,
      alias: typeof candidate.alias === 'string' ? candidate.alias : null,
      isCurrentUser: candidate.is_current_user,
    }];
  });
}

export type CommonThreadMode = 'BOOK' | 'MOVIE';

export type CommonThreadConnection = {
  mode: CommonThreadMode;
  category: string;
  detail: string;
  partner: BookCandidate;
};

type BookConnectionRow = CatalogBookRow & {
  mode: string;
  connection_category: string;
  connection_detail: string;
};

export async function fetchBookCommonThreads(
  isbn13: string,
  signal?: AbortSignal
): Promise<CommonThreadConnection[]> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  await initializeAnonymousSession();
  const request = supabase.rpc('get_unified_book_connections', { p_isbn13: isbn13 });
  if (signal) request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  const threads: CommonThreadConnection[] = [];
  for (const row of (data ?? []) as BookConnectionRow[]) {
    if (row.mode !== 'BOOK' && row.mode !== 'MOVIE') continue;
    threads.push({
      mode: row.mode,
      category: row.connection_category,
      detail: row.connection_detail,
      partner: mapCatalogBookRow(row),
    });
  }
  return threads;
}

export type TmdbProviders = {
  region: 'GLOBAL';
  providers: TmdbProvider[];
};

export async function fetchTmdbProviders(
  tmdbId: number,
  signal?: AbortSignal
): Promise<TmdbProviders> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  await initializeAnonymousSession();

  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error) throw error;
  if (!session) throw new Error('A signed-in session is required to load streaming providers');

  const baseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  if (!baseUrl) throw new Error('Supabase URL is not configured');
  const { response, payload } = await fetchJson(
    `${baseUrl}/functions/v1/tmdb-proxy?action=providers&tmdb_id=${tmdbId}`,
    {
      signal,
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      },
    }
  );
  if (!response.ok) {
    throw new Error(
      typeof (payload as { error?: unknown })?.error === 'string'
        ? (payload as { error: string }).error
        : 'Streaming provider lookup failed'
    );
  }
  if (
    typeof payload === 'object' &&
    payload !== null &&
    Array.isArray((payload as { providers?: unknown }).providers)
  ) {
    return payload as TmdbProviders;
  }

  const legacyPayload = payload as {
    flatrate?: unknown;
    rent?: unknown;
    buy?: unknown;
  };
  const legacyProviders = [
    ...(Array.isArray(legacyPayload.flatrate) ? legacyPayload.flatrate : []),
    ...(Array.isArray(legacyPayload.rent) ? legacyPayload.rent : []),
    ...(Array.isArray(legacyPayload.buy) ? legacyPayload.buy : []),
  ] as TmdbProvider[];

  return {
    region: 'GLOBAL',
    providers: legacyProviders
      .filter((provider) => typeof provider?.name === 'string' && provider.name)
      .filter(
        (provider, index, all) => all.findIndex((item) => item.name === provider.name) === index
      )
      .slice(0, 3)
      .map((provider) => ({ ...provider, regionCount: 0 })),
  };
}

export async function fetchCatalogStoryPremise(
  isbn13: string,
  signal: AbortSignal
): Promise<string | null> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  await initializeAnonymousSession();
  const { data, error } = await supabase
    .from('find_catalogue_adaptations')
    .select('story_premise')
    .eq('isbn13', isbn13)
    .abortSignal(signal)
    .maybeSingle();
  if (error) throw error;
  return data?.story_premise?.trim() || null;
}

export type CatalogAdaptationPreview = {
  storyPremise: string | null;
  adaptationComparison: AdaptationComparison | null;
  adaptationDifferences: AdaptationDifference[];
};

function firstRelation(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

function mapAdaptationComparison(
  value: unknown,
  differencesValue?: unknown
): AdaptationComparison | null {
  const row = firstRelation(value);
  if (!row || typeof row !== 'object') return null;
  const candidate = row as Record<string, unknown>;
  const comparison = {
    archetype: candidate.archetype,
    badgeLabel: candidate.badge_label ?? candidate.badgeLabel,
    recommendedOrder: candidate.recommended_order ?? candidate.recommendedOrder,
    readFirstIf: candidate.read_first_if ?? candidate.readFirstIf,
    watchFirstIf: candidate.watch_first_if ?? candidate.watchFirstIf,
    oneLineVerdict: candidate.one_line_verdict ?? candidate.oneLineVerdict,
    contentVersion: candidate.content_version ?? candidate.contentVersion,
    specificDifferences: mapAdaptationDifferences(differencesValue),
  };
  return isAdaptationComparison(comparison) ? comparison : null;
}

function mapAdaptationDifferences(value: unknown) {
  return (Array.isArray(value) ? value : [])
    .map((row) => {
      if (!row || typeof row !== 'object') return null;
      const candidate = row as Record<string, unknown>;
      const difference = {
        category: candidate.category,
        detail: candidate.detail,
        position: candidate.position,
      };
      return isAdaptationDifference(difference) ? difference : null;
    })
    .filter((difference) => difference !== null)
    .sort((left, right) => left.position - right.position);
}

export async function fetchCatalogAdaptationPreview(
  isbn13: string,
  signal: AbortSignal
): Promise<CatalogAdaptationPreview> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  await initializeAnonymousSession();
  const [catalogResult, comparisonResult, differencesResult] = await Promise.all([
    supabase
      .from('find_catalogue_adaptations')
      .select('story_premise')
      .eq('isbn13', isbn13)
      .abortSignal(signal)
      .maybeSingle(),
    supabase
      .from('adaptation_comparisons')
      .select(
        'archetype,badge_label,recommended_order,read_first_if,watch_first_if,one_line_verdict,content_version'
      )
      .eq('isbn13', isbn13)
      .abortSignal(signal)
      .maybeSingle(),
    supabase
      .from('adaptation_differences')
      .select('category,detail,position')
      .eq('isbn13', isbn13)
      .eq('editorial_status', 'APPROVED')
      .order('position', { ascending: true })
      .abortSignal(signal),
  ]);
  if (catalogResult.error) throw catalogResult.error;
  if (comparisonResult.error) throw comparisonResult.error;
  if (differencesResult.error) throw differencesResult.error;
  const adaptationDifferences = mapAdaptationDifferences(differencesResult.data);
  return {
    storyPremise: catalogResult.data?.story_premise?.trim() || null,
    adaptationComparison: mapAdaptationComparison(comparisonResult.data, adaptationDifferences),
    adaptationDifferences,
  };
}

export async function searchBookCatalog(
  query: string,
  signal?: AbortSignal
): Promise<BookCandidate[]> {
  const normalized = query.trim();
  if (normalized.length < 2) return [];

  const payload = await invokeBookSearch(
    `?action=search&q=${encodeURIComponent(normalized)}`,
    signal
  );
  return payload.items.filter(
    (candidate) =>
      candidate.inCatalog &&
      (candidate.hasAdaptation ?? Boolean(candidate.tmdbId && candidate.movieTitle))
  );
}

export async function getSurpriseBooks(options: {
  excludeIsbns: string[];
  coverFilter: 'any' | 'yes' | 'no';
  libraryFilter: 'any' | 'yes' | 'no';
  libraryBooks: Pick<LibraryBook, 'isbn13' | 'title' | 'author'>[];
}): Promise<BookCandidate[]> {
  const payload = await invokeBookSearch('?action=random', undefined, options);
  if (
    !Array.isArray(payload.items) ||
    payload.items.length > 3 ||
    payload.items.some((book) => !book || typeof book.isbn13 !== 'string') ||
    new Set(payload.items.map((book) => book.isbn13)).size !== payload.items.length
  ) {
    throw new Error('Invalid Surprise batch response');
  }
  return payload.items;
}

export async function resolvePracticeAdaptation(
  isbn13: string,
  title: string,
  author: string,
  signal?: AbortSignal
): Promise<BookCandidate | null> {
  const params = new URLSearchParams({
    action: 'resolve-adaptation',
    isbn: isbn13,
    title,
    author,
  });
  const payload = await invokeBookSearch(`?${params.toString()}`, signal);
  return payload.items[0] ?? null;
}

export async function submitContactRequest(
  submission: ContactSubmission
): Promise<{ requestId: string; notificationStatus: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  await initializeAnonymousSession();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('A signed-in session is required to send a message');

  const baseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  if (!baseUrl) throw new Error('Supabase URL is not configured');
  const user = await supabase.auth.getUser();
  const { response, payload } = await fetchJson(`${baseUrl}/functions/v1/contact-proxy`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ...submission, anonymousUserId: user.data.user?.id }),
  });
  if (!response.ok) {
    const errorPayload = payload as { error?: unknown };
    throw new Error(
      typeof errorPayload.error === 'string' ? errorPayload.error : 'Message could not be sent'
    );
  }
  return payload as { requestId: string; notificationStatus: string };
}

async function invokeBookSearch(
  queryString: string,
  signal?: AbortSignal,
  batchOptions?: Parameters<typeof getSurpriseBooks>[0]
): Promise<{ items: BookCandidate[] }> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured');
  await initializeAnonymousSession();

  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error) throw error;
  if (!session) throw new Error('A signed-in session is required to search books');

  const baseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  if (!baseUrl) throw new Error('Supabase URL is not configured');
  const { response, payload } = await fetchJson(
    `${baseUrl}/functions/v1/booksearch-proxy${queryString}`,
    {
      signal,
      ...(batchOptions ? { method: 'POST', body: JSON.stringify(batchOptions) } : {}),
      headers: {
        ...(batchOptions ? { 'Content-Type': 'application/json' } : {}),
        Authorization: `Bearer ${session.access_token}`,
        apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      },
    }
  );
  if (!response.ok) {
    const errorPayload = payload as { error?: unknown };
    throw new Error(
      typeof errorPayload.error === 'string' ? errorPayload.error : 'Book catalog search failed'
    );
  }
  return payload as { items: BookCandidate[] };
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new PermanentMutationError(`Offline mutation is missing valid "${field}"`);
  }

  return value;
}

function isPermanentDatabaseError(error: { code?: string }): boolean {
  return (
    error.code === '22001' ||
    error.code === '23502' ||
    error.code === '23514' ||
    error.code === '22P02' ||
    error.code === '42501'
  );
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readProfilePaths(value: unknown): (string | null)[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((item) => (typeof item === 'string' && item.trim().length > 0 ? item : null));
}

function readGenders(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((item) =>
    typeof item === 'number' && Number.isInteger(item) && item >= 0 && item <= 3 ? item : 0
  );
}

function requiredNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Offline mutation is missing valid "${field}"`);
  }
  return value;
}

function requiredArray(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`Offline mutation is missing valid "${field}"`);
  return value;
}
