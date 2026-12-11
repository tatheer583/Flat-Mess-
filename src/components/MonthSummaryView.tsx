import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Trash2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { copyTextToClipboard } from '../lib/clipboard';
import {
  formatCompactDate,
  formatMonthLabel,
  getMonthKeyFromIso,
  shiftMonthKey,
} from '../lib/dates';
import { buildMonthlyLedgerCsv, triggerTextFileDownload } from '../lib/export';
import {
  calculateMonthlySummary,
  evaluateMonthlyBudget,
  formatCurrency,
  type SettlementTransfer,
} from '../lib/expenses';
import {
  buildWhatsAppShareUrl,
  formatMonthlyWhatsAppMessage,
  formatSettlementReminderMessage,
} from '../lib/messages';
import {
  PAYMENT_METHODS,
  type GroupRole,
  type MessState,
  type PaymentMethod,
  type SettlementPayment,
} from '../lib/types';
import { ExpenseTrendGraph } from './ExpenseTrendGraph';

interface MonthSummaryViewProps {
  state: MessState;
  todayIso: string;
  currentUid?: string | null;
  currentRole?: GroupRole | null;
  onLogFirstExpense: () => void;
  onUpdateBudgetLimit: (limit: number) => Promise<boolean> | void;
  onRecordSettlement?: (
    payload: Omit<
      SettlementPayment,
      'id' | 'createdAt' | 'createdByUid' | 'createdByName'
    >,
  ) => Promise<boolean>;
  onDeleteSettlement?: (settlementId: string) => Promise<void>;
}

export function MonthSummaryView({
  state,
  todayIso,
  currentUid = null,
  currentRole = 'admin',
  onLogFirstExpense,
  onUpdateBudgetLimit,
  onRecordSettlement,
  onDeleteSettlement,
}: MonthSummaryViewProps) {
  const isAdmin = currentRole === 'admin';
  const defaultMonth = getMonthKeyFromIso(todayIso);
  const [selectedMonth, setSelectedMonth] = useState(defaultMonth);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [budgetInput, setBudgetInput] = useState(String(state.monthlyBudgetLimit));
  const [budgetError, setBudgetError] = useState('');
  const [budgetSaved, setBudgetSaved] = useState(false);

  // Inline "Mark Paid" settlement drawer state
  const [settlingTransfer, setSettlingTransfer] = useState<SettlementTransfer | null>(null);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleMethod, setSettleMethod] = useState<PaymentMethod>('JazzCash');
  const [settleNote, setSettleNote] = useState('');
  const [settleBusy, setSettleBusy] = useState(false);

  useEffect(() => {
    setBudgetInput(String(state.monthlyBudgetLimit));
  }, [state.monthlyBudgetLimit]);

  const monthOptions = useMemo(() => {
    const keys = new Set<string>([
      defaultMonth,
      shiftMonthKey(defaultMonth, -1),
    ]);
    for (const exp of state.expenses) {
      keys.add(getMonthKeyFromIso(exp.date));
    }
    return Array.from(keys).sort((a, b) => b.localeCompare(a));
  }, [state.expenses, defaultMonth]);

  const summary = useMemo(
    () =>
      calculateMonthlySummary(
        state.expenses,
        state.flatmates,
        selectedMonth,
        state.settlementPayments ?? [],
      ),
    [state.expenses, state.flatmates, selectedMonth, state.settlementPayments],
  );

  const flatmateNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of state.flatmates) map.set(f.id, f.name);
    return map;
  }, [state.flatmates]);

  const handleConfirmSettlement = async (e: FormEvent) => {
    e.preventDefault();
    if (!settlingTransfer || !onRecordSettlement || settleBusy) return;
    const parsedAmount = Number(settleAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 1_000_000) {
      return;
    }
    setSettleBusy(true);
    try {
      const ok = await onRecordSettlement({
        monthKey: selectedMonth,
        date: todayIso,
        fromId: settlingTransfer.fromId,
        toId: settlingTransfer.toId,
        amount: Math.round(parsedAmount * 100) / 100,
        method: settleMethod,
        note: settleNote.trim() || undefined,
      });
      if (ok) {
        setSettlingTransfer(null);
        setSettleNote('');
      }
    } finally {
      setSettleBusy(false);
    }
  };

  const budget = useMemo(
    () => evaluateMonthlyBudget(summary.totalSpent, state.monthlyBudgetLimit),
    [summary.totalSpent, state.monthlyBudgetLimit],
  );

  const monthlyWhatsAppText = useMemo(
    () =>
      formatMonthlyWhatsAppMessage({
        flatName: state.flatName,
        monthKey: selectedMonth,
        currency: state.currency,
        summary,
      }),
    [state.flatName, selectedMonth, state.currency, summary],
  );

  const handleCopySummary = async () => {
    await copyTextToClipboard(monthlyWhatsAppText);
    setCopiedSummary(true);
    window.setTimeout(() => setCopiedSummary(false), 2200);
  };

  const handleExportCsv = () => {
    const csv = buildMonthlyLedgerCsv({
      flatName: state.flatName,
      monthKey: selectedMonth,
      currency: state.currency,
      expenses: state.expenses,
      flatmates: state.flatmates,
    });
    const safeFlat = state.flatName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'flat-mess';
    triggerTextFileDownload(
      `${safeFlat}-${selectedMonth}.csv`,
      csv,
      'text/csv;charset=utf-8',
    );
  };

  const handleSaveBudget = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = Number(budgetInput.trim());
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10_000_000) {
      setBudgetError('Enter a valid monthly budget between 0 and 10,000,000.');
      return;
    }
    setBudgetError('');
    const ok = await onUpdateBudgetLimit(Math.round(parsed * 100) / 100);
    if (ok !== false) {
      setBudgetSaved(true);
      window.setTimeout(() => setBudgetSaved(false), 2200);
    }
  };

  const shareUrl = buildWhatsAppShareUrl(monthlyWhatsAppText);
  const perMemberAvg =
    state.flatmates.length > 0 ? summary.totalSpent / state.flatmates.length : 0;

  const budgetStatusLabel =
    budget.status === 'exceeded'
      ? 'Budget exceeded'
      : budget.status === 'approaching'
        ? 'Approaching limit'
        : 'On track';

  const budgetBarColor =
    budget.status === 'exceeded'
      ? 'bg-red-600'
      : budget.status === 'approaching'
        ? 'bg-amber-500'
        : 'bg-[#1B4D3E]';

  const budgetStatusTextColor =
    budget.status === 'exceeded'
      ? 'text-red-700'
      : budget.status === 'approaching'
        ? 'text-amber-700'
        : 'text-[#1B4D3E]';

  return (
    <div className="space-y-8">
      {/* Month Bar & Actions */}
      <section className="fm-card overflow-hidden">
        <div className="px-6 py-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSelectedMonth((m) => shiftMonthKey(m, -1))}
              aria-label="Previous month"
              className="p-2 rounded-lg border border-[#E7DEC9] text-stone-700 hover:bg-[#F5EFE1] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>

            <div>
              <label htmlFor="month-selector" className="sr-only">
                Select month
              </label>
              <select
                id="month-selector"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="text-base font-semibold text-stone-900 bg-transparent focus:outline-none cursor-pointer"
              >
                {!monthOptions.includes(selectedMonth) ? (
                  <option value={selectedMonth}>
                    {formatMonthLabel(selectedMonth)}
                  </option>
                ) : null}
                {monthOptions.map((mk) => (
                  <option key={mk} value={mk}>
                    {formatMonthLabel(mk)}
                  </option>
                ))}
              </select>
              <p className="text-xs text-stone-500">
                Monthly totals &amp; balances
              </p>
            </div>

            <button
              type="button"
              onClick={() => setSelectedMonth((m) => shiftMonthKey(m, 1))}
              aria-label="Next month"
              className="p-2 rounded-lg border border-[#E7DEC9] text-stone-700 hover:bg-[#F5EFE1] cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleCopySummary}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl fm-btn-primary text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedSummary ? (
                <>
                  <Check className="w-4 h-4" aria-hidden="true" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" aria-hidden="true" />
                  <span>Copy Summary</span>
                </>
              )}
            </button>

            <a
              href={shareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl fm-btn-secondary text-sm font-medium whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              <span>WhatsApp</span>
            </a>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl fm-btn-secondary text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* 4-Column KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#E7DEC9] border-t border-[#E7DEC9]">
          <div className="px-5 sm:px-6 py-4 space-y-0.5 bg-[#F5EFE1]">
            <span className="text-xs text-stone-500 block">Total mess spend</span>
            <span className="text-lg font-bold font-mono tabular-nums text-stone-900 block">
              {formatCurrency(summary.totalSpent, state.currency)}
            </span>
            <span className="text-xs text-stone-500 block">
              <span className="font-mono tabular-nums">{summary.entryCount}</span> logged items
            </span>
          </div>

          <div className="px-5 sm:px-6 py-4 space-y-0.5 bg-[#F5EFE1]">
            <span className="text-xs text-stone-500 block">Avg share per member</span>
            <span className="text-lg font-bold font-mono tabular-nums text-stone-900 block">
              {formatCurrency(perMemberAvg, state.currency)}
            </span>
            <span className="text-xs text-stone-500 block">
              Across <span className="font-mono tabular-nums">{state.flatmates.length}</span> flatmates
            </span>
          </div>

          <div className="px-5 sm:px-6 py-4 space-y-0.5 bg-[#F5EFE1]">
            <span className="text-xs text-stone-500 block">Avg per spending day</span>
            <span className="text-lg font-bold font-mono tabular-nums text-stone-900 block">
              {formatCurrency(summary.averagePerDay, state.currency)}
            </span>
            <span className="text-xs text-stone-500 block">
              <span className="font-mono tabular-nums">{summary.activeDays}</span> active days
            </span>
          </div>

          <div className="px-5 sm:px-6 py-4 space-y-0.5 bg-[#F5EFE1]">
            <span className="text-xs text-stone-500 block">Transfers to settle</span>
            <span className="text-lg font-bold font-mono tabular-nums text-stone-900 block">
              {summary.settlements.length}
            </span>
            <span className="text-xs text-stone-500 block">
              Minimum payments needed
            </span>
          </div>
        </div>
      </section>

      {/* Visual Monthly Budget Indicator */}
      <section
        aria-label="Monthly Budget Indicator"
        className="fm-card p-6 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="text-base font-semibold text-stone-900">
                Monthly Budget
              </h2>
              <span className={`text-xs font-semibold ${budgetStatusTextColor}`}>
                {budgetStatusLabel}
              </span>
            </div>
            <p className="text-xs text-stone-500">
              Spent{' '}
              <span className="font-mono tabular-nums font-semibold text-stone-900">
                {formatCurrency(budget.spent, state.currency)}
              </span>{' '}
              of{' '}
              <span className="font-mono tabular-nums font-semibold text-stone-900">
                {formatCurrency(budget.limit, state.currency)}
              </span>{' '}
              limit (
              <span className="font-mono tabular-nums font-semibold text-stone-900">
                {budget.percentUsed}%
              </span>
              ) ·{' '}
              {budget.status === 'exceeded' ? (
                <span className="font-mono tabular-nums font-semibold text-red-700">
                  Over by {formatCurrency(budget.overBy, state.currency)}
                </span>
              ) : (
                <span className="font-mono tabular-nums text-stone-700">
                  {formatCurrency(budget.remaining, state.currency)} remaining
                </span>
              )}
            </p>
          </div>

          {isAdmin ? (
            <form
              onSubmit={handleSaveBudget}
              className="flex flex-wrap items-center gap-2"
            >
              <label
                htmlFor="monthly-budget-limit-input"
                className="text-xs font-medium text-stone-600"
              >
                Monthly limit ({state.currency})
              </label>
              <input
                id="monthly-budget-limit-input"
                type="number"
                min="0"
                step="100"
                value={budgetInput}
                onChange={(e) => {
                  setBudgetInput(e.target.value);
                  setBudgetError('');
                }}
                className="w-32 px-3 py-2 rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] text-sm font-mono tabular-nums text-stone-900 focus:outline-none focus:border-[#1B4D3E]"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-800 text-xs font-medium hover:bg-[#F5EFE1] cursor-pointer min-h-[38px]"
              >
                {budgetSaved ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
                    <span>Saved</span>
                  </>
                ) : (
                  <span>Update Limit</span>
                )}
              </button>
            </form>
          ) : (
            <span className="text-xs text-stone-500">
              Budget limit managed by Flat Admin
            </span>
          )}
        </div>

        {budgetError ? (
          <p className="text-xs text-red-700" role="alert">
            {budgetError}
          </p>
        ) : null}

        <div className="space-y-1.5">
          <div
            role="progressbar"
            aria-label="Monthly budget usage"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(100, budget.percentUsed)}
            className="h-2.5 w-full bg-[#F5EFE1] rounded-full overflow-hidden border border-[#E7DEC9]"
          >
            <motion.div
              initial={{ scaleX: 0 }}
              animate={{ scaleX: budget.barWidthPercent / 100 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              style={{ transformOrigin: 'left center' }}
              className={`h-full w-full rounded-full ${budgetBarColor}`}
            />
          </div>
          <div className="flex items-center justify-between text-xs text-stone-500 font-mono tabular-nums">
            <span>{formatCurrency(0, state.currency)}</span>
            <span>85% alert threshold</span>
            <span>{formatCurrency(budget.limit, state.currency)}</span>
          </div>
        </div>

        {budget.status === 'exceeded' ? (
          <div
            role="alert"
            className="flex items-start gap-3 p-4 rounded-lg bg-red-50 border border-red-200 text-red-900"
          >
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs leading-relaxed">
              <span className="font-semibold">Budget exceeded:</span> Total mess expenses for{' '}
              {formatMonthLabel(selectedMonth)} ({formatCurrency(budget.spent, state.currency)}) have
              exceeded the monthly limit of {formatCurrency(budget.limit, state.currency)} by{' '}
              <span className="font-mono tabular-nums font-semibold">
                {formatCurrency(budget.overBy, state.currency)}
              </span>
              . Consider reviewing large grocery items or adjusting next week&apos;s menu.
            </div>
          </div>
        ) : budget.status === 'approaching' ? (
          <div className="flex items-start gap-3 p-4 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs leading-relaxed">
              <span className="font-semibold">Approaching monthly limit:</span> Flatmates have used{' '}
              <span className="font-mono tabular-nums font-semibold">{budget.percentUsed}%</span>{' '}
              of the monthly budget with{' '}
              <span className="font-mono tabular-nums font-semibold">
                {formatCurrency(budget.remaining, state.currency)}
              </span>{' '}
              remaining.
            </div>
          </div>
        ) : null}
      </section>

      {/* Interactive Daily / Weekly / Monthly Expense Graph */}
      <ExpenseTrendGraph
        expenses={state.expenses}
        currency={state.currency}
        referenceMonth={selectedMonth}
        todayIso={todayIso}
        initialGranularity="daily"
        onLogExpense={onLogFirstExpense}
      />

      {summary.entryCount === 0 ? (
        <section className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl p-10 text-center space-y-3 shadow-xs">
          <h2 className="text-base font-semibold text-stone-900">
            No expenses logged for {formatMonthLabel(selectedMonth)}
          </h2>
          <p className="text-xs text-stone-500 max-w-md mx-auto">
            Once someone logs groceries, meat, vegetables, or gas for{' '}
            {formatMonthLabel(selectedMonth)}, per-person shares and exact settlement
            transfers will appear here automatically.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onLogFirstExpense}
              className="px-4 py-2 rounded-lg bg-[#1B4D3E] text-white text-sm font-medium hover:bg-[#143B2F] cursor-pointer"
            >
              Log First Expense
            </button>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Per-Person Ledger Table */}
          <section className="lg:col-span-7 fm-card overflow-hidden">
            <div className="px-6 py-4 fm-card-header">
              <h2 className="text-base font-semibold text-stone-900">
                Member Balances
              </h2>
              <p className="text-xs text-stone-500">
                Paid vs. fair share
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E7DEC9] text-xs font-medium text-stone-500 bg-[#F5EFE1]">
                    <th className="py-2.5 pl-6 pr-3">Member</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Paid</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Fair share</th>
                    <th className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">Net balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7DEC9] text-sm">
                  {summary.perPerson.map((person) => {
                    const isPositive = person.netBalance > 0.01;
                    const isNegative = person.netBalance < -0.01;
                    const statusLabel = isPositive
                      ? 'Gets back'
                      : isNegative
                        ? 'Owes'
                        : 'Settled';

                    return (
                      <tr key={person.id} className="hover:bg-[#F5EFE1]/70 transition-colors">
                        <td className="py-3.5 pl-6 pr-3">
                          <div className="font-semibold text-stone-900">
                            {person.name}
                          </div>
                          <div className="text-xs text-stone-500 font-mono tabular-nums">
                            {person.expenseCountPaid} paid · {person.expenseCountShared} shared
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono tabular-nums text-stone-800 whitespace-nowrap">
                          {formatCurrency(person.totalPaid, state.currency)}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono tabular-nums text-stone-600 whitespace-nowrap">
                          {formatCurrency(person.fairShare, state.currency)}
                        </td>
                        <td className="py-3.5 pl-3 pr-6 text-right whitespace-nowrap">
                          <div
                            className={`font-mono tabular-nums font-semibold ${
                              isPositive
                                ? 'text-[#1B4D3E]'
                                : isNegative
                                  ? 'text-red-700'
                                  : 'text-stone-600'
                            }`}
                          >
                            {isPositive ? '+' : ''}
                            {formatCurrency(person.netBalance, state.currency)}
                          </div>
                          <div
                            className={`text-xs ${
                              isPositive
                                ? 'text-[#1B4D3E]'
                                : isNegative
                                  ? 'text-red-700'
                                  : 'text-stone-500'
                            }`}
                          >
                            {statusLabel}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Category Breakdown */}
            <div className="px-6 py-5 border-t border-[#E7DEC9] space-y-3 bg-[#F5EFE1]">
              <h3 className="text-xs font-semibold text-stone-700">
                Spend by Category
              </h3>
              <div className="space-y-2.5">
                {summary.categories.map((cat) => (
                  <div key={cat.category} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-stone-700 font-medium">{cat.category}</span>
                      <span className="font-mono tabular-nums text-stone-600">
                        {formatCurrency(cat.total, state.currency)} ({cat.percentage}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-[#E7DEC9] rounded-full overflow-hidden">
                      <motion.div
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: Math.max(3, cat.percentage) / 100 }}
                        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                        style={{ transformOrigin: 'left center' }}
                        className="h-full w-full bg-[#1B4D3E] rounded-full"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Simplified Settlement Transfers & WhatsApp Summary */}
          <div className="lg:col-span-5 space-y-8">
            <section className="fm-card overflow-hidden">
              <div className="px-6 py-4 fm-card-header">
                <h2 className="text-base font-semibold text-stone-900">
                  Who Pays Whom
                </h2>
                <p className="text-xs text-stone-500">
                  Easiest way to settle {formatMonthLabel(selectedMonth)}
                </p>
              </div>

              {summary.settlements.length === 0 ? (
                <div className="p-6 text-sm text-[#1B4D3E] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    Everyone&apos;s contributions are squared up for {formatMonthLabel(selectedMonth)}. No transfers left.
                  </span>
                </div>
              ) : (
                <ul className="divide-y divide-[#E7DEC9]">
                  {summary.settlements.map((t, idx) => {
                    const isSettlingThis =
                      settlingTransfer?.fromId === t.fromId &&
                      settlingTransfer?.toId === t.toId;
                    const fromFlatmate = state.flatmates.find((f) => f.id === t.fromId);
                    const remindUrl = buildWhatsAppShareUrl(
                      formatSettlementReminderMessage({
                        flatName: state.flatName,
                        monthLabel: formatMonthLabel(selectedMonth),
                        fromName: t.fromName,
                        toName: t.toName,
                        amountLabel: formatCurrency(t.amount, state.currency),
                      }),
                      fromFlatmate?.phone,
                    );
                    return (
                      <li key={`${t.fromId}-${t.toId}-${idx}`} className="px-6 py-4 space-y-3">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2 text-sm min-w-0">
                            <span className="font-semibold text-stone-900 truncate">
                              {t.fromName}
                            </span>
                            <ArrowRight
                              className="w-4 h-4 text-stone-400 shrink-0"
                              aria-hidden="true"
                            />
                            <span className="font-semibold text-[#1B4D3E] truncate">
                              {t.toName}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono tabular-nums font-bold text-stone-900 whitespace-nowrap">
                              {formatCurrency(t.amount, state.currency)}
                            </span>
                            <a
                              href={remindUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Send payment reminder to ${t.fromName} on WhatsApp`}
                              aria-label={`Remind ${t.fromName} on WhatsApp`}
                              className="p-1.5 rounded-lg border border-[#E7DEC9] bg-[#F7F2E7] text-[#1B4D3E] hover:bg-[#EFE7D4] transition-colors"
                            >
                              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            </a>
                            {onRecordSettlement ? (
                              <button
                                type="button"
                                onClick={() => {
                                  if (isSettlingThis) {
                                    setSettlingTransfer(null);
                                  } else {
                                    setSettlingTransfer(t);
                                    setSettleAmount(String(t.amount));
                                    setSettleNote('');
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg border border-[#1B4D3E]/30 bg-emerald-50 text-[#1B4D3E] text-xs font-semibold hover:bg-[#1B4D3E] hover:text-white transition-colors cursor-pointer"
                              >
                                {isSettlingThis ? 'Cancel' : 'Mark Paid'}
                              </button>
                            ) : null}
                          </div>
                        </div>

                        {isSettlingThis ? (
                          <form
                            onSubmit={(e) => void handleConfirmSettlement(e)}
                            className="p-3 rounded-xl bg-[#F5EFE1] border border-[#E7DEC9] space-y-2.5"
                          >
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="number"
                                step="any"
                                min="1"
                                required
                                aria-label="Paid amount"
                                value={settleAmount}
                                onChange={(e) => setSettleAmount(e.target.value)}
                                className="rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] px-2.5 py-1.5 text-xs font-mono text-stone-900"
                              />
                              <select
                                aria-label="Payment method"
                                value={settleMethod}
                                onChange={(e) =>
                                  setSettleMethod(e.target.value as PaymentMethod)
                                }
                                className="rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] px-2.5 py-1.5 text-xs text-stone-900"
                              >
                                {PAYMENT_METHODS.map((m) => (
                                  <option key={m} value={m}>
                                    {m}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <input
                              type="text"
                              placeholder="Optional note / TXN ref (e.g. JazzCash #4821)"
                              value={settleNote}
                              onChange={(e) => setSettleNote(e.target.value)}
                              className="w-full rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] px-2.5 py-1.5 text-xs text-stone-900"
                            />
                            <button
                              type="submit"
                              disabled={settleBusy}
                              className="w-full py-1.5 rounded-lg bg-[#1B4D3E] text-white text-xs font-semibold hover:bg-[#143B2F] disabled:opacity-50 cursor-pointer"
                            >
                              {settleBusy ? 'Recording payment...' : 'Confirm Payment'}
                            </button>
                          </form>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}

              {summary.recordedPayments.length > 0 ? (
                <div className="border-t border-[#E7DEC9] bg-[#F5EFE1]/60 px-6 py-4 space-y-2.5">
                  <h3 className="text-xs font-semibold text-stone-700">
                    Recorded Payments ({summary.recordedPayments.length})
                  </h3>
                  <ul className="space-y-2">
                    {summary.recordedPayments.map((payment) => {
                      const fromName = flatmateNameById.get(payment.fromId) ?? 'Member';
                      const toName = flatmateNameById.get(payment.toId) ?? 'Member';
                      const canDelete =
                        isAdmin || (currentUid && payment.createdByUid === currentUid);
                      return (
                        <li
                          key={payment.id}
                          className="flex items-center justify-between gap-2 text-xs bg-[#FFFDF9] border border-[#E7DEC9] rounded-xl px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-stone-900">
                              {fromName} → {toName}{' '}
                              <span className="font-mono font-semibold text-[#1B4D3E]">
                                {formatCurrency(payment.amount, state.currency)}
                              </span>
                            </div>
                            <div className="text-[11px] text-stone-500">
                              {formatCompactDate(payment.date)} · {payment.method}
                              {payment.note ? ` · ${payment.note}` : ''}
                              {payment.createdByName
                                ? ` · by ${payment.createdByName}`
                                : ''}
                            </div>
                          </div>
                          {canDelete && onDeleteSettlement ? (
                            <button
                              type="button"
                              onClick={() => void onDeleteSettlement(payment.id)}
                              aria-label="Remove recorded payment"
                              className="p-1.5 rounded-lg text-stone-400 hover:text-red-700 hover:bg-red-50 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
            </section>

            <section className="fm-card overflow-hidden">
              <div className="px-6 py-4 fm-card-header flex items-center justify-between">
                <h2 className="text-base font-semibold text-stone-900">
                  WhatsApp Report
                </h2>
              </div>
              <div className="p-6 space-y-4">
                <pre className="p-4 rounded-xl bg-[#F5EFE1] border border-[#E7DEC9] text-xs font-mono text-stone-800 whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                  {monthlyWhatsAppText}
                </pre>
                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-800 text-sm font-medium hover:bg-[#F5EFE1] cursor-pointer"
                >
                  {copiedSummary ? (
                    <>
                      <Check className="w-4 h-4 text-[#1B4D3E]" aria-hidden="true" />
                      <span>Copied report</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" aria-hidden="true" />
                      <span>Copy monthly report</span>
                    </>
                  )}
                </button>
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
