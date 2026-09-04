"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  LogIn,
  LogOut,
  Loader2,
  MapPin,
  MapPinOff,
  Clock,
  CalendarOff,
  PartyPopper,
  Plane,
  ShieldAlert,
  CheckCircle2,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  checkIn,
  checkOut,
  describeDevice,
  distanceInMeters,
  getToday,
  readPosition,
  GeoError,
  type GeoReading,
} from "@/services/attendance.service";
import { getErrorMessage } from "@/lib/api";
import { formatDuration, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PunchRejectionCode } from "@/types";

/** Remedy text per rejection code — tells the user what to actually do. */
const REJECTION_HELP: Record<PunchRejectionCode, string> = {
  GPS_UNAVAILABLE: "Turn on location services and allow this site to access your location.",
  GPS_INVALID: "Your device reported an invalid position. Restart location services.",
  MOCK_LOCATION: "Disable any mock-location or GPS-spoofing app, then try again.",
  OUTSIDE_GEOFENCE: "Move closer to the office and try again.",
  NO_OFFICE_ASSIGNED: "Ask HR to assign you to an office location.",
  SELFIE_REQUIRED: "A selfie is required before you can check in.",
  ALREADY_CHECKED_IN: "You are already checked in for today.",
  NOT_CHECKED_IN: "Check in first before checking out.",
  ALREADY_CHECKED_OUT: "Your attendance for today is already complete.",
  ON_APPROVED_LEAVE: "You are on approved leave — no attendance is needed.",
  INACTIVE_EMPLOYEE: "Your employee record is not active. Contact HR.",
};

/** Ticks once a second so the elapsed-time readout stays live. */
function useNow(active: boolean) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

export function PunchCard() {
  const queryClient = useQueryClient();
  const [geo, setGeo] = React.useState<GeoReading | null>(null);
  const [geoError, setGeoError] = React.useState<string | null>(null);
  const [locating, setLocating] = React.useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["attendance", "today"],
    queryFn: getToday,
    refetchInterval: 60_000,
    // A 400 here means the account has no employee record — retrying won't help.
    retry: false,
  });

  const isCheckedIn = Boolean(data?.attendance?.checkInAt && !data?.attendance?.checkOutAt);
  const now = useNow(isCheckedIn);

  const liveMinutes = React.useMemo(() => {
    if (!data?.attendance?.checkInAt) return data?.workedMinutes ?? 0;
    if (data.attendance.checkOutAt) return data.attendance.workedMinutes;
    return Math.max(0, Math.floor((now - new Date(data.attendance.checkInAt).getTime()) / 60000));
  }, [data, now]);

  /** Distance to the office, computed client-side for live feedback. */
  const distance = React.useMemo(() => {
    if (!geo || !data?.office) return null;
    return distanceInMeters(
      geo.latitude,
      geo.longitude,
      data.office.latitude,
      data.office.longitude,
    );
  }, [geo, data?.office]);

  const insideFence =
    distance !== null && data?.office
      ? distance <= data.office.radiusMeters + Math.min(geo?.accuracy ?? 0, 50)
      : null;

  const locate = React.useCallback(async () => {
    setLocating(true);
    setGeoError(null);
    try {
      const reading = await readPosition();
      setGeo(reading);
      return reading;
    } catch (error) {
      const message =
        error instanceof GeoError ? error.message : "Could not read your location.";
      setGeoError(message);
      throw error;
    } finally {
      setLocating(false);
    }
  }, []);

  // Ask for position as soon as a punch is possible, so the button is ready.
  React.useEffect(() => {
    if (!data) return;
    if (!data.canCheckIn && !data.canCheckOut) return;
    if (geo || geoError) return;
    void locate().catch(() => {
      /* Surfaced through geoError; the user can retry with the button. */
    });
  }, [data, geo, geoError, locate]);

  const punch = useMutation({
    mutationFn: async (kind: "in" | "out") => {
      // Always take a fresh reading — a cached one may be minutes stale.
      const reading = geo ?? (await locate());
      const payload = {
        latitude: reading.latitude,
        longitude: reading.longitude,
        accuracy: reading.accuracy,
        ...describeDevice(),
      };
      return kind === "in" ? checkIn(payload) : checkOut(payload);
    },
    onSuccess: (result) => {
      toast.success(result.message);
      void queryClient.invalidateQueries({ queryKey: ["attendance"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (error: unknown) => {
      if (error instanceof GeoError) {
        toast.error(error.message);
        return;
      }
      const code = (error as { response?: { data?: { code?: PunchRejectionCode } } })?.response
        ?.data?.code;
      const help = code ? REJECTION_HELP[code] : undefined;
      toast.error(getErrorMessage(error), { description: help });
    },
  });

  if (isLoading) {
    return <Skeleton className="h-[232px] rounded-card" />;
  }

  /**
   * Never fall through to a skeleton on error — an unresolved skeleton looks
   * identical to a hung request and leaves the page blank forever.
   */
  if (isError || !data) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
          <span className="grid size-10 place-items-center rounded-full bg-critical-tint text-critical-ink">
            <ShieldAlert className="size-5" aria-hidden />
          </span>
          <div>
            <p className="text-sm font-semibold text-ink">Cannot record attendance</p>
            <p className="mx-auto mt-1 max-w-sm text-xs text-ink-muted">
              {getErrorMessage(error)}
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  /* --- Non-working day states -------------------------------------------- */

  const blocked =
    data.holiday
      ? {
          icon: PartyPopper,
          title: data.holiday.name,
          body: "Today is a company holiday. No attendance is required.",
          tone: "brand" as const,
        }
      : data.leave && data.leave.code !== "WFH"
        ? {
            icon: Plane,
            title: `On ${data.leave.type}`,
            body: "You are on approved leave today. No attendance is required.",
            tone: "info" as const,
          }
        : data.isWeekOff && !data.attendance
          ? {
              icon: CalendarOff,
              title: "Week off",
              body: "Today is a non-working day. You can still check in if you are working.",
              tone: "default" as const,
            }
          : null;

  return (
    <Card>
      <CardContent className="pt-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          {/* Clock + status */}
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-ink-muted">
              {isCheckedIn ? "Currently working" : "Today"}
            </p>

            <p className="mt-1 text-3xl font-semibold leading-none tracking-tight text-ink tabular">
              {formatDuration(liveMinutes)}
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
              <span className="flex items-center gap-1.5 text-ink-2">
                <LogIn className="size-3.5 text-ink-muted" aria-hidden />
                In: <span className="font-medium tabular">{formatTime(data.attendance?.checkInAt)}</span>
              </span>
              <span className="flex items-center gap-1.5 text-ink-2">
                <LogOut className="size-3.5 text-ink-muted" aria-hidden />
                Out:{" "}
                <span className="font-medium tabular">{formatTime(data.attendance?.checkOutAt)}</span>
              </span>
              {data.office && (
                <span className="flex items-center gap-1.5 text-ink-muted">
                  <Clock className="size-3.5" aria-hidden />
                  Shift {data.office.shiftStart}–{data.office.shiftEnd}
                </span>
              )}
            </div>

            {data.attendance && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge
                  variant={
                    data.attendance.status === "PRESENT"
                      ? "good"
                      : data.attendance.status === "LATE"
                        ? "warning"
                        : data.attendance.status === "ABSENT"
                          ? "critical"
                          : "default"
                  }
                >
                  {data.attendance.status.replace(/_/g, " ").toLowerCase()}
                </Badge>
                {data.attendance.lateByMinutes > 0 && (
                  <Badge variant="warning">
                    {data.attendance.lateByMinutes} min late
                  </Badge>
                )}
                {data.attendance.overtimeMinutes > 0 && (
                  <Badge variant="info">
                    {formatDuration(data.attendance.overtimeMinutes)} overtime
                  </Badge>
                )}
                {data.attendance.isRegularized && <Badge variant="outline">Regularized</Badge>}
              </div>
            )}
          </div>

          {/* Punch button */}
          <div className="flex flex-col items-stretch gap-2">
            {data.canCheckIn && (
              <Button
                size="lg"
                onClick={() => punch.mutate("in")}
                disabled={punch.isPending || locating}
                className="min-w-[10rem]"
              >
                {punch.isPending || locating ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {locating ? "Locating…" : "Checking in…"}
                  </>
                ) : (
                  <>
                    <LogIn className="size-4" />
                    Check in
                  </>
                )}
              </Button>
            )}

            {data.canCheckOut && (
              <Button
                size="lg"
                variant="outline"
                onClick={() => punch.mutate("out")}
                disabled={punch.isPending || locating}
                className="min-w-[10rem]"
              >
                {punch.isPending || locating ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {locating ? "Locating…" : "Checking out…"}
                  </>
                ) : (
                  <>
                    <LogOut className="size-4" />
                    Check out
                  </>
                )}
              </Button>
            )}

            {!data.canCheckIn && !data.canCheckOut && data.attendance?.checkOutAt && (
              <div className="flex items-center gap-2 rounded-lg border border-line bg-good-tint px-3 py-2 text-xs text-good-ink">
                <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                Attendance complete for today
              </div>
            )}
          </div>
        </div>

        {/* Location state — the thing that most often blocks a punch */}
        {(data.canCheckIn || data.canCheckOut) && (
          <div className="mt-4 border-t border-line pt-3">
            {geoError ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="flex items-center gap-1.5 text-critical-ink">
                  <MapPinOff className="size-3.5 shrink-0" aria-hidden />
                  {geoError}
                </span>
                <Button size="sm" variant="outline" onClick={() => void locate()}>
                  Retry
                </Button>
              </div>
            ) : locating ? (
              <p className="flex items-center gap-1.5 text-xs text-ink-muted">
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
                Getting your location…
              </p>
            ) : geo && data.office ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                <span
                  className={cn(
                    "flex items-center gap-1.5",
                    insideFence ? "text-good-ink" : "text-critical-ink",
                  )}
                >
                  {insideFence ? (
                    <MapPin className="size-3.5 shrink-0" aria-hidden />
                  ) : (
                    <ShieldAlert className="size-3.5 shrink-0" aria-hidden />
                  )}
                  {insideFence
                    ? `Inside the office area (${Math.round(distance ?? 0)} m away)`
                    : `Outside the office area — ${Math.round(distance ?? 0)} m from ${data.office.name}`}
                </span>
                <span className="text-ink-muted tabular">
                  Accuracy ±{Math.round(geo.accuracy)} m · allowed radius{" "}
                  {data.office.radiusMeters} m
                </span>
              </div>
            ) : (
              <p className="text-xs text-ink-muted">
                Location is required to record attendance.
              </p>
            )}
          </div>
        )}

        {/* Holiday / leave / week-off notice */}
        {blocked && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-line bg-surface-2 p-3">
            <blocked.icon className="mt-0.5 size-4 shrink-0 text-ink-muted" aria-hidden />
            <div>
              <p className="text-[13px] font-medium text-ink">{blocked.title}</p>
              <p className="text-xs text-ink-muted">{blocked.body}</p>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
