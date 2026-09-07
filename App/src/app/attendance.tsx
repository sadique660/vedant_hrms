import React from 'react';
import {
  View,
  FlatList,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Pressable,
} from 'react-native';
import { Text } from '@/components/ui/text';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import dayjs from 'dayjs';

import { getAttendanceHistory } from '@/services';
import { colors, radius, spacing, fonts, shadow } from '@/lib/theme';
import { formatDuration, formatTime, humanize } from '@/lib/format';
import { Badge, EmptyState, withAlpha, type BadgeTone } from '@/components/ui';
import { ScreenHeader } from '@/components/screen-header';

/** Rail colour per status, so a month is scannable at a glance. */
const STATUS_ACCENT: Record<string, string> = {
  PRESENT: colors.good,
  LATE: colors.warning,
  HALF_DAY: colors.warning,
  WORK_FROM_HOME: colors.info,
  ON_LEAVE: colors.violet,
  HOLIDAY: colors.info,
  WEEK_OFF: colors.lineStrong,
  ABSENT: colors.critical,
};

const STATUS_TONE: Record<string, BadgeTone> = {
  PRESENT: 'good',
  LATE: 'warning',
  HALF_DAY: 'warning',
  WORK_FROM_HOME: 'info',
  ON_LEAVE: 'violet',
  HOLIDAY: 'info',
  WEEK_OFF: 'neutral',
  ABSENT: 'critical',
};

export default function AttendanceScreen() {
  /** The month being viewed, always the first of that month. */
  const [month, setMonth] = React.useState(() => dayjs().startOf('month'));

  const from = month.format('YYYY-MM-DD');
  const to = month.endOf('month').format('YYYY-MM-DD');

  // Nobody has attendance in the future, so forward navigation stops at today.
  const atCurrentMonth = month.isSame(dayjs(), 'month');

  const query = useQuery({
    queryKey: ['attendance', 'history', from],
    queryFn: () => getAttendanceHistory({ from, to, limit: 31 }),
    // Keeps the previous month on screen while the next one loads, instead of
    // flashing an empty list between them.
    placeholderData: (previous) => previous,
  });

  const rows = query.data?.items ?? [];
  const summary = query.data?.summary as
    | {
        present: number;
        absent: number;
        late: number;
        onLeave: number;
        weekOff: number;
        holiday: number;
        totalWorkedMinutes: number;
      }
    | undefined;

  const shiftMonth = (delta: number) => setMonth((m) => m.add(delta, 'month').startOf('month'));

  return (
    <View style={styles.flex}>
      <ScreenHeader title="Attendance" subtitle="Your monthly record" />

      {/* --- Month picker ---------------------------------------------- */}
      <View style={styles.monthBar}>
        <Pressable
          onPress={() => shiftMonth(-1)}
          hitSlop={10}
          style={({ pressed }) => [styles.monthArrow, pressed && { opacity: 0.6 }]}>
          <Ionicons name="chevron-back" size={19} color={colors.ink} />
        </Pressable>

        <View style={styles.monthLabelWrap}>
          <Text style={styles.monthLabel}>{month.format('MMMM YYYY')}</Text>
          {!atCurrentMonth ? (
            <Pressable onPress={() => setMonth(dayjs().startOf('month'))} hitSlop={8}>
              <Text style={styles.todayLink}>Back to this month</Text>
            </Pressable>
          ) : null}
        </View>

        <Pressable
          onPress={() => shiftMonth(1)}
          disabled={atCurrentMonth}
          hitSlop={10}
          style={({ pressed }) => [
            styles.monthArrow,
            atCurrentMonth && { opacity: 0.25 },
            pressed && !atCurrentMonth && { opacity: 0.6 },
          ]}>
          <Ionicons name="chevron-forward" size={19} color={colors.ink} />
        </Pressable>
      </View>

      {query.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.brandStrong} />
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item, index) => item.id ?? String(index)}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={query.isRefetching}
              onRefresh={() => query.refetch()}
              tintColor={colors.brandStrong}
            />
          }
          ListHeaderComponent={
            summary ? (
              <View style={styles.summaryRow}>
                {(
                  [
                    { value: summary.present, label: 'Present', fg: colors.goodInk, bg: colors.goodTint },
                    { value: summary.absent, label: 'Absent', fg: colors.criticalInk, bg: colors.criticalTint },
                    {
                      // Whole hours for the month total. Stripping the minutes
                      // off formatDuration's "0h 00m" with a regex produced
                      // "0hh"; deriving it is both correct and clearer.
                      value: `${Math.round(summary.totalWorkedMinutes / 60)}h`,
                      label: 'Worked',
                      fg: colors.info,
                      bg: colors.infoTint,
                    },
                  ] as const
                ).map((tile) => (
                  <View
                    key={tile.label}
                    style={[
                      styles.summaryTile,
                      { backgroundColor: tile.bg, borderColor: withAlpha(tile.fg, 0.22) },
                    ]}>
                    <Text style={[styles.summaryValue, { color: tile.fg }]}>{tile.value}</Text>
                    <Text style={[styles.summaryLabel, { color: tile.fg }]}>{tile.label}</Text>
                  </View>
                ))}
              </View>
            ) : null
          }
          ListEmptyComponent={
            <EmptyState
              title={`Nothing in ${month.format('MMMM')}`}
              message="Days you check in on will appear here."
              icon={<Ionicons name="calendar-outline" size={24} color={colors.inkMuted} />}
            />
          }
          renderItem={({ item }) => {
            const accent = STATUS_ACCENT[item.status] ?? colors.lineStrong;
            const date = dayjs(item.date);
            const worked = Number(item.workedMinutes ?? 0);
            const late = Number(item.lateByMinutes ?? 0);

            return (
              <View style={[styles.card, { borderColor: withAlpha(accent, 0.28) }]}>
                <View style={[styles.rail, { backgroundColor: accent }]} />

                <View style={styles.cardBody}>
                  {/* Row 1: which day, and how it ended up */}
                  <View style={styles.cardTop}>
                    <View style={[styles.dateBox, { backgroundColor: withAlpha(accent, 0.12) }]}>
                      <Text style={[styles.dateDay, { color: accent }]}>{date.format('DD')}</Text>
                      <Text style={styles.dateMonth}>{date.format('MMM')}</Text>
                    </View>

                    <View style={{ flex: 1 }}>
                      <Text style={styles.weekday}>{date.format('dddd')}</Text>
                      <Text style={styles.fullDate}>{date.format('D MMMM YYYY')}</Text>
                    </View>

                    <Badge label={humanize(item.status)} tone={STATUS_TONE[item.status] ?? 'neutral'} />
                  </View>

                  {/* Row 2: the three numbers that answer "how was that day" */}
                  <View style={styles.statRow}>
                    <View style={styles.stat}>
                      <View style={styles.statHead}>
                        <Ionicons name="log-in-outline" size={13} color={colors.inkMuted} />
                        <Text style={styles.statLabel}>In</Text>
                      </View>
                      <Text style={styles.statValue}>{formatTime(item.checkInAt)}</Text>
                    </View>

                    <View style={styles.statDivider} />

                    <View style={styles.stat}>
                      <View style={styles.statHead}>
                        <Ionicons name="log-out-outline" size={13} color={colors.inkMuted} />
                        <Text style={styles.statLabel}>Out</Text>
                      </View>
                      <Text style={styles.statValue}>{formatTime(item.checkOutAt)}</Text>
                    </View>

                    <View style={styles.statDivider} />

                    <View style={styles.stat}>
                      <View style={styles.statHead}>
                        <Ionicons name="time-outline" size={13} color={colors.inkMuted} />
                        <Text style={styles.statLabel}>Worked</Text>
                      </View>
                      <Text style={[styles.statValue, worked > 0 && { color: colors.ink }]}>
                        {formatDuration(worked)}
                      </Text>
                    </View>
                  </View>

                  {/* Row 3: only when there is something to say */}
                  {late > 0 || item.workMode === 'FIELD' ? (
                    <View style={styles.noteRow}>
                      {late > 0 ? (
                        <View style={styles.note}>
                          <Ionicons name="alert-circle-outline" size={13} color={colors.warningInk} />
                          <Text style={styles.noteText}>{late} min late</Text>
                        </View>
                      ) : null}
                      {item.workMode === 'FIELD' ? (
                        <View style={styles.note}>
                          <Ionicons name="navigate-outline" size={13} color={colors.info} />
                          <Text style={[styles.noteText, { color: colors.info }]}>Field</Text>
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              </View>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.plane },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { padding: spacing.lg, paddingBottom: 40 },

  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  monthArrow: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthLabelWrap: { alignItems: 'center', gap: 1 },
  monthLabel: {
    fontFamily: fonts.extrabold,
    fontWeight: '800',
    fontSize: 15,
    color: colors.ink,
    letterSpacing: -0.2,
  },
  todayLink: {
    fontFamily: fonts.semibold,
    fontWeight: '600',
    fontSize: 10,
    color: colors.brandStrong,
  },

  summaryRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.lg },
  summaryTile: {
    flex: 1,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
    minHeight: 70,
    justifyContent: 'center',
  },
  summaryValue: { fontFamily: fonts.extrabold, fontWeight: '800', fontSize: 19 },
  summaryLabel: { fontFamily: fonts.bold, fontWeight: '700', fontSize: 9.5, marginTop: 2, opacity: 0.9 },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    marginBottom: spacing.md,
    flexDirection: 'row',
    overflow: 'hidden',
    ...shadow.card,
  },
  rail: { width: 5 },
  cardBody: { flex: 1, padding: spacing.lg, gap: spacing.md },

  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dateBox: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateDay: { fontFamily: fonts.extrabold, fontWeight: '800', fontSize: 18, letterSpacing: -0.5 },
  dateMonth: {
    fontFamily: fonts.bold,
    fontWeight: '700',
    fontSize: 9.5,
    color: colors.inkMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  weekday: { fontFamily: fonts.bold, fontWeight: '700', fontSize: 14, color: colors.ink },
  fullDate: { fontFamily: fonts.regular, fontSize: 10.5, color: colors.inkMuted, marginTop: 1 },

  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: spacing.md,
  },
  stat: { flex: 1, gap: 3 },
  statHead: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statLabel: {
    fontFamily: fonts.bold,
    fontWeight: '700',
    fontSize: 9.5,
    color: colors.inkMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  statValue: { fontFamily: fonts.bold, fontWeight: '700', fontSize: 13, color: colors.ink2 },
  statDivider: { width: 1, height: 28, backgroundColor: colors.line, marginHorizontal: spacing.sm },

  noteRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  note: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  noteText: {
    fontFamily: fonts.semibold,
    fontWeight: '600',
    fontSize: 10.5,
    color: colors.warningInk,
  },
});
