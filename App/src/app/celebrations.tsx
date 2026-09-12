import React from 'react';
import { View, SectionList, StyleSheet, ActivityIndicator, RefreshControl, Pressable, Image } from 'react-native';
import { Text } from '@/components/ui/text';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import dayjs from 'dayjs';

import { getCelebrations, getPastCelebrations, type Celebration } from '@/services';
import { useAuth } from '@/store/auth';
import { resolveMediaUrl } from '@/lib/api';
import { colors, radius, spacing, fonts } from '@/lib/theme';
import { getInitials } from '@/lib/format';
import { EmptyState } from '@/components/ui';
import { ScreenHeader } from '@/components/screen-header';
import { Confetti } from '@/components/confetti';

function toneFor(kind: Celebration['kind']) {
  if (kind === 'BIRTHDAY') return { fg: colors.rose, tint: colors.roseTint, icon: 'gift' as const };
  if (kind === 'COMPANY') {
    return { fg: colors.brandStrong, tint: colors.brandTint, icon: 'sparkles' as const };
  }
  return { fg: colors.warningInk, tint: colors.warningTint, icon: 'ribbon' as const };
}

function whenLabel(item: Celebration) {
  if (item.daysAway === 0) return 'Today';
  if (item.daysAway === 1) return 'Tomorrow';
  return dayjs(item.date).format('D MMM');
}

/**
 * One celebration in the list.
 *
 * Whole row is tappable, including a past one: the wishes are the point of
 * keeping it, so a closed celebration still opens — it just cannot be added to.
 */
function CelebrationRow({ item }: { item: Celebration }) {
  const router = useRouter();
  const tone = toneFor(item.kind);
  const photo = resolveMediaUrl(item.photoUrl ?? null);

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/celebration/[key]', params: { key: item.key } })}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.75 }]}>
      <View style={[styles.avatar, { backgroundColor: tone.tint }]}>
        {photo ? (
          <Image source={{ uri: photo }} style={styles.avatarImage} />
        ) : item.kind === 'COMPANY' ? (
          <Text style={styles.avatarEmoji}>{item.emoji || '🎉'}</Text>
        ) : (
          <Text style={[styles.avatarText, { color: tone.fg }]}>
            {getInitials(item.fullName ?? item.title)}
          </Text>
        )}
        <View style={[styles.badge, { backgroundColor: tone.fg }]}>
          <Ionicons name={tone.icon} size={10} color="#FFFFFF" />
        </View>
      </View>

      <View style={{ flex: 1 }}>
        <Text style={styles.name} numberOfLines={1}>
          {item.title}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {item.wishCount > 0
            ? `${item.wishCount} ${item.wishCount === 1 ? 'wish' : 'wishes'}`
            : item.canWish
              ? 'No wishes yet'
              : 'No wishes'}
          {item.wishedByMe ? ' · you wished' : ''}
        </Text>
      </View>

      {item.canWish && !item.wishedByMe ? (
        <View style={[styles.cta, { backgroundColor: tone.fg }]}>
          <Ionicons name="heart" size={12} color="#FFFFFF" />
          <Text style={styles.ctaText}>Wish</Text>
        </View>
      ) : (
        <Text style={[styles.when, { color: item.daysAway === null ? colors.inkMuted : tone.fg }]}>
          {item.daysAway === null ? dayjs(item.date).format('D MMM YY') : whenLabel(item)}
        </Text>
      )}
    </Pressable>
  );
}

export default function CelebrationsScreen() {
  const router = useRouter();
  const user = useAuth((s) => s.user);
  const employeeId = user?.employee?.id;

  const upcoming = useQuery({ queryKey: ['celebrations', 30], queryFn: () => getCelebrations(30) });
  const past = useQuery({ queryKey: ['celebrations', 'past'], queryFn: () => getPastCelebrations(40) });

  const all = upcoming.data ?? [];
  const mine = all.find((c) => c.employeeId === employeeId && c.daysAway === 0);

  /**
   * Grouped by how far away, not by date. "Today" and "This week" is how
   * someone actually thinks about whose birthday is coming up; a list of
   * calendar dates makes them do the arithmetic themselves. Past celebrations
   * trail behind, so the history is there without crowding what is current.
   */
  const sections = React.useMemo(() => {
    const buckets: { title: string; data: Celebration[] }[] = [
      { title: 'Today', data: all.filter((c) => c.daysAway === 0) },
      { title: 'This week', data: all.filter((c) => (c.daysAway ?? 0) > 0 && (c.daysAway ?? 0) <= 7) },
      { title: 'Later this month', data: all.filter((c) => (c.daysAway ?? 0) > 7) },
      { title: 'Earlier', data: past.data ?? [] },
    ];
    return buckets.filter((b) => b.data.length > 0);
  }, [all, past.data]);

  const celebratingToday = all.some((c) => c.daysAway === 0);

  return (
    <View style={styles.flex}>
      <ScreenHeader title="Celebrations" subtitle="Birthdays, anniversaries and company days" />
      {celebratingToday ? <Confetti /> : null}

      {upcoming.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.brandStrong} />
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.key}
          contentContainerStyle={styles.list}
          stickySectionHeadersEnabled={false}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={upcoming.isRefetching || past.isRefetching}
              onRefresh={() => {
                void upcoming.refetch();
                void past.refetch();
              }}
              tintColor={colors.brandStrong}
            />
          }
          ListHeaderComponent={
            mine ? (
              <Pressable
                /* Your own day opens like any other — to read what was written. */
                onPress={() =>
                  router.push({ pathname: '/celebration/[key]', params: { key: mine.key } })
                }
                style={[styles.ownCard, { backgroundColor: mine.kind === 'BIRTHDAY' ? colors.rose : colors.warningInk }]}>
                <Ionicons name={mine.kind === 'BIRTHDAY' ? 'gift' : 'ribbon'} size={28} color="#FFFFFF" />
                <Text style={styles.ownTitle}>
                  {mine.kind === 'BIRTHDAY'
                    ? `Happy birthday, ${user?.employee?.firstName ?? 'there'}!`
                    : `Happy work anniversary, ${user?.employee?.firstName ?? 'there'}!`}
                </Text>
                <Text style={styles.ownBody}>
                  {mine.wishCount > 0
                    ? `${mine.wishCount} ${mine.wishCount === 1 ? 'colleague has' : 'colleagues have'} sent you wishes. Tap to read them.`
                    : 'Your colleagues can send you wishes today.'}
                </Text>
              </Pressable>
            ) : null
          }
          ListEmptyComponent={
            <EmptyState
              title="Nothing coming up"
              message="Birthdays, work anniversaries and company celebrations in the next month will appear here."
              icon={<Ionicons name="gift-outline" size={24} color={colors.inkMuted} />}
            />
          }
          renderSectionHeader={({ section }) => (
            <Text style={styles.sectionHeader}>{section.title}</Text>
          )}
          renderItem={({ item }) => <CelebrationRow item={item} />}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.plane },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { padding: spacing.lg, gap: 2 },

  sectionHeader: {
    fontFamily: fonts.bold,
    fontWeight: '700',
    fontSize: 11,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.inkMuted,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImage: { width: '100%', height: '100%', borderRadius: 22 },
  avatarText: { fontFamily: fonts.extrabold, fontWeight: '800', fontSize: 15 },
  avatarEmoji: { fontSize: 21 },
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

  name: { fontFamily: fonts.bold, fontWeight: '700', fontSize: 13.5, color: colors.ink },
  meta: { fontFamily: fonts.regular, fontSize: 11.5, color: colors.inkMuted, marginTop: 2 },

  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
  ctaText: { fontFamily: fonts.bold, fontWeight: '700', fontSize: 11.5, color: '#FFFFFF' },
  when: { fontFamily: fonts.semibold, fontWeight: '600', fontSize: 11.5 },

  ownCard: { borderRadius: radius.lg, padding: spacing.lg, alignItems: 'center', gap: 8 },
  ownTitle: {
    fontFamily: fonts.extrabold,
    fontWeight: '800',
    fontSize: 17,
    color: '#FFFFFF',
    textAlign: 'center',
  },
  ownBody: {
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    color: 'rgba(255,255,255,0.9)',
    textAlign: 'center',
  },
});
