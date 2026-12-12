import type { LibraryBook } from '@/data/library-data';
import { createLibraryStorage } from '@/lib/library-storage';
import type { JsonStorage } from '@/lib/local-storage';

jest.mock('@/lib/local-storage', () => ({ localStorage: {} }));

const book: LibraryBook = {
  isbn13: '9780000000001',
  title: 'A saved book',
  author: 'An Author',
  genre: null,
  coverTheme: 'scifi_teal',
  leadActors: ['An Actor'],
};

function makeStorage() {
  const values = new Map<string, string>();
  const set = jest.fn((key: string, value: unknown) => {
    values.set(key, JSON.stringify(value));
  });
  const remove = jest.fn((key: string) => {
    values.delete(key);
  });
  const storage: JsonStorage = {
    get<T>(key: string): T | null {
      const raw = values.get(key);
      return raw === undefined ? null : (JSON.parse(raw) as T);
    },
    set,
    remove,
  };
  return { storage, values, set, remove };
}

describe('incremental Library persistence', () => {
  it('migrates the legacy shelf without changing its order or metadata', () => {
    const { storage, set } = makeStorage();
    const books = [book, { ...book, isbn13: '9780000000002', recommendation: 'BOOK' as const }];
    storage.set('library-v1', books);
    const shelf = createLibraryStorage(storage);
    expect(shelf.read()).toEqual(books);
    set.mockClear();
    shelf.write(shelf.read());
    expect(set.mock.calls.map(([key]) => key)).toEqual([
      `library-book-v2:${books[0].isbn13}:0`,
      `library-book-v2:${books[1].isbn13}:0`,
      'library-index-v2',
    ]);
    expect(storage.get('library-v1')).toBeNull();
    expect(createLibraryStorage(storage).read()).toEqual(books);
  });

  it('writes one book and a compact index when adding to a 120-book shelf', () => {
    const { storage, set } = makeStorage();
    const books = Array.from({ length: 120 }, (_, index) => ({
      ...book,
      isbn13: `978${String(index).padStart(10, '0')}`,
    }));
    const shelf = createLibraryStorage(storage);
    shelf.write(books);
    set.mockClear();
    const added = { ...book, isbn13: '9790000000001' };
    const next = [added, ...books];
    shelf.write(next);
    expect(set.mock.calls).toEqual([
      [`library-book-v2:${added.isbn13}:0`, added],
      ['library-index-v2', next.map(({ isbn13 }) => ({ isbn13, slot: 0 }))],
    ]);
    expect(createLibraryStorage(storage).read()).toEqual(next);
    set.mockClear();
    shelf.write([...next]);
    expect(set).not.toHaveBeenCalled();
    const reopened = createLibraryStorage(storage);
    reopened.write(reopened.read());
    expect(set).not.toHaveBeenCalled();
  });

  it('persists recommendations, reorderings, removal and an empty shelf across restarts', () => {
    const { storage, set } = makeStorage();
    const other = { ...book, isbn13: '9780000000002' };
    const shelf = createLibraryStorage(storage);
    shelf.write([book, other]);
    const updated = { ...book, recommendation: 'BOTH' as const };
    set.mockClear();
    shelf.write([updated, other]);
    expect(set.mock.calls.map(([key]) => key)).toEqual([
      `library-book-v2:${book.isbn13}:1`,
      'library-index-v2',
    ]);
    set.mockClear();
    shelf.write([other, updated]);
    expect(set.mock.calls.map(([key]) => key)).toEqual(['library-index-v2']);
    expect(createLibraryStorage(storage).read()).toEqual([other, updated]);
    shelf.write([other]);
    expect(storage.get(`library-book-v2:${book.isbn13}:0`)).toBeNull();
    expect(storage.get(`library-book-v2:${book.isbn13}:1`)).toBeNull();
    shelf.write([]);
    expect(createLibraryStorage(storage).read()).toEqual([]);
  });

  it.each(['record', 'index'])('retains the previous shelf if a %s write fails', (failure) => {
    const { storage, set, values } = makeStorage();
    const shelf = createLibraryStorage(storage);
    const other = { ...book, isbn13: '9780000000002' };
    shelf.write([book, other]);
    const updated = { ...book, recommendation: 'BOOK' as const };
    const added = { ...book, isbn13: '9780000000003' };
    const failedKey =
      failure === 'index' ? 'library-index-v2' : `library-book-v2:${added.isbn13}:0`;
    set.mockImplementation((key, value) => {
      if (key === failedKey) throw new Error('Storage unavailable');
      values.set(key, JSON.stringify(value));
    });
    expect(() => shelf.write([updated, added, other])).toThrow('Storage unavailable');
    expect(createLibraryStorage(storage).read()).toEqual([book, other]);
    set.mockImplementation((key, value) => {
      values.set(key, JSON.stringify(value));
    });
    shelf.write([updated, added, other]);
    expect(createLibraryStorage(storage).read()).toEqual([updated, added, other]);
  });

  it('does not remove the legacy shelf before migration is published', () => {
    const { storage, set, values } = makeStorage();
    storage.set('library-v1', [book]);
    set.mockImplementation((key, value) => {
      if (key === 'library-index-v2') throw new Error('Storage unavailable');
      values.set(key, JSON.stringify(value));
    });
    expect(() => createLibraryStorage(storage).write([book])).toThrow('Storage unavailable');
    expect(createLibraryStorage(storage).read()).toEqual([book]);
    expect(storage.get('library-v1')).toEqual([book]);
  });

  it('surfaces a missing indexed record rather than silently dropping a saved book', () => {
    const { storage } = makeStorage();
    storage.set('library-index-v2', [{ isbn13: book.isbn13, slot: 0 }]);
    expect(() => createLibraryStorage(storage).read()).toThrow(
      `Saved Library book ${book.isbn13} could not be loaded.`
    );
  });
});
