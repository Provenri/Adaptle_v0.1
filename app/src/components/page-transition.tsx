import { useEffect, useState } from 'react';
import { Animated } from 'react-native';

import { ThemedView, type ThemedViewProps } from './themed-view';

const AnimatedThemedView = Animated.createAnimatedComponent(ThemedView);

export function PageTransition({ style, ...props }: ThemedViewProps) {
  const [opacity] = useState(() => new Animated.Value(0.2));

  useEffect(() => {
    const animation = Animated.timing(opacity, {
      duration: 140,
      toValue: 1,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [opacity]);

  return <AnimatedThemedView {...props} style={[style, { opacity }]} />;
}
