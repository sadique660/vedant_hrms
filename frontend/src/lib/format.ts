/** Display formatters. All amounts are INR; all dates render in en-IN. */

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const inrPrecise = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const plainNumber = new Intl.NumberFormat("en-IN");

export function formatCurrency(value: number | string | null | undefined, precise = false) {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return "—";
  return precise ? inrPrecise.format(amount) : inr.format(amount);
}

/** Indian-notation short form: 7,84,825 → "₹7.85L", 12,00,000 → "₹1.2Cr". */
export function formatCurrencyCompact(value: number | string | null | undefined) {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return "—";
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";

  if (abs >= 1_00_00_000) return `${sign}₹${(abs / 1_00_00_000).toFixed(2)}Cr`;
  if (abs >= 1_00_000) return `${sign}₹${(abs / 1_00_000).toFixed(2)}L`;
  if (abs >= 1_000) return `${sign}₹${(abs / 1_000).toFixed(1)}K`;
  return `${sign}₹${abs.toFixed(0)}`;
}

export function formatNumber(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return plainNumber.format(Number(value));
}

export function formatPercent(value: number | null | undefined, decimals = 0) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return `${Number(value).toFixed(decimals)}%`;
}

function toDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "30 Oct, 2025" */
export function formatDate(value: string | Date | null | undefined) {
  const date = toDate(value);
  if (!date) return "—";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/** "30 Oct" — for axis ticks and compact ranges. */
export function formatDateShort(value: string | Date | null | undefined) {
  const date = toDate(value);
  if (!date) return "—";
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

/** "1 Oct - 30 Oct, 2025", collapsing a shared month or year. */
export function formatDateRange(
  start: string | Date | null | undefined,
  end: string | Date | null | undefined,
) {
  const from = toDate(start);
  const to = toDate(end);
  if (!from || !to) return "—";

  const sameYear = from.getFullYear() === to.getFullYear();
  const fromLabel = from.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
  const toLabel = to.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return `${fromLabel} - ${toLabel}`;
}

/** "09:34 AM" */
export function formatTime(value: string | Date | null | undefined) {
  const date = toDate(value);
  if (!date) return "—";
  return date.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

/** 512 → "8h 32m" */
export function formatDuration(minutes: number | null | undefined) {
  if (minutes === null || minutes === undefined || !Number.isFinite(Number(minutes))) return "—";
  const total = Math.max(0, Math.round(Number(minutes)));
  return `${Math.floor(total / 60)}h ${String(total % 60).padStart(2, "0")}m`;
}

/** "2 days ago" / "in 3 hours" */
export function formatRelative(value: string | Date | null | undefined) {
  const date = toDate(value);
  if (!date) return "—";

  const rtf = new Intl.RelativeTimeFormat("en-IN", { numeric: "auto" });
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["week", 604_800],
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];

  for (const [unit, secondsPerUnit] of units) {
    if (Math.abs(seconds) >= secondsPerUnit) {
      return rtf.format(Math.round(seconds / secondsPerUnit), unit);
    }
  }
  return rtf.format(seconds, "second");
}

/** "Jordan Lee" → "JL". Falls back to a single letter for mononyms. */
export function getInitials(name: string | null | undefined) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Time-of-day greeting, from the viewer's own clock. */
export function greetingForNow(date: Date = new Date()) {
  const hour = date.getHours();
  if (hour < 5) return "Working late";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** "Tuesday, 28 July 2026" — the full date beside the greeting. */
export function formatDayLong(date: Date = new Date()) {
  return date.toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/**
 * Readable name for an account with no linked employee record (the seeded
 * superadmin, service accounts). "jordan.lee@x" → "Jordan Lee", "hr@x" → "HR".
 */
export function deriveNameFromEmail(email: string | null | undefined) {
  if (!email) return "there";
  const local = email.split("@")[0];
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) =>
      // Short all-alpha fragments are almost always initialisms (hr, it, ops).
      part.length <= 3 ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join(" ");
}

/** "HR_ADMIN" → "HR Admin", "WORK_FROM_HOME" → "Work From Home" */
export function humanizeEnum(value: string | null | undefined) {
  if (!value) return "—";
  return value
    .split("_")
    .map((word) =>
      word === "HR" || word === "IT" ? word : word.charAt(0) + word.slice(1).toLowerCase(),
    )
    .join(" ");
}
