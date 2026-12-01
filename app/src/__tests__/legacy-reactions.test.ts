jest.mock('react-native-mmkv', () => {
  const values = new Map<string, string>();
  return {
    createMMKV: () => ({
      getString: (key: string) => values.get(key),
      getAllKeys: () => [...values.keys()],
      set: (key: string, value: string) => values.set(key, value),
      remove: (key: string) => values.delete(key),
    }),
  };
});

it.each(['MMKV', 'SSR fallback'])('cleans only obsolete reactions in %s', (backend) => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: backend === 'MMKV' ? {} : undefined,
  });

  try {
    jest.isolateModules(() => {
      const { localStorage, removeLegacyReactions } =
        jest.requireActual<typeof import('@/lib/local-storage')>('@/lib/local-storage');
      localStorage.set('daily-reaction-2026-12-01', 'like');
      localStorage.set('practice-reaction-9780000000001', 'dislike');
      localStorage.set('library-v1', [{ isbn13: '9780000000001' }]);
      localStorage.set('offline-mutations', [{ type: 'library-upsert' }]);
      localStorage.set('daily-score-2026-12-01', 12);

      removeLegacyReactions();
      removeLegacyReactions();

      expect(localStorage.get('daily-reaction-2026-12-01')).toBeNull();
      expect(localStorage.get('practice-reaction-9780000000001')).toBeNull();
      expect(localStorage.get('library-v1')).toEqual([{ isbn13: '9780000000001' }]);
      expect(localStorage.get('offline-mutations')).toEqual([{ type: 'library-upsert' }]);
      expect(localStorage.get('daily-score-2026-12-01')).toBe(12);
    });
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

it('surfaces storage enumeration failures without deleting other data', () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  const remove = jest.fn();
  jest.doMock('react-native-mmkv', () => ({
    createMMKV: () => ({
      getAllKeys: () => {
        throw new Error('storage unavailable');
      },
      remove,
    }),
  }));
  try {
    jest.isolateModules(() => {
      const { removeLegacyReactions } =
        jest.requireActual<typeof import('@/lib/local-storage')>('@/lib/local-storage');
      expect(removeLegacyReactions).toThrow('storage unavailable');
      expect(remove).not.toHaveBeenCalled();
    });
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
