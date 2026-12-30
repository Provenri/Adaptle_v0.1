import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { PageHelpButton } from '@/components/floating-user-guide';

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

describe('PageHelpButton', () => {
  afterEach(() => {
    mockPush.mockClear();
    mockPathname = '/wall';
  });

  it('opens page-specific help and links to the full guide', async () => {
    const screen = await render(<PageHelpButton />);
    await fireEvent.press(screen.getByRole('button', { name: 'Open help for Wall' }));

    expect(screen.getByText('Wall help')).toBeTruthy();
    expect(screen.getByText(/Every UTC hour adds a new pair/)).toBeTruthy();
    expect(screen.getByText(/entire book–movie catalogue/)).toBeTruthy();
    expect(screen.getByText(/Recommending an unsaved pair also saves it/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'More…' }));
    expect(mockPush).toHaveBeenCalledWith('/guide');
  });

  it.each([
    ['/', 'Play'],
    ['/wall', 'Wall'],
    ['/library', 'Library'],
    ['/profile', 'Profile'],
  ])('uses the permanent help control on %s', async (pathname, page) => {
    mockPathname = pathname;
    const screen = await render(<PageHelpButton />);
    const button = screen.getByRole('button', { name: `Open help for ${page}` });
    expect(button).toBeTruthy();
    expect(StyleSheet.flatten(button.props.style)).toMatchObject({ height: 44, width: 44 });
    expect(StyleSheet.flatten(screen.getByText('?').parent?.props.style)).toMatchObject({
      height: 30,
      width: 30,
    });
  });
});
