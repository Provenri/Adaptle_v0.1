import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { CompactWorkSummary } from '@/components/compact-work-summary';
import { PremiseQuestion } from '@/components/premise-question';
import { demoPuzzle, demoRoundDetails } from '@/test-fixtures/demo-puzzle';

describe('PremiseQuestion work card', () => {
  it('aligns the film icon with the first line of a long movie title', async () => {
    const movieTitle = 'A long film title that wraps across multiple lines on a compact card';
    const screen = await render(<CompactWorkSummary title="Book" movieTitle={movieTitle} />);
    const icon = screen.getByTestId('film-icon');
    const filmText = screen.getByText(`Film: ${movieTitle}`);
    expect(icon.parent).toBe(filmText.parent);
    expect(StyleSheet.flatten(icon.parent?.props.style).alignItems).toBe('flex-start');
    expect(StyleSheet.flatten(icon.props.style).marginTop).toBe(1);
    expect(StyleSheet.flatten(filmText.props.style).lineHeight).toBe(16);
  });

  it('shows available facts and an accessible placeholder without exposing reveal details', async () => {
    const details = {
      ...demoRoundDetails['blade-runner'],
      title: 'A very long book title that should remain readable in the compact question card',
      movieTitle: 'A very long film title that should also remain readable on a narrow screen',
      publicationYear: null,
      director: '',
      moviePosterPath: null,
      tmdbId: 78,
    };
    const screen = await render(
      <PremiseQuestion
        details={details}
        hintsUsed={0}
        choices={demoPuzzle.rounds[0].choices}
        onHint={jest.fn()}
        onAnswer={jest.fn()}
      />
    );

    expect(screen.getByText(details.title).props.numberOfLines).toBeUndefined();
    expect(
      screen.getByText(`Film: ${details.movieTitle} (1982)`).props.numberOfLines
    ).toBeUndefined();
    expect(screen.getByText(details.author)).toBeTruthy();
    expect(screen.getByLabelText('Screen poster unavailable')).toBeTruthy();
    expect(screen.queryByText('Dir.')).toBeNull();
    expect(screen.queryByText(details.storyPremise)).toBeNull();
    expect(screen.queryByText(details.characters)).toBeNull();
    expect(screen.queryByText(details.settingHint)).toBeNull();
  });

  it('shows the poster fallback if the poster image fails', async () => {
    const details = { ...demoRoundDetails['blade-runner'], tmdbId: 78 };
    const screen = await render(
      <PremiseQuestion
        details={details}
        hintsUsed={0}
        choices={demoPuzzle.rounds[0].choices}
        onHint={jest.fn()}
        onAnswer={jest.fn()}
      />
    );
    await fireEvent(screen.getByLabelText('Blade Runner poster'), 'error', { nativeEvent: {} });
    expect(screen.getByLabelText('Screen poster unavailable')).toBeTruthy();
  });
});
