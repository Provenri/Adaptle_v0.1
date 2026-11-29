import { render } from '@testing-library/react-native';

import { BookCover } from '@/components/book-cover';

jest.mock('@/hooks/use-book-cover', () => ({
  useBookCover: () => ({ data: null, isPending: false }),
}));

describe('BookCover', () => {
  it('uses the typographic cover while no approved image exists', async () => {
    const screen = await render(
      <BookCover
        author="Frank Herbert"
        coverTheme="fantasy_plum"
        isbn13="9780441172719"
        title="Dune"
        width={92}
      />
    );
    expect(screen.getByTestId('typographic-cover')).toBeTruthy();
  });
});
