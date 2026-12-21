import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render as baseRender, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { StyleSheet } from 'react-native';

import WallScreen, { WallCard } from '@/app/index';
import type { LibraryBook } from '@/data/library-data';
import { parseWallFeed, type WallPair } from '@/data/wall-data';

jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: () => undefined,
    set: () => undefined,
    remove: () => undefined,
    getAllKeys: () => [],
  }),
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
};

const pair: WallPair = {
  book,
  latestSnippetAt: '2026-12-21T14:30:00+00:00',
  hasMoreSnippets: false,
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
  expect(screen.queryByText('Read for the richer inner narrative.')).toBeNull();
  expect(screen.queryByText('Directed by the same filmmaker')).toBeNull();
  expect(screen.getAllByText(/Dec 21/)).toHaveLength(1);
});

it('shows published comparison parts in the Which first dialog', async () => {
  const screen = await render(<WallCard pair={pair} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Comparison, 1' }));

  expect(screen.getByText('Book ↔ Movie')).toBeTruthy();
  expect(screen.getByText('Read first if…')).toBeTruthy();
  expect(screen.getByText('Read for the richer inner narrative.')).toBeTruthy();
  expect(screen.queryByText('Watch first if…')).toBeNull();
  expect(screen.queryByText('Adaptation takeaway')).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Close adaptation comparison' }));
  expect(screen.queryByText('Read first if…')).toBeNull();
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
  const screen = await render(<WallCard pair={pair} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Threads, 1' }));
  const thumbnail = screen.getByRole('button', { name: 'Show book cover for Partner Book' });

  await fireEvent.press(thumbnail);
  expect(screen.getByRole('button', { name: 'Show movie poster for Partner Book' })).toBeTruthy();

  await fireEvent(
    screen.getByRole('button', { name: 'Show movie poster for Partner Book' }),
    'longPress'
  );
  expect(screen.getByTestId('partner-preview-9780000000002')).toBeTruthy();
  expect(screen.getByText('Partner Author · 1985')).toBeTruthy();

  await fireEvent.press(
    screen.getByRole('button', { name: 'Close enlarged artwork for Partner Book' })
  );
  expect(screen.queryByTestId('partner-preview-9780000000002')).toBeNull();
});

it('adds the pair and the Common Thread partner to the Library', async () => {
  const onAdd = jest.fn();
  const screen = await render(
    <WallCard library={{ books: [], pendingUpdateIsbns: [], onAdd }} pair={pair} />
  );

  await fireEvent.press(screen.getByRole('button', { name: 'Add to library' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Threads, 1' }));
  const popup = screen.getByTestId('wall-threads-9780000000001');
  await fireEvent.press(within(popup).getByRole('button', { name: 'Add to library' }));

  expect(onAdd).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ isbn13: book.isbn13, movieTitle: 'The Movie', releaseYear: 2003 })
  );
  expect(onAdd).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ isbn13: '9780000000002', title: 'Partner Book' })
  );
});

it('marks a Wall pair that is already saved', async () => {
  const screen = await render(
    <WallCard library={{ books: [book], pendingUpdateIsbns: [], onAdd: jest.fn() }} pair={pair} />
  );

  const saved = screen.getByRole('button', { name: 'Added to library' });
  expect(saved.props.accessibilityState.disabled).toBe(true);
});

it('enlarges the visible banner artwork on long press', async () => {
  const screen = await render(<WallCard pair={pair} />);
  await fireEvent(
    screen.getByRole('button', { name: 'Show book cover for The Book' }),
    'longPress'
  );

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
  const refetch = jest.fn().mockResolvedValue(undefined);
  mockUseWallFeed.mockReturnValue({
    data: { slotStart: pair.latestSnippetAt, serverTime: pair.latestSnippetAt, pairs: [pair] },
    error: null,
    isPending: false,
    refetch,
  });
  const screen = await render(<WallScreen />);
  expect(screen.getByText('New updates every 30 minutes')).toBeTruthy();
  expect(screen.getByText('Tap a card to flip the artwork. Long-press to enlarge.')).toBeTruthy();

  await act(async () => {
    screen.getByTestId('wall-scroll-view').props.refreshControl.props.onRefresh();
  });
  expect(refetch).toHaveBeenCalledTimes(1);
});
