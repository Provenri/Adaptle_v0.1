import { useEffect, useState, type ReactElement } from 'react';
import { createClient } from '@supabase/supabase-js';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import {
  AccessibilityInfo,
  Animated,
  Alert,
  Linking,
  PanResponder,
  Pressable,
  processColor,
  StyleSheet,
  Text,
  type GestureResponderEvent,
  type PanResponderGestureState,
} from 'react-native';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import PlayScreen from '@/app/index';
import LibraryScreen, { shouldRemoveLibraryCardOnSwipe } from '@/app/library';
import PrivacyPolicyScreen from '@/app/privacy';
import ContactScreen from '@/app/contact';
import ImpressumScreen, { ImpressumContent } from '@/app/impressum';
import ProfileScreen from '@/app/profile';
import GuideScreen, { GuideContent } from '@/app/guide';
import { AttributionsContent } from '@/app/attributions';
import SharedPracticeScreen from '@/app/practice';
import { CompactBookCard } from '@/components/library-card';
import * as bookPosterCoverModule from '@/components/book-poster-cover';
import { AdaptationPractice } from '@/components/adaptation-practice';
import { CommonThreadDialog, distinctThreadWorks } from '@/components/common-thread-dialog';
import { bonusBooks, demoPuzzle, demoRoundDetails } from '@/test-fixtures/demo-puzzle';
import type { ProductionDailyPuzzle } from '@/lib/daily-puzzle';
import * as dailyPuzzleModule from '@/lib/daily-puzzle';
import * as supabaseModule from '@/lib/supabase';
import { queryClient } from '@/lib/query-client';
import { createScoreShareText } from '@/lib/score-sharing';
import {
  AppDataProvider,
  removeLegacyBookStatus,
  useLibraryData,
  useScores,
} from '@/providers/app-data-provider';
import type { BookCandidate, LibraryBook } from '@/data/library-data';
import { localStorage } from '@/lib/local-storage';
import { createLibraryStorage } from '@/lib/library-storage';
import { currentPuzzleDate, type DailyScore } from '@/lib/scores';
import type { PracticeScore } from '@/lib/practice-scores';
import { filterFindCandidate } from '@/data/catalogue-discovery';

describe('Find filters', () => {
  const candidate: BookCandidate = {
    isbn13: '9780000000001',
    title: 'Filtered book',
    author: 'An Author',
    genre: null,
    coverTheme: 'literary_terracotta',
    bookCoverUrl: 'https://example.invalid/cover.webp',
    numberOfPages: null,
    publicationYear: 2020,
    subjects: [],
    source: 'openlibrary_manual',
  };
  const saved: LibraryBook = {
    isbn13: candidate.isbn13,
    title: candidate.title,
    author: candidate.author,
    genre: null,
    coverTheme: 'literary_terracotta',
  };

  it('combines cover and Library membership filters', () => {
    expect(filterFindCandidate(candidate, [saved], 'yes', 'yes')).toBe(true);
    expect(filterFindCandidate(candidate, [saved], 'no', 'yes')).toBe(false);
    expect(filterFindCandidate(candidate, [], 'yes', 'no')).toBe(true);
    expect(filterFindCandidate(candidate, [], 'any', 'yes')).toBe(false);
  });

  it('skips Library identity matching for the default filter and rejected covers', () => {
    const otherEdition = { ...saved, isbn13: '9780000000002' };
    const normalize = jest.spyOn(String.prototype, 'normalize');
    try {
      expect(filterFindCandidate(candidate, [otherEdition], 'any', 'any')).toBe(true);
      expect(filterFindCandidate(candidate, [otherEdition], 'no', 'yes')).toBe(false);
      expect(normalize).not.toHaveBeenCalled();
    } finally {
      normalize.mockRestore();
    }
  });
});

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
          adaptationComparison: {
            archetype: 'REMIX',
            badgeLabel: 'Different Stories',
            recommendedOrder: 'EITHER',
            readFirstIf: 'You want the book’s shifting tests of empathy and identity.',
            watchFirstIf: 'You want the film’s focused detective mystery.',
            oneLineVerdict: 'Shared questions, substantially different story mechanics.',
            contentVersion: 1,
          },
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

let mockPathname = '/library';

jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
  router: { push: mockPush },
  useLocalSearchParams: () => ({}),
  usePathname: () => mockPathname,
  useRouter: () => ({
    canGoBack: () => mockCanGoBack,
    back: mockBack,
    replace: mockReplace,
  }),
}));

jest.mock('@/lib/supabase', () => ({
  getSupabaseClient: jest.fn(() => null),
  initializeAnonymousSession: async () => undefined,
  syncOfflineMutation: async () => undefined,
  fetchDailyScores: jest.fn(async () => []),
  fetchPracticeScores: async () => [],
  deleteDailyScore: async () => undefined,
  fetchLibraryIsbns: jest.fn(async () => []),
  cancelLibraryReplacement: jest.fn(async () => false),
  cancelLibraryAdaptationUpdate: jest.fn(async () => false),
  fetchUserLibrary: jest.fn(async () => []),
  shareWallPair: jest.fn(async () => ({
    shareId: 'share-1',
    sharedAt: '2026-12-30T11:00:00.000Z',
    sharedAlias: 'Atticus 550',
    alreadyShared: false,
  })),
  restoreLibraryBookForPractice: jest.fn(async () => undefined),
  resolvePracticeAdaptation: jest.fn(async () => null),
  fetchTmdbProviders: async () => ({
    region: 'GLOBAL',
    providers: [
      { name: 'Prime Video', logoPath: null, regionCount: 42 },
      { name: 'Apple TV', logoPath: null, regionCount: 38 },
    ],
  }),
  searchBookCatalog: jest.fn(async () => [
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
      hasAdaptation: true,
      inCatalog: true,
      tmdbId: 84773,
      movieTitle: 'Project Hail Mary',
      releaseYear: 2026,
    },
  ]),
  fetchCatalogStoryPremise: jest.fn(
    async () =>
      'A weary hunter questions what it means to be human while pursuing dangerous replicants.'
  ),
  fetchBookCommonThreads: jest.fn(async () => [
    {
      mode: 'BOOK' as const,
      category: 'The Author',
      detail: 'Written by Thomas Harris',
      partner: {
        isbn13: '9780312924584',
        title: 'The Silence of the Lambs',
        author: 'Thomas Harris',
        genre: 'Thriller',
        coverTheme: 'thriller_navy',
        numberOfPages: null,
        publicationYear: 1988,
        subjects: [],
        source: 'openlibrary_manual',
        inCatalog: true,
        hasAdaptation: true,
        tmdbId: 274,
        movieTitle: 'The Silence of the Lambs',
        releaseYear: 1991,
        moviePosterPath: '/silence.jpg',
      },
    },
    {
      mode: 'MOVIE' as const,
      category: 'The Director',
      detail: 'Directed by Michael Mann',
      partner: {
        isbn13: '9780000000949',
        title: 'Heat Book',
        author: 'Someone Else',
        genre: 'Crime',
        coverTheme: 'thriller_navy',
        numberOfPages: null,
        publicationYear: 1995,
        subjects: [],
        source: 'openlibrary_manual',
        inCatalog: true,
        hasAdaptation: true,
        tmdbId: 949,
        movieTitle: 'Heat',
        releaseYear: 1995,
        moviePosterPath: '/heat.jpg',
      },
    },
  ]),
  fetchCatalogAdaptationPreview: jest.fn(async () => ({
    storyPremise:
      'A weary hunter questions what it means to be human while pursuing dangerous replicants.',
    adaptationComparison: null,
  })),
  getSurpriseBooks: jest.fn(async () => [
    {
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
    },
  ]),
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
  const puzzleDate = currentPuzzleDate();
  const playableDates = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(`${puzzleDate}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - index - 1);
    return date.toISOString().slice(0, 10);
  });
  queryClient.setQueryData(['playable-puzzle-dates', puzzleDate, 7], playableDates);
  const roundDetails = Object.fromEntries(
    Object.entries(demoRoundDetails).map(([id, details]) => [id, { ...details, tmdbId: 78 }])
  );
  const firstBonus = bonusBooks[0];
  const secondBonus = bonusBooks[1];
  queryClient.setQueryData<ProductionDailyPuzzle>(['daily-puzzle', puzzleDate], {
    id: demoPuzzle.id,
    puzzleDate,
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
        bookCoverUrl: firstBonus.bookCoverUrl,
        bookCoverPublisher: firstBonus.bookCoverPublisher,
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
        bookCoverUrl: secondBonus.bookCoverUrl,
        bookCoverPublisher: secondBonus.bookCoverPublisher,
      },
    ],
    pairMode: 'BOOK_PAIR',
  });
  return render(element, {
    wrapper: ({ children }) => (
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, right: 0, bottom: 34, left: 0 },
        }}>
        <AppDataProvider>{children}</AppDataProvider>
      </SafeAreaProvider>
    ),
  });
}

async function showLibraryList(screen: Awaited<ReturnType<typeof renderScreen>>) {
  await fireEvent.press(screen.getByRole('button', { name: 'Show list view' }));
}

async function startTodaysPuzzle() {
  const screen = await renderScreen(<PlayScreen />);
  await fireEvent.press(
    screen.getByRole('button', { name: /Play today’s puzzle|View today's results/ })
  );
  return screen;
}

describe('tab screens', () => {
  it('describes saving books and their adaptations on the welcome screen', async () => {
    const previousLandingDate = localStorage.get<string>('play-landing-seen');
    localStorage.remove('play-landing-seen');
    try {
      const screen = await renderScreen(<PlayScreen />);
      expect(screen.getByRole('button', { name: 'Open help for Play' })).toBeTruthy();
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

  it('shows the seven previous dates on the Play landing', async () => {
    const screen = await renderScreen(<PlayScreen />);
    expect(screen.getByRole('button', { name: 'Play today’s puzzle' })).toBeTruthy();
    expect(screen.getByTestId('play-history')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Play .* as practice/ })).toHaveLength(7);
    await screen.unmount();
  });

  it('only shows previous dates returned as playable by the server', async () => {
    const screen = await renderScreen(<PlayScreen />);
    await act(() =>
      queryClient.setQueryData(['playable-puzzle-dates', currentPuzzleDate(), 7], [
        '2026-12-29',
        '2026-12-28',
      ])
    );

    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /Play .* as practice/ })).toHaveLength(2)
    );
    expect(screen.queryByRole('button', { name: /Dec 27, 2026 as practice/ })).toBeNull();
    await screen.unmount();
  });

  it('plays a previous puzzle without saving a score or changing streak', async () => {
    const today = currentPuzzleDate();
    const previous = new Date(`${today}T12:00:00Z`);
    previous.setUTCDate(previous.getUTCDate() - 1);
    const previousDate = previous.toISOString().slice(0, 10);
    const screen = await renderScreen(<PlayScreen />);
    const current = queryClient.getQueryData<ProductionDailyPuzzle>(['daily-puzzle', today]);
    if (!current) throw new Error('Current puzzle fixture is unavailable');
    queryClient.setQueryData(['daily-puzzle', previousDate], {
      ...current,
      id: 'archive-test',
      puzzleDate: previousDate,
      puzzle: { ...current.puzzle, id: 'archive-test' },
    });
    const scoresBefore = localStorage.get('daily-scores-v1');

    await fireEvent.press(screen.getAllByRole('button', { name: /Play .* as practice/ })[0]);
    expect(screen.getByText('Practice')).toBeTruthy();
    expect(screen.getByText('Round 1 of 5')).toBeTruthy();
    for (let round = 0; round < 5; round += 1) {
      await fireEvent.press(screen.getAllByLabelText(/Answer A:/)[0]);
      if (round < 4) {
        await fireEvent.press(
          screen.getByRole('button', { name: `Next round (${round + 2} of 5)` })
        );
      }
    }
    await fireEvent.press(screen.getByRole('button', { name: 'Start bonus round' }));
    await fireEvent.press(
      screen.getByLabelText('Bonus answer A: The Setting — Hostile other worlds')
    );
    await fireEvent.press(screen.getByRole('button', { name: 'See practice result' }));

    expect(screen.getByText('18 / 18 PTS')).toBeTruthy();
    expect(screen.getByText('Practice · score not saved')).toBeTruthy();
    expect(localStorage.get('daily-scores-v1')).toEqual(scoresBefore);
    await fireEvent.press(screen.getByRole('button', { name: 'Close practice result' }));
    expect(screen.getByTestId('play-history')).toBeTruthy();
  });

  it('renders the Play screen', async () => {
    const screen = await startTodaysPuzzle();
    const { getAllByText, getByLabelText, getByTestId, getByText, queryByLabelText, queryByText } =
      screen;
    expect(
      StyleSheet.flatten(getByTestId('play-scroll-view').props.contentContainerStyle)
    ).toMatchObject({
      paddingHorizontal: 16,
      padding: 24,
    });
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
    expect(getByText('Film: Blade Runner · 1982')).toBeTruthy();
    expect(getByText('Dir. Ridley Scott')).toBeTruthy();
    expect(queryByLabelText('Practice Do Androids Dream of Electric Sheep?')).toBeNull();
    expect(queryByLabelText(/Recommendation for/)).toBeNull();
    expect(
      getByText('A weary hunter questions humanity while pursuing engineered fugitives.')
    ).toBeTruthy();
    expect(queryByText(/A weary hunter questions what it means/)).toBeNull();
  });

  it('keeps character details in the cast avatars after a wrong answer', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    const screen = await startTodaysPuzzle();

    expect(screen.queryByText('Characters: Rick Deckard & Rachael')).toBeNull();
    await fireEvent.press(
      screen.getByLabelText("Answer B: A young heir fights for control of a desert world's fate.")
    );

    expect(screen.getByText('× Not quite · +0 pts')).toBeTruthy();
    expect(announce).toHaveBeenCalledWith('Not quite. 0 points.');
    expect(screen.queryByText('Characters: Rick Deckard & Rachael')).toBeNull();
    expect(screen.getByText("What is the story's one-line premise?")).toBeTruthy();
    expect(screen.getAllByLabelText('Blade Runner poster')).toHaveLength(1);
    expect(screen.queryByText('Cast: Harrison Ford, Sean Young')).toBeNull();
    expect(screen.getByRole('button', { name: 'View Harrison Ford as Rick Deckard' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View Sean Young as Rachael' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Need a clue?' })).toBeNull();
    expect(screen.queryByLabelText(/Answer [ABC]:/)).toBeNull();
    expect(
      screen.getByText('A weary hunter questions humanity while pursuing engineered fugitives.')
    ).toBeTruthy();
    announce.mockRestore();
  });

  it('saves a revealed book without a reading status', async () => {
    const original = createLibraryStorage().read();
    createLibraryStorage().write([]);
    const screen = await startTodaysPuzzle();
    await fireEvent.press(screen.getByLabelText(/Answer A:/));
    await fireEvent.press(screen.getByRole('button', { name: 'Add to library' }));
    expect(
      screen.getByRole('button', { name: '✓ Added to library' }).props.accessibilityState.disabled
    ).toBe(true);
    await waitFor(() => {
      const saved = createLibraryStorage().read() ?? [];
      expect(saved).toHaveLength(1);
      expect(saved[0]).not.toHaveProperty('status');
      expect(saved[0].recommendation).toBeNull();
    });
    await screen.unmount();
    if (original) createLibraryStorage().write(original);
  });

  it('unlocks hints and progresses the full Play flow', async () => {
    const screen = await startTodaysPuzzle();

    const clueToggle = screen.getByRole('button', { name: 'Need a clue?' });
    expect(clueToggle.props.accessibilityState).toEqual({ expanded: false });
    await fireEvent.press(clueToggle);
    expect(clueToggle.props.accessibilityState).toEqual({ expanded: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Unlock · -1 pt' }));
    expect(screen.getByText('Dystopian 2019 Los Angeles')).toBeTruthy();
    expect(screen.getByText('Film: Blade Runner · 1982')).toBeTruthy();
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
    const bonusCover = `${bonusBooks[0].title}, by ${bonusBooks[0].author}, ${bonusBooks[0].genre}`;
    expect(screen.queryByLabelText(bonusCover)).toBeNull();
    expect(screen.getByLabelText('Dune book cover')).toBeTruthy();
    expect(screen.getByLabelText('The Martian book cover')).toBeTruthy();
    expect(screen.queryByText('Cover: Ace Books')).toBeNull();
    expect(screen.queryByText('Cover: Crown')).toBeNull();

    await fireEvent.press(
      screen.getByLabelText('Bonus answer A: The Setting — Hostile other worlds')
    );
    expect(screen.getByText('What do these two works have in common?')).toBeTruthy();
    expect(screen.getByLabelText('Dune book cover')).toBeTruthy();
    expect(screen.getByText('Common thread found!')).toBeTruthy();
    expect(screen.queryByLabelText(/Bonus answer [ABC]:/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'See daily score' }));
    expect(screen.getByText('17 / 18 PTS')).toBeTruthy();
    expect(screen.getByText(/I scored 17\/18 📖🎬/)).toBeTruthy();
    expect(screen.getByLabelText('Adaptle Daily complete header')).toBeTruthy();
    expect(
      StyleSheet.flatten(screen.getByTestId('scorecard-scroll-view').props.contentContainerStyle)
    ).toMatchObject({ padding: 24 });
    expect(
      StyleSheet.flatten(screen.getByTestId('scorecard-scroll-view').props.contentContainerStyle)
        .paddingHorizontal
    ).toBeUndefined();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText(/books? saved to your shelf today/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Like daily score' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dislike daily score' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Share daily score card' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close daily score' })).toBeTruthy();
  });

  it('renders the Library screen without profile links', async () => {
    const screen = await renderScreen(<LibraryScreen />);
    await showLibraryList(screen);
    const filter = screen.getByRole('button', { name: 'All 1' });
    const filterHeight = StyleSheet.flatten(filter.props.style).minHeight;
    expect(filterHeight).toBe(36);
    expect(filterHeight + 2 * filter.props.hitSlop).toBeGreaterThanOrEqual(44);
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
    expect(
      StyleSheet.flatten(screen.getByTestId('library-list').props.contentContainerStyle)
    ).toMatchObject({ padding: 24, paddingHorizontal: 16 });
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
      screen.getByRole('button', {
        name: 'More actions for Do Androids Dream of Electric Sheep?',
      })
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Play Do Androids Dream of Electric Sheep?' })
    ).toBeNull();
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Recommendation for Do Androids Dream of Electric Sheep?: book',
      })
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Clear recommendation' }));
  });

  it('uses an explicit confirmation dialog before sharing a Library pair to the Wall', async () => {
    const original = createLibraryStorage().read();
    createLibraryStorage().write([
      {
        ...removeLegacyBookStatus(original[0]),
        publicationYear: 1968,
        bookCoverUrl: 'https://example.invalid/androids.webp',
        director: 'Ridley Scott',
        storyPremise: 'A weary hunter pursues engineered fugitives.',
      },
    ]);
    try {
      const screen = await renderScreen(<LibraryScreen />);

      await fireEvent.press(
        screen.getByRole('button', {
          name: /More actions for Do Androids Dream of Electric Sheep/,
        })
      );
      await fireEvent.press(
        screen.getByRole('button', {
          name: 'Share Do Androids Dream of Electric Sheep? to Wall',
        })
      );

      expect(await screen.findByText('Share to the Wall?')).toBeTruthy();
      expect(supabaseModule.shareWallPair).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByRole('button', { name: 'Confirm share to Wall' }));

      await waitFor(() =>
        expect(supabaseModule.shareWallPair).toHaveBeenCalledWith(
          '9780345404473',
          'Atticus 550'
        )
      );
    } finally {
      createLibraryStorage().write(original);
    }
  });

  it.each(['grid', 'list'])(
    'searches Library by book title, movie title and author in %s view',
    async (viewMode) => {
      const screen = await renderScreen(<LibraryScreen />);
      if (viewMode === 'list') await showLibraryList(screen);
      await fireEvent.press(screen.getByRole('button', { name: 'Search my library' }));
      const input = screen.getByLabelText('Search my library');

      for (const query of ['electric sheep', '  bLaDe rUnNeR  ', 'philip k. dick']) {
        await fireEvent.changeText(input, query);
        expect(screen.getByTestId('library-book-9780345404473')).toBeTruthy();
        expect(screen.queryByText('No matching books')).toBeNull();
      }

      await fireEvent.changeText(input, 'missing adaptation');
      expect(screen.queryByTestId('library-book-9780345404473')).toBeNull();
      expect(screen.getByText('No matching books')).toBeTruthy();
    }
  );

  it('opens a Library premise preview without opening recommendations or comparisons', async () => {
    const screen = await renderScreen(<LibraryScreen />);
    await fireEvent.press(
      screen.getByRole('button', { name: /More actions for .*Electric Sheep/ })
    );
    await fireEvent.press(screen.getByRole('button', { name: /Premise for .*Electric Sheep/ }));
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(2);
    expect(
      await screen.findByRole('button', { name: /Story premise: A weary hunter/ })
    ).toBeTruthy();
    expect(screen.queryByText('Different Stories')).toBeNull();
    expect(screen.queryByText('Either order')).toBeNull();
    expect(screen.queryByText('REMIX')).toBeNull();
    expect(screen.queryByText('Which would you recommend?')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Close premise' }));
    expect(screen.queryByRole('button', { name: /Story premise:/ })).toBeNull();
    await fireEvent.press(
      screen.getByRole('button', { name: /Recommendation for .*Electric Sheep/ })
    );
    expect(screen.getByText('Which would you recommend?')).toBeTruthy();
  });

  it('clearly marks the selected Library filter as it changes', async () => {
    const screen = await renderScreen(<LibraryScreen />);
    const labels = ['All 1', 'Unrated 1', 'Book 0', 'Movie 0'];

    for (const selectedLabel of labels) {
      await fireEvent.press(screen.getByRole('button', { name: selectedLabel }));
      for (const label of labels) {
        const button = screen.getByRole('button', { name: label });
        const selected = label === selectedLabel;
        expect(button.props.accessibilityState.selected).toBe(selected);
        const buttonStyle = StyleSheet.flatten(button.props.style);
        const textStyle = StyleSheet.flatten(within(button).getByText(label).props.style);
        if (selected) {
          expect(buttonStyle).toMatchObject({
            backgroundColor: '#FFFFFF',
            borderColor: '#173E32',
            borderWidth: 2,
          });
          expect(textStyle.color).toBe('#173E32');
        } else {
          expect(buttonStyle.backgroundColor).not.toBe('#FFFFFF');
          expect(textStyle.color).toBe('#FFFFFF');
        }
      }
    }
  });

  it.each([0, 5, 12, 17])(
    'shows the remaining batch accurately for a %i-book Library',
    async (size) => {
      const original = createLibraryStorage().read() ?? [];
      const books: LibraryBook[] = Array.from({ length: size }, (_, index) => ({
        ...removeLegacyBookStatus(original[0]),
        isbn13: `978${String(index).padStart(10, '0')}`,
        title: `Small shelf book ${index}`,
      }));
      createLibraryStorage().write(books);
      try {
        const screen = await renderScreen(<LibraryScreen />);
        const offeredBooks = () => screen.getByTestId('library-list').props.data.flat();
        expect(offeredBooks()).toEqual(books.slice(0, 12));
        if (size > 12) {
          await fireEvent.press(screen.getByRole('button', { name: 'Show 5 more' }));
          expect(offeredBooks()).toEqual(books);
        }
        expect(screen.queryByRole('button', { name: /Show \d+ more/ })).toBeNull();
        await screen.unmount();
      } finally {
        createLibraryStorage().write(original);
      }
    }
  );

  it('skips unchanged sync commits and persists only changed books', async () => {
    const original = createLibraryStorage().read();
    const originalQueue = localStorage.get('offline-mutations');
    localStorage.set('offline-mutations', []);
    const shelf = Array.from({ length: 3 }, (_, index) => ({
      ...removeLegacyBookStatus(original[0]),
      isbn13: `978${String(index).padStart(10, '0')}`,
    }));
    createLibraryStorage().write(shelf);
    let observedBooks: LibraryBook[] = [];
    let renders = 0;
    function RefreshLibrary() {
      const { books, refreshLibrary } = useLibraryData();
      observedBooks = books;
      renders += 1;
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh shelf"
          onPress={refreshLibrary}
        />
      );
    }
    const fetchLibrary = jest
      .spyOn(supabaseModule, 'fetchUserLibrary')
      .mockImplementation(async () => JSON.parse(JSON.stringify(shelf)));
    const writes = jest.spyOn(localStorage, 'set');
    try {
      const screen = await renderScreen(<RefreshLibrary />);
      const initialBooks = observedBooks;
      const initialRenders = renders;
      writes.mockClear();
      await fireEvent.press(screen.getByRole('button', { name: 'Refresh shelf' }));
      expect(observedBooks === initialBooks).toBe(true);
      expect(renders).toBe(initialRenders);
      expect(writes.mock.calls.filter(([key]) => key.startsWith('library-'))).toEqual([]);

      fetchLibrary.mockResolvedValueOnce(
        shelf.map((book, index) => (index === 1 ? { ...book, recommendation: 'MOVIE' } : book))
      );
      await fireEvent.press(screen.getByRole('button', { name: 'Refresh shelf' }));
      expect(observedBooks[0] === initialBooks[0]).toBe(true);
      expect(observedBooks[1] === initialBooks[1]).toBe(false);
      expect(observedBooks[2] === initialBooks[2]).toBe(true);
      expect(
        writes.mock.calls.filter(([key]) => key.startsWith('library-')).map(([key]) => key)
      ).toEqual([`library-book-v2:${shelf[1].isbn13}:1`, 'library-index-v2']);
      expect(createLibraryStorage().read()[1].recommendation).toBe('MOVIE');
      await screen.unmount();
    } finally {
      writes.mockRestore();
      fetchLibrary.mockRestore();
      createLibraryStorage().write(original);
      if (originalQueue) localStorage.set('offline-mutations', originalQueue);
      else localStorage.remove('offline-mutations');
    }
  });

  it('opens in three-column posters and keeps filters and search when switching to the list', async () => {
    const original = createLibraryStorage().read() ?? [];
    const gridBooks: LibraryBook[] = [
      { ...original[0], recommendation: 'BOOK' },
      ...[1, 2, 3].map((id) => ({
        isbn13: `978000000000${id}`,
        title: `Grid book ${id}`,
        author: 'An Author',
        genre: null,
        coverTheme: 'literary_terracotta' as const,
      })),
    ];
    createLibraryStorage().write(gridBooks);
    const screen = await renderScreen(<LibraryScreen />);
    try {
      const toggle = screen.getByRole('button', { name: 'Show list view' });
      const search = screen.getByRole('button', { name: 'Search my library' });
      const help = screen.getByRole('button', { name: 'Open help for Library' });
      expect(toggle.parent).toBe(search.parent);
      expect(help.parent).toBe(search.parent);
      expect(toggle.parent?.children.indexOf(toggle)).toBeLessThan(
        search.parent?.children.indexOf(search) ?? -1
      );
      expect(search.parent?.children.indexOf(search)).toBeLessThan(
        help.parent?.children.indexOf(help) ?? -1
      );
      expect(
        StyleSheet.flatten(screen.getByTestId('library-list').props.contentContainerStyle)
      ).toMatchObject({ padding: 24, paddingHorizontal: 16 });
      const tiles = screen.getAllByTestId(/^library-book-/);
      expect(tiles).toHaveLength(4);
      expect(tiles[0].parent).toBe(tiles[1].parent);
      expect(tiles[0].parent).toBe(tiles[2].parent);
      expect(tiles[0].parent).not.toBe(tiles[3].parent);
      expect(screen.getByLabelText('Blade Runner poster')).toBeTruthy();
      expect(screen.getAllByLabelText('No screen adaptation available')).toHaveLength(3);
      expect(screen.queryByText('Film: Blade Runner (1982)')).toBeNull();
      const actionBand = screen.getByTestId(`library-grid-action-band-${gridBooks[0].isbn13}`);
      expect(StyleSheet.flatten(actionBand.props.style)).toMatchObject({
        flexDirection: 'row',
        justifyContent: 'space-between',
        minHeight: 28,
      });
      expect(
        within(actionBand)
          .getAllByRole('button')
          .map((button) => button.props.accessibilityLabel)
      ).toEqual([
        'Recommendation for Do Androids Dream of Electric Sheep?: book',
        'More actions for Do Androids Dream of Electric Sheep?',
      ]);
      expect(screen.queryByTestId(`library-swipe-${gridBooks[0].isbn13}`)).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: 'More actions for Grid book 1' }));
      expect(
        screen.getByRole('button', { name: 'Play Grid book 1' }).props.accessibilityState.disabled
      ).toBe(true);
      await fireEvent.press(screen.getByLabelText('Close actions for Grid book 1'));

      await fireEvent.press(screen.getByRole('button', { name: 'Book 1' }));
      expect(screen.getAllByTestId(/^library-book-/)).toHaveLength(1);
      await fireEvent.press(screen.getByRole('button', { name: 'All 4' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Search my library' }));
      await fireEvent.changeText(screen.getByLabelText('Search my library'), 'Grid book 3');
      expect(screen.getAllByTestId(/^library-book-/)).toHaveLength(1);
      await fireEvent.press(screen.getByRole('button', { name: 'Show list view' }));
      expect(screen.getByText('Grid book 3')).toBeTruthy();
      expect(screen.getByLabelText('Search my library').props.value).toBe('Grid book 3');
      expect(screen.getByTestId('library-swipe-9780000000003')).toBeTruthy();
    } finally {
      await screen.unmount();
      createLibraryStorage().write(original);
    }
  });

  it('keeps premise previews, recommendations, practice, and haptics in Library grid view', async () => {
    const original = createLibraryStorage().read() ?? [];
    const practice = jest.spyOn(dailyPuzzleModule, 'fetchAdaptationPractice').mockResolvedValue({
      details: { ...demoRoundDetails['blade-runner'], tmdbId: 78 },
      choices: [...demoPuzzle.rounds[0].choices],
      correctChoiceId: demoPuzzle.rounds[0].correctChoiceId,
    });
    const screen = await renderScreen(<LibraryScreen />);
    try {
      await fireEvent.press(
        screen.getByRole('button', { name: /More actions for .*Electric Sheep/ })
      );
      await fireEvent.press(screen.getByRole('button', { name: /Premise for .*Electric Sheep/ }));
      expect(
        await screen.findByRole('button', { name: /Story premise: A weary hunter/ })
      ).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Close premise' }));
      await fireEvent.press(
        screen.getByRole('button', { name: /Recommendation for .*Electric Sheep/ })
      );
      await fireEvent.press(screen.getByRole('button', { name: 'Recommend book' }));
      expect(
        screen.getByRole('button', { name: /Recommendation for .*Electric Sheep.*: book/ })
      ).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('button', { name: /More actions for .*Electric Sheep/ })
      );
      await fireEvent.press(screen.getByRole('button', { name: /Play .*Electric Sheep/ }));
      expect(await screen.findByTestId('question-work-card')).toBeTruthy();
      expect(Haptics.selectionAsync).toHaveBeenCalledTimes(5);
      await fireEvent.press(screen.getByRole('button', { name: 'Close practice' }));
      expect(screen.getByRole('button', { name: 'Show list view' })).toBeTruthy();
    } finally {
      await screen.unmount();
      practice.mockRestore();
      createLibraryStorage().write(original);
    }
  });

  it('migrates cached reading statuses without losing books or recommendations', async () => {
    const original = createLibraryStorage().read() ?? [];
    localStorage.remove('library-index-v2');
    localStorage.set('library-v1', [
      { ...original[0], status: 'FINISHED', recommendation: 'BOOK' },
    ]);
    const screen = await renderScreen(<LibraryScreen />);
    expect(await screen.findByRole('button', { name: 'Book 1' })).toBeTruthy();
    await waitFor(() => {
      const saved = createLibraryStorage().read() ?? [];
      expect(saved).toHaveLength(1);
      expect(saved[0]).not.toHaveProperty('status');
      expect(saved[0].recommendation).toBe('BOOK');
    });
    await screen.unmount();
    createLibraryStorage().write(original);
  });

  it('filters both recommendations inclusively and disables unavailable options', async () => {
    const original = createLibraryStorage().read() ?? [];
    const adapted = { ...original[0], recommendation: null };
    const manual: LibraryBook = {
      isbn13: '9780000000009',
      title: 'Unadapted book',
      author: 'An Author',
      genre: null,
      coverTheme: 'literary_terracotta',
    };
    createLibraryStorage().write([adapted, manual]);
    let screen = await renderScreen(<LibraryScreen />);
    await showLibraryList(screen);
    expect(await screen.findByText('Unadapted book')).toBeTruthy();
    expect(screen.getByText('Film: No known adaptation')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'More actions for Unadapted book' }));
    expect(
      screen.getByRole('button', { name: 'Play Unadapted book' }).props.accessibilityState.disabled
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
    await showLibraryList(screen);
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
    createLibraryStorage().write(original);
  });

  it('shows the guest identity and legal links on Profile', async () => {
    const screen = await renderScreen(<ProfileScreen />);
    expect(
      StyleSheet.flatten(screen.getByTestId('profile-scroll-view').props.contentContainerStyle)
    ).toMatchObject({ padding: 24, paddingHorizontal: 16 });
    expect(await screen.findByText('Atticus 550')).toBeTruthy();
    expect(screen.queryByText('Supabase user ID')).toBeNull();
    expect(screen.queryByText('00000000-0000-4000-8000-000000000001')).toBeNull();
    expect(screen.getByText('GUEST')).toBeTruthy();
    expect(screen.getByText('Puzzle total points')).toBeTruthy();
    expect(screen.getByText('Puzzles completed')).toBeTruthy();
    expect(screen.getByText('Day streak')).toBeTruthy();
    expect(screen.getByText('Practice total points')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Contact' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open help for Profile' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'User guide' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Privacy Policy' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Attributions' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Impressum' })).toBeTruthy();
    const linkOrder = screen
      .getAllByRole('button')
      .map((button) => button.props.accessibilityLabel)
      .filter((label) =>
        ['User guide', 'Contact', 'Privacy Policy', 'Attributions', 'Impressum'].includes(label)
      );
    expect(linkOrder).toEqual([
      'User guide',
      'Contact',
      'Privacy Policy',
      'Attributions',
      'Impressum',
    ]);
  });

  it('shows a concise user guide with Play, Wall, Library, and Profile guidance', async () => {
    const onBack = jest.fn();
    const screen = await render(<GuideContent onBack={onBack} />);

    expect(screen.getByText('User guide')).toBeTruthy();
    expect(screen.getByLabelText('Play guide section')).toBeTruthy();
    expect(screen.getByLabelText('Wall guide section')).toBeTruthy();
    expect(screen.getByLabelText('Library guide section')).toBeTruthy();
    expect(screen.getByLabelText('Profile and progress guide section')).toBeTruthy();
    expect(screen.getByText(/five rounds and the Common Thread bonus/)).toBeTruthy();
    expect(screen.getByText(/Search the entire catalogue/)).toBeTruthy();
    expect(screen.getByText(/switch grid\/list view/)).toBeTruthy();
    expect(screen.getByText(/Complete pairs can be shared once/)).toBeTruthy();
    expect(
      screen.getByText(
        'Look for the ? button in Wall, Library, Profile, or the Play welcome card.'
      )
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '← Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('shows accessible API attributions and provider links on the shared page', async () => {
    const openUrl = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const onBack = jest.fn();
    const screen = await render(<AttributionsContent onBack={onBack} />);

    expect(screen.getByText('Attributions')).toBeTruthy();
    expect(screen.getByLabelText('Official The Movie Database logo')).toBeTruthy();
    expect(
      screen.getByText('This product uses the TMDB API but is not endorsed or certified by TMDB.')
    ).toBeTruthy();
    expect(screen.getByText('ISBNdb')).toBeTruthy();
    expect(screen.getByText('Hardcover')).toBeTruthy();
    expect(
      screen.getByText(
        /Matching edition images and bibliographic data may be supplied by Hardcover/
      )
    ).toBeTruthy();
    expect(screen.getByLabelText('Powered by Google')).toBeTruthy();

    const links = [
      ['Visit The Movie Database (TMDB)', 'https://www.themoviedb.org/'],
      ['Visit ISBNdb', 'https://isbndb.com/'],
      ['Visit Google Books', 'https://books.google.com/'],
      ['Visit Open Library', 'https://openlibrary.org/'],
      ['Visit Hardcover', 'https://hardcover.app/'],
    ] as const;
    for (const [label, url] of links) {
      const link = screen.getByRole('link', { name: label });
      expect(StyleSheet.flatten(link.props.style).minHeight).toBeGreaterThanOrEqual(44);
      await fireEvent.press(link);
      expect(openUrl).toHaveBeenCalledWith(url);
    }

    await fireEvent.press(screen.getByRole('button', { name: 'Back to Profile' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    openUrl.mockRestore();
  });

  it('allows the guest alias to be changed locally', async () => {
    const screen = await renderScreen(<ProfileScreen />);
    await screen.findByText('Atticus 550');
    await fireEvent.press(screen.getByRole('button', { name: 'Change' }));
    await fireEvent.changeText(screen.getByLabelText('Guest alias'), 'Jane Eyre');
    await fireEvent.press(screen.getByRole('button', { name: 'Save alias' }));
    expect(await screen.findByText('Jane Eyre')).toBeTruthy();
  });

  it('closes unanswered Practice using the scorecard-style Close action', async () => {
    const previousScores = localStorage.get('practice-scores-v1') ?? [];
    const details = { ...demoRoundDetails['blade-runner'], tmdbId: 78 };
    const practice = jest.spyOn(dailyPuzzleModule, 'fetchAdaptationPractice').mockResolvedValue({
      details,
      choices: [...demoPuzzle.rounds[0].choices],
      correctChoiceId: demoPuzzle.rounds[0].correctChoiceId,
    });
    const onClose = jest.fn();
    const screen = await renderScreen(
      <AdaptationPractice
        isbn13={details.isbn13}
        title={details.title}
        author={details.author}
        onClose={onClose}
      />
    );
    const close = await screen.findByRole('button', { name: 'Close practice' });
    expect(StyleSheet.flatten(close.props.style).backgroundColor).toBe('transparent');
    expect(screen.queryByRole('button', { name: 'Cancel practice' })).toBeNull();
    await fireEvent.press(close);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
    expect(localStorage.get('practice-scores-v1')).toEqual(previousScores);
    practice.mockRestore();
  });

  it('uses premise selection for library adaptation practice', async () => {
    const previousScores = localStorage.get<unknown[]>('practice-scores-v1') ?? [];
    const details = { ...demoRoundDetails['blade-runner'], tmdbId: 78 };
    const practiceSpy = jest.spyOn(dailyPuzzleModule, 'fetchAdaptationPractice').mockResolvedValue({
      details,
      choices: [...demoPuzzle.rounds[0].choices],
      correctChoiceId: demoPuzzle.rounds[0].correctChoiceId,
    });
    const screen = await renderScreen(<LibraryScreen />);

    await fireEvent.press(
      screen.getByRole('button', {
        name: 'More actions for Do Androids Dream of Electric Sheep?',
      })
    );
    await fireEvent.press(
      screen.getByRole('button', { name: 'Play Do Androids Dream of Electric Sheep?' })
    );
    expect(await screen.findByText("What is the story's one-line premise?")).toBeTruthy();
    const workCard = within(screen.getByTestId('question-work-card'));
    expect(workCard.getByText('Do Androids Dream of Electric Sheep?')).toBeTruthy();
    expect(workCard.getByText('Film: Blade Runner · 1982')).toBeTruthy();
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
    expect(screen.getByTestId('question-work-card')).toBeTruthy();
    expect(screen.getByText("What is the story's one-line premise?")).toBeTruthy();
    expect(
      within(screen.getByTestId('question-work-card').parent!).getAllByLabelText(
        'Blade Runner poster'
      )
    ).toHaveLength(1);
    expect(screen.queryByText('Cast: Harrison Ford, Sean Young')).toBeNull();
    expect(screen.getByRole('button', { name: 'View Harrison Ford as Rick Deckard' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View Sean Young as Rachael' })).toBeTruthy();
    expect(screen.queryByText('Characters: Rick Deckard & Rachael')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Need a clue?' })).toBeNull();
    expect(screen.queryByLabelText(/Answer [ABC]:/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel practice' })).toBeNull();
    expect(screen.getByText('+1 / 3 practice points')).toBeTruthy();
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

    await waitFor(() => {
      expect(localStorage.get<unknown[]>('practice-scores-v1')).toHaveLength(
        previousScores.length + 1
      );
    });

    await fireEvent.press(screen.getByRole('button', { name: /Story premise:/ }));
    expect(localStorage.get<unknown[]>('practice-scores-v1')).toHaveLength(
      previousScores.length + 1
    );

    practiceSpy.mockRestore();
  });

  it('loads canonical premise metadata when a Wall-saved Library item starts Play', async () => {
    const original = createLibraryStorage().read() ?? [];
    const {
      settingHint: _settingHint,
      characterHint: _characterHint,
      premiseShort: _premiseShort,
      premiseDecoys: _premiseDecoys,
      premiseKeywords: _premiseKeywords,
      ...wallSaved
    } = original[0];
    const details = { ...demoRoundDetails['blade-runner'], tmdbId: 78 };
    const practiceSpy = jest.spyOn(dailyPuzzleModule, 'fetchAdaptationPractice').mockResolvedValue({
      details,
      choices: [...demoPuzzle.rounds[0].choices],
      correctChoiceId: demoPuzzle.rounds[0].correctChoiceId,
    });
    createLibraryStorage().write([wallSaved]);

    try {
      const screen = await renderScreen(<LibraryScreen />);
      await fireEvent.press(
        screen.getByRole('button', {
          name: 'More actions for Do Androids Dream of Electric Sheep?',
        })
      );
      const play = screen.getByRole('button', {
        name: 'Play Do Androids Dream of Electric Sheep?',
      });
      expect(play.props.accessibilityState.disabled).toBe(false);

      await fireEvent.press(play);
      expect(await screen.findByText("What is the story's one-line premise?")).toBeTruthy();
      expect(practiceSpy).toHaveBeenCalledWith(
        details.isbn13,
        details.title,
        details.author,
        details.tmdbId,
        undefined,
        expect.any(AbortSignal)
      );
      await screen.unmount();
    } finally {
      practiceSpy.mockRestore();
      createLibraryStorage().write(original);
    }
  });

  it('restores a local-only library book and retries its practice lookup', async () => {
    const details = { ...demoRoundDetails['blade-runner'], tmdbId: 78 };
    const practiceSpy = jest
      .spyOn(dailyPuzzleModule, 'fetchAdaptationPractice')
      .mockRejectedValueOnce(
        new dailyPuzzleModule.PuzzleUnavailableError(
          'This book does not have a playable screen adaptation.'
        )
      )
      .mockResolvedValueOnce({
        details,
        choices: [...demoPuzzle.rounds[0].choices],
        correctChoiceId: demoPuzzle.rounds[0].correctChoiceId,
      });
    const screen = await renderScreen(<LibraryScreen />);
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'More actions for Do Androids Dream of Electric Sheep?',
      })
    );
    await fireEvent.press(
      screen.getByRole('button', { name: 'Play Do Androids Dream of Electric Sheep?' })
    );
    expect(await screen.findByText("What is the story's one-line premise?")).toBeTruthy();
    expect(supabaseModule.restoreLibraryBookForPractice).toHaveBeenCalledWith(
      details.isbn13,
      expect.any(AbortSignal),
      null
    );
    expect(practiceSpy).toHaveBeenCalledTimes(2);
    practiceSpy.mockRestore();
    jest.mocked(supabaseModule.restoreLibraryBookForPractice).mockClear();
  });

  it('keeps a wrong practice result inline when cast and characters are unavailable', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    const previousScores = localStorage.get<unknown[]>('practice-scores-v1') ?? [];
    const details = {
      ...demoRoundDetails['blade-runner'],
      isbn13: '9780000000009',
      cast: '',
      characters: '',
      tmdbId: 78,
    };
    const practiceSpy = jest.spyOn(dailyPuzzleModule, 'fetchAdaptationPractice').mockResolvedValue({
      details,
      choices: [...demoPuzzle.rounds[0].choices],
      correctChoiceId: demoPuzzle.rounds[0].correctChoiceId,
    });
    const onClose = jest.fn();
    const screen = await renderScreen(
      <AdaptationPractice
        isbn13={details.isbn13}
        title={details.title}
        author={details.author}
        onClose={onClose}
      />
    );
    await fireEvent.press(await screen.findByLabelText(/Answer B:/));
    expect(screen.getByTestId('question-work-card')).toBeTruthy();
    expect(screen.getByText('Not quite this time')).toBeTruthy();
    expect(announce).toHaveBeenCalledWith('Not quite this time. 0 practice points.');
    expect(screen.getByText('+0 / 3 practice points')).toBeTruthy();
    expect(screen.queryByText(/^Cast:/)).toBeNull();
    expect(screen.queryByText(/^Characters:/)).toBeNull();
    expect(screen.queryByLabelText(/Answer [ABC]:/)).toBeNull();
    await waitFor(() => {
      expect(localStorage.get<unknown[]>('practice-scores-v1')).toHaveLength(
        previousScores.length + 1
      );
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Close practice' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    practiceSpy.mockRestore();
    announce.mockRestore();
  });

  it('reconciles an already-committed replacement before cancelling its retry', async () => {
    const original = createLibraryStorage().read();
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
    createLibraryStorage().write([saved]);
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
    expect(createLibraryStorage().read()).toEqual([replacement]);
    await screen.unmount();
    if (original) createLibraryStorage().write(original);
    if (originalQueue) localStorage.set('offline-mutations', originalQueue);
    else localStorage.remove('offline-mutations');
  });

  it('does not reintroduce a removed book from a stale library refresh', async () => {
    const original = createLibraryStorage().read();
    const originalQueue = localStorage.get('offline-mutations');
    const saved: LibraryBook = {
      isbn13: '9780000000009',
      title: 'Dune',
      author: 'Frank Herbert',
      genre: null,
      coverTheme: 'fantasy_plum',
    };
    createLibraryStorage().write([saved]);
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
    expect(createLibraryStorage().read()).toEqual([]);
    await screen.unmount();
    if (original) createLibraryStorage().write(original);
    if (originalQueue) localStorage.set('offline-mutations', originalQueue);
    else localStorage.remove('offline-mutations');
  });

  it('keeps pending-update identities and Library context stable across a score-only sync', async () => {
    const keys = ['offline-mutations', 'daily-scores-v1', 'practice-scores-v1'];
    const original = keys.map((key) => [key, localStorage.get(key)] as const);
    keys.forEach((key) => localStorage.set(key, []));
    const client = createClient('https://test.invalid', 'test-key', {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const getUser = jest.spyOn(client.auth, 'getUser').mockResolvedValue({
      data: {
        user: {
          id: 'test-user',
          aud: 'authenticated',
          app_metadata: {},
          user_metadata: {},
          created_at: '2026-11-20T00:00:00.000Z',
        },
      },
      error: null,
    });
    const getClient = jest.mocked(supabaseModule.getSupabaseClient).mockReturnValue(client);
    const fetchScores = jest.mocked(supabaseModule.fetchDailyScores);
    fetchScores.mockClear();
    const environment = jest.replaceProperty(process.env, 'NODE_ENV', 'development');
    let current!: ReturnType<typeof useLibraryData>;
    function Probe() {
      const library = useLibraryData();
      const { saveScore } = useScores();
      useEffect(() => {
        current = library;
      }, [library]);
      return (
        <>
          <Text>{library.isLibraryLoading ? 'Syncing probe' : 'Probe ready'}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              saveScore({
                puzzleDate: '2026-11-20',
                puzzleNumber: '1',
                totalPoints: 15,
                roundBreakdown: [3, 2, 1, 3, 3, 3],
                completedAt: '2026-11-20T18:00:00.000Z',
              })
            }>
            <Text>Save probe score</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={library.retrySync}>
            <Text>Sync probe</Text>
          </Pressable>
        </>
      );
    }
    let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
    try {
      screen = await renderScreen(<Probe />);
      await screen.findByText('Probe ready');
      const initial = current;
      await fireEvent.press(screen.getByRole('button', { name: 'Save probe score' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Sync probe' }));
      await waitFor(() => expect(fetchScores).toHaveBeenCalledTimes(2));
      expect(localStorage.get('offline-mutations')).toEqual([]);
      expect(getUser).toHaveBeenCalledTimes(1);
      expect(current.pendingUpdateIsbns).toBe(initial.pendingUpdateIsbns);
      expect(current.pendingUpdateBooks).toBe(initial.pendingUpdateBooks);
      expect(current).toBe(initial);
    } finally {
      await screen?.unmount();
      environment.restore();
      getClient.mockReturnValue(null);
      getUser.mockRestore();
      fetchScores.mockClear();
      original.forEach(([key, value]) => {
        if (value === null) localStorage.remove(key);
        else localStorage.set(key, value);
      });
    }
  });

  it('skips score context changes and storage writes for duplicate saves but persists new scores', async () => {
    const keys = ['offline-mutations', 'daily-scores-v1', 'practice-scores-v1'];
    const original = keys.map((key) => [key, localStorage.get(key)] as const);
    const daily: DailyScore = {
      puzzleDate: '2026-11-20',
      puzzleNumber: '1',
      totalPoints: 15,
      roundBreakdown: [3, 2, 1, 3, 3, 3],
      completedAt: '2026-11-20T18:00:00.000Z',
    };
    const practice: PracticeScore = {
      id: 'saved-attempt',
      isbn13: '9780000000001',
      points: 2,
      completedAt: '2026-11-20T18:00:00.000Z',
    };
    localStorage.set('offline-mutations', []);
    localStorage.set('daily-scores-v1', [daily]);
    localStorage.set('practice-scores-v1', [practice]);
    let current!: ReturnType<typeof useScores>;
    function Probe() {
      const scores = useScores();
      useEffect(() => {
        current = scores;
      }, [scores]);
      return (
        <>
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              scores.saveScore({
                ...daily,
                roundBreakdown: [...daily.roundBreakdown],
              })
            }>
            <Text>Resave daily score</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => scores.savePracticeScore({ ...practice })}>
            <Text>Resave practice score</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              scores.saveScore({
                ...daily,
                totalPoints: 18,
                roundBreakdown: [3, 3, 3, 3, 3, 3],
                completedAt: '2026-11-20T19:00:00.000Z',
              });
              scores.savePracticeScore({
                ...practice,
                id: 'new-attempt',
                points: 3,
                completedAt: '2026-11-20T19:00:00.000Z',
              });
            }}>
            <Text>Save changed scores</Text>
          </Pressable>
        </>
      );
    }
    let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
    const write = jest.spyOn(localStorage, 'set');
    try {
      screen = await renderScreen(<Probe />);
      const initial = current;
      write.mockClear();
      await fireEvent.press(screen.getByRole('button', { name: 'Resave daily score' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Resave practice score' }));
      expect(current.scores).toBe(initial.scores);
      expect(current.practiceScores).toBe(initial.practiceScores);
      expect(current).toBe(initial);
      expect(write).not.toHaveBeenCalledWith('daily-scores-v1', expect.anything());
      expect(write).not.toHaveBeenCalledWith('practice-scores-v1', expect.anything());
      await fireEvent.press(screen.getByRole('button', { name: 'Save changed scores' }));
      expect(current.scores[0].totalPoints).toBe(18);
      expect(current.practiceScores).toHaveLength(2);
      expect(localStorage.get('daily-scores-v1')).toEqual(current.scores);
      expect(localStorage.get('practice-scores-v1')).toEqual(current.practiceScores);
    } finally {
      await screen?.unmount();
      write.mockRestore();
      original.forEach(([key, value]) => {
        if (value === null) localStorage.remove(key);
        else localStorage.set(key, value);
      });
    }
  });

  it('removes a saved book after confirmation', async () => {
    const original = createLibraryStorage().read();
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
    if (original) createLibraryStorage().write(original);
    alert.mockRestore();
  });

  it('requires a deliberate left swipe before requesting Library removal', () => {
    expect(shouldRemoveLibraryCardOnSwipe(-96, 0)).toBe(true);
    expect(shouldRemoveLibraryCardOnSwipe(-20, -0.8)).toBe(true);
    expect(shouldRemoveLibraryCardOnSwipe(-80, -0.2)).toBe(false);
  });

  it('removes the artwork subtitle below the Library filters in both views', async () => {
    const screen = await renderScreen(<LibraryScreen />);
    const helper = 'Tap a card to flip the artwork. Long-press to enlarge.';

    expect(screen.queryByText(helper)).toBeNull();
    await showLibraryList(screen);
    expect(screen.queryByText(helper)).toBeNull();
  });

  it('long-presses Library list and grid artwork to show the TMDB attribution', async () => {
    const screen = await renderScreen(<LibraryScreen />);
    await showLibraryList(screen);
    const listArtwork = screen.getAllByRole('button', {
      name: 'Do Androids Dream of Electric Sheep?',
    })[0];
    await fireEvent(listArtwork, 'longPress');

    const listPreview = screen.getByTestId('artwork-preview-9780345404473');
    expect(within(listPreview).getByText('Source: TMDB')).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Close enlarged artwork for Do Androids Dream of Electric Sheep?',
      })
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Show grid view' }));
    const gridArtwork = screen.getAllByRole('button', {
      name: 'Do Androids Dream of Electric Sheep?',
    })[0];
    await fireEvent(gridArtwork, 'longPress');
    const gridPreview = screen.getByTestId('artwork-preview-9780345404473');
    expect(within(gridPreview).getByText('Source: TMDB')).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Close enlarged artwork for Do Androids Dream of Electric Sheep?',
      })
    );
    expect(screen.queryByTestId('artwork-preview-9780345404473')).toBeNull();
  });

  it('does not disable list scrolling for a Library artwork long press', async () => {
    const screen = await renderScreen(<LibraryScreen />);
    const card = screen.getAllByRole('button', {
      name: 'Do Androids Dream of Electric Sheep?',
    })[0];
    await fireEvent(card, 'longPress');
    await waitFor(() => {
      expect(screen.getByTestId('library-list').props.scrollEnabled).not.toBe(false);
    });
  });

  it('shows the public privacy policy and deletion contact', async () => {
    const openUrl = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const screen = await render(<PrivacyPolicyScreen />, { wrapper: AppDataProvider });

    expect(screen.getByText('Privacy Policy')).toBeTruthy();
    expect(screen.getByText(/Effective 26 December 2026/)).toBeTruthy();
    expect(screen.getByText(/Like or Dislike selections/)).toBeTruthy();
    expect(screen.getByText(/movie recommendations/)).toBeTruthy();
    expect(screen.getByText(/receives book titles to search/)).toBeTruthy();
    expect(screen.getByText(/Wikidata/)).toBeTruthy();
    expect(screen.getByText(/Wikimedia privacy policy/)).toBeTruthy();
    expect(
      screen.getByText(/Offline cover preparation sends only catalogue identity/)
    ).toBeTruthy();
    expect(screen.getByText(/ISBNdb, Google Books, Open Library, and Hardcover/)).toBeTruthy();
    expect(screen.getByText(/Anthropic privacy/)).toBeTruthy();
    expect(screen.getByText(/does not use a barcode scanner or camera/)).toBeTruthy();
    expect(screen.queryByText(/Surprise Library filters/)).toBeNull();
    expect(screen.queryByText(/requesting Surprise suggestions/)).toBeNull();
    expect(
      screen.getByText(/These searches are not forwarded to external book-search or AI providers/)
    ).toBeTruthy();
    expect(screen.getByText(/MMKV uses browser local storage/)).toBeTruthy();
    expect(screen.getByText(/link includes the book.s ISBN/)).toBeTruthy();
    expect(screen.getByText(/date, score, round results, streak/)).toBeTruthy();
    expect(screen.getByText(/at least five users saved that book/)).toBeTruthy();
    expect(screen.getByText(/clear Adaptle.s site data in your browser/)).toBeTruthy();
    expect(screen.getByText(/may prevent you from accessing that account again/)).toBeTruthy();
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
    ['User guide', GuideScreen],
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
  beforeEach(() => {
    jest.spyOn(Image, 'prefetch').mockResolvedValue(true);
  });

  afterEach(() => {
    jest.mocked(Image.prefetch).mockRestore();
  });

  it('disables a direct premise control when the premise is unavailable', async () => {
    const screen = await render(
      <CompactBookCard directPremiseAction book={{ title: 'Unavailable' }} />
    );
    const premise = screen.getByRole('button', { name: 'Premise for Unavailable' });

    expect(premise.props.accessibilityState.disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'More actions for Unavailable' })).toBeNull();
    await fireEvent.press(premise);
    expect(screen.queryByRole('button', { name: 'Close premise' })).toBeNull();
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();
  });

  it('opens one list overflow menu with Play and Which first? actions', async () => {
    const onPlay = jest.fn();
    const onShare = jest.fn();
    function Harness() {
      const [openIsbn, setOpenIsbn] = useState<string | null>(null);
      return (
        <>
          <CompactBookCard
            listOverflow
            listMenuOpen={openIsbn === 'one'}
            onListMenuOpenChange={(open) => setOpenIsbn(open ? 'one' : null)}
            book={{
              isbn13: 'one',
              title: 'One',
              movieTitle: 'One: The Movie',
              moviePosterPath: '/one-poster.jpg',
              bookCoverUrl: 'https://example.invalid/one-cover.jpg',
              storyPremise: 'One story premise.',
              adaptationComparison: {
                archetype: 'REMIX',
                badgeLabel: 'Different Stories',
                recommendedOrder: 'EITHER',
                readFirstIf: 'You want the complete written story.',
                watchFirstIf: 'You want the shorter screen story.',
                oneLineVerdict: 'Same premise, different story paths.',
                contentVersion: 1,
                specificDifferences: [
                  {
                    category: 'CHARACTER',
                    detail: 'The film combines two investigators into one lead.',
                    position: 1,
                  },
                ],
              },
            }}
            premiseAvailable
            onPractice={onPlay}
            onRecommend={jest.fn()}
            onShare={onShare}
          />
          <CompactBookCard
            listOverflow
            listMenuOpen={openIsbn === 'two'}
            onListMenuOpenChange={(open) => setOpenIsbn(open ? 'two' : null)}
            book={{ isbn13: 'two', title: 'Two' }}
            onRecommend={jest.fn()}
          />
        </>
      );
    }
    const screen = await render(<Harness />, { wrapper: AppDataProvider });
    expect(screen.queryByRole('button', { name: 'Premise for One' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Play One' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Which first? One' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'More actions for One' }));
    expect(screen.getByRole('button', { name: 'Premise for One' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Play One' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Which first? One' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Share One to Wall' })).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Close actions for One'));
    expect(screen.queryByRole('button', { name: 'Play One' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Which first? One' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'More actions for Two' }));
    expect(
      screen.getByRole('button', { name: 'Premise for Two' }).props.accessibilityState.disabled
    ).toBe(true);
    expect(screen.getByRole('button', { name: 'Play Two' }).props.accessibilityState.disabled).toBe(
      true
    );

    await fireEvent.press(screen.getByRole('button', { name: 'More actions for Two' }));
    expect(screen.queryByRole('button', { name: 'Play Two' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'More actions for One' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Play One' }));
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Play One' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'More actions for One' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Share One to Wall' }));
    expect(onShare).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'More actions for One' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Which first? One' }));
    expect(screen.getByLabelText('Book and Movie comparison')).toBeTruthy();
    expect(screen.queryByText('Book ↔ Movie')).toBeNull();
    expect(screen.getAllByText('One')).toHaveLength(2);
    expect(screen.getByText('Read first if…')).toBeTruthy();
    expect(
      within(screen.getByLabelText('When to read first')).getByLabelText('One book cover')
    ).toBeTruthy();
    expect(
      within(screen.getByLabelText('When to watch first')).getByLabelText('One: The Movie poster')
    ).toBeTruthy();
    expect(screen.getByText('Adaptation takeaway')).toBeTruthy();
    expect(screen.queryByText('Different Stories')).toBeNull();
    expect(screen.getByText('Specific differences')).toBeTruthy();
    expect(screen.getByText('Character')).toBeTruthy();
    expect(screen.getByText('The film combines two investigators into one lead.')).toBeTruthy();
    expect(screen.queryByText('Either order')).toBeNull();
    expect(screen.queryByRole('button', { name: /Story premise:/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Which first? One' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Close adaptation comparison' }));
  });

  it('adds a Which first? comparison control only to grid cards', async () => {
    const comparison = {
      archetype: 'REMIX' as const,
      badgeLabel: 'Different Stories',
      recommendedOrder: 'EITHER' as const,
      readFirstIf: 'You want the complete written version.',
      watchFirstIf: 'You want the shorter screen version.',
      oneLineVerdict: 'Same premise, different story paths.',
      contentVersion: 1,
    };
    const list = await render(
      <CompactBookCard
        book={{ title: 'Book', adaptationComparison: comparison }}
        premiseAvailable
      />
    );
    expect(list.queryByRole('button', { name: 'Which first? Book' })).toBeNull();
    await list.unmount();

    const grid = await render(
      <CompactBookCard
        layout="grid"
        book={{ title: 'Book', adaptationComparison: comparison }}
        premiseAvailable
      />,
      { wrapper: AppDataProvider }
    );
    await fireEvent.press(grid.getByRole('button', { name: 'More actions for Book' }));
    const control = grid.getByRole('button', { name: 'Which first? Book' });
    expect(control.props.accessibilityState.disabled).toBe(false);
    expect(grid.getByTestId('which-first-balance-icon')).toBeTruthy();
    expect(StyleSheet.flatten(control.props.style)).toMatchObject({ minHeight: 44 });
    await fireEvent.press(control);
    expect(grid.getByLabelText('Book and Movie comparison')).toBeTruthy();
    expect(grid.queryByText('Book ↔ Movie')).toBeNull();
    expect(grid.getAllByText('Book').length).toBeGreaterThan(0);
    expect(grid.getByText('Read first if…')).toBeTruthy();
    expect(grid.queryByText('Different Stories')).toBeNull();
    expect(grid.queryByText('Either order')).toBeNull();
    expect(grid.queryByText('REMIX')).toBeNull();
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(2);
    await fireEvent.press(grid.getByRole('button', { name: 'Close adaptation comparison' }));
  });

  it('responds to short Common Thread flicks without rebuilding the source artwork', async () => {
    const connections = await supabaseModule.fetchBookCommonThreads('9781440657795');
    const threads = [
      connections[0],
      connections[1],
      {
        ...connections[1],
        partner: { ...connections[1].partner, isbn13: '9780000000950', title: 'Third partner' },
      },
    ].map((thread, index) => ({
      ...thread,
      partner: {
        ...thread.partner,
        bookCoverUrl: `https://example.invalid/thread-${index}.jpg`,
        moviePosterPath: `/thread-${index}.jpg`,
      },
    }));
    const source = {
      title: 'Source book',
      author: 'Source author',
      bookCoverUrl: 'https://example.invalid/source.jpg',
      movieTitle: 'Source film',
      moviePosterPath: '/source.jpg',
    };
    queryClient.setQueryData(['book-common-threads', 'unified-v1', '9781440657795'], threads);
    jest.mocked(supabaseModule.fetchBookCommonThreads).mockResolvedValueOnce(threads);
    const responders = jest.spyOn(PanResponder, 'create');
    const artwork = jest.spyOn(bookPosterCoverModule, 'BookPosterCover');
    const moves = jest.spyOn(Animated.Value.prototype, 'setValue');
    const event = {} as GestureResponderEvent;
    const gesture = (dx: number, dy = 0, vx = 0): PanResponderGestureState => ({
      stateID: 1,
      moveX: dx,
      moveY: dy,
      x0: 0,
      y0: 0,
      dx,
      dy,
      vx,
      vy: 0,
      numberActiveTouches: 0,
    });
    const responder = () => {
      const config = responders.mock.calls.at(-1)?.[0];
      if (!config) throw new Error('Common Thread responder was not created');
      return config;
    };
    try {
      const screen = await render(
        <CommonThreadDialog
          book={source}
          isbn13="9781440657795"
          initialMode="BOOK"
          onClose={jest.fn()}
        />,
        { wrapper: AppDataProvider }
      );
      const sourceFrame = screen.getByTestId('poster-frame-Source book');
      expect(Image.prefetch).toHaveBeenCalledTimes(1);
      expect(Image.prefetch).toHaveBeenLastCalledWith(['https://example.invalid/thread-1.jpg'], {
        cachePolicy: 'memory-disk',
      });
      expect(responder().onMoveShouldSetPanResponder?.(event, gesture(-10))).toBe(true);
      expect(responder().onMoveShouldSetPanResponder?.(event, gesture(-10, 30))).toBe(false);
      artwork.mockClear();
      moves.mockClear();
      await act(() => {
        responder().onPanResponderGrant?.(event, gesture(0));
        responder().onPanResponderMove?.(event, gesture(-20));
      });
      expect(moves).toHaveBeenCalledWith(-6);
      expect(artwork).not.toHaveBeenCalled();
      await act(() => {
        responder().onPanResponderTerminate?.(event, gesture(-20));
        responder().onPanResponderRelease?.(event, gesture(-9, 0, -0.8));
        responder().onPanResponderRelease?.(event, gesture(-40, 80, -0.8));
      });
      expect(screen.getByText('1 of 3')).toBeTruthy();
      expect(Haptics.selectionAsync).not.toHaveBeenCalled();
      await act(() => {
        responder().onPanResponderRelease?.(event, gesture(-18, 0, -0.6));
      });
      expect(screen.getByText('2 of 3')).toBeTruthy();
      expect(screen.getByTestId('poster-frame-Source book') === sourceFrame).toBe(true);
      expect(artwork.mock.calls.some(([props]) => props.title === 'Source book')).toBe(false);
      expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
      expect(Image.prefetch).toHaveBeenLastCalledWith(
        ['https://example.invalid/thread-0.jpg', 'https://example.invalid/thread-2.jpg'],
        { cachePolicy: 'memory-disk' }
      );
      await act(() => {
        responder().onPanResponderRelease?.(event, gesture(-34));
      });
      expect(screen.getByText('3 of 3')).toBeTruthy();
      await act(() => {
        responder().onPanResponderRelease?.(event, gesture(-100, 0, -1));
      });
      expect(screen.getByText('3 of 3')).toBeTruthy();
      expect(Haptics.selectionAsync).toHaveBeenCalledTimes(2);
      await act(() => {
        responder().onPanResponderRelease?.(event, gesture(18, 0, 0.6));
      });
      expect(screen.getByText('2 of 3')).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('button', {
          name: 'Source book, show movie posters for both',
        })
      );
      expect(Image.prefetch).toHaveBeenLastCalledWith(
        [
          'https://image.tmdb.org/t/p/w342/thread-0.jpg',
          'https://image.tmdb.org/t/p/w342/thread-2.jpg',
        ],
        { cachePolicy: 'memory-disk' }
      );
      await screen.unmount();
    } finally {
      queryClient.removeQueries({
        queryKey: ['book-common-threads', 'unified-v1', '9781440657795'],
      });
      responders.mockRestore();
      artwork.mockRestore();
      moves.mockRestore();
    }
  });

  it('opens a unified Common Thread, flips both artworks and navigates partners', async () => {
    const freshThreads = (
      await supabaseModule.fetchBookCommonThreads('9781440657795')
    ).slice(0, 2);
    jest.mocked(supabaseModule.fetchBookCommonThreads).mockResolvedValueOnce(freshThreads);
    queryClient.removeQueries({
      queryKey: ['book-common-threads', 'unified-v1', '9781440657795'],
    });
    const card = (
      <CompactBookCard
        layout="grid"
        commonThread
        book={{
          isbn13: '9781440657795',
          title: 'Red Dragon',
          author: 'Thomas Harris',
          movieTitle: 'Manhunter',
          moviePosterPath: '/manhunter.jpg',
          bookCoverUrl: 'https://example.invalid/red-dragon.jpg',
        }}
        premiseAvailable
      />
    );
    const responders = jest.spyOn(PanResponder, 'create');
    const screen = await render(card, { wrapper: AppDataProvider });
    await fireEvent.press(screen.getByRole('button', { name: 'More actions for Red Dragon' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Threads for Red Dragon' }));
    expect(await screen.findByText('Books written by Thomas Harris')).toBeTruthy();
    expect(screen.getByTestId('library-common-thread-heading-icon')).toBeTruthy();
    expect(screen.getByRole('header')).toHaveTextContent('Threads');
    expect(
      StyleSheet.flatten(screen.getByTestId('common-thread-artwork-pair').props.style)
    ).toMatchObject({ alignItems: 'flex-start' });
    expect(StyleSheet.flatten(screen.getByRole('header').props.style)).toMatchObject({
      color: '#117579',
    });
    expect(screen.getByText('1 of 2')).toBeTruthy();
    expect(screen.getByText('Swipe to explore more connections')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Manhunter, show book covers for both' })
    ).toBeTruthy();
    expect(screen.getByText('Tap either image to flip to book covers')).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', { name: 'Manhunter, show book covers for both' })
    );
    expect(
      screen.getByRole('button', { name: 'Red Dragon, show movie posters for both' })
    ).toBeTruthy();
    expect(screen.getByText('Tap either image to flip to movie posters')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'The Silence of the Lambs, show movie posters for both' })
    ).toBeTruthy();
    expect(screen.getByText('Books written by Thomas Harris')).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', { name: 'The Silence of the Lambs, show movie posters for both' })
    );
    expect(
      screen.getByRole('button', { name: 'Manhunter, show book covers for both' })
    ).toBeTruthy();
    expect(screen.getByText('Books written by Thomas Harris')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    await fireEvent.press(
      screen.getByRole('button', { name: 'Save The Silence of the Lambs to Library' })
    );
    expect(
      screen.getByRole('button', { name: 'The Silence of the Lambs is in your Library' }).props
        .accessibilityState.disabled
    ).toBe(true);
    const release = responders.mock.calls.at(-1)?.[0].onPanResponderRelease;
    jest.mocked(Haptics.selectionAsync).mockClear();
    await act(() => {
      release?.({} as GestureResponderEvent, {
        stateID: 1,
        moveX: 0,
        moveY: 0,
        x0: 0,
        y0: 0,
        dx: -100,
        dy: 0,
        vx: -1,
        vy: 0,
        numberActiveTouches: 0,
      });
    });
    expect(screen.getByText('2 of 2')).toBeTruthy();
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
    const boundaryRelease = responders.mock.calls.at(-1)?.[0].onPanResponderRelease;
    await act(() => {
      boundaryRelease?.({} as GestureResponderEvent, {
        stateID: 1,
        moveX: 0,
        moveY: 0,
        x0: 0,
        y0: 0,
        dx: -100,
        dy: 0,
        vx: -1,
        vy: 0,
        numberActiveTouches: 0,
      });
    });
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Movies directed by Michael Mann')).toBeTruthy();
    expect(screen.queryByText('Movies')).toBeNull();
    expect(screen.queryByText('Books')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Previous Thread' }));
    expect(screen.getByText('1 of 2')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close Threads' }));
    expect(screen.queryByText('Books written by Thomas Harris')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Show book cover for Red Dragon' }));
    await fireEvent.press(screen.getByRole('button', { name: 'More actions for Red Dragon' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Threads for Red Dragon' }));
    expect(screen.getByRole('header')).toHaveTextContent('Threads');
    expect(await screen.findByText('Books written by Thomas Harris')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Red Dragon, show movie posters for both' })
    ).toBeTruthy();
    responders.mockRestore();
  });

  it.each(['grid', 'list'])(
    'keeps the shelf Common Thread open on the same partner and face after saving in %s view',
    async (viewMode) => {
      const original = createLibraryStorage().read() ?? [];
      const books: LibraryBook[] = Array.from({ length: 12 }, (_, index) => ({
        ...removeLegacyBookStatus(original[0]),
        isbn13: `978${String(index).padStart(10, '0')}`,
        title: `Shelf book ${index}`,
      }));
      const source: LibraryBook = {
        ...books[2],
        isbn13: '9781440657795',
        title: 'Red Dragon',
        author: 'Thomas Harris',
        movieTitle: 'Manhunter',
        moviePosterPath: '/manhunter.jpg',
        bookCoverUrl: 'https://example.invalid/red-dragon.jpg',
      };
      books[2] = source;
      createLibraryStorage().write(books);
      try {
        const screen = await renderScreen(<LibraryScreen />);
        if (viewMode === 'list') {
          await fireEvent.press(screen.getByRole('button', { name: 'Show list view' }));
        }
        await fireEvent.press(
          screen.getByRole('button', { name: 'Show book cover for Red Dragon' })
        );
        await fireEvent.press(screen.getByRole('button', { name: 'More actions for Red Dragon' }));
        await fireEvent.press(screen.getByRole('button', { name: 'Threads for Red Dragon' }));
        expect(await screen.findByText('1 of 2')).toBeTruthy();
        await fireEvent.press(
          screen.getByRole('button', { name: 'Red Dragon, show movie posters for both' })
        );
        await fireEvent.press(screen.getByRole('button', { name: 'Next Thread' }));
        const artwork = screen.getByTestId('common-thread-artwork-pair');

        await fireEvent.press(screen.getByRole('button', { name: 'Save Heat Book to Library' }));

        expect(screen.getByTestId('common-thread-artwork-pair')).toBe(artwork);
        expect(screen.getByText('2 of 2')).toBeTruthy();
        expect(
          screen.getByRole('button', { name: 'Manhunter, show book covers for both' })
        ).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Heat Book is in your Library' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'All 13' })).toBeTruthy();
        expect(screen.getByTestId('library-list').props.data.flat()[3].isbn13).toBe(source.isbn13);
        await fireEvent.press(screen.getByRole('button', { name: 'Close Threads' }));
        expect(screen.queryByTestId('common-thread-artwork-pair')).toBeNull();
        await fireEvent.press(screen.getByRole('button', { name: 'More actions for Red Dragon' }));
        await fireEvent.press(screen.getByRole('button', { name: 'Threads for Red Dragon' }));
        expect(screen.getByText('1 of 2')).toBeTruthy();
        expect(
          screen.getByRole('button', {
            name:
              viewMode === 'list'
                ? 'Red Dragon, show movie posters for both'
                : 'Manhunter, show book covers for both',
          })
        ).toBeTruthy();
        await screen.unmount();
      } finally {
        createLibraryStorage().write(original);
      }
    }
  );

  it('shows an unavailable state when a book has no visible Common Thread', async () => {
    jest.mocked(supabaseModule.fetchBookCommonThreads).mockResolvedValueOnce([]);
    const screen = await render(
      <CompactBookCard
        layout="grid"
        commonThread
        book={{
          isbn13: '9780000000001',
          title: 'Lonely',
          movieTitle: 'Lonely',
          moviePosterPath: null,
        }}
      />,
      { wrapper: AppDataProvider }
    );
    await fireEvent.press(screen.getByRole('button', { name: 'More actions for Lonely' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Threads for Lonely' }));
    expect(await screen.findByText('No Threads are available yet.')).toBeTruthy();
  });

  it('keeps different adaptations of the same book in Common Threads', async () => {
    const [base] = await supabaseModule.fetchBookCommonThreads('9781440657795');
    const partner = (isbn13: string, movieTitle: string) => ({
      ...base,
      partner: {
        ...base.partner,
        isbn13,
        title: 'Dune',
        author: 'Frank Herbert',
        movieTitle,
      },
    });
    const partTwo = partner('9780593099322', 'Dune: Part Two');
    const partTwoDuplicateEdition = partner('9780000000002', 'Dune: Part Two');
    const partThree = partner('9781101157879', 'Dune: Part Three');

    const threads = distinctThreadWorks(
      [partTwo, partTwoDuplicateEdition, partThree],
      {
        title: 'Dune',
        author: 'Frank Herbert',
        movieTitle: 'Dune: Part One',
      }
    );

    expect(threads.map((thread) => thread.partner.isbn13)).toEqual([
      partTwo.partner.isbn13,
      partThree.partner.isbn13,
    ]);
  });

  it('refreshes an empty cached Common Thread result when the dialog opens', async () => {
    const isbn13 = '9780000000002';
    const [thread] = await supabaseModule.fetchBookCommonThreads('9781440657795');
    queryClient.setQueryData(['book-common-threads', 'unified-v1', isbn13], []);
    jest.mocked(supabaseModule.fetchBookCommonThreads).mockResolvedValueOnce([thread]);
    const screen = await render(
      <CompactBookCard
        layout="grid"
        commonThread
        book={{
          isbn13,
          title: 'Previously empty',
          movieTitle: 'Previously empty',
        }}
      />,
      { wrapper: AppDataProvider }
    );

    await fireEvent.press(screen.getByRole('button', { name: 'More actions for Previously empty' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Threads for Previously empty' }));

    expect(await screen.findByText('Books written by Thomas Harris')).toBeTruthy();
    expect(supabaseModule.fetchBookCommonThreads).toHaveBeenCalledWith(
      isbn13,
      expect.any(AbortSignal)
    );
  });

  it('does not show navigation for a single Common Thread', async () => {
    const [thread] = await supabaseModule.fetchBookCommonThreads('9781440657795');
    jest.mocked(supabaseModule.fetchBookCommonThreads).mockResolvedValueOnce([
      thread,
      {
        ...thread,
        partner: {
          ...thread.partner,
          isbn13: '9781234567891',
          title: '  THE SILENCE OF THE LAMBS  ',
        },
      },
      {
        ...thread,
        partner: {
          ...thread.partner,
          isbn13: '9781234567892',
          title: 'Single',
          author: 'Same author',
          movieTitle: 'Single',
        },
      },
    ]);
    const screen = await render(
      <CompactBookCard
        layout="grid"
        commonThread
        book={{
          isbn13: '9781234567890',
          title: 'Single',
          author: 'Same author',
          movieTitle: 'Single',
        }}
      />,
      { wrapper: AppDataProvider }
    );
    await fireEvent.press(screen.getByRole('button', { name: 'More actions for Single' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Threads for Single' }));
    expect(await screen.findByText('Books written by Thomas Harris')).toBeTruthy();
    expect(screen.queryByText('Swipe to explore more connections')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next Thread' })).toBeNull();
  });

  it('keeps the right-side controls compact without shrinking their touch targets', async () => {
    const onPractice = jest.fn();
    const screen = await render(
      <CompactBookCard book={{ title: 'Book' }} onPractice={onPractice} onRecommend={jest.fn()} />
    );
    const play = screen.getByRole('button', { name: 'Practice Book' });
    const heart = screen.getByRole('button', { name: 'Recommendation for Book: unrated' });
    const cardStyle = StyleSheet.flatten(play.parent?.parent?.props.style);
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
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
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
      expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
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
  jest.mocked(Haptics.selectionAsync).mockClear();
  mockReplace.mockClear();
  mockBack.mockClear();
  mockCanGoBack = false;
});
