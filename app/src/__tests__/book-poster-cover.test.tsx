import { fireEvent, render } from '@testing-library/react-native';

import { BookPosterCover } from '@/components/book-poster-cover';

describe('BookPosterCover', () => {
  it('joins the poster cleanly to an action band', async () => {
    const screen = await render(
      <BookPosterCover
        title="Attached"
        width={112}
        fallbackVariant="compact"
        actionBandAttached
      />
    );

    expect(screen.getByLabelText('No screen adaptation available')).toHaveStyle({
      borderBottomLeftRadius: 0,
      borderBottomRightRadius: 0,
    });
  });
  it('shows a clear placeholder when a book has no adaptation', async () => {
    const screen = await render(<BookPosterCover title="Unadapted" width={112} />);

    expect(screen.getByLabelText('No screen adaptation available')).toBeTruthy();
    expect(screen.getByText('No screen adaptation available')).toBeTruthy();
  });

  it('distinguishes an unavailable poster from a missing adaptation', async () => {
    const screen = await render(
      <BookPosterCover movieTitle="Adaptation" title="Adapted" width={112} />
    );

    expect(screen.getByLabelText('Screen poster unavailable')).toBeTruthy();
    expect(screen.getByText('Screen poster unavailable')).toBeTruthy();
  });

  it('rotates between the movie poster and Google Books cover', async () => {
    const screen = await render(
      <BookPosterCover
        bookCoverUrl="https://books.google.com/cover.jpg"
        bookCoverPublisher="Test Publisher"
        moviePosterPath="/poster.jpg"
        movieTitle="Film"
        title="Book"
        width={112}
      />
    );

    expect(screen.getByText('Tap to see book cover')).toBeTruthy();
    expect(screen.getByText('Artwork: TMDB')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Show book cover for Book' }));
    expect(screen.getByText('Cover: Test Publisher')).toBeTruthy();
    expect(screen.getByText('Tap to see movie poster')).toBeTruthy();
    expect(screen.getByLabelText('Book book cover')).toBeTruthy();
  });

  it('keeps the book cover available when the list view hides poster hints', async () => {
    const screen = await render(
      <BookPosterCover
        bookCoverUrl="https://books.google.com/cover.jpg"
        bookCoverPublisher="Test Publisher"
        moviePosterPath="/poster.jpg"
        movieTitle="Film"
        showBookCover
        interactive={false}
        showFlipHint={false}
        title="Book"
        width={48}
      />
    );

    expect(screen.getByLabelText('Book book cover')).toBeTruthy();
    expect(screen.queryByText('Cover: Test Publisher')).toBeNull();
  });

  it('shows a book cover when no movie poster exists', async () => {
    const screen = await render(
      <BookPosterCover
        bookCoverUrl="https://books.google.com/cover.jpg"
        bookCoverPublisher="Test Publisher"
        showFlipHint
        title="Book"
        width={112}
      />
    );

    expect(screen.getByLabelText('Book book cover')).toBeTruthy();
    expect(screen.getByText('Cover: Test Publisher')).toBeTruthy();
    expect(screen.queryByText(/Tap to see/)).toBeNull();
  });
});
