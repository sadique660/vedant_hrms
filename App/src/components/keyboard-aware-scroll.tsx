import React from 'react';
import {
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TextInput,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

/** Breathing room between the field and the top of the keyboard. */
const GAP = 24;

type Props = ScrollViewProps & {
  children: React.ReactNode;
  /** Style for the KeyboardAvoidingView wrapper; usually flex: 1. */
  outerStyle?: StyleProp<ViewStyle>;
};

/**
 * A ScrollView that keeps the field you are typing in above the keyboard.
 *
 * Android does the work itself: the app declares softwareKeyboardLayoutMode
 * "pan", so the system slides the whole window up until the focused field
 * clears the keyboard. That is the one mechanism guaranteed to know where the
 * keyboard actually is.
 *
 * Measuring it here instead was the earlier attempt and it did nothing: the
 * calculation leaned on Dimensions.get('window') shrinking when the keyboard
 * opens, which on Android it does not, so the overlap always came out negative
 * and nothing ever scrolled.
 *
 * iOS pans nothing, so there it keeps the measure-and-scroll path, where the
 * window height is stable and the keyboard height is reported reliably.
 */
export function KeyboardAwareScrollView({
  children,
  contentContainerStyle,
  outerStyle,
  ...rest
}: Props) {
  const scrollRef = React.useRef<ScrollView>(null);
  const offset = React.useRef(0);

  React.useEffect(() => {
    // Android is already panning the window; scrolling too would double the move.
    if (Platform.OS !== 'ios') return;

    const onShow = Keyboard.addListener('keyboardDidShow', (event) => {
      const focused = TextInput.State.currentlyFocusedInput?.();
      if (!focused || typeof (focused as any).measureInWindow !== 'function') return;

      (focused as any).measureInWindow((_x: number, y: number, _w: number, height: number) => {
        if (typeof y !== 'number' || typeof height !== 'number') return;

        const visibleBottom = Dimensions.get('window').height - event.endCoordinates.height;
        const overlap = y + height + GAP - visibleBottom;

        if (overlap > 0) {
          scrollRef.current?.scrollTo({ y: offset.current + overlap, animated: true });
        }
      });
    });

    return () => onShow.remove();
  }, []);

  return (
    <KeyboardAvoidingView
      style={[{ flex: 1 }, outerStyle]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        ref={scrollRef}
        onScroll={(event) => {
          offset.current = event.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={16}
        /* Lets a button be pressed on the first tap while the keyboard is open. */
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={contentContainerStyle}
        {...rest}>
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
