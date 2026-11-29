import { corsHeaders, errorResponse, jsonResponse } from '../_shared/http.ts';

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405);

  try {
    if (request.headers.get('Authorization') !== `Bearer ${serviceKey()}`) {
      return errorResponse('Forbidden', 403);
    }
    const payload = await request.json();
    const action = payload?.action;
    if (action === 'approve') {
      const isbn13 = normalizeIsbn13(payload?.isbn13);
      if (!isbn13) return errorResponse('isbn13 must be a valid ISBN-13', 400);
      await rpc('approve_book_cover', {
        p_isbn13: isbn13,
        p_reviewer: typeof payload.reviewer === 'string' ? payload.reviewer.slice(0, 100) : 'admin',
      });
      return jsonResponse({ approved: true, isbn13 });
    }
    if (action === 'block') {
      const isbn13 = normalizeIsbn13(payload?.isbn13);
      if (!isbn13) return errorResponse('isbn13 must be a valid ISBN-13', 400);
      await cleanupCoverObjects(isbn13);
      await rpc('mark_book_cover_blocked', {
        p_isbn13: isbn13,
        p_reason: typeof payload.reason === 'string' ? payload.reason.slice(0, 500) : 'Blocked',
      });
      return jsonResponse({ blocked: true, isbn13 });
    }
    if (action === 'cleanup') {
      const assets = await rpc<CleanupAsset[]>('pending_book_cover_cleanup');
      for (const asset of assets) {
        await deleteObjects(
          [asset.object_path, asset.object_path_150, asset.object_path_300].filter(
            (path): path is string => typeof path === 'string',
          ),
        );
        await rpc('remove_book_cover_metadata', { p_isbn13: asset.isbn13 });
      }
      return jsonResponse({ cleaned: assets.length });
    }
    return errorResponse('action must be approve, block, or cleanup', 400);
  } catch (error) {
    console.error('Cover administration failed', error);
    return errorResponse('Cover administration failed', 502);
  }
});

type CleanupAsset = {
  isbn13: string;
  object_path: string | null;
  object_path_150: string | null;
  object_path_300: string | null;
};

async function cleanupCoverObjects(isbn13: string): Promise<void> {
  const response = await fetch(
    `${supabaseUrl()}/rest/v1/book_cover_assets?isbn13=eq.${isbn13}&select=object_path,object_path_150,object_path_300`,
    { headers: serviceHeaders() },
  );
  if (!response.ok) throw new Error(`Cover lookup failed: ${response.status}`);
  const [asset] = await response.json();
  if (!asset) return;
  await deleteObjects(
    [asset.object_path, asset.object_path_150, asset.object_path_300].filter(
      (path): path is string => typeof path === 'string',
    ),
  );
}

async function deleteObjects(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const response = await fetch(`${supabaseUrl()}/storage/v1/object/book-covers`, {
    method: 'DELETE',
    headers: serviceHeaders(),
    body: JSON.stringify({ prefixes: paths }),
  });
  if (!response.ok) throw new Error(`Cover deletion failed: ${response.status}`);
}

async function rpc<T = unknown>(name: string, body: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch(`${supabaseUrl()}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: serviceHeaders(),
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`RPC ${name} failed: ${response.status}`);
  return await response.json() as T;
}

function serviceHeaders() {
  return {
    apikey: serviceKey(),
    Authorization: `Bearer ${serviceKey()}`,
    'Content-Type': 'application/json',
  };
}

function supabaseUrl() {
  const value = Deno.env.get('SUPABASE_URL');
  if (!value) throw new Error('SUPABASE_URL is missing');
  return value.replace(/\/$/, '');
}

function serviceKey() {
  const value = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!value) throw new Error('SUPABASE_SERVICE_ROLE_KEY is missing');
  return value;
}

function normalizeIsbn13(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.replace(/[^0-9]/g, '');
  return /^\d{13}$/.test(normalized) ? normalized : null;
}
