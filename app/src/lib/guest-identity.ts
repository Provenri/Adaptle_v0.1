import { localStorage } from './local-storage';
import { getSupabaseClient, initializeAnonymousSession } from './supabase';

const GUEST_ALIAS_KEY = 'guest-alias-v1';
const GUEST_ALIAS_PREFIX = [
  'Atticus',
  'Bennett',
  'Darcy',
  'Dorian',
  'Hermione',
  'Jane',
  'Katniss',
  'Marple',
  'Poe',
  'Watson',
  'Wendy',
] as const;

export type GuestIdentity = {
  alias: string;
  userId: string;
};

export async function getGuestIdentity(): Promise<GuestIdentity | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  await initializeAnonymousSession();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error) throw error;
  if (!user) return null;

  const alias = localStorage.get<string>(GUEST_ALIAS_KEY) ?? createGuestAlias();
  localStorage.set(GUEST_ALIAS_KEY, alias);
  return { alias, userId: user.id };
}

export function createGuestAlias(random = Math.random): string {
  const prefix = GUEST_ALIAS_PREFIX[Math.floor(random() * GUEST_ALIAS_PREFIX.length)];
  const suffix = Math.floor(random() * 900 + 100);
  return `${prefix} ${suffix}`;
}
