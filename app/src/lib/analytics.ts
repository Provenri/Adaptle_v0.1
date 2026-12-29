import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { localStorage } from './local-storage';
import { getSupabaseClient, initializeAnonymousSession } from './supabase';

const SESSION_KEY = 'analytics-session-v1';
const QUEUE_KEY = 'analytics-event-queue-v1';
const MAX_QUEUE = 100;

type AnalyticsEvent = {
  eventId: string;
  sessionId: string;
  eventName: string;
  properties: Record<string, unknown>;
  appVersion: string | null;
  platform: string;
  occurredAt: string;
};

function createUuid(): string {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'));
  return [
    hex.slice(0, 4).join(''),
    hex.slice(4, 6).join(''),
    hex.slice(6, 8).join(''),
    hex.slice(8, 10).join(''),
    hex.slice(10, 16).join(''),
  ].join('-');
}

function getSessionId(): string {
  const existing = localStorage.get<string>(SESSION_KEY);
  if (existing) return existing;
  const created = createUuid();
  localStorage.set(SESSION_KEY, created);
  return created;
}

function getQueue(): AnalyticsEvent[] {
  const stored = localStorage.get<unknown[]>(QUEUE_KEY);
  if (!Array.isArray(stored)) return [];
  return stored.filter(
    (item): item is AnalyticsEvent =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as AnalyticsEvent).eventId === 'string' &&
      typeof (item as AnalyticsEvent).sessionId === 'string' &&
      typeof (item as AnalyticsEvent).eventName === 'string'
  );
}

function setQueue(queue: AnalyticsEvent[]): void {
  localStorage.set(QUEUE_KEY, queue.slice(-MAX_QUEUE));
}

async function flushAnalyticsQueue(): Promise<void> {
  const queue = getQueue();
  if (queue.length === 0) return;
  const supabase = getSupabaseClient();
  if (!supabase) return;

  await initializeAnonymousSession();
  for (const event of queue) {
    const { error } = await supabase.rpc('track_app_event', {
      p_event_id: event.eventId,
      p_session_id: event.sessionId,
      p_event_name: event.eventName,
      p_properties: event.properties,
      p_app_version: event.appVersion,
      p_platform: event.platform,
      p_occurred_at: event.occurredAt,
    });
    if (error) throw error;
    setQueue(getQueue().filter((queued) => queued.eventId !== event.eventId));
  }
}

export function trackAppEvent(
  eventName: string,
  properties: Record<string, unknown> = {}
): void {
  const event: AnalyticsEvent = {
    eventId: createUuid(),
    sessionId: getSessionId(),
    eventName,
    properties,
    appVersion: Constants.expoConfig?.version ?? Constants.nativeAppVersion ?? null,
    platform: Platform.OS,
    occurredAt: new Date().toISOString(),
  };
  setQueue([...getQueue(), event]);
  void flushAnalyticsQueue().catch((error) =>
    console.warn('Unable to sync analytics event.', error)
  );
}
