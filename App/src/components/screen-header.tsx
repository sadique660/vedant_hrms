import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from '@/components/ui/text';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, spacing, fonts } from '@/lib/theme';

/** The shared top bar for every pushed screen: back arrow, title, one action. */
export function ScreenHeader({
  title,
  subtitle,
  action,
  onAction,
  actionIcon,
}: {
  title: string;
  subtitle?: string;
  action?: string;
  onAction?: () => void;
  actionIcon?: keyof typeof Ionicons.glyphMap;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
      <Pressable onPress={() => router.back()} hitSlop={12} style={styles.back}>
        <Ionicons name="chevron-back" size={22} color={colors.ink} />
      </Pressable>

      <View style={styles.titleWrap}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      {action || actionIcon ? (
        <Pressable onPress={onAction} hitSlop={10} style={styles.action}>
          {actionIcon ? (
            <Ionicons name={actionIcon} size={20} color={colors.brandStrong} />
          ) : (
            <Text style={styles.actionText}>{action}</Text>
          )}
        </Pressable>
      ) : (
        <View style={{ width: 34 }} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  back: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  titleWrap: { flex: 1 },
  title: { fontSize: 16, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.ink, letterSpacing: -0.3 },
  subtitle: { fontFamily: fonts.regular, fontSize: 10.5, color: colors.inkMuted, marginTop: 1 },
  action: { minWidth: 34, height: 34, alignItems: 'flex-end', justifyContent: 'center' },
  actionText: { fontSize: 12.5, fontFamily: fonts.bold, fontWeight: '700', color: colors.brandStrong },
});
