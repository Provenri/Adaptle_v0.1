import { QueryClient, dehydrate, hydrate } from '@tanstack/react-query';

import { localStorage } from './local-storage';

const QUERY_CACHE_KEY = 'query-cache-v2';
let persistTimer: ReturnType<typeof setTimeout> | null = null;
const CACHEABLE_PREFIXES = [
  'daily-puzzle',
  'adaptation-practice',
  'tmdb-providers-global',
  'book-search',
  'book-cover',
] as const;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: 6 * 60 * 60 * 1000,
      staleTime: 5 * 60 * 1000,
      retry: 2,
      networkMode: 'offlineFirst',
    },
    mutations: {
      retry: 2,
      networkMode: 'offlineFirst',
    },
  },
});

export function restoreQueryCache(): void {
  const dehydrated = localStorage.get<ReturnType<typeof dehydrate>>(QUERY_CACHE_KEY);
  if (dehydrated) hydrate(queryClient, dehydrated);
}

export function persistQueryCache(): void {
  const shouldPersist = (query: {
    queryKey: readonly unknown[];
    state: { status: string; dataUpdatedAt: number };
  }) =>
    query.state.status === 'success' &&
    query.state.dataUpdatedAt >= Date.now() - 12 * 60 * 60 * 1000 &&
    typeof query.queryKey[0] === 'string' &&
    CACHEABLE_PREFIXES.includes(
      query.queryKey[0] as (typeof CACHEABLE_PREFIXES)[number]
    );

  if (process.env.NODE_ENV === 'test') {
    localStorage.set(
      QUERY_CACHE_KEY,
      dehydrate(queryClient, { shouldDehydrateQuery: shouldPersist })
    );
    return;
  }
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    localStorage.set(
      QUERY_CACHE_KEY,
      dehydrate(queryClient, { shouldDehydrateQuery: shouldPersist })
    );
  }, 250);
}

restoreQueryCache();
