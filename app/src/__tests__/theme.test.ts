import { Colors } from '@/constants/theme';

describe('app light surfaces', () => {
  it('softens page and card backgrounds without changing dark mode', () => {
    expect(Colors.light.background).toBe('#FBF9F5');
    expect(Colors.light.surface).toBe('#F5F0E8');
    expect(Colors.dark.background).toBe('#000000');
  });
});
