import { useEffect, useState } from 'react';

import { FindAdaptationContent } from '@/components/find-book-content';
import { ResultAnnouncement } from '@/components/result-announcement';
import { useLibraryAdd } from '@/components/use-library-add';
import type { BookCandidate } from '@/data/library-data';
import { useLibraryData } from '@/providers/app-data-provider';

export default function FindScreen() {
  const { books } = useLibraryData();
  const { addBook, confirmation } = useLibraryAdd();
  const [addedIsbn, setAddedIsbn] = useState<string | null>(null);
  const showAddedMessage = addedIsbn !== null && books.some((book) => book.isbn13 === addedIsbn);
  useEffect(() => {
    if (!showAddedMessage) return;
    const timer = setTimeout(() => setAddedIsbn(null), 3000);
    return () => clearTimeout(timer);
  }, [addedIsbn, showAddedMessage]);

  const onAdd = (candidate: BookCandidate) => {
    if (addBook(candidate)) setAddedIsbn(candidate.isbn13);
  };

  return (
    <>
      <FindAdaptationContent onAdd={onAdd} addedIsbn={showAddedMessage ? addedIsbn : null} />
      <ResultAnnouncement message={showAddedMessage ? 'Added to Library' : undefined} />
      {confirmation}
    </>
  );
}
