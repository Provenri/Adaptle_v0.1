import { localStorage } from './local-storage';
import { isRecommendation } from '@/data/library-data';

const QUEUE_KEY = 'offline-mutations';

export type OfflineMutation =
  | { id: string; type: 'library-upsert'; payload: Record<string, unknown>; createdAt: number }
  | { id: string; type: 'library-delete'; payload: Record<string, unknown>; createdAt: number }
  | { id: string; type: 'library-replace'; payload: Record<string, unknown>; createdAt: number }
  | {
      id: string;
      type: 'library-adaptation-update';
      payload: Record<string, unknown>;
      createdAt: number;
    }
  | {
      id: string;
      type: 'library-recommendation-update';
      payload: Record<string, unknown>;
      createdAt: number;
    }
  | {
      id: string;
      type: 'daily-score-upsert';
      payload: Record<string, unknown>;
      createdAt: number;
    }
  | {
      id: string;
      type: 'practice-score-upsert';
      payload: Record<string, unknown>;
      createdAt: number;
    };

export type OfflineMutationHandler = (mutation: OfflineMutation) => Promise<void>;

type LegacyStatusMutation = {
  id: string;
  type: 'library-status-update';
  payload: Record<string, unknown>;
  createdAt: number;
};

export class PermanentMutationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentMutationError';
  }
}

export function createSyncRunner(sync: () => Promise<void>): {
  request: () => void;
  stop: () => void;
} {
  let running = false;
  let requested = false;
  let stopped = false;

  const run = async () => {
    running = true;
    try {
      do {
        requested = false;
        await sync();
      } while (requested && !stopped);
    } catch (error) {
      console.warn('Unable to run queued sync.', error);
    } finally {
      running = false;
    }
  };

  return {
    request: () => {
      if (stopped) return;
      requested = true;
      if (!running) void run();
    },
    stop: () => {
      stopped = true;
      requested = false;
    },
  };
}

export function getOfflineMutations(): OfflineMutation[] {
  const stored = localStorage.get<(OfflineMutation | LegacyStatusMutation)[]>(QUEUE_KEY) ?? [];
  const migrated = stored.flatMap((mutation): OfflineMutation[] => {
    if (mutation.type === 'library-status-update') return [];
    if (mutation.type === 'library-upsert' && 'status' in mutation.payload) {
      const payload = { ...mutation.payload };
      delete payload.status;
      return [{ ...mutation, payload }];
    }
    return [mutation];
  });
  const valid = migrated.filter(isValidMutation);
  if (
    valid.length !== stored.length ||
    valid.some((mutation, index) => mutation !== stored[index])
  ) {
    localStorage.set(QUEUE_KEY, valid);
  }
  return valid;
}

export function enqueueOfflineMutation(
  mutation: Omit<OfflineMutation, 'id' | 'createdAt'> & {
    id?: string;
    createdAt?: number;
  }
): OfflineMutation {
  const queued = {
    ...mutation,
    id: mutation.id ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    createdAt: mutation.createdAt ?? Date.now(),
  } as OfflineMutation;
  const existing = getOfflineMutations();
  const queue = existing.filter(
    (mutation) =>
      mutationKey(mutation) !== mutationKey(queued) &&
      !(
        queued.type === 'library-delete' &&
        mutation.type === 'library-recommendation-update' &&
        mutation.payload.isbn13 === queued.payload.isbn13
      )
  );
  const recommendationIndex =
    queued.type === 'library-upsert'
      ? queue.findIndex(
          (entry) =>
            entry.type === 'library-recommendation-update' &&
            entry.payload.isbn13 === queued.payload.isbn13
        )
      : -1;
  if (recommendationIndex >= 0) queue.splice(recommendationIndex, 0, queued);
  else queue.push(queued);
  localStorage.set(QUEUE_KEY, queue);
  return queued;
}

export async function flushOfflineMutations(
  handler: OfflineMutationHandler,
  onRetry?: (error: unknown) => void
): Promise<number> {
  const queue = getOfflineMutations();
  let synced = 0;

  for (const mutation of queue) {
    const snapshot = JSON.stringify(mutation);
    if (
      !getOfflineMutations().some(
        (entry) => entry.id === mutation.id && JSON.stringify(entry) === snapshot
      )
    )
      continue;
    try {
      await handler(mutation);
      synced += 1;
    } catch (error) {
      if (error instanceof PermanentMutationError) {
        console.warn(`Discarding invalid offline mutation "${mutation.id}".`, error);
      } else {
        console.warn(`Offline mutation "${mutation.id}" will be retried.`, error);
        onRetry?.(error);
        break;
      }
    }
    const current = getOfflineMutations();
    localStorage.set(
      QUEUE_KEY,
      current.filter((entry) => entry.id !== mutation.id || JSON.stringify(entry) !== snapshot)
    );
  }

  return synced;
}

export function clearOfflineMutations(): void {
  localStorage.remove(QUEUE_KEY);
}

export function removeOfflineMutation(id: string): void {
  localStorage.set(
    QUEUE_KEY,
    getOfflineMutations().filter((mutation) => mutation.id !== id)
  );
}

function isValidMutation(mutation: OfflineMutation): boolean {
  if (!mutation || typeof mutation.id !== 'string' || typeof mutation.createdAt !== 'number') {
    return false;
  }
  if (
    ![
      'library-upsert',
      'library-delete',
      'library-recommendation-update',
      'library-replace',
      'library-adaptation-update',
      'daily-score-upsert',
      'practice-score-upsert',
    ].includes(mutation.type)
  ) {
    return false;
  }
  return (
    mutation.type === 'daily-score-upsert' ||
    mutation.type === 'practice-score-upsert' ||
    (typeof mutation.payload?.isbn13 === 'string' &&
      mutation.payload.isbn13.length === 13 &&
      (mutation.type !== 'library-replace' ||
        (typeof mutation.payload.oldIsbn13 === 'string' &&
          mutation.payload.oldIsbn13.length === 13 &&
          mutation.payload.oldIsbn13 !== mutation.payload.isbn13)) &&
      (mutation.type !== 'library-recommendation-update' ||
        mutation.payload.recommendation === null ||
        isRecommendation(mutation.payload.recommendation)))
  );
}

function mutationKey(mutation: OfflineMutation): string {
  if (mutation.type === 'daily-score-upsert') {
    return `score:${String(mutation.payload.puzzleDate ?? '')}`;
  }
  if (mutation.type === 'practice-score-upsert') {
    return `practice:${mutation.id}`;
  }
  if (mutation.type === 'library-recommendation-update') {
    return `recommendation:${String(mutation.payload.isbn13 ?? mutation.id)}`;
  }
  if (mutation.type === 'library-replace' || mutation.type === 'library-adaptation-update') {
    return `adaptation:${String(mutation.payload.oldIsbn13 ?? mutation.payload.isbn13)}`;
  }
  return `library:${String(mutation.payload.isbn13 ?? mutation.id)}`;
}
