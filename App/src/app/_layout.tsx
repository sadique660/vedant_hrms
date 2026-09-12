import React from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View, StyleSheet, Alert, AppState } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';

import {
  useFonts,
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
  Poppins_800ExtraBold,
} from '@expo-google-fonts/poppins';

import { useAuth } from '@/store/auth';
/*
 * Imported for its side effect: defining the background location task.
 *
 * Android restarts the JS runtime to deliver a location, and the task has to
 * already exist at that moment - registering it inside a screen would be too
 * late, because no screen has mounted yet.
 */
import '@/lib/tracking';
import { useTrackingSync } from '@/lib/tracking-sync';
/*
 * Imported above the app itself: the module installs a global error handler as
 * a side effect, and an error thrown while the tree is still being built would
 * otherwise be lost before anything was watching for it.
 */
import { ErrorBoundary, readLastCrash, clearLastCrash } from '@/components/error-boundary';
import { colors } from '@/lib/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

/*
 * React Query decides "is the window focused?" from browser events that never
 * fire in React Native, so without this bridge refetchOnWindowFocus is dead
 * weight - the screen would keep showing whatever it fetched hours ago.
 *
 * Android keeps a backgrounded app's JS alive, so returning to it does not
 * remount anything. Coming back to the foreground is therefore the only moment
 * an employee expects the screen to catch up with a change HR made on the
 * portal, which is exactly what this hands to the query cache.
 */
focusManager.setEventListener((handleFocus) => {
  const subscription = AppState.addEventListener('change', (status) =>
    handleFocus(status === 'active'),
  );
  return () => subscription.remove();
});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
      // Live now that focusManager above knows what focus means here.
      refetchOnWindowFocus: true,
    },
  },
});

/**
 * Sends the user to the right place once the stored session has been checked.
 *
 * Navigation is deliberately deferred until `isBootstrapping` clears - routing
 * on the first render would bounce a signed-in user to the login screen for a
 * frame before the token check came back.
 */
function AuthGate({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isBootstrapping, bootstrap, user } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  React.useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  /*
   * Put the background tracker back in step with the server on every launch and
   * every return to the foreground. Check-in alone was not enough: a reboot, a
   * force-stop or an update leaves an open shift with nothing reporting, and
   * neither the employee nor HR gets told.
   *
   * Held until the session is real and usable - a request made while the token
   * is still being read, or while a temporary password blocks every route, only
   * produces a 401 or 403 to swallow.
   */
  useTrackingSync(isAuthenticated && !isBootstrapping && !user?.mustChangePassword);

  /*
   * Report a crash that killed the app last time.
   *
   * The boundary can only catch what React throws while rendering. Anything
   * else - a background task, a promise nobody awaited - takes the process
   * down before any UI can react, and the app simply vanishes. The global
   * handler writes the error down on the way out; this is the other half,
   * showing it on the next launch so a silent death leaves something behind.
   *
   * Cleared once shown, so the same crash is reported once rather than at
   * every launch forever.
   */
  React.useEffect(() => {
    void readLastCrash().then((crash) => {
      if (!crash) return;
      Alert.alert(
        'The app closed unexpectedly',
        `${crash.message}\n\n${(crash.stack ?? '').split('\n').slice(0, 6).join('\n')}`,
        [{ text: 'OK', onPress: () => void clearLastCrash() }],
      );
    });
  }, []);

  /**
   * Two safety nets, and the order between them matters.
   *
   * Holding the splash until bootstrap finishes gives a clean start, but any
   * hang below leaves a person staring at a logo with nothing to tap. So the
   * splash comes down early - revealing the loading spinner, which is honest
   * about not knowing yet.
   *
   * What it must NOT do is declare the session over. The old version flipped
   * `isBootstrapping` at the same moment, and with the flag down and the answer
   * still outstanding the router read "not signed in" and pushed a valid
   * session to the login screen. Bootstrap reads local storage now and answers
   * in milliseconds, so the long timer exists only for a genuinely wedged
   * start - better a late login screen than a permanent spinner.
   */
  React.useEffect(() => {
    const splashTimer = setTimeout(() => {
      SplashScreen.hideAsync().catch(() => {});
    }, 3000);
    const giveUpTimer = setTimeout(() => {
      useAuth.setState((s) => (s.isBootstrapping ? { isBootstrapping: false } : s));
    }, 20000);
    return () => {
      clearTimeout(splashTimer);
      clearTimeout(giveUpTimer);
    };
  }, []);

  React.useEffect(() => {
    if (isBootstrapping) return;
    SplashScreen.hideAsync().catch(() => {});

    /*
     * Screens reachable without being signed in.
     *
     * Forgetting a password is something you do precisely because you cannot
     * sign in, so the gate has to let it through — listing only 'login' here
     * bounced anyone who opened it straight back, which looked like the link
     * doing nothing at all.
     */
    const inAuthScreen = segments[0] === 'login' || segments[0] === 'forgot-password';
    const inPasswordScreen = segments[0] === 'change-password';

    if (!isAuthenticated && !inAuthScreen) {
      router.replace('/login');
    } else if (isAuthenticated && user?.mustChangePassword && !inPasswordScreen) {
      /*
       * A temporary password gets one destination and no others.
       *
       * The server refuses every route except the password change itself while
       * this flag is set, so letting someone reach the dashboard would only
       * show them a screen where each tap fails with a 403. This is enforced on
       * every render rather than only after login, so it also catches a cold
       * start with a stored session.
       */
      router.replace('/change-password');
    } else if (isAuthenticated && inAuthScreen) {
      router.replace('/');
    }
    // Nothing bounces someone OFF the password screen: reaching it from the
    // profile is a normal thing to do.
  }, [isAuthenticated, isBootstrapping, segments, router, user?.mustChangePassword]);

  if (isBootstrapping) {
    return (
      <View style={styles.boot}>
        <ActivityIndicator color={colors.brandStrong} size="large" />
      </View>
    );
  }

  return <>{children}</>;
}

export default function RootLayout() {
  /**
   * Poppins is loaded before anything renders. Rendering first and swapping the
   * font in when it arrives makes every screen visibly reflow, so the splash
   * stays up for the extra moment instead - it is already up for bootstrap.
   *
   * `error` is checked as well as `loaded`: if a face fails to decode we carry
   * on with the system font rather than holding the app on a blank screen for a
   * cosmetic problem.
   */
  const [fontsLoaded, fontError] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
    Poppins_800ExtraBold,
  });

  if (!fontsLoaded && !fontError) return null;

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <SafeAreaProvider>
          <StatusBar style="light" />
          <AuthGate>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.plane },
                animation: 'slide_from_right',
              }}>
              <Stack.Screen name="login" options={{ animation: 'fade' }} />
              <Stack.Screen name="forgot-password" />
              <Stack.Screen name="change-password" />
              <Stack.Screen name="(tabs)" />
              <Stack.Screen
                name="check-in"
                options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
              />
            </Stack>
          </AuthGate>
        </SafeAreaProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  boot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.plane,
  },
});
