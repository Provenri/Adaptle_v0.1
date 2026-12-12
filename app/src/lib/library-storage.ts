import type { LibraryBook } from '@/data/library-data';
import { localStorage, type JsonStorage } from '@/lib/local-storage';

const LEGACY_KEY = 'library-v1';
const INDEX_KEY = 'library-index-v2';
type Entry = { isbn13: string; slot: 0 | 1 };

function recordKey({ isbn13, slot }: Entry) {
  return `library-book-v2:${isbn13}:${slot}`;
}

export function createLibraryStorage(storage: JsonStorage = localStorage) {
  let entries: Entry[] | null = null;
  let persistedBooks: LibraryBook[] = [];
  let hydrated = false;

  function read(): LibraryBook[] {
    entries = storage.get<Entry[]>(INDEX_KEY);
    persistedBooks = entries
      ? entries.map((entry) => {
          const book = storage.get<LibraryBook>(recordKey(entry));
          if (!book) throw new Error(`Saved Library book ${entry.isbn13} could not be loaded.`);
          return book;
        })
      : (storage.get<LibraryBook[]>(LEGACY_KEY) ?? []);
    hydrated = true;
    return persistedBooks;
  }

  function write(books: LibraryBook[]) {
    if (!hydrated) read();
    const migrating = entries === null;
    const previousEntries = new Map(entries?.map((entry) => [entry.isbn13, entry]));
    const previousBooks = new Map(persistedBooks.map((book) => [book.isbn13, book]));
    let recordsChanged = false;
    const nextEntries = books.map((book): Entry => {
      const previous = previousEntries.get(book.isbn13);
      if (previous && previousBooks.get(book.isbn13) === book) return previous;
      const entry: Entry = { isbn13: book.isbn13, slot: previous?.slot === 0 ? 1 : 0 };
      // Write the inactive slot first so the published shelf survives an interrupted save.
      storage.set(recordKey(entry), book);
      recordsChanged = true;
      return entry;
    });
    if (
      entries &&
      !recordsChanged &&
      entries.length === nextEntries.length &&
      entries.every((entry, index) => entry === nextEntries[index])
    ) {
      return;
    }

    storage.set(INDEX_KEY, nextEntries);
    const retainedIsbns = new Set(books.map((book) => book.isbn13));
    const removed = (entries ?? []).filter((entry) => !retainedIsbns.has(entry.isbn13));
    entries = nextEntries;
    persistedBooks = books;
    try {
      if (migrating) storage.remove(LEGACY_KEY);
      for (const entry of removed) {
        storage.remove(recordKey({ ...entry, slot: 0 }));
        storage.remove(recordKey({ ...entry, slot: 1 }));
      }
    } catch (error) {
      console.warn('Library saved, but obsolete local records could not be removed.', error);
    }
  }

  return { read, write };
}
