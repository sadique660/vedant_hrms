import React from 'react';
import { View, StyleSheet, Pressable, Linking, ActivityIndicator } from 'react-native';
import { Text } from '@/components/ui/text';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';

import { getTrackingStatus } from '@/services';
import { requestTrackingPermission, type PermissionOutcome } from '@/lib/tracking';
import { colors, radius, spacing, fonts } from '@/lib/theme';
import * as Location from 'expo-location';

/**
 * Asks a field employee's permission before their shift starts sharing
 * location, and says plainly what that means.
 *
 * Shown on the check-in screen rather than buried in onboarding, because this
 * is the moment it becomes true. The DPDP Act wants notice and consent that a
 * person can actually connect to the thing being done with their data - a
 * checkbox agreed to on install, months before the first field visit, is not
 * that.
 *
 * Consent is not a gate on attendance. Someone who declines can still check in;
 * HR simply sees no trail for them, which is a conversation for HR to have
 * rather than a reason to block someone from recording a day's work.
 */
export function TrackingConsent({ onResolved }: { onResolved?: () => void }) {
  const [asking, setAsking] = React.useState(false);
  const [outcome, setOutcome] = React.useState<PermissionOutcome | null>(null);
  const [granted, setGranted] = React.useState<boolean | null>(null);

  const status = useQuery({
    queryKey: ['tracking', 'status'],
    queryFn: getTrackingStatus,
    retry: false,
    staleTime: 60_000,
  });

  // Checked separately from the query: the OS is the authority on permission,
  // and it can be revoked from Settings while the app is open.
  React.useEffect(() => {
    let cancelled = false;
    void Location.getBackgroundPermissionsAsync()
      .then((p) => {
        if (!cancelled) setGranted(p.granted);
      })
      .catch(() => {
        if (!cancelled) setGranted(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const eligible = status.data?.eligible ?? false;
  if (!eligible || granted === null || granted) return null;

  const ask = async () => {
    setAsking(true);
    try {
      const result = await requestTrackingPermission();
      setOutcome(result);
      if (result === 'granted') {
        setGranted(true);
        onResolved?.();
      }
    } finally {
      setAsking(false);
    }
  };

  const retentionDays = status.data?.retentionDays ?? 90;
  const intervalMinutes = Math.round((status.data?.intervalSeconds ?? 300) / 60);

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.icon}>
          <Ionicons name="navigate" size={17} color={colors.brandStrong} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Share location during your shift</Text>
          <Text style={styles.sub}>Your role shares its location with HR during work hours.</Text>
        </View>
      </View>

      <View style={styles.facts}>
        <Fact icon="time-outline" text={`Only between check-in and check-out — about every ${intervalMinutes} minutes.`} />
        <Fact icon="eye-outline" text="Visible to your HR team only, never to other employees." />
        <Fact icon="trash-outline" text={`The trail is deleted after ${retentionDays} days.`} />
        <Fact icon="notifications-outline" text="A notification stays on your phone the whole time it is on." />
      </View>

      {outcome === 'denied-background' ? (
        <Pressable onPress={() => void Linking.openSettings()} style={styles.deniedBox}>
          <Ionicons name="settings-outline" size={15} color={colors.warningInk} />
          <Text style={styles.deniedText}>
            Android needs this set to <Text style={styles.bold}>Allow all the time</Text>, which can
            only be chosen in Settings. Tap here to open them.
          </Text>
        </Pressable>
      ) : outcome === 'denied-foreground' ? (
        <View style={styles.deniedBox}>
          <Ionicons name="alert-circle-outline" size={15} color={colors.warningInk} />
          <Text style={styles.deniedText}>
            Location was declined. You can still check in — HR will see no trail for today.
          </Text>
        </View>
      ) : null}

      <Pressable
        onPress={ask}
        disabled={asking}
        style={({ pressed }) => [styles.button, pressed && { opacity: 0.85 }]}>
        {asking ? (
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <Text style={styles.buttonText}>
            {outcome ? 'Try again' : 'Allow location sharing'}
          </Text>
        )}
      </Pressable>
    </View>
  );
}

function Fact({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={styles.factRow}>
      <Ionicons name={icon} size={13} color={colors.inkMuted} style={{ marginTop: 2 }} />
      <Text style={styles.factText}>{text}</Text>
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
    marginBottom: spacing.lg,
  },
  head: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  icon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 13, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink },
  sub: { fontSize: 11, fontFamily: fonts.regular, color: colors.ink2, marginTop: 2 },

  facts: { gap: 7 },
  factRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  factText: { flex: 1, fontSize: 11, fontFamily: fonts.regular, color: colors.ink2, lineHeight: 16 },

  deniedBox: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    backgroundColor: colors.warningTint,
    borderRadius: radius.sm,
    padding: 10,
  },
  deniedText: { flex: 1, fontSize: 11, fontFamily: fonts.regular, color: colors.warningInk, lineHeight: 16 },
  bold: { fontFamily: fonts.bold, fontWeight: '700' },

  button: {
    height: 42,
    borderRadius: radius.md,
    backgroundColor: colors.brandStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: '#FFFFFF', fontSize: 13, fontFamily: fonts.bold, fontWeight: '700' },
});
