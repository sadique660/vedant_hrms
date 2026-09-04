# VedantHR — Employee Mobile App

The employee-facing half of VedantHR, built with Expo (React Native) and talking
to the same backend and database as the web portal.

Employees get: sign in, a dashboard, attendance check-in/out with GPS and a
selfie, leave (balances, history, applying), payslips, the holiday calendar, the
notice board, and their profile.

---

## What it talks to

The app is a client of the existing API — it has no database of its own.

```
App (phone)  ──HTTP──▶  backend (:5000)  ──▶  PostgreSQL (hrms_db)
                              ▲
frontend (web, :3000) ────────┘
```

Because it is the same API, anything an employee does in the app appears in the
HR portal immediately, and vice versa.

---

## Configure the server address

`.env` in this folder:

```
EXPO_PUBLIC_API_URL=http://192.168.29.148:5000/api/v1
```

**This must be the LAN address of the machine running the backend.** A phone
cannot reach `localhost` — that resolves to the phone itself. Find the address
with `ipconfig` (look for the Wi-Fi adapter's IPv4 address) and put it here,
then rebuild.

In development the app falls back to deriving the host from the Metro bundler
automatically, so it usually follows your laptop between networks without an
edit. A release APK has no bundler, so `.env` is what it uses.

The phone and the server must be on **the same Wi-Fi**.

---

## Run it in development

```bash
cd App
npm install
npx expo start
```

Then either scan the QR code with Expo Go, or press `a` to launch on a connected
device or emulator.

Because the app uses the camera, location and secure storage, Expo Go may not be
enough for the full check-in flow. For that, build and install the dev client:

```bash
npx expo run:android
```

---

## Build the APK

```bash
cd App/android
./gradlew assembleRelease
```

The file lands at:

```
App/android/app/build/outputs/apk/release/app-release.apk
```

Copy it to a phone and install it (Android will ask you to allow installing from
an unknown source — this is expected for an APK that did not come from Play).

To rebuild after changing JavaScript, `assembleRelease` is enough. After
changing `app.json`, permissions or native dependencies, run
`npx expo prebuild --platform android --clean` first.

### Signing

The release build currently uses Expo's generated debug keystore, which is fine
for internal distribution and testing. Before publishing to Play, generate a real
upload keystore and point `android/app/build.gradle` at it — an APK signed with
the debug key cannot be updated later by one signed with a real key, so do this
before the first real release, not after.

---

## Two settings that will bite you if changed carelessly

**Cleartext HTTP is enabled.** The API is served over plain `http://` on the
office LAN, and Android 9+ blocks cleartext in release builds — without this
every request fails with no visible error. It is switched on in `app.json` via
`expo-build-properties`. **Turn it off once the API is behind HTTPS.**

**Tokens live in the OS keystore.** `expo-secure-store`, not AsyncStorage. The
refresh token is a long-lived credential; on a rooted or backed-up device, plain
storage is readable. Do not "simplify" this.

---

## Layout

```
src/
  app/                  file-based routes (expo-router)
    _layout.tsx         providers + the auth gate
    login.tsx
    (tabs)/             the two bottom-bar destinations
      _layout.tsx       custom tab bar with the raised check-in button
      index.tsx         dashboard
      menu.tsx
    check-in.tsx        modal: location + selfie + punch
    attendance.tsx      punch history
    leave/              balances, requests, apply
    payslips.tsx
    payslip/[id].tsx
    holidays.tsx
    notices.tsx
    profile.tsx
  components/
    ui/index.tsx        Card, Button, Badge, EmptyState, ...
    screen-header.tsx
  lib/
    api.ts              axios instance, token refresh, error messages
    theme.ts            design tokens, shared with the web palette
    types.ts
    format.ts
  services/index.ts     one function per endpoint
  store/auth.ts         zustand auth store
```

---

## Notes on the attendance flow

Check-in captures **location** and a **selfie**, then posts the punch.

- The geofence result shown on screen is computed on the device purely so the
  employee is told *before* taking a selfie that they are out of range. The
  server recomputes it and is the only authority.
- The selfie is uploaded separately (`POST /attendance/selfie`) and the returned
  URL is attached to the punch. Split deliberately: a flaky upload on mobile data
  can be retried without losing the employee's place in the flow.
- If the photo fails to upload, **the punch still goes through** and the screen
  says so. Evidence is not a gate — losing a photo must not cost someone their
  attendance for the day.
- Field-mode employees (sales, service) are not fenced. They punch from wherever
  they are, and location plus GPS accuracy plus selfie is recorded instead. See
  the `WorkMode` notes in the backend.

### Not built yet

- **Face *recognition*** — the app captures a selfie as photographic evidence and
  the device's own biometric unlock can be added, but it does not verify that
  the face matches the employee on file. That needs either an on-device ML model
  or a third-party matching service, and is a separate piece of work.
- **Background location tracking** for field staff during the shift. The
  permissions here are foreground-only on purpose.
- **Push notifications.**
