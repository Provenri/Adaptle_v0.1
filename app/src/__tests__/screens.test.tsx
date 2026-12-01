import type { ReactElement } from 'react';
import * as Haptics from 'expo-haptics';
import { Alert, Linking, Pressable, processColor, StyleSheet, Text } from 'react-native';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';

import PlayScreen from '@/app/index';
import LibraryScreen from '@/app/library';
import FindScreen from '@/app/find';
import PrivacyPolicyScreen from '@/app/privacy';
import ContactScreen from '@/app/contact';
import ImpressumScreen, { ImpressumContent } from '@/app/impressum';
import ProfileScreen from '@/app/profile';
import SharedPracticeScreen from '@/app/practice';
import { CompactBookCard } from '@/components/library-card';
import { bonusBooks, demoPuzzle, demoRoundDetails } from '@/test-fixtures/demo-puzzle';
import type { ProductionDailyPuzzle } from '@/lib/daily-puzzle';
import * as dailyPuzzleModule from '@/lib/daily-puzzle';
import * as supabaseModule from '@/lib/supabase';
import { queryClient } from '@/lib/query-client';
import { createScoreShareText } from '@/lib/score-sharing';
import { AppDataProvider, useLibraryData } from '@/providers/app-data-provider';
import type { BookCandidate, LibraryBook } from '@/data/library-data';
import { localStorage } from '@/lib/local-storage';

const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockPush = jest.fn();
let mockCanGoBack = false;

jest.mock('expo-haptics', () => ({
  ImpactFeedbackStyle: { Medium: 'Medium' },
  impactAsync: jest.fn(async () => undefined),
  selectionAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-camera', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    CameraView: View,
    useCameraPermissions: () => [{ granted: true }, jest.fn()],
  };
});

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
    removeLegacyReactions: () => {
      for (const key of values.keys()) {
        if (key.startsWith('daily-reaction-') || key.startsWith('practice-reaction-')) {
          values.delete(key);
        }
      }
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
  fetchLibraryIsbns: jest.fn(async () => []),
  cancelLibraryReplacement: jest.fn(async () => false),
  cancelLibraryAdaptationUpdate: jest.fn(async () => false),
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
      movieTitle: 'Dune: Part One',
      releaseYear: 2021,
      moviePosterPath: '/dune.jpg',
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
    movieTitle: 'Dune: Part One',
    releaseYear: 2021,
    moviePosterPath: '/dune.jpg',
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
    expect(await screen.findByText('Adaptle pick')).toBeTruthy();
  });

  it('describes saving books and their adaptations on the welcome screen', async () => {
    const previousLandingDate = localStorage.get<string>('play-landing-seen');
    localStorage.remove('play-landing-seen');
    try {
      const screen = await renderScreen(<PlayScreen />);
      expect(
        screen.getByText(
          /Save interesting books and their screen adaptations to your shelf as you play\./
        )
      ).toBeTruthy();
      await screen.unmount();
    } finally {
      if (previousLandingDate) localStorage.set('play-landing-seen', previousLandingDate);
    }
  });

  it('renders the Play screen', async () => {
    const { getAllByText, getByLabelText, getByText, queryByLabelText, queryByText } =
      await renderScreen(<PlayScreen />);
    expect(queryByText(/ADAPTLE #/)).toBeNull();
    expect(queryByLabelText('Round progress: 1 of 5 main rounds, 3 points available')).toBeNull();
    expect(getByLabelText('Round 1 of 5, 3 points available')).toBeTruthy();
    expect(queryByText(/Current round potential/)).toBeNull();
    expect(getByText("What is the story's one-line premise?")).toBeTruthy();
    expect(queryByText('Source book')).toBeNull();
    expect(queryByText('Screen')).toBeNull();
    expect(getByText('Do Androids Dream of Electric Sheep?')).toBeTruthy();
    expect(getByLabelText('Blade Runner poster')).toBeTruthy();
    expect(getAllByText('Philip K. Dick · 1968')).toHaveLength(1);
    expect(getByText('Film: Blade Runner (1982)')).toBeTruthy();
    expect(getByText('Dir. Ridley Scott')).toBeTruthy();
    expect(queryByLabelText('Practice Do Androids Dream of Electric Sheep?')).toBeNull();
    expect(queryByLabelText(/Recommendation for/)).toBeNull();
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

  it('saves a revealed book without a reading status', async () => {
    const original = localStorage.get<LibraryBook[]>('library-v1');
    localStorage.set('library-v1', []);
    const screen = await renderScreen(<PlayScreen />);
    await fireEvent.press(screen.getByLabelText(/Answer A:/));
    await fireEvent.press(screen.getByRole('button', { name: 'Add to library' }));
    expect(
      screen.getByRole('button', { name: '✓ Added to library' }).props.accessibilityState.disabled
    ).toBe(true);
    await waitFor(() => {
      const saved = localStorage.get<LibraryBook[]>('library-v1') ?? [];
      expect(saved).toHaveLength(1);
      expect(saved[0]).not.toHaveProperty('status');
      expect(saved[0].recommendation).toBeNull();
    });
    await screen.unmount();
    if (original) localStorage.set('library-v1', original);
  });

  it('unlocks hints and progresses the full Play flow', async () => {
    const screen = await renderScreen(<PlayScreen />);

    const clueToggle = screen.getByRole('button', { name: 'Need a clue?' });
    expect(clueToggle.props.accessibilityState).toEqual({ expanded: false });
    await fireEvent.press(clueToggle);
    expect(clueToggle.props.accessibilityState).toEqual({ expanded: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Unlock · -1 pt' }));
    expect(screen.getByText('Dystopian 2019 Los Angeles')).toBeTruthy();
    expect(screen.getByText('Film: Blade Runner (1982)')).toBeTruthy();
    expect(screen.getByText('Dir. Ridley Scott')).toBeTruthy();

    await fireEvent.press(
      screen.getByLabelText(
        'Answer A: A weary hunter questions humanity while pursuing engineered fugitives.'
      )
    );
    expect(screen.getByText('✓ Correct! · +2 pts')).toBeTruthy();
    expect(screen.getByText('Already in your library. You can recommend it there.')).toBeTruthy();
    expect(screen.getByText('Dir. Ridley Scott')).toBeTruthy();
    expect(screen.queryByText(/Stream:/)).toBeNull();

    expect(
      screen.getByRole('button', { name: '✓ Added to library' }).props.accessibilityState
    ).toMatchObject({
      disabled: true,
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
    expect(screen.getByText(/I scored 17\/18 📖🎬/)).toBeTruthy();
    expect(screen.getByLabelText('Adaptle Daily complete header')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText(/books? saved to your shelf today/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Like daily score' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dislike daily score' })).toBeNull();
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
    expect(screen.getByText('Film: Blade Runner (1982)')).toBeTruthy();
    expect(screen.queryByText('Director unavailable')).toBeNull();
    expect(screen.queryByText('SOURCE BOOK')).toBeNull();
    expect(screen.queryByText('SCREEN')).toBeNull();
    expect(screen.getByLabelText('Blade Runner poster')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Search my library' }));
    await fireEvent.changeText(screen.getByLabelText('Search my library'), 'missing');
    expect(screen.getByText('No matching books')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Search my library'), '');
    await fireEvent.press(screen.getByRole('button', { name: 'All 1' }));
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Recommendation for Do Androids Dream of Electric Sheep?: unrated',
      })
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Recommend book' }));
    expect(screen.getByRole('button', { name: 'Book 1' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Book 1' }));
    expect(
      screen.getByRole('button', { name: 'Practice Do Androids Dream of Electric Sheep?' })
    ).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Recommendation for Do Androids Dream of Electric Sheep?: book',
      })
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Clear recommendation' }));
  });

  it('migrates cached reading statuses without losing books or recommendations', async () => {
    const original = localStorage.get<LibraryBook[]>('library-v1') ?? [];
    localStorage.set('library-v1', [
      { ...original[0], status: 'FINISHED', recommendation: 'BOOK' },
    ]);
    const screen = await renderScreen(<LibraryScreen />);
    expect(await screen.findByRole('button', { name: 'Book 1' })).toBeTruthy();
    await waitFor(() => {
      const saved = localStorage.get<LibraryBook[]>('library-v1') ?? [];
      expect(saved).toHaveLength(1);
      expect(saved[0]).not.toHaveProperty('status');
      expect(saved[0].recommendation).toBe('BOOK');
    });
    await screen.unmount();
    localStorage.set('library-v1', original);
  });

  it('filters both recommendations inclusively and disables unavailable options', async () => {
    const original = localStorage.get<LibraryBook[]>('library-v1') ?? [];
    const adapted = { ...original[0], recommendation: null };
    const manual: LibraryBook = {
      isbn13: '9780000000009',
      title: 'Unadapted book',
      author: 'An Author',
      genre: null,
      coverTheme: 'literary_terracotta',
    };
    localStorage.set('library-v1', [adapted, manual]);
    let screen = await renderScreen(<LibraryScreen />);
    expect(await screen.findByText('Unadapted book')).toBeTruthy();
    expect(screen.getByText('Film: No known adaptation')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Practice Unadapted book' }).props.accessibilityState
        .disabled
    ).toBe(true);
    await fireEvent.press(
      screen.getByRole('button', { name: 'Recommendation for Unadapted book: unrated' })
    );
    expect(
      screen.getByRole('button', { name: 'Recommend movie' }).props.accessibilityState.disabled
    ).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Recommend both book and movie' }).props.accessibilityState
        .disabled
    ).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Recommend book' }));
    await fireEvent.press(screen.getByRole('button', { name: /Recommendation for Do Androids/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Recommend both book and movie' }));
    await screen.unmount();
    screen = await renderScreen(<LibraryScreen />);
    expect(await screen.findByRole('button', { name: 'Book 2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Movie 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Unrated 0' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Search my library' }));
    await fireEvent.changeText(screen.getByLabelText('Search my library'), 'Unadapted');
    expect(screen.getByRole('button', { name: 'Book 2' })).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Search my library'), '');
    await fireEvent.press(screen.getByRole('button', { name: 'Movie 1' }));
    expect(screen.queryByText('Unadapted book')).toBeNull();
    expect(screen.getByText('Do Androids Dream of Electric Sheep?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /Recommendation for Do Androids/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Clear recommendation' }));
    expect(screen.queryByText('Do Androids Dream of Electric Sheep?')).toBeNull();
    expect(screen.getByRole('button', { name: 'Unrated 1' })).toBeTruthy();
    await screen.unmount();
    localStorage.set('library-v1', original);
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
      screen.getByRole('button', { name: 'Practice Do Androids Dream of Electric Sheep?' })
    );
    expect(await screen.findByText("What is the story's one-line premise?")).toBeTruthy();
    const workCard = within(screen.getByTestId('question-work-card'));
    expect(workCard.getByText('Do Androids Dream of Electric Sheep?')).toBeTruthy();
    expect(workCard.getByText('Film: Blade Runner (1982)')).toBeTruthy();
    expect(workCard.getByText('Philip K. Dick · 1968')).toBeTruthy();
    expect(workCard.getByText('Dir. Ridley Scott')).toBeTruthy();
    expect(workCard.queryByRole('button', { name: /Recommendation for/ })).toBeNull();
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
    expect(screen.queryByRole('button', { name: 'Like practice' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dislike practice' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Close practice' })).toBeTruthy();

    practiceSpy.mockRestore();
  });

  it('adds a book from search results', async () => {
    const original = localStorage.get<LibraryBook[]>('library-v1');
    localStorage.set('library-v1', []);
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(screen.getByLabelText('Search book catalog'), 'Project Hail Mary');
    await fireEvent(screen.getByLabelText('Search book catalog'), 'submitEditing');
    const recommendation = await screen.findByRole('button', {
      name: 'Recommendation for Project Hail Mary: unrated',
    });
    expect(recommendation.props.accessibilityState.disabled).toBe(true);
    expect(screen.getByText('Film: No known adaptation')).toBeTruthy();
    expect(screen.queryByText('SOURCE BOOK')).toBeNull();
    const result = await screen.findByTestId('find-result-9780385547345');
    await fireEvent.press(within(result).getByRole('button', { name: 'Add to library' }));

    expect(screen.getByLabelText('Search book catalog')).toBeTruthy();
    expect(await screen.findByText('Added to library')).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Recommendation for Project Hail Mary: unrated',
      })
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Recommend book' }));
    expect(
      screen.getByRole('button', {
        name: 'Recommendation for Project Hail Mary: book',
      })
    ).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
    await screen.unmount();
    if (original) localStorage.set('library-v1', original);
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
    expect(await screen.findByText('Project Hail Mary')).toBeTruthy();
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
    expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ isbn13: '9780385547345' }));
    expect(await screen.findByText('Preparing puzzle…')).toBeTruthy();
    expect(screen.getByText('Preparing your puzzle. This can take about a minute.')).toBeTruthy();
  });

  it('refreshes saved library metadata when puzzle preparation becomes ready', async () => {
    const refreshLibrary = jest.mocked(supabaseModule.fetchUserLibrary);
    const prepare = jest.mocked(supabaseModule.startPuzzlePreparation);
    const practice = jest.spyOn(dailyPuzzleModule, 'fetchAdaptationPractice').mockResolvedValue({
      details: { ...demoRoundDetails['blade-runner'], tmdbId: 78 },
      choices: [...demoPuzzle.rounds[0].choices],
      correctChoiceId: demoPuzzle.rounds[0].correctChoiceId,
    });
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
    expect(
      screen.getByRole('button', { name: 'Practice Project Hail Mary' }).props.accessibilityState
        .disabled
    ).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Practice Project Hail Mary' }));
    expect(await screen.findByText("What is the story's one-line premise?")).toBeTruthy();
    practice.mockRestore();
  });

  it('keeps puzzle preparation failures visible and retryable on compact cards', async () => {
    const prepare = jest.mocked(supabaseModule.startPuzzlePreparation);
    prepare.mockRejectedValueOnce(new Error('Preparation failed'));
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.press(
      screen.getByRole('switch', { name: 'Show search results with screen adaptations only' })
    );
    await fireEvent.changeText(screen.getByLabelText('Search book catalog'), 'Project Hail Mary');
    await fireEvent(screen.getByLabelText('Search book catalog'), 'submitEditing');
    await fireEvent.press(await screen.findByRole('button', { name: 'Prepare Puzzle' }));
    expect(await screen.findByText('Preparation failed')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry puzzle preparation' }));
    expect(await screen.findByText('Preparing puzzle…')).toBeTruthy();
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

    expect(await screen.findByTestId('find-result-9780307588388')).toBeTruthy();
    expect(
      within(screen.getByTestId('find-result-9780307588388')).getByRole('button', {
        name: 'Add to library',
      })
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Practice Gone Girl' }).props.accessibilityState.disabled
    ).toBe(true);
    expect(screen.queryByRole('button', { name: 'Prepare Puzzle' })).toBeNull();
  });

  it('adds a popular book from the compact recommendation row', async () => {
    const original = localStorage.get<LibraryBook[]>('library-v1');
    localStorage.set('library-v1', []);
    const screen = await renderScreen(<FindScreen />);
    expect(await screen.findByText('Recommended to get started')).toBeTruthy();
    expect(await screen.findByText('Film: Dune: Part One (2021)')).toBeTruthy();
    expect(screen.getByLabelText('Dune: Part One poster')).toBeTruthy();
    expect(screen.getByText('Adaptle pick')).toBeTruthy();

    const popular = screen.getByTestId('popular-book-9780441172719');
    await fireEvent.press(within(popular).getByRole('button', { name: 'Add to library' }));
    expect(await within(popular).findByText('Added to library')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Recommendation for Dune: unrated' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Recommend movie' }));
    expect(screen.getByRole('button', { name: 'Recommendation for Dune: movie' })).toBeTruthy();
    await screen.unmount();
    if (original) localStorage.set('library-v1', original);
  });

  it('shows a surprise adaptation candidate without search input', async () => {
    const original = localStorage.get<LibraryBook[]>('library-v1');
    localStorage.set('library-v1', []);
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.press(screen.getByRole('button', { name: /Surprise me/ }));

    expect(await screen.findByText('Surprise pick, press')).toBeTruthy();
    expect(screen.getByText('to refresh')).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText('Film: Dune: Part One (2021)')).toHaveLength(2));
    const result = screen.getByTestId('find-result-9780441172719');
    const popular = screen.getByTestId('popular-book-9780441172719');
    const resultAdd = within(result).getByRole('button', { name: 'Add to library' });
    const popularAdd = within(popular).getByRole('button', { name: 'Add to library' });
    expect(StyleSheet.flatten(resultAdd.props.style)).toEqual(
      StyleSheet.flatten(popularAdd.props.style)
    );
    await fireEvent.press(resultAdd);
    const resultAdded = within(result).getByRole('button', { name: 'Added to library' });
    const popularAdded = within(popular).getByRole('button', { name: 'Added to library' });
    expect(resultAdded.props.accessibilityState.disabled).toBe(true);
    expect(popularAdded.props.accessibilityState.disabled).toBe(true);
    expect(StyleSheet.flatten(resultAdded.props.style)).toEqual(
      StyleSheet.flatten(popularAdded.props.style)
    );
    const pills = screen.getAllByRole('button', { name: 'Recommendation for Dune: unrated' });
    expect(pills).toHaveLength(2);
    await fireEvent.press(pills[0]);
    await fireEvent.press(screen.getByRole('button', { name: 'Recommend both book and movie' }));
    expect(screen.getAllByRole('button', { name: 'Recommendation for Dune: both' })).toHaveLength(
      2
    );
    await screen.unmount();
    if (original) localStorage.set('library-v1', original);
  });

  it('supports dismissing a transient search result without adding it', async () => {
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(screen.getByLabelText('Search book catalog'), 'Project Hail Mary');
    await fireEvent(screen.getByLabelText('Search book catalog'), 'submitEditing');
    expect(await screen.findByText('Project Hail Mary')).toBeTruthy();
    expect(screen.getByLabelText('No screen adaptation available')).toBeTruthy();
    expect(screen.queryByText('Surprise pick, press')).toBeNull();
    expect(screen.getByText('Dismiss')).toBeTruthy();
  });

  it('uses the saved edition recommendation for a matching search result', async () => {
    const original = localStorage.get<LibraryBook[]>('library-v1');
    localStorage.set('library-v1', [
      {
        isbn13: '9780000000009',
        title: 'Project Hail Mary',
        author: 'Andy Weir',
        genre: 'Science fiction',
        coverTheme: 'scifi_teal',
        recommendation: 'BOOK',
      },
    ]);
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(screen.getByLabelText('Search book catalog'), 'Project Hail Mary');
    await fireEvent(screen.getByLabelText('Search book catalog'), 'submitEditing');
    await fireEvent.press(
      await screen.findByRole('button', {
        name: 'Recommendation for Project Hail Mary: book',
      })
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Clear recommendation' }));
    await waitFor(() => {
      const saved = localStorage.get<LibraryBook[]>('library-v1') ?? [];
      expect(saved[0].isbn13).toBe('9780000000009');
      expect(saved[0].recommendation).toBeNull();
    });
    await screen.unmount();
    if (original) localStorage.set('library-v1', original);
  });

  it.each(['search', 'scan', 'surprise', 'popular'])(
    'offers confirmation for an eligible saved match from %s',
    async (source) => {
      const original = localStorage.get<LibraryBook[]>('library-v1');
      const originalQueue = localStorage.get('offline-mutations');
      localStorage.set('offline-mutations', []);
      const isDune = source === 'surprise' || source === 'popular';
      const saved: LibraryBook = {
        isbn13: '9780000000009',
        title: isDune ? 'Dune' : 'Project Hail Mary',
        author: isDune ? 'Frank Herbert' : 'Andy Weir',
        genre: null,
        coverTheme: 'scifi_teal',
        recommendation: 'BOOK',
      };
      localStorage.set('library-v1', [saved]);
      if (!isDune) {
        jest.mocked(supabaseModule.searchBookCatalog).mockResolvedValueOnce([
          {
            ...saved,
            isbn13: '9780385547345',
            numberOfPages: null,
            publicationYear: 2021,
            subjects: [],
            source: 'openlibrary_manual',
            tmdbId: 84773,
            movieTitle: 'Project Hail Mary',
            hasAdaptation: true,
          },
        ]);
      }
      const screen = await renderScreen(<FindScreen />);
      if (source === 'search') {
        await fireEvent.changeText(screen.getByLabelText('Search book catalog'), saved.title);
        await fireEvent(screen.getByLabelText('Search book catalog'), 'submitEditing');
      } else if (source === 'scan') {
        await fireEvent.press(screen.getByRole('button', { name: 'Scan barcode' }));
        await fireEvent(screen.getByTestId('find-camera'), 'barcodeScanned', {
          data: '9780385547345',
        });
      } else if (source === 'surprise') {
        await fireEvent.press(screen.getByRole('button', { name: 'Surprise me' }));
        await screen.findByText('Surprise pick, press');
      } else {
        await screen.findByTestId('popular-book-9780441172719');
      }
      const actions = await screen.findAllByRole('button', { name: 'Update saved book' });
      await fireEvent.press(actions[0]);
      expect(screen.getByText('Update saved book?')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Keep existing' }));
      expect(localStorage.get('offline-mutations')).toEqual([]);
      expect(localStorage.get('library-v1')).toEqual([saved]);
      await screen.unmount();
      if (original) localStorage.set('library-v1', original);
      if (originalQueue) localStorage.set('offline-mutations', originalQueue);
      else localStorage.remove('offline-mutations');
    }
  );

  it.each(['same ISBN', 'different ISBN'])(
    'queues a confirmed %s update without removing the saved book',
    async (edition) => {
      const original = localStorage.get<LibraryBook[]>('library-v1');
      const originalQueue = localStorage.get('offline-mutations');
      localStorage.set('offline-mutations', []);
      const saved: LibraryBook = {
        isbn13: edition === 'same ISBN' ? '9780385547345' : '9780000000009',
        title: 'Project Hail Mary',
        author: 'Andy Weir',
        genre: null,
        coverTheme: 'scifi_teal',
        recommendation: 'BOOK',
      };
      localStorage.set('library-v1', [saved]);
      jest.mocked(supabaseModule.searchBookCatalog).mockResolvedValueOnce([
        {
          ...saved,
          isbn13: '9780385547345',
          numberOfPages: null,
          publicationYear: 2021,
          subjects: [],
          source: 'openlibrary_manual',
          tmdbId: 84773,
          movieTitle: 'Project Hail Mary',
          hasAdaptation: true,
        },
      ]);
      let screen = await renderScreen(<FindScreen />);
      await fireEvent.changeText(screen.getByLabelText('Search book catalog'), saved.title);
      await fireEvent(screen.getByLabelText('Search book catalog'), 'submitEditing');
      await fireEvent.press(await screen.findByRole('button', { name: 'Update saved book' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Confirm saved book update' }));
      expect(localStorage.get('library-v1')).toEqual([saved]);
      expect(localStorage.get('offline-mutations')).toEqual([
        expect.objectContaining({
          type: edition === 'same ISBN' ? 'library-adaptation-update' : 'library-replace',
          payload: expect.objectContaining({ isbn13: '9780385547345' }),
        }),
      ]);
      expect(
        screen.getByRole('button', { name: 'Update pending' }).props.accessibilityState.disabled
      ).toBe(true);
      await screen.unmount();
      screen = await renderScreen(<LibraryScreen />);
      expect(screen.getByText('Book updates are waiting to sync.')).toBeTruthy();
      expect(
        screen.getByRole('button', { name: 'Cancel update for Project Hail Mary' })
      ).toBeTruthy();
      expect(localStorage.get<LibraryBook[]>('library-v1')?.[0].recommendation).toBe('BOOK');
      await fireEvent.press(
        screen.getByRole('button', { name: 'Recommendation for Project Hail Mary: book' })
      );
      expect(
        screen.getByText('Changes are unavailable until this update is synced or cancelled.')
      ).toBeTruthy();
      expect(
        screen.getByRole('button', { name: 'Recommend book' }).props.accessibilityState.disabled
      ).toBe(true);
      await fireEvent.press(screen.getByRole('button', { name: 'Close recommendation dialog' }));
      if (edition === 'same ISBN') {
        await fireEvent.press(
          screen.getByRole('button', { name: 'Cancel update for Project Hail Mary' })
        );
        await waitFor(() => expect(localStorage.get('offline-mutations')).toEqual([]));
        expect(localStorage.get('library-v1')).toEqual([saved]);
      }
      await screen.unmount();
      if (original) localStorage.set('library-v1', original);
      if (originalQueue) localStorage.set('offline-mutations', originalQueue);
      else localStorage.remove('offline-mutations');
    }
  );

  it('reconciles an already-committed replacement before cancelling its retry', async () => {
    const original = localStorage.get<LibraryBook[]>('library-v1');
    const originalQueue = localStorage.get('offline-mutations');
    const saved: LibraryBook = {
      isbn13: '9780000000009',
      title: 'Dune',
      author: 'Frank Herbert',
      genre: null,
      coverTheme: 'fantasy_plum',
      recommendation: 'BOOK',
    };
    const replacement: LibraryBook = {
      ...saved,
      isbn13: '9780441172719',
      movieTitle: 'Dune: Part One',
      tmdbId: 438631,
    };
    localStorage.set('library-v1', [saved]);
    localStorage.set('offline-mutations', [
      {
        id: 'replace',
        type: 'library-replace',
        payload: { isbn13: replacement.isbn13, oldIsbn13: saved.isbn13 },
        createdAt: 1,
      },
    ]);
    jest.mocked(supabaseModule.fetchLibraryIsbns).mockResolvedValueOnce([replacement.isbn13]);
    jest.mocked(supabaseModule.cancelLibraryReplacement).mockResolvedValueOnce(true);
    jest.mocked(supabaseModule.fetchUserLibrary).mockResolvedValueOnce([replacement]);
    const screen = await renderScreen(<LibraryScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel update for Dune' }));
    await waitFor(() => expect(localStorage.get('offline-mutations')).toEqual([]));
    expect(localStorage.get<LibraryBook[]>('library-v1')).toEqual([replacement]);
    await screen.unmount();
    if (original) localStorage.set('library-v1', original);
    if (originalQueue) localStorage.set('offline-mutations', originalQueue);
    else localStorage.remove('offline-mutations');
  });

  it('does not reintroduce a removed book from a stale library refresh', async () => {
    const original = localStorage.get<LibraryBook[]>('library-v1');
    const originalQueue = localStorage.get('offline-mutations');
    const saved: LibraryBook = {
      isbn13: '9780000000009',
      title: 'Dune',
      author: 'Frank Herbert',
      genre: null,
      coverTheme: 'fantasy_plum',
    };
    localStorage.set('library-v1', [saved]);
    localStorage.set('offline-mutations', []);
    let resolveRefresh!: (books: LibraryBook[]) => void;
    jest.mocked(supabaseModule.fetchUserLibrary).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        })
    );
    function Probe() {
      const { books, refreshLibrary, removeBook } = useLibraryData();
      return (
        <>
          <Text>{`Books: ${books.length}`}</Text>
          <Pressable accessibilityRole="button" onPress={() => void refreshLibrary()}>
            <Text>Refresh shelf</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => removeBook(saved.isbn13)}>
            <Text>Remove shelf book</Text>
          </Pressable>
        </>
      );
    }
    const screen = await renderScreen(<Probe />);
    await fireEvent.press(screen.getByRole('button', { name: 'Refresh shelf' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Remove shelf book' }));
    localStorage.set('offline-mutations', []);
    await act(() => resolveRefresh([saved]));
    expect(screen.getByText('Books: 0')).toBeTruthy();
    expect(localStorage.get('library-v1')).toEqual([]);
    await screen.unmount();
    if (original) localStorage.set('library-v1', original);
    if (originalQueue) localStorage.set('offline-mutations', originalQueue);
    else localStorage.remove('offline-mutations');
  });

  it('renders scanned results using the compact card', async () => {
    const original = localStorage.get<LibraryBook[]>('library-v1');
    localStorage.set('library-v1', []);
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Scan barcode' }));
    await fireEvent(screen.getByTestId('find-camera'), 'barcodeScanned', { data: '9780385547345' });
    expect(await screen.findByText('Project Hail Mary')).toBeTruthy();
    expect(screen.getByText('Film: No known adaptation')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Recommendation for Project Hail Mary: unrated' })
    ).toBeTruthy();
    await screen.unmount();
    if (original) localStorage.set('library-v1', original);
  });

  it('removes a saved book after confirmation', async () => {
    const original = localStorage.get<LibraryBook[]>('library-v1');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      buttons?.find((button) => button.text === 'Remove')?.onPress?.();
    });
    const screen = await renderScreen(<LibraryScreen />);

    await fireEvent.press(
      screen.getByRole('button', {
        name: /Recommendation for Do Androids Dream of Electric Sheep/,
      })
    );
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Remove Do Androids Dream of Electric Sheep? from library',
      })
    );

    expect(alert).toHaveBeenCalled();
    expect(screen.queryByText('Do Androids Dream of Electric Sheep?')).toBeNull();
    await screen.unmount();
    if (original) localStorage.set('library-v1', original);
    alert.mockRestore();
  });

  it('restores Library scrolling after a long press without a drag', async () => {
    const screen = await renderScreen(<LibraryScreen />);
    const card = screen.getAllByRole('button', { name: /Recommend .*Electric Sheep/ })[0];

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
    const card = screen.getAllByRole('button', { name: /Recommend .*Electric Sheep/ })[0];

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
    expect(screen.getByText(/Effective 1 December 2026/)).toBeTruthy();
    expect(screen.getByText(/Like or Dislike selections/)).toBeTruthy();
    expect(screen.getByText(/movie recommendations/)).toBeTruthy();
    expect(screen.getByText(/receives book titles to search/)).toBeTruthy();
    expect(screen.getByText(/Wikidata/)).toBeTruthy();
    expect(screen.getByText(/Wikimedia privacy policy/)).toBeTruthy();
    expect(screen.getByText(/Anthropic privacy/)).toBeTruthy();
    expect(screen.getByText(/does not store or upload camera images or video/)).toBeTruthy();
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
      'Adaptle — 21 Nov 2026\nI scored 12/18 📖🎬 and saved 2 books to my shelf.\n\n🔥 7-day streak\n🟩 🟨 🟧 ⬛ 🟩 ⭐\n\nCan you identify today’s book-to-movie story premises?'
    );
  });
});

describe('compact recommendation heart', () => {
  it('keeps the right-side controls compact without shrinking their touch targets', async () => {
    const onPractice = jest.fn();
    const screen = await render(
      <CompactBookCard book={{ title: 'Book' }} onPractice={onPractice} onRecommend={jest.fn()} />
    );
    const play = screen.getByRole('button', { name: 'Practice Book' });
    const heart = screen.getByRole('button', { name: 'Recommendation for Book: unrated' });
    const cardStyle = StyleSheet.flatten(play.parent?.props.style);
    const playStyle = StyleSheet.flatten(play.props.style);
    const heartStyle = StyleSheet.flatten(heart.props.style);
    expect(playStyle.width).toBeGreaterThanOrEqual(44);
    expect(playStyle.minHeight).toBeGreaterThanOrEqual(44);
    expect(playStyle.paddingLeft).toBe(8);
    expect(heartStyle.width).toBeGreaterThanOrEqual(44);
    expect(heartStyle.height).toBeGreaterThanOrEqual(44);
    expect(
      playStyle.width + heartStyle.width + 2 * cardStyle.gap + cardStyle.paddingRight
    ).toBeLessThanOrEqual(88);
    await fireEvent.press(play);
    expect(onPractice).toHaveBeenCalledTimes(1);
  });

  it.each([
    [null, 'unrated', 'none', '#858783'],
    ['BOOK', 'book', '#173E32', '#173E32'],
    ['MOVIE', 'movie', '#A84732', '#A84732'],
    ['BOTH', 'both', '#976719', '#976719'],
  ] as const)(
    'shows %s with the correct heart and accessible state',
    async (value, label, fill, stroke) => {
      const onRecommend = jest.fn();
      const screen = await render(
        <CompactBookCard
          book={{ title: 'Book', recommendation: value }}
          onRecommend={onRecommend}
        />
      );
      const button = screen.getByRole('button', { name: `Recommendation for Book: ${label}` });
      expect(StyleSheet.flatten(button.props.style)).toMatchObject({ height: 44, width: 44 });
      const heart = within(button).getByTestId('recommendation-heart', {
        includeHiddenElements: true,
      });
      expect(heart.props.fill).toEqual(
        fill === 'none' ? null : { type: 0, payload: Number(processColor(fill)) >>> 0 }
      );
      expect(heart.props.stroke).toEqual({ type: 0, payload: Number(processColor(stroke)) >>> 0 });
      await fireEvent.press(button);
      expect(onRecommend).toHaveBeenCalledTimes(1);
    }
  );

  it('disables the recommendation heart until the book is saved', async () => {
    const screen = await render(<CompactBookCard book={{ title: 'Book' }} />);
    expect(
      screen.getByRole('button', { name: 'Recommendation for Book: unrated' }).props
        .accessibilityState.disabled
    ).toBe(true);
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
