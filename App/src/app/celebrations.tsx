import React from 'react';
import { View, SectionList, StyleSheet, ActivityIndicator, RefreshControl } from 'react-native';
import { Text } from '@/components/ui/text';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import dayjs from 'dayjs';

import { getOccasions } from '@/services';
import { useAuth } from '@/store/auth';
import { colors, spacing, fonts } from '@/lib/theme';
import { Card, EmptyState } from '@/components/ui';
import { ScreenHeader } from '@/components/screen-header';
import { Confetti } from '@/components/confetti';
import { OccasionRow, OwnCelebration, isToday } from '@/components/celebrations';
import type { Occasion } from '@/lib/types';

export default function CelebrationsScreen() {
  const user = useAuth((s) => s.user);
  const employeeId = user?.employee?.id;

  const query = useQuery({
    queryKey: ['occasions', 30],
    queryFn: () => getOccasions(30),
  });

  const all = query.data ?? [];
  const mine = all.find((o) => o.id === employeeId && isToday(o));

  /**
   * Grouped by how far away, not by date. "Today" and "This week" is how
   * someone actually thinks about whose birthday is coming up; a list of
   * calendar dates makes them do the arithmetic themselves.
   */
  const sections = React.useMemo(() => {
    const others = all.filter((o) => o.id !== employeeId);
    const buckets: { title: string; data: Occasion[] }[] = [
      { title: 'Today', data: others.filter((o) => o.daysAway === 0) },
      { title: 'This week', data: others.filter((o) => o.daysAway > 0 && o.daysAway <= 7) },
      { title: 'Later this month', data: others.filter((o) => o.daysAway > 7) },
    ];
    return buckets.filter((b) => b.data.length > 0);
  }, [all, employeeId]);

  const celebratingToday = all.some(isToday);

  return (
    <View style={styles.flex}>
      <ScreenHeader title="Celebrations" subtitle="Birthdays and work anniversaries" />

      {/* Confetti only when there is something to celebrate today. */}
      {celebratingToday ? <Confetti height={420} /> : null}

      {query.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.brandStrong} />
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => `${item.id}-${item.occasion}`}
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
          ListHeaderComponent={
            mine ? (
              <View style={{ marginBottom: spacing.xl }}>
                <OwnCelebration occasion={mine} name={user?.employee?.firstName ?? 'there'} />
              </View>
            ) : null
          }
          ListEmptyComponent={
            mine ? null : (
              <EmptyState
                title="Nothing coming up"
                message="Birthdays and work anniversaries in the next month will appear here."
                icon={<Ionicons name="gift-outline" size={24} color={colors.inkMuted} />}
              />
            )
          }
          renderSectionHeader={({ section }) => (
            <Text style={styles.sectionHeader}>{section.title}</Text>
          )}
          renderItem={({ item, index, section }) => (
            <Card
              padded={false}
              style={[
                styles.card,
                index === 0 && { marginTop: 0 },
                section.title === 'Today' && styles.cardToday,
              ]}>
              <View style={styles.cardInner}>
                <OccasionRow occasion={item} />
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
  list: { padding: spacing.lg, paddingBottom: 40 },
  sectionHeader: {
    fontFamily: fonts.extrabold,
    fontWeight: '800',
    fontSize: 10.5,
    color: colors.inkMuted,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  card: { marginBottom: spacing.sm },
  cardToday: { borderColor: colors.roseTint, backgroundColor: colors.surface },
  cardInner: { paddingHorizontal: spacing.lg, paddingVertical: 4 },
});
