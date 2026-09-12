import React from 'react';
import {
  View,
  StyleSheet,
  Pressable,
} from 'react-native';
import { Text, TextInput } from '@/components/ui/text';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/store/auth';
import { KeyboardAwareScrollView } from '@/components/keyboard-aware-scroll';
import { getErrorMessage, API_BASE_URL } from '@/lib/api';
import { colors, radius, spacing, fonts } from '@/lib/theme';
import { Button } from '@/components/ui';

export default function LoginScreen() {
  const router = useRouter();
  const login = useAuth((s) => s.login);
  const insets = useSafeAreaInsets();

  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async () => {
    if (!email.trim() || !password) {
      setError('Enter your work email and password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const user = await login(email.trim(), password);
      /*
       * A temporary password leads to one place. The server blocks everything
       * else until it is replaced, so sending them to the dashboard would only
       * produce a screen where nothing works.
       */
      router.replace(user.mustChangePassword ? '/change-password' : '/');
    } catch (e) {
      setError(getErrorMessage(e, 'Could not sign you in'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAwareScrollView outerStyle={styles.flex} contentContainerStyle={styles.scroll}>
        {/* Brand panel */}
        {/*
          A floor under the inset, because it is reported as 0 on some Android
          devices — and when it is, the heading lands underneath the clock and
          battery icons rather than below them.
        */}
        <View style={[styles.hero, { paddingTop: Math.max(insets.top, 28) + 36 }]}>
          <View style={styles.glowA} />
          <View style={styles.glowB} />

          <View style={styles.logoRow}>
            <View style={styles.logoMark}>
              <Ionicons name="navigate" size={20} color={colors.accent} />
            </View>
            <View>
              <Text style={styles.logoText}>Vedant Asset</Text>
              <Text style={styles.logoSub}>PARTNERS</Text>
            </View>
          </View>

          <Text style={styles.heroTitle}>Your workday, in your pocket.</Text>
          <Text style={styles.heroBody}>
            Mark attendance, apply for leave and read your payslip wherever the day takes you.
          </Text>
        </View>

        {/* Form sheet */}
        <View style={styles.sheet}>
          <Text style={styles.formTitle}>Sign in</Text>
          <Text style={styles.formSub}>Use the work email your HR team gave you.</Text>

          <View style={styles.field}>
            <Text style={styles.label}>Work email</Text>
            <View style={styles.inputWrap}>
              <Ionicons name="mail-outline" size={18} color={colors.inkMuted} />
              <TextInput
                style={styles.input}
                value={email}
                onChangeText={setEmail}
                placeholder="you@vedanthr.local"
                placeholderTextColor={colors.inkMuted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                returnKeyType="next"
              />
            </View>
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Password</Text>
            <View style={styles.inputWrap}>
              <Ionicons name="lock-closed-outline" size={18} color={colors.inkMuted} />
              <TextInput
                style={styles.input}
                value={password}
                onChangeText={setPassword}
                placeholder="Your password"
                placeholderTextColor={colors.inkMuted}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                returnKeyType="go"
                onSubmitEditing={submit}
              />
              <Pressable onPress={() => setShowPassword((v) => !v)} hitSlop={10}>
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={18}
                  color={colors.inkMuted}
                />
              </Pressable>
            </View>
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={16} color={colors.criticalInk} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <Button label="Sign in" onPress={submit} loading={busy} full style={{ marginTop: 4 }} />

          {/*
            Below the button, not above it: the common case is signing in, and
            the way out of a forgotten password should be findable without
            competing with it.
          */}
          <Pressable
            onPress={() => router.push('/forgot-password')}
            hitSlop={8}
            style={styles.forgotRow}>
            <Text style={styles.forgotText}>Forgot your password?</Text>
          </Pressable>

          {/*
            Registration is deliberately absent. Employees are created by HR in
            the admin portal, and a self-service sign-up would let anyone mint
            an employee record against the company payroll data.
          */}
          <View style={styles.noteBox}>
            <Ionicons name="information-circle-outline" size={16} color={colors.info} />
            <Text style={styles.noteText}>
              No account yet? Accounts are created by your HR team. Ask them to add you and you will
              receive a welcome email with a temporary password.
            </Text>
          </View>

          <Text style={styles.server} numberOfLines={1}>
            Server: {API_BASE_URL}
          </Text>
        </View>
    </KeyboardAwareScrollView>
  );
}

const styles = StyleSheet.create({
  forgotRow: { alignItems: 'center', paddingVertical: 12 },
  forgotText: {
    fontFamily: fonts.semibold,
    fontWeight: '600',
    fontSize: 13,
    color: colors.brandStrong,
  },
  flex: { flex: 1, backgroundColor: colors.brandDeep },
  scroll: { flexGrow: 1, backgroundColor: colors.brandDeep },
  hero: {
    paddingHorizontal: spacing.xl,
    paddingBottom: 38,
    backgroundColor: colors.brandDeep,
    overflow: 'hidden',
  },
  glowA: {
    position: 'absolute',
    top: -110,
    right: -80,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  glowB: {
    position: 'absolute',
    bottom: -70,
    left: -60,
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 30 },
  logoMark: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: { color: '#FFFFFF', fontSize: 15, fontFamily: fonts.bold, fontWeight: '700', letterSpacing: -0.2 },
  logoSub: { color: 'rgba(255,255,255,0.55)', fontSize: 9.5, fontFamily: fonts.bold, fontWeight: '700', letterSpacing: 3 },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 23,
    fontFamily: fonts.extrabold, fontWeight: '800',
    lineHeight: 29,
    letterSpacing: -0.6,
    maxWidth: 290,
  },
  heroBody: {
    color: 'rgba(255,255,255,0.72)',
    fontFamily: fonts.regular, fontSize: 13,
    lineHeight: 20,
    marginTop: 10,
    maxWidth: 320,
  },
  sheet: {
    flex: 1,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    // The sheet is the part people actually touch, so it gets more room than
    // the hero above it - fields that sit closer to the edge than to each
    // other read as cramped, whatever the type size.
    paddingHorizontal: 24,
    paddingTop: 30,
    paddingBottom: 44,
    gap: 18,
  },
  formTitle: { fontSize: 22, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.ink, letterSpacing: -0.5 },
  formSub: { fontFamily: fonts.regular, fontSize: 12, color: colors.inkMuted, marginTop: -10 },
  field: { gap: 7 },
  label: { fontSize: 12, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink2 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    paddingHorizontal: 14,
  },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: 14, color: colors.ink, padding: 0 },
  errorBox: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    backgroundColor: colors.criticalTint,
    borderRadius: radius.sm,
    padding: 11,
  },
  errorText: { flex: 1, fontFamily: fonts.regular, fontSize: 11.5, color: colors.criticalInk, lineHeight: 17 },
  noteBox: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    backgroundColor: colors.infoTint,
    borderRadius: radius.md,
    padding: 12,
  },
  noteText: { flex: 1, fontFamily: fonts.regular, fontSize: 11, color: colors.ink2, lineHeight: 17 },
  server: { fontFamily: fonts.regular, fontSize: 9.5, color: colors.inkMuted, textAlign: 'center' },
});
