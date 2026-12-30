/** Dates are plain "YYYY-MM-DD" strings, so time zones and DST never shift a day. */
const DAY = 86_400_000;

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);

export function toIso(local: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${local.getFullYear()}-${p(local.getMonth() + 1)}-${p(local.getDate())}`;
}

export function addDays(iso: string, days: number): string {
  return new Date(utc(iso).getTime() + days * DAY).toISOString().slice(0, 10);
}

export function weekday(iso: string): string {
  return WEEKDAYS[utc(iso).getUTCDay()]!;
}

/** First day of the week containing `iso`; `firstDay` is 0 (Sunday) to 6 (Saturday). */
export function startOfWeek(iso: string, firstDay: number): string {
  return addDays(iso, -((utc(iso).getUTCDay() - firstDay + 7) % 7));
}

export function weekDates(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function formatDate(iso: string, options: Intl.DateTimeFormatOptions): string {
  return utc(iso).toLocaleDateString(undefined, { ...options, timeZone: "UTC" });
}

/** A week someone was looking at, and which week was the current one at the time. */
export interface ViewedWeek { week: string; current: string }

/** The week to show again: the same one, unless it has ended since. */
export function weekToShow(viewed: ViewedWeek | null | undefined, current: string): string {
  if (!viewed?.week) return current;
  return viewed.week < current && viewed.current !== current ? current : viewed.week;
}
