import { apiGet, apiPut } from "@/lib/api";

export type SettingValueType = "STRING" | "NUMBER" | "BOOLEAN" | "JSON" | "DATE";

export interface SettingItem {
  key: string;
  label: string;
  description: string | null;
  valueType: SettingValueType;
  value: string | number | boolean | null;
  isEditable: boolean;
  isPublic: boolean;
  updatedAt: string;
  updatedBy: string | null;
}

export interface SettingGroup {
  category: string;
  label: string;
  order: number;
  description: string | null;
  settings: SettingItem[];
}

export interface OfficeLocation {
  id: string;
  name: string;
  code: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  country: string;
  postalCode: string | null;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  shiftStart: string;
  shiftEnd: string;
  graceMinutes: number;
  fullDayMinutes: number;
  halfDayMinutes: number;
  timezone: string;
  /** Days NOT worked. 0 = Sunday … 6 = Saturday. */
  weekOffDays: number[];
  isActive: boolean;
  employeeCount?: number;
}

export function getSettings() {
  return apiGet<SettingGroup[]>("/settings");
}

export function updateSettings(payload: Record<string, string | number | boolean | null>) {
  return apiPut<{ updated: number; changes: { key: string; from: string; to: string }[] }>(
    "/settings",
    payload,
  );
}

export function getOffices() {
  return apiGet<OfficeLocation[]>("/settings/offices");
}

export type OfficePayload = Partial<
  Pick<
    OfficeLocation,
    | "name"
    | "addressLine1"
    | "addressLine2"
    | "city"
    | "state"
    | "country"
    | "postalCode"
    | "latitude"
    | "longitude"
    | "radiusMeters"
    | "shiftStart"
    | "shiftEnd"
    | "graceMinutes"
    | "fullDayMinutes"
    | "halfDayMinutes"
    | "timezone"
    | "weekOffDays"
  >
>;

export function updateOffice(id: string, payload: OfficePayload) {
  return apiPut<OfficeLocation>(`/settings/offices/${id}`, payload);
}

/** 0 = Sunday, matching JS getUTCDay() and the weekOffDays column. */
export const WEEKDAYS = [
  { value: 0, short: "Sun", long: "Sunday" },
  { value: 1, short: "Mon", long: "Monday" },
  { value: 2, short: "Tue", long: "Tuesday" },
  { value: 3, short: "Wed", long: "Wednesday" },
  { value: 4, short: "Thu", long: "Thursday" },
  { value: 5, short: "Fri", long: "Friday" },
  { value: 6, short: "Sat", long: "Saturday" },
];

/** Common working-week patterns, expressed as the days that are OFF. */
export const WEEK_PRESETS = [
  { label: "Mon – Fri", description: "Saturday and Sunday off", weekOffDays: [0, 6] },
  { label: "Mon – Sat", description: "Sunday off", weekOffDays: [0] },
  { label: "All 7 days", description: "No weekly off", weekOffDays: [] },
];

export function describeWorkingWeek(weekOffDays: number[]) {
  const working = WEEKDAYS.filter((day) => !weekOffDays.includes(day.value));
  if (working.length === 0) return "No working days";
  if (working.length === 7) return "All seven days";

  // Contiguous runs read better as "Mon – Fri" than a list.
  const values = working.map((d) => d.value).sort((a, b) => a - b);
  const isContiguous = values.every((v, i) => i === 0 || v === values[i - 1] + 1);
  if (isContiguous && values.length > 2) {
    const first = WEEKDAYS.find((d) => d.value === values[0]);
    const last = WEEKDAYS.find((d) => d.value === values[values.length - 1]);
    return `${first?.short} – ${last?.short}`;
  }
  return working.map((d) => d.short).join(", ");
}
