import React from 'react';
import { View, StyleSheet, ScrollView, Pressable } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

import { Text } from '@/components/ui/text';
import { colors, radius, spacing, fonts } from '@/lib/theme';

/**
 * Somewhere to put a crash, so the app stops disappearing without explanation.
 *
 * A JavaScript error anywhere in the tree takes the whole app down, and in a
 * release build it does so silently: the screen closes, Android offers to
 * clear the app's data, and the one piece of information that would identify
 * the fault - the error and where it was thrown - is written to a log that
 * needs a cable and a developer to read.
 *
 * That is an unreasonable way to run software people depend on to record their
 * working day. Two things are caught here:
 *
 *   - Render errors, through the boundary, which shows the message instead of
 *     unmounting the app. The screen stays usable and can be retried.
 *   - Everything else, through the global handler, which cannot prevent the
 *     crash but writes the error down first, so the next launch can show what
 *     happened rather than pretending nothing did.
 */

const CRASH_FILE = `${FileSystem.documentDirectory}last-crash.json`;

interface StoredCrash {
  message: string;
  stack: string | null;
  at: string;
}

async function storeCrash(error: Error): Promise<void> {
  try {
    const crash: StoredCrash = {
      message: String(error?.message ?? error),
      stack: error?.stack ?? null,
      at: new Date().toISOString(),
    };
    await FileSystem.writeAsStringAsync(CRASH_FILE, JSON.stringify(crash));
  } catch {
    // If even this fails there is nothing left to try.
  }
}

export async function readLastCrash(): Promise<StoredCrash | null> {
  try {
    const info = await FileSystem.getInfoAsync(CRASH_FILE);
    if (!info.exists) return null;
    return JSON.parse(await FileSystem.readAsStringAsync(CRASH_FILE)) as StoredCrash;
  } catch {
    return null;
  }
}

export async function clearLastCrash(): Promise<void> {
  try {
    await FileSystem.deleteAsync(CRASH_FILE, { idempotent: true });
  } catch {
    // ignored
  }
}

/**
 * Records fatal errors that never reach a boundary - anything thrown outside
 * React's render, which is most of what a background task can throw.
 *
 * The original handler is still called, so the app fails exactly as it did
 * before. This only makes sure the reason survives the process.
 */
const errorUtils = (globalThis as { ErrorUtils?: {
  getGlobalHandler: () => (error: Error, isFatal?: boolean) => void;
  setGlobalHandler: (handler: (error: Error, isFatal?: boolean) => void) => void;
} }).ErrorUtils;

if (errorUtils) {
  const previous = errorUtils.getGlobalHandler();
  errorUtils.setGlobalHandler((error, isFatal) => {
    void storeCrash(error);
    previous(error, isFatal);
  });
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    void storeCrash(error);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <View style={styles.screen}>
        <Text style={styles.title}>Something went wrong</Text>
        <Text style={styles.sub}>
          The app hit an error and stopped that screen from loading. Nothing you had already
          recorded is affected.
        </Text>

        <ScrollView style={styles.box} contentContainerStyle={{ padding: 12 }}>
          <Text style={styles.message}>{String(error.message ?? error)}</Text>
          {error.stack ? <Text style={styles.stack}>{error.stack}</Text> : null}
        </ScrollView>

        <Text style={styles.hint}>
          Please show this screen to your administrator - the text above says exactly what failed.
        </Text>

        <Pressable style={styles.button} onPress={() => this.setState({ error: null })}>
          <Text style={styles.buttonText}>Try again</Text>
        </Pressable>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.plane, padding: spacing.xl, paddingTop: 80, gap: spacing.md },
  title: { fontSize: 17, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink },
  sub: { fontSize: 12, fontFamily: fonts.regular, color: colors.ink2, lineHeight: 18 },
  box: {
    maxHeight: 320,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
  },
  message: { fontSize: 12, fontFamily: fonts.bold, fontWeight: '700', color: colors.criticalInk },
  stack: { marginTop: 8, fontSize: 10, fontFamily: fonts.regular, color: colors.ink2, lineHeight: 15 },
  hint: { fontSize: 11, fontFamily: fonts.regular, color: colors.inkMuted, lineHeight: 16 },
  button: {
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.brandStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  buttonText: { color: '#FFFFFF', fontSize: 13, fontFamily: fonts.bold, fontWeight: '700' },
});
