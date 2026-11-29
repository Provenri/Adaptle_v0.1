import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { requireEnv } from '../lib/env.js';

const PORT = 4175;

type CoverReview = {
  isbn13: string;
  title: string;
  author: string;
  coverUrl: string;
  sourceIsbn13: string | null;
  provider: string;
};

export async function reviewIsbnCovers(): Promise<void> {
  const baseUrl = requireEnv('SUPABASE_URL').replace(/\/$/, '');
  const serviceKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY');
  const token = crypto.randomUUID();

  const server = createServer(async (request, response) => {
    return route(request, response, { baseUrl, serviceKey, token });
  });
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Cover review UI local path: /?token=${token}`);
    console.log(`Forward port ${PORT} in VS Code and open its forwarded URL with the path above.`);
    console.log('Approve only verified publisher-edition covers. Press Ctrl+C when finished.');
  });
}

async function route(
  request: IncomingMessage,
  response: ServerResponse,
  context: { baseUrl: string; serviceKey: string; token: string }
) {
  const url = new URL(request.url ?? '/', `http://${request.headers.host}`);
  if (url.pathname === '/') {
    const token = url.searchParams.get('token');
    if (token !== context.token) {
      response.writeHead(403);
      response.end('Forbidden');
      return;
    }
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.end(reviewPage(context.token));
    return;
  }
  if (url.pathname === '/api/covers') {
    if (request.headers['x-review-token'] !== context.token) {
      response.writeHead(403);
      response.end('Forbidden');
      return;
    }
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(await loadPendingCovers(context, 24)));
    return;
  }
  if (url.pathname === '/api/action' && request.method === 'POST') {
    if (request.headers['x-review-token'] !== context.token) {
      response.writeHead(403);
      response.end('Forbidden');
      return;
    }
    try {
      const body = await readBody(request);
      const result = await callAdmin(context, body);
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(result));
    } catch (error) {
      response.writeHead(502, { 'Content-Type': 'application/json' });
      response.end(
        JSON.stringify({ error: error instanceof Error ? error.message : 'Action failed' })
      );
    }
    return;
  }
  response.writeHead(404);
  response.end('Not found');
}

async function loadPendingCovers(context: {
  baseUrl: string;
  serviceKey: string;
}, limit: number): Promise<CoverReview[]> {
  const endpoint =
    `${context.baseUrl}/rest/v1/book_cover_assets` +
    '?status=eq.pending_review&select=isbn13,provider,source_isbn13,object_path_300' +
    `&order=fetched_at.asc&limit=${limit}`;
  const response = await fetch(endpoint, {
    headers: serviceHeaders(context.serviceKey),
  });
  if (!response.ok) throw new Error(`Pending covers failed: ${response.status}`);
  const rows = await response.json() as Array<{
    isbn13: string;
    source_isbn13: string | null;
    provider: string;
    object_path_300: string | null;
  }>;
  const catalogResponse = await fetch(
    `${context.baseUrl}/rest/v1/catalog_items?isbn13=in.(${rows.map((row) => row.isbn13).join(',')})&select=isbn13,book_title,author`,
    { headers: serviceHeaders(context.serviceKey) }
  );
  if (!catalogResponse.ok) throw new Error(`Catalog lookup failed: ${catalogResponse.status}`);
  const catalogRows = await catalogResponse.json() as Array<{
    isbn13: string;
    book_title: string;
    author: string;
  }>;
  const catalog = new Map(catalogRows.map((row) => [row.isbn13, row]));
  const results: CoverReview[] = [];
  for (const row of rows) {
    const book = catalog.get(row.isbn13);
    if (!row.object_path_300 || !book) continue;
    const signed = await fetch(
      `${context.baseUrl}/storage/v1/object/sign/book-covers/${row.object_path_300}`,
      {
        method: 'POST',
        headers: serviceHeaders(context.serviceKey),
        body: JSON.stringify({ expiresIn: 600 }),
      }
    );
    const payload = (await signed.json()) as { signedURL?: unknown };
    if (!signed.ok || typeof payload.signedURL !== 'string') continue;
    results.push({
      isbn13: row.isbn13,
      title: book.book_title,
      author: book.author,
      sourceIsbn13: row.source_isbn13,
      provider: row.provider,
      coverUrl: `${context.baseUrl}/storage/v1${payload.signedURL}`,
    });
  }
  return results;
}

async function callAdmin(
  context: { baseUrl: string; serviceKey: string },
  body: { action?: string; isbn13?: string; reason?: string }
) {
  const response = await fetch(`${context.baseUrl}/functions/v1/isbn-cover-admin`, {
    method: 'POST',
    headers: serviceHeaders(context.serviceKey),
    body: JSON.stringify({
      ...body,
      reviewer: 'Enri',
    }),
  });
  const payload = (await response.json()) as { error?: unknown };
  if (!response.ok) {
    throw new Error(
      typeof payload.error === 'string' ? payload.error : `Admin action failed: ${response.status}`
    );
  }
  return payload;
}

function serviceHeaders(key: string) {
  return { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
}

async function readBody(request: IncomingMessage): Promise<{
  action: string;
  isbn13: string;
  reason?: string;
}> {
  let raw = '';
  for await (const chunk of request) raw += chunk;
  return JSON.parse(raw);
}

function reviewPage(token: string): string {
  const safeToken = JSON.stringify(token);
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Adaptle cover review</title>
<style>
body{font-family:system-ui,sans-serif;background:#f8f4ee;color:#173e32;margin:0}
header{position:sticky;top:0;background:#fff;padding:16px 24px;border-bottom:1px solid #ddd;display:flex;justify-content:space-between}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:16px;padding:24px}
.card{background:#fff;border:1px solid #ded8cf;border-radius:16px;padding:16px}
img{display:block;width:100%;aspect-ratio:2/3;object-fit:contain;background:#eee;border-radius:8px}
h2{font-size:18px;margin:12px 0 4px}.meta{color:#60646c;font-size:14px;min-height:40px}
.provider{display:inline-block;background:#e6f1ed;border-radius:999px;color:#163c32;font-size:12px;font-weight:700;margin-top:8px;padding:4px 8px;text-transform:uppercase}
.actions{display:flex;gap:8px;margin-top:12px}button{border:0;border-radius:999px;padding:10px 12px;font-weight:700;cursor:pointer}
.approve{background:#163c32;color:#fff;flex:1}.block{background:#a84732;color:#fff}.skip{background:#e6f1ed;color:#163c32}
</style></head><body><header><strong>Adaptle cover review</strong><span id="count">Loading…</span></header><main id="cards"></main>
<script>
const token=${safeToken};
async function load(){const r=await fetch('/api/covers',{headers:{'x-review-token':token}});const items=await r.json();document.querySelector('#count').textContent=items.length+' pending';document.querySelector('#cards').innerHTML=items.map(c=>\`<article class="card" id="c-\${c.isbn13}"><img src="\${c.coverUrl}" alt=""><span class="provider">\${escapeHtml(c.provider.replace('_',' '))}</span><h2>\${escapeHtml(c.title)}</h2><div class="meta">\${escapeHtml(c.author)} · \${c.isbn13}</div><div class="meta">Cover source ISBN: \${c.sourceIsbn13||c.isbn13}</div><div class="actions"><button class="approve" onclick="act('approve','\${c.isbn13}')">Approve</button><button class="block" onclick="act('block','\${c.isbn13}')">Block</button><button class="skip" onclick="this.closest('article').remove()">Skip</button></div></article>\`).join('')}
async function act(action,isbn13){const card=document.querySelector('#c-'+isbn13);const reason=action==='block'?prompt('Reason','User-submitted or incorrect photo'):undefined;if(action==='block'&&!reason)return;card?.querySelectorAll('button').forEach(button=>button.disabled=true);const r=await fetch('/api/action',{method:'POST',headers:{'x-review-token':token,'content-type':'application/json'},body:JSON.stringify({action,isbn13,reason})});if(!r.ok){card?.querySelectorAll('button').forEach(button=>button.disabled=false);alert(await r.text()||'Action failed');return}card?.remove();updateCount();if(document.querySelectorAll('.card').length===0)loadMore()}
function updateCount(){const count=document.querySelectorAll('.card').length;document.querySelector('#count').textContent=count+' shown'}
function loadMore(){load()}
function escapeHtml(v){return String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',\"'\":'&#39;'}[c]))}
load()
</script></body></html>`;
}
