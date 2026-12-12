import { fetchJson, RequestTimeoutError } from '@/lib/http';

describe('fetchJson', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('returns the response and parsed payload', async () => {
    globalThis.fetch = jest.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          headers: { 'Content-Type': 'application/json' },
          status: 200,
        })
    ) as typeof fetch;

    const result = await fetchJson('https://example.test/test');

    expect(result.response.ok).toBe(true);
    expect(result.payload).toEqual({ ok: true });
  });

  it('turns a timed-out abort into a RequestTimeoutError', async () => {
    globalThis.fetch = jest.fn(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        })
    ) as typeof fetch;

    await expect(fetchJson('https://example.test/slow', {}, 5)).rejects.toBeInstanceOf(
      RequestTimeoutError
    );
  });

  it('propagates caller cancellation without reporting a timeout', async () => {
    globalThis.fetch = jest.fn(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          if (init?.signal?.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
          }
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        })
    ) as typeof fetch;
    const controller = new AbortController();
    const result = fetchJson('https://example.test/slow', { signal: controller.signal });
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    await expect(
      fetchJson('https://example.test/slow', { signal: controller.signal })
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});
