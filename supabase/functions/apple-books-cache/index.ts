import { corsHeaders, errorResponse, jsonResponse } from '../_shared/http.ts';

const MONETIZATION_PARAMS = ['at', 'ct', 'mt', 'pt'];

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405);

  try {
    const user = await authenticateUser(request);
    if (!user) return errorResponse('A signed-in session is required', 401);
    const payload = await request.json();
    const isbn13 = normalizeIsbn13(payload?.isbn13);
    const country = normalizeCountry(payload?.country);
    if (!isbn13 || !country) return errorResponse('Invalid ISBN or country', 400);
    const available = payload?.available === true;

    let appleTrackId: number | null = null;
    let artworkUrl: string | null = null;
    let productUrl: string | null = null;
    let appleTitle: string | null = null;
    let appleAuthor: string | null = null;
    if (available) {
      appleTrackId = typeof payload?.appleTrackId === 'number' &&
          Number.isSafeInteger(payload.appleTrackId)
        ? payload.appleTrackId
        : null;
      artworkUrl = sanitizeAppleArtworkUrl(payload?.artworkUrl);
      productUrl = sanitizeAppleProductUrl(payload?.productUrl);
      appleTitle = normalizeText(payload?.appleTitle, 500);
      appleAuthor = normalizeText(payload?.appleAuthor, 300);
      if (!appleTrackId || !artworkUrl || !productUrl || !appleTitle || !appleAuthor) {
        return errorResponse('Invalid Apple Books listing', 400);
      }
    }

    const service = serviceConfiguration();
    const response = await fetch(`${service.supabaseUrl}/rest/v1/rpc/cache_apple_books_listing`, {
      method: 'POST',
      headers: serviceHeaders(service),
      body: JSON.stringify({
        p_isbn13: isbn13,
        p_country: country,
        p_available: available,
        p_apple_track_id: appleTrackId,
        p_apple_title: appleTitle,
        p_apple_author: appleAuthor,
        p_artwork_url: artworkUrl,
        p_product_url: productUrl,
      }),
    });
    if (!response.ok) {
      return errorResponse(`Unable to cache Apple Books listing: ${response.status}`, 502);
    }
    return jsonResponse({ cached: true });
  } catch (error) {
    console.error('Apple Books cache failed', error);
    return errorResponse('Apple Books listing could not be saved', 502);
  }
});

async function authenticateUser(request: Request): Promise<string | null> {
  const service = serviceConfiguration();
  const authorization = request.headers.get('Authorization');
  if (!authorization) return null;
  const response = await fetch(`${service.supabaseUrl}/auth/v1/user`, {
    headers: { apikey: service.serviceKey, Authorization: authorization },
  });
  if (!response.ok) return null;
  const user = await response.json();
  return typeof user?.id === 'string' ? user.id : null;
}

function sanitizeAppleArtworkUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.mzstatic.com')) return null;
    url.username = '';
    url.password = '';
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

function sanitizeAppleProductUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      (url.hostname !== 'books.apple.com' && url.hostname !== 'itunes.apple.com')
    ) {
      return null;
    }
    for (const parameter of MONETIZATION_PARAMS) url.searchParams.delete(parameter);
    url.searchParams.delete('uo');
    url.username = '';
    url.password = '';
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

function normalizeIsbn13(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const isbn13 = value.replace(/[^0-9]/g, '');
  return /^\d{13}$/.test(isbn13) ? isbn13 : null;
}

function normalizeCountry(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z]{2}$/.test(value) ? value.toUpperCase() : null;
}

function normalizeText(value: unknown, limit: number): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized ? normalized.slice(0, limit) : null;
}

function serviceConfiguration() {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) throw new Error('Apple Books cache configuration is missing');
  return { supabaseUrl: supabaseUrl.replace(/\/$/, ''), serviceKey };
}

function serviceHeaders(service: ReturnType<typeof serviceConfiguration>) {
  return {
    apikey: service.serviceKey,
    Authorization: `Bearer ${service.serviceKey}`,
    'Content-Type': 'application/json',
  };
}
