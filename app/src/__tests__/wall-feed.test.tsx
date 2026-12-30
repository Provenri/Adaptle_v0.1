import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render as baseRender, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Platform, StyleSheet } from 'react-native';
import * as Haptics from 'expo-haptics';
import * as supabaseModule from '@/lib/supabase';

import WallScreen, { WallCard } from '@/app/wall';
import type { LibraryBook } from '@/data/library-data';
import { parseWallFeed, type WallPair } from '@/data/wall-data';

jest.mock('expo-router', () => ({
  usePathname: () => '/wall',
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: () => undefined,
    set: () => undefined,
    remove: () => undefined,
    getAllKeys: () => [],
  }),
}));

jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(async () => undefined),
}));

jest.mock('@/lib/guest-identity', () => ({
  getGuestIdentity: jest.fn(async () => ({
    alias: 'Watson 314',
    userId: 'test-user',
  })),
}));

jest.mock('@/lib/supabase', () => ({
  searchBookCatalog: jest.fn(async () => []),
  getSurpriseBooks: jest.fn(async () => []),
  fetchCatalogStoryPremise: jest.fn(async () => null),
  fetchWallRecommendationDetails: jest.fn(async () => [
    { recommendation: 'BOOK', alias: 'Jane 123', isCurrentUser: false },
  ]),
  fetchCatalogAdaptationPreview: jest.fn(async () => ({
    storyPremise: null,
    adaptationComparison: null,
  })),
}));

jest.mock('expo-image', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { Image: View };
});

const testQueryClient = new QueryClient({
  defaultOptions: { queries: { gcTime: Infinity, retry: false } },
});

afterEach(() => testQueryClient.clear());

function render(ui: ReactElement) {
  return baseRender(<QueryClientProvider client={testQueryClient}>{ui}</QueryClientProvider>);
}

const mockUseWallFeed = jest.fn();
jest.mock('@/hooks/use-wall-feed', () => ({
  useWallFeed: () => mockUseWallFeed(),
}));

jest.mock('@/providers/app-data-provider', () => ({
  useLibraryData: () => ({
    books: [],
    pendingUpdateIsbns: [],
    saveBook: jest.fn(),
    updateSavedBook: jest.fn(),
    updateRecommendation: jest.fn(),
    removeBook: jest.fn(),
  }),
}));

const book: LibraryBook = {
  isbn13: '9780000000001',
  title: 'The Book',
  author: 'The Author',
  publicationYear: 1999,
  genre: 'Drama',
  coverTheme: 'literary_terracotta',
  bookCoverUrl: 'https://example.invalid/book.jpg',
  bookCoverPublisher: 'The Publisher',
  tmdbId: 42,
  movieTitle: 'The Movie',
  movieYear: 2003,
  director: 'The Director',
  moviePosterPath: '/movie.jpg',
  storyPremise: 'A complete Wall premise carried with the pair snapshot.',
  premiseAvailable: true,
};

const pair: WallPair = {
  id: 'wall:9780000000001',
  source: 'ADAPTLE',
  sharedByAliases: [],
  book,
  latestSnippetAt: '2026-12-21T14:30:00+00:00',
  hasMoreSnippets: false,
  recommendationCount: 0,
  snippets: [
    {
      id: 'new',
      type: 'COMMON_THREAD',
      body: 'Directed by the same filmmaker',
      publishedAt: '2026-12-21T14:30:00+00:00',
      connectionCategory: 'The Director',
      connectionMode: 'MOVIE',
      partner: {
        ...book,
        isbn13: '9780000000002',
        title: 'Partner Book',
        author: 'Partner Author',
        publicationYear: 1985,
        movieTitle: 'Partner Movie',
        director: 'Partner Director',
        movieYear: 1995,
      },
    },
    {
      id: 'old',
      type: 'WHY_READ',
      body: 'Read for the richer inner narrative.',
      publishedAt: '2026-12-21T14:00:00+00:00',
      connectionCategory: null,
      connectionMode: null,
      partner: null,
    },
  ],
};

it('flips Wall artwork and its metadata together', async () => {
  jest.mocked(Haptics.selectionAsync).mockClear();
  const screen = await render(<WallCard pair={pair} />);
  expect(screen.queryByText('Tap to flip cover')).toBeNull();
  expect(screen.queryByText('Book + movie pair')).toBeNull();
  expect(StyleSheet.flatten(screen.getByTestId('poster-frame-The Book').props.style)).toMatchObject(
    {
      aspectRatio: 5 / 2,
      width: '100%',
    }
  );
  expect(screen.getAllByText('The Movie').length).toBeGreaterThanOrEqual(1);
  expect(screen.getByText('The Director · 2003')).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: 'Show book cover for The Book' }));
  expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);

  expect(screen.getByText('The Book')).toBeTruthy();
  expect(screen.getByText('The Author · 1999')).toBeTruthy();
  expect(screen.getByLabelText('The Book book cover').props.contentFit).toBe('cover');
  expect(screen.queryByLabelText('The Movie poster')).toBeNull();
});

it('shows Premise, Comparison and Threads with counts instead of an inline thread', async () => {
  const screen = await render(<WallCard pair={pair} />);

  expect(screen.getByRole('button', { name: 'Premise' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Comparison, 1' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Threads, 1' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Recommendations, 0' })).toBeTruthy();
  expect(screen.queryByText('Read for the richer inner narrative.')).toBeNull();
  expect(screen.queryByText('Directed by the same filmmaker')).toBeNull();
  expect(screen.getAllByText(/Dec 21/)).toHaveLength(1);
});

it('adds an unsaved Wall pair and increments the recommendation count immediately', async () => {
  const screen = await render(<WallCard pair={pair} />);

  await fireEvent.press(screen.getByRole('button', { name: 'Recommendations, 0' }));
  expect(screen.getByText('Which would you recommend?')).toBeTruthy();
  expect(screen.queryByText('Remove from library')).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Recommend book' }));

  expect(screen.getByRole('button', { name: 'Recommendations, 1' })).toBeTruthy();
});

it('never offers Remove from Library from a Wall recommendation dialog', async () => {
  const library = {
    books: [{ ...book, recommendation: 'BOOK' as const }],
    pendingUpdateIsbns: [],
    onAdd: jest.fn(() => true),
  };
  const screen = await render(<WallCard library={library} pair={pair} />);

  await fireEvent.press(screen.getByRole('button', { name: 'Recommendations, 0' }));

  expect(screen.getByText('Which would you recommend?')).toBeTruthy();
  expect(screen.queryByText('Remove from library')).toBeNull();
  expect(screen.getByText('Clear recommendation')).toBeTruthy();
});

it('shows recommendation alias groups in the Wall heart modal', async () => {
  const screen = await render(<WallCard pair={pair} />);

  await fireEvent.press(screen.getByRole('button', { name: 'Recommendations, 0' }));

  expect(await screen.findByText('Book · 1')).toBeTruthy();
  expect(screen.getByText('Jane 123')).toBeTruthy();
});

it('shows recommendation loading state until the alias request completes', async () => {
  let resolveDetails!: (
    value: { recommendation: 'BOOK'; alias: string; isCurrentUser: boolean }[]
  ) => void;
  jest
    .mocked(supabaseModule.fetchWallRecommendationDetails)
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDetails = resolve;
        })
    );
  const screen = await render(<WallCard pair={pair} />);

  await fireEvent.press(screen.getByRole('button', { name: 'Recommendations, 0' }));
  expect(screen.getByText('Loading recommendations…')).toBeTruthy();

  await act(async () => {
    resolveDetails([{ recommendation: 'BOOK', alias: 'Bennett 664', isCurrentUser: false }]);
  });

  expect(await screen.findByText('Bennett 664')).toBeTruthy();
  expect(screen.queryByText('Loading recommendations…')).toBeNull();
});

it('keeps the recommendation loading state visible for a fast alias request', async () => {
  const screen = await render(<WallCard pair={pair} />);

  await fireEvent.press(screen.getByRole('button', { name: 'Recommendations, 0' }));

  expect(screen.getByText('Loading recommendations…')).toBeTruthy();
  expect(screen.queryByText('Jane 123')).toBeNull();
  expect(await screen.findByText('Jane 123')).toBeTruthy();
});

it('clears and reapplies a saved Wall recommendation without stale count or heart state', async () => {
  const library = {
    books: [{ ...book, recommendation: 'BOOK' as const }],
    pendingUpdateIsbns: [],
    onAdd: jest.fn(() => true),
  };
  const ratedPair: WallPair = { ...pair, recommendationCount: 1 };
  const screen = await render(<WallCard library={library} pair={ratedPair} />);

  await fireEvent.press(screen.getByRole('button', { name: 'Recommendations, 1' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Clear recommendation' }));

  expect(screen.getByRole('button', { name: 'Recommendations, 0' })).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: 'Recommendations, 0' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Recommend movie' }));

  expect(screen.getByRole('button', { name: 'Recommendations, 1' })).toBeTruthy();
});

it('shows aggregated aliases and the canonical discovery actions', async () => {
  const sharedPair: WallPair = {
    ...pair,
    sharedByAliases: ['Watson 314', 'Darcy 271'],
    snippets: pair.snippets,
  };
  const screen = await render(<WallCard pair={sharedPair} />);

  expect(screen.getByText('Shared by Watson 314, Darcy 271')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Premise' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Comparison, 1' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Threads, 1' })).toBeTruthy();
});

it('renders a legacy persisted user share alias without crashing', async () => {
  const legacyPair: WallPair = {
    ...pair,
    sharedByAliases: undefined,
    sharedByAlias: 'Watson 314',
  };
  const screen = await render(<WallCard pair={legacyPair} />);

  expect(screen.getByText('Shared by Watson 314')).toBeTruthy();
});

it('opens the premise from the first publication snapshot without another request', async () => {
  jest.mocked(supabaseModule.fetchCatalogStoryPremise).mockClear();
  const screen = await render(<WallCard pair={pair} />);

  await fireEvent.press(screen.getByRole('button', { name: 'Premise' }));

  expect(screen.getByText(book.storyPremise!)).toBeTruthy();
  expect(supabaseModule.fetchCatalogStoryPremise).not.toHaveBeenCalled();
});

it('shows published comparison parts in the Which first dialog', async () => {
  const screen = await render(<WallCard pair={pair} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Comparison, 1' }));

  expect(screen.getByLabelText('Book and Movie comparison')).toBeTruthy();
  expect(screen.queryByText('Book ↔ Movie')).toBeNull();
  expect(screen.getByText('Read first if…')).toBeTruthy();
  expect(screen.getByText('Read for the richer inner narrative.')).toBeTruthy();
  expect(screen.queryByText('Watch first if…')).toBeNull();
  expect(screen.queryByText('Adaptation takeaway')).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Close adaptation comparison' }));
  expect(screen.queryByText('Read first if…')).toBeNull();
});

it('enlarges read-first artwork with book metadata when tapped', async () => {
  jest.mocked(Haptics.selectionAsync).mockClear();
  const screen = await render(<WallCard pair={pair} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Comparison, 1' }));
  await fireEvent(
    screen.getByRole('button', { name: 'Enlarge book cover for The Book' }),
    'longPress'
  );

  expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
  const preview = screen.getByTestId('comparison-artwork-preview-book');
  expect(within(preview).getByText('Book')).toBeTruthy();
  expect(within(preview).getByText('The Book')).toBeTruthy();
  expect(within(preview).getByText('The Author · 1999')).toBeTruthy();
  expect(within(preview).getByText('Publisher: The Publisher')).toBeTruthy();

  await fireEvent.press(
    screen.getByRole('button', { name: 'Close enlarged artwork for The Book' })
  );
  expect(screen.queryByTestId('comparison-artwork-preview-book')).toBeNull();
});

it('enlarges watch-first artwork with movie metadata when tapped', async () => {
  const watchSnippet = {
    id: 'watch',
    type: 'WHY_WATCH' as const,
    body: 'Watch for the visceral screen treatment.',
    publishedAt: '2026-12-21T14:00:00+00:00',
    connectionCategory: null,
    connectionMode: null,
    partner: null,
  };
  const screen = await render(
    <WallCard pair={{ ...pair, snippets: [pair.snippets[0]!, watchSnippet] }} />
  );

  await fireEvent.press(screen.getByRole('button', { name: 'Comparison, 1' }));
  await fireEvent(
    screen.getByRole('button', { name: 'Enlarge movie poster for The Movie' }),
    'longPress'
  );

  const preview = screen.getByTestId('comparison-artwork-preview-movie');
  expect(within(preview).getByText('Movie')).toBeTruthy();
  expect(within(preview).getByText('The Movie')).toBeTruthy();
  expect(within(preview).getByText('The Director · 2003')).toBeTruthy();
  expect(within(preview).getByText('Source: TMDB')).toBeTruthy();
});

it('shows specific differences as published Wall comparison parts', async () => {
  const specificSnippet = {
    id: 'specific',
    type: 'SPECIFIC_DIFFERENCE' as const,
    body: 'The film combines three investigators into one lead.',
    publishedAt: '2026-12-21T15:00:00+00:00',
    connectionCategory: 'CHARACTER',
    connectionMode: null,
    partner: null,
  };
  const screen = await render(
    <WallCard pair={{ ...pair, snippets: [specificSnippet, ...pair.snippets] }} />
  );

  expect(screen.getByRole('button', { name: 'Comparison, 2' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Comparison, 2' }));
  expect(screen.getByText('Specific differences')).toBeTruthy();
  expect(screen.getByText('Character')).toBeTruthy();
  expect(screen.getByText('The film combines three investigators into one lead.')).toBeTruthy();
  expect(screen.getByText('Read first if…')).toBeTruthy();
  expect(screen.getByText('Read for the richer inner narrative.')).toBeTruthy();
  expect(screen.queryByText('Watch first if…')).toBeNull();
  expect(screen.queryByText('Adaptation takeaway')).toBeNull();
});

it('shows action icons without visible labels', async () => {
  const screen = await render(<WallCard pair={pair} />);
  expect(screen.queryByText('Premise')).toBeNull();
  expect(screen.queryByText('Comparison')).toBeNull();
  expect(screen.queryByText('Threads')).toBeNull();
});

it('lists Common Threads in the Threads popup with partner title styling', async () => {
  const screen = await render(<WallCard pair={pair} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Threads, 1' }));

  const popup = screen.getByTestId('wall-threads-9780000000001');
  expect(within(popup).getByLabelText('Threads heading')).toBeTruthy();
  expect(within(popup).getByText('Threads')).toBeTruthy();
  expect(within(popup).queryByText('THREADS')).toBeNull();
  expect(within(popup).getByText(/In common with/)).toBeTruthy();
  expect(StyleSheet.flatten(within(popup).getByText('Partner Movie').props.style)).toMatchObject({
    color: '#A84732',
    fontStyle: 'italic',
  });
  const threadRow = within(popup).getByTestId('common-thread-row');
  expect(within(threadRow).getByText('The Director')).toBeTruthy();
  expect(within(threadRow).getByText('Directed by the same filmmaker')).toBeTruthy();
  expect(within(popup).queryByText('Read for the richer inner narrative.')).toBeNull();
});

it('hides zero counts and disables empty sections', async () => {
  const screen = await render(<WallCard pair={{ ...pair, snippets: [pair.snippets[1]!] }} />);

  const threads = screen.getByRole('button', { name: 'Threads' });
  expect(threads.props.accessibilityState.disabled).toBe(true);
  expect(screen.getByRole('button', { name: 'Comparison, 1' })).toBeTruthy();
});

it('flips and enlarges the Common Thread partner thumbnail', async () => {
  jest.mocked(Haptics.selectionAsync).mockClear();
  const screen = await render(<WallCard pair={pair} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Threads, 1' }));
  const thumbnail = screen.getByRole('button', { name: 'Show book cover for Partner Book' });

  await fireEvent.press(thumbnail);
  expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Show movie poster for Partner Book' })).toBeTruthy();

  await fireEvent(
    screen.getByRole('button', { name: 'Show movie poster for Partner Book' }),
    'longPress'
  );
  expect(Haptics.selectionAsync).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId('partner-preview-9780000000002')).toBeTruthy();
  expect(screen.getByText('Partner Author · 1985')).toBeTruthy();

  await fireEvent.press(
    screen.getByRole('button', { name: 'Close enlarged artwork for Partner Book' })
  );
  expect(screen.queryByTestId('partner-preview-9780000000002')).toBeNull();
});

it('adds the pair and the Common Thread partner to the Library', async () => {
  jest.useFakeTimers();
  try {
    const onAdd = jest.fn(() => true);
    const screen = await render(
      <WallCard library={{ books: [], pendingUpdateIsbns: [], onAdd }} pair={pair} />
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Add to library' }));
    expect(screen.getByText('Added to Library')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Threads, 1' }));
    const popup = screen.getByTestId('wall-threads-9780000000001');
    await fireEvent.press(within(popup).getByRole('button', { name: 'Add to library' }));
    expect(screen.getAllByText('Added to Library')).toHaveLength(1);
    expect(within(popup).queryByText('Added to Library')).toBeNull();

    expect(onAdd).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ isbn13: book.isbn13, movieTitle: 'The Movie', releaseYear: 2003 })
    );
    expect(onAdd).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ isbn13: '9780000000002', title: 'Partner Book' })
    );

    await act(async () => jest.advanceTimersByTime(1800));
    expect(screen.queryAllByText('Added to Library')).toHaveLength(0);
  } finally {
    jest.useRealTimers();
  }
});

it('marks a Wall pair that is already saved', async () => {
  const screen = await render(
    <WallCard library={{ books: [book], pendingUpdateIsbns: [], onAdd: jest.fn() }} pair={pair} />
  );

  const saved = screen.getByRole('button', { name: 'Added to library' });
  expect(saved.props.accessibilityState.disabled).toBe(true);
});

it('enlarges the visible banner artwork on long press', async () => {
  jest.mocked(Haptics.selectionAsync).mockClear();
  const screen = await render(<WallCard pair={pair} />);
  await fireEvent(
    screen.getByRole('button', { name: 'Show book cover for The Book' }),
    'longPress'
  );
  expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);

  const preview = screen.getByTestId('wall-artwork-preview-9780000000001');
  expect(within(preview).getByText('Movie')).toBeTruthy();
  expect(within(preview).getByText('The Movie')).toBeTruthy();
  expect(within(preview).getByText('The Director · 2003')).toBeTruthy();

  await fireEvent.press(
    screen.getByRole('button', { name: 'Close enlarged artwork for The Book' })
  );
  expect(screen.queryByTestId('wall-artwork-preview-9780000000001')).toBeNull();
});

it('keeps metadata aligned when a poster fails', async () => {
  const screen = await render(<WallCard pair={pair} />);
  await fireEvent(screen.getByLabelText('The Movie poster'), 'error');

  expect(screen.getByText('The Book')).toBeTruthy();
  expect(screen.getByText('The Author · 1999')).toBeTruthy();
});

it('rejects unordered or incomplete Wall responses', () => {
  expect(() =>
    parseWallFeed({
      slotStart: pair.latestSnippetAt,
      serverTime: pair.latestSnippetAt,
      pairs: [
        {
          ...pair,
          snippets: [...pair.snippets].reverse(),
        },
      ],
    })
  ).toThrow('Wall snippets are not newest first');

  expect(() =>
    parseWallFeed({
      slotStart: pair.latestSnippetAt,
      serverTime: pair.latestSnippetAt,
      pairs: [{ ...pair, book: { ...book, director: '' } }],
    })
  ).toThrow('Invalid Wall work response');
});

it('retains premise data from a Wall publication snapshot', () => {
  const feed = parseWallFeed({
    slotStart: pair.latestSnippetAt,
    serverTime: pair.latestSnippetAt,
    pairs: [
      {
        ...pair,
        book: {
          ...pair.book,
          storyPremise: 'Snapshot premise',
          premiseAvailable: true,
        },
      },
    ],
  });

  expect(feed.pairs[0]?.book.storyPremise).toBe('Snapshot premise');
  expect(feed.pairs[0]?.book.premiseAvailable).toBe(true);
});

it('preserves one canonical pair with all user aliases', () => {
  const feed = parseWallFeed({
    slotStart: pair.latestSnippetAt,
    serverTime: '2026-12-21T15:00:00+00:00',
    pairs: [
      {
        ...pair,
        sharedByAliases: ['Watson 314', 'Darcy 271'],
        latestSnippetAt: '2026-12-21T15:00:00+00:00',
        snippets: pair.snippets,
      },
    ],
  });

  expect(feed.pairs.map((item) => item.id)).toEqual(['wall:9780000000001']);
  expect(feed.pairs[0]?.book.isbn13).toBe(book.isbn13);
  expect(feed.pairs[0]?.sharedByAliases).toEqual(['Watson 314', 'Darcy 271']);
});

it('keeps a stale feed visible and offers retry', async () => {
  const refetch = jest.fn().mockResolvedValue(undefined);
  mockUseWallFeed.mockReturnValue({
    data: {
      slotStart: pair.latestSnippetAt,
      serverTime: pair.latestSnippetAt,
      pairs: [pair],
    },
    error: new Error('Offline'),
    isPending: false,
    refetch,
  });
  const screen = await render(<WallScreen />);

  expect(screen.getByRole('alert')).toBeTruthy();
  expect(screen.getAllByText('The Movie').length).toBeGreaterThanOrEqual(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
  expect(refetch).toHaveBeenCalledTimes(1);
});

it('refetches the Wall when pulled to refresh', async () => {
  const refreshNow = jest.fn().mockResolvedValue(undefined);
  mockUseWallFeed.mockReturnValue({
    data: { slotStart: pair.latestSnippetAt, serverTime: pair.latestSnippetAt, pairs: [pair] },
    error: null,
    isPending: false,
    refetch: jest.fn(),
    refreshNow,
  });
  const screen = await render(<WallScreen />);
  expect(screen.queryByText('New updates every hour')).toBeNull();
  expect(
    screen.queryByText(/A new book-movie pair, comparison or thread snippet/)
  ).toBeNull();

  await act(async () => {
    screen.getByTestId('wall-scroll-view').props.refreshControl.props.onRefresh();
  });
  expect(refreshNow).toHaveBeenCalledTimes(1);
});

it('offers an explicit Wall refresh control on web', async () => {
  const originalPlatform = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
  const refreshNow = jest.fn().mockResolvedValue(undefined);
  mockUseWallFeed.mockReturnValue({
    data: { slotStart: pair.latestSnippetAt, serverTime: pair.latestSnippetAt, pairs: [pair] },
    error: null,
    isPending: false,
    refetch: jest.fn(),
    refreshNow,
  });
  try {
    const screen = await render(<WallScreen />);
    const header = screen.getByTestId('wall-header-actions');
    const headerButtons = within(header).getAllByRole('button');
    expect(headerButtons.map((button) => button.props.accessibilityLabel)).toEqual([
      'Refresh Wall',
      'Search adaptations',
      'Open help for Wall',
    ]);
    expect(StyleSheet.flatten(screen.getByTestId('wall-refresh-circle').props.style)).toMatchObject(
      {
        height: 30,
        width: 30,
      }
    );

    await fireEvent.press(headerButtons[0]);
    expect(refreshNow).toHaveBeenCalledTimes(1);
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
  }
});

it('shows Search and page help in the Wall header', async () => {
  mockUseWallFeed.mockReturnValue({
    data: { slotStart: pair.latestSnippetAt, serverTime: pair.latestSnippetAt, pairs: [pair] },
    error: null,
    isPending: false,
    refetch: jest.fn(),
  });
  const screen = await render(<WallScreen />);

  expect(screen.getByRole('button', { name: 'Search adaptations' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Open help for Wall' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Surprise me' })).toBeNull();
  expect(screen.getByTestId('wall-card-wall:9780000000001')).toBeTruthy();
});

it('shows all catalogue matches without replacing the Wall feed', async () => {
  const candidate = {
    isbn13: book.isbn13,
    title: book.title,
    author: book.author,
    publicationYear: book.publicationYear ?? null,
    genre: book.genre,
    coverTheme: book.coverTheme,
    bookCoverUrl: book.bookCoverUrl,
    bookCoverPublisher: book.bookCoverPublisher,
    numberOfPages: null,
    subjects: [],
    source: 'openlibrary_manual' as const,
    hasAdaptation: true,
    inCatalog: true,
    tmdbId: book.tmdbId,
    movieTitle: book.movieTitle,
    releaseYear: book.movieYear,
    director: book.director,
    moviePosterPath: book.moviePosterPath ?? null,
  };
  const secondCandidate = {
    ...candidate,
    isbn13: '9780000000002',
    title: 'The Other Book',
    movieTitle: 'The Other Book Movie',
  };
  jest.mocked(supabaseModule.searchBookCatalog).mockResolvedValueOnce([candidate, secondCandidate]);
  mockUseWallFeed.mockReturnValue({
    data: { slotStart: pair.latestSnippetAt, serverTime: pair.latestSnippetAt, pairs: [pair] },
    error: null,
    isPending: false,
    refetch: jest.fn(),
  });
  const screen = await render(<WallScreen />);

  await fireEvent.press(screen.getByRole('button', { name: 'Search adaptations' }));
  await fireEvent.changeText(screen.getByLabelText('Search book catalog'), 'The Book');
  await fireEvent(screen.getByLabelText('Search book catalog'), 'submitEditing');

  expect(await screen.findByTestId('wall-search-result-9780000000001')).toBeTruthy();
  expect(screen.getByTestId('wall-search-result-9780000000002')).toBeTruthy();
  expect(screen.getByTestId('wall-card-wall:9780000000001')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Clear and close catalogue search' }));
  expect(screen.queryByTestId('wall-search-result-9780000000001')).toBeNull();
  expect(screen.queryByTestId('wall-search-result-9780000000002')).toBeNull();
  expect(screen.getByTestId('wall-card-wall:9780000000001')).toBeTruthy();
});
