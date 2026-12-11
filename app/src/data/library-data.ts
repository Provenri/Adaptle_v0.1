import type { CoverTheme } from '@/components/typographic-cover';

export type Recommendation = 'BOOK' | 'MOVIE' | 'BOTH';

export const adaptationArchetypes = [
  'TWIST_TRAP',
  'GLOW_UP',
  'REMIX',
  'LORE_ICEBERG',
  'FAITHFUL_CONDENSED',
  'VIBE_SHIFT',
] as const;
export type AdaptationArchetype = (typeof adaptationArchetypes)[number];

export const recommendedOrders = ['BOOK_FIRST', 'MOVIE_FIRST', 'EITHER'] as const;
export type RecommendedOrder = (typeof recommendedOrders)[number];

export type AdaptationComparison = {
  archetype: AdaptationArchetype;
  badgeLabel: string;
  recommendedOrder: RecommendedOrder;
  readFirstIf: string;
  watchFirstIf: string;
  oneLineVerdict: string;
  contentVersion: number;
};

export function isAdaptationComparison(value: unknown): value is AdaptationComparison {
  if (!value || typeof value !== 'object') return false;
  const comparison = value as Record<string, unknown>;
  return (
    adaptationArchetypes.includes(comparison.archetype as AdaptationArchetype) &&
    recommendedOrders.includes(comparison.recommendedOrder as RecommendedOrder) &&
    typeof comparison.badgeLabel === 'string' &&
    comparison.badgeLabel.trim().length > 0 &&
    typeof comparison.readFirstIf === 'string' &&
    comparison.readFirstIf.trim().length > 0 &&
    typeof comparison.watchFirstIf === 'string' &&
    comparison.watchFirstIf.trim().length > 0 &&
    typeof comparison.oneLineVerdict === 'string' &&
    comparison.oneLineVerdict.trim().length > 0 &&
    Number.isInteger(comparison.contentVersion) &&
    Number(comparison.contentVersion) > 0
  );
}

export function isRecommendation(value: unknown): value is Recommendation {
  return value === 'BOOK' || value === 'MOVIE' || value === 'BOTH';
}

export type LibraryBook = {
  isbn13: string;
  title: string;
  author: string;
  publicationYear?: number;
  genre: string | null;
  coverTheme: CoverTheme;
  bookCoverUrl?: string | null;
  bookCoverPublisher?: string | null;
  recommendation?: Recommendation | null;
  savedAt?: number;
  tmdbId?: number;
  moviePosterPath?: string | null;
  movieTitle?: string;
  movieYear?: number;
  director?: string;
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
  adaptationComparison?: AdaptationComparison;
};

export type BookCandidate = Omit<
  LibraryBook,
  | 'recommendation'
  | 'publicationYear'
  | 'movieTitle'
  | 'movieYear'
  | 'tmdbId'
  | 'moviePosterPath'
  | 'bookCoverUrl'
  | 'bookCoverPublisher'
> & {
  bookCoverUrl?: string | null;
  bookCoverPublisher?: string | null;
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
  storyPremise?: string;
  premiseShort?: string;
  premiseDecoys?: string[];
  premiseKeywords?: string[];
  numberOfPages: number | null;
  publicationYear: number | null;
  subjects: readonly string[];
  source: 'openlibrary_manual' | 'googlebooks_manual';
  inCatalog?: boolean;
};

export function hasPlayableAdaptation(
  book: Pick<
    LibraryBook,
    | 'tmdbId'
    | 'movieTitle'
    | 'settingHint'
    | 'characterHint'
    | 'premiseShort'
    | 'premiseDecoys'
    | 'premiseKeywords'
  >
): boolean {
  return Boolean(
    book.tmdbId &&
    book.movieTitle &&
    book.settingHint?.trim() &&
    book.characterHint?.trim() &&
    book.premiseShort?.trim() &&
    book.premiseDecoys?.length === 2 &&
    (book.premiseKeywords?.length ?? 0) >= 2
  );
}

export function findExistingLibraryMatch(
  books: LibraryBook[],
  candidate: Pick<BookCandidate, 'isbn13' | 'title' | 'author'>
): LibraryBook | undefined {
  const exact = books.find((book) => book.isbn13 === candidate.isbn13);
  if (exact) return exact;

  const identity = normalizeBookIdentity(candidate.title, candidate.author);
  return books.find((book) => normalizeBookIdentity(book.title, book.author) === identity);
}

export function canUpdateSavedBook(
  savedBook: LibraryBook | undefined,
  candidate: BookCandidate
): boolean {
  return Boolean(
    savedBook &&
    !savedBook.tmdbId &&
    !savedBook.movieTitle &&
    (candidate.tmdbId || candidate.movieTitle)
  );
}

export function findBestBookSearchMatch(
  candidates: readonly BookCandidate[],
  query: string
): BookCandidate | undefined {
  const normalizedQuery = normalizeBookText(query);
  return (
    (normalizedQuery
      ? (candidates.find((candidate) => normalizeBookText(candidate.title) === normalizedQuery) ??
        candidates.find(
          (candidate) =>
            candidate.movieTitle && normalizeBookText(candidate.movieTitle) === normalizedQuery
        ))
      : undefined) ?? candidates[0]
  );
}

function normalizeBookText(value: string): string {
  return value
    .normalize('NFKD')
    .toLocaleLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeBookIdentity(title: string, author: string): string {
  return `${normalizeBookText(title)}|${normalizeBookText(author)}`;
}
