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
 * Avoiding the keyboard and revealing the focused field are two different
 * problems, and only the first was handled. KeyboardAvoidingView shrinks the
 * area the content is laid out in, which is enough for a short form — but on a
 * long one the field you tapped can sit below the fold of that smaller area,
 * and nothing scrolls it up. That is why a reason box halfway down a form stays
 * hidden even on a screen that already "handles" the keyboard.
 *
 * So this also measures the focused input once the keyboard is up and scrolls
 * by exactly the overlap. On Android the window itself resizes, so the visible
 * bottom is the window height; on iOS the window keeps its size and the
 * keyboard sits over it, so its height has to be subtracted.
 *
 * If anything cannot be measured it does nothing, which leaves the screen
 * behaving as it did before rather than jumping somewhere wrong.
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
    const onShow = Keyboard.addListener('keyboardDidShow', (event) => {
      const focused = TextInput.State.currentlyFocusedInput?.();
      if (!focused || typeof (focused as any).measureInWindow !== 'function') return;

      (focused as any).measureInWindow((_x: number, y: number, _w: number, height: number) => {
        if (typeof y !== 'number' || typeof height !== 'number') return;

        const windowHeight = Dimensions.get('window').height;
        const visibleBottom =
          Platform.OS === 'android'
            ? windowHeight // adjustResize has already taken the keyboard off
            : windowHeight - event.endCoordinates.height;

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
