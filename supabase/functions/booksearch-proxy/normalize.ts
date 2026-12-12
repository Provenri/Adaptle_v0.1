import { classifyCover, type CoverTheme } from '../_shared/cover-theme.ts';

export interface BookCandidate {
  isbn13: string;
  title: string;
  author: string;
  numberOfPages: number | null;
  publicationYear: number | null;
  subjects: string[];
  genre: string | null;
  coverTheme: CoverTheme;
  bookCoverUrl?: string | null;
  bookCoverPublisher?: string | null;
  source: 'openlibrary_manual' | 'googlebooks_manual';
  inCatalog?: boolean;
  hasAdaptation?: boolean;
  tmdbId?: number;
  movieTitle?: string;
  releaseYear?: number | null;
  director?: string | null;
  moviePosterPath?: string | null;
  leadActors?: string[];
  leadCharacters?: string[];
  leadProfilePaths?: (string | null)[];
  leadActorGenders?: number[];
  settingHint?: string;
  characterHint?: string;
  storyPremise?: string;
  premiseShort?: string;
  premiseDecoys?: string[];
  premiseKeywords?: string[];
  premiseAvailable?: boolean;
}

export function catalogRowToCandidate(row: Record<string, unknown>): BookCandidate {
  const genre = typeof row.genre === 'string' ? row.genre : null;
  const theme = row.cover_theme;
  const coverTheme = theme === 'scifi_teal' || theme === 'thriller_navy' ||
      theme === 'fantasy_plum' || theme === 'literary_terracotta' ||
      theme === 'romance_rose' || theme === 'nonfiction_forest'
    ? theme
    : classifyCover(genre ? [genre] : []).coverTheme;
  const strings = (value: unknown) =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string')
      : undefined;
  return {
    isbn13: String(row.isbn13),
    inCatalog: true,
    title: String(row.book_title),
    author: String(row.author),
    publicationYear: typeof row.publication_year === 'number' ? row.publication_year : null,
    numberOfPages: typeof row.number_of_pages === 'number' ? row.number_of_pages : null,
    genre,
    coverTheme,
    bookCoverUrl:
      typeof row.book_cover_url === 'string'
        ? row.book_cover_url
        : typeof row.google_books_cover_url === 'string'
          ? row.google_books_cover_url
          : null,
    bookCoverPublisher:
      typeof row.book_cover_publisher === 'string' ? row.book_cover_publisher : null,
    subjects: genre ? [genre] : [],
    source: 'openlibrary_manual',
    hasAdaptation: typeof row.tmdb_id === 'number' && Boolean(row.movie_title),
    tmdbId: typeof row.tmdb_id === 'number' ? row.tmdb_id : undefined,
    movieTitle: typeof row.movie_title === 'string' ? row.movie_title : undefined,
    releaseYear: typeof row.release_year === 'number' ? row.release_year : null,
    director: typeof row.director === 'string' ? row.director : null,
    moviePosterPath: typeof row.movie_poster_path === 'string' ? row.movie_poster_path : null,
    leadActors: strings(row.lead_actors),
    leadCharacters: strings(row.lead_characters),
    leadProfilePaths: profilePaths(row.lead_profile_paths),
    leadActorGenders: Array.isArray(row.lead_actor_genders)
      ? row.lead_actor_genders.filter((item): item is number => typeof item === 'number')
      : undefined,
    settingHint: typeof row.setting_hint === 'string' ? row.setting_hint : undefined,
    characterHint: typeof row.character_hint === 'string' ? row.character_hint : undefined,
    storyPremise: typeof row.story_premise === 'string' ? row.story_premise : undefined,
    premiseShort: typeof row.premise_short === 'string' ? row.premise_short : undefined,
    premiseDecoys: strings(row.premise_decoys),
    premiseKeywords: strings(row.premise_keywords),
    premiseAvailable:
      typeof row.premise_available === 'boolean' ? row.premise_available : true,
  };
}

function profilePaths(value: unknown): (string | null)[] | undefined {
  return Array.isArray(value)
    ? value.map((item) => (typeof item === 'string' ? item : null))
    : undefined;
}
