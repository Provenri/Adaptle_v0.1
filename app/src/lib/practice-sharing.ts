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
  tmdbId?: number
): string {
  const params = new URLSearchParams({ isbn: isbn13 });
  if (title.trim()) params.set('title', title.trim());
  if (author.trim()) params.set('author', author.trim());
  if (tmdbId) params.set('tmdbId', String(tmdbId));
  return `${WEB_APP_URL}/practice?${params.toString()}`;
}

export function practiceDeepLink(
  isbn13: string,
  title: string,
  author: string,
  tmdbId?: number
): string {
  const webUrl = new URL(practiceWebUrl(isbn13, title, author, tmdbId));
  return `${APP_SCHEME}://practice${webUrl.search}`;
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
  const url = practiceWebUrl(input.isbn13, input.title, input.author, input.tmdbId);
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
  await Share.share({
    message,
    title: `Play ${input.title} in Adaptle`,
    url: practiceWebUrl(input.isbn13, input.title, input.author, input.tmdbId),
  });
}
