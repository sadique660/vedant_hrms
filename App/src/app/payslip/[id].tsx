import React from 'react';
import { View, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { Text } from '@/components/ui/text';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';

import { getPayslip } from '@/services';
import { getErrorMessage } from '@/lib/api';
import { colors, radius, spacing, fonts } from '@/lib/theme';
import { formatCurrency, formatDate, humanize } from '@/lib/format';
import { Badge, Card, EmptyState, SectionTitle } from '@/components/ui';
import { ScreenHeader } from '@/components/screen-header';

export default function PayslipDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery({
    queryKey: ['payslip', id],
    queryFn: () => getPayslip(id),
    enabled: Boolean(id),
    retry: false,
  });

  const slip = query.data;

  const earnings = (slip?.items ?? []).filter((i: any) => i.type === 'EARNING');
  const deductions = (slip?.items ?? []).filter((i: any) => i.type === 'DEDUCTION');

  /**
   * The total is the sum of the lines actually printed above it.
   *
   * Showing the stored `grossEarnings` here would be wrong whenever a component
   * is not itemised - the column would not add up, and a payslip that does not
   * add up is the fastest way to lose an employee's trust in payroll.
   */
  const earningsTotal = earnings.reduce((sum: number, i: any) => sum + Number(i.amount), 0);
  const deductionsTotal = deductions.reduce((sum: number, i: any) => sum + Number(i.amount), 0);

  return (
    <View style={styles.flex}>
      <ScreenHeader title={slip?.monthLabel ?? 'Payslip'} subtitle="Salary statement" />

      {query.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.brandStrong} />
        </View>
      ) : query.isError ? (
        <EmptyState
          title="Payslip unavailable"
          message={getErrorMessage(query.error)}
          icon={<Ionicons name="lock-closed-outline" size={24} color={colors.inkMuted} />}
        />
      ) : slip ? (
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          {/* Net pay hero */}
          <View style={styles.hero}>
            <Text style={styles.heroEyebrow}>NET PAY</Text>
            <Text style={styles.heroAmount}>{formatCurrency(slip.netPay)}</Text>
            <View style={styles.heroMeta}>
              <Badge label={humanize(slip.payrollRun?.status)} tone="good" />
              {slip.payrollRun?.payDate ? (
                <Text style={styles.heroDate}>Paid {formatDate(slip.payrollRun.payDate)}</Text>
              ) : null}
            </View>
          </View>

          {/* Attendance inputs */}
          <SectionTitle title="Days" style={{ marginTop: spacing.xl }} />
          <Card>
            <View style={styles.dayGrid}>
              {[
                ['Payable', slip.payableDays],
                ['Present', slip.presentDays],
                ['Paid leave', slip.paidLeaveDays],
                ['Unpaid leave', slip.unpaidLeaveDays],
                ['Absent', slip.absentDays],
                ['Week off', slip.weekOffDays],
              ].map(([label, value]) => (
                <View key={String(label)} style={styles.dayItem}>
                  <Text style={styles.dayValue}>{Number(value ?? 0)}</Text>
                  <Text style={styles.dayLabel}>{label}</Text>
                </View>
              ))}
            </View>
          </Card>

          {/* Earnings */}
          <SectionTitle title="Earnings" style={{ marginTop: spacing.xl }} />
          <Card padded={false} style={styles.tableCard}>
            {earnings.map((item: any, i: number) => (
              <View key={item.id ?? i} style={[styles.line, i > 0 && styles.lineDivider]}>
                <Text style={styles.lineName}>{item.name}</Text>
                <Text style={styles.lineAmount}>{formatCurrency(item.amount)}</Text>
              </View>
            ))}
            <View style={[styles.line, styles.totalLine]}>
              <Text style={styles.totalName}>Total earnings</Text>
              <Text style={styles.totalAmount}>{formatCurrency(earningsTotal)}</Text>
            </View>
          </Card>

          {/* Deductions */}
          <SectionTitle title="Deductions" style={{ marginTop: spacing.xl }} />
          <Card padded={false} style={styles.tableCard}>
            {deductions.length === 0 ? (
              <View style={styles.line}>
                <Text style={styles.lineName}>No deductions this month</Text>
              </View>
            ) : (
              deductions.map((item: any, i: number) => (
                <View key={item.id ?? i} style={[styles.line, i > 0 && styles.lineDivider]}>
                  <Text style={styles.lineName}>{item.name}</Text>
                  <Text style={[styles.lineAmount, { color: colors.criticalInk }]}>
                    -{formatCurrency(item.amount)}
                  </Text>
                </View>
              ))
            )}
            <View style={[styles.line, styles.totalLine]}>
              <Text style={styles.totalName}>Total deductions</Text>
              <Text style={[styles.totalAmount, { color: colors.criticalInk }]}>
                -{formatCurrency(deductionsTotal)}
              </Text>
            </View>
          </Card>

          {/* Net */}
          <Card style={styles.netCard}>
            <Text style={styles.netLabel}>Net pay</Text>
            <Text style={styles.netValue}>{formatCurrency(slip.netPay)}</Text>
          </Card>

          <Text style={styles.footnote}>
            This is a computer-generated statement. Contact HR if anything looks wrong.
          </Text>
          <View style={{ height: 28 }} />
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.plane },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  body: { padding: spacing.lg },

  hero: {
    backgroundColor: colors.brandDeep,
    borderRadius: radius.lg,
    padding: spacing.xl,
    gap: 4,
  },
  heroEyebrow: { fontSize: 9.5, fontFamily: fonts.extrabold, fontWeight: '800', color: 'rgba(255,255,255,0.6)', letterSpacing: 1.2 },
  heroAmount: { fontSize: 31, fontFamily: fonts.extrabold, fontWeight: '800', color: '#FFFFFF', letterSpacing: -1 },
  heroMeta: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  heroDate: { fontSize: 11, color: 'rgba(255,255,255,0.7)', fontFamily: fonts.semibold, fontWeight: '600' },

  dayGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayItem: { width: '33.33%', paddingVertical: 8, gap: 1 },
  dayValue: { fontSize: 16, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.ink },
  dayLabel: { fontSize: 9.5, color: colors.inkMuted, fontFamily: fonts.bold, fontWeight: '700' },

  tableCard: { paddingVertical: 2 },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    paddingHorizontal: spacing.lg,
    gap: 12,
  },
  lineDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  lineName: { flex: 1, fontSize: 12.5, color: colors.ink2, fontFamily: fonts.semibold, fontWeight: '600' },
  lineAmount: { fontSize: 12.5, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink },
  totalLine: { borderTopWidth: 1, borderTopColor: colors.lineStrong, backgroundColor: colors.surface2 },
  totalName: { flex: 1, fontSize: 12.5, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.ink },
  totalAmount: { fontSize: 13.5, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.ink },

  netCard: {
    marginTop: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.brandTint,
    borderColor: colors.brandTintStrong,
  },
  netLabel: { fontSize: 14, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.brandDeep },
  netValue: { fontSize: 19, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.brandDeep, letterSpacing: -0.5 },

  footnote: {
    fontFamily: fonts.regular, fontSize: 10,
    color: colors.inkMuted,
    textAlign: 'center',
    marginTop: spacing.lg,
    lineHeight: 15,
  },
});
