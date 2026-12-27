import { render } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import TabLayout from '@/app/_layout';

let mockPathname = '/profile';
let mockSplashMounts = 0;
let mockTabMounts = 0;

jest.mock('expo-router', () => ({
  DarkTheme: {},
  DefaultTheme: {},
  Slot: () => null,
  ThemeProvider: ({ children }: { children: ReactNode }) => children,
  usePathname: () => mockPathname,
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(),
}));

jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: () => undefined,
    set: jest.fn(),
    remove: jest.fn(),
    getAllKeys: () => [],
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/components/animated-icon', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    AnimatedSplashOverlay: () => {
      useEffect(() => {
        mockSplashMounts += 1;
      }, []);
      return null;
    },
  };
});

jest.mock('@/components/app-tabs', () => () => {
  mockTabMounts += 1;
  return null;
});
jest.mock('@/providers/app-data-provider', () => ({
  AppDataProvider: ({ children }: { children: ReactNode }) => children,
}));

describe('app layout', () => {
  afterEach(() => {
    mockPathname = '/profile';
    mockSplashMounts = 0;
    mockTabMounts = 0;
  });

  it('does not replay the splash when entering or leaving a standalone route', async () => {
    const screen = await render(<TabLayout />);
    expect(mockSplashMounts).toBe(1);

    mockPathname = '/contact';
    await screen.rerender(<TabLayout />);
    mockPathname = '/profile';
    await screen.rerender(<TabLayout />);

    expect(mockSplashMounts).toBe(1);
  });

  it('renders Attributions as a standalone route', async () => {
    mockPathname = '/attributions';
    await render(<TabLayout />);

    expect(mockTabMounts).toBe(0);
  });

  it('renders Play and Wall inside the tab shell', async () => {
    mockPathname = '/';
    await render(<TabLayout />);

    expect(mockTabMounts).toBe(1);

    mockPathname = '/wall';
    mockTabMounts = 0;
    await render(<TabLayout />);
    expect(mockTabMounts).toBe(1);
  });
});
