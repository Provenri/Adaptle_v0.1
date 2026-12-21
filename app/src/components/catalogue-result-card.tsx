import { useState } from 'react';
import { Animated, PanResponder, View } from 'react-native';

import { CompactBookCard } from '@/components/library-card';
import { styles } from '@/components/library-styles';
import { ThemedText } from '@/components/themed-text';
import type { BookCandidate, LibraryBook } from '@/data/library-data';

export function DiscoveryCard({
  candidate,
  savedBook,
  leadingAction,
  layout = 'list',
}: {
  candidate: BookCandidate;
  savedBook?: LibraryBook;
  leadingAction?: React.ReactNode;
  layout?: 'list' | 'grid';
}) {
  return (
    <CompactBookCard
      layout={layout}
      book={{
        isbn13: candidate.isbn13,
        author: candidate.author,
        publicationYear: candidate.publicationYear ?? savedBook?.publicationYear,
        storyPremise: candidate.storyPremise || savedBook?.storyPremise,
        adaptationComparison: candidate.adaptationComparison || savedBook?.adaptationComparison,
        title: candidate.title,
        movieTitle: candidate.movieTitle ?? savedBook?.movieTitle,
        movieYear: candidate.releaseYear ?? savedBook?.movieYear,
        director: candidate.director ?? savedBook?.director,
        moviePosterPath: candidate.moviePosterPath ?? savedBook?.moviePosterPath,
        bookCoverUrl: candidate.bookCoverUrl ?? savedBook?.bookCoverUrl,
        bookCoverPublisher: candidate.bookCoverPublisher ?? savedBook?.bookCoverPublisher,
        recommendation: savedBook?.recommendation,
      }}
      enableArtworkPreview
      premiseAvailable
      leadingAction={leadingAction}
      directPremiseAction
    />
  );
}

export function SwipeableResult({
  children,
  onDismiss,
}: {
  children: React.ReactNode;
  onDismiss: () => void;
}) {
  const [translateX] = useState(() => new Animated.Value(0));
  const opacity = translateX.interpolate({
    inputRange: [-180, 0],
    outputRange: [0.35, 1],
    extrapolate: 'clamp',
  });
  const dismissProgress = translateX.interpolate({
    inputRange: [-100, 0],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });
  const [panResponder] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) =>
        gesture.dx < -8 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
      onPanResponderMove: (_event, gesture) => {
        translateX.setValue(Math.min(0, gesture.dx));
      },
      onPanResponderRelease: (_event, gesture) => {
        if (gesture.dx < -90 || gesture.vx < -0.55) {
          Animated.timing(translateX, {
            duration: 120,
            toValue: -420,
            useNativeDriver: true,
          }).start(({ finished }) => {
            if (finished) onDismiss();
          });
          return;
        }
        Animated.spring(translateX, {
          speed: 24,
          toValue: 0,
          useNativeDriver: true,
        }).start();
      },
      onPanResponderTerminate: () => {
        Animated.spring(translateX, {
          toValue: 0,
          useNativeDriver: true,
        }).start();
      },
    })
  );

  return (
    <View pointerEvents="box-none" style={styles.swipeableResult} testID="find-swipe-result">
      <Animated.View
        pointerEvents="none"
        style={[styles.dismissTarget, { opacity: dismissProgress }]}>
        <ThemedText type="smallBold" style={styles.dismissText}>
          Dismiss
        </ThemedText>
      </Animated.View>
      <Animated.View
        {...panResponder.panHandlers}
        style={[styles.swipeableResultContent, { opacity, transform: [{ translateX }] }]}>
        {children}
      </Animated.View>
    </View>
  );
}
