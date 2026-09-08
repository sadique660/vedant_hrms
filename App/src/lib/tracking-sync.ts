import * as React from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { getTrackingStatus } from '@/services';
import { flushQueue, isTracking, needsRestart, startTracking, stopTracking } from '@/lib/tracking';

/**
 * Keeps the phone's background task in step with what the server says.
 *
 * Check-in was the only thing that ever started tracking, which quietly made
 * "checked in" and "reporting" two different states that HR could not tell
 * apart. Everything below is a way for a shift to lose its tracker without the
 * employee doing anything wrong:
 *
 *   - The phone was rebooted, or the app force-stopped from the task switcher
 *     or by a battery optimiser. Android does not bring the location service
 *     back on its own.
 *   - The app was reinstalled or updated mid-shift.
 *   - Permission was granted from the consent card AFTER the punch, so the
 *     start attempt at check-in had already failed.
 *
 * In each case the server still has an open session, so the correct answer is
 * simply to start again - which is what this does, every time the app is
 * opened or brought back to the foreground.
 */

/*
 * A running tracker is left alone unless its options are out of date.
 *
 * The first version of this restarted the task on the first sync of every
 * launch, to cover a phone still running options registered by an older build
 * - a registration survives an upgrade, because installing over an app keeps
 * its data. That was the right problem and much too broad a fix: it meant
 * every launch stopped the location foreground service and started it again,
 * with a GPS request behind it, while the dashboard was mounting. On ColorOS
 * that was enough to crash the app on open, repeatedly.
 *
 * The options now carry a version. A phone whose running task predates the
 * current one restarts exactly once; every other launch touches nothing.
 */

async function sync(): Promise<void> {
  /*
   * The queue first, and outside the status call.
   *
   * Positions can be sitting on disk from a spell with no connection, and the
   * person opening the app is the best chance of a working one anyone is going
   * to get. It must not be conditional on the status request succeeding - a
   * flaky network is exactly when there is something queued.
   */
  try {
    await flushQueue();
  } catch {
    // Still queued; the next foreground or ping will try again.
  }

  let status;
  try {
    status = await getTrackingStatus();
  } catch {
    // Offline, or the server is asleep. Leave whatever is running alone rather
    // than guessing - stopping a live tracker over a failed request would be
    // the worst possible reading of "we don't know".
    return;
  }

  try {
    const running = await isTracking();

    if (status.shouldTrack) {
      if (!running || (await needsRestart())) {
        await startTracking(status.intervalSeconds);
      }
    } else if (running) {
      // Checked out, moved off field work, or tracking switched off centrally.
      await stopTracking();
    }
  } catch {
    // Nothing useful to do here; the next foreground retries.
  }
}

/** Runs the sync on mount and on every return to the foreground. */
export function useTrackingSync(enabled: boolean): void {
  React.useEffect(() => {
    if (!enabled) return;

    void sync();

    const subscription = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') void sync();
    });

    return () => subscription.remove();
  }, [enabled]);
}
