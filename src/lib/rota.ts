import {
  addDaysIso,
  diffDaysIso,
  formatDisplayDate,
  getDayKeyFromIso,
  getWeekdayName,
} from './dates.ts';
import { resolveDishImageUrl } from './dishImages.ts';
import { resolveDishMethod } from './recipes.ts';
import type { DayKey, DayMenu, DishCookingMethod, Flatmate } from './types.ts';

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

export function getCookForDate(
  flatmates: Flatmate[],
  rotaStartDate: string,
  targetDate: string,
  cookOverrides: Record<string, string> = {},
): CookAssignment {
  if (flatmates.length === 0) {
    return { cook: null, rotationIndex: -1, isOverride: false };
  }

  const overrideId = cookOverrides[targetDate];
  if (overrideId) {
    const overrideIndex = flatmates.findIndex((f) => f.id === overrideId);
    if (overrideIndex !== -1) {
      return {
        cook: flatmates[overrideIndex],
        rotationIndex: overrideIndex,
        isOverride: true,
      };
    }
  }

  const delta = diffDaysIso(rotaStartDate, targetDate);
  const n = flatmates.length;
  const index = ((delta % n) + n) % n;
  return {
    cook: flatmates[index],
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
): RotaDayEntry[] {
  const entries: RotaDayEntry[] = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const date = addDaysIso(todayDate, offset);
    const assignment = getCookForDate(
      flatmates,
      rotaStartDate,
      date,
      cookOverrides,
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
