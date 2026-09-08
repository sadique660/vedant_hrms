import React from 'react';
import { View, StyleSheet, Pressable, Linking, AppState } from 'react-native';
import { Text } from '@/components/ui/text';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import * as Location from 'expo-location';

import { getTrackingStatus } from '@/services';
import { getTrackingState, isTracking, queuedCount } from '@/lib/tracking';
import { colors, radius, spacing, fonts } from '@/lib/theme';

/**
 * What location sharing is actually doing, on the phone doing it.
 *
 * Written because "HR sees no trail" had too many causes that looked the same
 * from every vantage point available at the time. The employee saw a tick on
 * their punch, HR saw an empty map, and the difference between a denied
 * permission, a killed service, a phone with no signal and a server refusing
 * the batch was visible to nobody.
 *
 * Each line below separates one of those cases from the others, and the
 * summary at the top says which one is currently true. It is shown to the
 * employee rather than hidden behind a developer flag deliberately: they are
 * the only person who can open the settings screen that fixes most of these,
 * and they are entitled to see what is being shared about them anyway.
 */

function sinceLabel(iso: string | null): string {
  if (!iso) return 'never';
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} hr ago` : `${Math.round(hours / 24)} d ago`;
}

const REFRESH_MS = 15_000;

export function TrackingStatus() {
  const status = useQuery({
    queryKey: ['tracking', 'status'],
    queryFn: getTrackingStatus,
    retry: false,
    staleTime: 30_000,
  });

  const device = useQuery({
    queryKey: ['tracking', 'device'],
    queryFn: async () => ({
      running: await isTracking(),
      queued: await queuedCount(),
      state: await getTrackingState(),
      permission: (await Location.getBackgroundPermissionsAsync()).granted,
      servicesEnabled: await Location.hasServicesEnabledAsync(),
    }),
    refetchInterval: REFRESH_MS,
  });

  /*
   * The interesting transitions happen while the app is in the background, so
   * the numbers are re-read on return rather than left as they were.
   *
   * Keyed on `refetch`, which React Query keeps stable, and not on the query
   * result - that is a fresh object on every render, so the effect tore down
   * and rebuilt an AppState subscription each time the fifteen-second poll
   * came back.
   */
  const refetchDevice = device.refetch;
  React.useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refetchDevice();
    });
    return () => subscription.remove();
  }, [refetchDevice]);

  // Only field staff are tracked, and only they need any of this.
  if (!status.data?.eligible || !device.data) return null;

  const { running, queued, state, permission, servicesEnabled } = device.data;
  const shouldTrack = status.data.shouldTrack;

  /*
   * One headline, chosen by what is most wrong, most actionable first.
   *
   * Ordering matters more than completeness here. A phone with location
   * switched off also has no permission and no fixes, and saying all three
   * would bury the one thing that needs doing.
   */
  const problem = !shouldTrack
    ? null
    : !servicesEnabled
      ? {
          text: 'Location is switched off on this phone. Turn it on in Settings, or from the quick settings panel.',
          action: 'settings' as const,
        }
      : !permission
        ? {
            text: 'Location permission is not set to "Allow all the time", which Android requires for sharing to continue when the app is closed.',
            action: 'settings' as const,
          }
        : !running
          ? {
              text: 'Location sharing is not running. It usually means the app was stopped by battery optimisation — set VedantHR to "Unrestricted" in battery settings.',
              action: 'settings' as const,
            }
          : state.lastError
            ? { text: state.lastError, action: null }
            : !state.lastFixAt
              ? {
                  text: 'Waiting for the first position. This can take a few minutes indoors.',
                  action: null,
                }
              : null;

  const healthy = shouldTrack && running && !problem;

  return (
    <View style={[styles.card, problem ? styles.cardWarn : null]}>
      <View style={styles.head}>
        <View style={[styles.icon, problem ? styles.iconWarn : null]}>
          <Ionicons
            name={healthy ? 'navigate' : problem ? 'warning' : 'navigate-outline'}
            size={16}
            color={problem ? colors.warningInk : colors.brandStrong}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>
            {!shouldTrack
              ? 'Location sharing is off'
              : healthy
                ? 'Sharing your location with HR'
                : 'Location sharing needs attention'}
          </Text>
          <Text style={styles.sub}>
            {!shouldTrack
              ? 'It runs only between your check-in and check-out.'
              : `Last position ${sinceLabel(state.lastFixAt)} · last sent ${sinceLabel(state.lastSentAt)}`}
          </Text>
        </View>
      </View>

      {problem ? (
        problem.action === 'settings' ? (
          <Pressable onPress={() => void Linking.openSettings()} style={styles.noteBox}>
            <Ionicons name="settings-outline" size={14} color={colors.warningInk} />
            <Text style={styles.noteText}>
              {problem.text} <Text style={styles.bold}>Tap to open Settings.</Text>
            </Text>
          </Pressable>
        ) : (
          <View style={styles.noteBox}>
            <Ionicons name="information-circle-outline" size={14} color={colors.warningInk} />
            <Text style={styles.noteText}>{problem.text}</Text>
          </View>
        )
      ) : null}

      {shouldTrack ? (
        <View style={styles.facts}>
          <Fact label="Positions recorded" value={String(state.fixCount)} />
          <Fact label="Sent to HR" value={sinceLabel(state.lastSentAt)} />
          <Fact
            label="Waiting to send"
            value={queued === 0 ? 'none' : `${queued}`}
            tone={queued > 0 ? 'warn' : undefined}
          />
        </View>
      ) : null}
    </View>
  );
}

function Fact({ label, value, tone }: { label: string; value: string; tone?: 'warn' }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={[styles.factValue, tone === 'warn' ? { color: colors.warningInk } : null]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.brandTint,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.brandTintStrong,
    padding: spacing.lg,
    gap: spacing.md,
  },
  cardWarn: { backgroundColor: colors.warningTint, borderColor: colors.warningInk + '33' },

  head: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  icon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWarn: { backgroundColor: colors.surface },

  title: { fontSize: 12.5, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink },
  sub: { fontSize: 10.5, fontFamily: fonts.regular, color: colors.ink2, marginTop: 2 },

  noteBox: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    padding: 10,
  },
  noteText: { flex: 1, fontSize: 10.5, fontFamily: fonts.regular, color: colors.warningInk, lineHeight: 16 },
  bold: { fontFamily: fonts.bold, fontWeight: '700' },

  facts: { flexDirection: 'row', gap: spacing.md },
  fact: { flex: 1 },
  factLabel: { fontSize: 9, fontFamily: fonts.regular, color: colors.inkMuted, textTransform: 'uppercase', letterSpacing: 0.4 },
  factValue: { fontSize: 12, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink, marginTop: 2 },
});
