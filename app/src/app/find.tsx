import { useState } from 'react';
import { Modal, Pressable, View } from 'react-native';

import {
  canUpdateSavedBook,
  findExistingLibraryMatch,
  type BookCandidate,
  type LibraryBook,
} from '@/data/library-data';
import { useLibraryData } from '@/providers/app-data-provider';
import { AddBookContent } from '@/components/find-book-content';
import { ThemedText } from '@/components/themed-text';
import { styles } from '@/components/library-styles';

export default function FindScreen() {
  const { books, refreshLibrary, saveBook, updateSavedBook } = useLibraryData();
  const [confirmation, setConfirmation] = useState<{
    existing: LibraryBook;
    candidate: BookCandidate;
  } | null>(null);

  const addBook = (candidate: BookCandidate) => {
    const existing = findExistingLibraryMatch(books, candidate);
    if (existing) {
      if (canUpdateSavedBook(existing, candidate)) setConfirmation({ existing, candidate });
      return;
    }
    saveBook(candidate);
  };

  return (
    <>
      <AddBookContent onAdd={addBook} onPuzzlePrepared={refreshLibrary} />
      <Modal
        animationType="fade"
        transparent
        visible={confirmation !== null}
        onRequestClose={() => setConfirmation(null)}>
        {confirmation ? (
          <View style={styles.recommendationBackdrop}>
            <View accessibilityViewIsModal style={styles.recommendationDialog}>
              <ThemedText style={styles.recommendationTitle}>Update saved book?</ThemedText>
              <ThemedText type="small" style={styles.centered}>
                {confirmation.existing.isbn13 === confirmation.candidate.isbn13
                  ? `Verify and add adaptation details for “${confirmation.existing.title}”?`
                  : `Replace “${confirmation.existing.title}” with this adapted edition? Your recommendation will be kept.`}
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Confirm saved book update"
                onPress={() => {
                  updateSavedBook(confirmation.existing, confirmation.candidate);
                  setConfirmation(null);
                }}
                style={styles.dialogTextButton}>
                <ThemedText style={styles.dialogSecondaryText}>Update saved book</ThemedText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setConfirmation(null)}
                style={styles.dialogTextButton}>
                <ThemedText style={styles.dialogSecondaryText}>Keep existing</ThemedText>
              </Pressable>
            </View>
          </View>
        ) : null}
      </Modal>
    </>
  );
}
