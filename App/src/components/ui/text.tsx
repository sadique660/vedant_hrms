import React from 'react';
import {
  Text as RNText,
  TextInput as RNTextInput,
  type TextProps,
  type TextInputProps,
} from 'react-native';

/**
 * A ceiling on the device's font-size setting.
 *
 * Android and iOS both let someone scale system text well past 1.5x, and this
 * app is dense enough that at those sizes a greeting wraps onto two lines, a
 * job title gets clipped by the collapsing header, and quick-access labels
 * spill out of their tiles. The layouts were drawn at 1.0.
 *
 * 1.15 is a compromise rather than a refusal: text still grows for anyone who
 * needs it larger, by roughly two points at body size, but it stops before it
 * starts breaking the screens it is meant to make readable. Anyone who needs
 * more than that is better served by the system's display-size control, which
 * scales the whole UI - icons, tiles and padding together - instead of only
 * the words inside boxes that stay put.
 */
export const MAX_FONT_SCALE = 1.15;

/**
 * `Text` with that ceiling already applied.
 *
 * Every screen imports this instead of React Native's, because the alternative
 * - `Text.defaultProps` - no longer works: React 19 dropped defaultProps for
 * function components, and React Native's Text is one.
 *
 * Props spread after the default, so an individual call site can still opt out
 * or choose its own ceiling.
 */
export const Text = React.forwardRef<React.ComponentRef<typeof RNText>, TextProps>(
  (props, ref) => <RNText maxFontSizeMultiplier={MAX_FONT_SCALE} {...props} ref={ref} />,
);
Text.displayName = 'Text';

/** The same ceiling for typed input, so a form field matches its own label. */
export const TextInput = React.forwardRef<React.ComponentRef<typeof RNTextInput>, TextInputProps>(
  (props, ref) => <RNTextInput maxFontSizeMultiplier={MAX_FONT_SCALE} {...props} ref={ref} />,
);
TextInput.displayName = 'TextInput';
