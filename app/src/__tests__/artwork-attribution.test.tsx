import { render } from '@testing-library/react-native';

import { ArtworkAttribution } from '@/components/artwork-attribution';

describe('ArtworkAttribution', () => {
  it('shows the book publisher before the TMDB notice', async () => {
    const screen = await render(<ArtworkAttribution publisher="Penguin Books" />);

    expect(screen.getByText('Book publisher: Penguin Books')).toBeTruthy();
    expect(
      screen.getByText(
        'Movie artwork supplied by TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.'
      )
    ).toBeTruthy();
  });

  it('keeps the TMDB notice when publisher metadata is unavailable', async () => {
    const screen = await render(<ArtworkAttribution />);

    expect(screen.queryByText(/^Book publisher:/)).toBeNull();
    expect(screen.getByText(/^Movie artwork supplied by TMDB/)).toBeTruthy();
  });
});
