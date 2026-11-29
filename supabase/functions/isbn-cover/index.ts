import { corsHeaders, errorResponse, jsonResponse } from '../_shared/http.ts';

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const NEGATIVE_CACHE_MS = 7 * 24 * 60 * 60 * 1000;

type CoverAsset = {
  isbn13: string;
  status: 'pending' | 'pending_review' | 'ready' | 'failed' | 'blocked';
  object_path: string | null;
  object_path_150: string | null;
  object_path_300: string | null;
  content_type: string | null;
  last_checked_at: string;
  expires_at: string | null;
  source_isbn13: string | null;
  byte_size_150: number | null;
  byte_size_300: number | null;
};

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405);

  try {
    if (!(await authenticateUser(request))) {
      return errorResponse('A signed-in session is required', 401);
    }

    const payload = await request.json();
    const isbn13 = normalizeIsbn13(payload?.isbn13);
    if (!isbn13) return errorResponse('isbn13 must be a valid ISBN-13', 400);

    const service = serviceConfiguration();
    const variant = payload?.size === 300 ? 300 : 150;
    const requestedProvider = payload?.provider === 'google_books' ? 'google_books' : 'auto';
    const existing = await readCoverAsset(isbn13, service);
    if (existing?.status === 'pending_review') {
      return jsonResponse({ coverUrl: null, coverStatus: 'pending_review' });
    }
    if (existing?.status === 'blocked') {
      return jsonResponse({ coverUrl: null, coverStatus: 'blocked' });
    }
    if (
      existing?.status === 'ready' &&
      ((variant === 150 && isLikelyPlaceholderSize(existing.byte_size_150)) ||
        (variant === 300 && isLikelyPlaceholderSize(existing.byte_size_300)))
    ) {
      await writeCoverAsset(
        isbn13,
        { status: 'failed', last_checked_at: new Date().toISOString() },
        service,
      );
      return jsonResponse({ coverUrl: null, coverStatus: 'pending_review' });
    }
    if (
      existing?.status === 'ready' &&
      existing.object_path &&
      (!existing.expires_at || Date.parse(existing.expires_at) > Date.now())
    ) {
      if ((variant === 150 ? existing.object_path_150 : existing.object_path_300)) {
        return jsonResponse({ coverUrl: await signedCoverUrl(existing, variant, service) });
      }
      const variants = await createVariants(existing.object_path, isbn13, service);
      await writeVariantPaths(isbn13, variants, service);
      const migrated = {
        ...existing,
        object_path_150: variants.small.path,
        object_path_300: variants.large.path,
      };
      return jsonResponse({ coverUrl: await signedCoverUrl(migrated, variant, service) });
    }
    if (
      existing?.status === 'failed' &&
      Date.now() - Date.parse(existing.last_checked_at) < NEGATIVE_CACHE_MS
    ) {
      return jsonResponse({ coverUrl: null, coverStatus: 'pending_review' });
    }

    const sourceIsbn13 = existing?.source_isbn13 ?? isbn13;
    const isbnDbUrl = requestedProvider === 'google_books'
      ? null
      : await fetchIsbnDbCover(sourceIsbn13, service.apiKey);
    const googleUrl = await fetchGoogleBooksCover(sourceIsbn13, service.googleBooksApiKey);
    const candidate = isbnDbUrl ? { provider: 'isbndb', url: isbnDbUrl } : {
      provider: 'google_books',
      url: googleUrl,
    };
    let imageUrl = candidate.url;
    if (!imageUrl) {
      await writeCoverAsset(
        isbn13,
        { status: 'failed', last_checked_at: new Date().toISOString() },
        service,
      );
      return jsonResponse({ coverUrl: null, coverStatus: 'pending_review' });
    }

    let image = await downloadValidatedImage(imageUrl);
    if (candidate.provider === 'isbndb' && isKnownPlaceholderImage(image.bytes.byteLength)) {
      imageUrl = await fetchGoogleBooksCover(sourceIsbn13, service.googleBooksApiKey);
      if (!imageUrl) {
        await writeCoverAsset(
          isbn13,
          {
            status: 'failed',
            last_checked_at: new Date().toISOString(),
            blocked_reason: 'ISBNdb returned its generic no-cover placeholder',
          },
          service,
        );
        return jsonResponse({ coverUrl: null });
      }
      candidate.provider = 'google_books';
      image = await downloadValidatedImage(imageUrl);
    }
    const extension = image.contentType === 'image/png'
      ? 'png'
      : image.contentType === 'image/webp'
      ? 'webp'
      : 'jpg';
    const objectPath = `${isbn13}.${extension}`;
    await uploadCover(objectPath, image, service);
    const variants = await createVariants(objectPath, isbn13, service);
    const asset: CoverAsset = {
      isbn13,
      status: 'pending_review',
      source_isbn13: sourceIsbn13,
      object_path: objectPath,
      object_path_150: variants.small.path,
      object_path_300: variants.large.path,
      content_type: image.contentType,
      last_checked_at: new Date().toISOString(),
      expires_at: null,
      byte_size_150: variants.small.bytes,
      byte_size_300: variants.large.bytes,
    };
    await writeCoverAsset(
      isbn13,
      {
        status: 'pending_review',
        provider: candidate.provider,
        source_isbn13: sourceIsbn13,
        source_url: imageUrl,
        object_path: objectPath,
        object_path_150: variants.small.path,
        object_path_300: variants.large.path,
        byte_size_150: variants.small.bytes,
        byte_size_300: variants.large.bytes,
        content_type: image.contentType,
        byte_size: image.bytes.byteLength,
        fetched_at: asset.last_checked_at,
        expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        last_checked_at: asset.last_checked_at,
      },
      service,
    );
    return jsonResponse({ coverUrl: null });
  } catch (error) {
    console.error('ISBNdb cover lookup failed', error);
    return errorResponse('Cover could not be loaded', 502);
  }
});

async function createVariants(
  originalPath: string,
  isbn13: string,
  service: ReturnType<typeof serviceConfiguration>,
): Promise<{
  small: { path: string; bytes: number };
  large: { path: string; bytes: number };
}> {
  const [small, large] = await Promise.all([
    renderVariant(originalPath, isbn13, 150, service),
    renderVariant(originalPath, isbn13, 300, service),
  ]);
  return { small, large };
}

async function renderVariant(
  originalPath: string,
  isbn13: string,
  width: 150 | 300,
  service: ReturnType<typeof serviceConfiguration>,
): Promise<{ path: string; bytes: number }> {
  const url = new URL(
    `${service.supabaseUrl}/storage/v1/render/image/authenticated/book-covers/${originalPath}`,
  );
  url.searchParams.set('width', String(width));
  url.searchParams.set('resize', 'contain');
  url.searchParams.set('quality', '76');
  const response = await fetch(url, {
    headers: {
      ...serviceHeaders(service),
      Accept: 'image/webp',
    },
  });
  if (!response.ok) throw new Error(`Cover transformation failed: ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > 500_000) {
    throw new Error('Transformed cover image is invalid or too large');
  }
  const path = `${isbn13}_${width}.webp`;
  await uploadCover(path, { bytes, contentType: 'image/webp' }, service);
  return { path, bytes: bytes.byteLength };
}

async function writeVariantPaths(
  isbn13: string,
  variants: Awaited<ReturnType<typeof createVariants>>,
  service: ReturnType<typeof serviceConfiguration>,
): Promise<void> {
  await writeCoverAsset(
    isbn13,
    {
      object_path_150: variants.small.path,
      object_path_300: variants.large.path,
      byte_size_150: variants.small.bytes,
      byte_size_300: variants.large.bytes,
    },
    service,
  );
}

async function authenticateUser(request: Request): Promise<string | null> {
  const service = serviceConfiguration();
  const bearer = request.headers.get('Authorization');
  if (!bearer) return null;
  if (bearer === `Bearer ${service.serviceKey}`) return 'service';
  const response = await fetch(`${service.supabaseUrl}/auth/v1/user`, {
    headers: { apikey: service.serviceKey, Authorization: bearer },
  });
  if (!response.ok) return null;
  const user = await response.json();
  return typeof user?.id === 'string' ? user.id : null;
}

async function fetchIsbnDbCover(
  isbn13: string,
  apiKey: string,
): Promise<string | null> {
  const response = await fetch(`https://api2.isbndb.com/book/${isbn13}`, {
    headers: { Authorization: apiKey, Accept: 'application/json' },
  });
  if (response.status === 404) return null;
  if (response.status === 429) {
    throw new Error(
      `ISBNdb rate limited; retry in ${response.headers.get('ratelimit') ?? 'later'}`,
    );
  }

  if (!response.ok) throw new Error(`ISBNdb lookup failed: ${response.status}`);
  const payload = await response.json();
  const image = payload?.book?.image;
  return typeof image === 'string' && /^https:\/\//i.test(image) ? image : null;
}

async function fetchGoogleBooksCover(
  isbn13: string,
  apiKey: string | null,
): Promise<string | null> {
  if (!apiKey) return null;
  const response = await fetch(
    `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn13}&maxResults=1&key=${
      encodeURIComponent(apiKey)
    }`,
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) throw new Error(`Google Books cover lookup failed: ${response.status}`);
  const payload = await response.json();
  const links = payload?.items?.[0]?.volumeInfo?.imageLinks;
  const url = links?.thumbnail ?? links?.smallThumbnail;
  if (typeof url !== 'string') return null;
  return url.replace(/^http:\/\//, 'https://');
}

async function downloadValidatedImage(url: string): Promise<{
  bytes: Uint8Array;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
}> {
  const response = await fetch(url, {
    headers: { Accept: 'image/jpeg,image/png,image/webp' },
    redirect: 'follow',
  });
  if (!response.ok) throw new Error(`Cover download failed: ${response.status}`);
  const contentType = response.headers.get('content-type')?.split(';')[0].toLowerCase();
  if (contentType !== 'image/jpeg' && contentType !== 'image/png' && contentType !== 'image/webp') {
    throw new Error('Cover response is not a supported image');
  }
  const declaredLength = Number(response.headers.get('content-length') ?? 0);
  if (declaredLength > MAX_IMAGE_BYTES) throw new Error('Cover image is too large');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new Error('Cover image is empty or too large');
  }
  return { bytes, contentType };
}

async function readCoverAsset(
  isbn13: string,
  service: ReturnType<typeof serviceConfiguration>,
): Promise<CoverAsset | null> {
  const response = await fetch(
    `${service.supabaseUrl}/rest/v1/book_cover_assets?isbn13=eq.${isbn13}&select=isbn13,status,source_isbn13,object_path,object_path_150,object_path_300,content_type,last_checked_at,expires_at,byte_size_150,byte_size_300`,
    { headers: serviceHeaders(service) },
  );
  if (!response.ok) throw new Error(`Cover lookup failed: ${response.status}`);
  const rows = await response.json();
  return rows[0] ?? null;
}

async function writeCoverAsset(
  isbn13: string,
  patch: Record<string, unknown>,
  service: ReturnType<typeof serviceConfiguration>,
): Promise<void> {
  const response = await fetch(
    `${service.supabaseUrl}/rest/v1/book_cover_assets?on_conflict=isbn13`,
    {
      method: 'POST',
      headers: {
        ...serviceHeaders(service),
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({ isbn13, ...patch, updated_at: new Date().toISOString() }),
    },
  );
  if (!response.ok) throw new Error(`Cover metadata update failed: ${response.status}`);
}

async function uploadCover(
  objectPath: string,
  image: Awaited<ReturnType<typeof downloadValidatedImage>>,
  service: ReturnType<typeof serviceConfiguration>,
): Promise<void> {
  const response = await fetch(
    `${service.supabaseUrl}/storage/v1/object/book-covers/${objectPath}`,
    {
      method: 'POST',
      headers: {
        ...serviceHeaders(service),
        'Content-Type': image.contentType,
        'x-upsert': 'true',
        'Cache-Control': 'public, max-age=604800',
      },
      body: new Blob([new Uint8Array(image.bytes)], { type: image.contentType }),
    },
  );
  if (!response.ok) throw new Error(`Cover upload failed: ${response.status}`);
}

async function signedCoverUrl(
  asset: CoverAsset,
  variant: 150 | 300,
  service: ReturnType<typeof serviceConfiguration>,
): Promise<string> {
  const objectPath = variant === 300 ? asset.object_path_300 : asset.object_path_150;
  if (!objectPath) return '';
  const response = await fetch(
    `${service.supabaseUrl}/storage/v1/object/sign/book-covers/${objectPath}`,
    {
      method: 'POST',
      headers: serviceHeaders(service),
      body: JSON.stringify({ expiresIn: 3600 }),
    },
  );
  if (!response.ok) throw new Error(`Cover signing failed: ${response.status}`);
  const result = await response.json();
  if (typeof result.signedURL !== 'string') throw new Error('Cover signing returned no URL');
  return `${service.supabaseUrl}/storage/v1${result.signedURL}`;
}

function serviceConfiguration() {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const apiKey = Deno.env.get('ISBNDB_API_KEY');
  const googleBooksApiKey = Deno.env.get('GOOGLE_BOOKS_API_KEY') ?? null;
  if (!supabaseUrl || !serviceKey || !apiKey) {
    throw new Error('ISBN cover configuration is missing');
  }
  return {
    supabaseUrl: supabaseUrl.replace(/\/$/, ''),
    serviceKey,
    apiKey,
    googleBooksApiKey,
  };
}

function serviceHeaders(service: ReturnType<typeof serviceConfiguration>) {
  return {
    apikey: service.serviceKey,
    Authorization: `Bearer ${service.serviceKey}`,
    'Content-Type': 'application/json',
  };
}

function normalizeIsbn13(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.replace(/[^0-9]/g, '');
  return /^\d{13}$/.test(normalized) ? normalized : null;
}

function isLikelyPlaceholderSize(bytes: number | null): boolean {
  return bytes !== null && bytes > 0 && bytes < 2_000;
}

function isKnownPlaceholderImage(bytes: number): boolean {
  return bytes === 8_841 || bytes === 3_531;
}
