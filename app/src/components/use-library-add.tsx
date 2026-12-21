import { useState, type ReactNode } from 'react';
import { Modal, Pressable, View } from 'react-native';

import { styles } from '@/components/library-styles';
import { ThemedText } from '@/components/themed-text';
import {
  canUpdateSavedBook,
  findExistingLibraryMatch,
  type BookCandidate,
  type LibraryBook,
} from '@/data/library-data';
import { useLibraryData } from '@/providers/app-data-provider';

/**
 * Saves a catalogue candidate to the Library, or asks for confirmation before
 * updating a matching saved book that lacks adaptation details.
 */
export function useLibraryAdd(): {
  addBook: (candidate: BookCandidate) => boolean;
  confirmation: ReactNode;
} {
  const { books, saveBook, updateSavedBook } = useLibraryData();
  const [pending, setPending] = useState<{
    existing: LibraryBook;
    candidate: BookCandidate;
  } | null>(null);

  const addBook = (candidate: BookCandidate) => {
    const existing = findExistingLibraryMatch(books, candidate);
    if (existing) {
      if (canUpdateSavedBook(existing, candidate)) setPending({ existing, candidate });
      return false;
    }
    saveBook(candidate);
    return true;
  };

  const confirmation = (
    <Modal
      animationType="fade"
      transparent
      visible={pending !== null}
      onRequestClose={() => setPending(null)}>
      {pending ? (
        <View style={styles.recommendationBackdrop}>
          <View accessibilityViewIsModal style={styles.recommendationDialog}>
            <ThemedText style={styles.recommendationTitle}>Update saved book?</ThemedText>
            <ThemedText type="small" style={styles.centered}>
              {pending.existing.isbn13 === pending.candidate.isbn13
                ? `Verify and add adaptation details for “${pending.existing.title}”?`
                : `Replace “${pending.existing.title}” with this adapted edition? Your recommendation will be kept.`}
            </ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Confirm saved book update"
              onPress={() => {
                updateSavedBook(pending.existing, pending.candidate);
                setPending(null);
              }}
              style={styles.dialogTextButton}>
              <ThemedText style={styles.dialogSecondaryText}>Update saved book</ThemedText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => setPending(null)}
              style={styles.dialogTextButton}>
              <ThemedText style={styles.dialogSecondaryText}>Keep existing</ThemedText>
            </Pressable>
          </View>
        </View>
      ) : null}
    </Modal>
  );

  return { addBook, confirmation };
}
