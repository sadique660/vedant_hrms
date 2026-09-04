import React from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View, StyleSheet } from 'react-native';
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
import { colors } from '@/lib/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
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
  const { isAuthenticated, isBootstrapping, bootstrap } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  React.useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  /**
   * Safety net: take the splash down after 6 seconds no matter what.
   *
   * Holding the splash until bootstrap finishes gives a clean start, but it
   * also means any hang below - a wedged keystore read, a request with no
   * timeout - leaves a person staring at a logo with nothing to tap. Whatever
   * has gone wrong, the UI underneath can at least say so.
   */
  React.useEffect(() => {
    const timer = setTimeout(() => {
      SplashScreen.hideAsync().catch(() => {});
      useAuth.setState((s) => (s.isBootstrapping ? { isBootstrapping: false } : s));
    }, 6000);
    return () => clearTimeout(timer);
  }, []);

  React.useEffect(() => {
    if (isBootstrapping) return;
    SplashScreen.hideAsync().catch(() => {});

    const inAuthScreen = segments[0] === 'login';

    if (!isAuthenticated && !inAuthScreen) {
      router.replace('/login');
    } else if (isAuthenticated && inAuthScreen) {
      router.replace('/');
    }
  }, [isAuthenticated, isBootstrapping, segments, router]);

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
            <Stack.Screen name="(tabs)" />
            <Stack.Screen
              name="check-in"
              options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
            />
          </Stack>
        </AuthGate>
      </SafeAreaProvider>
    </QueryClientProvider>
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
