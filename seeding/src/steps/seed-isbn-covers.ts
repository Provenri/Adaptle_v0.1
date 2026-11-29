import { optionalEnv, requireEnv } from '../lib/env.js';
import { writeCheckpoint } from '../lib/checkpoint.js';

type SeedCandidate = {
  isbn13: string;
  book_title: string;
};

type SeedResult = {
  isbn13: string;
  title: string;
  status: 'pending-review' | 'fallback' | 'failed';
};

export async function seedIsbnCovers(options: {
  limit: number;
  apply: boolean;
  refreshExisting?: boolean;
}): Promise<void> {
  const baseUrl = requireEnv('SUPABASE_URL').replace(/\/$/, '');
  const serviceKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY');
  const maxPerRun = Math.min(options.limit, 100);
  const delayMs = Number(optionalEnv('COVER_SEED_DELAY_MS', '1100'));
  const candidates = await loadCandidates(baseUrl, serviceKey, maxPerRun, options.refreshExisting);
  const checkpointPath = writeCheckpoint(
    'isbn-cover-seed-plan',
    candidates.map((candidate) => ({
      isbn13: candidate.isbn13,
      title: candidate.book_title,
    }))
  );
  if (!options.apply) {
    console.log(`Dry run: ${candidates.length} candidates; checkpoint: ${checkpointPath}`);
    return;
  }

  const session = await createSeedSession(baseUrl, serviceKey);
  const results: SeedResult[] = [];
  try {
    for (const candidate of candidates) {
      if (options.refreshExisting) {
        const reset = await fetch(
          `${baseUrl}/rest/v1/book_cover_assets?isbn13=eq.${candidate.isbn13}`,
          {
            method: 'PATCH',
            headers: { ...serviceHeaders(serviceKey), Prefer: 'return=minimal' },
            body: JSON.stringify({
              status: 'failed',
              last_checked_at: '2000-01-01T00:00:00.000Z',
              source_url: null,
              blocked_reason: null,
            }),
          }
        );
        if (!reset.ok) {
          console.warn(`Cover reset failed for ${candidate.isbn13}: ${reset.status}`);
          continue;
        }
      }
      const response = await fetch(`${baseUrl}/functions/v1/isbn-cover`, {
        method: 'POST',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${session.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          isbn13: candidate.isbn13,
          size: 150,
          provider: options.refreshExisting ? 'google_books' : 'auto',
        }),
      });
      if (!response.ok) {
        results.push({
          isbn13: candidate.isbn13,
          title: candidate.book_title,
          status: 'failed',
        });
        console.warn(`Cover seed failed for ${candidate.isbn13}: ${response.status}`);
      } else {
        const payload = (await response.json()) as {
          coverUrl?: string | null;
          coverStatus?: string;
        };
        results.push({
          isbn13: candidate.isbn13,
          title: candidate.book_title,
          status: payload.coverStatus === 'pending_review' ? 'pending-review' : 'fallback',
        });
        console.log(
          `${candidate.isbn13}: ${payload.coverStatus === 'pending_review' ? 'pending-review' : 'fallback'}`
        );
      }

      function serviceHeaders(key: string) {
        return { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  } finally {
    await deleteSeedSession(baseUrl, serviceKey, session.userId);
  }

  async function createSeedSession(
    baseUrl: string,
    serviceKey: string
  ): Promise<{ accessToken: string; userId: string }> {
    const response = await fetch(`${baseUrl}/auth/v1/signup`, {
      method: 'POST',
      headers: { apikey: serviceKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: { cover_seed: true } }),
    });
    const payload = (await response.json()) as {
      access_token?: unknown;
      user?: { id?: unknown };
    };
    if (
      !response.ok ||
      typeof payload?.access_token !== 'string' ||
      typeof payload?.user?.id !== 'string'
    ) {
      throw new Error(`Cover seed auth failed: ${response.status}`);
    }
    return { accessToken: payload.access_token, userId: payload.user.id };
  }

  async function deleteSeedSession(
    baseUrl: string,
    serviceKey: string,
    userId: string
  ): Promise<void> {
    const response = await fetch(`${baseUrl}/auth/v1/admin/users/${userId}`, {
      method: 'DELETE',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
    });
    if (!response.ok) {
      console.warn(`Unable to delete temporary cover seed user: ${response.status}`);
    }
  }
  const resultPath = writeCheckpoint('isbn-cover-seed-results', results);
  console.log(
    `Processed ${results.length} covers; pending review ${results.filter((item) => item.status === 'pending-review').length}; checkpoint: ${resultPath}`
  );
}

async function loadCandidates(
  baseUrl: string,
  serviceKey: string,
  limit: number,
  refreshExisting = false
): Promise<SeedCandidate[]> {
  const endpoint = new URL(`${baseUrl}/rest/v1/catalog_items`);
  endpoint.searchParams.set('select', 'isbn13,book_title,scheduled_date');
  endpoint.searchParams.set('or', '(scheduled_date.is.null,scheduled_date.lte.now())');
  endpoint.searchParams.set('order', 'scheduled_date.desc.nullslast,isbn13.asc');
  endpoint.searchParams.set('limit', String(limit * 3));
  const response = await fetch(endpoint, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
  });
  if (!response.ok) throw new Error(`Candidate lookup failed: ${response.status}`);
  const candidates = await response.json() as SeedCandidate[];
  const assetsResponse = await fetch(
    `${baseUrl}/rest/v1/book_cover_assets?select=isbn13,status&status=not.in.(ready,blocked)&limit=${limit}`,
    { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
  );
  const assets = assetsResponse.ok
    ? await assetsResponse.json() as Array<{ isbn13: string }>
    : [];
  const pending = new Set(assets.map((asset) => asset.isbn13));
  const refreshableResponse = await fetch(
    `${baseUrl}/rest/v1/book_cover_assets?select=isbn13&status=in.(failed,pending_review)&limit=${limit}`,
    { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
  );
  const refreshableRows = refreshableResponse.ok
    ? ((await refreshableResponse.json()) as Array<{ isbn13: string }>)
    : [];
  const refreshable = new Set(refreshableRows.map((row) => row.isbn13));
  const existingResponse = await fetch(
    `${baseUrl}/rest/v1/book_cover_assets?select=isbn13`,
    { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
  );
  const existingRows = existingResponse.ok
    ? await existingResponse.json() as Array<{ isbn13: string }>
    : [];
  const existing = new Set(existingRows.map((row) => row.isbn13));
  return candidates
    .filter(
      (candidate) =>
        !existing.has(candidate.isbn13) ||
        pending.has(candidate.isbn13) ||
        (refreshExisting && refreshable.has(candidate.isbn13))
    )
    .slice(0, limit);
}
