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
    expect(StyleSheet.flatten(icon.parent?.props.style).marginTop).toBeUndefined();
    expect(StyleSheet.flatten(icon.props.style).marginTop).toBe(1);
    expect(StyleSheet.flatten(filmText.props.style).lineHeight).toBe(16);
    expect(StyleSheet.flatten(screen.getByText('Book').props.style).fontSize).toBe(17);
    expect(
      StyleSheet.flatten(screen.getByLabelText('Screen poster unavailable').props.style).width
    ).toBe(48);
    expect(
      StyleSheet.flatten(screen.getByText('Screen poster unavailable').props.style).fontSize
    ).toBe(9);
  });

  it('shows cast while keeping characters, the premise, and hints hidden', async () => {
    const details = {
      ...demoRoundDetails['blade-runner'],
      title: 'A very long book title that should remain readable in the question card',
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
    expect(StyleSheet.flatten(screen.getByText(details.title).props.style)).toMatchObject({
      fontSize: 18,
      lineHeight: 24,
    });
    expect(
      screen.getByText(`Film: ${details.movieTitle} (1982)`).props.numberOfLines
    ).toBeUndefined();
    const filmText = screen.getByText(`Film: ${details.movieTitle} (1982)`);
    const icon = screen.getByTestId('film-icon');
    expect(StyleSheet.flatten(filmText.props.style)).toMatchObject({
      fontSize: 14,
      lineHeight: 20,
    });
    expect(StyleSheet.flatten(icon.parent?.props.style).alignItems).toBe('flex-start');
    expect(StyleSheet.flatten(icon.parent?.props.style).marginTop).toBe(4);
    expect(StyleSheet.flatten(icon.props.style).marginTop).toBe(2);
    expect(screen.getByText(details.author)).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByText(details.author).props.style).fontSize).toBe(14);
    expect(
      StyleSheet.flatten(screen.getByLabelText('Screen poster unavailable').props.style)
    ).toMatchObject({
      width: 110,
      minHeight: 165,
    });
    expect(
      StyleSheet.flatten(screen.getByText('Screen poster unavailable').props.style).fontSize
    ).toBe(11);
    expect(screen.queryByText('Dir.')).toBeNull();
    expect(screen.queryByText(details.storyPremise)).toBeNull();
    const cast = screen.getByText(`Cast: ${details.cast}`);
    expect(cast.props.numberOfLines).toBeUndefined();
    expect(StyleSheet.flatten(cast.props.style).fontSize).toBe(14);
    expect(screen.queryByText(`Characters: ${details.characters}`)).toBeNull();
    expect(screen.queryByText(details.settingHint)).toBeNull();
    expect(screen.queryByText(details.characterHint)).toBeNull();
  });

  it('omits the cast label when cast is unavailable', async () => {
    const details = { ...demoRoundDetails['blade-runner'], cast: '', tmdbId: 78 };
    const screen = await render(
      <PremiseQuestion
        details={details}
        hintsUsed={0}
        choices={demoPuzzle.rounds[0].choices}
        onHint={jest.fn()}
        onAnswer={jest.fn()}
      />
    );
    expect(screen.queryByText(/^Cast:/)).toBeNull();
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
    expect(
      StyleSheet.flatten(screen.getByLabelText('Blade Runner poster').parent?.props.style).width
    ).toBe(110);
    await fireEvent(screen.getByLabelText('Blade Runner poster'), 'error', { nativeEvent: {} });
    expect(screen.getByLabelText('Screen poster unavailable')).toBeTruthy();
  });

  it('shows a readable placeholder when there is no adaptation', async () => {
    const screen = await render(<CompactWorkSummary title="Book" variant="question" />);
    expect(
      StyleSheet.flatten(screen.getByTestId('film-icon').parent?.props.style).marginTop
    ).toBeUndefined();
    const placeholder = screen.getByLabelText('No screen adaptation available');
    expect(StyleSheet.flatten(placeholder.props.style)).toMatchObject({
      width: 110,
      minHeight: 165,
    });
    expect(
      StyleSheet.flatten(screen.getByText('No screen adaptation available').props.style).fontSize
    ).toBe(11);
  });
});
