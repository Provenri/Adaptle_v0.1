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
  specificDifferences?: AdaptationDifference[];
};

export const differenceCategories = [
  'CHARACTER',
  'PLOT',
  'ENDING',
  'SETTING',
  'TIMELINE',
  'TONE',
  'SUBPLOT',
] as const;
export type DifferenceCategory = (typeof differenceCategories)[number];

export type AdaptationDifference = {
  category: DifferenceCategory;
  detail: string;
  position: number;
};

export function isAdaptationDifference(value: unknown): value is AdaptationDifference {
  if (!value || typeof value !== 'object') return false;
  const difference = value as Record<string, unknown>;
  return (
    differenceCategories.includes(difference.category as DifferenceCategory) &&
    typeof difference.detail === 'string' &&
    difference.detail.trim().length > 0 &&
    Number.isInteger(difference.position) &&
    Number(difference.position) >= 1 &&
    Number(difference.position) <= 3
  );
}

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
    (comparison.specificDifferences === undefined ||
      (Array.isArray(comparison.specificDifferences) &&
        comparison.specificDifferences.every(isAdaptationDifference))) &&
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

export function canStartAdaptationPractice(
  book: Pick<LibraryBook, 'tmdbId' | 'movieTitle'>
): boolean {
  return Boolean(book.tmdbId && book.movieTitle?.trim());
}

type LibraryMatchIndex = {
  byIsbn: Map<string, LibraryBook>;
  byIdentity?: Map<string, LibraryBook[]>;
};

// Shelf arrays and their books are immutable; obsolete indexes can be garbage-collected with them.
const libraryMatchIndexes = new WeakMap<readonly LibraryBook[], LibraryMatchIndex>();

export function findExistingLibraryMatch(
  books: readonly LibraryBook[],
  candidate: Pick<BookCandidate, 'isbn13' | 'title' | 'author'> &
    Partial<Pick<BookCandidate, 'tmdbId' | 'movieTitle'>>
): LibraryBook | undefined {
  let index = libraryMatchIndexes.get(books);
  if (!index) {
    const byIsbn = new Map<string, LibraryBook>();
    for (const book of books) {
      if (!byIsbn.has(book.isbn13)) byIsbn.set(book.isbn13, book);
    }
    index = { byIsbn };
    libraryMatchIndexes.set(books, index);
  }
  const exact = index.byIsbn.get(candidate.isbn13);
  if (exact) return exact;

  if (!index.byIdentity) {
    const byIdentity = new Map<string, LibraryBook[]>();
    for (const book of books) {
      const identity = normalizeBookIdentity(book.title, book.author);
      const matches = byIdentity.get(identity);
      if (matches) matches.push(book);
      else byIdentity.set(identity, [book]);
    }
    index.byIdentity = byIdentity;
  }
  const matches = index.byIdentity.get(normalizeBookIdentity(candidate.title, candidate.author));
  if (!matches?.length) return undefined;
  if (!candidate.tmdbId && !candidate.movieTitle?.trim()) return matches[0];

  const sameAdaptation = matches.find(
    (book) =>
      (candidate.tmdbId !== undefined && book.tmdbId === candidate.tmdbId) ||
      (candidate.movieTitle &&
        book.movieTitle &&
        normalizeBookText(candidate.movieTitle) === normalizeBookText(book.movieTitle))
  );
  if (sameAdaptation) return sameAdaptation;
  return matches.find((book) => !book.tmdbId && !book.movieTitle?.trim());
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
