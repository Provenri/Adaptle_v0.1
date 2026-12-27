import { assertEquals } from 'jsr:@std/assert@1';
import { createBookSearchHandler } from './handler.ts';

const service = { supabaseUrl: 'https://supabase.invalid', serviceKey: 'test-key' };
const row = {
  isbn13: '9780000000001',
  book_title: 'Do Androids Dream of Electric Sheep?',
  author: 'Philip K. Dick',
  movie_title: 'Blade Runner',
  tmdb_id: 78,
  story_premise: 'An existing catalogue premise.',
};
const request = (query: string) =>
  new Request(`https://edge.invalid?${query}`, {
    headers: { Authorization: 'Bearer test-user' },
  });

const batchRequest = (overrides: Record<string, unknown> = {}) =>
  new Request('https://edge.invalid?action=random', {
    method: 'POST',
    headers: { Authorization: 'Bearer test-user', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      excludeIsbns: [],
      coverFilter: 'any',
      libraryFilter: 'any',
      libraryBooks: [],
      ...overrides,
    }),
  });

async function withFetch(fetcher: typeof fetch, run: () => Promise<void>) {
  const original = globalThis.fetch;
  globalThis.fetch = fetcher;
  try {
    await run();
  } finally {
    globalThis.fetch = original;
  }
}

Deno.test('search matches book, author and film within the all-catalogue Find view', async () => {
  await withFetch((input, init) => {
    const url = new URL(input.toString());
    assertEquals(url.origin, service.supabaseUrl);
    assertEquals(url.pathname, '/rest/v1/find_catalogue_adaptations');
    assertEquals(new Headers(init?.headers).get('Authorization'), null);
    assertEquals(new Headers(init?.headers).get('apikey'), service.serviceKey);
    assertEquals(
      url.searchParams.get('or'),
      '(book_title.ilike."*Blade Runner*",author.ilike."*Blade Runner*",movie_title.ilike."*Blade Runner*")',
    );
    return Promise.resolve(Response.json([row]));
  }, async () => {
    const response = await createBookSearchHandler(service)(
      request('action=search&q=Blade+Runner'),
    );
    assertEquals(response.status, 200);
    const { items } = await response.json();
    assertEquals(items[0].inCatalog, true);
    assertEquals(items[0].movieTitle, 'Blade Runner');
    assertEquals(items[0].storyPremise, row.story_premise);
  });
});

Deno.test('server secret key can invoke the function without a bearer token', async () => {
  await withFetch((input, init) => {
    assertEquals(new URL(input.toString()).pathname, '/rest/v1/find_catalogue_adaptations');
    assertEquals(new Headers(init?.headers).get('apikey'), service.serviceKey);
    assertEquals(new Headers(init?.headers).get('Authorization'), null);
    return Promise.resolve(Response.json([row]));
  }, async () => {
    const response = await createBookSearchHandler(service)(
      new Request('https://edge.invalid?action=search&q=Blade+Runner', {
        headers: { apikey: service.serviceKey },
      }),
    );
    assertEquals(response.status, 200);
  });
});

Deno.test('a catalogue miss stays empty and never calls external sources or generation', async () => {
  let calls = 0;
  await withFetch((input) => {
    calls++;
    assertEquals(new URL(input.toString()).pathname, '/rest/v1/find_catalogue_adaptations');
    return Promise.resolve(Response.json([]));
  }, async () => {
    const response = await createBookSearchHandler(service)(request('action=search&q=Unknown'));
    assertEquals(await response.json(), { items: [] });
    assertEquals(calls, 1);
  });
});

Deno.test('Surprise selects from the full catalogue, including future rows, and handles an empty set', async () => {
  for (const count of [0, 3]) {
    let calls = 0;
    await withFetch((input, init) => {
      calls++;
      const url = new URL(input.toString());
      assertEquals(url.pathname, '/rest/v1/find_catalogue_adaptations');
      assertEquals(url.searchParams.get('premise_available'), null);
      assertEquals(url.searchParams.get('story_premise'), null);
      if (calls === 1) {
        assertEquals(new Headers(init?.headers).get('Prefer'), 'count=exact');
        return Promise.resolve(Response.json([], { headers: { 'content-range': `*/${count}` } }));
      }
      assertEquals(Number(url.searchParams.get('offset')) < count, true);
      assertEquals(url.searchParams.get('limit'), '1');
      return Promise.resolve(Response.json([row]));
    }, async () => {
      const response = await createBookSearchHandler(service)(request('action=random'));
      assertEquals((await response.json()).items.length, count ? 1 : 0);
      assertEquals(calls, count ? 2 : 1);
    });
  }
});

Deno.test('shared practice resolution retains ISBN and title/author catalogue lookup', async () => {
  let calls = 0;
  await withFetch((input) => {
    const url = new URL(input.toString());
    assertEquals(url.pathname, '/rest/v1/find_catalogue_adaptations');
    calls++;
    if (calls === 1) {
      assertEquals(url.searchParams.get('isbn13'), 'eq.9780000000002');
      return Promise.resolve(Response.json([]));
    }
    assertEquals(url.searchParams.get('book_title'), 'ilike."*Book*"');
    assertEquals(url.searchParams.get('author'), 'ilike."*Author*"');
    return Promise.resolve(Response.json([row]));
  }, async () => {
    const response = await createBookSearchHandler(service)(
      request('action=resolve-adaptation&isbn=9780000000002&title=The+Book&author=An+Author'),
    );
    assertEquals((await response.json()).items[0].isbn13, row.isbn13);
    assertEquals(calls, 2);
  });
});

Deno.test('removed ISBN discovery and invalid searches never fetch', async () => {
  await withFetch(() => {
    throw new Error('Must not fetch');
  }, async () => {
    const handler = createBookSearchHandler(service);
    for (const query of ['action=isbn&isbn=9780000000001', 'action=search&q=x']) {
      assertEquals((await handler(request(query))).status, 400);
    }
    assertEquals(
      (await handler(new Request('https://edge.invalid?action=search&q=Book'))).status,
      401,
    );
  });
});

Deno.test('catalogue transport errors are explicit failures, not empty successful searches', async () => {
  await withFetch(() => Promise.resolve(new Response('Unavailable', { status: 503 })), async () => {
    for (const query of ['action=search&q=Book', 'action=random']) {
      const response = await createBookSearchHandler(service)(request(query));
      assertEquals(response.status, 502);
      assertEquals(
        (await response.json()).error,
        'Unable to search the adaptation catalogue right now.',
      );
    }
  });
});
Deno.test('random batches use one database request and preserve selected order and full metadata', async () => {
  for (const count of [0, 1, 2, 3, 4, 6]) {
    const rows = Array.from({ length: Math.min(count, 3) }, (_, index) => ({
      ...row,
      isbn13: String(9780000000001 + index),
      book_title: `Book ${index}`,
    }));
    const excluded = ['9780000000099'];
    let calls = 0;
    await withFetch((input, init) => {
      calls++;
      const url = new URL(input.toString());
      assertEquals(url.pathname, '/rest/v1/rpc/get_surprise_adaptations');
      assertEquals(init?.method, 'POST');
      assertEquals(new Headers(init?.headers).get('Authorization'), 'Bearer test-user');
      assertEquals(JSON.parse(String(init?.body)), {
        p_exclude_isbns: excluded,
        p_cover_filter: 'any',
        p_library_filter: 'any',
        p_library_isbns: [],
        p_library_keys: [],
      });
      return Promise.resolve(Response.json(rows));
    }, async () => {
      const response = await createBookSearchHandler(service)(
        batchRequest({ excludeIsbns: excluded }),
      );
      assertEquals(response.status, 200);
      const { items } = await response.json();
      const isbns = items.map((book: { isbn13: string }) => book.isbn13);
      assertEquals(isbns, rows.map((book) => book.isbn13));
      assertEquals(calls, 1);
      if (count) assertEquals(items[0].storyPremise, row.story_premise);
    });
  }
});

Deno.test('batch filters pass normalized saved-edition identities to the database', async () => {
  await withFetch((_input, init) => {
    assertEquals(JSON.parse(String(init?.body)), {
      p_exclude_isbns: [],
      p_cover_filter: 'yes',
      p_library_filter: 'yes',
      p_library_isbns: ['9780000000099'],
      p_library_keys: ['do androids dream of electric sheep|philip k dick'],
    });
    return Promise.resolve(Response.json([row]));
  }, async () => {
    const response = await createBookSearchHandler(service)(batchRequest({
      coverFilter: 'yes',
      libraryFilter: 'yes',
      libraryBooks: [{
        isbn13: '9780000000099',
        title: 'DÓ ANDROIDS DREAM OF ELECTRIC SHEEP?',
        author: 'Philip K. Dick',
      }],
    }));
    assertEquals((await response.json()).items.map((book: { isbn13: string }) => book.isbn13), [
      row.isbn13,
    ]);
  });
});

Deno.test('random batch invalid input and catalogue failures remain explicit errors', async () => {
  await withFetch(() => {
    throw new Error('Must not fetch invalid input');
  }, async () => {
    assertEquals(
      (await createBookSearchHandler(service)(
        batchRequest({ excludeIsbns: ['not-an-isbn'] }),
      )).status,
      400,
    );
    assertEquals(
      (await createBookSearchHandler(service)(
        batchRequest({ coverFilter: 'invalid' }),
      )).status,
      400,
    );
  });
  await withFetch(
    () => Promise.resolve(new Response('Unavailable', { status: 503 })),
    async () => {
      assertEquals((await createBookSearchHandler(service)(batchRequest())).status, 502);
    },
  );
});
