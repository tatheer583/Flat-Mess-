import { getMonthKeyFromIso } from './dates.ts';
import type {
  Expense,
  ExpenseCategory,
  Flatmate,
  SettlementPayment,
} from './types.ts';

export interface ExpenseValidationInput {
  date: string;
  amount: string | number;
  paidById: string;
  description: string;
  splitBetweenIds: string[];
}

export interface ExpenseValidationResult {
  valid: boolean;
  parsedAmount: number;
  errors: Partial<
    Record<'date' | 'amount' | 'paidById' | 'description' | 'splitBetweenIds', string>
  >;
}

export interface PersonMonthlySummary {
  id: string;
  name: string;
  totalPaid: number;
  fairShare: number;
  settledAdjustment: number; // + when member paid a settlement, - when member received one
  netBalance: number; // positive => should receive, negative => owes (after recorded settlements)
  expenseCountPaid: number;
  expenseCountShared: number;
}

export interface SettlementTransfer {
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  amount: number;
}

export interface CategorySummary {
  category: ExpenseCategory;
  total: number;
  percentage: number;
}

export interface MonthlySummary {
  monthKey: string;
  totalSpent: number;
  totalRecordedSettlements: number;
  entryCount: number;
  activeDays: number;
  averagePerDay: number;
  perPerson: PersonMonthlySummary[];
  settlements: SettlementTransfer[];
  recordedPayments: SettlementPayment[];
  categories: CategorySummary[];
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

const CATEGORY_KEYWORDS: Array<{ category: ExpenseCategory; keywords: string[] }> = [
  {
    category: 'Meat & Poultry',
    keywords: [
      'chicken',
      'mutton',
      'beef',
      'keema',
      'qeema',
      'fish',
      'meat',
      'egg',
      'eggs',
      'anda',
      'gosht',
      'wings',
      'karahi',
    ],
  },
  {
    category: 'Vegetables',
    keywords: [
      'tomato',
      'tamatar',
      'onion',
      'pyaz',
      'potato',
      'aloo',
      'sabzi',
      'palak',
      'spinach',
      'garlic',
      'lehsan',
      'ginger',
      'adrak',
      'chilli',
      'coriander',
      'dhania',
      'lemon',
      'bhindi',
      'gobhi',
      'carrot',
      'gajar',
      'matar',
      'veg',
      'salad',
    ],
  },
  {
    category: 'Dairy & Bread',
    keywords: [
      'milk',
      'doodh',
      'yogurt',
      'dahi',
      'bread',
      'roti',
      'naan',
      'paratha',
      'butter',
      'makhan',
      'cheese',
      'paneer',
      'cream',
      'chai',
      'tea',
      'patti',
    ],
  },
  {
    category: 'Spices & Oil',
    keywords: [
      'oil',
      'ghee',
      'masala',
      'spice',
      'salt',
      'namak',
      'sugar',
      'cheeni',
      'haldi',
      'turmeric',
      'zeera',
      'cumin',
      'mirch',
      'ketchup',
      'sauce',
      'vinegar',
    ],
  },
  {
    category: 'Gas & Utilities',
    keywords: [
      'gas',
      'cylinder',
      'lpg',
      'bill',
      'electric',
      'water',
      'bottle',
      'filter',
      'soap',
      'surf',
      'detergent',
      'dishwash',
      'vim',
      'sponge',
      'tissue',
    ],
  },
  {
    category: 'Groceries',
    keywords: [
      'rice',
      'chawal',
      'atta',
      'flour',
      'daal',
      'dal',
      'lentil',
      'chana',
      'lobia',
      'rajma',
      'pasta',
      'macaroni',
      'noodle',
      'grocery',
      'bazaar',
      'ration',
    ],
  },
];

export function suggestExpenseCategory(description: string): ExpenseCategory | null {
  const lower = description.trim().toLowerCase();
  if (lower.length < 2) return null;
  for (const group of CATEGORY_KEYWORDS) {
    if (group.keywords.some((kw) => lower.includes(kw))) {
      return group.category;
    }
  }
  return null;
}

export function formatCurrency(amount: number, currency: string = 'Rs.'): string {
  const abs = Math.abs(roundMoney(amount));
  const hasDecimals = Math.abs(abs - Math.round(abs)) > 0.001;
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  });
  return amount < -0.004 ? `-${currency} ${formatted}` : `${currency} ${formatted}`;
}

export function validateExpenseInput(
  input: ExpenseValidationInput,
): ExpenseValidationResult {
  const errors: ExpenseValidationResult['errors'] = {};

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date.trim())) {
    errors.date = 'Choose a valid expense date.';
  }

  const numericAmount =
    typeof input.amount === 'number' ? input.amount : Number(String(input.amount).trim());

  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    errors.amount = 'Enter an amount greater than 0.';
  } else if (numericAmount > 1_000_000) {
    errors.amount = 'Amount seems unusually high (max 1,000,000).';
  }

  if (!input.paidById.trim()) {
    errors.paidById = 'Select who paid for this expense.';
  }

  if (input.description.trim().length < 2) {
    errors.description = 'Describe what the expense was for (at least 2 characters).';
  }

  if (!input.splitBetweenIds || input.splitBetweenIds.length === 0) {
    errors.splitBetweenIds = 'Select at least one flatmate to split this expense.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    parsedAmount: Number.isFinite(numericAmount) ? roundMoney(numericAmount) : 0,
    errors,
  };
}

/**
 * Splits an amount in integer minor units (1/100th of currency) across participants
 * so that sum(shares) === total exactly without floating-point drift.
 */
export function splitAmountExactCents(
  amount: number,
  participantCount: number,
): number[] {
  if (participantCount <= 0) return [];
  const totalCents = Math.round(amount * 100);
  const baseCents = Math.floor(totalCents / participantCount);
  const remainder = totalCents - baseCents * participantCount;

  const shares: number[] = [];
  for (let i = 0; i < participantCount; i += 1) {
    const cents = baseCents + (i < remainder ? 1 : 0);
    shares.push(cents);
  }
  return shares;
}

export function computeSettlements(
  perPerson: Pick<PersonMonthlySummary, 'id' | 'name' | 'netBalance'>[],
): SettlementTransfer[] {
  const debtors = perPerson
    .map((p) => ({
      id: p.id,
      name: p.name,
      cents: Math.round(-p.netBalance * 100),
    }))
    .filter((p) => p.cents > 0)
    .sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));

  const creditors = perPerson
    .map((p) => ({
      id: p.id,
      name: p.name,
      cents: Math.round(p.netBalance * 100),
    }))
    .filter((p) => p.cents > 0)
    .sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));

  const transfers: SettlementTransfer[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const transferCents = Math.min(debtor.cents, creditor.cents);

    if (transferCents > 0) {
      transfers.push({
        fromId: debtor.id,
        fromName: debtor.name,
        toId: creditor.id,
        toName: creditor.name,
        amount: transferCents / 100,
      });
    }

    debtor.cents -= transferCents;
    creditor.cents -= transferCents;

    if (debtor.cents === 0) i += 1;
    if (creditor.cents === 0) j += 1;
  }

  return transfers;
}

export function calculateMonthlySummary(
  expenses: Expense[],
  flatmates: Flatmate[],
  monthKey: string,
  settlementPayments: SettlementPayment[] = [],
): MonthlySummary {
  const monthExpenses = expenses.filter(
    (expense) => getMonthKeyFromIso(expense.date) === monthKey,
  );
  const recordedPayments = settlementPayments
    .filter((payment) => payment.monthKey === monthKey && payment.amount > 0)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  const paidCents = new Map<string, number>();
  const shareCents = new Map<string, number>();
  const settledCents = new Map<string, number>();
  const paidCount = new Map<string, number>();
  const sharedCount = new Map<string, number>();
  const knownIds = new Set(flatmates.map((f) => f.id));

  for (const f of flatmates) {
    paidCents.set(f.id, 0);
    shareCents.set(f.id, 0);
    settledCents.set(f.id, 0);
    paidCount.set(f.id, 0);
    sharedCount.set(f.id, 0);
  }

  let totalCents = 0;
  let totalRecordedSettlementCents = 0;
  const distinctDays = new Set<string>();
  const categoryCents = new Map<ExpenseCategory, number>();

  for (const exp of monthExpenses) {
    const expCents = Math.round(exp.amount * 100);
    totalCents += expCents;
    distinctDays.add(exp.date);

    categoryCents.set(
      exp.category,
      (categoryCents.get(exp.category) ?? 0) + expCents,
    );

    if (knownIds.has(exp.paidById)) {
      paidCents.set(exp.paidById, (paidCents.get(exp.paidById) ?? 0) + expCents);
      paidCount.set(exp.paidById, (paidCount.get(exp.paidById) ?? 0) + 1);
    }

    const validParticipants = Array.from(
      new Set(exp.splitBetweenIds.filter((id) => knownIds.has(id))),
    );
    const effectiveParticipants =
      validParticipants.length > 0
        ? validParticipants
        : flatmates.map((f) => f.id);

    const splits = splitAmountExactCents(exp.amount, effectiveParticipants.length);
    effectiveParticipants.forEach((participantId, idx) => {
      shareCents.set(
        participantId,
        (shareCents.get(participantId) ?? 0) + splits[idx],
      );
      sharedCount.set(participantId, (sharedCount.get(participantId) ?? 0) + 1);
    });
  }

  for (const payment of recordedPayments) {
    if (
      !knownIds.has(payment.fromId) ||
      !knownIds.has(payment.toId) ||
      payment.fromId === payment.toId
    ) {
      continue;
    }
    const pCents = Math.round(payment.amount * 100);
    if (pCents <= 0) continue;
    totalRecordedSettlementCents += pCents;
    settledCents.set(
      payment.fromId,
      (settledCents.get(payment.fromId) ?? 0) + pCents,
    );
    settledCents.set(
      payment.toId,
      (settledCents.get(payment.toId) ?? 0) - pCents,
    );
  }

  const perPerson: PersonMonthlySummary[] = flatmates.map((f) => {
    const pCents = paidCents.get(f.id) ?? 0;
    const sCents = shareCents.get(f.id) ?? 0;
    const adjCents = settledCents.get(f.id) ?? 0;
    return {
      id: f.id,
      name: f.name,
      totalPaid: pCents / 100,
      fairShare: sCents / 100,
      settledAdjustment: adjCents / 100,
      netBalance: (pCents - sCents + adjCents) / 100,
      expenseCountPaid: paidCount.get(f.id) ?? 0,
      expenseCountShared: sharedCount.get(f.id) ?? 0,
    };
  });

  const settlements = computeSettlements(perPerson);
  const totalSpent = totalCents / 100;
  const activeDays = distinctDays.size;

  const categories: CategorySummary[] = Array.from(categoryCents.entries())
    .map(([category, cents]) => ({
      category,
      total: cents / 100,
      percentage: totalCents > 0 ? Math.round((cents / totalCents) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total);

  return {
    monthKey,
    totalSpent,
    totalRecordedSettlements: totalRecordedSettlementCents / 100,
    entryCount: monthExpenses.length,
    activeDays,
    averagePerDay: activeDays > 0 ? roundMoney(totalSpent / activeDays) : 0,
    perPerson,
    settlements,
    recordedPayments,
    categories,
  };
}

export interface MonthlyBudgetStatus {
  limit: number;
  spent: number;
  remaining: number;
  overBy: number;
  percentUsed: number;
  barWidthPercent: number;
  status: 'within' | 'approaching' | 'exceeded';
}

export function evaluateMonthlyBudget(
  totalSpent: number,
  monthlyBudgetLimit: number,
): MonthlyBudgetStatus {
  const limit = Number.isFinite(monthlyBudgetLimit) && monthlyBudgetLimit > 0
    ? roundMoney(monthlyBudgetLimit)
    : 0;
  const spent = Number.isFinite(totalSpent) && totalSpent > 0 ? roundMoney(totalSpent) : 0;

  if (limit === 0) {
    return {
      limit: 0,
      spent,
      remaining: 0,
      overBy: spent,
      percentUsed: spent > 0 ? 100 : 0,
      barWidthPercent: spent > 0 ? 100 : 0,
      status: spent > 0 ? 'exceeded' : 'within',
    };
  }

  const remaining = roundMoney(Math.max(0, limit - spent));
  const overBy = spent > limit ? roundMoney(spent - limit) : 0;
  const percentUsed = Math.round((spent / limit) * 100);
  const barWidthPercent = Math.min(100, Math.max(0, percentUsed));
  const status: MonthlyBudgetStatus['status'] =
    spent > limit
      ? 'exceeded'
      : spent >= limit * 0.85
        ? 'approaching'
        : 'within';

  return {
    limit,
    spent,
    remaining,
    overBy,
    percentUsed,
    barWidthPercent,
    status,
  };
}
