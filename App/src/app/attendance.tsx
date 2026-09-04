import React from 'react';
import { View, Text, FlatList, StyleSheet, ActivityIndicator, RefreshControl } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';

import { getAttendanceHistory } from '@/services';
import { colors, radius, spacing, fonts } from '@/lib/theme';
import { formatDuration, formatTime, humanize } from '@/lib/format';
import { Badge, Card, EmptyState, type BadgeTone } from '@/components/ui';
import { ScreenHeader } from '@/components/screen-header';
import dayjs from 'dayjs';

/** Rail colour per status, so a month of days is scannable at a glance. */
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
  const query = useQuery({
    queryKey: ['attendance', 'history'],
    queryFn: () => getAttendanceHistory({ limit: 60 }),
  });

  const rows = query.data?.items ?? [];

  /**
   * Summary comes from the rows on screen, so the header can never disagree
   * with the list under it.
   */
  const summary = React.useMemo(() => {
    const present = rows.filter((r) =>
      ['PRESENT', 'LATE', 'HALF_DAY', 'WORK_FROM_HOME'].includes(r.status),
    ).length;
    const absent = rows.filter((r) => r.status === 'ABSENT').length;
    const minutes = rows.reduce((sum, r) => sum + Number(r.workedMinutes ?? 0), 0);
    return { present, absent, minutes };
  }, [rows]);

  return (
    <View style={styles.flex}>
      <ScreenHeader title="Attendance" subtitle="Your recent days" />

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
            rows.length ? (
              <View style={styles.summaryRow}>
                <View style={[styles.summaryTile, { backgroundColor: colors.brandTint }]}>
                  <Text style={[styles.summaryValue, { color: colors.brandDeep }]}>
                    {summary.present}
                  </Text>
                  <Text style={[styles.summaryLabel, { color: colors.brandDeep }]}>Present</Text>
                </View>
                <View style={[styles.summaryTile, { backgroundColor: colors.criticalTint }]}>
                  <Text style={[styles.summaryValue, { color: colors.criticalInk }]}>
                    {summary.absent}
                  </Text>
                  <Text style={[styles.summaryLabel, { color: colors.criticalInk }]}>Absent</Text>
                </View>
                <View style={[styles.summaryTile, { backgroundColor: colors.infoTint }]}>
                  <Text style={[styles.summaryValue, { color: colors.info }]}>
                    {Math.round(summary.minutes / 60)}h
                  </Text>
                  <Text style={[styles.summaryLabel, { color: colors.info }]}>Total worked</Text>
                </View>
              </View>
            ) : null
          }
          ListEmptyComponent={
            <EmptyState
              title="No attendance yet"
              message="Your punches will appear here once you check in."
              icon={<Ionicons name="calendar-outline" size={24} color={colors.inkMuted} />}
            />
          }
          renderItem={({ item }) => (
            <Card style={styles.row} accent={STATUS_ACCENT[item.status] ?? colors.lineStrong}>
              <View style={styles.dateBox}>
                <Text style={styles.dateDay}>{dayjs(item.date).format('DD')}</Text>
                <Text style={styles.dateMonth}>{dayjs(item.date).format('MMM')}</Text>
              </View>

              <View style={{ flex: 1, gap: 3 }}>
                <Text style={styles.weekday}>{dayjs(item.date).format('dddd')}</Text>
                <View style={styles.punchRow}>
                  <Ionicons name="log-in-outline" size={12} color={colors.inkMuted} />
                  <Text style={styles.punchText}>{formatTime(item.checkInAt)}</Text>
                  <Ionicons
                    name="log-out-outline"
                    size={12}
                    color={colors.inkMuted}
                    style={{ marginLeft: 8 }}
                  />
                  <Text style={styles.punchText}>{formatTime(item.checkOutAt)}</Text>
                </View>
                {item.lateByMinutes > 0 ? (
                  <Text style={styles.late}>{item.lateByMinutes} min late</Text>
                ) : null}
              </View>

              <View style={{ alignItems: 'flex-end', gap: 5 }}>
                <Badge label={humanize(item.status)} tone={STATUS_TONE[item.status] ?? 'neutral'} />
                <Text style={styles.worked}>{formatDuration(item.workedMinutes)}</Text>
              </View>
            </Card>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.plane },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { padding: spacing.lg, gap: spacing.sm },
  summaryRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md },
  summaryTile: { flex: 1, borderRadius: radius.md, padding: spacing.md, minHeight: 68, justifyContent: 'center' },
  summaryValue: { fontSize: 22, fontFamily: fonts.extrabold, fontWeight: '800' },
  summaryLabel: { fontSize: 10.5, fontFamily: fonts.bold, fontWeight: '700', marginTop: 2, opacity: 0.9 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: spacing.md },
  dateBox: {
    width: 46,
    height: 46,
    borderRadius: radius.sm,
    backgroundColor: colors.surface3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateDay: { fontSize: 16, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.ink },
  dateMonth: { fontSize: 9.5, fontFamily: fonts.bold, fontWeight: '700', color: colors.inkMuted, textTransform: 'uppercase' },
  weekday: { fontSize: 13.5, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink },
  punchRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  punchText: { fontSize: 11.5, color: colors.ink2, fontFamily: fonts.semibold, fontWeight: '600' },
  late: { fontSize: 11, color: colors.warningInk, fontFamily: fonts.semibold, fontWeight: '600' },
  worked: { fontSize: 11.5, color: colors.inkMuted, fontFamily: fonts.bold, fontWeight: '700' },
});
