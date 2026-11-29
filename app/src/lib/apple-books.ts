import { fetchJson } from './http';
import { getSupabaseClient, initializeAnonymousSession } from './supabase';

export type AppleBooksListing = {
  isbn13: string;
  country: string;
  appleTrackId: number | null;
  appleTitle: string | null;
  appleAuthor: string | null;
  artworkUrl: string | null;
  productUrl: string | null;
  available: boolean;
  expiresAt: string;
};

const requestTimes = new Set<string>();

export function defaultAppleCountry(): string {
  const locale = Intl.DateTimeFormat().resolvedOptions().locale;
  const region = locale.match(/-([A-Z]{2})\b/)?.[1];
  return region === 'US' ? 'US' : 'DE';
}

export function normalizeAppleQuery(value: string): string {
  return value.normalize('NFKD').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}

export function appleResultMatchesBook(
  title: string,
  author: string,
  appleTitle: string,
  appleAuthor: string
): boolean {
  const normalize = (value: string) =>
    normalizeAppleQuery(value).replace(/[^a-z0-9 ]/g, '').replace(/^the /, '');
  const wantedTitle = normalize(title);
  const wantedAuthor = normalize(author);
  const resultTitle = normalize(appleTitle);
  const resultAuthor = normalize(appleAuthor);
  return (
    (wantedTitle === resultTitle ||
      resultTitle.includes(wantedTitle) ||
      wantedTitle.includes(resultTitle)) &&
    (wantedAuthor === resultAuthor ||
      resultAuthor.includes(wantedAuthor) ||
      wantedAuthor.includes(resultAuthor))
  );
}

export async function fetchCachedAppleBooks(
  isbn13: string,
  country: string
): Promise<AppleBooksListing | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  await initializeAnonymousSession();
  const { data, error } = await supabase
    .from('apple_books_cache')
    .select(
      'isbn13,country,apple_track_id,apple_title,apple_author,artwork_url,product_url,available,expires_at'
    )
    .eq('isbn13', isbn13)
    .eq('country', country)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  if (Date.parse(data.expires_at) <= Date.now()) return null;
  return {
    isbn13: data.isbn13,
    country: data.country,
    appleTrackId: data.apple_track_id,
    appleTitle: data.apple_title,
    appleAuthor: data.apple_author,
    artworkUrl: data.artwork_url,
    productUrl: data.product_url,
    available: data.available,
    expiresAt: data.expires_at,
  };
}

export function neutralAppleUrl(url: string): string {
  const parsed = new URL(url);
  for (const parameter of ['at', 'ct', 'mt', 'pt', 'uo']) {
    parsed.searchParams.delete(parameter);
  }
  parsed.hash = '';
  return parsed.toString();
}

export async function lookupAppleBooksOnDevice(input: {
  isbn13: string;
  title: string;
  author: string;
  country: string;
  signal?: AbortSignal;
}): Promise<AppleBooksListing> {
  const requestKey = `${input.isbn13}:${input.country}`;
  if (requestTimes.has(requestKey)) {
    const cached = await fetchCachedAppleBooks(input.isbn13, input.country);
    if (cached) return cached;
    throw new Error('Apple Books lookup is already in progress.');
  }
  requestTimes.add(requestKey);
  try {
    const { response, payload } = await fetchJson(
      `https://itunes.apple.com/lookup?isbn=${encodeURIComponent(input.isbn13)}&country=${input.country}&entity=ebook`,
      { signal: input.signal },
      12_000
    );
    if (!response.ok) throw new Error(`Apple Books lookup failed: ${response.status}`);
    const results = (payload as {
      results?: {
        kind?: string;
        trackId?: number;
        trackName?: string;
        artistName?: string;
        artworkUrl100?: string;
        trackViewUrl?: string;
      }[];
    }).results;
    const match = results?.find(
      (result) =>
        result.kind === 'ebook' &&
        typeof result.trackId === 'number' &&
        typeof result.trackName === 'string' &&
        typeof result.artistName === 'string' &&
        typeof result.artworkUrl100 === 'string' &&
        typeof result.trackViewUrl === 'string' &&
        appleResultMatchesBook(input.title, input.author, result.trackName, result.artistName)
    );
    if (!match) return cacheAppleBooksLookup(input, false);
    return cacheAppleBooksLookup(input, true, {
      appleTrackId: match.trackId!,
      appleTitle: match.trackName!,
      appleAuthor: match.artistName!,
      artworkUrl: match.artworkUrl100!,
      productUrl: match.trackViewUrl!,
    });
  } finally {
    requestTimes.delete(requestKey);
  }
}

async function cacheAppleBooksLookup(
  input: { isbn13: string; country: string },
  available: boolean,
  listing?: Omit<AppleBooksListing, 'isbn13' | 'country' | 'available' | 'expiresAt'>
): Promise<AppleBooksListing> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Apple Books cache is unavailable');
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('A signed-in session is required to cache Apple Books');
  const baseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  if (!baseUrl) throw new Error('Supabase URL is not configured');
  const { response, payload } = await fetchJson(
    `${baseUrl}/functions/v1/apple-books-cache`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...input, available, ...listing }),
    }
  );
  if (!response.ok) {
    const message =
      typeof (payload as { error?: unknown })?.error === 'string'
        ? (payload as { error: string }).error
        : 'Apple Books result could not be cached';
    throw new Error(message);
  }
  const cached = await fetchCachedAppleBooks(input.isbn13, input.country);
  if (!cached) throw new Error('Apple Books cache did not persist the lookup');
  return cached;
}
