import {
  appleResultMatchesBook,
  defaultAppleCountry,
  neutralAppleUrl,
} from '@/lib/apple-books';

jest.mock('@/lib/supabase', () => ({
  getSupabaseClient: () => null,
  initializeAnonymousSession: async () => undefined,
}));

describe('Apple Books helpers', () => {
  it('requires title and author agreement', () => {
    expect(
      appleResultMatchesBook(
        'The Fifth Witness',
        'Michael Connelly',
        'The Fifth Witness',
        'Michael Connelly'
      )
    ).toBe(true);
    expect(
      appleResultMatchesBook('The Fifth Witness', 'Michael Connelly', 'Unrelated Book', 'Someone')
    ).toBe(false);
  });

  it('removes affiliate and source parameters from product links', () => {
    const cleaned = neutralAppleUrl(
      'https://books.apple.com/us/book/example/id123?uo=4&at=affiliate&ct=c&mt=8'
    );
    expect(cleaned).toBe('https://books.apple.com/us/book/example/id123');
  });

  it('separates Apple availability by storefront country', async () => {
    expect(defaultAppleCountry()).toMatch(/^[A-Z]{2}$/);
  });
});
