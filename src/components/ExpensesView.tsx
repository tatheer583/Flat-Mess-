import { useEffect, useMemo, useRef, useState } from 'react';
import { CopyPlus, Lock, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { formatCompactDate, formatMonthLabel, getMonthKeyFromIso } from '../lib/dates';
import {
  formatCurrency,
  suggestExpenseCategory,
  validateExpenseInput,
} from '../lib/expenses';
import { canModifyExpense, getEatingFlatmateIds } from '../lib/groupAuth';
import {
  EXPENSE_CATEGORIES,
  type Expense,
  type ExpenseCategory,
  type GroupRole,
  type MessState,
} from '../lib/types';
import { ExpenseTrendGraph } from './ExpenseTrendGraph';

const QUICK_EXPENSE_PRESETS: Array<{
  label: string;
  description: string;
  category: ExpenseCategory;
}> = [
  { label: 'Chicken', description: 'Chicken', category: 'Meat & Poultry' },
  { label: 'Vegetables', description: 'Fresh vegetables', category: 'Vegetables' },
  { label: 'Milk & Bread', description: 'Milk & bread', category: 'Dairy & Bread' },
  { label: 'Atta / Rice', description: 'Atta / Rice', category: 'Groceries' },
  { label: 'Oil & Spices', description: 'Cooking oil & spices', category: 'Spices & Oil' },
  { label: 'Gas / Water', description: 'Gas / water refill', category: 'Gas & Utilities' },
];

export interface ExpensePrefillDraft {
  id: number;
  description: string;
  category: ExpenseCategory;
}

interface ExpensesViewProps {
  state: MessState;
  todayIso: string;
  focusFormSignal: number;
  currentUid?: string | null;
  currentRole?: GroupRole | null;
  activeFlatmateId?: string | null;
  prefillDraft?: ExpensePrefillDraft | null;
  onAddExpense: (payload: Omit<Expense, 'id' | 'createdAt'>) => Promise<boolean> | void;
  onUpdateExpense: (id: string, payload: Omit<Expense, 'id' | 'createdAt'>) => Promise<boolean> | void;
  onDeleteExpense: (id: string) => Promise<boolean> | void;
}

export function ExpensesView({
  state,
  todayIso,
  focusFormSignal,
  currentUid = null,
  currentRole = 'admin',
  activeFlatmateId = null,
  prefillDraft = null,
  onAddExpense,
  onUpdateExpense,
  onDeleteExpense,
}: ExpensesViewProps) {
  const allFlatmateIds = useMemo(
    () => state.flatmates.map((f) => f.id),
    [state.flatmates],
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [date, setDate] = useState(todayIso);
  const [amount, setAmount] = useState('');
  const [paidById, setPaidById] = useState(
    activeFlatmateId && allFlatmateIds.includes(activeFlatmateId)
      ? activeFlatmateId
      : state.flatmates[0]?.id ?? '',
  );
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('Groceries');
  const [categoryManuallyPicked, setCategoryManuallyPicked] = useState(false);
  const [splitBetweenIds, setSplitBetweenIds] = useState<string[]>(allFlatmateIds);

  const eatingIdsForDate = useMemo(
    () => getEatingFlatmateIds(state.flatmates, state.mealAttendance, date),
    [state.flatmates, state.mealAttendance, date],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [payerFilter, setPayerFilter] = useState<string>('all');

  const formSectionRef = useRef<HTMLElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);

  const defaultPayerId = useMemo(
    () =>
      activeFlatmateId && allFlatmateIds.includes(activeFlatmateId)
        ? activeFlatmateId
        : state.flatmates[0]?.id ?? '',
    [activeFlatmateId, allFlatmateIds, state.flatmates],
  );

  useEffect(() => {
    if (!editingId) {
      setDate(todayIso);
    }
  }, [todayIso, editingId]);

  useEffect(() => {
    if (focusFormSignal > 0) {
      amountInputRef.current?.focus();
    }
  }, [focusFormSignal]);

  useEffect(() => {
    if (prefillDraft && !editingId) {
      setDescription(prefillDraft.description);
      setCategory(prefillDraft.category);
      setDate(todayIso);
      if (activeFlatmateId && allFlatmateIds.includes(activeFlatmateId)) {
        setPaidById(activeFlatmateId);
      }
      amountInputRef.current?.focus();
    }
  }, [prefillDraft, editingId, todayIso, activeFlatmateId, allFlatmateIds]);

  useEffect(() => {
    if (!editingId && activeFlatmateId && allFlatmateIds.includes(activeFlatmateId)) {
      setPaidById(activeFlatmateId);
    }
  }, [activeFlatmateId, allFlatmateIds, editingId]);

  // Keep split selection synced if flatmates change while not editing
  useEffect(() => {
    if (!editingId) {
      setSplitBetweenIds((prev) => {
        const valid = prev.filter((id) => allFlatmateIds.includes(id));
        return valid.length > 0 ? valid : allFlatmateIds;
      });
      if (!allFlatmateIds.includes(paidById)) {
        setPaidById(allFlatmateIds[0] ?? '');
      }
    }
  }, [allFlatmateIds, editingId, paidById]);

  const flatmateById = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of state.flatmates) {
      map.set(f.id, f.name);
    }
    return map;
  }, [state.flatmates]);

  const availableMonths = useMemo(() => {
    const set = new Set<string>([getMonthKeyFromIso(todayIso)]);
    for (const exp of state.expenses) {
      set.add(getMonthKeyFromIso(exp.date));
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [state.expenses, todayIso]);

  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...state.expenses]
      .filter((exp) => {
        if (monthFilter !== 'all' && getMonthKeyFromIso(exp.date) !== monthFilter) {
          return false;
        }
        if (categoryFilter !== 'all' && exp.category !== categoryFilter) {
          return false;
        }
        if (payerFilter !== 'all' && exp.paidById !== payerFilter) {
          return false;
        }
        if (q) {
          const payerName = (flatmateById.get(exp.paidById) ?? '').toLowerCase();
          return (
            exp.description.toLowerCase().includes(q) ||
            exp.category.toLowerCase().includes(q) ||
            payerName.includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [state.expenses, monthFilter, categoryFilter, payerFilter, searchQuery, flatmateById]);

  const filteredTotal = useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + e.amount, 0),
    [filteredExpenses],
  );

  const todayTotal = useMemo(
    () =>
      state.expenses
        .filter((e) => e.date === todayIso)
        .reduce((sum, e) => sum + e.amount, 0),
    [state.expenses, todayIso],
  );

  const parsedLiveAmount = useMemo(() => {
    const num = Number(amount);
    return Number.isFinite(num) && num > 0 ? num : 0;
  }, [amount]);

  const perPersonShare = useMemo(() => {
    if (parsedLiveAmount <= 0 || splitBetweenIds.length === 0) return 0;
    return parsedLiveAmount / splitBetweenIds.length;
  }, [parsedLiveAmount, splitBetweenIds.length]);

  const resetForm = () => {
    setEditingId(null);
    setDate(todayIso);
    setAmount('');
    setPaidById(defaultPayerId);
    setDescription('');
    setCategory('Groceries');
    setCategoryManuallyPicked(false);
    setSplitBetweenIds(allFlatmateIds);
    setErrors({});
  };

  const toggleSplitMember = (id: string) => {
    setSplitBetweenIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
    setErrors((prev) => {
      if (!prev.splitBetweenIds) return prev;
      const next = { ...prev };
      delete next.splitBetweenIds;
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const check = validateExpenseInput({
      date,
      amount,
      paidById,
      description,
      splitBetweenIds,
    });

    if (!check.valid) {
      setErrors(check.errors as Record<string, string>);
      setFormNotice(null);
      return;
    }

    const payload: Omit<Expense, 'id' | 'createdAt'> = {
      date: date.trim(),
      amount: check.parsedAmount,
      paidById,
      description: description.trim(),
      category,
      splitBetweenIds,
    };

    setSubmitting(true);
    try {
      const ok = editingId
        ? await onUpdateExpense(editingId, payload)
        : await onAddExpense(payload);
      if (ok === false) return;

      if (editingId) {
        setFormNotice('Expense updated.');
      } else {
        setFormNotice(`Logged ${formatCurrency(check.parsedAmount, state.currency)} for ${payload.description}.`);
      }

      resetForm();
      window.setTimeout(() => setFormNotice(null), 3000);
    } finally {
      setSubmitting(false);
    }
  };

  const startEditing = (exp: Expense) => {
    setEditingId(exp.id);
    setDate(exp.date);
    setAmount(String(exp.amount));
    setPaidById(exp.paidById);
    setDescription(exp.description);
    setCategory(exp.category);
    setCategoryManuallyPicked(true);
    setSplitBetweenIds(
      exp.splitBetweenIds.filter((id) => allFlatmateIds.includes(id)),
    );
    setErrors({});
    setFormNotice(null);
    formSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    amountInputRef.current?.focus();
  };

  const repeatExpense = (exp: Expense) => {
    setEditingId(null);
    setDate(todayIso);
    setAmount(String(exp.amount));
    setPaidById(defaultPayerId);
    setDescription(exp.description);
    setCategory(exp.category);
    setCategoryManuallyPicked(true);
    const validSplit = exp.splitBetweenIds.filter((id) => allFlatmateIds.includes(id));
    setSplitBetweenIds(validSplit.length > 0 ? validSplit : allFlatmateIds);
    setErrors({});
    setFormNotice(`Copied "${exp.description}" for today — check amount and click Add Expense.`);
    formSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    amountInputRef.current?.focus();
    amountInputRef.current?.select();
  };

  const applyQuickPreset = (preset: {
    description: string;
    category: ExpenseCategory;
  }) => {
    setDescription(preset.description);
    setCategory(preset.category);
    setCategoryManuallyPicked(true);
    setErrors((p) => ({ ...p, description: '' }));
    amountInputRef.current?.focus();
  };

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Expense Entry / Edit Form */}
      <section ref={formSectionRef} className="lg:col-span-5 fm-card overflow-hidden">
        <div className="px-6 py-4 fm-card-header flex items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-semibold text-stone-900">
              {editingId ? 'Edit Expense' : 'Add Expense'}
            </h1>
            <p className="text-xs text-stone-500">
              Split shared flat bills equally
            </p>
          </div>
          {editingId ? (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 text-xs font-medium text-stone-600 hover:text-stone-900 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Cancel</span>
            </button>
          ) : null}
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-6 space-y-5">
          {formNotice ? (
            <div
              role="status"
              className="px-3.5 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-[#1B4D3E]"
            >
              {formNotice}
            </div>
          ) : null}

          {!editingId ? (
            <div className="space-y-1.5">
              <span className="block text-[11px] font-medium text-stone-500">
                Quick pick
              </span>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_EXPENSE_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => applyQuickPreset(preset)}
                    className="px-2.5 py-1 rounded-full text-xs font-medium bg-[#F7F2E7] border border-[#E6DCC6] text-stone-700 hover:border-[#1B4D3E] hover:text-[#1B4D3E] transition-colors cursor-pointer"
                  >
                    + {preset.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="expense-date" className="block text-xs font-medium text-stone-700">
                Date
              </label>
              <input
                id="expense-date"
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  setErrors((p) => ({ ...p, date: '' }));
                }}
                className="w-full rounded-lg border border-[#E7DEC9] px-3 py-2 text-sm font-mono tabular-nums text-stone-900 bg-[#F5EFE1] focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
              />
              {errors.date ? (
                <p className="text-xs text-red-600">{errors.date}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="expense-amount" className="block text-xs font-medium text-stone-700">
                Amount ({state.currency})
              </label>
              <input
                ref={amountInputRef}
                id="expense-amount"
                type="number"
                inputMode="decimal"
                min="1"
                step="any"
                placeholder="e.g. 1450"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setErrors((p) => ({ ...p, amount: '' }));
                }}
                className="w-full rounded-lg border border-[#E7DEC9] px-3 py-2 text-sm font-mono tabular-nums text-stone-900 bg-[#F5EFE1] focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
              />
              {errors.amount ? (
                <p className="text-xs text-red-600">{errors.amount}</p>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="expense-paid-by" className="block text-xs font-medium text-stone-700">
                Paid by
              </label>
              <select
                id="expense-paid-by"
                value={paidById}
                onChange={(e) => {
                  setPaidById(e.target.value);
                  setErrors((p) => ({ ...p, paidById: '' }));
                }}
                className="w-full rounded-lg border border-[#E7DEC9] px-3 py-2 text-sm text-stone-900 bg-[#F5EFE1] focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
              >
                {state.flatmates.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              {errors.paidById ? (
                <p className="text-xs text-red-600">{errors.paidById}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="expense-category" className="block text-xs font-medium text-stone-700">
                Category
              </label>
              <select
                id="expense-category"
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value as ExpenseCategory);
                  setCategoryManuallyPicked(true);
                }}
                className="w-full rounded-lg border border-[#E7DEC9] px-3 py-2 text-sm text-stone-900 bg-[#F5EFE1] focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
              >
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="expense-description" className="block text-xs font-medium text-stone-700">
              Item / Note
            </label>
            <input
              id="expense-description"
              type="text"
              placeholder="e.g. Chicken 2kg, tomatoes & yogurt"
              value={description}
              onChange={(e) => {
                const nextVal = e.target.value;
                setDescription(nextVal);
                setErrors((p) => ({ ...p, description: '' }));
                if (!categoryManuallyPicked) {
                  const suggested = suggestExpenseCategory(nextVal);
                  if (suggested) setCategory(suggested);
                }
              }}
              className="w-full rounded-xl fm-input px-3 py-2 text-sm"
            />
            {errors.description ? (
              <p className="text-xs text-red-600">{errors.description}</p>
            ) : null}
          </div>

          <fieldset className="space-y-2.5 pt-2 border-t border-[#E7DEC9]">
            <div className="flex items-center justify-between gap-2">
              <legend className="text-xs font-medium text-stone-700">
                Split between ({splitBetweenIds.length}/{state.flatmates.length})
              </legend>
              <div className="flex items-center gap-3 text-xs">
                {eatingIdsForDate.length > 0 &&
                eatingIdsForDate.length < allFlatmateIds.length ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSplitBetweenIds(eatingIdsForDate);
                      setErrors((p) => ({ ...p, splitBetweenIds: '' }));
                    }}
                    className="text-amber-700 hover:underline font-medium cursor-pointer"
                  >
                    Eating ({eatingIdsForDate.length})
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setSplitBetweenIds(allFlatmateIds);
                    setErrors((p) => ({ ...p, splitBetweenIds: '' }));
                  }}
                  className="text-[#1B4D3E] hover:underline font-medium cursor-pointer"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={() => setSplitBetweenIds([])}
                  className="text-stone-500 hover:text-stone-800 cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {state.flatmates.map((f) => {
                const checked = splitBetweenIds.includes(f.id);
                return (
                  <label
                    key={f.id}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm cursor-pointer transition-colors ${
                      checked
                        ? 'border-[#1B4D3E] bg-emerald-950/[0.05] text-stone-900 font-medium'
                        : 'border-[#E7DEC9] bg-[#FFFDF9] text-stone-600 hover:bg-[#F5EFE1]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSplitMember(f.id)}
                      className="rounded border-stone-300 text-[#1B4D3E] focus:ring-[#1B4D3E]"
                    />
                    <span className="truncate">{f.name}</span>
                  </label>
                );
              })}
            </div>
            {errors.splitBetweenIds ? (
              <p className="text-xs text-red-600">{errors.splitBetweenIds}</p>
            ) : null}
          </fieldset>

          {perPersonShare > 0 ? (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#F7F2E7] border border-[#E6DCC6] flex items-center justify-between gap-2 text-xs">
              <span className="text-stone-600">
                Each person&apos;s share ({splitBetweenIds.length}{' '}
                {splitBetweenIds.length === 1 ? 'member' : 'members'})
              </span>
              <span className="font-mono tabular-nums font-bold text-[#1B4D3E]">
                {formatCurrency(perPersonShare, state.currency)}
              </span>
            </div>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl fm-btn-primary text-sm font-semibold disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B4D3E] cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>
              {submitting
                ? 'Saving...'
                : editingId
                  ? 'Save Changes'
                  : 'Add Expense'}
            </span>
          </button>
        </form>
      </section>

      {/* Expense Ledger Table */}
      <section className="lg:col-span-7 fm-card overflow-hidden">
        <div className="px-6 py-4 fm-card-header space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-stone-900">
                Expense History
              </h2>
              {todayTotal > 0 ? (
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-mono tabular-nums font-semibold text-[#1B4D3E]">
                  Today: {formatCurrency(todayTotal, state.currency)}
                </span>
              ) : null}
            </div>
            <p className="text-xs text-stone-600 whitespace-nowrap">
              <span className="font-mono tabular-nums">{filteredExpenses.length}</span>{' '}
              {filteredExpenses.length === 1 ? 'entry' : 'entries'}
              <span aria-hidden="true"> · </span>
              Total{' '}
              <span className="font-mono tabular-nums font-semibold text-stone-900">
                {formatCurrency(filteredTotal, state.currency)}
              </span>
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="relative sm:col-span-4">
              <Search
                className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search expenses"
                placeholder="Search item or payer..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
              />
            </div>

            <div className="sm:col-span-3">
              <select
                aria-label="Filter by month"
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="w-full py-1.5 px-2.5 text-xs rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] text-stone-800 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
              >
                <option value="all">All months</option>
                {availableMonths.map((mk) => (
                  <option key={mk} value={mk}>
                    {formatMonthLabel(mk)}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full py-1.5 px-2.5 text-xs rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] text-stone-800 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
              >
                <option value="all">All categories</option>
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <select
                aria-label="Filter by payer"
                value={payerFilter}
                onChange={(e) => setPayerFilter(e.target.value)}
                className="w-full py-1.5 px-2.5 text-xs rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] text-stone-800 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
              >
                <option value="all">All payers</option>
                {state.flatmates.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {filteredExpenses.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-stone-900">
              {state.expenses.length === 0
                ? 'No mess expenses logged yet'
                : 'No expenses match your filters'}
            </p>
            <p className="text-xs text-stone-500 max-w-sm mx-auto">
              {state.expenses.length === 0
                ? 'Add groceries, meat, vegetables, or gas on the left.'
                : 'Try clearing your search or month filter.'}
            </p>
            {searchQuery || monthFilter !== 'all' || categoryFilter !== 'all' || payerFilter !== 'all' ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setMonthFilter('all');
                  setCategoryFilter('all');
                  setPayerFilter('all');
                }}
                className="px-3.5 py-2 rounded-lg border border-[#E7DEC9] text-xs font-medium text-stone-700 hover:bg-[#F5EFE1] cursor-pointer"
              >
                Clear filters
              </button>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="fm-expense-ledger w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E7DEC9] text-xs font-medium text-stone-500 bg-[#F5EFE1]">
                  <th className="py-2.5 pl-6 pr-3 whitespace-nowrap">Date</th>
                  <th className="py-2.5 px-3">Item &amp; Split</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Paid by</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Amount</th>
                  <th className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7DEC9] text-sm">
                {filteredExpenses.map((exp) => {
                  const payerName = flatmateById.get(exp.paidById) ?? 'Former member';
                  const splitNames = exp.splitBetweenIds
                    .map((id) => flatmateById.get(id))
                    .filter(Boolean);
                  const splitSummary =
                    splitNames.length === state.flatmates.length
                      ? `All ${state.flatmates.length}`
                      : splitNames.join(', ');
                  const editable = canModifyExpense(exp, currentUid, currentRole);

                  return (
                    <tr key={exp.id} className="hover:bg-[#F5EFE1]/70 transition-colors">
                      <td className="py-3 pl-6 pr-3 whitespace-nowrap font-mono tabular-nums text-xs text-stone-500 align-top">
                        {formatCompactDate(exp.date)}
                      </td>
                      <td className="py-3 px-3 align-top">
                        <div className="font-medium text-stone-900">
                          {exp.description}
                        </div>
                        <div className="text-xs text-stone-500 mt-0.5">
                          <span>{exp.category}</span>
                          <span aria-hidden="true"> · </span>
                          <span>Split: {splitSummary}</span>
                          {exp.createdByName ? (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span>Logged by {exp.createdByName}</span>
                            </>
                          ) : null}
                          {exp.updatedByName ? (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="text-amber-700 font-medium">
                                Edited by {exp.updatedByName}
                              </span>
                            </>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-stone-700 align-top">
                        <span className="sm:hidden">Paid by </span>{payerName}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap font-mono tabular-nums font-semibold text-stone-900 align-top">
                        {formatCurrency(exp.amount, state.currency)}
                      </td>
                      <td className="py-3 pl-3 pr-6 text-right whitespace-nowrap align-top">
                        {!editable ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => repeatExpense(exp)}
                              title="Log again for today"
                              aria-label={`Repeat '${exp.description}'`}
                              className="p-1.5 rounded-lg text-stone-500 hover:text-[#1B4D3E] hover:bg-[#F5EFE1] transition-colors cursor-pointer"
                            >
                              <CopyPlus className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <span
                              title="Only Flat Admin or the member who logged this expense can edit or delete it"
                              className="inline-flex items-center gap-1 text-[11px] text-stone-400"
                            >
                              <Lock className="w-3 h-3" aria-hidden="true" />
                            </span>
                          </div>
                        ) : confirmDeleteId === exp.id ? (
                          <div className="inline-flex items-center gap-1 text-xs">
                            <button
                              type="button"
                              onClick={() => {
                                void onDeleteExpense(exp.id);
                                setConfirmDeleteId(null);
                                if (editingId === exp.id) resetForm();
                              }}
                              className="px-2 py-1 rounded-md bg-red-600 text-white font-medium hover:bg-red-700 cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-md border border-[#E7DEC9] text-stone-600 hover:bg-[#F5EFE1] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => repeatExpense(exp)}
                              title="Log again for today"
                              aria-label={`Repeat '${exp.description}'`}
                              className="p-1.5 rounded-lg text-stone-500 hover:text-[#1B4D3E] hover:bg-[#F5EFE1] transition-colors cursor-pointer"
                            >
                              <CopyPlus className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                startEditing(exp);
                              }}
                              aria-label={`Edit '${exp.description}'`}
                              className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 hover:bg-[#F5EFE1] transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(exp.id)}
                              aria-label={`Delete '${exp.description}'`}
                              className="p-1.5 rounded-lg text-stone-500 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      </div>

      <ExpenseTrendGraph
        expenses={filteredExpenses}
        currency={state.currency}
        referenceMonth={
          monthFilter === 'all' ? getMonthKeyFromIso(todayIso) : monthFilter
        }
        todayIso={todayIso}
        initialGranularity="daily"
        onLogExpense={() => amountInputRef.current?.focus()}
      />
    </div>
  );
}
