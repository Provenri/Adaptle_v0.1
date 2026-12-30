import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import type { DimensionValue } from 'react-native';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { ThemedText } from './themed-text';

function refreshedCoverUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.endsWith('.supabase.co')) {
      parsed.searchParams.set('adaptle-cover-cache', 'v2');
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

function lowResolutionCoverUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.endsWith('.supabase.co')) {
      parsed.searchParams.set('adaptle-cover-cache', 'v2');
    }
    if (parsed.hostname === 'books.google.com' || parsed.hostname.endsWith('.googleusercontent.com')) {
      parsed.searchParams.set('zoom', '0');
      return parsed.toString();
    }
    if (parsed.hostname === 'covers.openlibrary.org') {
      parsed.pathname = parsed.pathname.replace(/-L(\.[a-z]+)$/i, '-M$1');
      return parsed.toString();
    }
    const storageMarker = '/storage/v1/object/public/';
    if (parsed.pathname.includes(storageMarker)) {
      parsed.pathname = parsed.pathname.replace(storageMarker, '/storage/v1/render/image/public/');
      parsed.searchParams.set('width', '92');
      parsed.searchParams.set('quality', '50');
      return parsed.toString();
    }
  } catch {
    return url;
  }
  return url;
}

export function BookPosterCover({
  moviePosterPath,
  movieTitle,
  title,
  width,
  fallbackVariant = 'default',
  actionBandAttached = false,
  bookCoverUrl,
  bookCoverPublisher,
  showBookCover: controlledBookCover,
  interactive = true,
  showFlipHint = true,
  showAttribution,
  onVisibleFaceChange,
  banner = false,
  aspectRatio,
  onLongPress,
}: {
  moviePosterPath?: string | null;
  movieTitle?: string | null;
  title: string;
  width: DimensionValue;
  fallbackVariant?: 'default' | 'compact' | 'question';
  actionBandAttached?: boolean;
  bookCoverUrl?: string | null;
  bookCoverPublisher?: string | null;
  showBookCover?: boolean;
  interactive?: boolean;
  showFlipHint?: boolean;
  showAttribution?: boolean;
  onVisibleFaceChange?: (showBookCover: boolean) => void;
  banner?: boolean;
  aspectRatio?: number;
  /** Long-press action for interactive covers, such as enlarging the artwork. */
  onLongPress?: () => void;
}) {
  const [posterFailed, setPosterFailed] = useState(false);
  const [bookCoverFailed, setBookCoverFailed] = useState(false);
  const [internalBookCover, setInternalBookCover] = useState(false);
  const hasPoster = Boolean(moviePosterPath && !posterFailed);
  const hasBookCover = Boolean(bookCoverUrl && !bookCoverFailed);
  const showBookCover = hasBookCover && (!hasPoster || (controlledBookCover ?? internalBookCover));
  const canFlip = hasPoster && hasBookCover;
  const [rotation] = useState(() => new Animated.Value(showBookCover ? 1 : 0));
  const [rotating, setRotating] = useState(false);
  const previousFace = useRef(showBookCover);
  const notifiedFace = useRef(controlledBookCover ?? false);

  useEffect(() => {
    if (previousFace.current !== showBookCover) {
      previousFace.current = showBookCover;
      setRotating(true);
    }
    const animation = Animated.timing(rotation, {
      duration: 240,
      toValue: showBookCover ? 1 : 0,
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) setRotating(false);
    });
    return () => animation.stop();
  }, [rotation, showBookCover]);

  useEffect(() => {
    if (notifiedFace.current === showBookCover) return;
    notifiedFace.current = showBookCover;
    onVisibleFaceChange?.(showBookCover);
  }, [onVisibleFaceChange, showBookCover]);

  const toggle = () => {
    if (!canFlip) return;
    void Haptics.selectionAsync().catch((error) =>
      console.warn('Unable to provide cover rotation haptic feedback', error)
    );
    const nextFace = !showBookCover;
    notifiedFace.current = nextFace;
    if (controlledBookCover === undefined) setInternalBookCover(nextFace);
    onVisibleFaceChange?.(nextFace);
  };

  const unavailableText = movieTitle
    ? 'Screen poster unavailable'
    : 'No screen adaptation available';
  const movieBannerUri = `https://image.tmdb.org/t/p/w342${moviePosterPath}`;
  const movieBackdropUri = `https://image.tmdb.org/t/p/w92${moviePosterPath}`;
  const bookBannerUri = bookCoverUrl ? refreshedCoverUrl(bookCoverUrl) : '';
  const bookBackdropUri = bookCoverUrl ? lowResolutionCoverUrl(bookCoverUrl) : '';
  if (hasPoster || hasBookCover) {
    const content = (
      <View style={[styles.coverColumn, { width }]}>
        <View
          testID={`poster-frame-${title}`}
          style={[
            styles.poster,
            banner && styles.bannerPoster,
            actionBandAttached && styles.actionBandAttached,
            { width },
            aspectRatio ? { aspectRatio } : null,
          ]}>
          {banner ? (
            <View style={styles.bannerStage}>
              {hasPoster ? (
                <Animated.View
                  accessibilityElementsHidden={showBookCover}
                  importantForAccessibility={showBookCover ? 'no-hide-descendants' : 'auto'}
                  style={[
                    styles.bannerFace,
                    {
                      opacity: rotation.interpolate({
                        inputRange: [0, 0.5, 1],
                        outputRange: [1, 0, 0],
                      }),
                      transform: [
                        {
                          rotateY: rotation.interpolate({
                            inputRange: [0, 1],
                            outputRange: ['0deg', '180deg'],
                          }),
                        },
                      ],
                    },
                  ]}>
                  <Image
                    accessibilityElementsHidden
                    blurRadius={3}
                    cachePolicy="memory-disk"
                    contentFit="cover"
                    importantForAccessibility="no-hide-descendants"
                    source={{ uri: movieBackdropUri }}
                    style={StyleSheet.absoluteFill}
                    testID={showBookCover ? undefined : 'banner-backdrop'}
                  />
                  <View
                    pointerEvents="none"
                    style={styles.bannerMist}
                    testID={showBookCover ? undefined : 'banner-mist'}
                  />
                  <Image
                    accessibilityLabel={`${movieTitle ?? title} poster`}
                    cachePolicy="memory-disk"
                    contentFit="cover"
                    onError={() => setPosterFailed(true)}
                    source={{ uri: movieBannerUri }}
                    style={styles.bannerForeground}
                  />
                </Animated.View>
              ) : null}
              {hasBookCover ? (
                <Animated.View
                  accessibilityElementsHidden={!showBookCover}
                  importantForAccessibility={showBookCover ? 'auto' : 'no-hide-descendants'}
                  style={[
                    styles.bannerFace,
                    {
                      opacity: rotation.interpolate({
                        inputRange: [0, 0.5, 1],
                        outputRange: [0, 0, 1],
                      }),
                      transform: [
                        {
                          rotateY: rotation.interpolate({
                            inputRange: [0, 1],
                            outputRange: ['180deg', '360deg'],
                          }),
                        },
                      ],
                    },
                  ]}>
                  <Image
                    accessibilityElementsHidden
                    blurRadius={3}
                    cachePolicy="memory-disk"
                    contentFit="cover"
                    importantForAccessibility="no-hide-descendants"
                    source={{ uri: bookBackdropUri }}
                    style={StyleSheet.absoluteFill}
                    testID={showBookCover ? 'banner-backdrop' : undefined}
                  />
                  <View
                    pointerEvents="none"
                    style={styles.bannerMist}
                    testID={showBookCover ? 'banner-mist' : undefined}
                  />
                  <Image
                    accessibilityLabel={`${title} book cover`}
                    cachePolicy="memory-disk"
                    contentFit="cover"
                    onError={() => {
                      setBookCoverFailed(true);
                      setInternalBookCover(false);
                    }}
                    source={{ uri: bookBannerUri }}
                    style={styles.bannerForeground}
                  />
                </Animated.View>
              ) : null}
              {canFlip && showFlipHint ? (
                <View pointerEvents="none" style={styles.bannerFlipHint}>
                  <Svg
                    aria-hidden
                    fill="none"
                    height={12}
                    stroke="#4A4F55"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2.2}
                    viewBox="0 0 24 24"
                    width={12}>
                    <Path d="M20 11a8 8 0 0 0-14.5-4.6L4 8" />
                    <Path d="M4 3v5h5" />
                    <Path d="M4 13a8 8 0 0 0 14.5 4.6L20 16" />
                    <Path d="M20 21v-5h-5" />
                  </Svg>
                  <ThemedText type="small" style={styles.bannerFlipHintText}>
                    Tap to flip cover
                  </ThemedText>
                </View>
              ) : null}
            </View>
          ) : hasPoster && (!showBookCover || rotating) ? (
            <Animated.View
              accessibilityElementsHidden={showBookCover}
              importantForAccessibility={showBookCover ? 'no-hide-descendants' : 'auto'}
              style={[
                styles.face,
                {
                  opacity: rotation.interpolate({
                    inputRange: [0, 0.5, 1],
                    outputRange: [1, 0, 0],
                  }),
                  transform: [
                    {
                      rotateY: rotation.interpolate({
                        inputRange: [0, 1],
                        outputRange: ['0deg', '180deg'],
                      }),
                    },
                  ],
                },
              ]}>
              <Image
                accessibilityLabel={`${movieTitle ?? title} poster`}
                cachePolicy="memory-disk"
                contentFit="cover"
                onError={() => setPosterFailed(true)}
                source={{ uri: `https://image.tmdb.org/t/p/w342${moviePosterPath}` }}
                style={[styles.image, actionBandAttached && styles.imageActionBandAttached]}
              />
            </Animated.View>
          ) : null}
          {!banner && hasBookCover && (showBookCover || rotating) ? (
            <Animated.View
              accessibilityElementsHidden={!showBookCover}
              importantForAccessibility={showBookCover ? 'auto' : 'no-hide-descendants'}
              style={[
                styles.face,
                styles.bookCoverFace,
                {
                  opacity: rotation.interpolate({
                    inputRange: [0, 0.5, 1],
                    outputRange: [0, 0, 1],
                  }),
                  transform: [
                    {
                      rotateY: rotation.interpolate({
                        inputRange: [0, 1],
                        outputRange: ['180deg', '360deg'],
                      }),
                    },
                  ],
                },
              ]}>
              <Image
                accessibilityLabel={`${title} book cover`}
                cachePolicy="memory-disk"
                contentFit={banner ? 'cover' : 'contain'}
                onError={() => {
                  setBookCoverFailed(true);
                  setInternalBookCover(false);
                }}
                source={{ uri: refreshedCoverUrl(bookCoverUrl!) }}
                style={[styles.image, actionBandAttached && styles.imageActionBandAttached]}
              />
            </Animated.View>
          ) : null}
        </View>
        {showAttribution && (showBookCover ? Boolean(bookCoverPublisher?.trim()) : hasPoster) ? (
          <ThemedText
            numberOfLines={1}
            type="small"
            style={[
              styles.attribution,
              fallbackVariant === 'compact' && styles.compactAttribution,
            ]}>
            {showBookCover ? `Publisher: ${bookCoverPublisher!.trim()}` : 'Source: TMDB'}
          </ThemedText>
        ) : null}
        {canFlip && showFlipHint && !banner ? (
          <ThemedText
            type="small"
            style={[styles.flipHint, fallbackVariant === 'compact' && styles.compactFlipHint]}>
            {showBookCover ? 'Tap to see movie poster' : 'Tap to see book cover'}
          </ThemedText>
        ) : null}
      </View>
    );
    if (!interactive || !canFlip) return content;
    return (
      <Pressable
        accessibilityHint={
          onLongPress
            ? 'Tap to flip between movie poster and book cover, or long press to enlarge'
            : undefined
        }
        accessibilityLabel={`${showBookCover ? 'Show movie poster' : 'Show book cover'} for ${title}`}
        accessibilityRole="button"
        delayLongPress={onLongPress ? 350 : undefined}
        onLongPress={
          onLongPress
            ? () => {
                void Haptics.selectionAsync().catch((error) =>
                  console.warn('Unable to provide artwork preview haptic feedback', error)
                );
                onLongPress();
              }
            : undefined
        }
        onPress={toggle}
        style={({ pressed }) => pressed && styles.pressed}>
        {content}
      </Pressable>
    );
  }
  return (
    <View
      accessibilityLabel={unavailableText}
      accessibilityRole="image"
      style={[
        styles.unavailable,
        actionBandAttached && styles.actionBandAttached,
        fallbackVariant === 'compact' && styles.compactUnavailable,
        fallbackVariant === 'question' && styles.questionUnavailable,
        fallbackVariant === 'question' &&
          typeof width === 'number' && { aspectRatio: undefined, minHeight: width * 1.5 },
        { width },
      ]}>
      <ThemedText
        type="smallBold"
        style={[
          styles.unavailableText,
          fallbackVariant === 'compact' && styles.compactUnavailableText,
          fallbackVariant === 'question' && styles.questionUnavailableText,
        ]}>
        {unavailableText}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  coverColumn: { alignItems: 'stretch' },
  poster: {
    aspectRatio: 2 / 3,
    borderRadius: 8,
    elevation: 7,
    overflow: 'visible',
    shadowColor: '#173E32',
    shadowOffset: { height: 5, width: 0 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
  },
  bannerPoster: {
    borderRadius: 10,
  },
  face: {
    backfaceVisibility: 'hidden',
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  bookCoverFace: { backgroundColor: '#F4EEE6' },
  image: { borderRadius: 8, height: '100%', width: '100%', overflow: 'hidden' },
  imageActionBandAttached: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  actionBandAttached: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  unavailable: {
    alignItems: 'center',
    aspectRatio: 2 / 3,
    backgroundColor: '#F4EEE6',
    borderColor: '#D9DFDB',
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    padding: 12,
    elevation: 7,
    shadowColor: '#173E32',
    shadowOffset: { height: 5, width: 0 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
  },
  unavailableText: { color: '#60646C', textAlign: 'center' },
  compactUnavailable: { padding: 2 },
  compactUnavailableText: { fontSize: 9, lineHeight: 11 },
  questionUnavailable: { padding: 4 },
  questionUnavailableText: { fontSize: 11, lineHeight: 14 },
  flipHint: {
    color: '#60646C',
    fontSize: 10,
    lineHeight: 13,
    paddingTop: 1,
    textAlign: 'center',
  },
  attribution: {
    color: '#60646C',
    fontSize: 9,
    lineHeight: 12,
    paddingTop: 4,
    textAlign: 'center',
  },
  compactAttribution: { fontSize: 8, lineHeight: 10 },
  compactFlipHint: { fontSize: 9, lineHeight: 11 },
  bannerStage: {
    alignItems: 'center',
    backgroundColor: '#E7E4DE',
    borderRadius: 10,
    height: '100%',
    justifyContent: 'center',
    overflow: 'hidden',
    width: '100%',
  },
  bannerFace: {
    alignItems: 'center',
    backfaceVisibility: 'hidden',
    bottom: 0,
    justifyContent: 'center',
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  bannerMist: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(245, 242, 236, 0.05)',
  },
  bannerForeground: {
    aspectRatio: 2 / 3,
    borderColor: 'rgba(255, 248, 231, 0.45)',
    borderWidth: 1,
    elevation: 4,
    height: '100%',
    shadowColor: '#173E32',
    shadowOffset: { height: 2, width: 0 },
    shadowOpacity: 0.18,
    shadowRadius: 5,
  },
  bannerFlipHint: {
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.88)',
    borderColor: 'rgba(0, 0, 0, 0.08)',
    borderRadius: 999,
    borderWidth: 1,
    bottom: 6,
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 3,
    position: 'absolute',
  },
  bannerFlipHintText: {
    color: '#4A4F55',
    fontSize: 11,
    lineHeight: 14,
  },
  pressed: { opacity: 0.72 },
});
