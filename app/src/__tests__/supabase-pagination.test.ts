import { collectPages, getSurpriseBooks } from '@/lib/supabase';
import { fetchJson } from '@/lib/http';

jest.mock('@/lib/http', () => ({ fetchJson: jest.fn() }));
jest.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      getSession: async () => ({
        data: { session: { access_token: 'test-session' } },
        error: null,
      }),
    },
  }),
}));

jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: () => undefined,
    set: () => undefined,
    remove: () => undefined,
  }),
}));

describe('sync pagination', () => {
  it('fetches all pages, including an exact page boundary', async () => {
    const values = Array.from({ length: 1000 }, (_, index) => index);
    const fetchPage = jest.fn(async (from: number, to: number) => ({
      data: values.slice(from, to + 1),
      error: null,
    }));

    expect(await collectPages(fetchPage)).toEqual(values);
    expect(fetchPage.mock.calls).toEqual([
      [0, 499],
      [500, 999],
      [1000, 1499],
    ]);
  });

  describe('Surprise batch requests', () => {
    const options = {
      excludeIsbns: ['9780000000001'],
      coverFilter: 'yes' as const,
      libraryFilter: 'no' as const,
      libraryBooks: [{ isbn13: '9780000000002', title: 'Saved book', author: 'An Author' }],
    };
    const originalUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
    const originalKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

    beforeAll(() => {
      process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://supabase.invalid';
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'test-key';
    });
    afterAll(() => {
      if (originalUrl === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_URL;
      else process.env.EXPO_PUBLIC_SUPABASE_URL = originalUrl;
      if (originalKey === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
      else process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = originalKey;
    });

    it('sends filters, saved identities, and prior picks in one authenticated batch request', async () => {
      const items = Array.from({ length: 3 }, (_, index) => ({
        isbn13: String(9780000000010 + index),
      }));
      jest.mocked(fetchJson).mockResolvedValueOnce({
        response: new Response(),
        payload: { items },
      });
      expect(await getSurpriseBooks(options)).toEqual(items);
      expect(fetchJson).toHaveBeenLastCalledWith(
        'https://supabase.invalid/functions/v1/booksearch-proxy?action=random',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify(options),
          headers: expect.objectContaining({
            Authorization: 'Bearer test-session',
            'Content-Type': 'application/json',
          }),
        })
      );
    });

    it.each([
      [{ isbn13: '9780000000001' }, { isbn13: '9780000000001' }],
      Array.from({ length: 4 }, (_, index) => ({ isbn13: String(9780000000010 + index) })),
    ])(
      'rejects invalid batches rather than displaying duplicates or extra cards',
      async (...items) => {
        jest.mocked(fetchJson).mockResolvedValueOnce({
          response: new Response(),
          payload: { items },
        });
        await expect(getSurpriseBooks(options)).rejects.toThrow('Invalid Surprise batch response');
      }
    );

    it('surfaces backend failure instead of returning an empty successful batch', async () => {
      jest.mocked(fetchJson).mockResolvedValueOnce({
        response: new Response(null, { status: 502 }),
        payload: { error: 'Catalogue unavailable' },
      });
      await expect(getSurpriseBooks(options)).rejects.toThrow('Catalogue unavailable');
    });
  });

  it('surfaces a later page error instead of returning incomplete data', async () => {
    const failure = new Error('page unavailable');
    const fetchPage = jest.fn(async (from: number) =>
      from === 0
        ? { data: Array.from({ length: 500 }, (_, index) => index), error: null }
        : { data: null, error: failure }
    );

    await expect(collectPages(fetchPage)).rejects.toBe(failure);
  });
});
