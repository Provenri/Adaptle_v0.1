import { StyleSheet, View } from 'react-native';
import { render } from '@testing-library/react-native';

import { TabButton } from '@/components/app-tabs';

jest.mock('expo-router/ui', () => ({}));

describe('TabButton', () => {
  it('places the icon above the label while preserving accessibility', async () => {
    const screen = await render(
      <TabButton accessibilityRole="button" icon={() => <View testID="tab-icon" />} isFocused>
        Play
      </TabButton>
    );

    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
    expect(screen.getByTestId('tab-icon')).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByText('Play').props.style)).toMatchObject({
      fontSize: 12,
    });
    expect(
      StyleSheet.flatten(screen.getByRole('button', { name: 'Play' }).props.style)
    ).toMatchObject({
      backgroundColor: '#E6F1ED',
    });
    expect(StyleSheet.flatten(screen.getByTestId('tab-icon').parent?.props.style)).toMatchObject({
      flexDirection: 'column',
    });
  });
});
