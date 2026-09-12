import React from 'react';
import {
  View,
  StyleSheet,
  Pressable,
  Alert,
} from 'react-native';
import { Text, TextInput } from '@/components/ui/text';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/store/auth';
import { changePassword } from '@/services';
import { getErrorMessage } from '@/lib/api';
import { colors, radius, spacing, fonts } from '@/lib/theme';
import { Button } from '@/components/ui';
import { ScreenHeader } from '@/components/screen-header';
import { KeyboardAwareScrollView } from '@/components/keyboard-aware-scroll';

/**
 * The rules the API enforces, restated so they can be shown while typing.
 *
 * These mirror `strongPassword` in the backend's auth validation. Checking them
 * here does not replace the server check - it just means someone is not told
 * what was wrong only after a round trip to a server that may be waking up.
 */
const RULES: { label: string; test: (value: string) => boolean }[] = [
  { label: 'At least 8 characters', test: (v) => v.length >= 8 },
  { label: 'One lowercase letter', test: (v) => /[a-z]/.test(v) },
  { label: 'One uppercase letter', test: (v) => /[A-Z]/.test(v) },
  { label: 'One number', test: (v) => /\d/.test(v) },
];

function SecretField({
  label,
  value,
  onChange,
  placeholder,
  autoFocus,
  onSubmit,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  autoFocus?: boolean;
  onSubmit?: () => void;
}) {
  const [visible, setVisible] = React.useState(false);

  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.inputWrap}>
        <Ionicons name="lock-closed-outline" size={17} color={colors.inkMuted} />
        <TextInput
          style={styles.input}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={colors.inkMuted}
          secureTextEntry={!visible}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus={autoFocus}
          returnKeyType={onSubmit ? 'go' : 'next'}
          onSubmitEditing={onSubmit}
        />
        <Pressable onPress={() => setVisible((v) => !v)} hitSlop={10}>
          <Ionicons
            name={visible ? 'eye-off-outline' : 'eye-outline'}
            size={17}
            color={colors.inkMuted}
          />
        </Pressable>
      </View>
    </View>
  );
}

export default function ChangePasswordScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, login, clearSession } = useAuth();

  /**
   * Two ways in, and they are not the same screen.
   *
   * Someone sent here by HR's temporary password cannot leave: the server
   * refuses every other route until the password is changed, so offering a back
   * arrow would only lead to a wall of 403s. Someone who came from their profile
   * is just tidying up, and gets the usual header.
   */
  const forced = Boolean(user?.mustChangePassword);

  const [current, setCurrent] = React.useState('');
  const [next, setNext] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const rulesMet = RULES.every((r) => r.test(next));
  const matches = next.length > 0 && next === confirm;
  const isDifferent = next.length > 0 && next !== current;
  const canSubmit = current.length > 0 && rulesMet && matches && isDifferent && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);

    try {
      await changePassword({
        currentPassword: current,
        newPassword: next,
        confirmPassword: confirm,
      });
    } catch (e) {
      setError(getErrorMessage(e, 'Could not change your password'));
      setBusy(false);
      return;
    }

    /**
     * The password is changed by this point, whatever happens next.
     *
     * Changing it revokes every session the account holds, this one included,
     * so the app signs straight back in with the password just chosen. If that
     * second call fails - the server dozed off, the connection dropped - the
     * change still stands, so the session is dropped and they are sent to the
     * login screen rather than left holding a token the server will refuse.
     */
    try {
      await login(user?.email ?? '', next);
      router.replace('/');
      Alert.alert('Password changed', 'You are all set - use your new password from now on.');
    } catch {
      await clearSession();
      router.replace('/login');
      Alert.alert('Password changed', 'Please sign in with your new password.');
    } finally {
      setBusy(false);
    }
  };

  const signOut = () => {
    Alert.alert('Sign out', 'Your password has not been changed yet.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          await clearSession();
          router.replace('/login');
        },
      },
    ]);
  };

  return (
    // A plain container: the scroll view below brings its own keyboard
    // avoidance, and nesting two of them double-pads the screen on iOS.
    <View style={styles.flex}>
      {forced ? (
        <View style={[styles.forcedHeader, { paddingTop: insets.top + 16 }]}>
          <View style={styles.forcedIcon}>
            <Ionicons name="key" size={20} color="#FFFFFF" />
          </View>
          <Text style={styles.forcedTitle}>Choose your password</Text>
          <Text style={styles.forcedBody}>
            You signed in with the temporary password HR generated for you. Pick your own before
            carrying on - attendance, leave and payslips unlock as soon as you do.
          </Text>
        </View>
      ) : (
        <ScreenHeader title="Change password" subtitle="Update your sign-in password" />
      )}

      <KeyboardAwareScrollView contentContainerStyle={styles.body}>
        <View style={styles.card}>
          <SecretField
            label={forced ? 'Temporary password' : 'Current password'}
            value={current}
            onChange={setCurrent}
            placeholder={forced ? 'The one HR sent you' : 'Your current password'}
            autoFocus
          />

          <SecretField
            label="New password"
            value={next}
            onChange={setNext}
            placeholder="Choose a new password"
          />

          <View style={styles.rules}>
            {RULES.map((rule) => {
              const met = rule.test(next);
              return (
                <View key={rule.label} style={styles.ruleRow}>
                  <Ionicons
                    name={met ? 'checkmark-circle' : 'ellipse-outline'}
                    size={15}
                    color={met ? colors.good : colors.lineStrong}
                  />
                  <Text style={[styles.ruleText, met && styles.ruleTextMet]}>{rule.label}</Text>
                </View>
              );
            })}
          </View>

          <SecretField
            label="Confirm new password"
            value={confirm}
            onChange={setConfirm}
            placeholder="Type it once more"
            onSubmit={submit}
          />

          {/*
            Only ever one line of feedback, and only once there is something to
            react to - a mismatch warning that appears on the first keystroke of
            the confirmation field is noise, not help.
          */}
          {confirm.length > 0 && !matches ? (
            <View style={styles.inlineNote}>
              <Ionicons name="alert-circle-outline" size={14} color={colors.warningInk} />
              <Text style={styles.inlineNoteText}>Both new passwords must match.</Text>
            </View>
          ) : next.length > 0 && current.length > 0 && !isDifferent ? (
            <View style={styles.inlineNote}>
              <Ionicons name="alert-circle-outline" size={14} color={colors.warningInk} />
              <Text style={styles.inlineNoteText}>
                Your new password must differ from the current one.
              </Text>
            </View>
          ) : null}

          {error ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={15} color={colors.criticalInk} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <Button
            label="Save new password"
            onPress={submit}
            loading={busy}
            disabled={!canSubmit}
            full
            style={{ marginTop: spacing.sm }}
          />
        </View>

        <View style={styles.noteBox}>
          <Ionicons name="information-circle-outline" size={15} color={colors.info} />
          <Text style={styles.noteText}>
            Changing your password signs you out everywhere else. Any other phone or browser you use
            will ask for the new one.
          </Text>
        </View>

        {forced ? (
          <Pressable onPress={signOut} hitSlop={8} style={styles.signOut}>
            <Text style={styles.signOutText}>Sign out instead</Text>
          </Pressable>
        ) : null}

        <View style={{ height: 32 }} />
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.plane },
  body: { padding: spacing.lg },

  forcedHeader: {
    backgroundColor: colors.brandDeep,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxl,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
  },
  forcedIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  forcedTitle: {
    color: '#FFFFFF',
    fontSize: 21,
    fontFamily: fonts.extrabold,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  forcedBody: {
    color: 'rgba(255,255,255,0.72)',
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    marginTop: 6,
  },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.lg,
    gap: spacing.md,
  },

  field: { gap: 6 },
  fieldLabel: { fontSize: 12, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink2 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 50,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    paddingHorizontal: 13,
  },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: 14, color: colors.ink, padding: 0 },

  rules: { gap: 6, paddingLeft: 2 },
  ruleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  ruleText: { fontFamily: fonts.medium, fontSize: 11.5, color: colors.inkMuted },
  ruleTextMet: { color: colors.goodInk, fontFamily: fonts.semibold, fontWeight: '600' },

  inlineNote: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  inlineNoteText: { flex: 1, fontFamily: fonts.medium, fontSize: 11.5, color: colors.warningInk },

  errorBox: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    backgroundColor: colors.criticalTint,
    borderRadius: radius.sm,
    padding: 10,
  },
  errorText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    color: colors.criticalInk,
    lineHeight: 17,
  },

  noteBox: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    backgroundColor: colors.infoTint,
    borderRadius: radius.md,
    padding: 12,
    marginTop: spacing.lg,
  },
  noteText: { flex: 1, fontFamily: fonts.regular, fontSize: 11.5, color: colors.ink2, lineHeight: 17 },

  signOut: { alignSelf: 'center', marginTop: spacing.xl, padding: 8 },
  signOutText: {
    fontFamily: fonts.bold,
    fontWeight: '700',
    fontSize: 12.5,
    color: colors.inkMuted,
  },
});
