import { QueryClient, dehydrate, hydrate, type QueryCacheNotifyEvent } from '@tanstack/react-query';

import { localStorage } from './local-storage';
import type { WallFeed } from '@/data/wall-data';

const QUERY_CACHE_KEY = 'query-cache-v2';
let persistTimer: ReturnType<typeof setTimeout> | null = null;
const CACHEABLE_PREFIXES = [
  'daily-puzzle',
  'adaptation-practice',
  'catalogue-search-v44',
  'book-common-threads',
  'wall-feed-v1',
] as const;

export const wallFeedKey = ['wall-feed-v1'] as const;

export function cachedWallFeed(client: QueryClient): WallFeed | undefined {
  return client.getQueryData<WallFeed>(wallFeedKey);
}

function isCacheableKey(queryKey: readonly unknown[]): boolean {
  return (
    typeof queryKey[0] === 'string' && CACHEABLE_PREFIXES.some((prefix) => prefix === queryKey[0])
  );
}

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
    isCacheableKey(query.queryKey) &&
    query.state.dataUpdatedAt >= Date.now() - 12 * 60 * 60 * 1000;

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

export function persistQueryCacheOnChange(event: QueryCacheNotifyEvent): void {
  if (!isCacheableKey(event.query.queryKey)) return;
  if (
    event.type === 'removed' ||
    (event.type === 'added' && event.query.state.status === 'success') ||
    (event.type === 'updated' &&
      (event.action.type === 'success' ||
        event.action.type === 'error' ||
        event.action.type === 'invalidate' ||
        event.action.type === 'setState'))
  ) {
    persistQueryCache();
  }
}

restoreQueryCache();
