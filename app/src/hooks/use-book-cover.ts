import { useQuery } from '@tanstack/react-query';

import { fetchBookCover } from '@/lib/supabase';

export function useBookCover(isbn13: string, size: 150 | 300 = 150) {
  return useQuery({
    queryKey: ['book-cover', isbn13, size],
    queryFn: ({ signal }) => fetchBookCover(isbn13, size, signal),
    staleTime: 30 * 60 * 1000,
    gcTime: 7 * 24 * 60 * 60 * 1000,
    retry: 1,
  });
}
