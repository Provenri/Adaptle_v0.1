import { useQuery } from '@tanstack/react-query';

import {
  fetchCachedAppleBooks,
  lookupAppleBooksOnDevice,
} from '@/lib/apple-books';

export function useCachedAppleBooks(isbn13: string, country: string) {
  return useQuery({
    queryKey: ['apple-books', isbn13, country],
    queryFn: () => fetchCachedAppleBooks(isbn13, country),
    staleTime: 10 * 60 * 1000,
  });
}

export async function refreshAppleBooks(input: {
  isbn13: string;
  title: string;
  author: string;
  country: string;
  signal?: AbortSignal;
}) {
  return lookupAppleBooksOnDevice(input);
}
