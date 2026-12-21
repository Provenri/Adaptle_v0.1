import { QueryObserver } from '@tanstack/react-query';

import { localStorage } from '@/lib/local-storage';
import { persistQueryCacheOnChange, queryClient } from '@/lib/query-client';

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
