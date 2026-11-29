import { createGuestAlias, isValidGuestAlias, normalizeGuestAlias } from '@/lib/guest-identity';

jest.mock('react-native-mmkv', () => {
  const values = new Map<string, string>();
  return {
    createMMKV: () => ({
      getString: (key: string) => values.get(key),
      set: (key: string, value: string) => values.set(key, value),
      remove: (key: string) => values.delete(key),
    }),
  };
});

describe('guest identity aliases', () => {
  it('creates a book-inspired alias with a three-digit suffix', () => {
    const values = [0, 0.5];
    expect(createGuestAlias(() => values.shift() ?? 0)).toBe('Atticus 550');
  });

  it('supports different names from the alias pool', () => {
    const values = [0.999, 0];
    expect(createGuestAlias(() => values.shift() ?? 0)).toBe('Wendy 100');
  });

  it('validates and normalizes editable aliases', () => {
    expect(normalizeGuestAlias('  Jane  Eyre! ')).toBe('Jane Eyre');
    expect(isValidGuestAlias('Jane Eyre')).toBe(true);
    expect(isValidGuestAlias('Jo')).toBe(false);
    expect(isValidGuestAlias('Jane/Eyre')).toBe(false);
  });
});
