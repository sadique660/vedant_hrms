import React from 'react';
import { View, SectionList, StyleSheet, ActivityIndicator, RefreshControl, Pressable } from 'react-native';
import { Text } from '@/components/ui/text';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import dayjs from 'dayjs';

import { getHolidays } from '@/services';
import { colors, radius, spacing, featureTones, fonts } from '@/lib/theme';
import { humanize } from '@/lib/format';
import { Badge, EmptyState, withAlpha } from '@/components/ui';
import { ScreenHeader } from '@/components/screen-header';

export default function HolidaysScreen() {
  /*
   * The year is switchable, not fixed to today's.
   *
   * Pinned to the current year, holidays already published for next year were
   * unreachable — the dashboard counted them as upcoming and this screen simply
   * did not have them, so the two disagreed with no way to tell which was
   * right.
   */
  const thisYear = new Date().getFullYear();
  const [year, setYear] = React.useState(thisYear);
  const query = useQuery({ queryKey: ['holidays', year], queryFn: () => getHolidays(year) });

  const upcoming = React.useMemo(
    () => (query.data ?? []).filter((row) => !dayjs(row.date).isBefore(dayjs().startOf('day'))).length,
    [query.data],
  );

  /** Grouped by month so a year of holidays stays scannable. */
  const sections = React.useMemo(() => {
    const rows = [...(query.data ?? [])].sort((a, b) => a.date.localeCompare(b.date));
    const map = new Map<string, typeof rows>();
    for (const row of rows) {
      const key = dayjs(row.date).format('MMMM YYYY');
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(row);
    }
    return [...map.entries()].map(([title, data]) => ({ title, data }));
  }, [query.data]);

  const today = dayjs().startOf('day');

  return (
    <View style={styles.flex}>
      <ScreenHeader
        title="Holiday calendar"
        /*
          Scoped to the year on screen, so it explains the dashboard rather
          than contradicting it: the tile counts every holiday still to come,
          and these per-year figures add up to it.
        */
        subtitle={
          upcoming > 0
            ? `${upcoming} still to come in ${year}`
            : `Company holidays for ${year}`
        }
      />

      <View style={styles.yearBar}>
        <Pressable
          onPress={() => setYear((current) => current - 1)}
          hitSlop={10}
          style={styles.yearButton}>
          <Ionicons name="chevron-back" size={17} color={colors.ink2} />
        </Pressable>
        <Text style={styles.yearLabel}>{year}</Text>
        <Pressable
          onPress={() => setYear((current) => current + 1)}
          hitSlop={10}
          style={styles.yearButton}>
          <Ionicons name="chevron-forward" size={17} color={colors.ink2} />
        </Pressable>
      </View>

      {query.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.brandStrong} />
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          stickySectionHeadersEnabled={false}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={query.isRefetching}
              onRefresh={() => query.refetch()}
              tintColor={colors.brandStrong}
            />
          }
          ListEmptyComponent={
            <EmptyState
              title="No holidays listed"
              message={`HR has not published any holidays for ${year}.`}
              icon={<Ionicons name="sunny-outline" size={24} color={colors.inkMuted} />}
            />
          }
          renderSectionHeader={({ section }) => (
            <Text style={styles.monthHeader}>{section.title}</Text>
          )}
          renderItem={({ item }) => {
            const past = dayjs(item.date).isBefore(today);
            return (
              <View
                style={[
                  styles.row,
                  past
                    ? styles.rowPast
                    : { borderColor: withAlpha(featureTones.holidays.fg, 0.24) },
                ]}>
                {/* A rail marks the days still to come; past ones stay quiet. */}
                <View
                  style={[
                    styles.rail,
                    { backgroundColor: past ? colors.line : featureTones.holidays.fg },
                  ]}
                />
                <View style={[styles.dateBox, past && { backgroundColor: colors.surface3 }]}>
                  <Text style={[styles.dateDay, past && { color: colors.inkMuted }]}>
                    {dayjs(item.date).format('DD')}
                  </Text>
                  <Text style={styles.dateWeekday}>{dayjs(item.date).format('ddd')}</Text>
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={[styles.name, past && { color: colors.inkMuted }]} numberOfLines={2}>
                    {item.name}
                  </Text>
                  {item.description ? (
                    <Text style={styles.description} numberOfLines={2}>
                      {item.description}
                    </Text>
                  ) : null}
                </View>

                <View style={{ gap: 5, alignItems: 'flex-end' }}>
                  <Badge label={humanize(item.type)} tone={past ? 'neutral' : 'brand'} />
                  {item.isOptional ? <Badge label="Optional" tone="warning" /> : null}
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
  yearBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    paddingVertical: spacing.sm,
  },
  yearButton: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface3,
  },
  yearLabel: {
    fontFamily: fonts.bold,
    fontWeight: '700',
    fontSize: 15,
    color: colors.ink,
    minWidth: 56,
    textAlign: 'center',
  },
  flex: { flex: 1, backgroundColor: colors.plane },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { padding: spacing.lg },
  monthHeader: {
    fontSize: 10.5,
    fontFamily: fonts.extrabold, fontWeight: '800',
    color: colors.inkMuted,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingRight: spacing.md,
    paddingLeft: spacing.md + 5,
    paddingVertical: spacing.md,
    marginBottom: spacing.sm,
    overflow: 'hidden',
  },
  // Faded, but still readable - a past holiday is history, not noise.
  rowPast: { opacity: 0.78 },
  rail: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 5 },
  dateBox: {
    width: 46,
    height: 46,
    borderRadius: radius.sm,
    backgroundColor: colors.roseTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateDay: { fontSize: 15, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.rose },
  dateWeekday: { fontSize: 9.5, fontFamily: fonts.bold, fontWeight: '700', color: colors.inkMuted, textTransform: 'uppercase' },
  name: { fontSize: 13, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink },
  description: { fontFamily: fonts.regular, fontSize: 10.5, color: colors.inkMuted, marginTop: 2, lineHeight: 15 },
});
