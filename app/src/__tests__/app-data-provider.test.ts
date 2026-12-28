import {
  getSyncRefreshTargets,
  mergeRemoteLibrary,
  overlayPendingLibraryMutations,
  preserveLibraryOrder,
  reconcileCompletedLibraryUpdate,
  removeLegacyBookStatus,
  reorderLibraryBook,
  upsertBookAtFront,
} from '@/providers/app-data-provider';
import {
  canStartAdaptationPractice,
  findExistingLibraryMatch,
  hasPlayableAdaptation,
  type LibraryBook,
} from '@/data/library-data';
import { clearOfflineMutations, enqueueOfflineMutation } from '@/lib/offline-queue';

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

const localBook: LibraryBook = {
  isbn13: '9780000000001',
  title: 'Future book',
  author: 'Known locally',
  coverTheme: 'literary_terracotta',
  genre: 'Fiction',
  storyPremise: 'A verified future catalog story.',
  adaptationComparison: {
    archetype: 'REMIX',
    badgeLabel: 'Different Stories',
    recommendedOrder: 'EITHER',
    readFirstIf: 'You want the book’s complete structure.',
    watchFirstIf: 'You want the film’s focused structure.',
    oneLineVerdict: 'Shared premise, distinct structures.',
    contentVersion: 1,
  },
};

describe('library refresh merging', () => {
  it('retains unchanged books and nested metadata across equivalent remote refreshes', () => {
    const saved = {
      ...localBook,
      leadActors: ['An Actor'],
      premiseDecoys: ['One', 'Two'],
      savedAt: 200,
    };
    const remote: LibraryBook = JSON.parse(JSON.stringify(saved));
    expect(mergeRemoteLibrary([remote], [saved])[0]).toBe(saved);
    const changed = mergeRemoteLibrary([{ ...remote, recommendation: 'MOVIE' }], [saved])[0];
    expect(changed).not.toBe(saved);
    expect(changed.recommendation).toBe('MOVIE');
    expect(changed.leadActors).toBe(saved.leadActors);
    expect(changed.adaptationComparison).toBe(saved.adaptationComparison);
    expect(
      mergeRemoteLibrary([{ ...remote, leadActors: ['A Different Actor'] }], [saved])[0].leadActors
    ).toEqual(['A Different Actor']);
  });

  it('only removes an old edition locally after the confirmed remote replacement is visible', () => {
    clearOfflineMutations();
    const old = { ...localBook, recommendation: 'BOOK' as const };
    const replacement = { ...old, isbn13: '9780000000002', movieTitle: 'Film', tmdbId: 42 };
    const mutation = {
      id: 'replace',
      type: 'library-replace' as const,
      payload: { isbn13: replacement.isbn13, oldIsbn13: old.isbn13 },
      createdAt: 1,
    };
    expect(() => reconcileCompletedLibraryUpdate(mutation, [], [old])).toThrow();
    expect(() => reconcileCompletedLibraryUpdate(mutation, [old, replacement], [old])).toThrow();
    expect(reconcileCompletedLibraryUpdate(mutation, [replacement], [old])).toEqual([replacement]);
  });

  it('requires verified remote facts before completing a same-ISBN update', () => {
    clearOfflineMutations();
    const mutation = {
      id: 'verify',
      type: 'library-adaptation-update' as const,
      payload: { isbn13: localBook.isbn13 },
      createdAt: 1,
    };
    expect(() => reconcileCompletedLibraryUpdate(mutation, [localBook], [localBook])).toThrow();
    const updated = { ...localBook, movieTitle: 'Film', tmdbId: 42 };
    expect(reconcileCompletedLibraryUpdate(mutation, [updated], [localBook])).toEqual([updated]);
  });

  it('refreshes only the data affected by queued changes unless a full refresh is requested', () => {
    const pending = [
      {
        id: 'save',
        type: 'library-delete' as const,
        payload: { isbn13: localBook.isbn13 },
        createdAt: 1,
      },
    ];
    expect(getSyncRefreshTargets(pending, false)).toEqual({
      refreshDaily: false,
      refreshPractice: false,
      refreshLibrary: true,
    });
    expect(getSyncRefreshTargets(pending, true)).toEqual({
      refreshDaily: true,
      refreshPractice: true,
      refreshLibrary: true,
    });
  });

  it('keeps locally cached metadata when future catalog rows are hidden by RLS', () => {
    expect(mergeRemoteLibrary([], [localBook])).toEqual([localBook]);
  });

  it('replaces a stale local ISBN when the server has a new edition of the same work', () => {
    const oldEdition = {
      ...localBook,
      isbn13: '9780307938718',
      title: 'The Sum of All Fears',
      author: 'Tom Clancy',
      bookCoverUrl: 'https://example.com/old-actor-cover.jpg',
    };
    const replacement = {
      ...oldEdition,
      isbn13: '9780399136153',
      publicationYear: 1991,
      numberOfPages: 798,
      bookCoverUrl: 'https://example.com/original-cover.jpg',
    };

    expect(mergeRemoteLibrary([replacement], [oldEdition])).toEqual([
      expect.objectContaining({
        isbn13: '9780399136153',
        bookCoverUrl: 'https://example.com/original-cover.jpg',
      }),
    ]);
  });

  it('keeps newly added local-only books ahead of older remote books', () => {
    const olderRemote: LibraryBook = {
      ...localBook,
      isbn13: '9780000000002',
      title: 'Older remote book',
      storyPremise: undefined,
    };
    expect(mergeRemoteLibrary([olderRemote], [localBook, olderRemote])).toEqual([
      localBook,
      olderRemote,
    ]);
  });

  it('still lets remote records win while filling sparse metadata from local data', () => {
    const result = mergeRemoteLibrary(
      [{ ...localBook, storyPremise: undefined, recommendation: 'MOVIE' }],
      [localBook]
    );
    expect(result[0]).toMatchObject({
      recommendation: 'MOVIE',
      storyPremise: localBook.storyPremise,
      adaptationComparison: localBook.adaptationComparison,
    });
  });

  it('clears a cached Google cover when the server removes it', () => {
    const localWithCover = {
      ...localBook,
      bookCoverUrl: 'https://books.google.com/stale.jpg',
    };
    const remoteWithoutCover = { ...localBook, bookCoverUrl: null };

    expect(mergeRemoteLibrary([remoteWithoutCover], [localWithCover])[0].bookCoverUrl).toBe(null);
  });

  it('overlays pending recommendation changes, including clearing, on remote refreshes', () => {
    clearOfflineMutations();
    const remote = [{ ...localBook, recommendation: 'BOOK' as const }];
    enqueueOfflineMutation({
      type: 'library-recommendation-update',
      payload: { isbn13: localBook.isbn13, recommendation: 'BOTH' },
    });
    expect(overlayPendingLibraryMutations(remote)[0].recommendation).toBe('BOTH');
    enqueueOfflineMutation({
      type: 'library-recommendation-update',
      payload: { isbn13: localBook.isbn13, recommendation: null },
    });
    expect(overlayPendingLibraryMutations(remote)[0].recommendation).toBeNull();
    clearOfflineMutations();
  });

  it('preserves a recommendation when an existing book is saved again', () => {
    const saved = { ...localBook, recommendation: 'BOTH' as const };
    expect(upsertBookAtFront([saved], localBook)[0].recommendation).toBe('BOTH');
    expect(upsertBookAtFront([], localBook, 'MOVIE')[0].recommendation).toBe('MOVIE');
  });

  it('sorts remote and local books by the newest save timestamp', () => {
    const olderRemote: LibraryBook = {
      ...localBook,
      isbn13: '9780000000002',
      title: 'Older remote book',
      savedAt: 100,
    };
    const newerLocal: LibraryBook = { ...localBook, savedAt: 200 };

    expect(mergeRemoteLibrary([olderRemote], [newerLocal, olderRemote])).toEqual([
      expect.objectContaining(newerLocal),
      expect.objectContaining(olderRemote),
    ]);
  });

  it('moves an already saved book to the front when it is added again', () => {
    const dune: LibraryBook = {
      ...localBook,
      isbn13: '9780441172719',
      title: 'Dune',
      author: 'Frank Herbert',
    };
    const result = upsertBookAtFront([localBook, dune], dune);

    expect(result.map((book) => book.isbn13)).toEqual([dune.isbn13, localBook.isbn13]);
    expect(result[0].recommendation).toBeNull();
  });

  it('matches the same work even when the ISBN is from another edition', () => {
    const savedDune: LibraryBook = {
      ...localBook,
      isbn13: '9780441172719',
      title: 'Dune',
      author: 'Frank Herbert',
    };

    expect(
      findExistingLibraryMatch([savedDune], {
        isbn13: '9780340960196',
        title: 'Dune',
        author: 'Frank Herbert',
      })
    ).toBe(savedDune);
  });

  it('keeps different adaptations of the same novel independently saveable', () => {
    const partOne: LibraryBook = {
      ...localBook,
      isbn13: '9780340960196',
      title: 'Dune',
      author: 'Frank Herbert',
      tmdbId: 438631,
      movieTitle: 'Dune: Part One',
    };
    const partTwo = {
      isbn13: '9780593099322',
      title: 'Dune',
      author: 'Frank Herbert',
      tmdbId: 693134,
      movieTitle: 'Dune: Part Two',
    };

    expect(findExistingLibraryMatch([partOne], partTwo)).toBeUndefined();
    expect(
      findExistingLibraryMatch([partOne, { ...partOne, ...partTwo }], partTwo)?.isbn13
    ).toBe(partTwo.isbn13);
  });

  it('still upgrades an unspecific saved edition to a matching adaptation', () => {
    const savedDune: LibraryBook = {
      ...localBook,
      isbn13: '9780441172719',
      title: 'Dune',
      author: 'Frank Herbert',
    };

    expect(
      findExistingLibraryMatch([savedDune], {
        isbn13: '9780593099322',
        title: 'Dune',
        author: 'Frank Herbert',
        tmdbId: 693134,
        movieTitle: 'Dune: Part Two',
      })
    ).toBe(savedDune);
  });

  it('maps an adaptation release year when adding a book', () => {
    const result = upsertBookAtFront([localBook], {
      isbn13: '9780000000002',
      title: 'Adapted book',
      author: 'Screen Author',
      publicationYear: 2001,
      genre: 'Fiction',
      coverTheme: 'literary_terracotta',
      releaseYear: 2010,
      movieTitle: 'Adapted film',
      tmdbId: 123,
    });

    expect(result[0]).toMatchObject({
      movieTitle: 'Adapted film',
      movieYear: 2010,
    });
  });

  it('preserves ISBN priority and first-match ordering across cached work matches', () => {
    const first = { ...localBook, title: 'Les Misérables', author: 'Victor Hugo' };
    const exact = { ...first, isbn13: '9780000000002' };
    const duplicateIsbn = { ...exact, title: 'Another work' };
    const books = [first, exact, duplicateIsbn];
    const otherEdition = {
      isbn13: '9780000000009',
      title: '  LES MISERABLES! ',
      author: 'VICTOR HUGO',
    };

    expect(findExistingLibraryMatch(books, otherEdition)).toBe(first);
    expect(findExistingLibraryMatch(books, { ...otherEdition, isbn13: exact.isbn13 })).toBe(exact);
    expect(findExistingLibraryMatch(books, { ...otherEdition, title: 'Another work' })).toBe(
      duplicateIsbn
    );
    expect(findExistingLibraryMatch([exact, first], otherEdition)).toBe(exact);
    const updated = { ...first, title: 'A new title' };
    expect(findExistingLibraryMatch([updated], otherEdition)).toBeUndefined();
    expect(findExistingLibraryMatch(books, otherEdition)).toBe(first);
  });

  it('normalizes Library identities once per shelf instead of for every candidate', () => {
    const books = Array.from({ length: 120 }, (_, index) => ({
      ...localBook,
      isbn13: `978${String(index).padStart(10, '0')}`,
      title: `Saved book ${index}`,
    }));
    const candidates = Array.from({ length: 20 }, (_, index) => ({
      isbn13: `979${String(index).padStart(10, '0')}`,
      title: `Unsaved book ${index}`,
      author: 'Another author',
    }));
    const normalize = jest.spyOn(String.prototype, 'normalize');
    try {
      expect(findExistingLibraryMatch(books, books[0])).toBe(books[0]);
      expect(normalize).not.toHaveBeenCalled();
      for (const candidate of candidates) {
        expect(findExistingLibraryMatch(books, candidate)).toBeUndefined();
      }
      expect(normalize).toHaveBeenCalledTimes(280);
      normalize.mockClear();
      expect(findExistingLibraryMatch(books, books[0])).toBe(books[0]);
      expect(normalize).not.toHaveBeenCalled();
    } finally {
      normalize.mockRestore();
    }
  });

  it('requires complete premise metadata for adaptation practice', () => {
    expect(
      hasPlayableAdaptation({
        ...localBook,
        tmdbId: 1,
        movieTitle: 'Adaptation',
      })
    ).toBe(false);
    expect(
      hasPlayableAdaptation({
        ...localBook,
        tmdbId: 1,
        movieTitle: 'Adaptation',
        settingHint: 'A setting',
        characterHint: 'Two roles',
        premiseShort: 'A central situation.',
        premiseDecoys: ['A false situation.', 'Another false situation.'],
        premiseKeywords: ['central', 'situation'],
      })
    ).toBe(true);
  });

  it('allows a saved adaptation to load complete practice metadata on demand', () => {
    expect(canStartAdaptationPractice(localBook)).toBe(false);
    expect(
      canStartAdaptationPractice({
        ...localBook,
        tmdbId: 1,
        movieTitle: 'Adaptation',
      })
    ).toBe(true);
  });

  it('removes legacy cached status without dropping the book or its recommendation', () => {
    const legacy = { ...localBook, status: 'SNOOZE', recommendation: 'BOOK' as const };
    expect(removeLegacyBookStatus(legacy)).toEqual({
      ...localBook,
      recommendation: 'BOOK',
    });
  });

  it('moves a book to a target shelf position', () => {
    const books = [0, 1, 2].map((position) => ({
      ...localBook,
      isbn13: `978000000000${position}`,
      title: `Book ${position}`,
    }));

    expect(
      reorderLibraryBook(books, books[0].isbn13, books[2].isbn13).map((book) => book.isbn13)
    ).toEqual([books[1].isbn13, books[2].isbn13, books[0].isbn13]);
  });

  it('restores the local shelf order after remote synchronization', () => {
    const first = { ...localBook, isbn13: '9780000000001' };
    const second = { ...localBook, isbn13: '9780000000002' };
    const remoteInSavedOrder = [{ ...second, title: 'Updated second' }, { ...first }];

    expect(preserveLibraryOrder(remoteInSavedOrder, [first, second])).toEqual([
      first,
      remoteInSavedOrder[0],
    ]);
  });

  it('keeps a replacement edition in the old edition shelf position', () => {
    const first = { ...localBook, isbn13: '9780000000001', title: 'Before' };
    const oldEdition = {
      ...localBook,
      isbn13: '9780307938718',
      title: 'The Sum of All Fears',
      author: 'Tom Clancy',
    };
    const last = { ...localBook, isbn13: '9780000000003', title: 'After' };
    const replacement = {
      ...oldEdition,
      isbn13: '9780399136153',
      bookCoverUrl: 'https://example.com/original-cover.jpg',
    };

    expect(
      preserveLibraryOrder(
        [first, replacement, last],
        [first, oldEdition, last]
      ).map((book) => book.isbn13)
    ).toEqual(['9780000000001', '9780399136153', '9780000000003']);
  });

  it('matches Doctor Dolittle title variants as one work', () => {
    const oldEdition = {
      ...localBook,
      isbn13: '9784001150018',
      title: 'Doctor Dolittle',
      author: 'Hugh Lofting',
    };
    const replacement = {
      ...oldEdition,
      isbn13: '9780099427322',
      title: 'The Story of Doctor Dolittle',
      bookCoverUrl: 'https://example.com/english-cover.jpg',
    };

    expect(mergeRemoteLibrary([replacement], [oldEdition])).toEqual([
      expect.objectContaining({
        isbn13: '9780099427322',
        bookCoverUrl: 'https://example.com/english-cover.jpg',
      }),
    ]);
    expect(
      preserveLibraryOrder(
        [replacement],
        [oldEdition]
      ).map((book) => book.isbn13)
    ).toEqual(['9780099427322']);
  });

  it('matches I Am Number Four when the old author metadata is incorrect', () => {
    const oldEdition = {
      ...localBook,
      isbn13: '9780061969577',
      title: 'I Am Number Four',
      author: 'Jobie Hughes',
      tmdbId: 46529,
      movieTitle: 'I Am Number Four',
      bookCoverUrl: 'https://example.com/old-film-cover.jpg',
    };
    const replacement = {
      ...oldEdition,
      isbn13: '9780606235457',
      title: 'I Am Number Four',
      author: 'Pittacus Lore',
      publicationYear: 2011,
      numberOfPages: 496,
      bookCoverUrl: 'https://example.com/turtleback-cover.jpg',
    };

    expect(mergeRemoteLibrary([replacement], [oldEdition])).toEqual([
      expect.objectContaining({
        isbn13: '9780606235457',
        bookCoverUrl: 'https://example.com/turtleback-cover.jpg',
      }),
    ]);
    expect(
      preserveLibraryOrder([replacement], [oldEdition]).map((book) => book.isbn13)
    ).toEqual(['9780606235457']);
  });

  it('matches corrected Miss Peregrine editions by adaptation and author', () => {
    const oldEdition = {
      ...localBook,
      isbn13: '9780307913012',
      title: "Miss Peregrine's Home of Peculiar Children",
      author: 'Ransom Riggs',
      tmdbId: 283366,
      movieTitle: "Miss Peregrine's Home for Peculiar Children",
      bookCoverUrl: null,
    };
    const replacement = {
      ...oldEdition,
      isbn13: '9781594744761',
      title: "Miss Peregrine's Home for Peculiar Children",
      publicationYear: 2011,
      bookCoverUrl:
        'https://xzuvwlhuodjjcvvztafc.supabase.co/storage/v1/object/public/book-covers/9781594744761/openlibrary-9781594744761-f08a461e9bce6ef5.webp',
    };

    expect(mergeRemoteLibrary([replacement], [oldEdition])).toEqual([
      expect.objectContaining({
        isbn13: '9781594744761',
        bookCoverUrl: replacement.bookCoverUrl,
      }),
    ]);
  });
});
