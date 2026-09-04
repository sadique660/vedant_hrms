import { api, apiGet, apiPost, apiPut } from "@/lib/api";
import type {
  ApiResponse,
  AttendanceHistory,
  AttendanceRecord,
  DailyRoster,
  PaginationMeta,
  RegularizationRequest,
  TodayAttendance,
} from "@/types";

export interface PunchPayload {
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  isMockLocation?: boolean;
  address?: string;
  selfieUrl?: string;
  deviceId?: string;
  deviceModel?: string;
  osVersion?: string;
  appVersion?: string;
  isWorkFromHome?: boolean;
  remarks?: string;
}

export interface PunchResult extends AttendanceRecord {
  distanceMeters: number | null;
  message: string;
}

export function checkIn(payload: PunchPayload) {
  return apiPost<PunchResult>("/attendance/checkin", payload);
}

export function checkOut(payload: PunchPayload) {
  return apiPost<PunchResult>("/attendance/checkout", payload);
}

export function getToday() {
  return apiGet<TodayAttendance>("/attendance/today");
}

export async function getHistory(params: {
  page?: number;
  limit?: number;
  from?: string;
  to?: string;
  status?: string;
}) {
  const { data } = await api.get<ApiResponse<AttendanceHistory>>("/attendance/history", {
    params,
  });
  return { ...data.data, meta: data.meta as PaginationMeta };
}

export function getDailyRoster(params: {
  date?: string;
  departmentId?: string;
  status?: string;
  search?: string;
}) {
  return apiGet<DailyRoster>("/attendance/daily", { params });
}

export function requestRegularization(payload: {
  date: string;
  requestedCheckIn?: string;
  requestedCheckOut?: string;
  requestedStatus?: string;
  reason: string;
}) {
  return apiPost<RegularizationRequest>("/attendance/regularization", payload);
}

export async function listRegularizations(params: {
  page?: number;
  limit?: number;
  status?: string;
  scope?: "mine" | "all";
}) {
  const { data } = await api.get<ApiResponse<RegularizationRequest[]>>(
    "/attendance/regularization",
    { params },
  );
  return { items: data.data, meta: data.meta as PaginationMeta };
}

export function approveRegularization(id: string, reviewNote?: string) {
  return apiPut(`/attendance/regularization/${id}/approve`, { reviewNote });
}

export function rejectRegularization(id: string, reviewNote?: string) {
  return apiPut(`/attendance/regularization/${id}/reject`, { reviewNote });
}

/* --- Browser geolocation --------------------------------------------------- */

export interface GeoReading {
  latitude: number;
  longitude: number;
  accuracy: number;
}

export class GeoError extends Error {
  constructor(
    message: string,
    readonly code: "UNSUPPORTED" | "DENIED" | "UNAVAILABLE" | "TIMEOUT",
  ) {
    super(message);
    this.name = "GeoError";
  }
}

/**
 * Reads the device's position.
 *
 * `enableHighAccuracy` matters here: without it the browser may return a
 * coarse network-derived fix that is hundreds of metres off, which would fail
 * the office geofence for someone standing inside the building.
 */
export function readPosition(timeoutMs = 15_000): Promise<GeoReading> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new GeoError("This device does not support location services.", "UNSUPPORTED"));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        }),
      (error) => {
        switch (error.code) {
          case error.PERMISSION_DENIED:
            reject(
              new GeoError(
                "Location permission was denied. Allow it in your browser settings to check in.",
                "DENIED",
              ),
            );
            break;
          case error.POSITION_UNAVAILABLE:
            reject(
              new GeoError("Your location could not be determined. Is GPS on?", "UNAVAILABLE"),
            );
            break;
          default:
            reject(
              new GeoError("Timed out while getting your location. Try again.", "TIMEOUT"),
            );
        }
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
  });
}

/** Best-effort device fingerprint for the buddy-punching audit trail. */
export function describeDevice(): Pick<
  PunchPayload,
  "deviceId" | "deviceModel" | "osVersion" | "appVersion"
> {
  if (typeof window === "undefined") return {};

  const KEY = "vh_device_id";
  let deviceId = window.localStorage.getItem(KEY);
  if (!deviceId) {
    deviceId = `web-${crypto.randomUUID()}`;
    window.localStorage.setItem(KEY, deviceId);
  }

  return {
    deviceId,
    deviceModel: navigator.userAgent.slice(0, 160),
    osVersion: navigator.platform || undefined,
    appVersion: "web-1.0.0",
  };
}

/** Metres between two coordinates (haversine) — mirrors the server check. */
export function distanceInMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371008.8;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
