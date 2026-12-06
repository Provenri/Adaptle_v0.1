import { render } from '@testing-library/react-native';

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
});
