import { fireEvent, render, waitFor } from '@testing-library/react-native';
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
    const filmTitle = screen.getByText(`Film: ${details.movieTitle} · 1982`);
    expect(filmTitle.props.numberOfLines).toBeUndefined();
    expect(StyleSheet.flatten(filmTitle.props.style)).toMatchObject({
      fontSize: 14,
      lineHeight: 20,
    });
    expect(StyleSheet.flatten(screen.getByTestId('film-icon').parent?.props.style).marginTop).toBe(
      8
    );
    expect(screen.queryByText('Book')).toBeNull();
    const bookMetadata = screen.getByText(details.author);
    expect(StyleSheet.flatten(bookMetadata.props.style).fontSize).toBe(14);
    const bookIcon = screen.getByTestId('book-icon');
    expect(bookIcon.parent).toBe(bookMetadata.parent);
    expect(StyleSheet.flatten(bookIcon.parent?.props.style)).toMatchObject({
      alignItems: 'flex-start',
      flexDirection: 'row',
    });
    expect(
      StyleSheet.flatten(screen.getByLabelText('Screen poster unavailable').props.style)
    ).toMatchObject({
      width: 120,
      minHeight: 180,
    });
    expect(
      StyleSheet.flatten(screen.getByText('Screen poster unavailable').props.style).fontSize
    ).toBe(11);
    expect(screen.queryByText(/^Dir\./)).toBeNull();
    expect(screen.queryByText(details.storyPremise)).toBeNull();
    expect(screen.getByText('Cast:')).toBeTruthy();
    expect(screen.queryByText(`Cast: ${details.cast}`)).toBeNull();
    expect(screen.queryByText(details.cast)).toBeNull();
    expect(screen.getByText('HF')).toBeTruthy();
    expect(screen.getByText('SY')).toBeTruthy();
    expect(screen.queryByText(`Characters: ${details.characters}`)).toBeNull();
    expect(screen.queryByText(details.settingHint)).toBeNull();
    expect(screen.queryByText(details.characterHint)).toBeNull();
  });

  it('opens a small popup with the selected actor and character', async () => {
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

    fireEvent.press(screen.getByRole('button', { name: 'View Harrison Ford as Rick Deckard' }));

    await waitFor(() => {
      expect(screen.getByText('Rick Deckard')).toBeTruthy();
      expect(screen.getByText('Harrison Ford')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Close cast details' })).toBeTruthy();
    });
  });

  it('renders a structured third cast member without parsing cast strings', async () => {
    const details = {
      ...demoRoundDetails['blade-runner'],
      tmdbId: 78,
      castMembers: [
        { actor: 'Harrison Ford', character: 'Rick Deckard', profilePath: '/h.jpg', gender: 2 },
        { actor: 'Sean Young', character: 'Rachael', profilePath: '/s.jpg', gender: 1 },
        { actor: 'Rutger Hauer', character: 'Roy Batty', profilePath: '/r.jpg', gender: 2 },
      ],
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

    expect(screen.getByRole('button', { name: 'View Rutger Hauer as Roy Batty' })).toBeTruthy();
    expect(screen.getByTestId('cast-avatar-Rutger Hauer-small')).toBeTruthy();
    const castRow = screen.getByText('Cast:').parent;
    expect(StyleSheet.flatten(castRow?.props.style)).toMatchObject({
      flexWrap: 'nowrap',
      gap: 0,
    });
    expect(
      StyleSheet.flatten(
        screen.getByRole('button', { name: 'View Rutger Hauer as Roy Batty' }).props.style
      )
    ).toMatchObject({ height: 48, width: 48 });
  });

  it('uses TMDB cast portraits and initials when a portrait is unavailable', async () => {
    const details = {
      ...demoRoundDetails['blade-runner'],
      tmdbId: 78,
      castProfilePaths: ['/harrison.jpg', null],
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
    const portrait = screen.getByTestId('cast-avatar-Harrison Ford-small');
    expect(portrait.props.source).toEqual([
      { uri: 'https://image.tmdb.org/t/p/w185/harrison.jpg' },
    ]);
    expect(StyleSheet.flatten(portrait.props.style)).toMatchObject({
      height: 48,
      width: 48,
    });
    expect(StyleSheet.flatten(portrait.parent?.props.style)).toMatchObject({
      height: 48,
      width: 48,
    });
    expect(screen.getByText('SY')).toBeTruthy();
  });

  it('retries a cast portrait when a previously missing path is refreshed', async () => {
    const baseDetails = {
      ...demoRoundDetails['blade-runner'],
      tmdbId: 78,
    };
    const screen = await render(
      <PremiseQuestion
        details={{ ...baseDetails, castProfilePaths: [null, null] }}
        hintsUsed={0}
        choices={demoPuzzle.rounds[0].choices}
        onHint={jest.fn()}
        onAnswer={jest.fn()}
      />
    );

    expect(screen.queryByTestId('cast-avatar-Harrison Ford-small')).toBeNull();

    await screen.rerender(
      <PremiseQuestion
        details={{ ...baseDetails, castProfilePaths: ['/harrison.jpg', '/sean.jpg'] }}
        hintsUsed={0}
        choices={demoPuzzle.rounds[0].choices}
        onHint={jest.fn()}
        onAnswer={jest.fn()}
      />
    );

    expect(screen.getByTestId('cast-avatar-Harrison Ford-small').props.source).toEqual([
      { uri: 'https://image.tmdb.org/t/p/w185/harrison.jpg' },
    ]);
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

  it('does not repeat a matching book and film title', async () => {
    const details = {
      ...demoRoundDetails['blade-runner'],
      title: 'The Same Title',
      movieTitle: 'the same title',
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

    expect(screen.getByText('The Same Title')).toBeTruthy();
    expect(screen.getByText('Film · 1982')).toBeTruthy();
    expect(screen.queryByText(/Film: the same title/i)).toBeNull();
  });

  it('limits long cast lists to two names', async () => {
    const details = {
      ...demoRoundDetails['blade-runner'],
      cast: 'First Actor, Second Actor, Third Actor, Fourth Actor',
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

    expect(screen.getByText('FA')).toBeTruthy();
    expect(screen.getByText('SA')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Third Actor/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Fourth Actor/ })).toBeNull();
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
      StyleSheet.flatten(
        screen.getByTestId('poster-frame-Do Androids Dream of Electric Sheep?').props.style
      ).width
    ).toBe(120);
    await fireEvent(screen.getByLabelText('Blade Runner poster'), 'error', { nativeEvent: {} });
    expect(screen.getByLabelText('Screen poster unavailable')).toBeTruthy();
  });

  it('shows a readable placeholder when there is no adaptation', async () => {
    const screen = await render(<CompactWorkSummary title="Book" variant="question" />);
    const placeholder = screen.getByLabelText('No screen adaptation available');
    expect(StyleSheet.flatten(placeholder.props.style)).toMatchObject({
      width: 120,
      minHeight: 180,
    });
    expect(
      StyleSheet.flatten(screen.getByText('No screen adaptation available').props.style).fontSize
    ).toBe(11);
    expect(screen.getByText('Film: No known adaptation')).toBeTruthy();
  });

  it('does not add the book marker to compact list cards', async () => {
    const screen = await render(
      <CompactWorkSummary title="Book" movieTitle="Film" movieYear={2026} />
    );

    expect(screen.queryByTestId('book-icon')).toBeNull();
    expect(screen.getByTestId('film-icon')).toBeTruthy();
  });
});
