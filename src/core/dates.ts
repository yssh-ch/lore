const pad = (value: number) => String(value).padStart(2, '0');

/** Calendar date in the local time zone, YYYY-MM-DD. */
export function localDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Whole days from one calendar date to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** ISO 8601 timestamp with the local offset: 2026-11-26T10:12:00+05:30. */
export function localTimestamp(date: Date, offsetMinutes = -date.getTimezoneOffset()): string {
  const local = new Date(date.getTime() + offsetMinutes * 60_000).toISOString().slice(0, 19);
  const offset = Math.abs(offsetMinutes);
  const sign = offsetMinutes < 0 ? '-' : '+';
  return `${local}${sign}${pad(Math.floor(offset / 60))}:${pad(offset % 60)}`;
}

/** Whole days that have passed since a timestamp; 0 for one in the future. */
export function daysSince(timestamp: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - Date.parse(timestamp)) / 86_400_000));
}

/** A calendar date some days before or after another. */
export function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** ISO 8601 week of a calendar date: 2026-W48. */
export function isoWeek(date: string): string {
  // The week belongs to the year that holds its Thursday.
  const day = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
  const thursday = shiftDate(date, 4 - day);
  const year = thursday.slice(0, 4);
  const week = Math.floor(daysBetween(`${year}-01-01`, thursday) / 7) + 1;
  return `${year}-W${pad(week)}`;
}
