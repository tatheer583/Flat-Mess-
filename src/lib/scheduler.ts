import type { MessState, ReminderSlot } from './types.ts';

export interface LocalClockParts {
  dateIso: string; // YYYY-MM-DD
  timeHm: string; // HH:MM
  minutesSinceMidnight: number;
}

export function formatTime12h(timeHm: string): string {
  const match = /^(\d{2}):(\d{2})$/.exec(timeHm.trim());
  if (!match) return timeHm;
  const hour24 = Number(match[1]);
  const min = match[2];
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${min} ${suffix}`;
}

export function parseTimeToMinutes(timeHm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(timeHm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function getLocalClockInTimezone(
  now: Date,
  timezone: string,
): LocalClockParts {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }

  const parts = formatter.formatToParts(now);
  const map = new Map(parts.map((p) => [p.type, p.value]));
  const year = map.get('year') ?? String(now.getUTCFullYear());
  const month = map.get('month') ?? String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = map.get('day') ?? String(now.getUTCDate()).padStart(2, '0');
  let hour = Number(map.get('hour') ?? '0');
  if (hour === 24) hour = 0;
  const minute = Number(map.get('minute') ?? '0');
  const hourStr = String(hour).padStart(2, '0');
  const minStr = String(minute).padStart(2, '0');

  return {
    dateIso: `${year}-${month}-${day}`,
    timeHm: `${hourStr}:${minStr}`,
    minutesSinceMidnight: hour * 60 + minute,
  };
}

export interface DueSlot {
  slot: Exclude<ReminderSlot, 'manual'>;
  scheduledTime: string;
  dateIso: string;
}

export function getDueReminderSlots(
  state: Pick<MessState, 'reminderConfig' | 'reminderLogs'>,
  now: Date = new Date(),
): DueSlot[] {
  const { reminderConfig, reminderLogs } = state;
  if (!reminderConfig.enabled) return [];

  const clock = getLocalClockInTimezone(now, reminderConfig.timezone);
  const due: DueSlot[] = [];

  const morningTime = reminderConfig.morningTime || reminderConfig.dailyTime || '09:00';
  const morningMins = parseTimeToMinutes(morningTime);
  const morningAlreadySent = reminderLogs.some(
    (log) =>
      log.date === clock.dateIso &&
      (log.slot === 'morning' || (!log.slot && log.channel === 'Scheduled')),
  );

  if (
    morningMins !== null &&
    clock.minutesSinceMidnight >= morningMins &&
    !morningAlreadySent
  ) {
    due.push({
      slot: 'morning',
      scheduledTime: morningTime,
      dateIso: clock.dateIso,
    });
  }

  if (reminderConfig.afternoonEnabled) {
    const afternoonTime = reminderConfig.afternoonTime || '16:00';
    const afternoonMins = parseTimeToMinutes(afternoonTime);
    const afternoonAlreadySent = reminderLogs.some(
      (log) => log.date === clock.dateIso && log.slot === 'afternoon',
    );

    if (
      afternoonMins !== null &&
      clock.minutesSinceMidnight >= afternoonMins &&
      !afternoonAlreadySent
    ) {
      due.push({
        slot: 'afternoon',
        scheduledTime: afternoonTime,
        dateIso: clock.dateIso,
      });
    }
  }

  return due;
}
