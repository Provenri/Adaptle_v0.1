import { corsHeaders } from '../_shared/http.ts';

const APP_SCHEMES = {
  development: 'adaptle-dev',
  preview: 'adaptle-preview',
} as const;

export function createPracticeLinkHandler() {
  return (request: Request): Response => {
    if (request.method === 'OPTIONS') {
      return new Response('ok', { headers: corsHeaders });
    }
    if (request.method !== 'GET') {
      return Response.json(
        { error: 'Method not allowed' },
        { status: 405, headers: corsHeaders },
      );
    }

    const url = new URL(request.url);
    const app = url.searchParams.get('app');
    const isbn13 = url.searchParams.get('isbn')?.replace(/[^0-9]/g, '') ?? '';
    const scheme = app === 'development' || app === 'preview' ? APP_SCHEMES[app] : null;
    if (!scheme || !/^\d{13}$/.test(isbn13)) {
      return Response.json(
        { error: 'A valid app variant and ISBN-13 are required.' },
        { status: 400, headers: corsHeaders },
      );
    }

    const deepParams = new URLSearchParams({ isbn: isbn13 });
    for (const key of ['title', 'author', 'tmdbId'] as const) {
      const value = url.searchParams.get(key)?.trim();
      if (value) deepParams.set(key, value);
    }
    const deepLink = `${scheme}://practice?${deepParams.toString()}`;

    return new Response(null, {
      status: 302,
      headers: {
        Location: deepLink,
        'Cache-Control': 'no-store',
      },
    });
  };
}
