import { Platform, Share } from 'react-native';
import Constants from 'expo-constants';

const WEB_APP_URL = 'https://adaptle.app';
const configuredScheme = Constants.expoConfig?.scheme;
const APP_SCHEME = (
  Array.isArray(configuredScheme) ? configuredScheme[0] : configuredScheme
) ?? 'adaptle';
const PLAY_ANDROID_PACKAGE = 'com.provenri.adaptle';
const ANDROID_STORE_URL = `https://play.google.com/store/apps/details?id=${PLAY_ANDROID_PACKAGE}`;

export function normalizeIsbn13(value: string): string | null {
  const digits = value.replace(/[^0-9]/g, '');
  return /^\d{13}$/.test(digits) ? digits : null;
}

export function practiceWebUrl(
  isbn13: string,
  title: string,
  author: string,
  tmdbId?: number,
  appVariant?: 'development' | 'preview'
): string {
  const params = new URLSearchParams({ isbn: isbn13 });
  if (title.trim()) params.set('title', title.trim());
  if (author.trim()) params.set('author', author.trim());
  if (tmdbId) params.set('tmdbId', String(tmdbId));
  if (appVariant) params.set('app', appVariant);
  return `${WEB_APP_URL}/practice?${params.toString()}`;
}

export function practiceDeepLink(
  isbn13: string,
  title: string,
  author: string,
  tmdbId?: number,
  scheme = APP_SCHEME
): string {
  const webUrl = new URL(practiceWebUrl(isbn13, title, author, tmdbId));
  return `${scheme}://practice${webUrl.search}`;
}

export function shareablePracticeUrl(
  isbn13: string,
  title: string,
  author: string,
  tmdbId?: number,
  scheme = APP_SCHEME,
  supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL
): string {
  const appVariant =
    scheme === 'adaptle-dev'
      ? 'development'
      : scheme === 'adaptle-preview'
        ? 'preview'
        : undefined;
  if (!appVariant) return practiceWebUrl(isbn13, title, author, tmdbId);
  if (!supabaseUrl?.trim()) {
    throw new Error('Supabase is not configured for this practice link.');
  }
  const url = new URL(
    `/functions/v1/practice-link`,
    `${supabaseUrl.replace(/\/$/, '')}/`
  );
  url.searchParams.set('isbn', isbn13);
  if (title.trim()) url.searchParams.set('title', title.trim());
  if (author.trim()) url.searchParams.set('author', author.trim());
  if (tmdbId) url.searchParams.set('tmdbId', String(tmdbId));
  url.searchParams.set('app', appVariant);
  return url.toString();
}

export function fullAppDeepLink(): string {
  return `${APP_SCHEME}:///`;
}

export function appStoreFallbackUrl(): string | null {
  return Platform.OS === 'android' ? ANDROID_STORE_URL : null;
}

export function createPracticeShareText(input: {
  isbn13: string;
  title: string;
  author: string;
  movieTitle: string;
  tmdbId?: number;
}): string {
  const url = shareablePracticeUrl(input.isbn13, input.title, input.author, input.tmdbId);
  return [
    `Can you identify the one-line premise for ${input.title} by ${input.author}?`,
    `Its screen adaptation is ${input.movieTitle}.`,
    '',
    `Play the Adaptle challenge: ${url}`,
  ].join('\n');
}

export async function sharePracticeChallenge(input: {
  isbn13: string;
  title: string;
  author: string;
  movieTitle: string;
  tmdbId?: number;
}): Promise<void> {
  const message = createPracticeShareText(input);
  const url = shareablePracticeUrl(input.isbn13, input.title, input.author, input.tmdbId);
  await Share.share({
    message,
    title: `Play ${input.title} in Adaptle`,
    url,
  });
}
