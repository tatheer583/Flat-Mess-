import {
  addDaysIso,
  diffDaysIso,
  formatDisplayDate,
  getDayKeyFromIso,
  getWeekdayName,
} from './dates.ts';
import { resolveDishImageUrl } from './dishImages.ts';
import { resolveDishMethod } from './recipes.ts';
import type { CookingPauses, DayKey, DayMenu, DishCookingMethod, Flatmate } from './types.ts';

export interface CookAssignment {
  cook: Flatmate | null;
  rotationIndex: number;
  isOverride: boolean;
}

export interface RotaDayEntry {
  date: string;
  dayKey: DayKey;
  displayDate: string;
  weekdayName: string;
  isToday: boolean;
  isTomorrow: boolean;
  cook: Flatmate | null;
  isOverride: boolean;
  lunch: string;
  dinner: string;
  imageUrl: string;
  method: DishCookingMethod;
}

export function isCookingPaused(history: CookingPauses = {}, id: string, date: string): boolean {
  let latest = '';
  let paused = false;
  for (const [day, changes] of Object.entries(history)) {
    if (day <= date && day > latest && typeof changes?.[id] === 'boolean') {
      latest = day;
      paused = changes[id];
    }
  }
  return paused;
}

export function isCookingPauseHistory(value: unknown): value is CookingPauses {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value).every(([day, changes]) =>
    /^\d{4}-\d{2}-\d{2}$/.test(day) && addDaysIso(day, 0) === day &&
    changes !== null && typeof changes === 'object' && !Array.isArray(changes) &&
    Object.entries(changes).every(([id, paused]) => id.length > 0 && typeof paused === 'boolean')
  );
}

// Advance whole stretches with the same available cooks, keeping the next seat
// in the original roster when someone's availability changes.
function scheduledCookIndex(flatmates: Flatmate[], start: string, date: string, history: CookingPauses): number {
  const days = Object.keys(history).filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day) && day <= date).sort();
  const first = days[0] ?? date;
  const count = flatmates.length;
  const delta = diffDaysIso(start, first);
  let cursor = ((delta % count) + count) % count;
  const paused = new Set<string>();
  if (!days.length) return cursor;
  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    for (const [id, away] of Object.entries(history[day] ?? {})) {
      if (away) paused.add(id);
      else paused.delete(id);
    }
    const order = Array.from({ length: count }, (_, offset) => (cursor + offset) % count)
      .filter(index => !paused.has(flatmates[index].id));
    const next = days[i + 1];
    if (!next) return order.length ? order[diffDaysIso(day, date) % order.length] : -1;
    if (order.length) {
      const last = order[(diffDaysIso(day, next) - 1) % order.length];
      cursor = (last + 1) % count;
    }
  }
  return -1;
}

export function getCookForDate(
  flatmates: Flatmate[],
  rotaStartDate: string,
  targetDate: string,
  cookOverrides: Record<string, string> = {},
  cookingPauses: CookingPauses = {},
): CookAssignment {
  if (flatmates.length === 0) {
    return { cook: null, rotationIndex: -1, isOverride: false };
  }

  const overrideId = cookOverrides[targetDate];
  if (overrideId && !isCookingPaused(cookingPauses, overrideId, targetDate)) {
    const overrideIndex = flatmates.findIndex((f) => f.id === overrideId);
    if (overrideIndex !== -1) {
      return {
        cook: flatmates[overrideIndex],
        rotationIndex: overrideIndex,
        isOverride: true,
      };
    }
  }

  const index = scheduledCookIndex(flatmates, rotaStartDate, targetDate, cookingPauses);
  return {
    cook: flatmates[index] ?? null,
    rotationIndex: index,
    isOverride: false,
  };
}

export function getMenuForDate(
  weeklyMenu: DayMenu[],
  targetDate: string,
): DayMenu {
  const dayKey = getDayKeyFromIso(targetDate);
  const found = weeklyMenu.find((item) => item.day === dayKey);
  if (found) {
    return {
      ...found,
      imageUrl: resolveDishImageUrl(found),
      method: resolveDishMethod(found),
    };
  }
  const fallback: DayMenu = {
    day: dayKey,
    label: getWeekdayName(targetDate),
    lunch: 'Not set',
    dinner: 'Not set',
  };
  return {
    ...fallback,
    imageUrl: resolveDishImageUrl(fallback),
    method: resolveDishMethod(fallback),
  };
}

export function getSevenDayRota(
  flatmates: Flatmate[],
  rotaStartDate: string,
  todayDate: string,
  weeklyMenu: DayMenu[],
  cookOverrides: Record<string, string> = {},
  cookingPauses: CookingPauses = {},
): RotaDayEntry[] {
  const entries: RotaDayEntry[] = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const date = addDaysIso(todayDate, offset);
    const assignment = getCookForDate(
      flatmates,
      rotaStartDate,
      date,
      cookOverrides,
      cookingPauses,
    );
    const menu = getMenuForDate(weeklyMenu, date);
    entries.push({
      date,
      dayKey: menu.day,
      displayDate: formatDisplayDate(date),
      weekdayName: getWeekdayName(date),
      isToday: offset === 0,
      isTomorrow: offset === 1,
      cook: assignment.cook,
      isOverride: assignment.isOverride,
      lunch: menu.lunch,
      dinner: menu.dinner,
      imageUrl: resolveDishImageUrl(menu),
      method: resolveDishMethod(menu),
    });
  }
  return entries;
}
