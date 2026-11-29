import { collectPages } from '@/lib/supabase';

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
    expect(fetchPage.mock.calls).toEqual([[0, 499], [500, 999], [1000, 1499]]);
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
