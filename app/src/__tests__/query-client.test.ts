import { dehydrate, hydrate, QueryClient, QueryObserver } from '@tanstack/react-query';

import { localStorage } from '@/lib/local-storage';
import {
  dailyDiscoveryKey,
  persistQueryCache,
  persistQueryCacheOnChange,
  queryClient,
} from '@/lib/query-client';

jest.mock('react-native-mmkv', () => ({
  createMMKV: () => {
    const values = new Map<string, string>();
    return {
      getString: (key: string) => values.get(key),
      set: (key: string, value: string) => values.set(key, value),
      remove: (key: string) => values.delete(key),
    };
  },
}));

it('persists changed query data without rewriting the cache for observer or fetch-status events', async () => {
  queryClient.clear();
  const write = jest.spyOn(localStorage, 'set');
  const unsubscribe = queryClient.getQueryCache().subscribe(persistQueryCacheOnChange);
  const key = ['book-common-threads', 'unified-v1', '9780000000001'];
  const observer = new QueryObserver(queryClient, { queryKey: key, enabled: false });
  let stopObserving: (() => void) | undefined;
  try {
    queryClient.setQueryData(key, ['first partner']);
    expect(write).toHaveBeenCalledTimes(1);
    write.mockClear();

    stopObserving = observer.subscribe(() => undefined);
    expect(write).not.toHaveBeenCalled();
    await queryClient.invalidateQueries({ queryKey: key });
    expect(write).toHaveBeenCalledTimes(1);
    write.mockClear();

    let resolveFetch!: (value: string[]) => void;
    const fetching = queryClient.fetchQuery({
      queryKey: key,
      queryFn: () =>
        new Promise<string[]>((resolve) => {
          resolveFetch = resolve;
        }),
    });

    expect(write).not.toHaveBeenCalled();
    resolveFetch(['updated partner']);
    await fetching;
    expect(write).toHaveBeenCalledTimes(1);
    expect(localStorage.get<{ queries: { state: { data: unknown } }[] }>('query-cache-v2')).toEqual(
      expect.objectContaining({
        queries: [
          expect.objectContaining({
            state: expect.objectContaining({ data: ['updated partner'] }),
          }),
        ],
      })
    );

    write.mockClear();
    stopObserving();
    expect(write).not.toHaveBeenCalled();
    queryClient.removeQueries({ queryKey: key });
    expect(write).toHaveBeenCalledTimes(1);
    expect(localStorage.get<{ queries: unknown[] }>('query-cache-v2')?.queries).toEqual([]);
  } finally {
    stopObserving?.();
    observer.destroy();
    unsubscribe();
    queryClient.clear();
    write.mockRestore();
  }
});

it('restores the latest two daily snapshots even after twelve hours without retaining unrelated stale queries', () => {
  queryClient.clear();
  try {
    for (const date of ['2026-12-10', '2026-12-11', '2026-12-12']) {
      queryClient.setQueryData(
        dailyDiscoveryKey(date),
        { pickDate: date, books: [] },
        {
          updatedAt: Date.now() - 18 * 60 * 60 * 1000,
        }
      );
    }
    queryClient.setQueryData(['catalogue-search-v2', 'old search'], [], {
      updatedAt: Date.now() - 18 * 60 * 60 * 1000,
    });
    persistQueryCache();
    const saved = localStorage.get<ReturnType<typeof dehydrate>>('query-cache-v2');
    expect(saved?.queries).toHaveLength(2);
    const restored = new QueryClient();
    if (!saved) throw new Error('Query cache was not persisted');
    hydrate(restored, saved);
    expect(restored.getQueryData(dailyDiscoveryKey('2026-12-12'))).toEqual({
      pickDate: '2026-12-12',
      books: [],
    });
    expect(restored.getQueryData(dailyDiscoveryKey('2026-12-11'))).toBeDefined();
    expect(restored.getQueryData(dailyDiscoveryKey('2026-12-10'))).toBeUndefined();
    expect(restored.getQueryData(['catalogue-search-v2', 'old search'])).toBeUndefined();
    restored.clear();
  } finally {
    queryClient.clear();
  }
});
