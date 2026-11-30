import type { ReactElement } from 'react';
import * as Haptics from 'expo-haptics';
import { Alert, Linking, StyleSheet } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import PlayScreen from '@/app/index';
import LibraryScreen from '@/app/library';
import FindScreen from '@/app/find';
import PrivacyPolicyScreen from '@/app/privacy';
import ContactScreen from '@/app/contact';
import ImpressumScreen, { ImpressumContent } from '@/app/impressum';
import ProfileScreen from '@/app/profile';
import SharedPracticeScreen from '@/app/practice';
import { bonusBooks, demoPuzzle, demoRoundDetails } from '@/test-fixtures/demo-puzzle';
import type { ProductionDailyPuzzle } from '@/lib/daily-puzzle';
import * as dailyPuzzleModule from '@/lib/daily-puzzle';
import * as supabaseModule from '@/lib/supabase';
import { queryClient } from '@/lib/query-client';
import { createScoreShareText } from '@/lib/score-sharing';
import { AppDataProvider } from '@/providers/app-data-provider';
import type { BookCandidate } from '@/data/library-data';

const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockPush = jest.fn();
let mockCanGoBack = false;

jest.mock('expo-haptics', () => ({
  ImpactFeedbackStyle: { Medium: 'Medium' },
  impactAsync: jest.fn(async () => undefined),
  selectionAsync: jest.fn(async () => undefined),
}));

jest.mock('@/lib/local-storage', () => {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .formatToParts(new Date())
    .reduce((parts, item) => ({ ...parts, [item.type]: item.value }), {} as Record<string, string>);
  const values = new Map<string, unknown>([
    [
      'library-v1',
      [
        {
          isbn13: '9780345404473',
          title: 'Do Androids Dream of Electric Sheep?',
          author: 'Philip K. Dick',
          genre: 'Science fiction',
          coverTheme: 'scifi_teal',
          status: 'TO_BE_READ',
          movieTitle: 'Blade Runner',
          movieYear: 1982,
          tmdbId: 78,
          moviePosterPath: '/63N9uy8nd9j7Eog2axPQ8lbr3Wj.jpg',
          leadActors: ['Harrison Ford', 'Sean Young'],
          leadCharacters: ['Rick Deckard', 'Rachael'],
          settingHint: 'Dystopian 2019 Los Angeles',
          characterHint: 'A weary detective and an experimental android',
          premiseShort: 'A weary hunter questions humanity while pursuing engineered fugitives.',
          premiseDecoys: [
            'A weary hunter protects fugitives from a corrupt corporation.',
            'A detective investigates machines that imitate human witnesses.',
          ],
          premiseKeywords: ['humanity', 'engineered fugitives'],
        },
      ],
    ],
    ['play-landing-seen', `${today.year}-${today.month}-${today.day}`],
  ]);
  return {
    localStorage: {
      get: (key: string) => values.get(key) ?? null,
      set: (key: string, value: unknown) => values.set(key, value),
      remove: (key: string) => values.delete(key),
    },
    mmkvSupabaseStorage: {
      getItem: async () => null,
      setItem: async () => undefined,
      removeItem: async () => undefined,
    },
  };
});

jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
  router: { push: mockPush },
  useLocalSearchParams: () => ({}),
  useRouter: () => ({
    canGoBack: () => mockCanGoBack,
    back: mockBack,
    replace: mockReplace,
  }),
}));

jest.mock('@/lib/supabase', () => ({
  getSupabaseClient: () => null,
  initializeAnonymousSession: async () => undefined,
  syncOfflineMutation: async () => undefined,
  fetchDailyScores: async () => [],
  fetchPracticeScores: async () => [],
  deleteDailyScore: async () => undefined,
  fetchUserLibrary: jest.fn(async () => []),
  fetchTmdbProviders: async () => ({
    region: 'GLOBAL',
    providers: [
      { name: 'Prime Video', logoPath: null, regionCount: 42 },
      { name: 'Apple TV', logoPath: null, regionCount: 38 },
    ],
  }),
  searchBookCatalog: jest.fn(async (_query: string, adaptationsOnly = false) => [
    {
      isbn13: '9780385547345',
      title: 'Project Hail Mary',
      author: 'Andy Weir',
      genre: 'Science fiction',
      coverTheme: 'scifi_teal',
      numberOfPages: 496,
      publicationYear: 2021,
      subjects: ['Science fiction', 'Space'],
      source: 'openlibrary_manual',
      ...(adaptationsOnly
        ? {
            hasAdaptation: true,
            inCatalog: false,
            tmdbId: 84773,
            movieTitle: 'Project Hail Mary',
            releaseYear: 2026,
          }
        : {}),
    },
  ]),
  fetchPuzzlePreparationStatus: jest.fn(async () => null),
  startPuzzlePreparation: jest.fn(async (candidate: BookCandidate) => ({
    isbn13: candidate.isbn13,
    status: 'QUEUED' as const,
    errorMessage: null,
    updatedAt: new Date().toISOString(),
  })),
  fetchPopularBooks: async () => [
    {
      isbn13: '9780441172719',
      title: 'Dune',
      author: 'Frank Herbert',
      genre: 'Science fiction',
      coverTheme: 'fantasy_plum',
      numberOfPages: null,
      publicationYear: 1965,
      subjects: [],
      source: 'openlibrary_manual',
      hasAdaptation: true,
      tmdbId: 438631,
      rankingSource: 'curated',
      readerCount: null,
    },
  ],
  getSurpriseBook: async () => ({
    isbn13: '9780441172719',
    title: 'Dune',
    author: 'Frank Herbert',
    genre: 'Science fiction',
    coverTheme: 'fantasy_plum',
    numberOfPages: null,
    publicationYear: 1965,
    subjects: ['Science fiction'],
    source: 'openlibrary_manual',
    hasAdaptation: true,
    tmdbId: 438631,
  }),
}));

jest.mock('@/lib/guest-identity', () => ({
  createGuestAlias: () => 'Wendy 100',
  getGuestIdentity: async () => ({
    alias: 'Atticus 550',
    userId: '00000000-0000-4000-8000-000000000001',
  }),
  isValidGuestAlias: (value: string) => value.trim().length >= 3,
  saveGuestAlias: (value: string) => value.trim(),
}));

async function renderScreen(element: ReactElement) {
  const roundDetails = Object.fromEntries(
    Object.entries(demoRoundDetails).map(([id, details]) => [id, { ...details, tmdbId: 78 }])
  );
  const firstBonus = bonusBooks[0];
  const secondBonus = bonusBooks[1];
  queryClient.setQueryData<ProductionDailyPuzzle>(['daily-puzzle', 'today'], {
    id: demoPuzzle.id,
    puzzleDate: '2026-11-20',
    puzzle: demoPuzzle,
    roundDetails,
    bonusItems: [
      {
        isbn13: '9780000000001',
        kind: 'book',
        title: firstBonus.title,
        author: firstBonus.author,
        genre: firstBonus.genre,
        coverTheme: firstBonus.coverTheme,
        movieTitle: firstBonus.movieTitle,
        moviePosterPath: firstBonus.moviePosterPath,
      },
      {
        isbn13: '9780000000002',
        kind: 'book',
        title: secondBonus.title,
        author: secondBonus.author,
        genre: secondBonus.genre,
        coverTheme: secondBonus.coverTheme,
        movieTitle: secondBonus.movieTitle,
        moviePosterPath: secondBonus.moviePosterPath,
      },
    ],
    pairMode: 'BOOK_PAIR',
  });
  return render(element, { wrapper: AppDataProvider });
}

describe('tab screens', () => {
  it('renders book discovery as the Find tab page', async () => {
    const screen = await renderScreen(<FindScreen />);

    expect(screen.getByText('Find a Book')).toBeTruthy();
    expect(screen.getByLabelText('Search book catalog').props.autoFocus).not.toBe(true);
    expect(screen.getByRole('button', { name: 'Scan barcode' })).toBeTruthy();
    expect(screen.queryByText('Scan barcode')).toBeNull();
    expect(screen.getByRole('button', { name: 'Surprise me' })).toBeTruthy();
    expect(screen.queryByText('Surprise me')).toBeNull();
    expect(screen.getByRole('button', { name: 'About adaptations-only search' })).toBeTruthy();
    expect(screen.queryByText('Adaptations only')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close Add Book' })).toBeNull();
  });

  it('renders the Play screen', async () => {
    const { getAllByText, getByLabelText, getByText, queryByLabelText, queryByText } =
      await renderScreen(<PlayScreen />);
    expect(queryByText(/ADAPTLE #/)).toBeNull();
    expect(queryByLabelText('Round progress: 1 of 5 main rounds, 3 points available')).toBeNull();
    expect(getByLabelText('Round 1 of 5, 3 points available')).toBeTruthy();
    expect(queryByText(/Current round potential/)).toBeNull();
    expect(getByText("What is the story's one-line premise?")).toBeTruthy();
    expect(getByText('Source book')).toBeTruthy();
    expect(getByText('Screen')).toBeTruthy();
    expect(getAllByText('Philip K. Dick')).toHaveLength(1);
    expect(getByText('1968')).toBeTruthy();
    expect(
      getByText('A weary hunter questions humanity while pursuing engineered fugitives.')
    ).toBeTruthy();
    expect(queryByText(/A weary hunter questions what it means/)).toBeNull();
  });

  it('shows the correct characters after a wrong answer', async () => {
    const screen = await renderScreen(<PlayScreen />);

    await fireEvent.press(
      screen.getByLabelText("Answer B: A young heir fights for control of a desert world's fate.")
    );

    expect(screen.getByText('× Not quite · +0 pts')).toBeTruthy();
    expect(screen.getByText('Characters: Rick Deckard & Rachael')).toBeTruthy();
    expect(
      screen.getByText('A weary hunter questions humanity while pursuing engineered fugitives.')
    ).toBeTruthy();
  });

  it('unlocks hints and progresses the full Play flow', async () => {
    const screen = await renderScreen(<PlayScreen />);

    const clueToggle = screen.getByRole('button', { name: 'Need a clue?' });
    expect(clueToggle.props.accessibilityState).toEqual({ expanded: false });
    await fireEvent.press(clueToggle);
    expect(clueToggle.props.accessibilityState).toEqual({ expanded: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Unlock · -1 pt' }));
    expect(screen.getByText('Dystopian 2019 Los Angeles')).toBeTruthy();
    expect(screen.getByText('Screen')).toBeTruthy();
    expect(screen.getByText('Ridley Scott')).toBeTruthy();
    expect(screen.queryByText('Blade Runner')).toBeNull();

    await fireEvent.press(
      screen.getByLabelText(
        'Answer A: A weary hunter questions humanity while pursuing engineered fugitives.'
      )
    );
    expect(screen.getByText('✓ Correct! · +2 pts')).toBeTruthy();
    expect(
      screen.getByText('Already in your library. Choose another status to update it.')
    ).toBeTruthy();
    expect(screen.getByText('Dir. Ridley Scott')).toBeTruthy();
    expect(screen.queryByText(/Stream:/)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Finished' }));
    expect(
      screen.getByRole('button', { name: '✓ Finished' }).props.accessibilityState
    ).toMatchObject({
      disabled: true,
      selected: true,
    });

    for (let round = 1; round < 5; round += 1) {
      await fireEvent.press(screen.getByRole('button', { name: `Next round (${round + 1} of 5)` }));
      await fireEvent.press(screen.getAllByLabelText(/Answer A:/)[0]);
    }
    await fireEvent.press(screen.getByRole('button', { name: 'Start bonus round' }));
    expect(screen.getByText('Common Thread')).toBeTruthy();

    await fireEvent.press(
      screen.getByLabelText('Bonus answer A: The Setting — Hostile other worlds')
    );
    await fireEvent.press(screen.getByRole('button', { name: 'See daily score' }));
    expect(screen.getByText('17 / 18 PTS')).toBeTruthy();
    expect(screen.getByLabelText('Adaptle Daily complete header')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText(/books? saved to your shelf today/)).toBeNull();
    const like = screen.getByRole('button', { name: 'Like daily score' });
    const dislike = screen.getByRole('button', { name: 'Dislike daily score' });
    await fireEvent.press(like);
    expect(like.props.accessibilityState).toEqual({ selected: true });
    await fireEvent.press(dislike);
    expect(dislike.props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByRole('button', { name: 'Share daily score card' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close daily score' })).toBeTruthy();
  });

  it('renders the Library screen without profile links', async () => {
    const screen = await renderScreen(<LibraryScreen />);
    expect(screen.getByText('Library')).toBeTruthy();
    expect(screen.queryByText('Contact')).toBeNull();
    expect(screen.queryByText('Privacy Policy')).toBeNull();
    expect(screen.queryByText('Impressum')).toBeNull();
    expect(screen.queryByText('1 book saved · 1 screen adaptation')).toBeNull();
    expect(screen.queryByText('Shelf overview')).toBeNull();
    expect(screen.queryByText('YOUR SHELF')).toBeNull();
    expect(screen.queryByText('1 playable')).toBeNull();
    expect(screen.getByText('Do Androids Dream of Electric Sheep?')).toBeTruthy();
    expect(screen.queryByText('1982')).toBeNull();
    expect(screen.queryByText('Director unavailable')).toBeNull();
    expect(screen.queryByText('Blade Runner (1982)')).toBeNull();
    expect(screen.queryByText('SOURCE BOOK')).toBeNull();
    expect(screen.queryByText('SCREEN')).toBeNull();
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Expand details for Do Androids Dream of Electric Sheep?',
      })
    );
    expect(screen.getByText('SOURCE BOOK')).toBeTruthy();
    expect(screen.getByText('SCREEN')).toBeTruthy();
    expect(screen.getByLabelText('Blade Runner poster')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Search my library' }));
    await fireEvent.changeText(screen.getByLabelText('Search my library'), 'missing');
    expect(screen.getByText('No matching books')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Search my library'), '');
    await fireEvent.press(screen.getByRole('button', { name: 'All 1' }));
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Expand details for Do Androids Dream of Electric Sheep?',
      })
    );
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Change status for Do Androids Dream of Electric Sheep?',
      })
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Reading' }));
    expect(screen.getByRole('button', { name: 'Reading 1' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Reading 1' }));
    expect(screen.getByRole('button', { name: 'Practice' })).toBeTruthy();
  });

  it('shows the guest identity and legal links on Profile', async () => {
    const screen = await renderScreen(<ProfileScreen />);
    expect(await screen.findByText('Atticus 550')).toBeTruthy();
    expect(await screen.findByText('00000000-0000-4000-8000-000000000001')).toBeTruthy();
    expect(screen.getByText('GUEST')).toBeTruthy();
    expect(screen.getByText('Puzzle total points')).toBeTruthy();
    expect(screen.getByText('Puzzles completed')).toBeTruthy();
    expect(screen.getByText('Day streak')).toBeTruthy();
    expect(screen.getByText('Practice total points')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Contact' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Privacy Policy' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Impressum' })).toBeTruthy();
  });

  it('allows the guest alias to be changed locally', async () => {
    const screen = await renderScreen(<ProfileScreen />);
    await screen.findByText('Atticus 550');
    await fireEvent.press(screen.getByRole('button', { name: 'Change' }));
    await fireEvent.changeText(screen.getByLabelText('Guest alias'), 'Jane Eyre');
    await fireEvent.press(screen.getByRole('button', { name: 'Save alias' }));
    expect(await screen.findByText('Jane Eyre')).toBeTruthy();
  });

  it('uses premise selection for library adaptation practice', async () => {
    const details = { ...demoRoundDetails['blade-runner'], tmdbId: 78 };
    const practiceSpy = jest.spyOn(dailyPuzzleModule, 'fetchAdaptationPractice').mockResolvedValue({
      details,
      choices: [...demoPuzzle.rounds[0].choices],
      correctChoiceId: demoPuzzle.rounds[0].correctChoiceId,
    });
    const screen = await renderScreen(<LibraryScreen />);

    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Expand details for Do Androids Dream of Electric Sheep?',
      })
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Practice' }));
    expect(await screen.findByText("What is the story's one-line premise?")).toBeTruthy();
    expect(screen.getAllByText('Screen').length).toBeGreaterThan(0);
    expect(
      screen.queryByText(
        'A weary hunter questions what it means to be human while pursuing dangerous replicants.'
      )
    ).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Need a clue?' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Unlock · -1 pt' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Unlock · -1 pt' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Unlock final clue · 1 pt' }));
    expect(screen.getByText('humanity · engineered fugitives')).toBeTruthy();

    await fireEvent.press(
      screen.getByLabelText(
        'Answer A: A weary hunter questions humanity while pursuing engineered fugitives.'
      )
    );
    expect(screen.getByText('Correct premise')).toBeTruthy();
    expect(
      StyleSheet.flatten(screen.getByRole('button', { name: 'Share practice' }).props.style)
    ).toMatchObject({ backgroundColor: 'transparent' });
    expect(
      screen.getByText('A weary hunter questions humanity while pursuing engineered fugitives.')
    ).toBeTruthy();
    const like = screen.getByRole('button', { name: 'Like practice' });
    const dislike = screen.getByRole('button', { name: 'Dislike practice' });
    await fireEvent.press(like);
    expect(like.props.accessibilityState).toEqual({ selected: true });
    await fireEvent.press(dislike);
    expect(like.props.accessibilityState).toEqual({ selected: false });
    expect(dislike.props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByRole('button', { name: 'Close practice' })).toBeTruthy();

    practiceSpy.mockRestore();
  });

  it('adds a book from search results', async () => {
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(screen.getByLabelText('Search book catalog'), 'Project Hail Mary');
    await fireEvent(screen.getByLabelText('Search book catalog'), 'submitEditing');
    expect(await screen.findByText('SOURCE BOOK')).toBeTruthy();
    expect(screen.queryByText('Andy Weir · 2021')).toBeNull();
    await fireEvent.press(await screen.findByRole('button', { name: 'Add to library' }));

    expect(screen.getByLabelText('Search book catalog')).toBeTruthy();
    expect(await screen.findByText('Added to library')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('searches the catalog without result filters', async () => {
    const search = jest.mocked(supabaseModule.searchBookCatalog);
    search.mockClear();
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(screen.getByLabelText('Search book catalog'), 'Dune');
    await fireEvent(screen.getByLabelText('Search book catalog'), 'submitEditing');
    await waitFor(() =>
      expect(search).toHaveBeenCalledWith('Dune', false, false, expect.anything())
    );
    expect(
      screen.getByRole('switch', {
        name: 'Show search results with screen adaptations only',
      })
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Surprise me' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Scan barcode' })).toBeTruthy();
  });

  it('restores adaptation-only catalog searching and queues missing puzzle content', async () => {
    const search = jest.mocked(supabaseModule.searchBookCatalog);
    const prepare = jest.mocked(supabaseModule.startPuzzlePreparation);
    search.mockClear();
    prepare.mockClear();
    const screen = await renderScreen(<FindScreen />);
    const adaptationsOnly = screen.getByRole('switch', {
      name: 'Show search results with screen adaptations only',
    });
    expect(adaptationsOnly.props.accessibilityState).toEqual({ checked: false });

    await fireEvent.press(adaptationsOnly);
    await fireEvent.changeText(screen.getByLabelText('Search book catalog'), 'Project Hail Mary');
    await fireEvent(screen.getByLabelText('Search book catalog'), 'submitEditing');

    await waitFor(() =>
      expect(search).toHaveBeenCalledWith('Project Hail Mary', true, false, expect.anything())
    );
    const prepareButton = await screen.findByRole('button', { name: 'Prepare Puzzle' });
    await fireEvent.press(prepareButton);
    expect(prepare).toHaveBeenCalledWith(
      expect.objectContaining({ isbn13: '9780385547345' })
    );
    expect(await screen.findByText('Preparing puzzle…')).toBeTruthy();
    expect(
      screen.getByText('Preparing your puzzle. This can take about a minute.')
    ).toBeTruthy();
  });

  it('refreshes saved library metadata when puzzle preparation becomes ready', async () => {
    const refreshLibrary = jest.mocked(supabaseModule.fetchUserLibrary);
    const prepare = jest.mocked(supabaseModule.startPuzzlePreparation);
    refreshLibrary.mockClear();
    prepare.mockResolvedValueOnce({
      isbn13: '9780385547345',
      status: 'READY',
      errorMessage: null,
      updatedAt: new Date().toISOString(),
    });
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.press(
      screen.getByRole('switch', {
        name: 'Show search results with screen adaptations only',
      })
    );
    await fireEvent.changeText(screen.getByLabelText('Search book catalog'), 'Project Hail Mary');
    await fireEvent(screen.getByLabelText('Search book catalog'), 'submitEditing');
    await fireEvent.press(await screen.findByRole('button', { name: 'Prepare Puzzle' }));

    await waitFor(() => expect(refreshLibrary).toHaveBeenCalledTimes(1));
  });

  it('does not expose Puzzle for a book already in the catalog', async () => {
    const search = jest.mocked(supabaseModule.searchBookCatalog);
    search.mockResolvedValueOnce([
      {
        isbn13: '9780307588388',
        title: 'Gone Girl',
        author: 'Gillian Flynn',
        genre: 'Thriller',
        coverTheme: 'thriller_navy',
        numberOfPages: 432,
        publicationYear: 2012,
        subjects: ['Thriller'],
        source: 'openlibrary_manual',
        inCatalog: true,
        hasAdaptation: true,
        tmdbId: 210577,
        movieTitle: 'Gone Girl',
        releaseYear: 2014,
      },
    ]);
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(screen.getByLabelText('Search book catalog'), 'Gone Girl');
    await fireEvent(screen.getByLabelText('Search book catalog'), 'submitEditing');

    expect(await screen.findByText('Add to library')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Practice' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Prepare Puzzle' })).toBeNull();
  });

  it('adds a popular book from the compact recommendation row', async () => {
    const screen = await renderScreen(<FindScreen />);
    expect(await screen.findByText('Recommended to get started')).toBeTruthy();
    expect(screen.getByText('Frank Herbert')).toBeTruthy();
    expect(screen.getByText('1965')).toBeTruthy();
    expect(screen.getByText('Adaptle pick')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: '+ Add' }));
    expect(await screen.findByText('Added')).toBeTruthy();
  });

  it('shows a surprise adaptation candidate without search input', async () => {
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.press(screen.getByRole('button', { name: /Surprise me/ }));

    expect(await screen.findByText('Surprise pick, press')).toBeTruthy();
    expect(screen.getByText('to refresh')).toBeTruthy();
    expect(
      (await screen.findAllByLabelText('Dune, by Frank Herbert, Science fiction')).length
    ).toBeGreaterThan(0);
  });

  it('supports dismissing a transient search result without adding it', async () => {
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(screen.getByLabelText('Search book catalog'), 'Project Hail Mary');
    await fireEvent(screen.getByLabelText('Search book catalog'), 'submitEditing');
    expect(
      await screen.findAllByLabelText('Project Hail Mary, by Andy Weir, Science fiction')
    ).toHaveLength(1);
    expect(screen.getByLabelText('No screen adaptation available')).toBeTruthy();
    expect(screen.queryByText('Surprise pick, press')).toBeNull();
    expect(screen.getByText('Dismiss')).toBeTruthy();
  });

  it('removes a saved book after confirmation', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      buttons?.find((button) => button.text === 'Remove')?.onPress?.();
    });
    const screen = await renderScreen(<LibraryScreen />);

    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Expand details for Do Androids Dream of Electric Sheep?',
      })
    );
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Change status for Do Androids Dream of Electric Sheep?',
      })
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));

    expect(alert).toHaveBeenCalled();
    expect(screen.queryByText('Do Androids Dream of Electric Sheep?')).toBeNull();
    alert.mockRestore();
  });

  it('restores Library scrolling after a long press without a drag', async () => {
    const screen = await renderScreen(<LibraryScreen />);
    const card = screen.getAllByRole('button', { name: /Expand details for/ })[0];

    await fireEvent(card, 'longPress', { nativeEvent: { pageY: 300 } });
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Medium);
    expect(screen.getByTestId('library-list').props.scrollEnabled).toBe(false);
    await fireEvent(card, 'pressOut');
    await waitFor(() => {
      expect(screen.getByTestId('library-list').props.scrollEnabled).toBe(true);
    });
  });

  it('restores Library scrolling when a drag is cancelled', async () => {
    const screen = await renderScreen(<LibraryScreen />);
    const card = screen.getAllByRole('button', { name: /Expand details for/ })[0];

    await fireEvent(card, 'longPress', { nativeEvent: { pageY: 300 } });
    const gesture = screen.getAllByTestId(/^library-drag-/)[0];
    await act(() => gesture.props.onResponderTerminate({ nativeEvent: { pageY: 300 } }));
    await waitFor(() => {
      expect(screen.getByTestId('library-list').props.scrollEnabled).toBe(true);
    });
  });

  it('shows the public privacy policy and deletion contact', async () => {
    const openUrl = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const screen = await render(<PrivacyPolicyScreen />, { wrapper: AppDataProvider });

    expect(screen.getByText('Privacy Policy')).toBeTruthy();
    expect(screen.getByText(/Effective 30 November 2026/)).toBeTruthy();
    expect(screen.getByText(/Like or Dislike selections/)).toBeTruthy();
    expect(screen.getByText(/Anthropic privacy/)).toBeTruthy();
    expect(
      screen.getByText(/does not store or upload camera images or video/)
    ).toBeTruthy();
    expect(screen.getAllByText(/contact@adaptle\.app/).length).toBeGreaterThan(0);
    fireEvent.press(screen.getByRole('button', { name: 'Request data deletion' }));
    expect(openUrl).toHaveBeenCalledWith(
      expect.stringContaining(
        'mailto:contact@adaptle.app?subject=Adaptle%20data%20deletion%20request'
      )
    );
    openUrl.mockRestore();
  });

  it('shows contact and warns while the Impressum is incomplete', async () => {
    const contact = await render(<ContactScreen />, { wrapper: AppDataProvider });
    expect(contact.getByText('Contact Adaptle')).toBeTruthy();
    expect(contact.getByRole('button', { name: 'Send message' })).toBeTruthy();

    const impressum = await render(<ImpressumScreen />, { wrapper: AppDataProvider });
    expect(impressum.getByText('Impressum')).toBeTruthy();
    expect(impressum.getByText('Legal details configuration incomplete')).toBeTruthy();
    expect(impressum.queryByText('Not configured')).toBeNull();
  });

  it('shows complete Impressum details and hides non-applicable sections', async () => {
    const screen = await render(
      <ImpressumContent
        config={{
          operatorName: 'Enri Prodani',
          postalAddress:
            'c/o POSTFLEX PFX-452-849\nEmsdettener Straße 10\n48268 Greven\nDeutschland',
          contactEmail: 'contact@adaptle.app',
          directContact: '',
          entityDetails: '',
          responsiblePerson: '',
        }}
        onBack={jest.fn()}
      />,
      { wrapper: AppDataProvider }
    );

    expect(screen.getByText('Enri Prodani')).toBeTruthy();
    expect(screen.getByText(/c\/o POSTFLEX PFX-452-849/)).toBeTruthy();
    expect(screen.getAllByText(/contact@adaptle\.app/).length).toBeGreaterThan(0);
    expect(screen.getByText('Kontaktformular (direkter Kontakt)')).toBeTruthy();
    expect(screen.queryByText('Legal details configuration incomplete')).toBeNull();
    expect(screen.queryByText('Weitere Angaben')).toBeNull();
    expect(screen.queryByText('Verantwortlich für den Inhalt')).toBeNull();
  });

  it.each([
    ['Contact', ContactScreen],
    ['Privacy Policy', PrivacyPolicyScreen],
    ['Impressum', ImpressumScreen],
  ])('returns %s to Profile', async (_name, Screen) => {
    const screen = await render(<Screen />, { wrapper: AppDataProvider });
    fireEvent.press(screen.getByRole('button', { name: '← Back' }));
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/profile');
  });

  it('uses stack history before replacing Profile', async () => {
    mockCanGoBack = true;
    const screen = await render(<ContactScreen />, { wrapper: AppDataProvider });
    fireEvent.press(screen.getByRole('button', { name: '← Back' }));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('keeps direct shared practice links on a focused completion screen', async () => {
    const screen = await render(<SharedPracticeScreen />, { wrapper: AppDataProvider });
    expect(screen.getByText('Practice link unavailable')).toBeTruthy();
  });
});

describe('score sharing', () => {
  it('formats the viral share text from the actual round breakdown', () => {
    expect(createScoreShareText('2026-11-21', 12, [3, 2, 1, 0, 3, 3], 7, 2)).toBe(
      'Adaptle — 21 Nov 2026\nI scored 12/18 🎬📖 and saved 2 books to my shelf.\n\n🔥 7-day streak\n🟩 🟨 🟧 ⬛ 🟩 ⭐\n\nCan you identify today’s book-to-movie story premises?'
    );
  });
});

afterEach(async () => {
  await queryClient.cancelQueries();
  queryClient.clear();
  jest.mocked(Haptics.impactAsync).mockClear();
  mockReplace.mockClear();
  mockBack.mockClear();
  mockCanGoBack = false;
});
