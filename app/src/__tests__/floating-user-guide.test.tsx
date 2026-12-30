import { act, fireEvent, render } from '@testing-library/react-native';

import {
  defaultFloatingGuidePosition,
  FloatingUserGuide,
} from '@/components/floating-user-guide';
import { setFloatingGuideEnabled } from '@/lib/user-guide-preference';

const mockMMKVValues = new Map<string, string>();

jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (key: string) => mockMMKVValues.get(key),
    set: (key: string, value: string) => mockMMKVValues.set(key, value),
    remove: (key: string) => mockMMKVValues.delete(key),
    getAllKeys: () => [...mockMMKVValues.keys()],
  }),
}));

const mockPush = jest.fn();
let mockPathname = '/wall';

jest.mock('expo-router', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));

describe('FloatingUserGuide', () => {
  it('moves the helper left of header actions on Wall and Library', () => {
    expect(defaultFloatingGuidePosition('/wall', 390, 24).x).toBe(218);
    expect(defaultFloatingGuidePosition('/library', 390, 24).x).toBe(218);
  });

  it('keeps the standard right-edge position on Play and Profile', () => {
    expect(defaultFloatingGuidePosition('/', 390, 24).x).toBe(326);
    expect(defaultFloatingGuidePosition('/profile', 390, 24).x).toBe(326);
  });

  beforeEach(async () => {
    await act(async () => setFloatingGuideEnabled(true));
  });

  afterEach(() => {
    mockPush.mockClear();
    mockPathname = '/wall';
  });

  it('opens page-specific help and links to the full guide', async () => {
    const screen = await render(<FloatingUserGuide />);
    await fireEvent.press(screen.getByRole('button', { name: 'Open help for Wall' }));

    expect(screen.getByText('Wall help')).toBeTruthy();
    expect(screen.getByText(/Every UTC hour adds a new pair/)).toBeTruthy();
    expect(screen.getByText(/entire book–movie catalogue/)).toBeTruthy();
    expect(screen.getByText(/Recommending an unsaved pair also saves it/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'More…' }));
    expect(mockPush).toHaveBeenCalledWith('/guide');
  });

  it('hides itself on the full User Guide page', async () => {
    mockPathname = '/guide';
    const screen = await render(<FloatingUserGuide />);
    expect(screen.queryByRole('button', { name: /Open help/ })).toBeNull();
  });

  it('can be hidden globally from the page help dialog', async () => {
    const screen = await render(<FloatingUserGuide />);
    await fireEvent.press(screen.getByRole('button', { name: 'Open help for Wall' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Hide floating helper' }));

    expect(screen.queryByRole('button', { name: 'Open help for Wall' })).toBeNull();
  });
});
