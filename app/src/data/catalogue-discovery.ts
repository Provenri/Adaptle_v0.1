import { findExistingLibraryMatch, type BookCandidate, type LibraryBook } from './library-data';

export type FilterChoice = 'any' | 'yes' | 'no';

export function filterFindCandidate(
  candidate: BookCandidate,
  libraryBooks: LibraryBook[],
  cover: FilterChoice,
  library: FilterChoice
) {
  const hasCover = Boolean(candidate.bookCoverUrl);
  if (cover !== 'any' && (cover === 'yes' ? !hasCover : hasCover)) return false;
  if (library === 'any') return true;
  const inLibrary = Boolean(findExistingLibraryMatch(libraryBooks, candidate));
  return library === 'yes' ? inLibrary : !inLibrary;
}
