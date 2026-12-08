import {
  addDaysIso,
  formatCompactDate,
  formatDisplayDate,
  formatMonthLabel,
  getMonthKeyFromIso,
  parseIsoDateToUtcMs,
  shiftMonthKey,
} from './dates';
import { roundMoney } from './expenses';
import type { Expense, ExpenseCategory } from './types';

export type ExpenseGraphGranularity = 'daily' | 'weekly' | 'monthly';
export type ExpenseGraphStyle = 'bar' | 'line';

export interface ExpenseChartPoint {
  key: string;
  label: string;
  shortLabel: string;
  subLabel: string;
  total: number;
  entryCount: number;
  topCategory: ExpenseCategory | null;
  isCurrent: boolean;
}

export interface ExpenseChartSeries {
  granularity: ExpenseGraphGranularity;
  points: ExpenseChartPoint[];
  totalSpent: number;
  maxPointValue: number;
  averagePerBucket: number;
  averagePerActiveBucket: number;
  activeBucketCount: number;
  peakPoint: ExpenseChartPoint | null;
}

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

function getDaysInMonth(monthKey: string): number {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) return 30;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function getMondayOfWeekIso(isoDate: string): string {
  const utcDay = new Date(parseIsoDateToUtcMs(isoDate)).getUTCDay(); // 0=Sun..6=Sat
  const offsetFromMonday = utcDay === 0 ? -6 : 1 - utcDay;
  return addDaysIso(isoDate, offsetFromMonday);
}

function summarizeBucketExpenses(items: Expense[]): {
  total: number;
  entryCount: number;
  topCategory: ExpenseCategory | null;
} {
  let cents = 0;
  const catCents = new Map<ExpenseCategory, number>();
  for (const exp of items) {
    const c = Math.round(exp.amount * 100);
    cents += c;
    catCents.set(exp.category, (catCents.get(exp.category) ?? 0) + c);
  }
  let topCategory: ExpenseCategory | null = null;
  let topCents = -1;
  for (const [cat, c] of catCents.entries()) {
    if (c > topCents) {
      topCents = c;
      topCategory = cat;
    }
  }
  return {
    total: roundMoney(cents / 100),
    entryCount: items.length,
    topCategory,
  };
}

function buildDailyPoints(
  expenses: Expense[],
  referenceMonth: string,
  todayIso: string,
): ExpenseChartPoint[] {
  const daysCount = getDaysInMonth(referenceMonth);
  const byDate = new Map<string, Expense[]>();
  for (const exp of expenses) {
    if (getMonthKeyFromIso(exp.date) !== referenceMonth) continue;
    const list = byDate.get(exp.date);
    if (list) list.push(exp);
    else byDate.set(exp.date, [exp]);
  }

  const points: ExpenseChartPoint[] = [];
  for (let day = 1; day <= daysCount; day += 1) {
    const iso = `${referenceMonth}-${String(day).padStart(2, '0')}`;
    const summary = summarizeBucketExpenses(byDate.get(iso) ?? []);
    points.push({
      key: iso,
      label: formatCompactDate(iso),
      shortLabel: String(day),
      subLabel: formatDisplayDate(iso),
      total: summary.total,
      entryCount: summary.entryCount,
      topCategory: summary.topCategory,
      isCurrent: iso === todayIso,
    });
  }
  return points;
}

function buildWeeklyPoints(
  expenses: Expense[],
  referenceMonth: string,
  todayIso: string,
): ExpenseChartPoint[] {
  const todayMonth = getMonthKeyFromIso(todayIso);
  const weekStarts: string[] = [];

  if (referenceMonth === todayMonth) {
    // 8 consecutive Monday-Sunday weeks ending with today's week
    const currentWeekMonday = getMondayOfWeekIso(todayIso);
    for (let offset = -7; offset <= 0; offset += 1) {
      weekStarts.push(addDaysIso(currentWeekMonday, offset * 7));
    }
  } else {
    // All Monday-Sunday weeks overlapping the selected historical/future month
    const daysCount = getDaysInMonth(referenceMonth);
    const firstMonday = getMondayOfWeekIso(`${referenceMonth}-01`);
    const lastDayIso = `${referenceMonth}-${String(daysCount).padStart(2, '0')}`;
    const lastMonday = getMondayOfWeekIso(lastDayIso);
    let cursor = firstMonday;
    while (cursor <= lastMonday) {
      weekStarts.push(cursor);
      cursor = addDaysIso(cursor, 7);
    }
  }

  const byWeek = new Map<string, Expense[]>();
  for (const ws of weekStarts) {
    byWeek.set(ws, []);
  }

  for (const exp of expenses) {
    const expMonday = getMondayOfWeekIso(exp.date);
    const bucket = byWeek.get(expMonday);
    if (bucket) {
      bucket.push(exp);
    }
  }

  return weekStarts.map((ws) => {
    const we = addDaysIso(ws, 6);
    const summary = summarizeBucketExpenses(byWeek.get(ws) ?? []);
    return {
      key: ws,
      label: `${formatCompactDate(ws)} – ${formatCompactDate(we)}`,
      shortLabel: formatCompactDate(ws),
      subLabel: `Week of ${formatCompactDate(ws)}`,
      total: summary.total,
      entryCount: summary.entryCount,
      topCategory: summary.topCategory,
      isCurrent: todayIso >= ws && todayIso <= we,
    };
  });
}

function buildMonthlyPoints(
  expenses: Expense[],
  referenceMonth: string,
  todayIso: string,
): ExpenseChartPoint[] {
  const currentMonth = getMonthKeyFromIso(todayIso);
  const months: string[] = [];
  for (let delta = -5; delta <= 0; delta += 1) {
    months.push(shiftMonthKey(referenceMonth, delta));
  }

  const byMonth = new Map<string, Expense[]>();
  for (const mk of months) {
    byMonth.set(mk, []);
  }

  for (const exp of expenses) {
    const mk = getMonthKeyFromIso(exp.date);
    const bucket = byMonth.get(mk);
    if (bucket) {
      bucket.push(exp);
    }
  }

  return months.map((mk, idx) => {
    const summary = summarizeBucketExpenses(byMonth.get(mk) ?? []);
    const monthIndex = Number(mk.slice(5, 7)) - 1;
    const shortMonth = SHORT_MONTHS[monthIndex] ?? mk;
    const shortLabel =
      idx === 0 || monthIndex === 0 ? `${shortMonth} '${mk.slice(2, 4)}` : shortMonth;

    return {
      key: mk,
      label: formatMonthLabel(mk),
      shortLabel,
      subLabel:
        summary.entryCount === 1
          ? '1 logged expense'
          : `${summary.entryCount} logged expenses`,
      total: summary.total,
      entryCount: summary.entryCount,
      topCategory: summary.topCategory,
      isCurrent: mk === currentMonth,
    };
  });
}

export function buildExpenseChartSeries(params: {
  expenses: Expense[];
  granularity: ExpenseGraphGranularity;
  referenceMonth: string;
  todayIso: string;
}): ExpenseChartSeries {
  const { expenses, granularity, referenceMonth, todayIso } = params;

  const points =
    granularity === 'daily'
      ? buildDailyPoints(expenses, referenceMonth, todayIso)
      : granularity === 'weekly'
        ? buildWeeklyPoints(expenses, referenceMonth, todayIso)
        : buildMonthlyPoints(expenses, referenceMonth, todayIso);

  let totalCents = 0;
  let maxPointValue = 0;
  let activeBucketCount = 0;
  let peakPoint: ExpenseChartPoint | null = null;

  for (const pt of points) {
    totalCents += Math.round(pt.total * 100);
    if (pt.total > 0) {
      activeBucketCount += 1;
    }
    if (pt.total > maxPointValue) {
      maxPointValue = pt.total;
      peakPoint = pt;
    }
  }

  const totalSpent = roundMoney(totalCents / 100);
  const averagePerBucket =
    points.length > 0 ? roundMoney(totalSpent / points.length) : 0;
  const averagePerActiveBucket =
    activeBucketCount > 0 ? roundMoney(totalSpent / activeBucketCount) : 0;

  return {
    granularity,
    points,
    totalSpent,
    maxPointValue,
    averagePerBucket,
    averagePerActiveBucket,
    activeBucketCount,
    peakPoint,
  };
}
