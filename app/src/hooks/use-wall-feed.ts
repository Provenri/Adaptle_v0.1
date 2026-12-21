import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { wallFeedKey } from '@/lib/query-client';
import { fetchWallFeed } from '@/lib/supabase';

const HALF_HOUR_MS = 30 * 60 * 1000;
// Slot publication is half-hourly, but snippets can also be added outside the
// cadence, so a cached feed is only trusted briefly when the Wall mounts.
const FEED_STALE_MS = 60 * 1000;

function millisecondsUntilNextSlot(): number {
  return HALF_HOUR_MS - (Date.now() % HALF_HOUR_MS) + 1000;
}

export function useWallFeed() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: wallFeedKey,
    queryFn: ({ signal }) => fetchWallFeed(signal),
    staleTime: FEED_STALE_MS,
    gcTime: 12 * 60 * 60 * 1000,
  });
  const { refetch } = query;
  const refreshNow = async () => {
    const feed = await fetchWallFeed(undefined, true);
    client.setQueryData(wallFeedKey, feed);
    return feed;
  };

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleBoundaryRefresh = () => {
      timer = setTimeout(() => {
        void refetch();
        scheduleBoundaryRefresh();
      }, millisecondsUntilNextSlot());
    };
    const handleState = (state: AppStateStatus) => {
      if (state === 'active') void refetch();
    };
    scheduleBoundaryRefresh();
    const subscription = AppState.addEventListener('change', handleState);
    return () => {
      if (timer) clearTimeout(timer);
      subscription.remove();
    };
  }, [refetch]);

  return { ...query, refreshNow };
}
