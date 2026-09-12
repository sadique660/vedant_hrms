import React from 'react';
import {
  View,
  Animated,
  Image,
  StyleSheet,
  Pressable,
  RefreshControl,
  useWindowDimensions,
} from 'react-native';
import { Text, MAX_FONT_SCALE } from '@/components/ui/text';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/store/auth';
import { getMyDashboard, getToday } from '@/services';
import { resolveMediaUrl } from '@/lib/api';
import { colors, radius, spacing, shadow, featureTones, fonts } from '@/lib/theme';
import {
  formatCurrency,
  formatDateShort,
  formatDuration,
  formatTime,
  getInitials,
  greeting,
  humanize,
} from '@/lib/format';
import { Card, SectionTitle, Badge, withAlpha, type BadgeTone } from '@/components/ui';
import { Confetti } from '@/components/confetti';
import { TrackingStatus } from '@/components/tracking-status';
import { OccasionRow, OwnCelebration, isToday } from '@/components/celebrations';
import type { Occasion } from '@/lib/types';

/** Scroll distance over which the header shrinks to its compact height. */
const COLLAPSE_DISTANCE = 90;

/** Quick-access grid geometry. Three tiles a row, edge to edge. */
const GRID_COLUMNS = 3;
const GRID_GAP = spacing.md;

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

const QUICK_LINKS: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  href: string;
  bg: string;
  fg: string;
}[] = [
  { label: 'Attendance', icon: 'calendar', href: '/attendance', bg: featureTones.attendance.tint, fg: featureTones.attendance.fg },
  { label: 'Leave', icon: 'airplane', href: '/leave', bg: featureTones.leave.tint, fg: featureTones.leave.fg },
  { label: 'Payslips', icon: 'wallet', href: '/payslips', bg: featureTones.payroll.tint, fg: featureTones.payroll.fg },
  { label: 'Holidays', icon: 'sunny', href: '/holidays', bg: featureTones.holidays.tint, fg: featureTones.holidays.fg },
  { label: 'Notices', icon: 'megaphone', href: '/notices', bg: featureTones.notices.tint, fg: featureTones.notices.fg },
  { label: 'Celebrations', icon: 'gift', href: '/celebrations', bg: colors.roseTint, fg: colors.rose },
];

export default function DashboardScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const user = useAuth((s) => s.user);
  const { width: screenWidth } = useWindowDimensions();

  /**
   * The tile width, measured rather than guessed.
   *
   * This grid used to size its tiles at 30.9% each. Three of those plus the two
   * 12dp gaps between them came to a hair over 100% of the row, so flex-wrap
   * pushed the third tile onto the next line and left the right third of every
   * row empty. Deriving the width from the actual screen leaves no rounding to
   * overflow on, at any screen size.
   */
  const tileWidth = Math.floor(
    (screenWidth - spacing.lg * 2 - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS,
  );

  const dashboard = useQuery({ queryKey: ['dashboard', 'me'], queryFn: getMyDashboard });
  const today = useQuery({ queryKey: ['attendance', 'today'], queryFn: getToday });

  /**
   * Scroll position drives the header collapse.
   *
   * One Animated.Value feeds every animated property here, and the driver stays
   * off the native thread because padding and width are layout properties that
   * the native driver cannot touch. Mixing drivers on a single value throws at
   * runtime, so it is all or nothing - and a header this small is cheap enough
   * to lay out on the JS thread.
   */
  const scrollY = React.useRef(new Animated.Value(0)).current;

  const clamp = { inputRange: [0, COLLAPSE_DISTANCE], extrapolate: 'clamp' as const };
  const headerPadding = scrollY.interpolate({ ...clamp, outputRange: [spacing.xxl + 10, 14] });
  const avatarSize = scrollY.interpolate({ ...clamp, outputRange: [42, 32] });
  const subGreetingOpacity = scrollY.interpolate({
    inputRange: [0, COLLAPSE_DISTANCE * 0.6],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });
  const subGreetingHeight = scrollY.interpolate({ ...clamp, outputRange: [20, 0] });
  const greetingSize = scrollY.interpolate({ ...clamp, outputRange: [16, 14] });

  const refreshing = dashboard.isRefetching || today.isRefetching;
  const onRefresh = () => {
    void dashboard.refetch();
    void today.refetch();
  };

  const name = user?.employee?.firstName ?? user?.email?.split('@')[0] ?? 'there';

  // Uploads are stored site-relative, so they are resolved against the API
  // origin rather than used raw - a bare "/uploads/..." renders nothing.
  const photoUrl = resolveMediaUrl(user?.employee?.photoUrl);
  const t = today.data;
  const punch = t?.attendance ?? null;
  const checkedIn = Boolean(punch?.checkInAt);
  const checkedOut = Boolean(punch?.checkOutAt);

  const balances = (dashboard.data?.leaveBalances ?? []) as any[];
  const holidays = (dashboard.data?.holidays ?? []) as any[];
  /*
   * The tile counts every holiday still to come; the list below is a preview.
   * Taking the count from the preview made the tile say "how many fit on the
   * card", which stuck at the server's cap and disagreed with the calendar.
   */
  const upcomingHolidayCount =
    (dashboard.data as any)?.upcomingHolidayCount ?? holidays.length;
  const notices = (dashboard.data?.notices ?? []) as any[];
  const occasions = (dashboard.data?.occasions ?? []) as Occasion[];

  /**
   * Someone's day today, and whether it is the viewer's own.
   *
   * Own first: seeing "Happy birthday" addressed to you matters more than a
   * list that happens to include you, and being in both places at once reads
   * as a bug.
   */
  const todaysOccasions = occasions.filter(isToday);
  const myOccasion = todaysOccasions.find((o) => o.id === user?.employee?.id);
  const othersToday = todaysOccasions.filter((o) => o.id !== user?.employee?.id);
  const upcoming = occasions
    .filter((o) => !isToday(o) && o.id !== user?.employee?.id)
    .slice(0, 3);
  const payslip = dashboard.data?.payslip as any;

  /*
   * The paid balance, not the sum of the yearly quotas.
   *
   * Those quotas say how much of each type may be requested; this says how much
   * can be taken without losing pay, which is the question someone opening the
   * app is actually asking. Falls back to the sum only if an older server has
   * not sent the figure yet.
   */
  const paidLeave = dashboard.data?.paidLeave;
  const totalAvailable =
    paidLeave?.available ?? balances.reduce((sum, b) => sum + Number(b.available ?? 0), 0);
  const pendingLeaves = Number(dashboard.data?.pendingLeaveRequests ?? 0);

  return (
    <View style={styles.flex}>
      {/* Brand header band, same idea as the reference chrome */}
      <Animated.View
        style={[styles.header, { paddingTop: insets.top + 12, paddingBottom: headerPadding }]}>
        <View style={styles.headerGlow} />
        <View style={styles.headerGlowTwo} />
        <View style={styles.headerRow}>
          <Pressable style={styles.userRow} onPress={() => router.push('/profile')}>
            {/*
              The employee's own photo when there is one, initials otherwise.
              A missing photo is the common case - HR fills them in later - so
              the fallback has to look deliberate rather than broken.
            */}
            <Animated.View
              style={[
                styles.avatar,
                { width: avatarSize, height: avatarSize, borderRadius: avatarSize },
              ]}>
              {photoUrl ? (
                <Image source={{ uri: photoUrl }} style={styles.avatarImage} />
              ) : (
                <Text style={styles.avatarText}>
                  {getInitials(user?.employee?.fullName ?? user?.email)}
                </Text>
              )}
            </Animated.View>

            <View style={{ flex: 1 }}>
              {/*
                Both lines are pinned to one line and capped at the same font
                ceiling as the rest of the app. Left to grow, a long name wrapped
                the greeting onto a second line and pushed the job title into the
                fixed-height box below it, where the header's collapse animation
                clipped it in half.
              */}
              <Animated.Text
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={[styles.greeting, { fontSize: greetingSize }]}>
                {greeting()}, {name}
              </Animated.Text>
              <Animated.Text
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={[
                  styles.subGreeting,
                  { opacity: subGreetingOpacity, height: subGreetingHeight },
                ]}>
                {user?.employee?.designation?.title ?? humanize(user?.role)}
                {user?.employee?.department ? ` · ${user.employee.department.name}` : ''}
              </Animated.Text>
            </View>
          </Pressable>

          <Pressable style={styles.bell} onPress={() => router.push('/notices')} hitSlop={8}>
            <Ionicons name="notifications" size={20} color="#FFFFFF" />
            {notices.some((n) => !n.isRead) ? <View style={styles.bellDot} /> : null}
          </Pressable>
        </View>
      </Animated.View>

      {/*
        Confetti sits above the scroll view, not inside it, so it falls across
        the whole screen instead of scrolling away with the card.
      */}
      {todaysOccasions.length > 0 ? <Confetti height={460} /> : null}

      <Animated.ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: false,
        })}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brandStrong} />
        }>
        {/* --- Today's attendance ------------------------------------------ */}
        <Card style={styles.todayCard} elevated>
          <View style={styles.todayTop}>
            <View style={{ flex: 1 }}>
              <Text style={styles.eyebrow}>TODAY</Text>
              <Text style={styles.bigClock}>{formatDuration(t?.workedMinutes)}</Text>
              <View style={styles.punchRow}>
                <View style={styles.punchItem}>
                  <Ionicons name="log-in-outline" size={13} color={colors.inkMuted} />
                  <Text style={styles.punchText}>In {formatTime(punch?.checkInAt)}</Text>
                </View>
                <View style={styles.punchItem}>
                  <Ionicons name="log-out-outline" size={13} color={colors.inkMuted} />
                  <Text style={styles.punchText}>Out {formatTime(punch?.checkOutAt)}</Text>
                </View>
              </View>
            </View>

            {punch?.status ? (
              <Badge label={humanize(punch.status)} tone={STATUS_TONE[punch.status] ?? 'neutral'} />
            ) : null}
          </View>

          {t?.office ? (
            <View style={styles.shiftRow}>
              <Ionicons name="time-outline" size={13} color={colors.inkMuted} />
              <Text style={styles.shiftText}>
                Shift {t.office.shiftStart} to {t.office.shiftEnd}
              </Text>
              <Text style={styles.shiftDivider}>|</Text>
              <Ionicons name="business-outline" size={13} color={colors.inkMuted} />
              <Text style={styles.shiftText} numberOfLines={1}>
                {t.office.name}
              </Text>
            </View>
          ) : null}

          <Pressable
            onPress={() => router.push('/check-in')}
            disabled={checkedOut}
            style={({ pressed }) => [
              styles.punchButton,
              checkedOut && styles.punchButtonDone,
              !checkedOut && checkedIn && styles.punchButtonOut,
              pressed && !checkedOut && { opacity: 0.9 },
            ]}>
            <Ionicons
              name={checkedOut ? 'checkmark-done' : checkedIn ? 'log-out-outline' : 'finger-print'}
              size={19}
              color={checkedOut ? colors.ink2 : '#FFFFFF'}
            />
            <Text style={[styles.punchButtonText, checkedOut && { color: colors.ink2 }]}>
              {checkedOut ? 'Day complete' : checkedIn ? 'Check out' : 'Check in'}
            </Text>
          </Pressable>
        </Card>

        {/* --- Celebrations -------------------------------------------------- */}
        {myOccasion ? (
          <View style={styles.sectionSpacing}>
            <OwnCelebration occasion={myOccasion} name={name} />
          </View>
        ) : null}

        {othersToday.length > 0 || upcoming.length > 0 ? (
          <>
            <SectionTitle
              title={othersToday.length > 0 ? 'Celebrating today' : 'Coming up'}
              action="All"
              onAction={() => router.push('/celebrations')}
              style={styles.sectionSpacing}
            />
            <Card accent={colors.rose}>
              {[...othersToday, ...upcoming].map((occasion, index) => (
                <View
                  key={`${occasion.id}-${occasion.occasion}`}
                  style={index > 0 ? styles.occasionDivider : undefined}>
                  <OccasionRow occasion={occasion} />
                </View>
              ))}
            </Card>
          </>
        ) : null}

        {/*
          Location sharing, for the people it applies to.

          High on the screen rather than buried, because every fix for a broken
          tracker is on this phone - a permission, a battery setting, the clock
          - and the employee holding it is the only person who can apply one.
          It renders nothing at all for office and remote staff.
        */}
        <View style={styles.sectionSpacing}>
          <TrackingStatus />
        </View>

        {/* --- Quick access ------------------------------------------------- */}
        <SectionTitle title="Quick access" style={styles.sectionSpacing} />
        <View style={styles.grid}>
          {QUICK_LINKS.map((link) => (
            <Pressable
              key={link.href}
              onPress={() => router.push(link.href as never)}
              style={({ pressed }) => [
                styles.gridItem,
                { width: tileWidth },
                pressed && { opacity: 0.7 },
              ]}>
              <View
                style={[
                  styles.gridIcon,
                  styles.gridIconRing,
                  { backgroundColor: link.bg, borderColor: withAlpha(link.fg, 0.25) },
                ]}>
                <Ionicons name={link.icon} size={21} color={link.fg} />
              </View>
              <Text style={styles.gridLabel}>{link.label}</Text>
            </Pressable>
          ))}
        </View>

        {/* --- Overview ----------------------------------------------------- */}
        <SectionTitle title="Overview" style={styles.sectionSpacing} />
        <View style={styles.overviewRow}>
          {(
            [
              { value: totalAvailable, label: 'Leave available', tone: featureTones.leave },
              { value: pendingLeaves, label: 'Pending requests', tone: featureTones.payroll },
              { value: upcomingHolidayCount, label: 'Upcoming holidays', tone: featureTones.holidays },
            ] as const
          ).map((tile) => (
            <View
              key={tile.label}
              style={[
                styles.overviewTile,
                { backgroundColor: tile.tone.tint, borderColor: withAlpha(tile.tone.fg, 0.22) },
              ]}>
              <Text style={[styles.overviewValue, { color: tile.tone.fg }]}>{tile.value}</Text>
              <Text style={[styles.overviewLabel, { color: tile.tone.fg }]}>{tile.label}</Text>
            </View>
          ))}
        </View>

        {/* --- Leave balance ------------------------------------------------ */}
        {balances.length > 0 ? (
          <>
            <SectionTitle
              title="Leave balance"
              action="Apply"
              onAction={() => router.push('/leave/apply')}
              style={styles.sectionSpacing}
            />
            <Card accent={featureTones.leave.fg}>
              {balances.slice(0, 5).map((b, i) => (
                <View key={b.id ?? i} style={[styles.balanceRow, i > 0 && styles.divider]}>
                  <View style={[styles.dot, { backgroundColor: b.leaveType?.colorHex ?? colors.inkMuted }]} />
                  <Text style={styles.balanceName} numberOfLines={1}>
                    {b.leaveType?.name}
                  </Text>
                  <Text style={styles.balanceValue}>{b.available}</Text>
                </View>
              ))}
            </Card>
          </>
        ) : null}

        {/* --- Latest payslip ----------------------------------------------- */}
        {payslip ? (
          <>
            <SectionTitle
              title="Latest payslip"
              action="All"
              onAction={() => router.push('/payslips')}
              style={styles.sectionSpacing}
            />
            <Pressable onPress={() => router.push(`/payslip/${payslip.id}`)}>
              <Card style={styles.payCard} accent={featureTones.payroll.fg}>
                <View style={styles.payTop}>
                  <View>
                    <Text style={styles.eyebrow}>NET PAY</Text>
                    <Text style={styles.payAmount}>{formatCurrency(payslip.netPay)}</Text>
                    <Text style={styles.payPeriod}>
                      {formatDateShort(payslip.periodStart)} to {formatDateShort(payslip.periodEnd)}
                    </Text>
                  </View>
                  <Badge label={humanize(payslip.status)} tone="good" />
                </View>
                <View style={styles.paySplit}>
                  <View style={styles.paySplitItem}>
                    <Text style={styles.paySplitLabel}>Gross</Text>
                    <Text style={styles.paySplitValue}>{formatCurrency(payslip.grossEarnings)}</Text>
                  </View>
                  <View style={styles.paySplitItem}>
                    <Text style={styles.paySplitLabel}>Deductions</Text>
                    <Text style={styles.paySplitValue}>{formatCurrency(payslip.totalDeductions)}</Text>
                  </View>
                </View>
              </Card>
            </Pressable>
          </>
        ) : null}

        {/* --- Upcoming holidays -------------------------------------------- */}
        {holidays.length > 0 ? (
          <>
            <SectionTitle
              title="Upcoming holidays"
              action="All"
              onAction={() => router.push('/holidays')}
              style={styles.sectionSpacing}
            />
            <Card accent={featureTones.holidays.fg} padded={false} style={{ paddingVertical: 4 }}>
              {holidays.map((h, i) => (
                <View key={h.id ?? i} style={styles.holidayRow}>
                  <View style={styles.holidayDate}>
                    <Text style={styles.holidayDay}>{formatDateShort(h.date).split(' ')[0]}</Text>
                    <Text style={styles.holidayMonth}>{formatDateShort(h.date).split(' ')[1]}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.holidayName} numberOfLines={1}>
                      {h.name}
                    </Text>
                    <Text style={styles.holidayMeta}>{humanize(h.type)}</Text>
                  </View>
                </View>
              ))}
            </Card>
          </>
        ) : null}

        {/* --- Notices ------------------------------------------------------- */}
        {notices.length > 0 ? (
          <>
            <SectionTitle
              title="Notice board"
              action="All"
              onAction={() => router.push('/notices')}
              style={styles.sectionSpacing}
            />
            {notices.slice(0, 3).map((n, i) => (
              <Pressable key={n.id ?? i} onPress={() => router.push('/notices')}>
                <Card accent={featureTones.notices.fg} style={{ marginBottom: spacing.sm }}>
                  <View style={styles.noticeTop}>
                    <Text style={styles.noticeTitle} numberOfLines={2}>
                      {n.title}
                    </Text>
                    {n.priority === 'URGENT' || n.priority === 'HIGH' ? (
                      <Badge label={humanize(n.priority)} tone="critical" />
                    ) : null}
                  </View>
                  {n.summary || n.content ? (
                    <Text style={styles.noticeBody} numberOfLines={2}>
                      {n.summary ?? n.content}
                    </Text>
                  ) : null}
                </Card>
              </Pressable>
            ))}
          </>
        ) : null}

      </Animated.ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.plane },
  header: {
    backgroundColor: colors.brandDeep,
    paddingHorizontal: spacing.lg,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    overflow: 'hidden',
    /*
     * The band paints above the list, so cards slide underneath it.
     *
     * It used to be the other way round, to let the today card poke up into
     * the blue - but paint order is not selective, so every other card and
     * section heading rode over the band as well, and scrolling drew "Quick
     * access" straight across the greeting. Android orders by elevation rather
     * than zIndex, so both are set.
     */
    zIndex: 10,
    elevation: 8,
  },
  headerGlow: {
    position: 'absolute',
    top: -230,
    right: -150,
    width: 420,
    height: 420,
    borderRadius: 210,
    backgroundColor: 'rgba(255,255,255,0.055)',
  },
  headerGlowTwo: {
    position: 'absolute',
    bottom: -170,
    left: -120,
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  userRow: { flexDirection: 'row', alignItems: 'center', gap: 11, flex: 1 },
  avatar: {
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  avatarImage: { width: '100%', height: '100%' },
  avatarText: { color: '#FFFFFF', fontFamily: fonts.bold, fontWeight: '700', fontSize: 14 },
  greeting: { color: '#FFFFFF', fontSize: 16, fontFamily: fonts.bold, fontWeight: '700', letterSpacing: -0.3 },
  subGreeting: { color: 'rgba(255,255,255,0.62)', fontFamily: fonts.regular, fontSize: 11, lineHeight: 15, marginTop: 1 },
  bell: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellDot: {
    position: 'absolute',
    top: 9,
    right: 10,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accent,
    borderWidth: 1.5,
    borderColor: colors.brandDeep,
  },

  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: 96 },

  todayCard: { ...shadow.raised, gap: spacing.md },
  todayTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  eyebrow: { fontSize: 9.5, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.inkMuted, letterSpacing: 1 },
  bigClock: { fontSize: 29, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.ink, letterSpacing: -1, marginTop: 2 },
  punchRow: { flexDirection: 'row', gap: 16, marginTop: 6 },
  punchItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  punchText: { fontSize: 11.5, color: colors.ink2, fontFamily: fonts.semibold, fontWeight: '600' },
  shiftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: spacing.md,
  },
  shiftText: { fontSize: 10.5, color: colors.inkMuted, fontFamily: fonts.semibold, fontWeight: '600', flexShrink: 1 },
  shiftDivider: { color: colors.line, marginHorizontal: 2 },
  punchButton: {
    height: 50,
    borderRadius: radius.md,
    backgroundColor: colors.brandStrong,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  punchButtonOut: { backgroundColor: colors.accent },
  punchButtonDone: { backgroundColor: colors.surface3 },
  punchButtonText: { color: '#FFFFFF', fontSize: 14, fontFamily: fonts.bold, fontWeight: '700' },

  sectionSpacing: { marginTop: spacing.xxl },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP },
  gridItem: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: spacing.lg,
    alignItems: 'center',
    gap: 8,
    ...shadow.card,
  },
  gridIconRing: { borderWidth: 1.5 },
  gridIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  gridLabel: { fontSize: 10.5, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink2 },

  overviewRow: { flexDirection: 'row', gap: spacing.md },
  overviewTile: {
    flex: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    minHeight: 74,
    justifyContent: 'center',
    borderWidth: 1,
  },
  overviewValue: { fontSize: 22, fontFamily: fonts.extrabold, fontWeight: '800' },
  overviewLabel: { fontSize: 9.5, fontFamily: fonts.bold, fontWeight: '700', marginTop: 2, opacity: 0.9 },

  occasionDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  balanceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  dot: { width: 9, height: 9, borderRadius: 3 },
  balanceName: { flex: 1, fontSize: 12.5, color: colors.ink2, fontFamily: fonts.semibold, fontWeight: '600' },
  balanceValue: { fontSize: 14, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.ink },

  payCard: { gap: spacing.md },
  payTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  payAmount: { fontSize: 24, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.ink, letterSpacing: -0.7, marginTop: 2 },
  payPeriod: { fontSize: 10.5, color: colors.inkMuted, marginTop: 2, fontFamily: fonts.semibold, fontWeight: '600' },
  paySplit: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: spacing.md,
  },
  paySplitItem: { flex: 1, gap: 2 },
  paySplitLabel: { fontSize: 10, color: colors.inkMuted, fontFamily: fonts.semibold, fontWeight: '600' },
  paySplitValue: { fontSize: 13, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink },

  holidayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 9,
    paddingHorizontal: spacing.lg,
  },
  holidayDate: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    backgroundColor: colors.surface3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  holidayDay: { fontSize: 14, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.ink },
  holidayMonth: { fontSize: 9.5, fontFamily: fonts.bold, fontWeight: '700', color: colors.inkMuted, textTransform: 'uppercase' },
  holidayName: { fontSize: 12.5, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink },
  holidayMeta: { fontFamily: fonts.regular, fontSize: 10, color: colors.inkMuted, marginTop: 1 },

  noticeTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 4 },
  noticeTitle: { flex: 1, fontSize: 12.5, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink, lineHeight: 18 },
  noticeBody: { fontFamily: fonts.regular, fontSize: 11.5, color: colors.ink2, lineHeight: 17 },
});
