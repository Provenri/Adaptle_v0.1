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

import PlayScreen from '@/app/play';
import LibraryScreen, { shouldRemoveLibraryCardOnSwipe } from '@/app/library';
import FindScreen from '@/app/find';
import PrivacyPolicyScreen from '@/app/privacy';
import ContactScreen from '@/app/contact';
import ImpressumScreen, { ImpressumContent } from '@/app/impressum';
import ProfileScreen from '@/app/profile';
import { AttributionsContent } from '@/app/attributions';
import SharedPracticeScreen from '@/app/practice';
import { CompactBookCard } from '@/components/library-card';
import * as bookPosterCoverModule from '@/components/book-poster-cover';
import { AdaptationPractice } from '@/components/adaptation-practice';
import { CommonThreadDialog } from '@/components/common-thread-dialog';
import { bonusBooks, demoPuzzle, demoRoundDetails } from '@/test-fixtures/demo-puzzle';
import type { ProductionDailyPuzzle } from '@/lib/daily-puzzle';
import * as dailyPuzzleModule from '@/lib/daily-puzzle';
import * as supabaseModule from '@/lib/supabase';
import { dailyDiscoveryKey, queryClient } from '@/lib/query-client';
import { createScoreShareText } from '@/lib/score-sharing';
import {
  AppDataProvider,
  removeLegacyBookStatus,
  useLibraryData,
  useScores,
} from '@/providers/app-data-provider';
import * as appDataProviderModule from '@/providers/app-data-provider';
import type { BookCandidate, LibraryBook } from '@/data/library-data';
import { localStorage } from '@/lib/local-storage';
import { createLibraryStorage } from '@/lib/library-storage';
import { currentPuzzleDate, type DailyScore } from '@/lib/scores';
import type { PracticeScore } from '@/lib/practice-scores';
import { filterFindCandidate, limitFindCandidates } from '@/components/find-book-content';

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

  it('returns only the requested result batch without reordering it', () => {
    const candidates = Array.from({ length: 60 }, (_value, index) => ({
      ...candidate,
      isbn13: String(9780000000000 + index),
      title: `Filtered book ${index + 1}`,
    }));
    const first = limitFindCandidates(candidates, 25);
    expect(first).toHaveLength(25);
    expect(first[0]?.title).toBe('Filtered book 1');
    expect(first.at(-1)?.title).toBe('Filtered book 25');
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
  fetchDailyDiscovery: jest.fn(async () => ({
    pickDate: jest.requireActual<typeof import('@/lib/scores')>('@/lib/scores').currentPuzzleDate(),
    books: [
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
      },
    ],
  })),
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

async function openFindSearch(screen: Awaited<ReturnType<typeof renderScreen>>) {
  const existing = screen.queryByLabelText('Search book catalog');
  if (existing) return existing;
  await fireEvent.press(screen.getByRole('button', { name: 'Search adaptations' }));
  return screen.getByLabelText('Search book catalog');
}

describe('tab screens', () => {
  it('renders a floating Surprise control outside scrolling content and a header search toggle', async () => {
    const screen = await renderScreen(<FindScreen />);

    const heading = screen.getByText('Find an Adaptation');
    expect(screen.queryByLabelText('Search book catalog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Scan barcode' })).toBeNull();
    expect(screen.queryByText('Scan barcode')).toBeNull();
    expect(screen.getByRole('button', { name: 'Surprise me' })).toBeTruthy();
    expect(screen.queryByText('Surprise me')).toBeNull();
    expect(screen.queryByRole('button', { name: 'About adaptations-only search' })).toBeNull();
    expect(screen.queryByText('Adaptations only')).toBeNull();
    const headingRow = screen.getByTestId('find-heading-row');
    expect(
      screen.getByText(
        'Tap a card to flip the artwork. Long-press to enlarge. Add it to library to explore.'
      )
    ).toBeTruthy();
    expect(within(headingRow).getByText('Find an Adaptation')).toBe(heading);
    expect(within(headingRow).getByRole('button', { name: 'Search adaptations' })).toBeTruthy();
    const surprise = screen.getByRole('button', { name: 'Surprise me' });
    expect(surprise.parent).not.toBe(heading.parent?.parent);
    expect(StyleSheet.flatten(surprise.props.style)).toMatchObject({
      position: 'absolute',
      right: 16,
      bottom: 124,
    });
    const scroll = screen.getByTestId('find-scroll');
    expect(within(scroll).queryByRole('button', { name: 'Surprise me' })).toBeNull();
    expect(StyleSheet.flatten(scroll.props.contentContainerStyle).paddingBottom).toBe(188);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close Add Book' })).toBeNull();
    expect(await screen.findByText("Today's picks")).toBeTruthy();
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

  it('lets the player go back to Profile before starting the puzzle', async () => {
    const previousLandingDate = localStorage.get<string>('play-landing-seen');
    localStorage.remove('play-landing-seen');
    mockReplace.mockClear();
    try {
      const screen = await renderScreen(<PlayScreen />);
      expect(screen.getByRole('button', { name: 'Play today’s puzzle' })).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Back to Profile' }));
      expect(mockReplace).toHaveBeenCalledWith('/profile');
      await screen.unmount();
    } finally {
      if (previousLandingDate) localStorage.set('play-landing-seen', previousLandingDate);
    }
  });

  it('renders the Play screen', async () => {
    const { getAllByText, getByLabelText, getByTestId, getByText, queryByLabelText, queryByText } =
      await renderScreen(<PlayScreen />);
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
    const screen = await renderScreen(<PlayScreen />);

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
    const screen = await renderScreen(<PlayScreen />);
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
    const screen = await renderScreen(<PlayScreen />);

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

  it('expands a 120-book shelf in batches and applies search and filters before the limit', async () => {
    const original = createLibraryStorage().read() ?? [];
    const books: LibraryBook[] = Array.from({ length: 120 }, (_, index) => ({
      ...removeLegacyBookStatus(original[0]),
      isbn13: `978${String(index).padStart(10, '0')}`,
      title: `Shelf title ${index}`,
      movieTitle: index === 119 ? 'The Theory of Everything' : original[0].movieTitle,
      recommendation: index >= 20 ? 'BOOK' : null,
    }));
    createLibraryStorage().write(books);
    try {
      const screen = await renderScreen(<LibraryScreen />);
      const offeredBooks = () => screen.getByTestId('library-list').props.data.flat();
      expect(screen.getByRole('button', { name: 'All 120' })).toBeTruthy();
      expect(offeredBooks()).toEqual(books.slice(0, 12));
      expect(screen.getAllByTestId(/^library-book-/).length).toBeLessThanOrEqual(9);
      expect(screen.queryByTestId(`library-book-${books[119].isbn13}`)).toBeNull();

      await fireEvent.press(screen.getByRole('button', { name: 'Show 12 more' }));
      expect(offeredBooks()).toEqual(books.slice(0, 24));
      await fireEvent.press(screen.getByRole('button', { name: 'Show 12 more' }));
      expect(offeredBooks()).toEqual(books.slice(0, 36));

      await showLibraryList(screen);
      expect(offeredBooks()).toEqual(books.slice(0, 36));
      expect(screen.getAllByTestId(/^library-book-/).length).toBeLessThanOrEqual(8);
      mockPathname = '/find';
      await screen.rerender(<LibraryScreen />);
      mockPathname = '/library';
      await screen.rerender(<LibraryScreen />);
      expect(offeredBooks()).toEqual(books.slice(0, 36));

      await fireEvent.press(screen.getByRole('button', { name: 'Book 100' }));
      expect(offeredBooks()).toEqual(books.slice(20, 32));
      await fireEvent.press(screen.getByRole('button', { name: 'Show 12 more' }));
      expect(offeredBooks()).toEqual(books.slice(20, 44));

      await fireEvent.press(screen.getByRole('button', { name: 'Search my library' }));
      await fireEvent.changeText(screen.getByLabelText('Search my library'), 'Shelf title 119');
      expect(offeredBooks()).toEqual([books[119]]);
      expect(screen.getAllByTestId(/^library-book-/)).toHaveLength(1);
      expect(screen.getByTestId(`library-book-${books[119].isbn13}`)).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Show \d+ more/ })).toBeNull();
      expect(screen.getByRole('button', { name: 'All 120' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Book 100' })).toBeTruthy();

      await fireEvent.changeText(
        screen.getByLabelText('Search my library'),
        'theory of everything'
      );
      expect(offeredBooks()).toEqual([books[119]]);
      expect(screen.getByTestId(`library-book-${books[119].isbn13}`)).toBeTruthy();

      await fireEvent.changeText(screen.getByLabelText('Search my library'), 'Shelf title');
      expect(offeredBooks()).toEqual(books.slice(20, 32));
      await fireEvent.press(screen.getByRole('button', { name: 'Show 12 more' }));
      expect(offeredBooks()).toHaveLength(24);
      await fireEvent.press(screen.getByRole('button', { name: 'Clear and close shelf search' }));
      expect(offeredBooks()).toEqual(books.slice(20, 32));

      await fireEvent.press(screen.getByRole('button', { name: 'Show 12 more' }));
      await fireEvent.press(screen.getByRole('button', { name: 'All 120' }));
      expect(offeredBooks()).toEqual(books.slice(0, 12));
      await screen.unmount();
    } finally {
      mockPathname = '/library';
      createLibraryStorage().write(original);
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

  it.each(['grid', 'list'])('retains %s artwork after a hidden Library save', async (viewMode) => {
    const original = createLibraryStorage().read() ?? [];
    createLibraryStorage().write(
      Array.from({ length: 120 }, (_, index) => ({
        ...original[0],
        isbn13: `978${String(index).padStart(10, '0')}`,
        title: `Existing shelf book ${index}`,
        bookCoverUrl: `https://covers.invalid/${index}.webp`,
      }))
    );
    function AddBook() {
      const { saveBook } = useLibraryData();
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Save new shelf book"
          onPress={() =>
            saveBook({
              isbn13: '9790000000001',
              title: 'New shelf book',
              author: 'An Author',
              coverTheme: 'scifi_teal',
              genre: null,
              moviePosterPath: original[0].moviePosterPath,
              bookCoverUrl: 'https://covers.invalid/new.webp',
            })
          }
        />
      );
    }
    const artwork = jest.spyOn(bookPosterCoverModule, 'BookPosterCover');
    try {
      const screen = await renderScreen(
        <>
          <LibraryScreen />
          <AddBook />
        </>
      );
      if (viewMode === 'list') {
        await fireEvent.press(screen.getByRole('button', { name: 'Show list view' }));
      }
      await fireEvent.press(screen.getByRole('button', { name: 'Show 12 more' }));
      expect(screen.getByTestId('library-list').props.data.flat()).toHaveLength(24);
      await fireEvent.press(
        screen.getByRole('button', {
          name: 'Show book cover for Existing shelf book 0',
        })
      );
      const firstFrame = screen.getByTestId('poster-frame-Existing shelf book 0');
      const secondFrame = screen.getByTestId('poster-frame-Existing shelf book 1');
      expect(artwork).toHaveBeenCalled();
      artwork.mockClear();
      mockPathname = '/find';
      await fireEvent.press(screen.getByRole('button', { name: 'Save new shelf book' }));
      expect(artwork).not.toHaveBeenCalled();
      mockPathname = '/library';
      await screen.rerender(
        <>
          <LibraryScreen />
          <AddBook />
        </>
      );
      expect(screen.getByRole('button', { name: 'All 121' })).toBeTruthy();
      expect(screen.getByTestId('library-list').props.data.flat()).toHaveLength(24);
      expect(screen.getByTestId('library-book-9790000000001')).toBeTruthy();
      expect(screen.getByTestId('poster-frame-Existing shelf book 0') === firstFrame).toBe(true);
      expect(screen.getByTestId('poster-frame-Existing shelf book 1') === secondFrame).toBe(true);
      expect(
        screen.getByRole('button', {
          name: 'Show movie poster for Existing shelf book 0',
        })
      ).toBeTruthy();
      expect(
        screen.getByRole('button', {
          name: 'Show book cover for New shelf book',
        })
      ).toBeTruthy();
      expect(artwork.mock.calls.some(([props]) => props.title === 'Existing shelf book 0')).toBe(
        false
      );
      await screen.unmount();
    } finally {
      mockPathname = '/library';
      artwork.mockRestore();
      createLibraryStorage().write(original);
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
      expect(toggle.parent).toBe(search.parent);
      expect(toggle.parent?.children.indexOf(toggle)).toBeLessThan(
        search.parent?.children.indexOf(search) ?? -1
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

  it.each(['search', 'surprise'])('previews catalogue premises from %s cards', async (source) => {
    const candidate: BookCandidate = {
      isbn13: '9780000000088',
      title: 'Preview Book',
      author: 'An Author',
      genre: null,
      coverTheme: 'scifi_teal',
      numberOfPages: null,
      publicationYear: null,
      subjects: [],
      source: 'openlibrary_manual',
      inCatalog: true,
      storyPremise: 'A traveller discovers a hidden world and must find a way home.',
    };
    if (source === 'surprise') {
      jest.mocked(supabaseModule.getSurpriseBooks).mockResolvedValueOnce([candidate]);
    }
    if (source !== 'surprise')
      jest.mocked(supabaseModule.searchBookCatalog).mockResolvedValueOnce([candidate]);
    const screen = await renderScreen(<FindScreen />);
    if (source === 'search') {
      await fireEvent.changeText(await openFindSearch(screen), candidate.title);
      await fireEvent(await openFindSearch(screen), 'submitEditing');
    } else {
      await fireEvent.press(screen.getByRole('button', { name: 'Surprise me' }));
    }
    await fireEvent.press(await screen.findByRole('button', { name: 'Premise for Preview Book' }));
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('button', { name: `Story premise: ${candidate.storyPremise}` })
    ).toBeTruthy();
    expect(screen.queryByText('Which would you recommend?')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Close premise' }));
  });

  it('shows the premise for a future-scheduled Surprise result', async () => {
    jest.mocked(supabaseModule.getSurpriseBooks).mockResolvedValueOnce([
      {
        isbn13: '9780000000089',
        title: 'Future Preview Book',
        author: 'An Author',
        genre: null,
        coverTheme: 'scifi_teal',
        numberOfPages: null,
        publicationYear: null,
        subjects: [],
        source: 'openlibrary_manual',
        inCatalog: true,
        premiseAvailable: true,
        storyPremise:
          'A traveller crosses into a future world where every choice changes the return journey.',
      },
    ]);
    const screen = await renderScreen(<FindScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Surprise me' }));
    const premise = await screen.findByRole('button', {
      name: 'Premise for Future Preview Book',
    });
    expect(premise.props.accessibilityState.disabled).toBe(false);

    await fireEvent.press(premise);
    expect(
      screen.getByRole('button', {
        name: 'Story premise: A traveller crosses into a future world where every choice changes the return journey.',
      })
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close premise' }));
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
    expect(await screen.findByText('00000000-0000-4000-8000-000000000001')).toBeTruthy();
    expect(screen.getByText('GUEST')).toBeTruthy();
    expect(screen.getByText('Puzzle total points')).toBeTruthy();
    expect(screen.getByText('Puzzles completed')).toBeTruthy();
    expect(screen.getByText('Day streak')).toBeTruthy();
    expect(screen.getByText('Practice total points')).toBeTruthy();
    expect(screen.getByRole('button', { name: "Play today's puzzle" })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Contact' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Privacy Policy' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Attributions' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Impressum' })).toBeTruthy();
    const linkOrder = screen
      .getAllByRole('button')
      .map((button) => button.props.accessibilityLabel)
      .filter((label) =>
        ["Play today's puzzle", 'Contact', 'Privacy Policy', 'Attributions', 'Impressum'].includes(
          label
        )
      );
    expect(linkOrder).toEqual([
      "Play today's puzzle",
      'Contact',
      'Privacy Policy',
      'Attributions',
      'Impressum',
    ]);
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

  it('opens a Find result premise directly from the open-book icon', async () => {
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(await openFindSearch(screen), 'Project Hail Mary');
    await fireEvent(await openFindSearch(screen), 'submitEditing');
    const premise = await screen.findByRole('button', {
      name: 'Premise for Project Hail Mary',
    });
    expect(screen.queryByRole('button', { name: 'More actions for Project Hail Mary' })).toBeNull();
    expect(
      within(premise).getByTestId('premise-book-icon', { includeHiddenElements: true })
    ).toBeTruthy();
    await fireEvent.press(premise);
    expect(
      await screen.findByRole('button', {
        name: /Story premise: A weary hunter/,
      })
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Play Project Hail Mary' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Which first? Project Hail Mary' })).toBeNull();
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
  });

  it('long-presses a Find card to enlarge the currently shown artwork', async () => {
    jest.mocked(supabaseModule.searchBookCatalog).mockResolvedValueOnce([
      {
        isbn13: '9780385547346',
        title: 'Preview Book',
        author: 'Preview Author',
        genre: 'Science fiction',
        coverTheme: 'scifi_teal',
        bookCoverUrl: 'https://example.invalid/preview-cover.webp',
        bookCoverPublisher: 'Preview Press',
        numberOfPages: 300,
        publicationYear: 2020,
        subjects: [],
        source: 'openlibrary_manual',
        hasAdaptation: true,
        inCatalog: true,
        tmdbId: 123,
        movieTitle: 'Preview Movie',
        releaseYear: 2021,
        director: 'Preview Director',
        moviePosterPath: '/preview-poster.jpg',
      },
    ]);
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(await openFindSearch(screen), 'Preview Book');
    await fireEvent(await openFindSearch(screen), 'submitEditing');
    const summary = await screen.findByRole('button', {
      name: 'Show book cover for Preview Book',
    });
    expect(within(summary).queryByText('Artwork: TMDB')).toBeNull();
    await fireEvent(summary, 'longPress');
    const moviePreview = screen.getByTestId('artwork-preview-9780385547346');
    expect(within(moviePreview).getByText('Source: TMDB')).toBeTruthy();
    expect(within(moviePreview).getByText('Movie')).toBeTruthy();
    expect(within(moviePreview).getByText('Preview Movie')).toBeTruthy();
    expect(within(moviePreview).getByText('Preview Director · 2021')).toBeTruthy();
    await fireEvent.press(
      within(moviePreview).getByRole('button', { name: 'Show book cover for Preview Book' })
    );
    expect(within(moviePreview).getByText('Book')).toBeTruthy();
    expect(within(moviePreview).getByText('Preview Author · 2020')).toBeTruthy();
    await fireEvent.press(
      within(moviePreview).getByRole('button', { name: 'Show movie poster for Preview Book' })
    );
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Close enlarged artwork for Preview Book',
      })
    );

    await fireEvent.press(summary);
    const showingCover = screen.getByRole('button', {
      name: 'Show movie poster for Preview Book',
    });
    expect(within(showingCover).queryByText('Cover: Preview Press')).toBeNull();
    await fireEvent(showingCover, 'longPress');

    const preview = screen.getByTestId('artwork-preview-9780385547346');
    expect(within(preview).getByLabelText('Preview Book book cover')).toBeTruthy();
    expect(within(preview).getByText('Publisher: Preview Press')).toBeTruthy();
    expect(within(preview).getByText('Book')).toBeTruthy();
    expect(within(preview).getByText('Preview Book')).toBeTruthy();
    expect(within(preview).getByText('Preview Author · 2020')).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Close enlarged artwork for Preview Book',
      })
    );
    expect(screen.queryByTestId('artwork-preview-9780385547346')).toBeNull();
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

  it('adds a book from search results', async () => {
    const original = createLibraryStorage().read();
    createLibraryStorage().write([]);
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(await openFindSearch(screen), 'Project Hail Mary');
    await fireEvent(await openFindSearch(screen), 'submitEditing');
    expect(await screen.findByText('Film: Project Hail Mary (2026)')).toBeTruthy();
    expect(screen.queryByText('SOURCE BOOK')).toBeNull();
    const result = await screen.findByTestId('find-result-9780385547345');
    const swipeStyle = StyleSheet.flatten(screen.getByTestId('find-swipe-result').props.style);
    expect(swipeStyle.padding).toBeGreaterThanOrEqual(10);
    expect(swipeStyle.marginHorizontal).toBe(-swipeStyle.padding);
    expect(swipeStyle.marginVertical).toBe(-swipeStyle.padding);
    expect(swipeStyle.overflow).toBe('hidden');
    const add = within(result).getByRole('button', { name: 'Add to library' });
    const premise = within(result).getByRole('button', {
      name: 'Premise for Project Hail Mary',
    });
    expect(add.parent).toBe(premise.parent);
    expect(add.parent?.children.indexOf(premise)).toBeLessThan(
      add.parent?.children.indexOf(add) ?? -1
    );
    expect(StyleSheet.flatten(add.props.style)).toMatchObject({ width: 44, height: 44 });
    expect(StyleSheet.flatten(premise.props.style).marginRight).toBeLessThan(0);
    expect(
      within(result).queryByRole('button', {
        name: 'Recommendation for Project Hail Mary: unrated',
      })
    ).toBeNull();
    expect(within(result).queryByRole('button', { name: 'Practice Project Hail Mary' })).toBeNull();
    await fireEvent.press(add);
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
    expect(within(result).getByText('Added to Library')).toBeTruthy();

    expect(await openFindSearch(screen)).toBeTruthy();
    expect(
      (await within(result).findByRole('button', { name: 'Added to library' })).props
        .accessibilityState.disabled
    ).toBe(true);
    expect(screen.queryByRole('button', { name: 'Recommend book' })).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
    await screen.unmount();
    if (original) createLibraryStorage().write(original);
  });

  it('briefly confirms adding a search result to the library', async () => {
    const original = createLibraryStorage().read();
    createLibraryStorage().write([]);
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(await openFindSearch(screen), 'Project Hail Mary');
    await fireEvent(await openFindSearch(screen), 'submitEditing');
    const result = await screen.findByTestId('find-result-9780385547345');
    jest.useFakeTimers();
    try {
      expect(screen.queryByText('Added to Library')).toBeNull();
      await fireEvent.press(within(result).getByRole('button', { name: 'Add to library' }));
      expect(within(result).getByText('Added to Library')).toBeTruthy();
      await act(async () => {
        jest.advanceTimersByTime(3000);
      });
      expect(screen.queryByText('Added to Library')).toBeNull();
      expect(within(result).getByRole('button', { name: 'Added to library' })).toBeTruthy();
    } finally {
      await screen.unmount();
      jest.useRealTimers();
      if (original) createLibraryStorage().write(original);
      else createLibraryStorage().write([]);
    }
  });

  it.each(['search', 'surprise', 'daily'])(
    'does not show a recommendation action on an unsaved %s card',
    async (source) => {
      const original = createLibraryStorage().read();
      createLibraryStorage().write([]);
      const screen = await renderScreen(<FindScreen />);
      if (source === 'search') {
        await fireEvent.changeText(await openFindSearch(screen), 'Project Hail Mary');
        await fireEvent(await openFindSearch(screen), 'submitEditing');
      } else if (source === 'surprise') {
        await fireEvent.press(screen.getByRole('button', { name: 'Surprise me' }));
      }
      const isDune = source === 'surprise' || source === 'daily';
      const card = await screen.findByTestId(
        `${source === 'daily' ? 'daily-book' : 'find-result'}-${isDune ? '9780441172719' : '9780385547345'}`
      );
      expect(
        within(card).queryByRole('button', {
          name: `Recommendation for ${isDune ? 'Dune' : 'Project Hail Mary'}: unrated`,
        })
      ).toBeNull();
      expect(within(card).queryByText('Add to Library to recommend')).toBeNull();
      expect(createLibraryStorage().read()).toEqual([]);
      await screen.unmount();
      if (original) createLibraryStorage().write(original);
      else createLibraryStorage().write([]);
    }
  );

  it('searches the catalog without result filters', async () => {
    const search = jest.mocked(supabaseModule.searchBookCatalog);
    search.mockClear();
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(await openFindSearch(screen), 'Dune');
    await fireEvent(await openFindSearch(screen), 'submitEditing');
    await waitFor(() => expect(search).toHaveBeenCalledWith('Dune', expect.anything()));
    expect(await screen.findByText('Project Hail Mary')).toBeTruthy();
    expect(
      screen.queryByRole('switch', {
        name: 'Show search results with screen adaptations only',
      })
    ).toBeNull();
    expect(screen.getByRole('button', { name: 'Surprise me' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Scan barcode' })).toBeNull();
  });

  it('opens catalogue search from the header magnifier and clears it on close', async () => {
    const search = jest.mocked(supabaseModule.searchBookCatalog);
    search.mockClear();
    const screen = await renderScreen(<FindScreen />);
    const toggle = screen.getByRole('button', { name: 'Search adaptations' });
    expect(toggle.props.accessibilityState.expanded).toBe(false);
    await fireEvent.press(toggle);
    const input = screen.getByLabelText('Search book catalog');
    expect(input.props.autoFocus).toBe(true);
    await fireEvent.changeText(input, '  Blade Runner  ');
    await fireEvent(input, 'submitEditing');
    await waitFor(() => expect(search).toHaveBeenCalledWith('Blade Runner', expect.anything()));

    const close = screen.getByRole('button', { name: 'Close search adaptations' });
    expect(close.props.accessibilityState.expanded).toBe(true);
    await fireEvent.press(close);
    expect(screen.queryByLabelText('Search book catalog')).toBeNull();
    expect((await openFindSearch(screen)).props.value).toBe('');
    await fireEvent.press(screen.getByRole('button', { name: 'Clear and close catalogue search' }));
    expect(screen.queryByLabelText('Search book catalog')).toBeNull();
  });

  it('shows a catalogue-only empty state without offering preparation', async () => {
    jest.mocked(supabaseModule.searchBookCatalog).mockResolvedValueOnce([]);
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(await openFindSearch(screen), 'An unknown book');
    await fireEvent(await openFindSearch(screen), 'submitEditing');
    expect(await screen.findByText("This item isn't in Adaptle yet")).toBeTruthy();
    expect(screen.queryByText('Prepare Premise')).toBeNull();
    expect(screen.queryByText('Prepare Puzzle')).toBeNull();
    expect(screen.queryByTestId('find-camera')).toBeNull();
  });

  it('shows only one exact-title match instead of related books and duplicate editions', async () => {
    const book: BookCandidate = {
      isbn13: '9780000000081',
      title: 'The Midnight Library',
      author: 'Matt Haig',
      genre: null,
      coverTheme: 'literary_terracotta',
      source: 'openlibrary_manual',
      numberOfPages: null,
      publicationYear: 2020,
      subjects: [],
    };
    jest
      .mocked(supabaseModule.searchBookCatalog)
      .mockResolvedValueOnce([
        { ...book, isbn13: '9780000000080', title: 'A guide to The Midnight Library' },
        book,
        { ...book, isbn13: '9780000000082' },
      ]);
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(await openFindSearch(screen), 'THE MIDNIGHT LIBRARY');
    await fireEvent(await openFindSearch(screen), 'submitEditing');
    expect(await screen.findByTestId(`find-result-${book.isbn13}`)).toBeTruthy();
    expect(screen.getAllByTestId(/^find-result-/)).toHaveLength(1);
    expect(screen.queryByText('A guide to The Midnight Library')).toBeNull();
    expect(screen.queryByTestId('find-result-9780000000082')).toBeNull();
    expect(screen.getByTestId('daily-books-list')).toBeTruthy();
  });

  it('uses the first catalogue match for a broader search', async () => {
    const book: BookCandidate = {
      isbn13: '9780000000081',
      title: 'The Midnight Library',
      author: 'Matt Haig',
      genre: null,
      coverTheme: 'literary_terracotta',
      source: 'openlibrary_manual',
      numberOfPages: null,
      publicationYear: 2020,
      subjects: [],
    };
    jest
      .mocked(supabaseModule.searchBookCatalog)
      .mockResolvedValueOnce([
        book,
        { ...book, isbn13: '9780000000082', title: 'The Life Impossible' },
      ]);
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(await openFindSearch(screen), 'Matt Haig');
    await fireEvent(await openFindSearch(screen), 'submitEditing');
    expect(await screen.findByTestId(`find-result-${book.isbn13}`)).toBeTruthy();
    expect(screen.getAllByTestId(/^find-result-/)).toHaveLength(1);
    expect(screen.queryByText('The Life Impossible')).toBeNull();
  });

  it('prefers an exact film title when searching catalogue adaptations', async () => {
    const book: BookCandidate = {
      isbn13: '9780000000081',
      title: 'Do Androids Dream of Electric Sheep?',
      author: 'Philip K. Dick',
      genre: null,
      coverTheme: 'scifi_teal',
      source: 'openlibrary_manual',
      numberOfPages: null,
      publicationYear: 1968,
      subjects: [],
      inCatalog: true,
      movieTitle: 'Blade Runner',
    };
    jest.mocked(supabaseModule.searchBookCatalog).mockResolvedValueOnce([
      {
        ...book,
        isbn13: '9780000000082',
        title: 'Another Book',
        movieTitle: 'Blade Runner 2049',
      },
      book,
    ]);
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(await openFindSearch(screen), 'Blade Runner');
    await fireEvent(await openFindSearch(screen), 'submitEditing');
    expect(await screen.findByTestId(`find-result-${book.isbn13}`)).toBeTruthy();
    expect(screen.queryByText('Another Book')).toBeNull();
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
    await fireEvent.changeText(await openFindSearch(screen), 'Gone Girl');
    await fireEvent(await openFindSearch(screen), 'submitEditing');

    expect(await screen.findByTestId('find-result-9780307588388')).toBeTruthy();
    expect(
      within(screen.getByTestId('find-result-9780307588388')).getByRole('button', {
        name: 'Add to library',
      })
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Practice Gone Girl' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Prepare Puzzle' })).toBeNull();
  });

  it('keeps six daily picks stable when saving, rerendering and reopening Find', async () => {
    const original = createLibraryStorage().read();
    createLibraryStorage().write([]);
    const fixture = await supabaseModule.fetchDailyDiscovery();
    const snapshot = {
      pickDate: fixture.pickDate,
      books: Array.from({ length: 6 }, (_, index) => ({
        ...fixture.books[0],
        isbn13: `979000000010${index}`,
        title: `Daily book ${index}`,
      })),
    };
    const fetch = jest.mocked(supabaseModule.fetchDailyDiscovery);
    fetch.mockClear();
    fetch.mockResolvedValueOnce(snapshot);
    try {
      const screen = await renderScreen(<FindScreen />);
      await screen.findByTestId('daily-book-9790000000100');
      expect(
        within(screen.getByTestId('daily-books-list')).getAllByTestId(/^daily-book-/)
      ).toHaveLength(6);
      const firstCard = screen.getByTestId('daily-book-9790000000100');
      await fireEvent.press(within(firstCard).getByRole('button', { name: 'Add to library' }));
      await screen.rerender(<FindScreen />);
      expect(screen.getByTestId('daily-book-9790000000100') === firstCard).toBe(true);
      expect(within(firstCard).getByRole('button', { name: 'Added to library' })).toBeTruthy();
      expect(fetch).toHaveBeenCalledTimes(1);
      await screen.unmount();
      const reopened = await renderScreen(<FindScreen />);
      expect(reopened.getByTestId('daily-book-9790000000105')).toBeTruthy();
      expect(fetch).toHaveBeenCalledTimes(1);
      await reopened.unmount();
    } finally {
      createLibraryStorage().write(original);
    }
  });

  it('reuses the UTC cached-pick formatter across Find mounts without changing the displayed date', async () => {
    const fixture = await supabaseModule.fetchDailyDiscovery();
    const date = jest
      .spyOn(appDataProviderModule, 'useCurrentPuzzleDate')
      .mockReturnValue('2026-04-02');
    queryClient.setQueryData(dailyDiscoveryKey('2026-03-31'), {
      ...fixture,
      pickDate: '2026-03-31',
    });
    let finish!: (value: typeof fixture) => void;
    jest.mocked(supabaseModule.fetchDailyDiscovery).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const formatter = jest.spyOn(Intl, 'DateTimeFormat');
    let first: Awaited<ReturnType<typeof renderScreen>> | undefined;
    let second: Awaited<ReturnType<typeof renderScreen>> | undefined;
    try {
      first = await renderScreen(<FindScreen />);
      expect(first.getByText('Picks · Mar 31')).toBeTruthy();
      expect(first.getByLabelText('Picks from 2026-03-31')).toBeTruthy();
      await first.rerender(<FindScreen />);
      queryClient.setQueryData(dailyDiscoveryKey('2026-04-01'), {
        ...fixture,
        pickDate: '2026-04-01',
      });
      second = await renderScreen(<FindScreen />);
      expect(second.getByText('Picks · Apr 1')).toBeTruthy();
      expect(second.getByLabelText('Picks from 2026-04-01')).toBeTruthy();
      await first.rerender(<FindScreen />);
      expect(first.getByText('Picks · Apr 1')).toBeTruthy();
      expect(
        formatter.mock.calls.filter(
          ([locale, options]) => locale === 'en' && options?.timeZone === 'UTC'
        ).length
      ).toBeLessThanOrEqual(1);
      await act(() => finish({ ...fixture, pickDate: '2026-04-02' }));
      expect(await first.findByText("Today's picks")).toBeTruthy();
      expect(await second.findByText("Today's picks")).toBeTruthy();
    } finally {
      await first?.unmount();
      await second?.unmount();
      date.mockRestore();
      formatter.mockRestore();
    }
  });

  it('keeps dated cached picks during a day rollover, then switches to the new shared set', async () => {
    const fixture = await supabaseModule.fetchDailyDiscovery();
    const tomorrow = new Date(`${fixture.pickDate}T12:00:00Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const nextDay = tomorrow.toISOString().slice(0, 10);
    const date = jest
      .spyOn(appDataProviderModule, 'useCurrentPuzzleDate')
      .mockReturnValue(fixture.pickDate);
    queryClient.setQueryData(dailyDiscoveryKey(fixture.pickDate), fixture);
    let finish!: (value: typeof fixture) => void;
    jest.mocked(supabaseModule.fetchDailyDiscovery).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    try {
      const screen = await renderScreen(<FindScreen />);
      date.mockReturnValue(nextDay);
      await screen.rerender(<FindScreen />);
      expect(screen.getByLabelText(`Picks from ${fixture.pickDate}`)).toBeTruthy();
      expect(screen.getByText('Refreshing…')).toBeTruthy();
      expect(screen.getByTestId(`daily-book-${fixture.books[0].isbn13}`)).toBeTruthy();
      await act(() =>
        finish({
          pickDate: nextDay,
          books: [{ ...fixture.books[0], isbn13: '9790000000200', title: 'Next daily pick' }],
        })
      );
      expect(await screen.findByTestId('daily-book-9790000000200')).toBeTruthy();
      expect(screen.getByText("Today's picks")).toBeTruthy();
      expect(screen.queryByTestId(`daily-book-${fixture.books[0].isbn13}`)).toBeNull();
      await screen.unmount();
    } finally {
      date.mockRestore();
    }
  });

  it('uses the server publication day when a daily request crosses midnight', async () => {
    const fixture = await supabaseModule.fetchDailyDiscovery();
    const yesterday = new Date(`${fixture.pickDate}T12:00:00Z`);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const deviceDay = yesterday.toISOString().slice(0, 10);
    const date = jest
      .spyOn(appDataProviderModule, 'useCurrentPuzzleDate')
      .mockReturnValue(deviceDay);
    const fetch = jest.mocked(supabaseModule.fetchDailyDiscovery);
    fetch.mockClear();
    fetch.mockResolvedValueOnce(fixture);
    try {
      const screen = await renderScreen(<FindScreen />);
      expect(await screen.findByTestId(`daily-book-${fixture.books[0].isbn13}`)).toBeTruthy();
      expect(queryClient.getQueryData(dailyDiscoveryKey(deviceDay))).toBeUndefined();
      expect(queryClient.getQueryData(dailyDiscoveryKey(fixture.pickDate))).toEqual(fixture);
      expect(screen.getByText("Today's picks")).toBeTruthy();
      expect(fetch).toHaveBeenCalledTimes(1);
      await screen.unmount();
    } finally {
      date.mockRestore();
    }
  });

  it.each([true, false])(
    'shows an honest retry state when daily picks fail (cached: %s)',
    async (cached) => {
      const fixture = await supabaseModule.fetchDailyDiscovery();
      const yesterday = new Date(`${fixture.pickDate}T12:00:00Z`);
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      const oldDate = yesterday.toISOString().slice(0, 10);
      if (cached)
        queryClient.setQueryData(dailyDiscoveryKey(oldDate), { ...fixture, pickDate: oldDate });
      const fetch = jest.mocked(supabaseModule.fetchDailyDiscovery);
      fetch
        .mockRejectedValueOnce(new Error('Daily picks unavailable'))
        .mockRejectedValueOnce(new Error('Daily picks unavailable'))
        .mockRejectedValueOnce(new Error('Daily picks unavailable'));
      const screen = await renderScreen(<FindScreen />);
      await waitFor(
        () => expect(screen.getByRole('button', { name: 'Retry daily picks' })).toBeTruthy(),
        {
          timeout: 4500,
        }
      );
      if (cached) {
        expect(screen.getByLabelText(`Picks from ${oldDate}`)).toBeTruthy();
        expect(screen.queryByText("Today's picks")).toBeNull();
        expect(screen.getByTestId(`daily-book-${fixture.books[0].isbn13}`)).toBeTruthy();
      } else {
        expect(screen.getByRole('alert')).toHaveTextContent('Daily picks unavailable');
        expect(screen.queryByTestId('daily-books-list')).toBeNull();
      }
      fetch.mockResolvedValueOnce(fixture);
      await fireEvent.press(screen.getByRole('button', { name: 'Retry daily picks' }));
      expect(await screen.findByText("Today's picks")).toBeTruthy();
      expect(await screen.findByTestId(`daily-book-${fixture.books[0].isbn13}`)).toBeTruthy();
      await screen.unmount();
    }
  );

  it('shows an explicit empty daily shelf without inventing replacements', async () => {
    jest.mocked(supabaseModule.fetchDailyDiscovery).mockResolvedValueOnce({
      pickDate: currentPuzzleDate(),
      books: [],
    });
    const screen = await renderScreen(<FindScreen />);
    expect(await screen.findByText('No daily picks are available yet.')).toBeTruthy();
    expect(screen.queryByTestId('daily-books-list')).toBeNull();
    await screen.unmount();
  });

  it('scrolls daily picks in one horizontal row with Premise before the library action', async () => {
    const original = createLibraryStorage().read();
    createLibraryStorage().write([]);
    const screen = await renderScreen(<FindScreen />);
    expect(await screen.findByText("Today's picks")).toBeTruthy();
    expect(await screen.findByLabelText('Dune: Part One poster')).toBeTruthy();
    expect(screen.queryByText('Adaptle pick')).toBeNull();
    expect(screen.queryByText('All time')).toBeNull();
    expect(screen.queryByText('This week')).toBeNull();

    const popular = screen.getByTestId('daily-book-9780441172719');
    const row = screen.getByTestId('daily-books-list');
    expect(row.props.horizontal).toBe(true);
    expect(StyleSheet.flatten(row.props.contentContainerStyle)).toMatchObject({
      flexDirection: 'row',
      flexWrap: 'nowrap',
    });
    await fireEvent(row, 'layout', { nativeEvent: { layout: { width: 360 } } });
    expect(StyleSheet.flatten(popular.parent?.props.style)).toMatchObject({
      width: 120,
    });
    expect(StyleSheet.flatten(popular.props.style).width).toBeUndefined();
    const add = within(popular).getByRole('button', { name: 'Add to library' });
    const premise = within(popular).getByRole('button', { name: 'Premise for Dune' });
    expect(add.parent).toBe(premise.parent);
    expect(add.parent?.children.indexOf(premise)).toBeLessThan(
      add.parent?.children.indexOf(add) ?? -1
    );
    expect(StyleSheet.flatten(add.props.style)).toMatchObject({ width: 44, height: 44 });
    expect(
      within(popular).queryByRole('button', { name: 'Recommendation for Dune: unrated' })
    ).toBeNull();
    expect(within(popular).queryByRole('button', { name: 'Practice Dune' })).toBeNull();
    expect(within(popular).queryByText('Add to library')).toBeNull();
    await fireEvent.press(add);
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
    expect(
      await within(screen.getByTestId('daily-picks-section')).findByText('Added to Library')
    ).toBeTruthy();
    expect(
      within(popular).getByRole('button', { name: 'Added to library' }).props.accessibilityState
        .disabled
    ).toBe(true);
    await screen.unmount();
    if (original) createLibraryStorage().write(original);
  });

  it('shows a surprise adaptation candidate without search input', async () => {
    const original = createLibraryStorage().read();
    createLibraryStorage().write([]);
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.press(screen.getByRole('button', { name: /Surprise me/ }));

    expect(await screen.findByTestId('surprise-section')).toBeTruthy();
    expect(screen.queryByText('Surprise pick, press')).toBeNull();
    await waitFor(() => expect(screen.getAllByLabelText('Dune: Part One poster')).toHaveLength(2));
    const result = screen.getByTestId('find-result-9780441172719');
    const popular = screen.getByTestId('daily-book-9780441172719');
    expect(within(result).queryByText('Add to Library to explore')).toBeNull();
    const resultAdd = within(result).getByRole('button', { name: 'Add to library' });
    const popularAdd = within(popular).getByRole('button', { name: 'Add to library' });
    expect(popularAdd).toBeTruthy();
    expect(StyleSheet.flatten(popularAdd.props.style)).toEqual(
      StyleSheet.flatten(resultAdd.props.style)
    );
    expect(resultAdd.parent).toBe(
      within(result).getByRole('button', { name: 'Premise for Dune' }).parent
    );
    expect(within(result).queryByRole('button', { name: 'Practice Dune' })).toBeNull();
    await fireEvent.press(resultAdd);
    const resultAdded = within(result).getByRole('button', { name: 'Added to library' });
    const popularAdded = within(popular).getByRole('button', { name: 'Added to library' });
    expect(
      StyleSheet.flatten(within(result).getByText('Added to Library').props.style)
    ).toMatchObject({ fontSize: 12, lineHeight: 16 });
    expect(resultAdded.props.accessibilityState.disabled).toBe(true);
    expect(popularAdded.props.accessibilityState.disabled).toBe(true);
    expect(
      screen.queryAllByRole('button', { name: 'Recommendation for Dune: unrated' })
    ).toHaveLength(0);
    await screen.unmount();
    if (original) createLibraryStorage().write(original);
  });

  it('keeps Surprise busy until settlement and only then replaces active search results', async () => {
    const { books: batch } = await supabaseModule.fetchDailyDiscovery();
    let finish!: (books: BookCandidate[]) => void;
    const surprise = jest.mocked(supabaseModule.getSurpriseBooks);
    surprise.mockClear();
    surprise.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const screen = await renderScreen(<FindScreen />);
    const search = await openFindSearch(screen);
    await fireEvent.changeText(search, 'Project Hail Mary');
    await fireEvent(search, 'submitEditing');
    expect(await screen.findByTestId('find-result-9780385547345')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Surprise me' }));
    const control = screen.getByRole('button', { name: 'Surprise me' });
    expect(control.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    expect(screen.getByTestId('find-result-9780385547345')).toBeTruthy();
    expect(screen.queryByTestId('surprise-section')).toBeNull();
    await fireEvent.press(control);
    expect(surprise).toHaveBeenCalledTimes(1);

    await act(() => finish(batch));

    expect(screen.getByTestId(`find-result-${batch[0].isbn13}`)).toBeTruthy();
    expect(screen.queryByTestId('find-result-9780385547345')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Surprise me' }).props.accessibilityState
    ).toMatchObject({
      busy: false,
      disabled: false,
    });
  });

  it('clears an empty Surprise batch, resets its exclusions, and allows recovery', async () => {
    const { books: batch } = await supabaseModule.fetchDailyDiscovery();
    const surprise = jest.mocked(supabaseModule.getSurpriseBooks);
    surprise.mockResolvedValueOnce(batch).mockResolvedValueOnce([]).mockResolvedValueOnce(batch);
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Surprise me' }));
    expect(await screen.findByTestId('surprise-section')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Surprise me' }));
    expect(await screen.findByText('No surprise adaptation is available right now.')).toBeTruthy();
    expect(screen.queryByTestId('surprise-section')).toBeNull();
    expect(surprise).toHaveBeenLastCalledWith(
      expect.objectContaining({
        excludeIsbns: batch.map((book) => book.isbn13),
      })
    );
    expect(
      screen.getByRole('button', { name: 'Surprise me' }).props.accessibilityState
    ).toMatchObject({
      busy: false,
      disabled: false,
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Surprise me' }));
    expect(await screen.findByTestId('surprise-section')).toBeTruthy();
    expect(surprise).toHaveBeenLastCalledWith(expect.objectContaining({ excludeIsbns: [] }));
    expect(screen.queryByText('No surprise adaptation is available right now.')).toBeNull();
  });

  it('replaces three Surprise grid cards, avoids the previous batch, and retains them through failure and recovery', async () => {
    const makeBatch = (offset: number): BookCandidate[] =>
      Array.from({ length: 3 }, (_, index) => ({
        isbn13: String(9780000000100 + offset + index),
        title: `Surprise Book ${offset + index}`,
        author: 'An Author',
        genre: null,
        coverTheme: 'scifi_teal',
        numberOfPages: null,
        publicationYear: null,
        subjects: [],
        source: 'openlibrary_manual',
        movieTitle: `Surprise Film ${offset + index}`,
        moviePosterPath: `/surprise-${offset + index}.jpg`,
      }));
    const first = makeBatch(0);
    const second = makeBatch(3);
    let finishRetry!: (books: BookCandidate[]) => void;
    const surprise = jest.mocked(supabaseModule.getSurpriseBooks);
    surprise
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second)
      .mockRejectedValueOnce(new Error('Surprise unavailable'))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishRetry = resolve;
          })
      );
    const responders = jest.spyOn(PanResponder, 'create');
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Surprise me' }));
    const grid = await screen.findByTestId('surprise-books-grid');
    expect(within(grid).getAllByTestId(/^find-result-/)).toHaveLength(3);
    const sections = grid.parent?.parent?.children ?? [];
    const recommendationSection = screen.getByText("Today's picks").parent?.parent;
    expect(sections.indexOf(screen.getByTestId('surprise-section'))).toBeGreaterThan(
      sections.indexOf(recommendationSection!)
    );
    for (const book of first) {
      const card = within(grid).getByTestId(`find-result-${book.isbn13}`);
      expect(within(card).getByLabelText(`${book.movieTitle} poster`)).toBeTruthy();
      expect(within(card).getByRole('button', { name: `Premise for ${book.title}` }).parent).toBe(
        within(card).getByRole('button', { name: 'Add to library' }).parent
      );
      expect(within(card).queryByRole('button', { name: /Recommendation/ })).toBeNull();
    }
    const release = responders.mock.calls[0][0].onPanResponderRelease;
    const animation = jest.spyOn(Animated, 'timing').mockReturnValueOnce({
      start: (callback) => callback?.({ finished: true }),
      stop: jest.fn(),
      reset: jest.fn(),
    });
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
    animation.mockRestore();
    responders.mockRestore();
    expect(within(grid).getAllByTestId(/^find-result-/)).toHaveLength(2);
    expect(screen.queryByTestId(`find-result-${first[0].isbn13}`)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Surprise me' }));
    await screen.findByTestId(`find-result-${second[0].isbn13}`);
    expect(surprise).toHaveBeenLastCalledWith(
      expect.objectContaining({
        excludeIsbns: first.map((book) => book.isbn13),
      })
    );
    expect(screen.queryByTestId(`find-result-${first[0].isbn13}`)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Surprise me' }));
    expect(await screen.findByText('Surprise unavailable')).toBeTruthy();
    expect(
      within(screen.getByTestId('surprise-books-grid')).getAllByTestId(/^find-result-/)
    ).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Surprise me' })).not.toBeDisabled();

    await fireEvent.press(screen.getByRole('button', { name: 'Surprise me' }));
    expect(screen.queryByText('Surprise unavailable')).toBeNull();
    expect(screen.getByRole('button', { name: 'Surprise me' })).toBeDisabled();
    expect(surprise).toHaveBeenLastCalledWith(
      expect.objectContaining({
        excludeIsbns: second.map((book) => book.isbn13),
      })
    );
    expect(screen.getByTestId(`find-result-${second[0].isbn13}`)).toBeTruthy();
    await act(() => finishRetry(first));
    expect(screen.getByTestId(`find-result-${first[0].isbn13}`)).toBeTruthy();
    expect(screen.queryByTestId(`find-result-${second[0].isbn13}`)).toBeNull();
    expect(screen.getByRole('button', { name: 'Surprise me' })).not.toBeDisabled();
  });

  it('supports dismissing a transient search result without adding it', async () => {
    const screen = await renderScreen(<FindScreen />);
    await fireEvent.changeText(await openFindSearch(screen), 'Project Hail Mary');
    await fireEvent(await openFindSearch(screen), 'submitEditing');
    expect(await screen.findByText('Project Hail Mary')).toBeTruthy();
    expect(screen.getByLabelText('Screen poster unavailable')).toBeTruthy();
    expect(screen.queryByTestId('surprise-section')).toBeNull();
    expect(screen.getByText('Dismiss')).toBeTruthy();
  });

  it('keeps saved-edition recommendations off matching Find results', async () => {
    const original = createLibraryStorage().read();
    createLibraryStorage().write([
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
    await fireEvent.changeText(await openFindSearch(screen), 'Project Hail Mary');
    await fireEvent(await openFindSearch(screen), 'submitEditing');
    const result = await screen.findByTestId('find-result-9780385547345');
    expect(
      within(result).queryByRole('button', {
        name: 'Recommendation for Project Hail Mary: book',
      })
    ).toBeNull();
    expect(createLibraryStorage().read()).toEqual([
      expect.objectContaining({
        isbn13: '9780000000009',
        recommendation: 'BOOK',
      }),
    ]);
    await screen.unmount();
    if (original) createLibraryStorage().write(original);
  });

  it.each(['search', 'surprise', 'daily'])(
    'offers confirmation for an eligible saved match from %s',
    async (source) => {
      const original = createLibraryStorage().read();
      const originalQueue = localStorage.get('offline-mutations');
      localStorage.set('offline-mutations', []);
      const isDune = source === 'surprise' || source === 'daily';
      const saved: LibraryBook = {
        isbn13: '9780000000009',
        title: isDune ? 'Dune' : 'Project Hail Mary',
        author: isDune ? 'Frank Herbert' : 'Andy Weir',
        genre: null,
        coverTheme: 'scifi_teal',
        recommendation: 'BOOK',
      };
      createLibraryStorage().write([saved]);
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
        await fireEvent.changeText(await openFindSearch(screen), saved.title);
        await fireEvent(await openFindSearch(screen), 'submitEditing');
      } else if (source === 'surprise') {
        await fireEvent.press(screen.getByRole('button', { name: 'Surprise me' }));
        await screen.findByTestId('surprise-section');
      } else {
        await screen.findByTestId('daily-book-9780441172719');
      }
      const actions = await screen.findAllByRole('button', { name: 'Update saved book' });
      await fireEvent.press(actions[0]);
      expect(screen.getByText('Update saved book?')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Keep existing' }));
      expect(localStorage.get('offline-mutations')).toEqual([]);
      expect(createLibraryStorage().read()).toEqual([saved]);
      await screen.unmount();
      if (original) createLibraryStorage().write(original);
      if (originalQueue) localStorage.set('offline-mutations', originalQueue);
      else localStorage.remove('offline-mutations');
    }
  );

  it.each(['same ISBN', 'different ISBN'])(
    'queues a confirmed %s update without removing the saved book',
    async (edition) => {
      const original = createLibraryStorage().read();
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
      createLibraryStorage().write([saved]);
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
      await fireEvent.changeText(await openFindSearch(screen), saved.title);
      await fireEvent(await openFindSearch(screen), 'submitEditing');
      await fireEvent.press(await screen.findByRole('button', { name: 'Update saved book' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Confirm saved book update' }));
      expect(createLibraryStorage().read()).toEqual([saved]);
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
      expect(createLibraryStorage().read()?.[0].recommendation).toBe('BOOK');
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
        expect(createLibraryStorage().read()).toEqual([saved]);
      }
      await screen.unmount();
      if (original) createLibraryStorage().write(original);
      if (originalQueue) localStorage.set('offline-mutations', originalQueue);
      else localStorage.remove('offline-mutations');
    }
  );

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

  it('explains artwork gestures below the Library filters in both views', async () => {
    const screen = await renderScreen(<LibraryScreen />);
    const helper = 'Tap a card to flip the artwork. Long-press to enlarge.';

    expect(screen.getByText(helper)).toBeTruthy();
    await showLibraryList(screen);
    expect(screen.getByText(helper)).toBeTruthy();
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
    expect(screen.getByText(/Effective 15 December 2026/)).toBeTruthy();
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
    expect(
      screen.getByText(/app sends the ISBN, title, and author of each book in your Library/)
    ).toBeTruthy();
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
              },
            }}
            premiseAvailable
            onPractice={onPlay}
            onRecommend={jest.fn()}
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
    await fireEvent.press(screen.getByRole('button', { name: 'Which first? One' }));
    expect(screen.getByText('Book ↔ Movie')).toBeTruthy();
    expect(screen.getAllByText('One')).toHaveLength(2);
    expect(screen.getByText('Read first if…')).toBeTruthy();
    expect(
      within(screen.getByLabelText('When to read first')).getByLabelText('One book cover')
    ).toBeTruthy();
    expect(
      within(screen.getByLabelText('When to watch first')).getByLabelText('One: The Movie poster')
    ).toBeTruthy();
    expect(screen.queryByText('Different Stories')).toBeNull();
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
    expect(StyleSheet.flatten(control.props.style)).toMatchObject({ minHeight: 44 });
    await fireEvent.press(control);
    expect(grid.getByText('Book ↔ Movie')).toBeTruthy();
    expect(grid.getByText('Book')).toBeTruthy();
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
      responders.mockRestore();
      artwork.mockRestore();
      moves.mockRestore();
    }
  });

  it('opens a unified Common Thread, flips both artworks and navigates partners', async () => {
    queryClient.setQueryData(['book-common-threads', '9781440657795'], { BOOK: {} });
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
    await fireEvent.press(screen.getByRole('button', { name: 'Common Thread for Red Dragon' }));
    expect(await screen.findByText('Books written by Thomas Harris')).toBeTruthy();
    expect(screen.getByRole('header')).toHaveTextContent('Common Thread');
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
    await fireEvent.press(screen.getByRole('button', { name: 'Previous Common Thread' }));
    expect(screen.getByText('1 of 2')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close Common Thread' }));
    expect(screen.queryByText('Books written by Thomas Harris')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Show book cover for Red Dragon' }));
    await fireEvent.press(screen.getByRole('button', { name: 'More actions for Red Dragon' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Common Thread for Red Dragon' }));
    expect(screen.getByRole('header')).toHaveTextContent('Common Thread');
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
        await fireEvent.press(screen.getByRole('button', { name: 'Common Thread for Red Dragon' }));
        expect(await screen.findByText('1 of 2')).toBeTruthy();
        await fireEvent.press(
          screen.getByRole('button', { name: 'Red Dragon, show movie posters for both' })
        );
        await fireEvent.press(screen.getByRole('button', { name: 'Next Common Thread' }));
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
        await fireEvent.press(screen.getByRole('button', { name: 'Close Common Thread' }));
        expect(screen.queryByTestId('common-thread-artwork-pair')).toBeNull();
        await fireEvent.press(screen.getByRole('button', { name: 'More actions for Red Dragon' }));
        await fireEvent.press(screen.getByRole('button', { name: 'Common Thread for Red Dragon' }));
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
    await fireEvent.press(screen.getByRole('button', { name: 'Common Thread for Lonely' }));
    expect(await screen.findByText('No Common Thread is available yet.')).toBeTruthy();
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
    await fireEvent.press(screen.getByRole('button', { name: 'Common Thread for Single' }));
    expect(await screen.findByText('Books written by Thomas Harris')).toBeTruthy();
    expect(screen.queryByText('Swipe to explore more connections')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next Common Thread' })).toBeNull();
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
