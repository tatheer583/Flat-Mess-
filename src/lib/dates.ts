import type { DayKey } from './types.ts';

const DAY_KEYS_SUNDAY_FIRST: DayKey[] = [
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
];

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function parseIsoDateToUtcMs(isoDate: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) {
    throw new Error(`Invalid ISO date string: "${isoDate}"`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return Date.UTC(year, month - 1, day);
}

export function formatUtcMsToIso(utcMs: number): string {
  const d = new Date(utcMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTodayIso(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysIso(isoDate: string, deltaDays: number): string {
  const baseMs = parseIsoDateToUtcMs(isoDate);
  return formatUtcMsToIso(baseMs + deltaDays * 86_400_000);
}

export function diffDaysIso(startIso: string, targetIso: string): number {
  const startMs = parseIsoDateToUtcMs(startIso);
  const targetMs = parseIsoDateToUtcMs(targetIso);
  return Math.round((targetMs - startMs) / 86_400_000);
}

export function getDayKeyFromIso(isoDate: string): DayKey {
  const ms = parseIsoDateToUtcMs(isoDate);
  const weekday = new Date(ms).getUTCDay();
  return DAY_KEYS_SUNDAY_FIRST[weekday];
}

export function getWeekdayName(isoDate: string): string {
  const ms = parseIsoDateToUtcMs(isoDate);
  return WEEKDAY_NAMES[new Date(ms).getUTCDay()];
}

export function getShortWeekdayName(isoDate: string): string {
  const ms = parseIsoDateToUtcMs(isoDate);
  return SHORT_WEEKDAYS[new Date(ms).getUTCDay()];
}

export function formatDisplayDate(isoDate: string): string {
  const ms = parseIsoDateToUtcMs(isoDate);
  const d = new Date(ms);
  const weekday = SHORT_WEEKDAYS[d.getUTCDay()];
  const day = d.getUTCDate();
  const month = SHORT_MONTHS[d.getUTCMonth()];
  return `${weekday}, ${day} ${month}`;
}

export function formatCompactDate(isoDate: string): string {
  const ms = parseIsoDateToUtcMs(isoDate);
  const d = new Date(ms);
  return `${d.getUTCDate()} ${SHORT_MONTHS[d.getUTCMonth()]}`;
}

export function getMonthKeyFromIso(isoDate: string): string {
  return isoDate.slice(0, 7);
}

export function formatMonthLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) return monthKey;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  return `${FULL_MONTHS[monthIndex] ?? monthKey} ${year}`;
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) return monthKey;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const shifted = new Date(Date.UTC(year, month + deltaMonths, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
}
