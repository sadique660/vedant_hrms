import { apiGet, apiPost } from "@/lib/api";

export interface LocationPing {
  id: string;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  speed: number | null;
  heading: number | null;
  batteryPercent: number | null;
  isMockLocation: boolean;
  /** When the handset fixed the position. */
  recordedAt: string;
  /** When the server received it — later for pings queued while offline. */
  receivedAt: string;
}

export interface LiveBoardEntry {
  id: string;
  employeeCode: string;
  fullName: string;
  photoUrl: string | null;
  phone: string | null;
  department: string | null;
  designation: string | null;
  checkInAt: string;
  lastPing: LocationPing | null;
  /** Nothing has arrived recently — the phone is off, asleep or out of signal. */
  isStale: boolean;
}

export interface EmployeeTrail {
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    photoUrl: string | null;
    phone: string | null;
    workMode: "OFFICE" | "FIELD" | "REMOTE";
    department: string | null;
    designation: string | null;
    office: { name: string; latitude: number | null; longitude: number | null } | null;
  };
  date: string;
  /** False for office and remote staff, or when tracking is switched off. */
  isTrackable: boolean;
  session: {
    checkInAt: string | null;
    checkOutAt: string | null;
    status: string;
    isOpen: boolean;
  } | null;
  /** Only present for an open session today. */
  live: LocationPing | null;
  isStale: boolean;
  trail: LocationPing[];
  distanceMeters: number;
  retentionDays: number;
}

/** Everyone on shift right now, with their last known position. */
export function getLiveBoard() {
  return apiGet<{ onShift: number; employees: LiveBoardEntry[] }>("/tracking/live");
}

/** One employee's positions for a day. Defaults to today. */
export function getEmployeeTrail(employeeId: string, date?: string) {
  return apiGet<EmployeeTrail>(`/tracking/employees/${employeeId}`, {
    params: date ? { date } : undefined,
  });
}

export function purgeExpiredTrails() {
  return apiPost<{ deleted: number; cutoff: string }>("/tracking/purge");
}
