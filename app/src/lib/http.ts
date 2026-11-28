export class RequestTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Request timed out after ${timeoutMs} ms.`);
    this.name = 'RequestTimeoutError';
  }
}

export async function fetchJson(
  url: string,
  init: RequestInit = {},
  timeoutMs = 15_000
): Promise<{ response: Response; payload: unknown }> {
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  const signal = init.signal;
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort);
  const timeout = setTimeout(() => {
    if (!controller.signal.aborted) {
      timedOut = true;
      controller.abort();
    }
  }, timeoutMs);

  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    return { response, payload: await response.json() };
  } catch (error) {
    if (timedOut) throw new RequestTimeoutError(timeoutMs);
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}
