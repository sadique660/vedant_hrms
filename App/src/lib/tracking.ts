import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as FileSystem from 'expo-file-system/legacy';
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

/* --- Diagnostics ---------------------------------------------------------- */

/**
 * A running record of what the background task has actually managed to do.
 *
 * Everything in this module fails quietly by design - a location task that
 * throws gets killed by the OS, so each step swallows its error and waits for
 * the next delivery. The cost is that "HR sees no trail" has half a dozen
 * causes that look identical from every side: the OS never handed us a fix,
 * the fixes never reached the server, the server refused them, or it took them
 * and dropped them. Nobody holding the phone can tell which, and neither can
 * anyone reading the database.
 *
 * So the outcome of each step is written down. It lives in a file rather than
 * memory because the interesting failures happen in the headless runtime that
 * Android spins up to deliver a location, which shares nothing with the app
 * process the employee is looking at.
 */
const STATE_FILE = `${FileSystem.documentDirectory}tracking-state.json`;

/**
 * Bumped by hand whenever the options passed to startLocationUpdatesAsync
 * change in a way a running task needs to pick up.
 *
 * A task registration outlives the app that created it - installing over an
 * existing app keeps its data - so a phone can keep running with the options
 * from whenever it first checked in. This is how a restart is triggered for
 * exactly those phones, and only those: comparing a stored number is cheap,
 * where restarting unconditionally meant tearing the foreground service down
 * and rebuilding it on every single launch.
 */
const TRACKING_OPTIONS_VERSION = 2;

export interface TrackingState {
  /** The options version the running task was registered with. */
  optionsVersion: number | null;
  /** The cadence tracking was started with, enforced by the task itself. */
  intervalSeconds: number | null;
  /** When Android last handed the task a position. */
  lastFixAt: string | null;
  /** How many positions have been delivered since tracking was last started. */
  fixCount: number;
  /** When a batch last reached the server. */
  lastSentAt: string | null;
  /** How many positions that batch carried. */
  lastSentCount: number;
  /** Why the last send failed, in words a person can act on. */
  lastError: string | null;
  lastErrorAt: string | null;
}

const EMPTY_STATE: TrackingState = {
  optionsVersion: null,
  intervalSeconds: null,
  lastFixAt: null,
  fixCount: 0,
  lastSentAt: null,
  lastSentCount: 0,
  lastError: null,
  lastErrorAt: null,
};

export async function getTrackingState(): Promise<TrackingState> {
  try {
    const info = await FileSystem.getInfoAsync(STATE_FILE);
    if (!info.exists) return { ...EMPTY_STATE };
    return { ...EMPTY_STATE, ...JSON.parse(await FileSystem.readAsStringAsync(STATE_FILE)) };
  } catch {
    return { ...EMPTY_STATE };
  }
}

async function recordState(patch: Partial<TrackingState>): Promise<void> {
  try {
    const next = { ...(await getTrackingState()), ...patch };
    await FileSystem.writeAsStringAsync(STATE_FILE, JSON.stringify(next));
  } catch {
    // Diagnostics must never be the reason tracking stops.
  }
}

/** Cleared when tracking starts, so the counts describe the current shift. */
async function resetState(): Promise<void> {
  try {
    await FileSystem.writeAsStringAsync(STATE_FILE, JSON.stringify(EMPTY_STATE));
  } catch {
    // ignored
  }
}

/**
 * Whether a task that is already running needs restarting to pick up options
 * this build would pass. False for the overwhelmingly common case, which is
 * the point.
 */
export async function needsRestart(): Promise<boolean> {
  return (await getTrackingState()).optionsVersion !== TRACKING_OPTIONS_VERSION;
}

/**
 * Turns a failed request into something worth putting in front of a person.
 *
 * The status code matters more than the message here: a 401 is a signed-out
 * app, a 403 is the server refusing this employee, and no response at all is
 * the network. Those need three different actions from whoever is holding the
 * phone.
 */
function describeError(error: unknown): string {
  const e = error as {
    message?: string;
    code?: string;
    response?: { status?: number; data?: { code?: string; message?: string } };
  };

  if (e.response) {
    const { status, data } = e.response;
    return `${status} ${data?.code ?? ''} ${data?.message ?? ''}`.replace(/\s+/g, ' ').trim();
  }
  if (e.code === 'ECONNABORTED') return 'Timed out reaching the server';
  return e.message ? `No response: ${e.message}` : 'No response from the server';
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
    const { data } = await api.post('/tracking/pings', { pings }, { timeout: 30000 });

    /*
     * The server reports how many it actually stored, and that is not always
     * how many were sent - positions stamped before the session opened, or far
     * enough in the future to suggest a wrong clock, are counted as skipped.
     * Recording the accepted figure rather than the sent one is the difference
     * between "delivered" and "delivered and kept".
     */
    const accepted = (data as { data?: { accepted?: number } })?.data?.accepted;
    await recordState({
      lastSentAt: new Date().toISOString(),
      lastSentCount: typeof accepted === 'number' ? accepted : pings.length,
      lastError:
        typeof accepted === 'number' && accepted === 0 && pings.length > 0
          ? 'The server accepted the request but stored nothing. Check the date and time on this phone.'
          : null,
      lastErrorAt: null,
    });

    return { sent: true, stop: false };
  } catch (error) {
    const response = (error as { response?: { status?: number; data?: { code?: string } } }).response;
    const code = response?.data?.code;

    await recordState({ lastError: describeError(error), lastErrorAt: new Date().toISOString() });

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

/**
 * Sends one position straight away, without waiting for the interval.
 *
 * `startLocationUpdatesAsync` schedules the first delivery a full interval
 * away, so for five minutes after a check-in the app said "waiting for the
 * first position" and HR's map said "no positions recorded" - the exact pair
 * of messages that a genuinely broken tracker also produces. Nobody could tell
 * a healthy first five minutes from a failure, which is precisely the
 * confusion this whole feature keeps running into.
 *
 * A one-shot fix collapses that window. It also proves the chain end to end -
 * permission, fix, network, server - at the moment tracking starts, rather
 * than an interval later when whoever pressed the button has put the phone
 * away.
 *
 * Fire-and-forget on purpose: a punch must never wait on a GPS lock, and any
 * failure here is recorded for the diagnostics panel rather than raised.
 */
async function reportPositionNow(): Promise<void> {
  try {
    const location = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });

    const ping: QueuedPing = {
      latitude: location.coords.latitude,
      longitude: location.coords.longitude,
      accuracy: location.coords.accuracy ?? null,
      speed: location.coords.speed ?? null,
      heading: location.coords.heading ?? null,
      batteryPercent: await batteryPercent(),
      isMockLocation: Boolean((location as { mocked?: boolean }).mocked),
      recordedAt: new Date(location.timestamp).toISOString(),
    };

    const previous = await getTrackingState();
    await recordState({
      lastFixAt: new Date().toISOString(),
      fixCount: previous.fixCount + 1,
    });

    const pending = [...(await readQueue()), ping];
    const result = await flush(pending);

    if (result.sent) await clearQueue();
    else if (!result.stop) await writeQueue(pending);
  } catch (error) {
    await recordState({
      lastError: `Could not read this phone's position: ${(error as Error).message}`,
      lastErrorAt: new Date().toISOString(),
    });
  }
}

/**
 * True while a task run is in flight.
 *
 * Android can deliver positions far faster than the interval asked for:
 * location requests are shared across the device, so a fix another app
 * triggered is handed to every listener, and distanceInterval is 0 so none are
 * filtered out. Without this, runs overlap and race on the same queue file -
 * two of them reading the same pending batch, sending it twice, and writing
 * back over each other.
 */
let taskInFlight = false;

/**
 * Whether enough time has passed since the last accepted position.
 *
 * The OS interval is a request, not a promise, and the excess is not free: each
 * delivery is a file read, a file write and an upload. Enforcing the cadence
 * here as well means a chatty device costs the same as a quiet one, and the
 * server sees the trail it was configured for rather than whatever Android felt
 * like producing.
 */
function isTooSoon(state: TrackingState): boolean {
  if (!state.lastFixAt || !state.intervalSeconds) return false;
  const elapsed = Date.now() - new Date(state.lastFixAt).getTime();
  // 80%: a fix arriving slightly early is the one that was asked for.
  return elapsed < state.intervalSeconds * 1000 * 0.8;
}

TaskManager.defineTask(TRACKING_TASK, async ({ data, error }) => {
  /*
   * An error here is the OS telling us why it cannot give us a position -
   * location switched off at the system level, or the service killed. It was
   * discarded, which made a phone that Android had stopped talking to
   * indistinguishable from one that was simply sitting still.
   */
  if (error) {
    await recordState({
      lastError: `Android reported: ${error.message}`,
      lastErrorAt: new Date().toISOString(),
    });
    return;
  }

  const locations = (data as { locations?: Location.LocationObject[] })?.locations;
  if (!locations || locations.length === 0) return;

  if (taskInFlight) return;
  taskInFlight = true;

  try {
  const previous = await getTrackingState();
  if (isTooSoon(previous)) return;
  await recordState({
    lastFixAt: new Date().toISOString(),
    fixCount: previous.fixCount + locations.length,
  });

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
  } catch {
    /*
     * A background task must never be able to take the app down with it. Every
     * step below already handles its own failures; this is the backstop for the
     * one nobody thought of.
     */
  } finally {
    taskInFlight = false;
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

/** Why tracking could not start, for a message worth showing someone. */
export type StartOutcome = 'started' | 'restarted' | 'no-permission' | 'failed';

export async function startTracking(intervalSeconds: number): Promise<StartOutcome> {
  const permission = await Location.getBackgroundPermissionsAsync();
  if (!permission.granted) return 'no-permission';

  /*
   * Always re-register, even when updates are already running.
   *
   * A task registration outlives the app that created it: it survives an
   * upgrade, because installing over an existing app keeps its data. An earlier
   * version returned early on "already running", which meant a phone carried on
   * with whatever options were in force the first time it ever checked in - so
   * a fix to those options could be shipped, installed, and have no effect at
   * all, on exactly the devices that needed it.
   *
   * The interval is server-driven too, so "already running" was never a reason
   * to skip: it is a reason to restart with what the server says now.
   */
  const wasRunning = await isTracking();
  if (wasRunning) await stopTracking();

  const intervalMs = Math.max(60, intervalSeconds) * 1000;

  try {
    await Location.startLocationUpdatesAsync(TRACKING_TASK, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: intervalMs,
      /*
       * Time is the only trigger. This is deliberate and was once wrong.
       *
       * distanceInterval becomes setMinUpdateDistanceMeters() on the platform
       * location request, and it does not soften the timer - it overrides it.
       * At 50m a phone that has not moved emits nothing at all, so an employee
       * parked at a customer for two hours simply disappears from the map, and
       * a stationary one never appears on it. That is indistinguishable from a
       * dead battery, which is the one thing this feature must not be.
       *
       * Repeated positions from someone sitting still are the point: they are
       * how HR knows the phone is alive and where it is.
       *
       * The zero is explicit, not omitted: Accuracy.Balanced defaults this to
       * 100m, so leaving it out is just as broken and far harder to spot.
       */
      distanceInterval: 0,
      /*
       * No deferred updates. They exist to batch deliveries and save wake-ups,
       * but the foreground service is keeping this process alive regardless, so
       * the saving is marginal - while the cost is a second mechanism that can
       * quietly delay a position beyond the cadence HR was promised.
       */
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'VedantHR — on shift',
        notificationBody: 'Sharing your location with HR until you check out.',
        notificationColor: '#1E40AF',
      },
    });
    /*
     * Cleared only for a genuinely new session, never for a restart.
     *
     * A restart happens on the first foreground of every launch - which is
     * exactly when someone opens the app to find out why nothing is being
     * reported. Wiping the record there would erase the error they came to
     * read, every single time they looked.
     */
    if (!wasRunning) await resetState();
    await recordState({ optionsVersion: TRACKING_OPTIONS_VERSION, intervalSeconds });

    /*
     * Only for a genuinely new session, and never on a restart.
     *
     * This used to run on every call, and every app launch called this to
     * re-register the task - so opening the app tore down the foreground
     * service, rebuilt it, and fired a GPS request, all while the dashboard
     * was mounting. On ColorOS that was enough to put the app into a crash
     * loop. A new session is the only moment the immediate position is worth
     * anything anyway: on a restart there is already a trail.
     */
    if (!wasRunning) void reportPositionNow();

    return wasRunning ? 'restarted' : 'started';
  } catch (error) {
    await recordState({
      lastError: `Could not start location updates: ${(error as Error).message}`,
      lastErrorAt: new Date().toISOString(),
    });
    return 'failed';
  }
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
