import { StyleSheet, View } from 'react-native';
import { render } from '@testing-library/react-native';

import { APP_TABS, TabButton } from '@/components/app-tabs';

jest.mock('expo-router/ui', () => ({}));

describe('TabButton', () => {
  it('opens Play as the first tab and Wall as the second', () => {
    expect(APP_TABS.map(({ label, href }) => ({ label, href }))).toEqual([
      { label: 'Play', href: '/' },
      { label: 'Wall', href: '/wall' },
      { label: 'Library', href: '/library' },
      { label: 'Profile', href: '/profile' },
    ]);
  });

  it('places the icon above the label while preserving accessibility', async () => {
    const screen = await render(
      <TabButton accessibilityRole="button" icon={() => <View testID="tab-icon" />} isFocused>
        Wall
      </TabButton>
    );

    expect(screen.getByRole('button', { name: 'Wall' })).toBeTruthy();
    expect(screen.getByTestId('tab-icon')).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByText('Wall').props.style)).toMatchObject({
      fontSize: 12,
    });
    expect(
      StyleSheet.flatten(screen.getByRole('button', { name: 'Wall' }).props.style)
    ).toMatchObject({
      backgroundColor: '#E6F1ED',
    });
    expect(StyleSheet.flatten(screen.getByTestId('tab-icon').parent?.props.style)).toMatchObject({
      flexDirection: 'column',
    });
  });
});
