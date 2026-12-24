import { localStorage } from './local-storage';

const FLOATING_GUIDE_ENABLED_KEY = 'floating-user-guide-enabled-v1';
const listeners = new Set<() => void>();

export function isFloatingGuideEnabled(): boolean {
  return localStorage.get<boolean>(FLOATING_GUIDE_ENABLED_KEY) ?? true;
}

export function setFloatingGuideEnabled(enabled: boolean): void {
  localStorage.set(FLOATING_GUIDE_ENABLED_KEY, enabled);
  for (const listener of listeners) listener();
}

export function subscribeFloatingGuideEnabled(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
