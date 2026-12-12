import test from 'node:test';
import assert from 'node:assert/strict';
import { addDaysIso, diffDaysIso, getDayKeyFromIso, shiftMonthKey } from './dates';
import { getCookForDate, getSevenDayRota } from './rota';
import {
  calculateMonthlySummary,
  computeSettlements,
  evaluateMonthlyBudget,
  splitAmountExactCents,
  validateExpenseInput,
} from './expenses';
import {
  formatDailyWhatsAppMessage,
  formatMonthlyWhatsAppMessage,
  formatPersonalCookAlert,
} from './messages';
import { getDueReminderSlots } from './scheduler';
import { createInitialMessState, DEFAULT_FLATMATES, DEFAULT_WEEKLY_MENU } from './seed';
import type { Expense, SettlementPayment } from './types';

test('pausing a cook advances the rota until they resume', () => {
  const people = DEFAULT_FLATMATES.slice(0, 3);
  const [a, b, c] = people.map(person => person.id);
  const history = {
    '2026-03-02': { [b]: true },
    '2026-03-05': { [b]: false },
  };
  const cook = (date: string, swaps = {}) =>
    getCookForDate(people, '2026-03-01', date, swaps, history).cook?.id;
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(day => cook(`2026-03-0${day}`)),
    [a, c, a, c, a, b, c]);
  assert.equal(cook('2026-03-02', { '2026-03-02': b }), c);
  assert.equal(cook('2026-03-02', { '2026-03-02': a }), a);
  const allPaused = { '2026-03-01': { [a]: true, [b]: true, [c]: true } };
  assert.equal(getCookForDate(people, '2026-03-01', '2026-03-02', {}, allPaused).cook, null);
});

test('ISO date arithmetic works cleanly across month and leap boundaries', () => {
  assert.equal(addDaysIso('2026-02-28', 1), '2026-03-01');
  assert.equal(addDaysIso('2024-02-28', 1), '2024-02-29');
  assert.equal(diffDaysIso('2026-03-01', '2026-03-08'), 7);
  assert.equal(diffDaysIso('2026-03-08', '2026-03-01'), -7);
  assert.equal(getDayKeyFromIso('2026-03-02'), 'mon');
  assert.equal(shiftMonthKey('2026-01', -1), '2025-12');
});

test('cook rota cycles deterministically forward, backward, and with overrides', () => {
  const start = '2026-03-01';
  // Day 0 => Saqlain, Day 1 => Waqar, Day 5 => Saqlain again
  assert.equal(getCookForDate(DEFAULT_FLATMATES, start, '2026-03-01').cook?.name, 'Saqlain');
  assert.equal(getCookForDate(DEFAULT_FLATMATES, start, '2026-03-02').cook?.name, 'Waqar');
  assert.equal(getCookForDate(DEFAULT_FLATMATES, start, '2026-03-06').cook?.name, 'Saqlain');
  // Negative offset wraps cleanly
  assert.equal(getCookForDate(DEFAULT_FLATMATES, start, '2026-02-28').cook?.name, 'Akram');

  // Override takes precedence
  const overridden = getCookForDate(DEFAULT_FLATMATES, start, '2026-03-02', {
    '2026-03-02': 'fm-tatheer',
  });
  assert.equal(overridden.cook?.name, 'Tatheer');
  assert.equal(overridden.isOverride, true);
});

test('seven-day rota links today and tomorrow menus accurately', () => {
  const rota = getSevenDayRota(
    DEFAULT_FLATMATES,
    '2026-03-02', // Monday
    '2026-03-02',
    DEFAULT_WEEKLY_MENU,
  );
  assert.equal(rota.length, 7);
  assert.equal(rota[0].isToday, true);
  assert.equal(rota[0].weekdayName, 'Monday');
  assert.equal(rota[0].cook?.name, 'Saqlain');
  assert.equal(rota[0].lunch, 'Off (Dinner only)');
  assert.equal(rota[0].dinner, 'Daal');
  assert.equal(rota[1].isTomorrow, true);
  assert.equal(rota[1].cook?.name, 'Waqar');
  assert.equal(rota[1].dinner, 'Sabzi Pindi');
  assert.equal(rota[5].dinner, 'Karahi');
  assert.equal(rota[6].dinner, 'Biryani');
});

test('expense validation rejects missing or invalid fields', () => {
  const invalid = validateExpenseInput({
    date: '',
    amount: '0',
    paidById: '',
    description: 'a',
    splitBetweenIds: [],
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.date);
  assert.ok(invalid.errors.amount);
  assert.ok(invalid.errors.paidById);
  assert.ok(invalid.errors.description);
  assert.ok(invalid.errors.splitBetweenIds);

  const valid = validateExpenseInput({
    date: '2026-03-10',
    amount: '1450',
    paidById: 'fm-saqlain',
    description: 'Chicken & spices',
    splitBetweenIds: ['fm-saqlain', 'fm-waqar'],
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.parsedAmount, 1450);
});

test('exact split and minimum-transfer settlement math conserve totals', () => {
  // 100 split 3 ways => 33.34 + 33.33 + 33.33 = 100.00
  const shares = splitAmountExactCents(100, 3);
  assert.deepEqual(shares, [3334, 3333, 3333]);
  assert.equal(shares.reduce((a, b) => a + b, 0), 10000);

  const flatmates = DEFAULT_FLATMATES.slice(0, 4); // 4 flatmates
  const expenses: Expense[] = [
    {
      id: 'e1',
      date: '2026-03-05',
      amount: 2000,
      paidById: 'fm-saqlain',
      description: 'Groceries',
      category: 'Groceries',
      splitBetweenIds: flatmates.map((f) => f.id),
      createdAt: '2026-03-05T10:00:00Z',
    },
    {
      id: 'e2',
      date: '2026-03-06',
      amount: 600,
      paidById: 'fm-waqar',
      description: 'Tea & milk (3 members)',
      category: 'Dairy & Bread',
      splitBetweenIds: ['fm-saqlain', 'fm-waqar', 'fm-imran'],
      createdAt: '2026-03-06T10:00:00Z',
    },
  ];

  const summary = calculateMonthlySummary(expenses, flatmates, '2026-03');
  assert.equal(summary.totalSpent, 2600);
  assert.equal(summary.entryCount, 2);
  assert.equal(summary.activeDays, 2);

  // Sum of net balances must equal 0
  const netSum = summary.perPerson.reduce((acc, p) => acc + p.netBalance, 0);
  assert.equal(Math.round(netSum * 100), 0);

  // Settlements should sum to 1300 all going to Saqlain
  const transferSum = summary.settlements.reduce((acc, t) => acc + t.amount, 0);
  assert.equal(transferSum, 1300);
  assert.equal(summary.settlements.length, 3);
  assert.ok(summary.settlements.every((t) => t.toName === 'Saqlain'));
});

test('computeSettlements simplifies multi-creditor debts in minimum transfers', () => {
  const transfers = computeSettlements([
    { id: '1', name: 'A', netBalance: 500 },
    { id: '2', name: 'B', netBalance: 300 },
    { id: '3', name: 'C', netBalance: -600 },
    { id: '4', name: 'D', netBalance: -200 },
  ]);
  assert.equal(transfers.length, 3);
  assert.equal(transfers.reduce((acc, t) => acc + t.amount, 0), 800);
});

test('WhatsApp daily, personal cooking-day, and monthly formatters include required details', () => {
  const daily = formatDailyWhatsAppMessage({
    flatName: 'Flat 4B Mess',
    date: '2026-03-02',
    cookName: 'Saqlain',
    tomorrowCookName: 'Waqar',
    lunch: 'Off (Dinner only)',
    dinner: 'Daal',
    includeTomorrow: true,
  });
  assert.match(daily, /Cook today: \*Saqlain\*/);
  assert.match(daily, /wash plates & kitchen cleanup/i);
  assert.match(daily, /Lunch: Off \(Dinner only\)/);
  assert.match(daily, /Dinner: Daal/);
  assert.match(daily, /Tomorrow's cook: Waqar/);

  const morningPersonal = formatPersonalCookAlert({
    flatName: 'Flat 4B Mess',
    date: '2026-03-02',
    cookName: 'Saqlain',
    lunch: 'Off (Dinner only)',
    dinner: 'Daal',
    slot: 'morning',
    timeLabel: '9:00 AM',
  });
  assert.match(morningPersonal, /today is your cooking day/i);
  assert.match(morningPersonal, /wash plates & kitchen cleanup/i);
  assert.match(morningPersonal, /9:00 AM/);
  assert.match(morningPersonal, /Dinner: Daal/);

  const afternoonPersonal = formatPersonalCookAlert({
    flatName: 'Flat 4B Mess',
    date: '2026-03-02',
    cookName: 'Saqlain',
    lunch: 'Off (Dinner only)',
    dinner: 'Daal',
    slot: 'afternoon',
    timeLabel: '4:00 PM',
  });
  assert.match(afternoonPersonal, /today is your cooking day/i);
  assert.match(afternoonPersonal, /4:00 PM/);
  assert.match(afternoonPersonal, /Dinner tonight: Daal/);

  const summary = calculateMonthlySummary([], DEFAULT_FLATMATES, '2026-03');
  const monthly = formatMonthlyWhatsAppMessage({
    flatName: 'Flat 4B Mess',
    monthKey: '2026-03',
    currency: 'Rs.',
    summary,
  });
  assert.match(monthly, /March 2026 Mess Summary/);
  assert.match(monthly, /All balances are settled/);
});

test('scheduler fires morning (9:00 AM) and afternoon (4:00 PM) slots once per day in timezone', () => {
  const base = createInitialMessState('2026-11-21');
  base.reminderLogs = [];
  base.reminderConfig.timezone = 'Asia/Karachi'; // UTC+5

  // 08:30 PKT (03:30 UTC) => neither due
  const early = getDueReminderSlots(base, new Date('2026-11-21T03:30:00Z'));
  assert.equal(early.length, 0);

  // 09:05 PKT (04:05 UTC) => morning due
  const morningOnly = getDueReminderSlots(base, new Date('2026-11-21T04:05:00Z'));
  assert.deepEqual(
    morningOnly.map((s) => s.slot),
    ['morning'],
  );

  // 16:15 PKT (11:15 UTC) with morning already logged => only afternoon due
  const afternoonOnly = getDueReminderSlots(
    {
      ...base,
      reminderLogs: [
        {
          id: 'r1',
          date: '2026-11-21',
          sentAt: '2026-11-21T04:00:00Z',
          cookName: 'Usman',
          slot: 'morning',
          message: 'Morning alert',
          channel: 'WhatsApp Bot',
        },
      ],
    },
    new Date('2026-11-21T11:15:00Z'),
  );
  assert.deepEqual(
    afternoonOnly.map((s) => s.slot),
    ['afternoon'],
  );

  // Both logged => nothing due
  const noneDue = getDueReminderSlots(
    {
      ...base,
      reminderLogs: [
        {
          id: 'r1',
          date: '2026-11-21',
          sentAt: '2026-11-21T04:00:00Z',
          cookName: 'Usman',
          slot: 'morning',
          message: 'Morning alert',
          channel: 'WhatsApp Bot',
        },
        {
          id: 'r2',
          date: '2026-11-21',
          sentAt: '2026-11-21T11:00:00Z',
          cookName: 'Usman',
          slot: 'afternoon',
          message: 'Afternoon alert',
          channel: 'WhatsApp Bot',
        },
      ],
    },
    new Date('2026-11-21T12:00:00Z'),
  );
  assert.equal(noneDue.length, 0);
});

test('evaluateMonthlyBudget detects within, approaching, and exceeded states accurately', () => {
  const within = evaluateMonthlyBudget(9000, 15000);
  assert.equal(within.status, 'within');
  assert.equal(within.percentUsed, 60);
  assert.equal(within.remaining, 6000);
  assert.equal(within.overBy, 0);

  const approaching = evaluateMonthlyBudget(13200, 15000);
  assert.equal(approaching.status, 'approaching');
  assert.equal(approaching.percentUsed, 88);
  assert.equal(approaching.remaining, 1800);
  assert.equal(approaching.overBy, 0);

  const exceeded = evaluateMonthlyBudget(16450, 15000);
  assert.equal(exceeded.status, 'exceeded');
  assert.equal(exceeded.percentUsed, 110);
  assert.equal(exceeded.barWidthPercent, 100);
  assert.equal(exceeded.remaining, 0);
  assert.equal(exceeded.overBy, 1450);

  const zeroLimit = evaluateMonthlyBudget(500, 0);
  assert.equal(zeroLimit.status, 'exceeded');
  assert.equal(zeroLimit.overBy, 500);
});

test('resolveDishMethod provides complete products and steps for every menu dish and supports custom edits', async () => {
  const { formatMethodForWhatsApp, getDefaultMethodForDish, resolveDishMethod } = await import('./recipes');

  // Every day of the default 7-day menu must include required products and cooking steps
  for (const day of DEFAULT_WEEKLY_MENU) {
    const method = resolveDishMethod(day);
    assert.ok(method.ingredients.length >= 6, `${day.label} should have at least 6 required products`);
    assert.ok(method.steps.length >= 5, `${day.label} should have at least 5 cooking steps`);
    assert.ok(method.prepTime.length > 0);
    assert.ok(method.cookTime.length > 0);
  }

  // Custom dish matching & unknown dish template
  const biryaniMethod = getDefaultMethodForDish('Sindhi Biryani', 'tue');
  assert.ok(biryaniMethod.ingredients.some((i) => /rice/i.test(i.item)));

  const customTemplate = getDefaultMethodForDish('Nihari', 'tue');
  assert.ok(customTemplate.ingredients[0].item.includes('Nihari'));
  assert.ok(customTemplate.steps.length >= 4);

  // Explicit custom method overrides default
  const customSaved = resolveDishMethod({
    day: 'mon',
    lunch: 'Off (Dinner only)',
    dinner: 'Daal',
    method: {
      prepTime: '10 mins',
      cookTime: '20 mins',
      difficulty: 'Easy',
      servingsNote: '5 flatmates',
      ingredients: [{ id: 'x1', item: 'Yellow Moong Daal', quantity: '400g' }],
      steps: ['Boil lentils with garlic and turmeric.'],
    },
  });
  assert.equal(customSaved.ingredients[0].item, 'Yellow Moong Daal');

  const formatted = formatMethodForWhatsApp({
    dishTitle: 'Karahi',
    weekdayName: 'Saturday',
    method: resolveDishMethod(DEFAULT_WEEKLY_MENU[5]),
  });
  assert.match(formatted, /\*Karahi — Saturday Cooking Method\*/);
  assert.match(formatted, /\*Required Products:\*/);
  assert.match(formatted, /\*Cooking Method:\*/);
});

test('buildExpenseChartSeries aggregates daily, weekly, and monthly buckets accurately', async () => {
  const { buildExpenseChartSeries } = await import('./expenseChart');
  const expenses: Expense[] = [
    {
      id: 'g1',
      date: '2026-10-15',
      amount: 3000,
      paidById: 'fm-saqlain',
      description: 'October bulk rice',
      category: 'Groceries',
      splitBetweenIds: ['fm-saqlain', 'fm-waqar'],
      createdAt: '2026-10-15T10:00:00Z',
    },
    {
      id: 'g2',
      date: '2026-11-18',
      amount: 1200,
      paidById: 'fm-waqar',
      description: 'Chicken',
      category: 'Meat & Poultry',
      splitBetweenIds: ['fm-saqlain', 'fm-waqar'],
      createdAt: '2026-11-18T10:00:00Z',
    },
    {
      id: 'g3',
      date: '2026-11-23',
      amount: 800,
      paidById: 'fm-imran',
      description: 'Vegetables',
      category: 'Vegetables',
      splitBetweenIds: ['fm-saqlain', 'fm-waqar'],
      createdAt: '2026-11-23T10:00:00Z',
    },
    {
      id: 'g4',
      date: '2026-11-23',
      amount: 450,
      paidById: 'fm-imran',
      description: 'Yogurt & rotis',
      category: 'Dairy & Bread',
      splitBetweenIds: ['fm-saqlain', 'fm-waqar'],
      createdAt: '2026-11-23T11:00:00Z',
    },
  ];

  // Daily: 30 buckets in Nov 2026, day 23 = 1250
  const daily = buildExpenseChartSeries({
    expenses,
    granularity: 'daily',
    referenceMonth: '2026-11',
    todayIso: '2026-11-23',
  });
  assert.equal(daily.points.length, 30);
  assert.equal(daily.totalSpent, 2450);
  assert.equal(daily.activeBucketCount, 2);
  const nov23 = daily.points.find((p) => p.key === '2026-11-23');
  assert.equal(nov23?.total, 1250);
  assert.equal(nov23?.entryCount, 2);
  assert.equal(nov23?.isCurrent, true);
  assert.equal(daily.peakPoint?.key, '2026-11-23');

  // Weekly: 8 rolling weeks ending with 2026-11-23 week
  const weekly = buildExpenseChartSeries({
    expenses,
    granularity: 'weekly',
    referenceMonth: '2026-11',
    todayIso: '2026-11-23',
  });
  assert.equal(weekly.points.length, 8);
  assert.equal(weekly.totalSpent, 5450);
  assert.equal(weekly.points[7].total, 1250);
  assert.equal(weekly.points[7].isCurrent, true);

  // Monthly: 6 months ending 2026-11 (Jun..Nov 2026)
  const monthly = buildExpenseChartSeries({
    expenses,
    granularity: 'monthly',
    referenceMonth: '2026-11',
    todayIso: '2026-11-23',
  });
  assert.equal(monthly.points.length, 6);
  assert.equal(monthly.totalSpent, 5450);
  assert.equal(monthly.points[4].key, '2026-10');
  assert.equal(monthly.points[4].total, 3000);
  assert.equal(monthly.points[5].key, '2026-11');
  assert.equal(monthly.points[5].total, 2450);

  // Historical month weekly buckets + empty series safety
  const octWeekly = buildExpenseChartSeries({
    expenses,
    granularity: 'weekly',
    referenceMonth: '2026-10',
    todayIso: '2026-11-23',
  });
  assert.ok(octWeekly.points.length >= 4 && octWeekly.points.length <= 6);
  assert.equal(octWeekly.totalSpent, 3000);

  const emptyDaily = buildExpenseChartSeries({
    expenses: [],
    granularity: 'daily',
    referenceMonth: '2026-02',
    todayIso: '2026-11-23',
  });
  assert.equal(emptyDaily.points.length, 28);
  assert.equal(emptyDaily.totalSpent, 0);
  assert.equal(emptyDaily.peakPoint, null);
});

test('resolveDishImageUrl matches dishes by keyword and preserves custom URLs', async () => {
  const { DISH_IMAGE_PATHS, resolveDishImageUrl } = await import('./dishImages');
  assert.equal(
    resolveDishImageUrl({ day: 'mon', lunch: 'Off', dinner: 'Chicken Biryani' }),
    DISH_IMAGE_PATHS.biryani,
  );
  assert.equal(
    resolveDishImageUrl({ day: 'tue', lunch: 'Off', dinner: 'Beef Karahi' }),
    DISH_IMAGE_PATHS.karahi,
  );
  assert.equal(
    resolveDishImageUrl({
      day: 'wed',
      lunch: 'Off',
      dinner: 'Palak Sabzi',
      imageUrl: '/api/uploads/custom-dish.jpg',
    }),
    '/api/uploads/custom-dish.jpg',
  );
});

test('assistant helpers normalize multi-turn history, enrich context, and classify Gemini errors', async () => {
  const { buildMessAssistantPrompt, extractGeminiApiError, normalizeChatHistory } =
    await import('./assistant');

  // Drops leading model turn, merges consecutive user turns, and keeps alternating turns
  const turns = normalizeChatHistory(
    [
      { role: 'model', text: 'Stray model greeting' },
      { role: 'user', text: 'Hi' },
      { role: 'user', text: 'Who cooks today?' },
      { role: 'model', text: 'Saqlain cooks today.' },
    ],
    'What is for dinner?',
  );
  assert.equal(turns.length, 3);
  assert.equal(turns[0].role, 'user');
  assert.match(turns[0].parts[0].text, /Hi\n\nWho cooks today\?/);
  assert.equal(turns[1].role, 'model');
  assert.equal(turns[2].role, 'user');
  assert.equal(turns[2].parts[0].text, 'What is for dinner?');

  const state = createInitialMessState('2026-11-23');
  const chefPrompt = buildMessAssistantPrompt({
    state,
    todayIso: '2026-11-23',
    role: 'chef',
  });
  assert.match(chefPrompt, /Flat Mess Chef & Duty Planner/);
  assert.match(chefPrompt, /STRICT SCOPE RULE:/);
  assert.match(chefPrompt, /Upcoming 7-Day Rota & Menu:/);
  assert.match(chefPrompt, /Complete Weekly Dish Methods & Required Products:/);
  assert.match(chefPrompt, /Karahi/);

  const budgetPrompt = buildMessAssistantPrompt({
    state,
    todayIso: '2026-11-23',
    role: 'budget',
  });
  assert.match(budgetPrompt, /Budget & Expense Advisor/);
  assert.match(budgetPrompt, /Per-Person Balances:/);
  assert.match(budgetPrompt, /Current Settlements:/);

  const billingErr = extractGeminiApiError(
    Object.assign(
      new Error(
        JSON.stringify({
          error: {
            code: 403,
            message: 'The Gemini API free tier is not available for this project.',
            status: 'PERMISSION_DENIED',
          },
        }),
      ),
      { status: 403 },
    ),
  );
  assert.equal(billingErr.status, 403);
  assert.equal(billingErr.code, 'BILLING_REQUIRED');
  assert.match(billingErr.message, /\.env/);
});

test('local mess assistant answers cook turn, recipes, budget, and category questions from live state', async () => {
  const { generateLocalMessReply } = await import('./assistant');
  const state = createInitialMessState('2026-11-23');
  state.expenses = [
    {
      id: 'exp-1',
      date: '2026-11-23',
      amount: 2500,
      paidById: state.flatmates[0].id,
      description: 'Chicken & spices',
      category: 'Meat & Poultry',
      splitBetweenIds: state.flatmates.map((f) => f.id),
      createdAt: '2026-11-23T10:00:00.000Z',
    },
  ];

  const todayReply = generateLocalMessReply({
    message: 'Whose cooking turn is today, and what is the full method for tonight’s dish?',
    state,
    role: 'chef',
    todayIso: '2026-11-23',
  });
  assert.match(todayReply, /Cook & Kitchen Duty:/);
  assert.match(todayReply, /Required Products & Ingredients:/);
  assert.match(todayReply, /Step-by-Step Cooking Method:/);

  const karahiReply = generateLocalMessReply({
    message: 'List the required products and cooking steps for Saturday Karahi.',
    state,
    role: 'chef',
    todayIso: '2026-11-23',
  });
  assert.match(karahiReply, /Saturday Dish: Karahi/);
  assert.match(karahiReply, /Required Products & Ingredients:/);

  const budgetReply = generateLocalMessReply({
    message: 'Check our monthly budget status and tell me who owes whom right now.',
    state,
    role: 'budget',
    todayIso: '2026-11-23',
  });
  assert.match(budgetReply, /Monthly Budget \(2026-11\)/);
  assert.match(budgetReply, /Settlement Plan/);
  assert.match(budgetReply, /2,500/);

  const categoryReply = generateLocalMessReply({
    message: 'Summarize this month’s spending by category and suggest mess savings.',
    state,
    role: 'budget',
    todayIso: '2026-11-23',
  });
  assert.match(categoryReply, /Meat & Poultry/);
  assert.match(categoryReply, /Practical Mess Savings Tips:/);
});

test('buildMonthlyLedgerCsv escapes special characters and includes balances and settlements', async () => {
  const { buildMonthlyLedgerCsv } = await import('./export');
  const flatmates = DEFAULT_FLATMATES.slice(0, 3);
  const expenses: Expense[] = [
    {
      id: 'csv-1',
      date: '2026-12-02',
      amount: 1500,
      paidById: flatmates[0].id,
      description: 'Chicken, "fresh" tomatoes & oil',
      category: 'Meat & Poultry',
      splitBetweenIds: flatmates.map((f) => f.id),
      createdAt: '2026-12-02T09:00:00Z',
    },
  ];

  const csv = buildMonthlyLedgerCsv({
    flatName: 'Flat 4B Mess',
    monthKey: '2026-12',
    currency: 'Rs.',
    expenses,
    flatmates,
  });

  assert.match(csv, /"Chicken, ""fresh"" tomatoes & oil"/);
  assert.match(csv, /TOTAL SPENT,,,1 entries,1500\.00/);
  assert.match(csv, /Per-Person Summary/);
  assert.match(csv, /Settlement Plan/);
  assert.match(csv, /500\.00/);
});

test('workspace backup serializer and validator round-trip cleanly and reject corrupt payloads', async () => {
  const { parseWorkspaceBackup, serializeWorkspaceBackup } = await import('./backup');
  const initial = createInitialMessState('2026-12-10');
  initial.expenses = [
    {
      id: 'exp-b1',
      date: '2026-12-10',
      amount: 1200,
      paidById: initial.flatmates[0].id,
      description: 'Rice & daal bulk pack',
      category: 'Groceries',
      splitBetweenIds: initial.flatmates.map((f) => f.id),
      createdAt: '2026-12-10T08:00:00Z',
    },
  ];

  const json = serializeWorkspaceBackup(initial);
  const parsed = parseWorkspaceBackup(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.state.flatName, initial.flatName);
    assert.equal(parsed.state.flatmates.length, initial.flatmates.length);
    assert.equal(parsed.state.expenses.length, 1);
    assert.equal(parsed.state.expenses[0].amount, 1200);
  }

  const badJson = parseWorkspaceBackup('{not valid');
  assert.equal(badJson.ok, false);

  const tooFewMembers = parseWorkspaceBackup(
    JSON.stringify({ flatmates: [{ id: '1', name: 'Solo', phone: '' }], weeklyMenu: initial.weeklyMenu }),
  );
  assert.equal(tooFewMembers.ok, false);
});

test('5-flatmate monthly calculations deduplicate split participants and conserve zero net sum', () => {
  const flatmates = DEFAULT_FLATMATES; // 5 flatmates
  const expenses: Expense[] = [
    {
      id: 'dup-1',
      date: '2026-12-03',
      amount: 1000,
      paidById: flatmates[0].id,
      description: 'Groceries with accidental duplicate split id',
      category: 'Groceries',
      splitBetweenIds: [flatmates[0].id, flatmates[0].id, flatmates[1].id, flatmates[2].id, flatmates[3].id, flatmates[4].id],
      createdAt: '2026-12-03T10:00:00Z',
    },
    {
      id: 'dup-2',
      date: '2026-12-04',
      amount: 750.5,
      paidById: flatmates[2].id,
      description: 'Vegetables & milk',
      category: 'Vegetables',
      splitBetweenIds: [flatmates[1].id, flatmates[2].id, flatmates[4].id],
      createdAt: '2026-12-04T11:00:00Z',
    },
  ];

  const summary = calculateMonthlySummary(expenses, flatmates, '2026-12');
  assert.equal(summary.totalSpent, 1750.5);
  assert.equal(summary.entryCount, 2);

  const totalPaid = summary.perPerson.reduce((sum, p) => sum + p.totalPaid, 0);
  const totalShare = summary.perPerson.reduce((sum, p) => sum + p.fairShare, 0);
  const netSum = summary.perPerson.reduce((sum, p) => sum + p.netBalance, 0);
  assert.equal(Math.round(totalPaid * 100), 175050);
  assert.equal(Math.round(totalShare * 100), 175050);
  assert.equal(Math.round(netSum * 100) || 0, 0);

  // Saqlain (index 0) only split the 1000 item across 5 members => fair share exactly 200
  assert.equal(summary.perPerson[0].fairShare, 200);
  assert.equal(summary.perPerson[0].netBalance, 800);
});

test('toPublicAssetUrl preserves external/data URLs and handles local asset paths', async () => {
  const { toPublicAssetUrl } = await import('./dishImages');
  assert.equal(toPublicAssetUrl('https://example.com/a.jpg'), 'https://example.com/a.jpg');
  assert.equal(toPublicAssetUrl('data:image/jpeg;base64,abc'), 'data:image/jpeg;base64,abc');
  assert.equal(toPublicAssetUrl('/api/uploads/dish.jpg'), '/api/uploads/dish.jpg');
  assert.match(toPublicAssetUrl('/src/assets/images/dish_daal_1795465856042.jpg'), /src\/assets\/images\/dish_daal_1795465856042\.jpg$/);
});

test('groupAuth normalizes login names, validates passwords, and enforces RBAC', async () => {
  const {
    canModifyExpense,
    formatGroupInviteWhatsAppMessage,
    formatLoginNameFromEmail,
    generateInviteCode,
    getEatingFlatmateIds,
    isValidFlatGroupId,
    loginIdentifierToAuthEmail,
    normalizeFlatId,
    validatePasswordStrength,
  } = await import('./groupAuth');

  // Short member login name -> deterministic domain email
  const shortLogin = loginIdentifierToAuthEmail('  Tatheer  ', 'members.flatmess.app');
  assert.equal(shortLogin.ok, true);
  if (shortLogin.ok) {
    assert.equal(shortLogin.email, 'tatheer@members.flatmess.app');
    assert.equal(shortLogin.username, 'tatheer');
    assert.equal(shortLogin.isDirectEmail, false);
  }
  assert.equal(formatLoginNameFromEmail('tatheer@members.flatmess.app', 'members.flatmess.app'), 'tatheer');

  // Full email preserved
  const emailLogin = loginIdentifierToAuthEmail('Tatheer583@Gmail.com');
  assert.equal(emailLogin.ok, true);
  if (emailLogin.ok) {
    assert.equal(emailLogin.email, 'tatheer583@gmail.com');
    assert.equal(emailLogin.isDirectEmail, true);
  }

  // Invalid short username rejected
  assert.equal(loginIdentifierToAuthEmail('ab').ok, false);
  assert.equal(loginIdentifierToAuthEmail('bad@email').ok, false);

  // Password policy
  assert.equal(validatePasswordStrength('short1').valid, false);
  assert.equal(validatePasswordStrength('onlyletters').valid, false);
  assert.equal(validatePasswordStrength('FlatMess2026!').valid, true);
  assert.equal(validatePasswordStrength('FlatMess2026!').label, 'Strong');

  // Flat Group ID & Invite Passcode
  assert.equal(normalizeFlatId('  Flat 4B Mess! '), 'flat-4b-mess');
  assert.equal(isValidFlatGroupId('flat-4b-mess'), true);
  assert.equal(isValidFlatGroupId('a'), false);
  const code = generateInviteCode();
  assert.match(code, /^FM-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

  // RBAC checks
  assert.equal(canModifyExpense({ createdByUid: 'uid-waqar' }, 'uid-admin', 'admin'), true);
  assert.equal(canModifyExpense({ createdByUid: 'uid-waqar' }, 'uid-waqar', 'member'), true);
  assert.equal(canModifyExpense({ createdByUid: 'uid-waqar' }, 'uid-imran', 'member'), false);
  assert.equal(canModifyExpense({ createdByUid: undefined }, 'uid-imran', 'member'), false);

  // Meal attendance headcount defaults to all eating unless marked false
  const eating = getEatingFlatmateIds(
    DEFAULT_FLATMATES,
    { '2026-12-10': { 'fm-imran': false, 'fm-akram': true } },
    '2026-12-10',
  );
  assert.equal(eating.length, 4);
  assert.equal(eating.includes('fm-imran'), false);
  assert.equal(eating.includes('fm-tatheer'), true);

  // Invite WhatsApp text
  const inviteText = formatGroupInviteWhatsAppMessage({
    flatName: 'Flat 4B Mess',
    flatId: 'flat-4b-mess',
    inviteCode: code,
    appUrl: 'https://tatheer583.github.io/Flat-Mess-/?join=flat-4b-mess',
    adminName: 'Tatheer',
  });
  assert.match(inviteText, /flat-4b-mess/);
  assert.match(inviteText, new RegExp(code));
  const returningInvite = formatGroupInviteWhatsAppMessage({
    flatName: 'Test flat',
    flatId: 'flat-4b-mess',
    inviteCode: code,
    appUrl: 'https://example.org/?join=flat-4b-mess&existing=1',
    adminName: 'Admin',
    existingLogin: 'returning.member',
  });
  assert.match(returningInvite, /I already have a login/);
  assert.match(returningInvite, /returning\.member with your current password/);
  assert.match(returningInvite, /existing=1/);
});

test('recorded settlement payments reduce balances and clear remaining transfers', () => {
  const flatmates = DEFAULT_FLATMATES.slice(0, 3); // Saqlain, Waqar, Imran
  const expenses: Expense[] = [
    {
      id: 'settle-exp-1',
      date: '2026-12-05',
      amount: 3000,
      paidById: 'fm-saqlain',
      description: 'Monthly groceries',
      category: 'Groceries',
      splitBetweenIds: flatmates.map((f) => f.id),
      createdAt: '2026-12-05T10:00:00Z',
    },
  ];

  const before = calculateMonthlySummary(expenses, flatmates, '2026-12');
  assert.equal(before.settlements.length, 2); // Waqar -> Saqlain 1000, Imran -> Saqlain 1000

  const afterPartial = calculateMonthlySummary(expenses, flatmates, '2026-12', [
    {
      id: 'pay-1',
      monthKey: '2026-12',
      date: '2026-12-09',
      fromId: 'fm-waqar',
      toId: 'fm-saqlain',
      amount: 1000,
      method: 'JazzCash',
      createdAt: '2026-12-09T12:00:00Z',
    },
  ]);
  assert.equal(afterPartial.totalRecordedSettlements, 1000);
  assert.equal(afterPartial.settlements.length, 1);
  assert.equal(afterPartial.settlements[0].fromId, 'fm-imran');
  assert.equal(afterPartial.settlements[0].toId, 'fm-saqlain');
  assert.equal(afterPartial.settlements[0].amount, 1000);

  const afterFull = calculateMonthlySummary(expenses, flatmates, '2026-12', [
    {
      id: 'pay-1',
      monthKey: '2026-12',
      date: '2026-12-09',
      fromId: 'fm-waqar',
      toId: 'fm-saqlain',
      amount: 1000,
      method: 'JazzCash',
      createdAt: '2026-12-09T12:00:00Z',
    },
    {
      id: 'pay-2',
      monthKey: '2026-12',
      date: '2026-12-10',
      fromId: 'fm-imran',
      toId: 'fm-saqlain',
      amount: 1000,
      method: 'EasyPaisa',
      createdAt: '2026-12-10T12:00:00Z',
    },
  ]);
  assert.equal(afterFull.settlements.length, 0);
  assert.ok(afterFull.perPerson.every((p) => Math.abs(p.netBalance) < 0.001));
});

test('firebaseConfig resolves custom projects, detects partial env config, and blocks demo in prod', async () => {
  const {
    BUNDLED_DEMO_PROJECT_ID,
    resolveFirebaseConfigFromEnv,
  } = await import('./firebaseConfig');

  const bundledDemo = {
    projectId: BUNDLED_DEMO_PROJECT_ID,
    appId: '1:122379881728:web:demo',
    apiKey: 'AIzaDemoKey',
    authDomain: `${BUNDLED_DEMO_PROJECT_ID}.firebaseapp.com`,
    storageBucket: `${BUNDLED_DEMO_PROJECT_ID}.firebasestorage.app`,
    messagingSenderId: '122379881728',
    firestoreDatabaseId: 'ai-studio-flatmess-demo',
  };

  // 1. Default demo config in dev mode: flagged as demo, NOT blocked in dev
  const devDemo = resolveFirebaseConfigFromEnv({
    env: {},
    bundledConfig: bundledDemo,
    isProductionBuild: false,
  });
  assert.equal(devDemo.source, 'bundled-json');
  assert.equal(devDemo.isDemoProject, true);
  assert.equal(devDemo.hasPartialEnvConfig, false);
  assert.equal(devDemo.productionDemoBlocked, false);
  assert.equal(devDemo.databaseId, 'ai-studio-flatmess-demo');

  // 2. Demo config in production build: strictly blocked so it cannot masquerade as prod
  const prodDemo = resolveFirebaseConfigFromEnv({
    env: {},
    bundledConfig: bundledDemo,
    isProductionBuild: true,
  });
  assert.equal(prodDemo.isDemoProject, true);
  assert.equal(prodDemo.productionDemoBlocked, true);

  // 3. Explicit override allowed only if VITE_ALLOW_DEMO_FIREBASE=true
  const prodDemoExplicit = resolveFirebaseConfigFromEnv({
    env: { VITE_ALLOW_DEMO_FIREBASE: 'true' },
    bundledConfig: bundledDemo,
    isProductionBuild: true,
  });
  assert.equal(prodDemoExplicit.isDemoProject, true);
  assert.equal(prodDemoExplicit.productionDemoBlocked, false);

  // 4. Partial VITE_FIREBASE_* env config detected loudly (never silently ignored)
  const partialEnv = resolveFirebaseConfigFromEnv({
    env: {
      VITE_FIREBASE_PROJECT_ID: 'my-flat-prod',
      VITE_FIREBASE_API_KEY: 'AIzaProdKey123',
    },
    bundledConfig: bundledDemo,
    isProductionBuild: true,
  });
  assert.equal(partialEnv.hasPartialEnvConfig, true);
  assert.deepEqual(partialEnv.missingEnvKeys, [
    'VITE_FIREBASE_AUTH_DOMAIN',
    'VITE_FIREBASE_APP_ID',
  ]);
  assert.equal(partialEnv.productionDemoBlocked, true);

  // 5. Full custom Firebase project via VITE_FIREBASE_* env vars (default Firestore DB)
  const customProdEnv = resolveFirebaseConfigFromEnv({
    env: {
      VITE_FIREBASE_PROJECT_ID: 'my-flat-mess-prod',
      VITE_FIREBASE_API_KEY: 'AIzaProdRealKey999',
      VITE_FIREBASE_AUTH_DOMAIN: 'my-flat-mess-prod.firebaseapp.com',
      VITE_FIREBASE_APP_ID: '1:999999999:web:abcdef123456',
      VITE_FIREBASE_MESSAGING_SENDER_ID: '999999999',
    },
    bundledConfig: bundledDemo,
    isProductionBuild: true,
  });
  assert.equal(customProdEnv.source, 'env');
  assert.equal(customProdEnv.isDemoProject, false);
  assert.equal(customProdEnv.hasPartialEnvConfig, false);
  assert.equal(customProdEnv.productionDemoBlocked, false);
  assert.equal(customProdEnv.databaseId, undefined);
  assert.equal(customProdEnv.displayDatabaseId, '(default)');
  assert.equal(
    customProdEnv.config.storageBucket,
    'my-flat-mess-prod.firebasestorage.app',
  );

  // 6. Custom Firebase project via replaced firebase-applet-config.json
  const customJson = resolveFirebaseConfigFromEnv({
    env: {},
    bundledConfig: {
      projectId: 'flat-4b-production',
      appId: '1:555555:web:123456',
      apiKey: 'AIzaCustomJsonKey',
      authDomain: 'flat-4b-production.firebaseapp.com',
      storageBucket: 'flat-4b-production.firebasestorage.app',
      messagingSenderId: '555555',
      firestoreDatabaseId: '',
    },
    isProductionBuild: true,
  });
  assert.equal(customJson.source, 'bundled-json');
  assert.equal(customJson.isDemoProject, false);
  assert.equal(customJson.productionDemoBlocked, false);
  assert.equal(customJson.databaseId, undefined);
});

test('unique member password generator produces strong, easy-to-read passwords and WhatsApp invite', async () => {
  const {
    formatMemberCredentialsWhatsAppMessage,
    generateUniqueMemberPassword,
    validatePasswordStrength,
  } = await import('./groupAuth');

  const p1 = generateUniqueMemberPassword();
  const p2 = generateUniqueMemberPassword();
  assert.match(p1, /^Flat-[A-Z]{2}[2-9]{2}-[A-Z][2-9]{2}$/);
  assert.equal(validatePasswordStrength(p1).valid, true);
  assert.equal(validatePasswordStrength(p1).label, 'Strong');
  assert.notEqual(p1, p2);

  const msg = formatMemberCredentialsWhatsAppMessage({
    flatName: 'Flat 4B Mess',
    memberName: 'Waqar',
    username: 'waqar',
    password: p1,
    appUrl: 'https://tatheer583.github.io/Flat-Mess-/',
  });
  assert.match(msg, /Salam Waqar/);
  assert.match(msg, /\*waqar\*/);
  assert.ok(msg.includes(p1));
});

test('suggestExpenseCategory and tomorrow/settlement WhatsApp message helpers work accurately', async () => {
  const { suggestExpenseCategory } = await import('./expenses');
  const { formatSettlementReminderMessage, formatTomorrowCookAlert } = await import('./messages');

  assert.equal(suggestExpenseCategory('Chicken 2kg'), 'Meat & Poultry');
  assert.equal(suggestExpenseCategory('Fresh tamatar & pyaz'), 'Vegetables');
  assert.equal(suggestExpenseCategory('Doodh 3L and bread'), 'Dairy & Bread');
  assert.equal(suggestExpenseCategory('Cooking oil 1L'), 'Spices & Oil');
  assert.equal(suggestExpenseCategory('Gas cylinder refill'), 'Gas & Utilities');
  assert.equal(suggestExpenseCategory('Basmati chawal 5kg'), 'Groceries');
  assert.equal(suggestExpenseCategory('a'), null);

  const tomorrowMsg = formatTomorrowCookAlert({
    flatName: 'Flat 4B Mess',
    date: '2026-12-12',
    cookName: 'Hassan',
    lunch: 'Daal Chawal',
    dinner: 'Chicken Karahi',
  });
  assert.match(tomorrowMsg, /Salam Hassan/);
  assert.match(tomorrowMsg, /turn to cook tomorrow/);
  assert.match(tomorrowMsg, /Chicken Karahi/);

  const settleMsg = formatSettlementReminderMessage({
    flatName: 'Flat 4B Mess',
    monthLabel: 'December 2026',
    fromName: 'Ali',
    toName: 'Tatheer',
    amountLabel: 'Rs. 1,250',
  });
  assert.match(settleMsg, /Salam Ali/);
  assert.match(settleMsg, /Tatheer: \*Rs\. 1,250\*/);
});

test('non-destructive backup merge keeps all existing expenses and adds only missing records', async () => {
  const { computeNonDestructiveMergeDiff } = await import('./backup');
  const existingExpenses: Expense[] = [
    {
      id: 'e-1',
      date: '2026-12-01',
      amount: 1450,
      paidById: 'fm-1',
      description: 'Chicken 2kg',
      category: 'Meat & Poultry',
      splitBetweenIds: ['fm-1', 'fm-2'],
      createdAt: '2026-12-01T10:00:00Z',
    },
  ];
  const existingSettlements: SettlementPayment[] = [
    {
      id: 's-1',
      monthKey: '2026-12',
      date: '2026-12-05',
      fromId: 'fm-2',
      toId: 'fm-1',
      amount: 725,
      method: 'Cash',
      createdAt: '2026-12-05T10:00:00Z',
    },
  ];

  const incomingState = createInitialMessState('2026-12-10');
  incomingState.expenses = [
    // Duplicate of existing (case-insensitive)
    {
      id: 'imp-dup',
      date: '2026-12-01',
      amount: 1450,
      paidById: 'fm-1',
      description: 'chicken 2kg',
      category: 'Meat & Poultry',
      splitBetweenIds: ['fm-1', 'fm-2'],
      createdAt: '2026-12-01T10:00:00Z',
    },
    // New missing expense to add
    {
      id: 'imp-new',
      date: '2026-12-03',
      amount: 600,
      paidById: 'fm-2',
      description: 'Fresh Vegetables',
      category: 'Vegetables',
      splitBetweenIds: ['fm-1', 'fm-2'],
      createdAt: '2026-12-03T10:00:00Z',
    },
  ];
  incomingState.settlementPayments = [
    ...existingSettlements,
    {
      id: 's-2',
      monthKey: '2026-12',
      date: '2026-12-08',
      fromId: 'fm-3',
      toId: 'fm-1',
      amount: 500,
      method: 'JazzCash',
      createdAt: '2026-12-08T10:00:00Z',
    },
  ];

  const diff = computeNonDestructiveMergeDiff({
    existingExpenses,
    existingSettlements,
    incoming: incomingState,
  });

  assert.equal(diff.skippedExpenses, 1);
  assert.equal(diff.newExpenses.length, 1);
  assert.equal(diff.newExpenses[0].description, 'Fresh Vegetables');
  assert.equal(diff.skippedSettlements, 1);
  assert.equal(diff.newSettlements.length, 1);
  assert.equal(diff.newSettlements[0].amount, 500);
});

test('tracker analytics ranks most clicked tabs, builds per-member summary, and exports CSV', async () => {
  const { buildActivityTrackerCsv, summarizeTrackerAnalytics } = await import('./tracker');

  const summary = summarizeTrackerAnalytics(
    [
      {
        uid: 'u1',
        displayName: 'Tatheer',
        username: 'tatheer',
        loginCount: 5,
        totalClicks: 18,
        totalActions: 9,
        tabClicks: { expenses: 10, today: 5, month: 3 },
        lastTab: 'expenses',
        lastAction: 'Added Chicken 2kg (Rs. 1,450)',
        lastSeenAt: '2026-12-11T11:00:00.000Z',
        lastDevice: 'Windows · Chrome',
      },
      {
        uid: 'u2',
        displayName: 'Waqar',
        username: 'waqar',
        loginCount: 3,
        totalClicks: 7,
        totalActions: 4,
        tabClicks: { expenses: 4, today: 2, group: 1 },
        lastTab: 'group',
        lastAction: 'Added to shopping list: Milk',
        lastSeenAt: '2026-12-11T10:30:00.000Z',
        lastDevice: 'Android · Chrome',
      },
    ],
    [
      {
        uid: 'u1',
        username: 'tatheer',
        displayName: 'Tatheer',
        role: 'admin',
        status: 'active',
        joinedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        uid: 'u2',
        username: 'waqar',
        displayName: 'Waqar',
        role: 'member',
        status: 'active',
        joinedAt: '2026-12-02T00:00:00.000Z',
      },
      {
        uid: 'u3',
        username: 'ali',
        displayName: 'Ali',
        role: 'member',
        status: 'active',
        joinedAt: '2026-12-03T00:00:00.000Z',
      },
    ],
  );

  assert.equal(summary.totalLogins, 8);
  assert.equal(summary.totalTabClicks, 25);
  assert.equal(summary.totalActions, 13);
  assert.equal(summary.activeMembersTracked, 2);
  assert.equal(summary.topTab?.tab, 'expenses');
  assert.equal(summary.topTab?.clicks, 14);
  assert.equal(summary.perMember.length, 3);
  assert.equal(summary.perMember[0].displayName, 'Tatheer');
  assert.equal(summary.perMember[0].favoriteTabLabel, 'Expenses');
  assert.equal(summary.perMember[2].displayName, 'Ali');
  assert.equal(summary.perMember[2].loginCount, 0);

  const csv = buildActivityTrackerCsv([
    {
      id: 'log-1',
      action: 'expense_edit',
      summary: 'Updated "Chicken, 2kg"',
      detail: 'Price updated: Rs. 1,400 → Rs. 1,550',
      actorUid: 'u1',
      actorName: 'Tatheer',
      actorUsername: 'tatheer',
      device: 'Windows · Chrome',
      createdAt: '2026-12-11T11:00:00.000Z',
    },
  ]);
  assert.match(csv, /^Timestamp,Member,Username,Type,Summary,Details,Device/);
  assert.match(csv, /"Updated ""Chicken, 2kg"""/);
  assert.match(csv, /@tatheer/);
});

test('theme helper validates normal, gray, and dark themes with correct meta colors', async () => {
  const { APP_THEMES, getThemeMetaColor, isValidAppTheme } = await import('./theme');

  assert.deepEqual(
    APP_THEMES.map((t) => t.id),
    ['normal', 'gray', 'dark'],
  );
  assert.equal(isValidAppTheme('normal'), true);
  assert.equal(isValidAppTheme('gray'), true);
  assert.equal(isValidAppTheme('dark'), true);
  assert.equal(isValidAppTheme('neon'), false);
  assert.equal(getThemeMetaColor('normal'), '#F6F7F9');
  assert.equal(getThemeMetaColor('gray'), '#E2E6EC');
  assert.equal(getThemeMetaColor('dark'), '#0D1117');
});

test('replacement logins stay valid for removed members and long or non-Latin names', async () => {
  const { generateReplacementUsername, loginIdentifierToAuthEmail } = await import('./groupAuth');
  for (const name of ['M Imran', 'Waqar', 'A'.repeat(100), '---', '123']) {
    const username = generateReplacementUsername(name);
    assert.equal(loginIdentifierToAuthEmail(username).ok, true);
    assert.match(username, /\.[a-z0-9]{4}$/);
  }
});
