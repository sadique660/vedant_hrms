import React from 'react';
import { View, FlatList, StyleSheet, ActivityIndicator, RefreshControl, Pressable } from 'react-native';
import { Text } from '@/components/ui/text';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';

import { getMyPayslips } from '@/services';
import { colors, radius, spacing, featureTones, fonts } from '@/lib/theme';
import { formatCurrency, formatDate, humanize } from '@/lib/format';
import { Badge, Card, EmptyState, type BadgeTone } from '@/components/ui';
import { ScreenHeader } from '@/components/screen-header';

const STATUS_TONE: Record<string, BadgeTone> = {
  PAID: 'good',
  APPROVED: 'info',
  GENERATED: 'warning',
  DRAFT: 'neutral',
  CANCELLED: 'critical',
};

export default function PayslipsScreen() {
  const router = useRouter();
  const query = useQuery({ queryKey: ['payslips', 'mine'], queryFn: () => getMyPayslips({ limit: 24 }) });
  const rows = query.data?.items ?? [];

  return (
    <View style={styles.flex}>
      <ScreenHeader title="Payslips" subtitle="Your salary statements" />

      {query.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.brandStrong} />
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item, i) => item.id ?? String(i)}
          contentContainerStyle={styles.list}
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
              title="No payslips yet"
              message="Your payslip appears here once HR runs payroll for the month."
              icon={<Ionicons name="wallet-outline" size={24} color={colors.inkMuted} />}
            />
          }
          renderItem={({ item }) => (
            <Pressable onPress={() => router.push(`/payslip/${item.id}`)}>
              <Card style={styles.card} accent={featureTones.payroll.fg}>
                <View style={styles.top}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.month}>{item.monthLabel}</Text>
                    <Text style={styles.period}>
                      {item.payrollRun?.payDate
                        ? `Pay date ${formatDate(item.payrollRun.payDate)}`
                        : 'Pay date not set'}
                    </Text>
                  </View>
                  <Badge
                    label={humanize(item.payrollRun?.status)}
                    tone={STATUS_TONE[item.payrollRun?.status] ?? 'neutral'}
                  />
                </View>

                <View style={styles.amountRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.eyebrow}>NET PAY</Text>
                    <Text style={styles.net}>{formatCurrency(item.netPay)}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.inkMuted} />
                </View>

                <View style={styles.splitRow}>
                  <View style={styles.splitItem}>
                    <Text style={styles.splitLabel}>Gross</Text>
                    <Text style={styles.splitValue}>{formatCurrency(item.grossEarnings)}</Text>
                  </View>
                  <View style={styles.splitItem}>
                    <Text style={styles.splitLabel}>Deductions</Text>
                    <Text style={styles.splitValue}>{formatCurrency(item.totalDeductions)}</Text>
                  </View>
                  <View style={styles.splitItem}>
                    <Text style={styles.splitLabel}>Payable days</Text>
                    <Text style={styles.splitValue}>{Number(item.payableDays ?? 0)}</Text>
                  </View>
                </View>
              </Card>
            </Pressable>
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
  card: { gap: spacing.md },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  month: { fontSize: 14, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.ink },
  period: { fontSize: 10.5, color: colors.inkMuted, marginTop: 2, fontFamily: fonts.semibold, fontWeight: '600' },
  amountRow: { flexDirection: 'row', alignItems: 'center' },
  eyebrow: { fontSize: 9.5, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.inkMuted, letterSpacing: 1 },
  net: { fontSize: 22, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.ink, letterSpacing: -0.6, marginTop: 2 },
  splitRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: spacing.md,
  },
  splitItem: { flex: 1, gap: 2 },
  splitLabel: { fontSize: 9.5, color: colors.inkMuted, fontFamily: fonts.bold, fontWeight: '700' },
  splitValue: { fontSize: 12, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink },
});
