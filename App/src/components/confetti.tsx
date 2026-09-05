import React from 'react';
import { View, Animated, Easing, StyleSheet, useWindowDimensions } from 'react-native';

import { colors } from '@/lib/theme';

/**
 * A one-shot confetti burst, built from plain Views.
 *
 * No library and no native module: this has to work on the build people already
 * have installed, and a celebration is not worth a rebuild. Every piece is
 * driven by a single Animated.Value on the native driver, so the fall stays
 * smooth while the rest of the dashboard is still fetching.
 *
 * It plays once and stops. A looping animation behind a screen someone is
 * trying to read stops being celebratory within about ten seconds.
 */

const PIECE_COLOURS = [
  colors.brand,
  colors.accent,
  colors.warning,
  colors.violet,
  colors.teal,
  colors.rose,
];

interface Piece {
  key: number;
  x: number;
  size: number;
  colour: string;
  delay: number;
  duration: number;
  drift: number;
  spin: number;
  rounded: boolean;
}

export function Confetti({
  count = 34,
  height = 320,
  onDone,
}: {
  count?: number;
  height?: number;
  onDone?: () => void;
}) {
  const { width } = useWindowDimensions();
  const progress = React.useRef(new Animated.Value(0)).current;

  // Generated once: re-rolling them on every render would make the burst
  // twitch as the dashboard's queries resolve around it.
  const pieces = React.useMemo<Piece[]>(
    () =>
      Array.from({ length: count }, (_, i) => ({
        key: i,
        x: Math.random() * width,
        size: 6 + Math.random() * 7,
        colour: PIECE_COLOURS[i % PIECE_COLOURS.length],
        delay: Math.random() * 600,
        duration: 2200 + Math.random() * 1600,
        drift: (Math.random() - 0.5) * 140,
        spin: 360 + Math.random() * 720,
        rounded: Math.random() > 0.55,
      })),
    [count, width],
  );

  React.useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 4200,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) onDone?.();
    });
    return () => animation.stop();
  }, [progress, onDone]);

  return (
    <View style={[styles.layer, { height }]} pointerEvents="none">
      {pieces.map((piece) => {
        // Each piece maps the shared 0..1 clock onto its own slice of time, so
        // they start staggered and land at different moments.
        const start = piece.delay / 4200;
        const end = Math.min(1, start + piece.duration / 4200);

        const translateY = progress.interpolate({
          inputRange: [0, start, end, 1],
          outputRange: [-40, -40, height + 40, height + 40],
          extrapolate: 'clamp',
        });
        const translateX = progress.interpolate({
          inputRange: [0, start, end, 1],
          outputRange: [0, 0, piece.drift, piece.drift],
          extrapolate: 'clamp',
        });
        const rotate = progress.interpolate({
          inputRange: [0, start, end, 1],
          outputRange: ['0deg', '0deg', `${piece.spin}deg`, `${piece.spin}deg`],
          extrapolate: 'clamp',
        });
        // Fade out over the last third of the fall rather than vanishing.
        const opacity = progress.interpolate({
          inputRange: [0, start, start + (end - start) * 0.7, end],
          outputRange: [0, 1, 1, 0],
          extrapolate: 'clamp',
        });

        return (
          <Animated.View
            key={piece.key}
            style={[
              styles.piece,
              {
                left: piece.x,
                width: piece.size,
                height: piece.size * (piece.rounded ? 1 : 1.6),
                borderRadius: piece.rounded ? piece.size : 1,
                backgroundColor: piece.colour,
                opacity,
                transform: [{ translateY }, { translateX }, { rotate }],
              },
            ]}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
    zIndex: 10,
  },
  piece: { position: 'absolute', top: 0 },
});
