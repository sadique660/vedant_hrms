import React from 'react';
import {
  View,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  Alert,
  ScrollView,
  Image,
} from 'react-native';
import { Text } from '@/components/ui/text';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import * as Device from 'expo-device';
import * as Haptics from 'expo-haptics';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImageManipulator from 'expo-image-manipulator';
import Constants from 'expo-constants';

import { getToday, checkIn, checkOut, getTrackingStatus } from '@/services';
import { startTracking, stopTracking } from '@/lib/tracking';
import { TrackingConsent } from '@/components/tracking-consent';
import { api, getErrorMessage } from '@/lib/api';
import { colors, radius, spacing, shadow, fonts } from '@/lib/theme';
import { formatDistance, formatTime } from '@/lib/format';
import { Button, Card } from '@/components/ui';
import { MiniMap } from '@/components/mini-map';

/**
 * Great-circle distance in metres. The server recomputes this and is the only
 * authority - this copy exists so the screen can tell someone they are too far
 * away BEFORE they take a selfie and get rejected.
 */
function distanceMeters(aLat: number, aLon: number, bLat: number, bLon: number) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLon - aLon);
  const lat1 = toRad(aLat);
  const lat2 = toRad(bLat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.sin(dLon / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return 2 * R * Math.asin(Math.sqrt(h));
}

type Phase = 'locating' | 'ready' | 'camera' | 'submitting' | 'done';

export default function CheckInScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const cameraRef = React.useRef<CameraView>(null);

  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [phase, setPhase] = React.useState<Phase>('locating');
  const [position, setPosition] = React.useState<Location.LocationObject | null>(null);
  const [address, setAddress] = React.useState<string | null>(null);
  const [locationError, setLocationError] = React.useState<string | null>(null);
  const [selfie, setSelfie] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<string | null>(null);
  /*
   * Which punch actually went through.
   *
   * The success screen cannot ask `isCheckout` what just happened: the punch
   * invalidates today's attendance, the refetch flips `canCheckOut` to the
   * NEXT legal punch, and the heading ends up naming the opposite of what the
   * employee just did - "Checked out" over a check-in. So the answer is frozen
   * here at the moment of the punch and read back untouched.
   */
  const [punchedOut, setPunchedOut] = React.useState(false);

  const today = useQuery({ queryKey: ['attendance', 'today'], queryFn: getToday });

  /*
   * Shares its cache with the consent card above, so this costs no extra
   * request. Only the work mode is wanted here: everybody punching from a place
   * owes a selfie, and REMOTE is the one mode that is not punching from a place.
   */
  const tracking = useQuery({
    queryKey: ['tracking', 'status'],
    queryFn: getTrackingStatus,
    retry: false,
    staleTime: 60_000,
  });
  // The server already decides which punch is legal next; trust it rather than
  // re-deriving the rule on the device.
  const isCheckout = Boolean(today.data?.canCheckOut);
  const office = today.data?.office ?? null;

  /* --- Location ---------------------------------------------------------- */

  const acquireLocation = React.useCallback(async () => {
    setLocationError(null);
    setPhase('locating');
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setLocationError(
          'Location permission was refused. Attendance cannot be recorded without it - enable location for this app in Settings.',
        );
        setPhase('ready');
        return;
      }

      const fix = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      setPosition(fix);

      // Best effort: a missing street name must not block a punch.
      try {
        const places = await Location.reverseGeocodeAsync(fix.coords);
        const place = places[0];
        if (place) {
          const parts = [place.name, place.street, place.district, place.city].filter(
            (value, index, all) => Boolean(value) && all.indexOf(value) === index,
          );
          setAddress(parts.slice(0, 3).join(', ') || null);
        }
      } catch {
        // no address is fine
      }

      setPhase('ready');
    } catch (e) {
      setLocationError(getErrorMessage(e, 'Could not read your location.'));
      setPhase('ready');
    }
  }, []);

  React.useEffect(() => {
    void acquireLocation();
  }, [acquireLocation]);

  /* --- Geofence preview --------------------------------------------------- */

  const geo = React.useMemo(() => {
    if (!position || !office) return null;
    const d = distanceMeters(
      position.coords.latitude,
      position.coords.longitude,
      Number(office.latitude),
      Number(office.longitude),
    );
    const accuracy = position.coords.accuracy ?? 0;
    // The server allows a slack equal to the reported accuracy, capped at 50 m
    // and at half the radius; mirrored here so the preview does not disagree
    // with the decision the server is about to make.
    const slack = Math.min(accuracy, 50, office.radiusMeters * 0.5);
    return {
      distance: d,
      inside: d <= office.radiusMeters + slack,
      accuracy,
      radius: office.radiusMeters,
    };
  }, [position, office]);

  /* --- Selfie ------------------------------------------------------------- */

  const openCamera = async () => {
    if (!cameraPermission?.granted) {
      const res = await requestCameraPermission();
      if (!res.granted) {
        Alert.alert(
          'Camera needed',
          'A photo is taken with each punch so HR can confirm who marked the attendance.',
        );
        return;
      }
    }
    setPhase('camera');
  };

  const capture = async () => {
    try {
      const photo = await cameraRef.current?.takePictureAsync({ quality: 0.6 });
      if (!photo?.uri) return;

      // Downscale before upload: a full-resolution phone photo is several MB,
      // which is slow on mobile data and pointless for a face thumbnail.
      const shrunk = await ImageManipulator.manipulateAsync(
        photo.uri,
        [{ resize: { width: 720 } }],
        { compress: 0.6, format: ImageManipulator.SaveFormat.JPEG },
      );
      setSelfie(shrunk.uri);
      setPhase('ready');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      setError(getErrorMessage(e, 'Could not take the photo.'));
      setPhase('ready');
    }
  };

  async function uploadSelfie(uri: string): Promise<string | undefined> {
    const form = new FormData();
    form.append('selfie', {
      uri,
      name: 'selfie.jpg',
      type: 'image/jpeg',
    } as unknown as Blob);
    form.append('punchType', isCheckout ? 'CHECK_OUT' : 'CHECK_IN');

    const { data } = await api.post('/attendance/selfie', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 45000,
    });
    return data.data.selfieUrl as string;
  }

  /* --- Submit -------------------------------------------------------------- */

  const submit = async () => {
    if (!position) {
      setError('Waiting for a location fix. Try again in a moment.');
      return;
    }
    setPhase('submitting');
    setError(null);

    try {
      let selfieUrl: string | undefined;
      if (selfie) {
        try {
          selfieUrl = await uploadSelfie(selfie);
        } catch (e) {
          // The photo is evidence, not a gate. Losing it must not cost someone
          // their attendance for the day - record the punch and say so.
          setError(`Photo could not be uploaded (${getErrorMessage(e)}). Recording the punch without it.`);
        }
      }

      const payload = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy ?? undefined,
        address: address ?? undefined,
        selfieUrl,
        isMockLocation: (position as { mocked?: boolean }).mocked ?? false,
        deviceModel: Device.modelName ?? undefined,
        osVersion: Device.osVersion ?? undefined,
        appVersion: Constants.expoConfig?.version ?? undefined,
      };

      const res = isCheckout ? await checkOut(payload) : await checkIn(payload);

      /*
       * Location sharing lives and dies with the shift.
       *
       * Started here rather than at app launch so that "we track you while you
       * are on the clock" is literally what happens - and stopped on check-out
       * immediately, without waiting for the server to refuse the next batch.
       * Either way the punch itself has already succeeded, so a failure to
       * start or stop tracking must never be reported as a failed punch.
       */
      let trackingNote: string | null = null;
      try {
        if (isCheckout) {
          await stopTracking();
        } else {
          const status = await getTrackingStatus();
          if (status.shouldTrack) {
            /*
             * Say which thing went wrong. "Tracking did not start" sends someone
             * to the wrong settings screen, and HR only ever sees the symptom -
             * an employee on shift with no trail, which looks the same whether
             * the permission was refused or the phone was in a lift.
             */
            const outcome = await startTracking(status.intervalSeconds);
            if (outcome === 'no-permission') {
              trackingNote =
                'Your role shares location with HR during the shift, but the permission is not granted. Open Settings > Apps > VedantHR > Permissions > Location and choose "Allow all the time".';
            } else if (outcome === 'failed') {
              trackingNote =
                'Location sharing could not start on this phone. Check that location is switched on, then check out and back in.';
            }
          }
        }
      } catch {
        // Tracking is secondary to the punch; never fail one for the other.
      }

      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setPunchedOut(isCheckout);
      setResult(res?.message ?? (isCheckout ? 'Checked out.' : 'Checked in.'));
      if (trackingNote) setError(trackingNote);
      setPhase('done');
      await queryClient.invalidateQueries({ queryKey: ['attendance'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(getErrorMessage(e));
      setPhase('ready');
    }
  };

  /* --- Camera view --------------------------------------------------------- */

  if (phase === 'camera') {
    return (
      <View style={styles.cameraWrap}>
        <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="front" />
        <View style={[styles.cameraTop, { paddingTop: insets.top + 10 }]}>
          <Pressable onPress={() => setPhase('ready')} hitSlop={10} style={styles.cameraClose}>
            <Ionicons name="close" size={22} color="#FFFFFF" />
          </Pressable>
          <Text style={styles.cameraHint}>Centre your face in the frame</Text>
        </View>

        <View style={styles.faceGuide} pointerEvents="none" />

        <View style={[styles.cameraBottom, { paddingBottom: insets.bottom + 26 }]}>
          <Pressable onPress={capture} style={styles.shutterOuter}>
            <View style={styles.shutterInner} />
          </Pressable>
        </View>
      </View>
    );
  }

  /* --- Success ------------------------------------------------------------- */

  if (phase === 'done') {
    return (
      <View style={[styles.flex, styles.centered, { paddingTop: insets.top }]}>
        <View style={styles.successRing}>
          <Ionicons name="checkmark" size={46} color="#FFFFFF" />
        </View>
        <Text style={styles.successTitle}>{punchedOut ? 'Checked out' : 'Checked in'}</Text>
        <Text style={styles.successBody}>{result}</Text>
        <Text style={styles.successTime}>{formatTime(new Date())}</Text>

        {/*
          Anything that went wrong AROUND the punch belongs here.
          
          This screen used to render only `result`, so the note explaining that
          location sharing could not start was written to state nothing
          displayed. The punch succeeded, the employee saw a tick, and the one
          message that would have told them to fix a permission was invisible -
          leaving HR looking at "No signal" with no way to find out why.
        */}
        {error ? (
          <View style={styles.successNote}>
            <Ionicons name="alert-circle" size={16} color={colors.warningInk} />
            <Text style={styles.successNoteText}>{error}</Text>
          </View>
        ) : null}

        <Button label="Done" onPress={() => router.back()} style={{ marginTop: 26, minWidth: 180 }} />
      </View>
    );
  }

  /* --- Main sheet ----------------------------------------------------------- */

  /*
   * Both halves of the evidence, or no punch.
   *
   * A position was always required; the selfie was not, so an attendance record
   * could be created with nothing but coordinates. Since the server now refuses
   * that, letting the button stay tappable would only turn a missing photo into
   * a failed request after the fact.
   *
   * Working from home is the exception the server also makes - there is nothing
   * to verify a face against at someone's kitchen table.
   */
  const needsSelfie = tracking.data?.workMode !== 'REMOTE';
  const blocked = Boolean(locationError) || !position || (needsSelfie && !selfie);

  return (
    <View style={styles.flex}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="chevron-down" size={24} color={colors.ink2} />
        </Pressable>
        <Text style={styles.headerTitle}>{isCheckout ? 'Check out' : 'Check in'}</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {/*
          Asked before the punch, not after: consent that arrives once tracking
          has already started is not consent.
        */}
        {!isCheckout ? <TrackingConsent /> : null}

        {/* Geofence visual */}
        {/*
          The map is the honest version of what the server is about to check:
          where the device thinks it is, how sure it is, and where the office
          geofence actually sits. A ring with a number under it asked the
          employee to take all three on trust.
        */}
        {position ? (
          <MiniMap
            latitude={position.coords.latitude}
            longitude={position.coords.longitude}
            accuracy={position.coords.accuracy}
            office={office}
            inside={geo ? geo.inside : undefined}
            loading={phase === 'locating'}
          />
        ) : (
          <View style={styles.mapPlaceholder}>
            <ActivityIndicator color={colors.brandStrong} />
            <Text style={styles.mapPlaceholderText}>
              {locationError ? 'No location yet' : 'Finding your location...'}
            </Text>
          </View>
        )}

        {phase === 'locating' ? (
          <Text style={styles.statusLead}>Finding your location...</Text>
        ) : locationError ? (
          <>
            <Text style={[styles.statusLead, { color: colors.criticalInk }]}>Location unavailable</Text>
            <Text style={styles.statusSub}>{locationError}</Text>
          </>
        ) : geo ? (
          <>
            <Text
              style={[
                styles.statusLead,
                { color: geo.inside ? colors.goodInk : colors.criticalInk },
              ]}>
              {geo.inside ? 'Inside the office area' : 'Outside the office area'}
            </Text>
            <Text style={styles.statusSub}>
              {formatDistance(Math.round(geo.distance))} from {office?.name} · allowed radius{' '}
              {geo.radius} m
            </Text>
            <Text style={styles.statusMeta}>
              GPS accurate to about {Math.round(geo.accuracy)} m
            </Text>
          </>
        ) : (
          <>
            <Text style={styles.statusLead}>Location captured</Text>
            <Text style={styles.statusSub}>
              {address ?? 'No office assigned, so no distance to check.'}
            </Text>
          </>
        )}

        {address ? (
          <Card style={styles.addressCard}>
            <Ionicons name="navigate-circle-outline" size={18} color={colors.brandStrong} />
            <Text style={styles.addressText} numberOfLines={2}>
              {address}
            </Text>
          </Card>
        ) : null}

        {/* Selfie */}
        <Card style={styles.selfieCard}>
          <View style={styles.selfieRow}>
            {selfie ? (
              <Image source={{ uri: selfie }} style={styles.selfiePreview} />
            ) : (
              <View style={styles.selfiePlaceholder}>
                <Ionicons name="person-outline" size={26} color={colors.inkMuted} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.selfieTitle}>{selfie ? 'Photo captured' : 'Take a photo'}</Text>
              <Text style={styles.selfieBody}>
                {selfie
                  ? 'This is attached to your punch as proof of identity.'
                  : 'A quick selfie confirms it is really you marking the attendance.'}
              </Text>
            </View>
          </View>
          <Button
            label={selfie ? 'Retake photo' : 'Open camera'}
            variant="outline"
            onPress={openCamera}
            icon={<Ionicons name="camera-outline" size={17} color={colors.ink} />}
            full
          />
        </Card>

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle" size={16} color={colors.criticalInk} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {locationError ? (
          <Button label="Try location again" variant="outline" onPress={acquireLocation} full />
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        {/*
          Say which of the two is missing. A greyed-out button with no reason is
          the version of this that generates a call to HR.
        */}
        {blocked && phase !== 'submitting' ? (
          <View style={styles.gateRow}>
            <Ionicons name="information-circle-outline" size={14} color={colors.inkMuted} />
            <Text style={styles.gateText}>
              {!position || locationError
                ? 'Waiting for your location — turn on GPS to continue.'
                : 'Take a selfie to continue.'}
            </Text>
          </View>
        ) : null}

        <Button
          label={isCheckout ? 'Confirm check out' : 'Confirm check in'}
          onPress={submit}
          loading={phase === 'submitting'}
          disabled={blocked}
          full
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  gateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginBottom: 8,
  },
  gateText: { fontFamily: fonts.medium, fontSize: 11.5, color: colors.inkMuted },

  flex: { flex: 1, backgroundColor: colors.plane },
  centered: { alignItems: 'center', justifyContent: 'center', padding: spacing.xl },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  headerTitle: { fontSize: 15, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink },

  body: { padding: spacing.lg, gap: spacing.md },

  mapPlaceholder: {
    width: '100%',
    height: 210,
    borderRadius: radius.lg,
    backgroundColor: colors.surface3,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  mapPlaceholderText: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.inkMuted },

  statusLead: { fontSize: 17, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.ink, textAlign: 'center' },
  statusSub: {
    fontFamily: fonts.regular, fontSize: 12,
    color: colors.ink2,
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: spacing.md,
  },
  statusMeta: { fontFamily: fonts.regular, fontSize: 10.5, color: colors.inkMuted, textAlign: 'center' },

  addressCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: spacing.md,
  },
  addressText: { flex: 1, fontSize: 12, color: colors.ink2, fontFamily: fonts.semibold, fontWeight: '600', lineHeight: 17 },

  selfieCard: { gap: spacing.md },
  selfieRow: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  selfiePreview: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.surface3 },
  selfiePlaceholder: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.surface3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selfieTitle: { fontSize: 13, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink },
  selfieBody: { fontFamily: fonts.regular, fontSize: 11, color: colors.inkMuted, lineHeight: 16, marginTop: 2 },

  errorBox: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    backgroundColor: colors.criticalTint,
    borderRadius: radius.md,
    padding: 12,
  },
  errorText: { flex: 1, fontFamily: fonts.regular, fontSize: 11.5, color: colors.criticalInk, lineHeight: 17 },

  footer: {
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },

  cameraWrap: { flex: 1, backgroundColor: '#000000' },
  cameraTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: spacing.lg,
    paddingBottom: 10,
  },
  cameraClose: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraHint: { color: '#FFFFFF', fontSize: 13, fontFamily: fonts.semibold, fontWeight: '600' },
  faceGuide: {
    position: 'absolute',
    alignSelf: 'center',
    top: '24%',
    width: 240,
    height: 310,
    borderRadius: 150,
    borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.55)',
  },
  cameraBottom: { marginTop: 'auto', alignItems: 'center' },
  shutterOuter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 4,
    borderColor: 'rgba(255,255,255,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#FFFFFF' },

  successNote: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    backgroundColor: colors.warningTint,
    borderRadius: radius.md,
    padding: 12,
    marginTop: 22,
    marginHorizontal: spacing.xl,
  },
  successNoteText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    color: colors.warningInk,
    lineHeight: 17,
  },
  successRing: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.brandStrong,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.raised,
  },
  successTitle: { fontSize: 22, fontFamily: fonts.extrabold, fontWeight: '800', color: colors.ink, marginTop: 20 },
  successBody: {
    fontFamily: fonts.regular, fontSize: 13,
    color: colors.ink2,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 19,
    paddingHorizontal: spacing.lg,
  },
  successTime: { fontSize: 12, color: colors.inkMuted, marginTop: 6, fontFamily: fonts.semibold, fontWeight: '600' },
});
