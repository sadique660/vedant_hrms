import React from 'react';
import { View, ScrollView, StyleSheet, ActivityIndicator, RefreshControl, Pressable, Alert } from 'react-native';
import { Text } from '@/components/ui/text';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';

import { getLeaveBalance, getLeaveAllowance, getMyLeave, cancelLeave } from '@/services';
import { getErrorMessage } from '@/lib/api';
import { colors, radius, spacing, featureTones, fonts } from '@/lib/theme';
import { formatDate, humanize } from '@/lib/format';
import { Badge, Card, EmptyState, SectionTitle, Button, type BadgeTone } from '@/components/ui';
import { ScreenHeader } from '@/components/screen-header';

const STATUS_TONE: Record<string, BadgeTone> = {
  PENDING: 'warning',
  APPROVED: 'good',
  REJECTED: 'critical',
  CANCELLED: 'neutral',
};

export default function LeaveScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const balances = useQuery({ queryKey: ['leave', 'balance'], queryFn: getLeaveBalance });
  const requests = useQuery({ queryKey: ['leave', 'mine'], queryFn: () => getMyLeave({ limit: 30 }) });
  const allowance = useQuery({ queryKey: ['leave', 'allowance'], queryFn: getLeaveAllowance });

  const cancel = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => cancelLeave(id, reason),
    onSuccess: () => {
      Alert.alert('Cancelled', 'Your leave request has been withdrawn.');
      void queryClient.invalidateQueries({ queryKey: ['leave'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e) => Alert.alert('Could not cancel', getErrorMessage(e)),
  });

  const confirmCancel = (id: string) => {
    Alert.alert('Withdraw request', 'This leave request will be cancelled.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Withdraw',
        style: 'destructive',
        onPress: () => cancel.mutate({ id, reason: 'Withdrawn from the mobile app' }),
      },
    ]);
  };

  const rows = balances.data ?? [];
  const items = requests.data?.items ?? [];
  const loading = balances.isLoading || requests.isLoading;

  return (
    <View style={styles.flex}>
      <ScreenHeader title="Leave" subtitle="Balances and requests" />

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.brandStrong} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.body}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={balances.isRefetching || requests.isRefetching || allowance.isRefetching}
              onRefresh={() => {
                void balances.refetch();
                void requests.refetch();
                void allowance.refetch();
              }}
              tintColor={colors.brandStrong}
            />
          }>
          <Button
            label="Apply for leave"
            onPress={() => router.push('/leave/apply')}
            icon={<Ionicons name="add" size={19} color="#FFFFFF" />}
            full
          />

          {/*
            The paid allowance, given the whole top of the screen.

            It is the only number that decides whether a day off costs the
            employee money, so it leads. The per-type yearly limits below are a
            secondary constraint and are hidden entirely when there are none,
            rather than showing an empty card that reads like a fault.
          */}
          {allowance.data && allowance.data.perMonth > 0 ? (
            <Card style={styles.paidCard} accent={colors.brandStrong}>
              <Text style={styles.paidLabel}>PAID LEAVE</Text>

              <View style={styles.paidFigure}>
                <Text style={styles.paidNumber}>{allowance.data.available}</Text>
                <Text style={styles.paidUnit}>
                  {allowance.data.available === 1 ? 'day available' : 'days available'}
                </Text>
              </View>

              <View style={styles.track}>
                <View
                  style={[
                    styles.trackFill,
                    {
                      width: `${
                        allowance.data.accrued > 0
                          ? Math.max(0, Math.min(1, allowance.data.available / allowance.data.accrued)) * 100
                          : 0
                      }%`,
                      backgroundColor: colors.brandStrong,
                    },
                  ]}
                />
              </View>

              {/*
                Where the number came from, in a sentence. An employee who sees
                2 when the policy says one a month otherwise assumes it is wrong.
              */}
              <Text style={styles.paidExplain}>
                You earn {allowance.data.perMonth}{' '}
                {allowance.data.perMonth === 1 ? 'paid day' : 'paid days'} each month.
                {allowance.data.carriedForward > 0
                  ? ` That includes ${allowance.data.carriedForward} carried over from earlier months.`
                  : ' Days you do not use carry over to the next month.'}
              </Text>

              {allowance.data.available === 0 ? (
                <View style={styles.paidWarn}>
                  <Ionicons name="information-circle-outline" size={15} color={colors.warningInk} />
                  <Text style={styles.paidWarnText}>
                    You have used your paid leave. Any further leave will be unpaid.
                  </Text>
                </View>
              ) : null}

              <Text style={styles.paidFootnote}>
                Unused days expire on {formatDate(allowance.data.cycleEnd)}.
              </Text>
            </Card>
          ) : null}

          {rows.length > 0 ? (
            <>
              <SectionTitle title="Limits by leave type" style={{ marginTop: spacing.xl }} />
              <Text style={styles.sectionNote}>
                How many days of each type you may request in a year. Whether those days are
                paid is decided by your paid leave above.
              </Text>
              {rows.map((b, i) => {
                const allocated = Number(b.allocated ?? 0);
                const available = Number(b.available ?? 0);
                const pct = allocated > 0 ? Math.max(0, Math.min(1, available / allocated)) : 0;
                const tint = b.leaveType?.colorHex ?? colors.brandStrong;
                return (
                  <Card key={b.leaveType?.id ?? i} style={styles.balanceCard} accent={tint}>
                    <View style={styles.balanceTop}>
                      <View style={[styles.dot, { backgroundColor: tint }]} />
                      <Text style={styles.balanceName}>{b.leaveType?.name}</Text>
                      {!b.leaveType?.isPaid ? <Badge label="Unpaid" tone="warning" /> : null}
                      <View style={{ flex: 1 }} />
                      <Text style={styles.balanceBig}>{available}</Text>
                    </View>

                    <View style={styles.track}>
                      <View style={[styles.trackFill, { width: `${pct * 100}%`, backgroundColor: tint }]} />
                    </View>

                    <Text style={styles.balanceMeta}>
                      {available} of {allocated} left this year
                      {Number(b.pending) > 0 ? ` · ${b.pending} awaiting approval` : ''}
                    </Text>
                  </Card>
                );
              })}
            </>
          ) : null}

          <SectionTitle title="Your requests" style={{ marginTop: spacing.xl }} />
          {items.length === 0 ? (
            <EmptyState
              title="You have not applied for leave"
              message="Tap Apply for leave above. Once you do, you can track whether it has been approved here."
              icon={<Ionicons name="airplane-outline" size={24} color={colors.inkMuted} />}
            />
          ) : (
            items.map((r) => (
              <Card key={r.id} style={styles.requestCard} accent={r.leaveType?.colorHex ?? featureTones.leave.fg}>
                <View style={styles.requestTop}>
                  <View style={[styles.dot, { backgroundColor: r.leaveType?.colorHex ?? colors.brandStrong }]} />
                  <Text style={styles.requestType}>{r.leaveType?.name}</Text>
                  <View style={{ flex: 1 }} />
                  <Badge label={humanize(r.status)} tone={STATUS_TONE[r.status] ?? 'neutral'} />
                </View>

                <Text style={styles.requestDates}>
                  {formatDate(r.startDate)}
                  {r.startDate !== r.endDate ? ` to ${formatDate(r.endDate)}` : ''}
                  {'  ·  '}
                  {Number(r.totalDays)} day{Number(r.totalDays) === 1 ? '' : 's'}
                </Text>

                <Text style={styles.requestReason} numberOfLines={3}>
                  {r.reason}
                </Text>

                {r.reviewNote ? (
                  <View style={styles.noteBox}>
                    <Text style={styles.noteText}>HR: {r.reviewNote}</Text>
                  </View>
                ) : null}

                {r.status === 'PENDING' ? (
                  <Pressable onPress={() => confirmCancel(r.id)} style={styles.withdraw}>
                    <Ionicons name="close-circle-outline" size={15} color={colors.criticalInk} />
                    <Text style={styles.withdrawText}>Withdraw request</Text>
                  </Pressable>
                ) : null}
              </Card>
            ))
          )}

          <View style={{ height: 24 }} />
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.plane },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  body: { padding: spacing.lg },
  muted: { fontFamily: fonts.regular, fontSize: 12, color: colors.inkMuted },

  /* The paid-leave card leads the screen, so it is given room to breathe. */
  paidCard: { marginTop: spacing.xl, marginBottom: spacing.sm, gap: 10 },
  paidLabel: {
    fontSize: 10,
    letterSpacing: 1.2,
    fontFamily: fonts.bold,
    fontWeight: '700',
    color: colors.inkMuted,
  },
  paidFigure: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  paidNumber: {
    fontSize: 40,
    lineHeight: 44,
    fontFamily: fonts.extrabold,
    fontWeight: '800',
    color: colors.brandStrong,
  },
  paidUnit: { fontSize: 13, fontFamily: fonts.semibold, fontWeight: '600', color: colors.ink2 },
  paidExplain: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, color: colors.ink2 },
  paidWarn: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: colors.warningTint,
    borderRadius: radius.sm,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  paidWarnText: {
    flex: 1,
    fontFamily: fonts.semibold,
    fontWeight: '600',
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.warningInk,
  },
  paidFootnote: { fontSize: 10.5, color: colors.inkMuted, fontFamily: fonts.regular },

  sectionNote: {
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 17,
    color: colors.inkMuted,
    marginBottom: spacing.sm,
  },

  balanceCard: { marginBottom: spacing.sm, gap: 9 },
  balanceTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 9, height: 9, borderRadius: 3 },
  balanceName: { fontSize: 13, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink },
  balanceBig: { fontSize: 18, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.ink },
  track: { height: 7, borderRadius: 4, backgroundColor: colors.surface3, overflow: 'hidden' },
  trackFill: { height: '100%', borderRadius: 4 },
  balanceMeta: { fontSize: 10.5, color: colors.inkMuted, fontFamily: fonts.semibold, fontWeight: '600' },

  requestCard: { marginBottom: spacing.sm, gap: 7 },
  requestTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  requestType: { fontSize: 13, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink },
  requestDates: { fontSize: 11.5, color: colors.ink2, fontFamily: fonts.semibold, fontWeight: '600' },
  requestReason: { fontFamily: fonts.regular, fontSize: 11.5, color: colors.ink2, lineHeight: 17 },
  noteBox: { backgroundColor: colors.surface2, borderRadius: radius.sm, padding: 9 },
  noteText: { fontFamily: fonts.regular, fontSize: 11, color: colors.ink2, lineHeight: 16 },
  withdraw: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    marginTop: 2,
  },
  withdrawText: { fontSize: 11.5, fontFamily: fonts.bold, fontWeight: '700', color: colors.criticalInk },
});
