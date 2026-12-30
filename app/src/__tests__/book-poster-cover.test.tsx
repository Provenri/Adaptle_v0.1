import { fireEvent, render } from '@testing-library/react-native';
import { Animated, StyleSheet } from 'react-native';
import * as Haptics from 'expo-haptics';

import { BookPosterCover } from '@/components/book-poster-cover';

jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(async () => undefined),
}));

describe('BookPosterCover', () => {
  it('joins the poster cleanly to an action band', async () => {
    const screen = await render(
      <BookPosterCover title="Attached" width={112} fallbackVariant="compact" actionBandAttached />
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
    expect(screen.queryByLabelText('Book book cover')).toBeNull();
    expect(screen.queryByText('Artwork: TMDB')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Show book cover for Book' }));
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Cover: Test Publisher')).toBeNull();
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

  it('layers the sharp Wall artwork over a blurred copy of itself', async () => {
    const screen = await render(
      <BookPosterCover
        banner
        aspectRatio={5 / 2}
        bookCoverUrl="https://books.google.com/cover.jpg"
        moviePosterPath="/poster.jpg"
        showBookCover
        title="Book"
        width="100%"
      />
    );

    const backdrop = screen.getByTestId('banner-backdrop', { includeHiddenElements: true });
    const foreground = screen.getByLabelText('Book book cover');
    expect(backdrop.props.blurRadius).toBe(3);
    expect(backdrop.props.source).toEqual([
      { uri: 'https://books.google.com/cover.jpg?zoom=0' },
    ]);
    expect(StyleSheet.flatten(foreground.props.style)).toMatchObject({
      aspectRatio: 2 / 3,
      borderWidth: 1,
      shadowOpacity: 0.18,
      height: '100%',
    });
    expect(
      screen.getByTestId('banner-mist', { includeHiddenElements: true }).props.style
    ).toMatchObject({
      backgroundColor: 'rgba(245, 242, 236, 0.05)',
    });
    expect(screen.queryByLabelText(/poster$/)).toBeNull();
    expect(screen.getByText('Tap to flip cover')).toBeTruthy();
  });

  it('uses a smaller movie image for the blurred Wall backdrop', async () => {
    const screen = await render(
      <BookPosterCover
        banner
        aspectRatio={5 / 2}
        moviePosterPath="/poster.jpg"
        title="Book"
        width="100%"
      />
    );

    expect(
      screen.getByTestId('banner-backdrop', { includeHiddenElements: true }).props.source
    ).toEqual([{ uri: 'https://image.tmdb.org/t/p/w92/poster.jpg' }]);
    expect(screen.getByLabelText('Book poster').props.source).toEqual([
      { uri: 'https://image.tmdb.org/t/p/w342/poster.jpg' },
    ]);
  });

  it('preloads both Wall banner faces before the first flip', async () => {
    const screen = await render(
      <BookPosterCover
        banner
        aspectRatio={5 / 2}
        bookCoverUrl="https://books.google.com/cover.jpg"
        moviePosterPath="/poster.jpg"
        movieTitle="Film"
        title="Book"
        width="100%"
      />
    );

    expect(
      screen.getByLabelText('Film poster', { includeHiddenElements: true })
    ).toBeTruthy();
    expect(
      screen.getByLabelText('Book book cover', { includeHiddenElements: true })
    ).toBeTruthy();
  });

  it('uses a smaller book image for the blurred Wall backdrop', async () => {
    const screen = await render(
      <BookPosterCover
        banner
        aspectRatio={5 / 2}
        bookCoverUrl="https://books.google.com/books/content?id=book&zoom=3"
        moviePosterPath="/poster.jpg"
        showBookCover
        title="Book"
        width="100%"
      />
    );

    expect(
      screen.getByTestId('banner-backdrop', { includeHiddenElements: true }).props.source
    ).toEqual([{ uri: 'https://books.google.com/books/content?id=book&zoom=0' }]);
    expect(screen.getByLabelText('Book book cover').props.source).toEqual([
      { uri: 'https://books.google.com/books/content?id=book&zoom=3' },
    ]);
  });

  it('shows enlarged movie source and book publisher attribution only when available', async () => {
    const screen = await render(
      <BookPosterCover
        bookCoverUrl="https://books.google.com/cover.jpg"
        bookCoverPublisher="Test Publisher"
        moviePosterPath="/poster.jpg"
        movieTitle="Film"
        showAttribution
        showFlipHint={false}
        title="Book"
        width={112}
      />
    );

    expect(screen.getByText('Source: TMDB')).toBeTruthy();
    await screen.rerender(
      <BookPosterCover
        bookCoverUrl="https://books.google.com/cover.jpg"
        bookCoverPublisher="Test Publisher"
        moviePosterPath="/poster.jpg"
        movieTitle="Film"
        showAttribution
        showBookCover
        showFlipHint={false}
        title="Book"
        width={112}
      />
    );
    expect(screen.getByText('Publisher: Test Publisher')).toBeTruthy();

    await screen.rerender(
      <BookPosterCover
        bookCoverUrl="https://books.google.com/cover.jpg"
        movieTitle="Film"
        showAttribution
        showBookCover
        showFlipHint={false}
        title="Book"
        width={112}
      />
    );
    expect(screen.queryByText(/^Publisher:/)).toBeNull();
  });

  it('mounts a controlled book cover without animating from the poster face', async () => {
    let initialRotation: number | undefined;
    const timing = jest.spyOn(Animated, 'timing').mockImplementation((value) => {
      initialRotation = (value as Animated.Value & { __getValue: () => number }).__getValue();
      return {
        reset: jest.fn(),
        start: jest.fn(),
        stop: jest.fn(),
      };
    });
    try {
      await render(
        <BookPosterCover
          bookCoverUrl="https://books.google.com/cover.jpg"
          moviePosterPath="/poster.jpg"
          showBookCover
          interactive={false}
          title="Book"
          width={112}
        />
      );

      expect(initialRotation).toBe(1);
    } finally {
      timing.mockRestore();
    }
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
    expect(screen.queryByText('Cover: Test Publisher')).toBeNull();
    expect(screen.queryByText(/Tap to see/)).toBeNull();
  });
});
