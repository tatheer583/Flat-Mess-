import { getTodayIso } from './dates.ts';
import { isCookingPauseHistory } from './rota.ts';
import { roundMoney } from './expenses.ts';
import { createInitialMessState } from './seed.ts';
import {
  EXPENSE_CATEGORIES,
  type DayKey,
  type DayMenu,
  type Expense,
  type ExpenseCategory,
  type Flatmate,
  type MessState,
} from './types.ts';

const VALID_DAYS: ReadonlySet<DayKey> = new Set([
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
]);
const VALID_CATEGORIES: ReadonlySet<ExpenseCategory> = new Set(EXPENSE_CATEGORIES);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface WorkspaceBackupPayload {
  schemaVersion: 1;
  exportedAt: string;
  state: MessState;
}

export function serializeWorkspaceBackup(state: MessState): string {
  const payload: WorkspaceBackupPayload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    state,
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function parseWorkspaceBackup(
  rawJson: string,
): { ok: true; state: MessState } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Backup file is not valid JSON.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Backup file format is invalid.' };
  }

  const candidate =
    'state' in parsed && (parsed as { state?: unknown }).state && typeof (parsed as { state?: unknown }).state === 'object'
      ? ((parsed as { state: Partial<MessState> }).state)
      : (parsed as Partial<MessState>);

  if (
    !Array.isArray(candidate.flatmates) ||
    candidate.flatmates.length < 2 ||
    candidate.flatmates.length > 8
  ) {
    return { ok: false, error: 'Backup must include between 2 and 8 flatmates.' };
  }

  const flatmates: Flatmate[] = [];
  for (const fm of candidate.flatmates) {
    if (!fm || typeof fm !== 'object') {
      return { ok: false, error: 'Backup contains an invalid flatmate entry.' };
    }
    const id = typeof fm.id === 'string' ? fm.id.trim().slice(0, 64) : '';
    const name = typeof fm.name === 'string' ? fm.name.trim().slice(0, 80) : '';
    const phone = typeof fm.phone === 'string' ? fm.phone.trim().slice(0, 32) : '';
    if (!id || !name) {
      return { ok: false, error: 'Every flatmate in the backup needs an id and name.' };
    }
    flatmates.push({ id, name, phone });
  }

  if (!Array.isArray(candidate.weeklyMenu) || candidate.weeklyMenu.length !== 7) {
    return { ok: false, error: 'Backup must include a 7-day weekly menu.' };
  }

  const weeklyMenu: DayMenu[] = [];
  for (const day of candidate.weeklyMenu) {
    if (!day || typeof day !== 'object' || !VALID_DAYS.has(day.day)) {
      return { ok: false, error: 'Backup contains an invalid menu day.' };
    }
    weeklyMenu.push({
      ...day,
      label:
        typeof day.label === 'string' && day.label.trim()
          ? day.label.trim().slice(0, 20)
          : day.day,
      lunch:
        typeof day.lunch === 'string' && day.lunch.trim()
          ? day.lunch.trim().slice(0, 120)
          : 'Not set',
      dinner:
        typeof day.dinner === 'string' && day.dinner.trim()
          ? day.dinner.trim().slice(0, 120)
          : 'Not set',
    });
  }

  const fallback = createInitialMessState(getTodayIso());
  const flatmateIds = new Set(flatmates.map((f) => f.id));

  const expenses: Expense[] = Array.isArray(candidate.expenses)
    ? candidate.expenses
        .filter((e): e is Expense => Boolean(e) && typeof e === 'object')
        .map((e, idx): Expense | null => {
          const date = typeof e.date === 'string' && ISO_DATE_RE.test(e.date.trim()) ? e.date.trim() : '';
          const amount = typeof e.amount === 'number' && Number.isFinite(e.amount) && e.amount > 0 && e.amount <= 1_000_000 ? roundMoney(e.amount) : 0;
          const paidById = typeof e.paidById === 'string' ? e.paidById.trim().slice(0, 64) : '';
          const description = typeof e.description === 'string' ? e.description.trim().slice(0, 200) : '';
          const splitBetweenIds = Array.isArray(e.splitBetweenIds)
            ? Array.from(
                new Set(
                  e.splitBetweenIds
                    .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
                    .map((id) => id.trim().slice(0, 64)),
                ),
              ).slice(0, 8)
            : [];
          if (!date || amount <= 0 || !paidById || description.length < 2 || splitBetweenIds.length === 0) {
            return null;
          }
          const category: ExpenseCategory =
            typeof e.category === 'string' && VALID_CATEGORIES.has(e.category as ExpenseCategory)
              ? (e.category as ExpenseCategory)
              : 'Groceries';
          return {
            id: typeof e.id === 'string' && e.id.trim() ? e.id.trim().slice(0, 64) : `exp-imp-${Date.now()}-${idx}`,
            date,
            amount,
            paidById,
            description,
            category,
            splitBetweenIds,
            createdAt: typeof e.createdAt === 'string' && e.createdAt ? e.createdAt : new Date().toISOString(),
          };
        })
        .filter((e): e is Expense => e !== null)
    : [];

  const cookOverrides: Record<string, string> = {};
  if (candidate.cookOverrides && typeof candidate.cookOverrides === 'object' && !Array.isArray(candidate.cookOverrides)) {
    for (const [dateKey, fmId] of Object.entries(candidate.cookOverrides)) {
      if (ISO_DATE_RE.test(dateKey) && typeof fmId === 'string' && flatmateIds.has(fmId)) {
        cookOverrides[dateKey] = fmId;
      }
    }
  }

  const rc = candidate.reminderConfig;
  const morningTime =
    rc?.morningTime && TIME_RE.test(rc.morningTime)
      ? rc.morningTime
      : fallback.reminderConfig.morningTime;
  const afternoonTime =
    rc?.afternoonTime && TIME_RE.test(rc.afternoonTime)
      ? rc.afternoonTime
      : fallback.reminderConfig.afternoonTime;

  if (candidate.cookingPauses !== undefined && !isCookingPauseHistory(candidate.cookingPauses)) {
    return { ok: false, error: 'Backup contains invalid cooking availability.' };
  }
  const restored: MessState = {
    ...(candidate.cookingPauses && { cookingPauses: candidate.cookingPauses }),
    flatName:
      typeof candidate.flatName === 'string' && candidate.flatName.trim()
        ? candidate.flatName.trim().slice(0, 80)
        : fallback.flatName,
    currency:
      typeof candidate.currency === 'string' && candidate.currency.trim()
        ? candidate.currency.trim().slice(0, 10)
        : fallback.currency,
    monthlyBudgetLimit:
      typeof candidate.monthlyBudgetLimit === 'number' &&
      Number.isFinite(candidate.monthlyBudgetLimit) &&
      candidate.monthlyBudgetLimit >= 0 &&
      candidate.monthlyBudgetLimit <= 10_000_000
        ? roundMoney(candidate.monthlyBudgetLimit)
        : fallback.monthlyBudgetLimit,
    flatmates,
    rotaStartDate:
      typeof candidate.rotaStartDate === 'string' && ISO_DATE_RE.test(candidate.rotaStartDate)
        ? candidate.rotaStartDate
        : fallback.rotaStartDate,
    cookOverrides,
    mealAttendance:
      candidate.mealAttendance && typeof candidate.mealAttendance === 'object'
        ? candidate.mealAttendance
        : {},
    weeklyMenu,
    expenses,
    settlementPayments: Array.isArray(candidate.settlementPayments)
      ? candidate.settlementPayments
      : [],
    groceryItems: Array.isArray(candidate.groceryItems)
      ? candidate.groceryItems
      : [],
    reminderConfig: {
      ...fallback.reminderConfig,
      ...(rc && typeof rc === 'object' ? rc : {}),
      morningTime,
      afternoonTime,
      dailyTime: morningTime,
    },
    reminderLogs: Array.isArray(candidate.reminderLogs)
      ? candidate.reminderLogs.slice(0, 40)
      : [],
  };

  return { ok: true, state: restored };
}

export function buildExpenseFingerprint(
  exp: Pick<Expense, 'date' | 'amount' | 'paidById' | 'description'>,
): string {
  return `${exp.date}|${roundMoney(exp.amount)}|${exp.paidById}|${exp.description.trim().toLowerCase()}`;
}

/**
 * Computes strictly additive (non-destructive) items from an imported backup so
 * restoring a backup NEVER deletes or overwrites existing cloud expenses or settlements.
 */
export function computeNonDestructiveMergeDiff(params: {
  existingExpenses: Expense[];
  existingSettlements: NonNullable<MessState['settlementPayments']>;
  incoming: MessState;
}): {
  newExpenses: Expense[];
  newSettlements: NonNullable<MessState['settlementPayments']>;
  skippedExpenses: number;
  skippedSettlements: number;
} {
  const existingExpKeys = new Set(
    params.existingExpenses.map((e) => buildExpenseFingerprint(e)),
  );
  const newExpenses: Expense[] = [];
  let skippedExpenses = 0;

  for (const exp of params.incoming.expenses) {
    const key = buildExpenseFingerprint(exp);
    if (existingExpKeys.has(key)) {
      skippedExpenses += 1;
      continue;
    }
    existingExpKeys.add(key);
    newExpenses.push(exp);
  }

  const existingSettleKeys = new Set(
    params.existingSettlements.map(
      (s) => `${s.monthKey}|${s.date}|${s.fromId}|${s.toId}|${roundMoney(s.amount)}`,
    ),
  );
  const newSettlements: NonNullable<MessState['settlementPayments']> = [];
  let skippedSettlements = 0;

  for (const pay of params.incoming.settlementPayments ?? []) {
    const key = `${pay.monthKey}|${pay.date}|${pay.fromId}|${pay.toId}|${roundMoney(pay.amount)}`;
    if (existingSettleKeys.has(key)) {
      skippedSettlements += 1;
      continue;
    }
    existingSettleKeys.add(key);
    newSettlements.push(pay);
  }

  return {
    newExpenses,
    newSettlements,
    skippedExpenses,
    skippedSettlements,
  };
}
