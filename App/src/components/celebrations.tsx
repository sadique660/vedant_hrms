import React from 'react';
import { View, Image, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { Text } from '@/components/ui/text';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import dayjs from 'dayjs';

import { resolveMediaUrl } from '@/lib/api';
import { colors, radius, spacing, shadow, fonts } from '@/lib/theme';
import { getInitials } from '@/lib/format';
import type { Occasion } from '@/lib/types';

export const isBirthday = (o: Occasion) => o.occasion === 'BIRTHDAY';
export const isToday = (o: Occasion) => o.daysAway === 0;

/** Birthdays are pink, work anniversaries amber - two different celebrations. */
export function occasionTone(o: Occasion) {
  return isBirthday(o)
    ? { fg: colors.rose, tint: colors.roseTint, icon: 'gift' as const }
    : { fg: colors.warningInk, tint: colors.warningTint, icon: 'ribbon' as const };
}

/**
 * The occurrence this row points at.
 *
 * Built here rather than sent by the dashboard, which predates celebrations
 * having identities of their own — the year comes from the date the occasion
 * falls on, so last year's card and this year's stay distinct.
 */
export function occasionKey(o: Occasion) {
  return `${o.occasion.toLowerCase()}:${o.id}:${dayjs(o.date).year()}`;
}

export function occasionLabel(o: Occasion) {
  if (isBirthday(o)) return 'Birthday';
  return o.years ? `${o.years} year${o.years === 1 ? '' : 's'} with us` : 'Work anniversary';
}

export function whenLabel(o: Occasion) {
  if (o.daysAway === 0) return 'Today';
  if (o.daysAway === 1) return 'Tomorrow';
  return dayjs(o.date).format('ddd D MMM');
}

/* --- One person -------------------------------------------------------------- */

/**
 * Opens the celebration rather than wishing in place.
 *
 * A wish is a message now, not a tap — it carries words and a greeting and
 * joins a thread others can read, none of which fits on a dashboard row.
 */
export function OccasionRow({ occasion }: { occasion: Occasion; onWished?: () => void }) {
  const router = useRouter();
  const tone = occasionTone(occasion);
  const photo = resolveMediaUrl(occasion.photoUrl);

  const open = () =>
    router.push({ pathname: '/celebration/[key]', params: { key: occasionKey(occasion) } });

  return (
    <Pressable onPress={open} style={styles.row}>
      <View style={[styles.avatar, { backgroundColor: tone.tint }]}>
        {photo ? (
          <Image source={{ uri: photo }} style={styles.avatarImage} />
        ) : (
          <Text style={[styles.avatarText, { color: tone.fg }]}>
            {getInitials(occasion.fullName)}
          </Text>
        )}
        <View style={[styles.badge, { backgroundColor: tone.fg }]}>
          <Ionicons name={tone.icon} size={10} color="#FFFFFF" />
        </View>
      </View>

      <View style={{ flex: 1 }}>
        <Text style={styles.name} numberOfLines={1}>
          {occasion.fullName}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {occasionLabel(occasion)}
          {occasion.designation ? ` · ${occasion.designation}` : ''}
        </Text>
      </View>

      {isToday(occasion) ? (
        occasion.wishedByMe ? (
          <View style={styles.wished}>
            <Ionicons name="checkmark-circle" size={15} color={colors.good} />
            <Text style={styles.wishedText}>Wished</Text>
          </View>
        ) : (
          <View style={[styles.wishButton, { backgroundColor: tone.fg }]}>
            <Ionicons name="heart" size={13} color="#FFFFFF" />
            <Text style={styles.wishButtonText}>Wish</Text>
          </View>
        )
      ) : (
        <Text style={[styles.when, { color: tone.fg }]}>{whenLabel(occasion)}</Text>
      )}
    </Pressable>
  );
}

/* --- "It's your day" hero ----------------------------------------------------- */

export function OwnCelebration({ occasion, name }: { occasion: Occasion; name: string }) {
  const birthday = isBirthday(occasion);
  return (
    <View style={[styles.hero, { backgroundColor: birthday ? colors.rose : colors.warningInk }]}>
      <View style={styles.heroGlow} />
      <Ionicons name={birthday ? 'gift' : 'ribbon'} size={30} color="#FFFFFF" />
      <Text style={styles.heroTitle}>
        {birthday ? `Happy birthday, ${name}!` : `Happy work anniversary, ${name}!`}
      </Text>
      <Text style={styles.heroBody}>
        {birthday
          ? 'Everyone at Vedant Asset Partners hopes you have a brilliant day.'
          : occasion.years
            ? `${occasion.years} year${occasion.years === 1 ? '' : 's'} with us. Thank you for everything.`
            : 'Thank you for everything you do.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImage: { width: '100%', height: '100%', borderRadius: 21 },
  avatarText: { fontFamily: fonts.bold, fontWeight: '700', fontSize: 13 },
  badge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.surface,
  },
  name: { fontFamily: fonts.bold, fontWeight: '700', fontSize: 13, color: colors.ink },
  meta: { fontFamily: fonts.regular, fontSize: 10.5, color: colors.inkMuted, marginTop: 1 },
  error: { fontFamily: fonts.semibold, fontSize: 10, color: colors.criticalInk, marginTop: 3 },
  when: { fontFamily: fonts.bold, fontWeight: '700', fontSize: 10.5 },
  wishButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    height: 34,
    borderRadius: radius.pill,
    minWidth: 78,
    justifyContent: 'center',
  },
  wishButtonText: { color: '#FFFFFF', fontFamily: fonts.bold, fontWeight: '700', fontSize: 11.5 },
  wished: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  wishedText: { color: colors.goodInk, fontFamily: fonts.bold, fontWeight: '700', fontSize: 11 },

  hero: {
    borderRadius: radius.lg,
    padding: spacing.xl,
    alignItems: 'center',
    gap: 6,
    overflow: 'hidden',
    ...shadow.raised,
  },
  heroGlow: {
    position: 'absolute',
    top: -110,
    right: -80,
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  heroTitle: {
    fontFamily: fonts.extrabold,
    fontWeight: '800',
    fontSize: 18,
    color: '#FFFFFF',
    textAlign: 'center',
    marginTop: 4,
  },
  heroBody: {
    fontFamily: fonts.regular,
    fontSize: 12,
    color: 'rgba(255,255,255,0.85)',
    textAlign: 'center',
    lineHeight: 18,
  },
});
