import React from 'react';
import {
  View,
  Pressable,
  ActivityIndicator,
  StyleSheet,
  type ViewStyle,
  type TextStyle,
  type StyleProp,
} from 'react-native';
import { Text } from './text';
import { colors, radius, shadow, spacing, type, fonts } from '@/lib/theme';

/* --- Card ---------------------------------------------------------------- */

/**
 * A surface panel, optionally carrying its section's colour.
 *
 * `accent` paints a rail down the leading edge and tints the border to match,
 * which is what lets a screenful of cards read as grouped rather than as a
 * stack of identical white boxes. The rail sits inside the rounded corners via
 * `overflow: hidden`, so it follows the radius instead of poking out of it.
 *
 * Colour is never the only signal - every accented card still carries a label
 * or icon saying what it is - so this stays decoration, not meaning.
 */
export function Card({
  children,
  style,
  padded = true,
  accent,
  elevated = false,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
  accent?: string;
  elevated?: boolean;
}) {
  if (!accent) {
    return (
      <View
        style={[
          styles.card,
          elevated ? shadow.raised : shadow.card,
          padded && { padding: spacing.lg },
          style,
        ]}>
        {children}
      </View>
    );
  }

  return (
    <View
      style={[
        styles.card,
        styles.cardAccented,
        elevated ? shadow.raised : shadow.card,
        { borderColor: withAlpha(accent, 0.22) },
        style,
      ]}>
      <View style={[styles.accentRail, { backgroundColor: accent }]} />
      <View style={[styles.accentBody, padded && { padding: spacing.lg }]}>{children}</View>
    </View>
  );
}

/**
 * Hex to rgba. React Native has no colour-mixing, and eight-digit hex is not
 * supported everywhere, so tinting a border means computing it here.
 */
export function withAlpha(hex: string, alpha: number) {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((c) => c + c)
          .join('')
      : value;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/* --- Button -------------------------------------------------------------- */

type ButtonVariant = 'primary' | 'outline' | 'ghost' | 'danger';

export function Button({
  label,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  icon,
  style,
  full,
}: {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  full?: boolean;
}) {
  const isDisabled = disabled || loading;
  const palette: Record<ButtonVariant, { bg: string; fg: string; border: string }> = {
    primary: { bg: colors.brandStrong, fg: colors.onBrand, border: colors.brandStrong },
    outline: { bg: colors.surface, fg: colors.ink, border: colors.line },
    ghost: { bg: 'transparent', fg: colors.ink2, border: 'transparent' },
    danger: { bg: colors.critical, fg: '#FFFFFF', border: colors.critical },
  };
  const tone = palette[variant];

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: tone.bg, borderColor: tone.border },
        full && { alignSelf: 'stretch' },
        pressed && !isDisabled && { opacity: 0.85, transform: [{ scale: 0.985 }] },
        isDisabled && { opacity: 0.5 },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator size="small" color={tone.fg} />
      ) : (
        <>
          {icon}
          <Text style={[styles.buttonLabel, { color: tone.fg }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

/* --- Badge --------------------------------------------------------------- */

export type BadgeTone = 'neutral' | 'brand' | 'good' | 'warning' | 'critical' | 'info' | 'violet';

const badgeTones: Record<BadgeTone, { bg: string; fg: string }> = {
  neutral: { bg: colors.surface3, fg: colors.ink2 },
  brand: { bg: colors.brandTint, fg: colors.brandDeep },
  good: { bg: colors.goodTint, fg: colors.goodInk },
  warning: { bg: colors.warningTint, fg: colors.warningInk },
  critical: { bg: colors.criticalTint, fg: colors.criticalInk },
  info: { bg: colors.infoTint, fg: colors.info },
  violet: { bg: colors.violetTint, fg: colors.violet },
};

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: BadgeTone }) {
  const t = badgeTones[tone];
  return (
    <View style={[styles.badge, { backgroundColor: t.bg }]}>
      <Text style={[styles.badgeText, { color: t.fg }]}>{label}</Text>
    </View>
  );
}

/* --- Section heading ----------------------------------------------------- */

export function SectionTitle({
  title,
  action,
  onAction,
  style,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.sectionRow, style]}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {action ? (
        <Pressable onPress={onAction} hitSlop={8}>
          <Text style={styles.sectionAction}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/* --- Empty state --------------------------------------------------------- */

export function EmptyState({
  title,
  message,
  icon,
}: {
  title: string;
  message?: string;
  icon?: React.ReactNode;
}) {
  return (
    <View style={styles.empty}>
      {icon ? <View style={styles.emptyIcon}>{icon}</View> : null}
      <Text style={styles.emptyTitle}>{title}</Text>
      {message ? <Text style={styles.emptyMessage}>{message}</Text> : null}
    </View>
  );
}

/* --- Avatar -------------------------------------------------------------- */

export function Avatar({
  initials,
  size = 40,
  tone = colors.brandTintStrong,
  textColor = colors.brandDeep,
  style,
}: {
  initials: string;
  size?: number;
  tone?: string;
  textColor?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: tone,
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}>
      <Text style={{ color: textColor, fontFamily: fonts.bold, fontWeight: '700', fontSize: size * 0.38 }}>{initials}</Text>
    </View>
  );
}

/* --- Row ----------------------------------------------------------------- */

export function StatPill({
  value,
  label,
  bg,
  fg,
  style,
}: {
  value: string | number;
  label: string;
  bg: string;
  fg: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.statPill, { backgroundColor: bg }, style]}>
      <Text style={[styles.statValue, { color: fg }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: fg }]} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

export const textStyles = StyleSheet.create({
  display: { ...type.display, color: colors.ink },
  title: { ...type.title, color: colors.ink },
  body: { ...type.body, color: colors.ink2 },
  label: { ...type.label, color: colors.ink },
  caption: { ...type.caption, color: colors.inkMuted, textTransform: 'uppercase' },
  muted: { fontSize: 11, color: colors.inkMuted, fontFamily: fonts.medium, fontWeight: '500' },
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
  },
  cardAccented: {
    flexDirection: 'row',
    // Keeps the rail inside the rounded corners rather than poking past them.
    overflow: 'hidden',
    padding: 0,
  },
  accentRail: { width: 5 },
  accentBody: { flex: 1 },
  button: {
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: spacing.lg,
  },
  buttonLabel: { fontSize: 14, fontFamily: fonts.bold, fontWeight: '700' },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    alignSelf: 'flex-start',
  },
  badgeText: { fontSize: 10, fontFamily: fonts.bold, fontWeight: '700', letterSpacing: 0.2 },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  sectionTitle: { ...type.section, color: colors.ink },
  sectionAction: { fontSize: 12, fontFamily: fonts.bold, fontWeight: '700', color: colors.brandStrong },
  empty: { alignItems: 'center', paddingVertical: 44, paddingHorizontal: spacing.xl, gap: 8 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.surface3,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { fontSize: 14, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink },
  emptyMessage: { fontFamily: fonts.regular, fontSize: 12, color: colors.inkMuted, textAlign: 'center', lineHeight: 18 },
  statPill: { flex: 1, borderRadius: radius.md, padding: spacing.md, gap: 2, minHeight: 66 },
  statValue: { fontSize: 19, fontFamily: fonts.extrabold, fontWeight: '800' },
  statLabel: { fontSize: 10, fontFamily: fonts.semibold, fontWeight: '600', opacity: 0.85 },
});
