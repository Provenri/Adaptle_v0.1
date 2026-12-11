import { assertEquals } from 'jsr:@std/assert@1';
import { createPracticeLinkHandler } from './handler.ts';

Deno.test('creates a public development app redirect', () => {
  const response = createPracticeLinkHandler()(
    new Request(
      'https://edge.invalid?app=development&isbn=9780345404473&title=Book&tmdbId=78',
    ),
  );

  assertEquals(response.status, 302);
  assertEquals(
    response.headers.get('location'),
    'adaptle-dev://practice?isbn=9780345404473&title=Book&tmdbId=78',
  );
});

Deno.test('rejects unsupported variants and invalid ISBNs', () => {
  const handler = createPracticeLinkHandler();

  assertEquals(
    handler(new Request('https://edge.invalid?app=production&isbn=9780345404473')).status,
    400,
  );
  assertEquals(
    handler(new Request('https://edge.invalid?app=preview&isbn=invalid')).status,
    400,
  );
});
