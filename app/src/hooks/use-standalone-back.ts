import { useRouter } from 'expo-router';
import { useCallback } from 'react';

export function useStandaloneBack() {
  const router = useRouter();

  return useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/profile');
  }, [router]);
}
