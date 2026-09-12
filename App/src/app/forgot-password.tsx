import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import { Text, TextInput } from '@/components/ui/text';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { api, getErrorMessage } from '@/lib/api';
import { colors, radius, spacing, fonts } from '@/lib/theme';
import { Button } from '@/components/ui';
import { KeyboardAwareScrollView } from '@/components/keyboard-aware-scroll';

/**
 * The way back in for an employee who has forgotten their password.
 *
 * The endpoint has always existed and nothing in the app reached it, so the
 * only recovery was asking HR to recreate the account. The reset link lands on
 * the web portal rather than back here, because a link in an email cannot be
 * relied on to reopen a particular screen of an installed app.
 */
export default function ForgotPasswordScreen() {
  const router = useRouter();
  const [email, setEmail] = React.useState('');
  const [sending, setSending] = React.useState(false);
  const [sent, setSent] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async () => {
    setError(null);
    setSending(true);
    try {
      await api.post('/auth/forgot-password', { email: email.trim().toLowerCase() });
      setSent(true);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setSending(false);
    }
  };

  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  if (sent) {
    return (
      <View style={styles.flex}>
        <KeyboardAwareScrollView contentContainerStyle={styles.body}>
          <View style={styles.iconGood}>
            <Ionicons name="mail-outline" size={26} color={colors.goodInk} />
          </View>
          <Text style={styles.title}>Check your email</Text>
          {/*
            Deliberately does not say whether the address exists. Confirming it
            would let anyone test which addresses have accounts.
          */}
          <Text style={styles.body2}>
            If {email.trim()} belongs to an employee account, a reset link is on its way. Open it
            on this phone, choose a new password, then come back and sign in.
          </Text>
          <Text style={styles.note}>
            The link works once and expires in an hour. Check your spam folder if it has not
            arrived in a few minutes.
          </Text>

          <Button label="Back to sign in" onPress={() => router.replace('/login')} full />
          <Pressable onPress={() => setSent(false)} style={styles.linkRow}>
            <Text style={styles.link}>Use a different email</Text>
          </Pressable>
        </KeyboardAwareScrollView>
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <KeyboardAwareScrollView contentContainerStyle={styles.body}>
        <Pressable onPress={() => router.back()} hitSlop={12} style={styles.back}>
          <Ionicons name="chevron-back" size={20} color={colors.ink2} />
          <Text style={styles.backText}>Back</Text>
        </Pressable>

        <View style={styles.iconBrand}>
          <Ionicons name="key-outline" size={26} color={colors.brandStrong} />
        </View>

        <Text style={styles.title}>Forgot your password?</Text>
        <Text style={styles.body2}>
          Enter the work email your HR team gave you and we will send a link to set a new
          password.
        </Text>

        <Text style={styles.label}>Work email</Text>
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="you@company.com"
          placeholderTextColor={colors.inkMuted}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          style={styles.input}
        />

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle" size={15} color={colors.criticalInk} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <Button
          label="Send reset link"
          onPress={submit}
          loading={sending}
          disabled={!valid || sending}
          full
        />

        <Text style={styles.note}>
          Still stuck? Your HR team can issue you a new temporary password.
        </Text>
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.plane },
  body: { padding: spacing.lg, paddingTop: spacing.xl * 2, gap: spacing.md },

  back: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm },
  backText: { fontFamily: fonts.semibold, fontWeight: '600', fontSize: 13, color: colors.ink2 },

  iconBrand: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.brandTint,
  },
  iconGood: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.goodTint,
  },

  title: { fontFamily: fonts.extrabold, fontWeight: '800', fontSize: 21, color: colors.ink },
  body2: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 20, color: colors.ink2 },

  label: {
    fontFamily: fonts.semibold,
    fontWeight: '600',
    fontSize: 12,
    color: colors.ink2,
    marginTop: spacing.sm,
  },
  input: {
    height: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.ink,
  },

  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: colors.criticalTint,
    borderRadius: radius.sm,
    padding: 10,
  },
  errorText: {
    flex: 1,
    fontFamily: fonts.semibold,
    fontWeight: '600',
    fontSize: 12,
    lineHeight: 17,
    color: colors.criticalInk,
  },

  note: { fontFamily: fonts.regular, fontSize: 11.5, lineHeight: 17, color: colors.inkMuted },
  linkRow: { alignItems: 'center', paddingVertical: spacing.sm },
  link: { fontFamily: fonts.semibold, fontWeight: '600', fontSize: 13, color: colors.brandStrong },
});
