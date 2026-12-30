import {
  PuzzleUnavailableError,
  buildDailyPuzzle,
  fetchAdaptationPractice,
  fetchPlayablePuzzleDates,
  shouldResolvePracticeAdaptation,
  type CatalogRow,
  type ThreadRow,
} from '@/lib/daily-puzzle';

const mockGetSupabaseClient = jest.fn();

jest.mock('@/lib/supabase', () => ({
  getSupabaseClient: () => mockGetSupabaseClient(),
  initializeAnonymousSession: jest.fn(async () => undefined),
}));

jest.mock('react-native-mmkv', () => {
  const values = new Map<string, string>();
  return {
    createMMKV: () => ({
      getString: (key: string) => values.get(key),
      set: (key: string, value: string) => values.set(key, value),
      remove: (key: string) => values.delete(key),
    }),
  };
});

const books: CatalogRow[] = Array.from({ length: 5 }, (_, index) => ({
  isbn13: `978000000000${index}`,
  book_title: `Book ${index + 1}`,
  author: `Author ${index + 1}`,
  publication_year: 1980 + index,
  genre: 'Science fiction',
  cover_theme: 'scifi_teal',
  tmdb_id: 100 + index,
  movie_title: `Movie ${index + 1}`,
  release_year: 2000 + index,
  director: `Director ${index + 1}`,
  movie_poster_path: `/poster-${index + 1}.jpg`,
  lead_characters: [`Hero ${index + 1}`, `Partner ${index + 1}`],
  lead_actors: [`Actor ${index + 1}`, `Actor B${index + 1}`],
  setting_hint: `Setting ${index + 1}`,
  character_hint: `Characters ${index + 1}`,
  story_premise: `A compelling premise for book ${index + 1}.`,
  premise_short: `A central conflict drives book ${index + 1}.`,
  premise_decoys: null,
  premise_keywords: [`conflict ${index + 1}`, 'central struggle'],
}));

const thread: ThreadRow = {
  pair_mode: 'BOOK_PAIR',
  item_a_isbn13: books[0].isbn13,
  item_b_isbn13: books[1].isbn13,
  connection_category: 'The Setting',
  connection_detail: 'Hostile other worlds',
  decoy_1_category: 'The Author',
  decoy_1_detail: 'Same writer',
  decoy_2_category: 'The Plot',
  decoy_2_detail: 'Time-loop mystery',
};

describe('playable puzzle dates', () => {
  it('returns only server-validated historical puzzle dates', async () => {
    const request = {
      abortSignal: jest.fn().mockReturnThis(),
      then: (resolve: (value: unknown) => void) =>
        resolve({ data: ['2026-12-29', '2026-12-28'], error: null }),
    };
    mockGetSupabaseClient.mockReturnValue({
      rpc: jest.fn().mockReturnValue(request),
    });
    const signal = new AbortController().signal;

    await expect(fetchPlayablePuzzleDates('2026-12-30', 7, signal)).resolves.toEqual([
      '2026-12-29',
      '2026-12-28',
    ]);
  });
});

describe('practice premise choices', () => {
  function mockCatalog(
    target: CatalogRow,
    fallback: { data: CatalogRow[] | null; error: unknown }
  ) {
    const targetQuery = {
      eq: jest.fn().mockReturnThis(),
      abortSignal: jest.fn().mockReturnThis(),
      maybeSingle: jest.fn().mockResolvedValue({ data: target, error: null }),
    };
    const fallbackQuery = {
      neq: jest.fn().mockReturnThis(),
      not: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      abortSignal: jest.fn().mockResolvedValue(fallback),
    };
    const from = jest
      .fn()
      .mockReturnValueOnce({ select: () => targetQuery })
      .mockReturnValueOnce({ select: () => fallbackQuery });
    mockGetSupabaseClient.mockReturnValue({ from });
    return { from, targetQuery, fallbackQuery };
  }

  it('uses the tailored alternatives with only the target catalogue request', async () => {
    const decoys = ['A different premise.', 'Another different premise.'];
    const target = { ...books[0], premise_decoys: decoys };
    const { from, targetQuery } = mockCatalog(target, { data: [], error: null });
    const signal = new AbortController().signal;
    const practice = await fetchAdaptationPractice(
      target.isbn13,
      undefined,
      undefined,
      undefined,
      undefined,
      signal
    );

    expect(from).toHaveBeenCalledTimes(1);
    expect(targetQuery.abortSignal).toHaveBeenCalledWith(signal);
    expect(practice.correctChoiceId).toBe(`${target.isbn13}-premise`);
    expect(practice.choices.map((choice) => choice.label)).toEqual(
      expect.arrayContaining([target.premise_short, ...decoys])
    );
    expect(practice.choices).toHaveLength(3);
  });

  it('builds practice from a prepared catalogue target without a network request', async () => {
    const target = {
      ...books[0],
      premise_decoys: ['A different premise.', 'Another different premise.'],
    };
    const from = jest.fn();
    mockGetSupabaseClient.mockReturnValue({ from });
    const practice = await fetchAdaptationPractice(
      target.isbn13,
      target.book_title,
      target.author,
      target.tmdb_id ?? undefined,
      {
        isbn13: target.isbn13,
        title: target.book_title,
        author: target.author,
        publicationYear: target.publication_year,
        genre: target.genre,
        coverTheme: target.cover_theme,
        tmdbId: target.tmdb_id ?? undefined,
        movieTitle: target.movie_title ?? undefined,
        releaseYear: target.release_year,
        director: target.director ?? undefined,
        moviePosterPath: target.movie_poster_path,
        leadActors: Array.isArray(target.lead_actors)
          ? target.lead_actors.filter((value): value is string => typeof value === 'string')
          : undefined,
        leadCharacters: Array.isArray(target.lead_characters)
          ? target.lead_characters.filter((value): value is string => typeof value === 'string')
          : undefined,
        settingHint: target.setting_hint ?? undefined,
        characterHint: target.character_hint ?? undefined,
        storyPremise: target.story_premise ?? undefined,
        premiseShort: target.premise_short ?? undefined,
        premiseDecoys: target.premise_decoys as string[],
        premiseKeywords: Array.isArray(target.premise_keywords)
          ? target.premise_keywords.filter((value): value is string => typeof value === 'string')
          : undefined,
        numberOfPages: null,
        subjects: [],
        source: 'openlibrary_manual',
      }
    );

    expect(from).not.toHaveBeenCalled();
    expect(practice.correctChoiceId).toBe(`${target.isbn13}-premise`);
    expect(practice.choices).toHaveLength(3);
  });

  it.each([
    null,
    ['Same alternative', ' same  alternative '],
    [books[0].premise_short, 'Another alternative'],
    [' ', 'Another alternative'],
  ])('fetches catalogue alternatives when stored alternatives are invalid: %s', async (decoys) => {
    const target = { ...books[0], premise_decoys: decoys };
    const { from } = mockCatalog(target, { data: books.slice(1, 3), error: null });
    const practice = await fetchAdaptationPractice(target.isbn13);

    expect(from).toHaveBeenCalledTimes(2);
    expect(practice.choices.map((choice) => choice.label)).toEqual(
      expect.arrayContaining([target.premise_short, books[1].premise_short, books[2].premise_short])
    );
    expect(practice.choices).toHaveLength(3);
  });

  it('propagates fallback catalogue errors when tailored alternatives are unavailable', async () => {
    const error = new Error('Catalogue unavailable');
    mockCatalog(books[0], { data: null, error });
    await expect(fetchAdaptationPractice(books[0].isbn13)).rejects.toBe(error);
  });
});

describe('production daily puzzle mapping', () => {
  it('only resolves practice fallbacks for adaptation lookup failures', () => {
    expect(
      shouldResolvePracticeAdaptation(
        new PuzzleUnavailableError('This book does not have a playable screen adaptation.')
      )
    ).toBe(true);
    expect(
      shouldResolvePracticeAdaptation(
        new PuzzleUnavailableError('This adaptation is not ready for premise practice yet.')
      )
    ).toBe(true);
    expect(
      shouldResolvePracticeAdaptation(
        new PuzzleUnavailableError('Practice choices are not ready yet.')
      )
    ).toBe(false);
  });

  it('builds five rounds and a deterministic three-choice bonus', () => {
    const first = buildDailyPuzzle('2026-11-20', books, thread, books.slice(0, 2));
    const second = buildDailyPuzzle('2026-11-20', books, thread, books.slice(0, 2));

    expect(first.id).toBe('1');
    expect(first.puzzle.rounds).toHaveLength(5);
    expect(first.puzzle.rounds[0].choices).toEqual(second.puzzle.rounds[0].choices);
    expect(first.puzzle.rounds[0].choices.map((choice) => choice.label)).toContain(
      'A central conflict drives book 1.'
    );
    expect(first.puzzle.bonus.choices.map((choice) => choice.id).sort()).toEqual([
      'connection',
      'decoy-1',
      'decoy-2',
    ]);
  });

  it('rejects incomplete scheduled records', () => {
    expect(() =>
      buildDailyPuzzle('2026-11-20', books.slice(0, 4), thread, books.slice(0, 2))
    ).toThrow(PuzzleUnavailableError);
  });

  it('rejects daily records without playable premise data', () => {
    expect(() =>
      buildDailyPuzzle(
        '2026-11-20',
        books.map((book, index) => (index === 0 ? { ...book, premise_short: null } : book)),
        thread,
        books.slice(0, 2)
      )
    ).toThrow('premise_short');
  });

  it('prefers same-genre premise decoys', () => {
    const variedBooks = books.map((book, index) => ({
      ...book,
      genre: index < 3 ? 'Science fiction' : 'Drama',
    }));
    const mapped = buildDailyPuzzle('2026-11-20', variedBooks, thread, variedBooks.slice(0, 2));
    const labels = mapped.puzzle.rounds[0].choices.map((choice) => choice.label);
    expect(labels).toContain('A central conflict drives book 1.');
    expect(labels).toHaveLength(3);
    expect(new Set(labels).size).toBe(3);
    expect(labels.filter((label) => /^A central conflict drives book /.test(label))).toHaveLength(
      3
    );
  });

  it('uses two stored tailored decoys instead of unrelated catalog premises', () => {
    const tailored = [
      'A reluctant hunter tests the limits of human identity.',
      'A weary detective protects engineered fugitives from capture.',
    ];
    const variedBooks = books.map((book, index) =>
      index === 0 ? { ...book, premise_decoys: tailored } : book
    );
    const mapped = buildDailyPuzzle('2026-11-20', variedBooks, thread, variedBooks.slice(0, 2));

    expect(mapped.puzzle.rounds[0].choices.map((choice) => choice.label)).toEqual(
      expect.arrayContaining([books[0].premise_short, ...tailored])
    );
    expect(mapped.puzzle.rounds[0].choices).toHaveLength(3);
  });

  it('falls back to catalog premises when stored decoys are invalid', () => {
    const mapped = buildDailyPuzzle(
      '2026-11-20',
      books.map((book, index) =>
        index === 0
          ? {
              ...book,
              premise_decoys: [book.premise_short, book.premise_short],
            }
          : book
      ),
      thread,
      books.slice(0, 2)
    );

    const labels = mapped.puzzle.rounds[0].choices.map((choice) => choice.label);
    expect(labels).toContain('A central conflict drives book 1.');
    expect(labels).toHaveLength(3);
    expect(new Set(labels).size).toBe(3);
    expect(labels.every((label) => /^A central conflict drives book \d+\.$/.test(label))).toBe(
      true
    );
  });

  it('maps crossover item kinds consistently', () => {
    const mapped = buildDailyPuzzle(
      '2026-11-20',
      books,
      { ...thread, pair_mode: 'CROSSOVER' },
      books.slice(0, 2)
    );

    expect(mapped.bonusItems.map((item) => item.kind)).toEqual(['book', 'movie']);
  });
});
