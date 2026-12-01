import {
  PermanentMutationError,
  clearOfflineMutations,
  createSyncRunner,
  enqueueOfflineMutation,
  flushOfflineMutations,
  getOfflineMutations,
} from '@/lib/offline-queue';
import { localStorage } from '@/lib/local-storage';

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

beforeEach(() => {
  clearOfflineMutations();
});

describe('offline mutation queue', () => {
  it('preserves new and changed writes queued while a flush is in progress', async () => {
    enqueueOfflineMutation({
      id: 'save',
      type: 'library-upsert',
      payload: { isbn13: '9780000000001', title: 'Original' },
    });
    await flushOfflineMutations(async () => {
      enqueueOfflineMutation({
        id: 'updated',
        type: 'library-upsert',
        payload: { isbn13: '9780000000001', title: 'Updated' },
      });
      enqueueOfflineMutation({
        id: 'another',
        type: 'library-delete',
        payload: { isbn13: '9780000000002' },
      });
    });
    expect(getOfflineMutations()).toEqual([
      expect.objectContaining({
        type: 'library-upsert',
        payload: expect.objectContaining({ title: 'Updated' }),
      }),
      expect.objectContaining({ id: 'another' }),
    ]);
  });

  it('does not send a stale snapshot that was replaced during an earlier write', async () => {
    enqueueOfflineMutation({
      id: 'first',
      type: 'library-delete',
      payload: { isbn13: '9780000000001' },
    });
    enqueueOfflineMutation({
      id: 'second',
      type: 'library-delete',
      payload: { isbn13: '9780000000002' },
    });
    const handler = jest.fn(async (mutation) => {
      if (mutation.id === 'first') {
        enqueueOfflineMutation({
          id: 'replacement',
          type: 'library-delete',
          payload: { isbn13: '9780000000002' },
        });
      }
    });
    await flushOfflineMutations(handler);
    expect(handler.mock.calls.map(([mutation]) => mutation.id)).toEqual(['first']);
    expect(getOfflineMutations().map((mutation) => mutation.id)).toEqual(['replacement']);
  });

  it('retains writes added during a failed flush', async () => {
    enqueueOfflineMutation({
      id: 'first',
      type: 'library-delete',
      payload: { isbn13: '9780000000001' },
    });
    await flushOfflineMutations(async () => {
      enqueueOfflineMutation({
        id: 'second',
        type: 'library-delete',
        payload: { isbn13: '9780000000002' },
      });
      throw new Error('offline');
    });
    expect(getOfflineMutations().map((mutation) => mutation.id)).toEqual(['first', 'second']);
  });

  it('coalesces requests during an active sync into a follow-up run', async () => {
    let release!: () => void;
    const first = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sync = jest
      .fn()
      .mockImplementationOnce(() => first)
      .mockResolvedValue(undefined);
    const runner = createSyncRunner(sync);
    runner.request();
    runner.request();
    runner.request();
    expect(sync).toHaveBeenCalledTimes(1);
    release();
    await first;
    await Promise.resolve();
    expect(sync).toHaveBeenCalledTimes(2);
    runner.stop();
    runner.request();
    expect(sync).toHaveBeenCalledTimes(2);
  });

  it('keeps failed work and everything after it for an ordered retry', async () => {
    enqueueOfflineMutation({
      id: 'first',
      type: 'library-upsert',
      payload: { isbn13: '9780000000001' },
    });
    enqueueOfflineMutation({
      id: 'second',
      type: 'library-upsert',
      payload: { isbn13: '9780000000002' },
    });

    const attempts: string[] = [];
    const synced = await flushOfflineMutations(async (mutation) => {
      attempts.push(mutation.id);
      if (mutation.id === 'first') throw new Error('offline');
    });

    expect(synced).toBe(0);
    expect(attempts).toEqual(['first']);
    expect(getOfflineMutations().map((mutation) => mutation.id)).toEqual(['first', 'second']);
  });

  it('retains and retries a replacement after failure without dropping later work', async () => {
    enqueueOfflineMutation({
      id: 'replacement',
      type: 'library-replace',
      payload: { isbn13: '9780000000002', oldIsbn13: '9780000000001' },
    });
    enqueueOfflineMutation({
      id: 'later',
      type: 'library-upsert',
      payload: { isbn13: '9780000000003' },
    });
    const handler = jest
      .fn()
      .mockRejectedValueOnce(new Error('interrupted'))
      .mockResolvedValue(undefined);
    await flushOfflineMutations(handler);
    expect(getOfflineMutations().map((entry) => entry.id)).toEqual(['replacement', 'later']);
    await flushOfflineMutations(handler);
    expect(handler.mock.calls.map(([entry]) => entry.id)).toEqual([
      'replacement',
      'replacement',
      'later',
    ]);
    expect(getOfflineMutations()).toEqual([]);
  });

  it('removes successfully replayed mutations and can clear the queue', async () => {
    enqueueOfflineMutation({
      id: 'score',
      type: 'daily-score-upsert',
      payload: { totalPoints: 18 },
    });

    expect(await flushOfflineMutations(async () => undefined)).toBe(1);
    expect(getOfflineMutations()).toEqual([]);

    enqueueOfflineMutation({
      type: 'library-upsert',
      payload: { isbn13: '9780000000003' },
    });
    clearOfflineMutations();
    expect(getOfflineMutations()).toEqual([]);
  });

  it('coalesces repeated writes to the same book and puzzle date', () => {
    enqueueOfflineMutation({
      id: 'library-old',
      type: 'library-upsert',
      payload: { isbn13: '9780000000001' },
    });

    enqueueOfflineMutation({
      id: 'library-new',
      type: 'library-upsert',
      payload: { isbn13: '9780000000001' },
    });
    enqueueOfflineMutation({
      id: 'score-old',
      type: 'daily-score-upsert',
      payload: { puzzleDate: '2026-11-20', totalPoints: 10 },
    });
    enqueueOfflineMutation({
      id: 'score-new',
      type: 'daily-score-upsert',
      payload: { puzzleDate: '2026-11-20', totalPoints: 18 },
    });

    expect(getOfflineMutations().map((mutation) => mutation.id)).toEqual([
      'library-new',
      'score-new',
    ]);
  });

  it('keeps recommendation changes ordered after an unsynced save', () => {
    const isbn13 = '9780000000001';
    enqueueOfflineMutation({
      id: 'save',
      type: 'library-upsert',
      payload: { isbn13, title: 'Book' },
    });
    enqueueOfflineMutation({
      id: 'recommend',
      type: 'library-recommendation-update',
      payload: { isbn13, recommendation: 'BOTH' },
    });
    enqueueOfflineMutation({
      id: 'save-again',
      type: 'library-upsert',
      payload: { isbn13, title: 'Updated book' },
    });
    expect(getOfflineMutations()).toEqual([
      expect.objectContaining({
        type: 'library-upsert',
        payload: { isbn13, title: 'Updated book' },
      }),
      expect.objectContaining({
        type: 'library-recommendation-update',
        payload: { isbn13, recommendation: 'BOTH' },
      }),
    ]);
    enqueueOfflineMutation({
      id: 'clear',
      type: 'library-recommendation-update',
      payload: { isbn13, recommendation: null },
    });
    expect(getOfflineMutations()[1]).toMatchObject({
      id: 'clear',
      payload: { recommendation: null },
    });
    enqueueOfflineMutation({ id: 'remove', type: 'library-delete', payload: { isbn13 } });
    expect(getOfflineMutations()).toEqual([expect.objectContaining({ id: 'remove' })]);
  });

  it('lets a library removal supersede an earlier save', () => {
    enqueueOfflineMutation({
      id: 'saved',
      type: 'library-upsert',
      payload: { isbn13: '9780000000001' },
    });
    enqueueOfflineMutation({
      id: 'removed',
      type: 'library-delete',
      payload: { isbn13: '9780000000001' },
    });

    expect(getOfflineMutations().map((mutation) => mutation.type)).toEqual(['library-delete']);
  });

  it('migrates old queued saves without dropping books and removes obsolete status updates', () => {
    localStorage.set('offline-mutations', [
      {
        id: 'save',
        type: 'library-upsert',
        createdAt: 1,
        payload: { isbn13: '9780000000001', title: 'Book', status: 'SNOOZE' },
      },
      {
        id: 'status',
        type: 'library-status-update',
        createdAt: 2,
        payload: { isbn13: '9780000000002', status: 'READING' },
      },
      {
        id: 'recommend',
        type: 'library-recommendation-update',
        createdAt: 3,
        payload: { isbn13: '9780000000001', recommendation: 'BOOK' },
      },
    ]);
    expect(getOfflineMutations()).toEqual([
      expect.objectContaining({
        id: 'save',
        type: 'library-upsert',
        payload: { isbn13: '9780000000001', title: 'Book' },
      }),
      expect.objectContaining({ id: 'recommend' }),
    ]);
    expect(localStorage.get('offline-mutations')).toEqual(getOfflineMutations());
  });

  it('discards malformed and permanently invalid mutations without blocking later work', async () => {
    enqueueOfflineMutation({
      id: 'bad',
      type: 'library-upsert',
      payload: { isbn13: '9780000000001' },
    });
    enqueueOfflineMutation({
      id: 'valid',
      type: 'library-upsert',
      payload: { isbn13: '9780000000002' },
    });
    const attempted: string[] = [];

    const synced = await flushOfflineMutations(async (mutation) => {
      attempted.push(mutation.id);
      if (mutation.id === 'bad') throw new PermanentMutationError('invalid book');
    });

    expect(synced).toBe(1);
    expect(attempted).toEqual(['bad', 'valid']);
    expect(getOfflineMutations()).toEqual([]);
  });
});
