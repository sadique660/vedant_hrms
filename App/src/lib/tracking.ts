import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as FileSystem from 'expo-file-system/legacy';
import * as Device from 'expo-device';
import * as Battery from 'expo-battery';

import { api } from '@/lib/api';

/**
 * Background location for field staff.
 *
 * The shape of this is dictated by how Android actually behaves, not by how the
 * feature reads on paper:
 *
 *   - The task must be defined at module scope. Android restarts the JS runtime
 *     to deliver a location, and a task registered inside a component would not
 *     exist yet when that happens.
 *   - Positions are queued to disk before anything is sent. Field work means
 *     basements, lifts and dead spots, and a ping that only lives in memory is
 *     gone the moment the OS reclaims the process.
 *   - A foreground service notification is mandatory. Android will not deliver
 *     background locations without one, and a person being tracked is entitled
 *     to see that it is happening.
 *
 * The server is the authority on whether tracking should run at all. This
 * module only ever asks.
 */

export const TRACKING_TASK = 'vedanthr-field-location';

/** Where queued positions wait for a working connection. */
const QUEUE_FILE = `${FileSystem.documentDirectory}pending-pings.json`;

/**
 * A full day of five-minute pings is ~200. Ten times that is a generous ceiling
 * for a long outage, and still a small file - past it the oldest are dropped,
 * because a phone that has been offline for three days has a stale trail
 * anyway and the recent positions are the ones worth keeping.
 */
const MAX_QUEUED = 2000;

export interface QueuedPing {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  speed?: number | null;
  heading?: number | null;
  batteryPercent?: number | null;
  isMockLocation?: boolean;
  recordedAt: string;
}

/* --- Queue ---------------------------------------------------------------- */

async function readQueue(): Promise<QueuedPing[]> {
  try {
    const info = await FileSystem.getInfoAsync(QUEUE_FILE);
    if (!info.exists) return [];
    const raw = await FileSystem.readAsStringAsync(QUEUE_FILE);
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    // A truncated write from a killed process should cost the queue, not the
    // ability to keep tracking.
    return [];
  }
}

async function writeQueue(pings: QueuedPing[]): Promise<void> {
  try {
    const trimmed = pings.slice(-MAX_QUEUED);
    await FileSystem.writeAsStringAsync(QUEUE_FILE, JSON.stringify(trimmed));
  } catch {
    // Nothing useful to do: the next batch will try again.
  }
}

export async function clearQueue(): Promise<void> {
  try {
    await FileSystem.deleteAsync(QUEUE_FILE, { idempotent: true });
  } catch {
    // ignored
  }
}

export async function queuedCount(): Promise<number> {
  return (await readQueue()).length;
}

/* --- Sending -------------------------------------------------------------- */

/**
 * Errors that mean "stop, and do not retry".
 *
 * The server refuses pings outside an open session or from someone who is not
 * field staff. Both are permanent for this batch, so the task shuts itself down
 * rather than retrying every five minutes against a wall.
 */
const TERMINAL_CODES = ['NO_OPEN_SESSION', 'NOT_FIELD_EMPLOYEE', 'TRACKING_DISABLED'];

async function flush(pings: QueuedPing[]): Promise<{ sent: boolean; stop: boolean }> {
  if (pings.length === 0) return { sent: true, stop: false };

  try {
    await api.post('/tracking/pings', { pings }, { timeout: 30000 });
    return { sent: true, stop: false };
  } catch (error) {
    const response = (error as { response?: { status?: number; data?: { code?: string } } }).response;
    const code = response?.data?.code;

    if (code && TERMINAL_CODES.includes(code)) {
      // The positions are not wanted; keeping them would only replay the same
      // refusal on every later batch.
      await clearQueue();
      return { sent: false, stop: true };
    }

    return { sent: false, stop: false };
  }
}

/* --- The task ------------------------------------------------------------- */

async function batteryPercent(): Promise<number | null> {
  try {
    const level = await Battery.getBatteryLevelAsync();
    return level < 0 ? null : Math.round(level * 100);
  } catch {
    return null;
  }
}

TaskManager.defineTask(TRACKING_TASK, async ({ data, error }) => {
  if (error) return;
  const locations = (data as { locations?: Location.LocationObject[] })?.locations;
  if (!locations || locations.length === 0) return;

  const battery = await batteryPercent();

  const fresh: QueuedPing[] = locations.map((l) => ({
    latitude: l.coords.latitude,
    longitude: l.coords.longitude,
    accuracy: l.coords.accuracy ?? null,
    speed: l.coords.speed ?? null,
    heading: l.coords.heading ?? null,
    batteryPercent: battery,
    isMockLocation: Boolean((l as { mocked?: boolean }).mocked),
    recordedAt: new Date(l.timestamp).toISOString(),
  }));

  // Everything queued goes out together, oldest first, so a reconnection after
  // an outage delivers the whole trail rather than only the newest point.
  const pending = [...(await readQueue()), ...fresh];
  const result = await flush(pending);

  if (result.sent) {
    await clearQueue();
  } else if (result.stop) {
    await stopTracking();
  } else {
    await writeQueue(pending);
  }
});

/* --- Control -------------------------------------------------------------- */

export async function isTracking(): Promise<boolean> {
  try {
    return await Location.hasStartedLocationUpdatesAsync(TRACKING_TASK);
  } catch {
    return false;
  }
}

export type PermissionOutcome = 'granted' | 'denied-foreground' | 'denied-background';

/**
 * Asks for location permission in the order Android requires.
 *
 * "Allow all the time" cannot be requested first - the OS only offers it once
 * foreground access has been granted, and asking in the wrong order gets an
 * automatic refusal with no dialog shown.
 */
export async function requestTrackingPermission(): Promise<PermissionOutcome> {
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (!foreground.granted) return 'denied-foreground';

  const background = await Location.requestBackgroundPermissionsAsync();
  if (!background.granted) return 'denied-background';

  return 'granted';
}

export async function startTracking(intervalSeconds: number): Promise<boolean> {
  if (!Device.isDevice) return false;
  if (await isTracking()) return true;

  const permission = await Location.getBackgroundPermissionsAsync();
  if (!permission.granted) return false;

  const intervalMs = Math.max(60, intervalSeconds) * 1000;

  await Location.startLocationUpdatesAsync(TRACKING_TASK, {
    accuracy: Location.Accuracy.Balanced,
    timeInterval: intervalMs,
    /*
     * A distance floor as well as a time floor. Someone sitting in a customer's
     * office for an hour does not need twelve identical positions, and the
     * battery saved is the difference between the app being tolerated and being
     * force-stopped.
     */
    distanceInterval: 50,
    /*
     * Android hands locations over in batches when it feels like it. Asking for
     * roughly two intervals of deferral lets it coalesce wake-ups, which is
     * much cheaper than being woken for every single fix.
     */
    deferredUpdatesInterval: intervalMs * 2,
    deferredUpdatesDistance: 100,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'VedantHR — on shift',
      notificationBody: 'Sharing your location with HR until you check out.',
      notificationColor: '#1E40AF',
    },
  });

  return true;
}

export async function stopTracking(): Promise<void> {
  try {
    if (await isTracking()) {
      await Location.stopLocationUpdatesAsync(TRACKING_TASK);
    }
  } catch {
    // Already stopped, or the task was never registered on this device.
  }
}

/**
 * Sends whatever is queued right now.
 *
 * Called when the app comes to the foreground: the phone may have been offline
 * for hours with the background task unable to deliver, and a person opening
 * the app is the best chance of a working connection anyone is going to get.
 */
export async function flushQueue(): Promise<number> {
  const pending = await readQueue();
  if (pending.length === 0) return 0;

  const result = await flush(pending);
  if (result.sent) {
    await clearQueue();
    return pending.length;
  }
  return 0;
}
