const mockStorage = new Map<string, unknown>();

jest.mock('@/lib/local-storage', () => ({
  localStorage: {
    get: jest.fn((key: string) => mockStorage.get(key)),
    set: jest.fn((key: string, value: unknown) => mockStorage.set(key, value)),
  },
}));

const mockRpc = jest.fn(async () => ({ error: null }));
jest.mock('@/lib/supabase', () => ({
  getSupabaseClient: () => ({ rpc: mockRpc }),
  initializeAnonymousSession: jest.fn(async () => undefined),
}));

jest.mock('expo-constants', () => ({
  expoConfig: { version: '1.2.3' },
  nativeAppVersion: null,
}));

import { trackAppEvent } from '@/lib/analytics';

describe('app analytics', () => {
  beforeEach(() => {
    mockStorage.clear();
    mockRpc.mockClear();
  });

  it('queues and sends privacy-safe event properties', async () => {
    trackAppEvent('wall_thread_opened', { isbn13: '9780143107446' });

    await Promise.resolve();
    await Promise.resolve();

    expect(mockRpc).toHaveBeenCalledWith(
      'track_app_event',
      expect.objectContaining({
        p_event_name: 'wall_thread_opened',
        p_properties: { isbn13: '9780143107446' },
        p_app_version: '1.2.3',
      })
    );
  });
});
