import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { findBestBookSearchMatch, type BookCandidate, type LibraryBook } from '@/data/library-data';
import { getSurpriseBooks, searchBookCatalog } from '@/lib/supabase';
import { filterFindCandidate, type FilterChoice } from '@/data/catalogue-discovery';

export function useCatalogueDiscovery({
  books,
  coverFilter = 'any',
  libraryFilter = 'any',
}: {
  books: LibraryBook[];
  coverFilter?: FilterChoice;
  libraryFilter?: FilterChoice;
}) {
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [surpriseResults, setSurpriseResults] = useState<BookCandidate[]>([]);
  const [previousSurpriseIsbns, setPreviousSurpriseIsbns] = useState<string[]>([]);
  const [dismissedResults, setDismissedResults] = useState<Set<string>>(new Set());
  const [isSurprising, setIsSurprising] = useState(false);
  const [surpriseError, setSurpriseError] = useState<string | null>(null);
  const searchQuery = useQuery({
    queryKey: ['catalogue-search-v47', submittedQuery],
    queryFn: ({ signal }) => searchBookCatalog(submittedQuery, signal),
    enabled: submittedQuery.length >= 2,
    staleTime: 5 * 60 * 1000,
  });
  const matchesFilters = (candidate: BookCandidate) =>
    filterFindCandidate(candidate, books, coverFilter, libraryFilter);
  const bestSearchMatch = findBestBookSearchMatch(
    (searchQuery.data ?? []).filter(matchesFilters),
    submittedQuery
  );
  const searchResults = ((searchQuery.data ?? []).filter(matchesFilters))
    .filter((candidate) => !dismissedResults.has(candidate.isbn13))
    .sort((left, right) => {
      if (left.isbn13 === bestSearchMatch?.isbn13) return -1;
      if (right.isbn13 === bestSearchMatch?.isbn13) return 1;
      return 0;
    });

  const submitSearch = () => {
    if (query.trim().length < 2) return;
    setSurpriseResults([]);
    setSurpriseError(null);
    setDismissedResults(new Set());
    if (query.trim() === submittedQuery) void searchQuery.refetch();
    else setSubmittedQuery(query.trim());
  };
  const surprise = async () => {
    setIsSurprising(true);
    setSurpriseError(null);
    try {
      const candidates = await getSurpriseBooks({
        excludeIsbns: previousSurpriseIsbns,
        coverFilter,
        libraryFilter,
        libraryBooks:
          libraryFilter === 'any'
            ? []
            : books.map(({ isbn13, title, author }) => ({ isbn13, title, author })),
      });
      setSurpriseResults(candidates);
      setPreviousSurpriseIsbns(candidates.map((candidate) => candidate.isbn13));
      if (candidates.length) {
        setDismissedResults(new Set());
        setSubmittedQuery('');
      } else {
        setSurpriseError('No surprise adaptation is available right now.');
      }
    } catch (error) {
      setSurpriseError(error instanceof Error ? error.message : 'Surprise search failed.');
    } finally {
      setIsSurprising(false);
    }
  };
  const clear = () => {
    setQuery('');
    setSubmittedQuery('');
    setSurpriseResults([]);
    setSurpriseError(null);
    setDismissedResults(new Set());
  };
  const dismiss = (isbn13: string) =>
    setDismissedResults((current) => new Set(current).add(isbn13));

  return {
    clear,
    dismiss,
    dismissedResults,
    isSurprising,
    matchesFilters,
    query,
    searchQuery,
    searchResult: searchResults[0],
    searchResults,
    setQuery,
    submitSearch,
    submittedQuery,
    surprise,
    surpriseError,
    surpriseResults: surpriseResults.filter(
      (candidate) => !dismissedResults.has(candidate.isbn13) && matchesFilters(candidate)
    ),
  };
}
