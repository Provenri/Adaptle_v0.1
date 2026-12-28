import { COVER_THEMES, type CoverTheme } from '@/components/typographic-cover';

import {
  differenceCategories,
  type BookCandidate,
  type DifferenceCategory,
  type LibraryBook,
} from './library-data';

export const wallSnippetTypes = [
  'WHY_READ',
  'WHY_WATCH',
  'MAIN_DIFFERENCE',
  'SPECIFIC_DIFFERENCE',
  'COMMON_THREAD',
] as const;
export type WallSnippetType = (typeof wallSnippetTypes)[number];

export type WallSnippet = {
  id: string;
  type: WallSnippetType;
  body: string;
  publishedAt: string;
  connectionCategory: string | null;
  connectionMode: 'BOOK' | 'MOVIE' | null;
  partner: LibraryBook | null;
};

export type WallPair = {
  id: string;
  source: 'ADAPTLE' | 'USER';
  sharedByAliases?: string[];
  sharedByAlias?: string | null;
  book: LibraryBook;
  latestSnippetAt: string;
  snippets: WallSnippet[];
  hasMoreSnippets: boolean;
  recommendationCount: number;
};

export type WallFeed = {
  slotStart: string;
  serverTime: string;
  pairs: WallPair[];
};

/** Shapes a Wall catalogue work as a Library save candidate. */
export function wallWorkToCandidate(work: LibraryBook): BookCandidate {
  return {
    isbn13: work.isbn13,
    title: work.title,
    author: work.author,
    genre: work.genre,
    coverTheme: work.coverTheme,
    bookCoverUrl: work.bookCoverUrl ?? null,
    bookCoverPublisher: work.bookCoverPublisher ?? null,
    hasAdaptation: true,
    inCatalog: true,
    tmdbId: work.tmdbId,
    movieTitle: work.movieTitle,
    releaseYear: work.movieYear ?? null,
    director: work.director,
    moviePosterPath: work.moviePosterPath ?? null,
    storyPremise: work.storyPremise,
    premiseAvailable: work.premiseAvailable,
    numberOfPages: null,
    publicationYear: work.publicationYear ?? null,
    subjects: [],
    source: 'openlibrary_manual',
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === 'string' && Boolean(item.trim()))
  );
}

function readWork(value: unknown): LibraryBook {
  if (!isRecord(value)) throw new Error('Invalid Wall work response');
  const coverTheme = value.coverTheme;
  if (
    typeof value.isbn13 !== 'string' ||
    !/^\d{13}$/.test(value.isbn13) ||
    typeof value.title !== 'string' ||
    !value.title.trim() ||
    typeof value.author !== 'string' ||
    !value.author.trim() ||
    !COVER_THEMES.includes(coverTheme as CoverTheme) ||
    !Number.isInteger(value.publicationYear) ||
    Number(value.publicationYear) < 0 ||
    !Number.isInteger(value.tmdbId) ||
    Number(value.tmdbId) <= 0 ||
    typeof value.movieTitle !== 'string' ||
    !value.movieTitle.trim() ||
    !Number.isInteger(value.movieYear) ||
    Number(value.movieYear) < 0 ||
    typeof value.director !== 'string' ||
    !value.director.trim() ||
    typeof value.moviePosterPath !== 'string' ||
    !value.moviePosterPath.trim() ||
    typeof value.bookCoverUrl !== 'string' ||
    !value.bookCoverUrl.trim()
  ) {
    throw new Error('Invalid Wall work response');
  }
  return {
    isbn13: value.isbn13,
    title: value.title,
    author: value.author,
    publicationYear: Number(value.publicationYear),
    genre: typeof value.genre === 'string' ? value.genre : null,
    coverTheme: coverTheme as CoverTheme,
    bookCoverUrl: value.bookCoverUrl,
    bookCoverPublisher:
      typeof value.bookCoverPublisher === 'string' && value.bookCoverPublisher.trim()
        ? value.bookCoverPublisher
        : null,
    tmdbId: Number(value.tmdbId),
    movieTitle: value.movieTitle,
    movieYear: Number(value.movieYear),
    director: value.director,
    moviePosterPath: value.moviePosterPath,
    storyPremise:
      typeof value.storyPremise === 'string' && value.storyPremise.trim()
        ? value.storyPremise
        : undefined,
    premiseAvailable:
      typeof value.premiseAvailable === 'boolean' ? value.premiseAvailable : undefined,
  };
}

function readSnippet(value: unknown): WallSnippet {
  if (!isRecord(value)) throw new Error('Invalid Wall snippet response');
  const type = value.type;
  if (
    typeof value.id !== 'string' ||
    !value.id ||
    !wallSnippetTypes.includes(type as WallSnippetType) ||
    typeof value.body !== 'string' ||
    !value.body.trim() ||
    !isTimestamp(value.publishedAt)
  ) {
    throw new Error('Invalid Wall snippet response');
  }
  const snippetType = type as WallSnippetType;
  if (type === 'COMMON_THREAD') {
    if (
      typeof value.connectionCategory !== 'string' ||
      !value.connectionCategory.trim() ||
      (value.connectionMode !== 'BOOK' && value.connectionMode !== 'MOVIE') ||
      value.partner == null
    ) {
      throw new Error('Invalid Wall common-thread response');
    }
    return {
      id: value.id,
      type: snippetType,
      body: value.body,
      publishedAt: value.publishedAt,
      connectionCategory: value.connectionCategory,
      connectionMode: value.connectionMode,
      partner: readWork(value.partner),
    };
  }
  if (type === 'SPECIFIC_DIFFERENCE') {
    if (
      typeof value.connectionCategory !== 'string' ||
      !differenceCategories.includes(value.connectionCategory as DifferenceCategory) ||
      value.connectionMode !== null ||
      value.partner !== null
    ) {
      throw new Error('Invalid Wall specific-difference response');
    }
    return {
      id: value.id,
      type: snippetType,
      body: value.body,
      publishedAt: value.publishedAt,
      connectionCategory: value.connectionCategory,
      connectionMode: null,
      partner: null,
    };
  }
  if (
    value.connectionCategory !== null ||
    value.connectionMode !== null ||
    value.partner !== null
  ) {
    throw new Error('Invalid Wall comparison snippet response');
  }
  return {
    id: value.id,
    type: snippetType,
    body: value.body,
    publishedAt: value.publishedAt,
    connectionCategory: null,
    connectionMode: null,
    partner: null,
  };
}

export function parseWallFeed(value: unknown): WallFeed {
  if (
    !isRecord(value) ||
    !isTimestamp(value.slotStart) ||
    !isTimestamp(value.serverTime) ||
    !Array.isArray(value.pairs)
  ) {
    throw new Error(
      `Invalid Wall feed response: type=${typeof value} value=${JSON.stringify(value)?.slice(0,300)}`
    );
  }
  const pairs = value.pairs.map((candidate): WallPair => {
    if (
      !isRecord(candidate) ||
      typeof candidate.id !== 'string' ||
      !candidate.id.trim() ||
      (candidate.source !== 'ADAPTLE' && candidate.source !== 'USER') ||
      !isTimestamp(candidate.latestSnippetAt) ||
      !Array.isArray(candidate.snippets) ||
      typeof candidate.hasMoreSnippets !== 'boolean'
    ) {
      throw new Error('Invalid Wall pair response');
    }
    if (
      candidate.sharedByAliases !== undefined &&
      !isStringArray(candidate.sharedByAliases)
    ) {
      throw new Error('Invalid Wall attribution response');
    }
    const sharedByAliases = isStringArray(candidate.sharedByAliases)
      ? candidate.sharedByAliases
      : [];
    if (candidate.source === 'USER' && sharedByAliases.length === 0) {
      throw new Error('Invalid Wall attribution response');
    }
    const snippets = candidate.snippets.map(readSnippet);
    for (let index = 1; index < snippets.length; index += 1) {
      if (Date.parse(snippets[index - 1]!.publishedAt) < Date.parse(snippets[index]!.publishedAt)) {
        throw new Error('Wall snippets are not newest first');
      }
    }
    return {
      id: candidate.id,
      source: candidate.source,
      sharedByAliases,
      book: readWork(candidate.book),
      latestSnippetAt: candidate.latestSnippetAt,
      snippets,
      hasMoreSnippets: candidate.hasMoreSnippets,
      recommendationCount:
        typeof candidate.recommendationCount === 'number' &&
        Number.isInteger(candidate.recommendationCount) &&
        candidate.recommendationCount >= 0
          ? candidate.recommendationCount
          : 0,
    };
  });
  for (let index = 1; index < pairs.length; index += 1) {
    if (Date.parse(pairs[index - 1]!.latestSnippetAt) < Date.parse(pairs[index]!.latestSnippetAt)) {
      throw new Error('Wall pairs are not newest first');
    }
  }
  return {
    slotStart: value.slotStart,
    serverTime: value.serverTime,
    pairs,
  };
}
