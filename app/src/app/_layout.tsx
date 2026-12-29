import { DarkTheme, DefaultTheme, Slot, ThemeProvider, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import AppTabs from '@/components/app-tabs';
import { FloatingUserGuide } from '@/components/floating-user-guide';
import { AppDataProvider } from '@/providers/app-data-provider';
import { trackAppEvent } from '@/lib/analytics';
import { useEffect } from 'react';

SplashScreen.preventAutoHideAsync();

export default function TabLayout() {
  const colorScheme = useColorScheme();
  const pathname = usePathname();
  const isStandaloneRoute = [
    '/guide',
    '/privacy',
    '/contact',
    '/attributions',
    '/impressum',
    '/practice',
  ].includes(pathname);

  useEffect(() => {
    const screen =
      pathname === '/' ? 'Play' :
      pathname === '/wall' ? 'Wall' :
      pathname === '/library' ? 'Library' :
      pathname === '/profile' ? 'Profile' :
      pathname.replace(/^\/|\/$/g, '') || 'Unknown';
    trackAppEvent('screen_viewed', { screen });
  }, [pathname]);

  return (
    <AppDataProvider>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <AnimatedSplashOverlay />
        {isStandaloneRoute ? <Slot /> : <AppTabs />}
        <FloatingUserGuide />
      </ThemeProvider>
    </AppDataProvider>
  );
}
