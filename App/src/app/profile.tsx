import React from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Pressable,
  Image,
} from 'react-native';
import { Text } from '@/components/ui/text';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import * as ImageManipulator from 'expo-image-manipulator';

import { useAuth } from '@/store/auth';
import { uploadProfilePhoto, removeProfilePhoto } from '@/services';
import { apiGet, API_BASE_URL, getErrorMessage, resolveMediaUrl } from '@/lib/api';
import { colors, radius, spacing, shadow, fonts } from '@/lib/theme';
import { formatDate, getInitials, humanize } from '@/lib/format';
import { Badge, Button, Card, SectionTitle } from '@/components/ui';
import { ScreenHeader } from '@/components/screen-header';

function Field({ label, value }: { label: string; value?: string | null }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.fieldValue}>{value && value !== '-' ? value : 'Not set'}</Text>
    </View>
  );
}

type Picker = typeof import('expo-image-picker');

/**
 * Loads the image picker on demand rather than at import time.
 *
 * The picker is a native module: importing it at the top of the file throws
 * "Cannot find native module 'ExponentImagePicker'" while evaluating the
 * module, which takes down the entire profile screen on any build made before
 * the dependency was added. Requiring it inside the handler contains the
 * failure to the one action that needs it, so a stale build still shows the
 * profile - it just cannot change the photo yet.
 */
function loadPicker(): Picker | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-image-picker') as Picker;
  } catch {
    return null;
  }
}

function pickerUnavailable() {
  Alert.alert(
    'Update needed',
    'Photo picking was added after this build was installed. Rebuild the app to use it.',
  );
}

export default function ProfileScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, logout, refreshUser } = useAuth();
  const employeeId = user?.employee?.id;

  const photoUrl = resolveMediaUrl(user?.employee?.photoUrl);

  const savePhoto = useMutation({
    mutationFn: async (uri: string) => {
      /**
       * Resize before upload. A modern phone camera produces a multi-megabyte
       * image; a 512px square is more than enough for an avatar and keeps the
       * upload quick on mobile data.
       */
      const shrunk = await ImageManipulator.manipulateAsync(
        uri,
        [{ resize: { width: 512 } }],
        { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG },
      );
      return uploadProfilePhoto(shrunk.uri);
    },
    onSuccess: async () => {
      await refreshUser();
      void queryClient.invalidateQueries({ queryKey: ['employee'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e) => Alert.alert('Could not update photo', getErrorMessage(e)),
  });

  const clearPhoto = useMutation({
    mutationFn: removeProfilePhoto,
    onSuccess: async () => {
      await refreshUser();
      void queryClient.invalidateQueries({ queryKey: ['employee'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e) => Alert.alert('Could not remove photo', getErrorMessage(e)),
  });

  const takePhoto = async () => {
    const ImagePicker = loadPicker();
    if (!ImagePicker) return pickerUnavailable();

    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Camera needed', 'Allow camera access to take a profile photo.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      cameraType: ImagePicker.CameraType.front,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) savePhoto.mutate(result.assets[0].uri);
  };

  const pickPhoto = async () => {
    const ImagePicker = loadPicker();
    if (!ImagePicker) return pickerUnavailable();

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Photos needed', 'Allow photo access to choose a picture.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) savePhoto.mutate(result.assets[0].uri);
  };

  /**
   * Only offered to employees who have a record to attach a photo to - an
   * admin account with no linked employee has nowhere to store one.
   */
  const choosePhoto = () => {
    if (!employeeId) return;
    const options: Parameters<typeof Alert.alert>[2] = [
      { text: 'Take a photo', onPress: takePhoto },
      { text: 'Choose from gallery', onPress: pickPhoto },
    ];
    if (photoUrl) {
      options.push({
        text: 'Remove photo',
        style: 'destructive',
        onPress: () => clearPhoto.mutate(),
      });
    }
    options.push({ text: 'Cancel', style: 'cancel' });

    Alert.alert('Profile photo', 'This is shown to your HR team and on your dashboard.', options);
  };

  const profile = useQuery({
    queryKey: ['employee', employeeId],
    queryFn: () => apiGet<any>(`/employees/${employeeId}`),
    enabled: Boolean(employeeId),
    retry: false,
  });

  const p = profile.data;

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
      <ScreenHeader title="My profile" />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <Pressable
            onPress={choosePhoto}
            disabled={!employeeId || savePhoto.isPending || clearPhoto.isPending}
            style={({ pressed }) => [styles.avatarWrap, pressed && { opacity: 0.85 }]}>
            <View style={styles.avatar}>
              {savePhoto.isPending || clearPhoto.isPending ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : photoUrl ? (
                <Image source={{ uri: photoUrl }} style={styles.avatarImage} />
              ) : (
                <Text style={styles.avatarText}>
                  {getInitials(user?.employee?.fullName ?? user?.email)}
                </Text>
              )}
            </View>

            {employeeId ? (
              <View style={styles.cameraBadge}>
                <Ionicons name="camera" size={15} color={colors.brandDeep} />
              </View>
            ) : null}
          </Pressable>
          <Text style={styles.name}>{user?.employee?.fullName ?? user?.email}</Text>
          <Text style={styles.role}>
            {user?.employee?.designation?.title ?? humanize(user?.role)}
            {user?.employee?.department ? ` · ${user.employee.department.name}` : ''}
          </Text>
          {user?.employee?.employeeCode ? (
            <View style={{ marginTop: 8 }}>
              <Badge label={user.employee.employeeCode} tone="brand" />
            </View>
          ) : null}
        </View>

        {/*
          An admin account with no linked employee record has no personal
          profile to show. Saying so beats an empty page that looks broken.
        */}
        {!employeeId ? (
          <Card style={{ marginTop: spacing.xl }}>
            <View style={styles.noticeRow}>
              <Ionicons name="information-circle-outline" size={20} color={colors.info} />
              <Text style={styles.noticeText}>
                Your account is not linked to an employee record, so there is no personal profile to
                show. Attendance and leave are also unavailable until HR links it.
              </Text>
            </View>
          </Card>
        ) : profile.isLoading ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.brandStrong} />
          </View>
        ) : p ? (
          <>
            <SectionTitle title="Contact" style={{ marginTop: spacing.xl }} />
            <Card>
              <Field label="Work email" value={p.workEmail} />
              <Field label="Personal email" value={p.personalEmail} />
              <Field label="Phone" value={p.phone} />
            </Card>

            <SectionTitle title="Employment" style={{ marginTop: spacing.xl }} />
            <Card>
              <Field label="Employee code" value={p.employeeCode} />
              <Field label="Status" value={humanize(p.status)} />
              <Field label="Department" value={p.department?.name} />
              <Field label="Designation" value={p.designation?.title} />
              <Field label="Employment type" value={humanize(p.employmentType)} />
              <Field label="Work mode" value={humanize(p.workMode)} />
              <Field label="Office" value={p.officeLocation?.name} />
              <Field label="Date of joining" value={formatDate(p.dateOfJoining)} />
              {p.officeLocation ? (
                <Field
                  label="Shift"
                  value={`${p.officeLocation.shiftStart} to ${p.officeLocation.shiftEnd}`}
                />
              ) : null}
            </Card>

            <SectionTitle title="Personal" style={{ marginTop: spacing.xl }} />
            <Card>
              <Field label="Date of birth" value={formatDate(p.dateOfBirth)} />
              <Field label="Gender" value={humanize(p.gender)} />
              <Field label="Blood group" value={humanize(p.bloodGroup)?.replace(' ', ' ')} />
              <Field
                label="Address"
                value={
                  [p.currentAddressLine1, p.currentCity, p.currentState, p.currentPostalCode]
                    .filter(Boolean)
                    .join(', ') || null
                }
              />
            </Card>
          </>
        ) : null}

        <Card style={{ marginTop: spacing.xl }}>
          <Text style={styles.serverLabel}>Connected to</Text>
          <Text style={styles.serverValue}>{API_BASE_URL}</Text>
        </Card>

        <SectionTitle title="Security" style={{ marginTop: spacing.xl }} />
        <Card padded={false}>
          <Pressable
            onPress={() => router.push('/change-password')}
            style={({ pressed }) => [styles.actionRow, pressed && { opacity: 0.6 }]}>
            <View style={styles.actionIcon}>
              <Ionicons name="key-outline" size={17} color={colors.brandStrong} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.actionLabel}>Change password</Text>
              <Text style={styles.actionHint}>Set a new sign-in password</Text>
            </View>
            <Ionicons name="chevron-forward" size={17} color={colors.inkMuted} />
          </Pressable>
        </Card>

        <Button
          label="Sign out"
          variant="danger"
          onPress={confirmLogout}
          full
          style={{ marginTop: spacing.xl }}
          icon={<Ionicons name="log-out-outline" size={18} color="#FFFFFF" />}
        />

        <Text style={styles.hint}>
          Tap your photo to change it. Other details are edited by HR in the admin portal, so the
          record stays auditable.
        </Text>

        <View style={{ height: 28 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.plane },
  center: { paddingVertical: 40, alignItems: 'center' },
  body: { padding: spacing.lg },

  hero: {
    alignItems: 'center',
    backgroundColor: colors.brandDeep,
    borderRadius: radius.lg,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
    ...shadow.card,
  },
  avatarWrap: { marginBottom: 12 },
  avatar: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  avatarImage: { width: '100%', height: '100%' },
  cameraBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.brandDeep,
  },
  avatarText: { color: '#FFFFFF', fontFamily: fonts.extrabold, fontWeight: '800', fontSize: 25 },
  name: { fontSize: 18, fontFamily: fonts.extrabold, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
  role: { fontFamily: fonts.regular, fontSize: 11.5, color: 'rgba(255,255,255,0.68)', marginTop: 3, textAlign: 'center' },

  field: { paddingVertical: 9, borderBottomWidth: 0 },
  fieldLabel: { fontSize: 9.5, fontFamily: fonts.bold, fontWeight: '700', color: colors.inkMuted, letterSpacing: 0.3 },
  fieldValue: { fontSize: 13, fontFamily: fonts.semibold, fontWeight: '600', color: colors.ink, marginTop: 2 },

  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: spacing.lg,
  },
  actionIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: { fontSize: 13, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink },
  actionHint: { fontSize: 10.5, fontFamily: fonts.regular, color: colors.inkMuted, marginTop: 1 },

  noticeRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  noticeText: { flex: 1, fontFamily: fonts.regular, fontSize: 12, color: colors.ink2, lineHeight: 18 },

  serverLabel: { fontSize: 9.5, fontFamily: fonts.bold, fontWeight: '700', color: colors.inkMuted },
  serverValue: { fontSize: 11.5, color: colors.ink2, marginTop: 3, fontFamily: fonts.semibold, fontWeight: '600' },

  hint: {
    fontFamily: fonts.regular, fontSize: 10.5,
    color: colors.inkMuted,
    textAlign: 'center',
    marginTop: spacing.lg,
    lineHeight: 16,
  },
});
