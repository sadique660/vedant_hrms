import React from 'react';
import { View, ScrollView, StyleSheet, Pressable, Alert, Image } from 'react-native';
import { Text } from '@/components/ui/text';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/store/auth';
import { resolveMediaUrl } from '@/lib/api';
import { colors, radius, spacing, shadow, featureTones, fonts } from '@/lib/theme';
import { getInitials, humanize } from '@/lib/format';
import { SectionTitle } from '@/components/ui';

interface Item {
  label: string;
  hint: string;
  icon: keyof typeof Ionicons.glyphMap;
  href: string;
  bg: string;
  fg: string;
}

const SECTIONS: { title: string; items: Item[] }[] = [
  {
    title: 'My work',
    items: [
      {
        label: 'Attendance',
        hint: 'Your punch history and hours',
        icon: 'calendar',
        href: '/attendance',
        bg: featureTones.attendance.tint,
        fg: featureTones.attendance.fg,
      },
      {
        label: 'Leave',
        hint: 'Balances, requests and applying',
        icon: 'airplane',
        href: '/leave',
        bg: featureTones.leave.tint,
        fg: featureTones.leave.fg,
      },
      {
        label: 'Payslips',
        hint: 'Monthly salary statements',
        icon: 'wallet',
        href: '/payslips',
        bg: featureTones.payroll.tint,
        fg: featureTones.payroll.fg,
      },
    ],
  },
  {
    title: 'Company',
    items: [
      {
        label: 'Holiday calendar',
        hint: 'Company holidays for the year',
        icon: 'sunny',
        href: '/holidays',
        bg: featureTones.holidays.tint,
        fg: featureTones.holidays.fg,
      },
      {
        label: 'Notice board',
        hint: 'Announcements from HR',
        icon: 'megaphone',
        href: '/notices',
        bg: featureTones.notices.tint,
        fg: featureTones.notices.fg,
      },
      {
        label: 'Celebrations',
        hint: 'Birthdays and work anniversaries',
        icon: 'gift',
        href: '/celebrations',
        bg: colors.roseTint,
        fg: colors.rose,
      },
    ],
  },
  {
    title: 'Account',
    items: [
      {
        label: 'My profile',
        hint: 'Personal and employment details',
        icon: 'person',
        href: '/profile',
        bg: featureTones.profile.tint,
        fg: featureTones.profile.fg,
      },
      {
        label: 'Change password',
        hint: 'Update your sign-in password',
        icon: 'key',
        href: '/change-password',
        bg: colors.brandTint,
        fg: colors.brandStrong,
      },
    ],
  },
];

export default function MenuScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuth();
  const photoUrl = resolveMediaUrl(user?.employee?.photoUrl);

  const confirmLogout = () => {
    Alert.alert('Sign out', 'You will need your password to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          await logout();
          router.replace('/login');
        },
      },
    ]);
  };

  return (
    <View style={styles.flex}>
      <View style={[styles.header, { paddingTop: insets.top + 14 }]}>
        <Text style={styles.headerTitle}>Menu</Text>
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Pressable style={styles.profileCard} onPress={() => router.push('/profile')}>
          <View style={styles.avatar}>
            {photoUrl ? (
              <Image source={{ uri: photoUrl }} style={styles.avatarImage} />
            ) : (
              <Text style={styles.avatarText}>
                {getInitials(user?.employee?.fullName ?? user?.email)}
              </Text>
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.profileName} numberOfLines={1}>
              {user?.employee?.fullName ?? user?.email}
            </Text>
            <Text style={styles.profileMeta} numberOfLines={1}>
              {user?.employee?.employeeCode ?? humanize(user?.role)}
              {user?.employee?.designation ? ` · ${user.employee.designation.title}` : ''}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.inkMuted} />
        </Pressable>

        {SECTIONS.map((section) => (
          <View key={section.title} style={{ marginTop: spacing.xl }}>
            <SectionTitle title={section.title} />
            <View style={styles.group}>
              {section.items.map((item, index) => (
                <Pressable
                  key={item.href}
                  onPress={() => router.push(item.href as never)}
                  style={({ pressed }) => [
                    styles.row,
                    index > 0 && styles.rowDivider,
                    pressed && { backgroundColor: colors.surface2 },
                  ]}>
                  <View style={[styles.rowIcon, { backgroundColor: item.bg }]}>
                    <Ionicons name={item.icon} size={19} color={item.fg} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowLabel}>{item.label}</Text>
                    <Text style={styles.rowHint}>{item.hint}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={17} color={colors.inkMuted} />
                </Pressable>
              ))}
            </View>
          </View>
        ))}

        <Pressable
          onPress={confirmLogout}
          style={({ pressed }) => [styles.signOut, pressed && { opacity: 0.75 }]}>
          <Ionicons name="log-out-outline" size={19} color={colors.criticalInk} />
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>

        <Text style={styles.version}>VedantHR for Android</Text>
        <View style={{ height: 24 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.plane },
  header: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  headerTitle: { fontSize: 20, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.ink, letterSpacing: -0.4 },
  body: { padding: spacing.lg },

  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.brandDeep,
    borderRadius: radius.lg,
    padding: spacing.lg,
    ...shadow.card,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarText: { color: '#FFFFFF', fontFamily: fonts.bold, fontWeight: '700', fontSize: 16 },
  avatarImage: { width: '100%', height: '100%' },
  profileName: { color: '#FFFFFF', fontSize: 15, fontFamily: fonts.bold, fontWeight: '700' },
  profileMeta: { color: 'rgba(255,255,255,0.65)', fontFamily: fonts.regular, fontSize: 11, marginTop: 2 },

  group: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: 'hidden',
    ...shadow.card,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: spacing.lg },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  rowIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { fontSize: 13.5, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink },
  rowHint: { fontFamily: fonts.regular, fontSize: 11, color: colors.inkMuted, marginTop: 1.5 },

  signOut: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: spacing.xxl,
    height: 50,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.criticalTint,
    backgroundColor: colors.criticalTint,
  },
  signOutText: { fontSize: 14, fontFamily: fonts.bold, fontWeight: '700', color: colors.criticalInk },
  version: { textAlign: 'center', fontFamily: fonts.regular, fontSize: 10, color: colors.inkMuted, marginTop: spacing.lg },
});
