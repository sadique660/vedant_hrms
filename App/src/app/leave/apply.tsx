import React from 'react';
import {
  View,
  StyleSheet,
  Pressable,
  Platform,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Text, TextInput } from '@/components/ui/text';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import dayjs from 'dayjs';

import { getLeaveTypes, applyLeave, previewLeave } from '@/services';
import { getErrorMessage } from '@/lib/api';
import { colors, radius, spacing, fonts } from '@/lib/theme';
import { formatDate } from '@/lib/format';
import { Button, Card } from '@/components/ui';
import { ScreenHeader } from '@/components/screen-header';
import { KeyboardAwareScrollView } from '@/components/keyboard-aware-scroll';

const DAY_PARTS = [
  { value: 'FULL_DAY', label: 'Full day' },
  { value: 'FIRST_HALF', label: 'First half' },
  { value: 'SECOND_HALF', label: 'Second half' },
];

export default function ApplyLeaveScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const types = useQuery({ queryKey: ['leave', 'types'], queryFn: getLeaveTypes });

  const [leaveTypeId, setLeaveTypeId] = React.useState<string>('');
  const [startDate, setStartDate] = React.useState(new Date());
  const [endDate, setEndDate] = React.useState(new Date());
  const [dayPart, setDayPart] = React.useState('FULL_DAY');
  const [reason, setReason] = React.useState('');
  const [contact, setContact] = React.useState('');
  const [picker, setPicker] = React.useState<'start' | 'end' | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!leaveTypeId && types.data?.length) setLeaveTypeId(types.data[0].id);
  }, [types.data, leaveTypeId]);

  const iso = (d: Date) => dayjs(d).format('YYYY-MM-DD');

  /**
   * The server works out how many days actually get deducted - week-offs and
   * holidays inside the range do not count. Asking it up front means the
   * employee sees the real cost before submitting, not after approval.
   */
  const preview = useQuery({
    queryKey: ['leave', 'preview', leaveTypeId, iso(startDate), iso(endDate), dayPart],
    queryFn: () =>
      previewLeave({
        leaveTypeId,
        startDate: iso(startDate),
        endDate: iso(endDate),
        dayPart,
      }),
    enabled: Boolean(leaveTypeId) && endDate >= startDate,
    retry: false,
  });

  const submit = useMutation({
    mutationFn: () =>
      applyLeave({
        leaveTypeId,
        startDate: iso(startDate),
        endDate: iso(endDate),
        dayPart,
        reason: reason.trim(),
        contactDuringLeave: contact.trim() || undefined,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['leave'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      Alert.alert('Request sent', 'Your leave request has been sent to HR for approval.', [
        { text: 'OK', onPress: () => router.back() },
      ]);
    },
    onError: (e) => setError(getErrorMessage(e)),
  });

  const onPick = (_event: unknown, date?: Date) => {
    const which = picker;
    if (Platform.OS === 'android') setPicker(null);
    if (!date || !which) return;

    if (which === 'start') {
      setStartDate(date);
      // Keep the range valid rather than letting it silently invert.
      if (endDate < date) setEndDate(date);
    } else {
      setEndDate(date < startDate ? startDate : date);
    }
  };

  const noTypes = (types.data ?? []).length === 0;
  const canSubmit = Boolean(leaveTypeId) && reason.trim().length >= 5 && !submit.isPending;

  /*
   * Why the button is dead, in the button's own words.
   *
   * This used to say "Reason must be at least 5 characters" no matter what was
   * wrong, so an employee with a perfectly good reason and no selectable leave
   * type was told to fix the one field that was already correct.
   */
  const blocker = noTypes
    ? 'No leave types are available to apply for. Ask HR to enable one.'
    : !leaveTypeId
      ? 'Choose a leave type.'
      : reason.trim().length < 5
        ? 'Reason must be at least 5 characters.'
        : null;
  const selectedType = types.data?.find((t) => t.id === leaveTypeId);

  return (
    <View style={styles.flex}>
      <ScreenHeader title="Apply for leave" />

      {types.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.brandStrong} />
        </View>
      ) : (
        <KeyboardAwareScrollView contentContainerStyle={styles.body}>
          <Text style={styles.label}>Leave type</Text>
          <View style={styles.chipWrap}>
            {(types.data ?? []).map((t) => {
              const active = t.id === leaveTypeId;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => setLeaveTypeId(t.id)}
                  style={[styles.chip, active && styles.chipActive]}>
                  <View style={[styles.dot, { backgroundColor: t.colorHex ?? colors.brandStrong }]} />
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{t.name}</Text>
                </Pressable>
              );
            })}
          </View>

          {noTypes ? (
            <View style={styles.warnBox}>
              <Ionicons name="alert-circle-outline" size={16} color={colors.warningInk} />
              <Text style={styles.warnText}>
                Leave is closed at the moment — no leave types are enabled. Contact HR if you
                need to apply.
              </Text>
            </View>
          ) : null}

          {selectedType && !selectedType.isPaid ? (
            <View style={styles.warnBox}>
              <Ionicons name="alert-circle-outline" size={16} color={colors.warningInk} />
              <Text style={styles.warnText}>
                This leave type is unpaid. Days taken will be deducted from your salary.
              </Text>
            </View>
          ) : null}

          <Text style={[styles.label, { marginTop: spacing.lg }]}>Dates</Text>
          <View style={styles.dateRow}>
            <Pressable style={styles.dateBtn} onPress={() => setPicker('start')}>
              <Ionicons name="calendar-outline" size={16} color={colors.inkMuted} />
              <View>
                <Text style={styles.dateLabel}>From</Text>
                <Text style={styles.dateValue}>{formatDate(startDate)}</Text>
              </View>
            </Pressable>
            <Pressable style={styles.dateBtn} onPress={() => setPicker('end')}>
              <Ionicons name="calendar-outline" size={16} color={colors.inkMuted} />
              <View>
                <Text style={styles.dateLabel}>To</Text>
                <Text style={styles.dateValue}>{formatDate(endDate)}</Text>
              </View>
            </Pressable>
          </View>

          {picker ? (
            <DateTimePicker
              value={picker === 'start' ? startDate : endDate}
              mode="date"
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              minimumDate={picker === 'end' ? startDate : undefined}
              onChange={onPick}
            />
          ) : null}

          {iso(startDate) === iso(endDate) ? (
            <>
              <Text style={[styles.label, { marginTop: spacing.lg }]}>Duration</Text>
              <View style={styles.chipWrap}>
                {DAY_PARTS.map((p) => {
                  const active = p.value === dayPart;
                  return (
                    <Pressable
                      key={p.value}
                      onPress={() => setDayPart(p.value)}
                      style={[styles.chip, active && styles.chipActive]}>
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{p.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : null}

          {preview.data ? (
            <Card style={styles.previewCard}>
              <Ionicons name="information-circle" size={18} color={colors.info} />
              <Text style={styles.previewText}>
                {preview.data.totalDays} day{Number(preview.data.totalDays) === 1 ? '' : 's'} will be
                deducted
                {preview.data.balanceAfter !== undefined
                  ? `, leaving ${preview.data.balanceAfter}.`
                  : '.'}
              </Text>
            </Card>
          ) : preview.isError ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={16} color={colors.criticalInk} />
              <Text style={styles.errorText}>{getErrorMessage(preview.error)}</Text>
            </View>
          ) : null}

          <Text style={[styles.label, { marginTop: spacing.lg }]}>Reason</Text>
          <TextInput
            style={styles.textArea}
            value={reason}
            onChangeText={setReason}
            placeholder="Tell your manager why you need this leave."
            placeholderTextColor={colors.inkMuted}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
          />

          <Text style={[styles.label, { marginTop: spacing.lg }]}>Contact while away (optional)</Text>
          <TextInput
            style={styles.input}
            value={contact}
            onChangeText={setContact}
            placeholder="Phone number"
            placeholderTextColor={colors.inkMuted}
            keyboardType="phone-pad"
          />

          {error ? (
            <View style={[styles.errorBox, { marginTop: spacing.lg }]}>
              <Ionicons name="alert-circle" size={16} color={colors.criticalInk} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <Button
            label="Send request"
            onPress={() => {
              setError(null);
              submit.mutate();
            }}
            loading={submit.isPending}
            disabled={!canSubmit}
            full
            style={{ marginTop: spacing.xl }}
          />
          {blocker ? <Text style={styles.hint}>{blocker}</Text> : null}

          <View style={{ height: 32 }} />
        </KeyboardAwareScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.plane },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  body: { padding: spacing.lg },
  label: { fontSize: 12, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink2, marginBottom: 9 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  chipActive: { borderColor: colors.brand, backgroundColor: colors.brandTint },
  chipText: { fontSize: 11.5, fontFamily: fonts.semibold, fontWeight: '600', color: colors.ink2 },
  chipTextActive: { color: colors.brandDeep, fontFamily: fonts.bold, fontWeight: '700' },
  dot: { width: 8, height: 8, borderRadius: 3 },
  dateRow: { flexDirection: 'row', gap: spacing.md },
  dateBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  dateLabel: { fontSize: 9.5, color: colors.inkMuted, fontFamily: fonts.bold, fontWeight: '700' },
  dateValue: { fontSize: 12, color: colors.ink, fontFamily: fonts.bold, fontWeight: '700', marginTop: 1 },
  textArea: {
    minHeight: 96,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    padding: spacing.md,
    fontFamily: fonts.regular, fontSize: 13,
    color: colors.ink,
  },
  input: {
    height: 48,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    fontFamily: fonts.regular, fontSize: 13,
    color: colors.ink,
  },
  previewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: spacing.lg,
    backgroundColor: colors.infoTint,
    borderColor: colors.infoTint,
  },
  previewText: { flex: 1, fontSize: 11.5, color: colors.ink2, fontFamily: fonts.semibold, fontWeight: '600', lineHeight: 17 },
  warnBox: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    backgroundColor: colors.warningTint,
    borderRadius: radius.md,
    padding: 11,
    marginTop: spacing.md,
  },
  warnText: { flex: 1, fontFamily: fonts.regular, fontSize: 11, color: colors.warningInk, lineHeight: 16 },
  errorBox: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    backgroundColor: colors.criticalTint,
    borderRadius: radius.md,
    padding: 11,
    marginTop: spacing.md,
  },
  errorText: { flex: 1, fontFamily: fonts.regular, fontSize: 11.5, color: colors.criticalInk, lineHeight: 17 },
  hint: { fontFamily: fonts.regular, fontSize: 10, color: colors.inkMuted, textAlign: 'center', marginTop: 8 },
});
