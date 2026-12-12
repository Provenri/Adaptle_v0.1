import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { cachedDailyDiscoveries, dailyDiscoveryKey } from '@/lib/query-client';
import { fetchDailyDiscovery } from '@/lib/supabase';
import { useCurrentPuzzleDate } from '@/providers/app-data-provider';

class DailyDiscoveryDateChanged extends Error {}

export function useDailyDiscovery() {
  const deviceDay = useCurrentPuzzleDate();
  const client = useQueryClient();
  const [hydrated, setHydrated] = useState(Platform.OS !== 'web');
  useEffect(() => {
    if (Platform.OS === 'web') queueMicrotask(() => setHydrated(true));
  }, []);
  const [serverDay, setServerDay] = useState<{ deviceDay: string; date: string } | null>(null);
  const day = serverDay?.deviceDay === deviceDay ? serverDay.date : deviceDay;
  const query = useQuery({
    queryKey: dailyDiscoveryKey(day),
    enabled: hydrated,
    queryFn: async ({ signal }) => {
      const snapshot = await fetchDailyDiscovery(signal);
      if (snapshot.pickDate !== day) {
        client.setQueryData(dailyDiscoveryKey(snapshot.pickDate), snapshot);
        setServerDay({ deviceDay, date: snapshot.pickDate });
        throw new DailyDiscoveryDateChanged('The daily selection date changed.');
      }
      return snapshot;
    },
    staleTime: Infinity,
    gcTime: Infinity,
    retry: (count, error) => !(error instanceof DailyDiscoveryDateChanged) && count < 2,
  });
  useEffect(() => {
    if (!hydrated) return;
    const retained = cachedDailyDiscoveries(client).slice(0, 2);
    for (const cached of client.getQueryCache().findAll({ queryKey: ['daily-discovery', 'v1'] })) {
      if (
        cached.queryKey[2] !== day &&
        !retained.some(({ key }) => key[2] === cached.queryKey[2])
      ) {
        client.removeQueries({ queryKey: cached.queryKey, exact: true });
      }
    }
  }, [client, day, hydrated, query.data]);
  const snapshot = hydrated ? (query.data ?? cachedDailyDiscoveries(client)[0]?.data) : undefined;
  return { ...query, snapshot, current: snapshot?.pickDate === day };
}
