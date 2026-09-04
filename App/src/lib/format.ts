import dayjs from 'dayjs';

export function formatCurrency(value: number | string | null | undefined, compact = false) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '-';
  if (compact && Math.abs(n) >= 100000) {
    return `Rs ${(n / 100000).toFixed(2)}L`;
  }
  return `Rs ${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export function formatDate(value: string | Date | null | undefined) {
  if (!value) return '-';
  return dayjs(value).format('DD MMM YYYY');
}

export function formatDateShort(value: string | Date | null | undefined) {
  if (!value) return '-';
  return dayjs(value).format('DD MMM');
}

export function formatTime(value: string | Date | null | undefined) {
  if (!value) return '--:--';
  return dayjs(value).format('hh:mm A');
}

/** "7h 42m" - the shape a person reads a worked day in. */
export function formatDuration(minutes: number | null | undefined) {
  const m = Math.max(0, Math.round(Number(minutes ?? 0)));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

export function getInitials(name: string | null | undefined) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? '').join('') || '?';
}

export function humanize(value: string | null | undefined) {
  if (!value) return '-';
  return value
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
}

export function greeting(date = new Date()) {
  const h = date.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/** Metres read better than a bare number once past a kilometre. */
export function formatDistance(meters: number | null | undefined) {
  if (meters === null || meters === undefined) return null;
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}
