import { getTodayIso } from './dates.ts';
import { calculateMonthlySummary, evaluateMonthlyBudget, formatCurrency } from './expenses.ts';
import { resolveDishMethod } from './recipes.ts';
import { getCookForDate, getMenuForDate, getSevenDayRota } from './rota.ts';
import type { AssistantRole, DayMenu, MessState } from './types.ts';

export interface ChatTurnInput {
  role: 'user' | 'model';
  text: string;
}

export function normalizeChatHistory(
  rawHistory: unknown,
  currentUserMessage: string,
  maxItems: number = 20,
): Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> {
  const validItems: ChatTurnInput[] = Array.isArray(rawHistory)
    ? rawHistory
        .filter(
          (item): item is ChatTurnInput =>
            Boolean(item) &&
            typeof item === 'object' &&
            ((item as { role?: unknown }).role === 'user' ||
              (item as { role?: unknown }).role === 'model') &&
            typeof (item as { text?: unknown }).text === 'string' &&
            (item as { text: string }).text.trim().length > 0,
        )
        .slice(-maxItems)
        .map((item) => ({
          role: item.role,
          text: item.text.trim().slice(0, 4000),
        }))
    : [];

  // Gemini multi-turn chat requires starting with a 'user' turn and alternating roles.
  while (validItems.length > 0 && validItems[0].role !== 'user') {
    validItems.shift();
  }

  const normalized: ChatTurnInput[] = [];
  for (const item of validItems) {
    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === item.role) {
      prev.text = `${prev.text}\n\n${item.text}`.slice(0, 4000);
    } else {
      normalized.push({ ...item });
    }
  }

  const cleanPrompt = currentUserMessage.trim().slice(0, 4000);
  const last = normalized[normalized.length - 1];
  if (last && last.role === 'user') {
    last.text = `${last.text}\n\n${cleanPrompt}`.slice(0, 4000);
  } else {
    normalized.push({ role: 'user', text: cleanPrompt });
  }

  return normalized.map((turn) => ({
    role: turn.role,
    parts: [{ text: turn.text }],
  }));
}

export function buildMessAssistantPrompt(params: {
  state: MessState;
  todayIso: string;
  role: AssistantRole;
}): string {
  const { state, todayIso, role } = params;
  const monthKey = todayIso.slice(0, 7);
  const todayMenu = getMenuForDate(state.weeklyMenu, todayIso);
  const todayCook = getCookForDate(
    state.flatmates,
    state.rotaStartDate,
    todayIso,
    state.cookOverrides,
    state.cookingPauses,
  );
  const sevenDayRota = getSevenDayRota(
    state.flatmates,
    state.rotaStartDate,
    todayIso,
    state.weeklyMenu,
    state.cookOverrides,
    state.cookingPauses,
  );
  const tomorrowRota = sevenDayRota[1];

  const monthSummary = calculateMonthlySummary(
    state.expenses,
    state.flatmates,
    monthKey,
  );
  const budgetStatus = evaluateMonthlyBudget(
    monthSummary.totalSpent,
    state.monthlyBudgetLimit,
  );

  const todayMethod = resolveDishMethod(todayMenu);
  const todayIngredients = todayMethod.ingredients
    .map((ing) => `${ing.item} (${ing.quantity})`)
    .join(', ');
  const todaySteps = todayMethod.steps
    .map((step, idx) => `${idx + 1}. ${step}`)
    .join(' ');

  const rotaScheduleLines = sevenDayRota
    .map(
      (entry) =>
        `${entry.weekdayName} (${entry.date}): Cook = ${entry.cook?.name ?? 'Unassigned'}${entry.isOverride ? ' [swapped]' : ''}, Lunch = ${entry.lunch}, Dinner = ${entry.dinner}`,
    )
    .join('\n  ');

  const menuMethodsBlock = state.weeklyMenu
    .map((day) => {
      const m = resolveDishMethod(day);
      const products = m.ingredients
        .map((ing) => `${ing.item} (${ing.quantity})`)
        .join(', ');
      return `${day.label} (${day.dinner}): Prep ${m.prepTime}, Cook ${m.cookTime}, ${m.servingsNote} | Products: ${products} | Steps: ${m.steps.join(' -> ')}`;
    })
    .join('\n  ');

  const topCategories = monthSummary.categories
    .slice(0, 5)
    .map((c) => `${c.category}: ${formatCurrency(c.total, state.currency)} (${c.percentage}%)`)
    .join(', ');

  const personBalances = monthSummary.perPerson
    .map(
      (p) =>
        `${p.name}: paid ${formatCurrency(p.totalPaid, state.currency)}, share ${formatCurrency(p.fairShare, state.currency)}, net ${formatCurrency(p.netBalance, state.currency)}`,
    )
    .join(' | ');

  const settlementLines =
    monthSummary.settlements.length > 0
      ? monthSummary.settlements
          .map((s) => `${s.fromName} -> ${s.toName}: ${formatCurrency(s.amount, state.currency)}`)
          .join('; ')
      : 'All balances settled';

  const contextLines = [
    `Flat: ${state.flatName}`,
    `Rotation Order (${state.flatmates.length} members, 1 person/day cooks, washes plates & cleans kitchen): ${state.flatmates.map((f, i) => `${i + 1}. ${f.name}`).join(', ')}`,
    `Today (${todayIso}): Cook on duty is ${todayCook.cook?.name ?? 'Unassigned'}. Tomorrow's cook is ${tomorrowRota?.cook?.name ?? 'Unassigned'}.`,
    `Today's Menu: Lunch = ${todayMenu.lunch} | Dinner = ${todayMenu.dinner}.`,
    `Today's Full Dish Method (${todayMenu.dinner}): Prep ${todayMethod.prepTime}, Cook ${todayMethod.cookTime}, Servings: ${todayMethod.servingsNote}. Required products: ${todayIngredients}. Steps: ${todaySteps}`,
    `Upcoming 7-Day Rota & Menu:\n  ${rotaScheduleLines}`,
    `Complete Weekly Dish Methods & Required Products:\n  ${menuMethodsBlock}`,
    `Monthly Spend (${monthKey}): ${formatCurrency(monthSummary.totalSpent, state.currency)} / ${formatCurrency(budgetStatus.limit, state.currency)} budget (${budgetStatus.percentUsed}%, status: ${budgetStatus.status}).`,
    `Per-Person Balances: ${personBalances}`,
    `Top Categories: ${topCategories || 'No expenses logged yet'}.`,
    `Current Settlements: ${settlementLines}.`,
  ];

  const scopeGuard =
    'STRICT SCOPE RULE: Answer ONLY questions directly related to this flat mess—today’s or upcoming cook turns/rota ("whose number/turn is today"), kitchen duty (cooking, washing plates, kitchen cleanup), the weekly mess menu, exact cooking methods and required products/ingredients for the menu dishes, or flat mess expenses, monthly budget limits, and settlements. If the user asks about unrelated topics (general coding, news, trivia, random non-mess work), politely decline in 1-2 sentences and redirect them to mess menu, cooking methods, cook duty, or expense/budget questions.';

  const roleInstruction =
    role === 'budget'
      ? `You are the Flat Mess Budget & Expense Advisor for ${state.flatName}. Use the exact figures below to explain monthly budget limits, per-person splits, settlements, and grocery savings for the mess menu.`
      : `You are the Flat Mess Chef & Duty Planner for ${state.flatName}. Use the exact cook rota and dish methods below to guide today’s cook (${todayCook.cook?.name ?? 'the assigned cook'}) on required products, quantities for ${state.flatmates.length} flatmates, and step-by-step cooking + kitchen cleanup.`;

  return `${roleInstruction}\n${scopeGuard}\nKeep answers concise, structured, and practical.\n\nCurrent Flat Mess Data:\n${contextLines.join('\n')}`;
}

export function extractGeminiApiError(err: unknown): {
  status: number;
  message: string;
  code: 'BILLING_REQUIRED' | 'API_KEY_INVALID' | 'RATE_LIMIT' | 'MODEL_NOT_FOUND' | 'UPSTREAM_ERROR';
} {
  const rawStatus =
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : 500;

  let rawMessage =
    err instanceof Error ? err.message : 'Failed to reach Gemini API.';

  try {
    const parsed = JSON.parse(rawMessage) as {
      error?: { message?: string; status?: string; code?: number };
    };
    if (parsed?.error?.message) {
      rawMessage = parsed.error.message;
    }
  } catch {
    // Keep original message when not JSON
  }

  const status = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
  const lower = rawMessage.toLowerCase();

  if (
    status === 403 ||
    lower.includes('free tier is not available') ||
    lower.includes('permission_denied') ||
    lower.includes('billing')
  ) {
    return {
      status: 403,
      code: 'BILLING_REQUIRED',
      message:
        'Gemini API access requires a billing-enabled API key for this project. Update GEMINI_API_KEY in your server .env file, then retry.',
    };
  }

  if (
    status === 400 &&
    (lower.includes('api key') || lower.includes('api_key_invalid'))
  ) {
    return {
      status: 400,
      code: 'API_KEY_INVALID',
      message:
        'The configured GEMINI_API_KEY is invalid. Check or replace it in your server .env file, then retry.',
    };
  }

  if (status === 429 || lower.includes('resource_exhausted')) {
    return {
      status: 429,
      code: 'RATE_LIMIT',
      message:
        'Gemini API quota limit reached. Wait a moment or switch to a billing-enabled API key in your server .env file.',
    };
  }

  if (status === 404) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message: `Requested Gemini model was not found: ${rawMessage}`,
    };
  }

  return {
    status,
    code: 'UPSTREAM_ERROR',
    message: rawMessage,
  };
}

const DAY_NAME_ALIASES: Array<{ dayKey: DayMenu['day']; patterns: string[] }> = [
  { dayKey: 'mon', patterns: ['monday', 'mon '] },
  { dayKey: 'tue', patterns: ['tuesday', 'tue '] },
  { dayKey: 'wed', patterns: ['wednesday', 'wed '] },
  { dayKey: 'thu', patterns: ['thursday', 'thu '] },
  { dayKey: 'fri', patterns: ['friday', 'fri '] },
  { dayKey: 'sat', patterns: ['saturday', 'sat '] },
  { dayKey: 'sun', patterns: ['sunday', 'sun '] },
];

function findMentionedDayMenu(queryLower: string, weeklyMenu: DayMenu[]): DayMenu | null {
  const padded = ` ${queryLower} `;
  for (const { dayKey, patterns } of DAY_NAME_ALIASES) {
    if (patterns.some((p) => padded.includes(` ${p}`) || queryLower.includes(p.trim()))) {
      const exact = weeklyMenu.find((d) => d.day === dayKey);
      if (exact) return exact;
    }
  }

  for (const day of weeklyMenu) {
    const dishTerms = `${day.dinner} ${day.lunch}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && w !== 'dinner' && w !== 'only' && w !== 'lunch');
    if (dishTerms.some((term) => queryLower.includes(term))) {
      return day;
    }
  }

  return null;
}

function formatRecipeReply(day: DayMenu, cookName?: string): string {
  const dishTitle =
    day.dinner && day.dinner !== 'Not set' ? day.dinner : day.lunch || 'Daily Dish';
  const method = resolveDishMethod(day);
  const ingredients = method.ingredients
    .map((ing) => `- ${ing.item}: ${ing.quantity}`)
    .join('\n');
  const steps = method.steps.map((step, i) => `${i + 1}. ${step}`).join('\n');

  const lines = [
    `${day.label} Dish: ${dishTitle}${cookName ? ` (Cook: ${cookName})` : ''}`,
    `Prep: ${method.prepTime} | Cook: ${method.cookTime} | ${method.servingsNote}`,
    '',
    'Required Products & Ingredients:',
    ingredients,
    '',
    'Step-by-Step Cooking Method:',
    steps,
  ];
  if (method.cookTips) {
    lines.push('', `Kitchen Tip: ${method.cookTips}`);
  }
  return lines.join('\n');
}

function formatBudgetAndSettlementReply(state: MessState, todayIso: string): string {
  const monthKey = todayIso.slice(0, 7);
  const summary = calculateMonthlySummary(state.expenses, state.flatmates, monthKey);
  const budget = evaluateMonthlyBudget(summary.totalSpent, state.monthlyBudgetLimit);

  const statusText =
    budget.status === 'exceeded'
      ? `Exceeded by ${formatCurrency(budget.overBy, state.currency)}`
      : budget.status === 'approaching'
        ? `Approaching limit (${formatCurrency(budget.remaining, state.currency)} remaining)`
        : `On track (${formatCurrency(budget.remaining, state.currency)} remaining)`;

  const balances = summary.perPerson
    .map((p) => {
      const sign = p.netBalance > 0.01 ? '+' : '';
      const tag =
        p.netBalance > 0.01 ? 'gets back' : p.netBalance < -0.01 ? 'owes' : 'settled';
      return `- ${p.name}: paid ${formatCurrency(p.totalPaid, state.currency)}, share ${formatCurrency(p.fairShare, state.currency)} (${sign}${formatCurrency(p.netBalance, state.currency)} — ${tag})`;
    })
    .join('\n');

  const settlements =
    summary.settlements.length > 0
      ? summary.settlements
          .map(
            (s) =>
              `- ${s.fromName} pays ${s.toName}: ${formatCurrency(s.amount, state.currency)}`,
          )
          .join('\n')
      : '- Everyone is settled — no transfers needed right now.';

  return [
    `Monthly Budget (${monthKey}) — ${state.flatName}`,
    `Spent: ${formatCurrency(budget.spent, state.currency)} / ${formatCurrency(budget.limit, state.currency)} (${budget.percentUsed}%) — ${statusText}`,
    `Entries: ${summary.entryCount} across ${summary.activeDays} active days (avg ${formatCurrency(summary.averagePerDay, state.currency)}/day)`,
    '',
    'Per-Person Balances:',
    balances,
    '',
    'Settlement Plan (Who Owes Whom):',
    settlements,
  ].join('\n');
}

function formatCategorySavingsReply(state: MessState, todayIso: string): string {
  const monthKey = todayIso.slice(0, 7);
  const summary = calculateMonthlySummary(state.expenses, state.flatmates, monthKey);
  const budget = evaluateMonthlyBudget(summary.totalSpent, state.monthlyBudgetLimit);

  if (summary.entryCount === 0) {
    return [
      `No expenses have been logged yet for ${monthKey}.`,
      `Your monthly budget limit is ${formatCurrency(budget.limit, state.currency)}.`,
      'Log groceries, meat, vegetables, or utilities in the Expenses tab to see category breakdowns and tailored savings tips.',
    ].join('\n');
  }

  const catLines = summary.categories
    .map(
      (c) =>
        `- ${c.category}: ${formatCurrency(c.total, state.currency)} (${c.percentage}%)`,
    )
    .join('\n');

  const top = summary.categories[0];
  const tips: string[] = [];
  if (top?.category === 'Meat & Poultry') {
    tips.push(
      'Buy chicken/meat in bulk once a week for Karahi & Biryani days to lower per-kg cost.',
    );
  }
  if (top?.category === 'Groceries' || top?.category === 'Spices & Oil') {
    tips.push(
      'Purchase rice, daal, atta, and cooking oil in monthly wholesale packs instead of small daily bags.',
    );
  }
  if (top?.category === 'Vegetables') {
    tips.push(
      'Shop seasonal sabzi twice a week from the local mandi instead of daily corner-shop runs.',
    );
  }
  tips.push(
    `Keep weekday dinners focused on budget-friendly staples (Daal, Sabzi, Pulow) and reserve heavier meat dishes for weekends to stay within ${formatCurrency(budget.limit, state.currency)}.`,
  );

  return [
    `Category Spending (${monthKey}) — Total: ${formatCurrency(summary.totalSpent, state.currency)}`,
    catLines,
    '',
    'Practical Mess Savings Tips:',
    ...tips.map((t) => `- ${t}`),
  ].join('\n');
}

/**
 * Deterministic, live-data-grounded Mess Assistant reply generator used when no
 * external Gemini API key or backend server is configured (e.g. static GitHub Pages).
 */
export function generateLocalMessReply(params: {
  message: string;
  state: MessState;
  role: AssistantRole;
  todayIso?: string;
}): string {
  const { message, state, role } = params;
  const todayIso = params.todayIso ?? getTodayIso();
  const q = message.trim().toLowerCase();

  const rota = getSevenDayRota(
    state.flatmates,
    state.rotaStartDate,
    todayIso,
    state.weeklyMenu,
    state.cookOverrides,
    state.cookingPauses,
  );
  const todayEntry = rota[0];
  const tomorrowEntry = rota[1];
  const todayMenu = getMenuForDate(state.weeklyMenu, todayIso);
  const todayCook = getCookForDate(
    state.flatmates,
    state.rotaStartDate,
    todayIso,
    state.cookOverrides,
    state.cookingPauses,
  );
  const todayCookName = todayCook.cook?.name ?? 'Unassigned';

  // 1. Check if user asked about a specific flatmate's balance or turn
  const matchedMember = state.flatmates.find((f) =>
    q.includes(f.name.toLowerCase()),
  );
  if (
    matchedMember &&
    (q.includes('balance') ||
      q.includes('owe') ||
      q.includes('paid') ||
      q.includes('share') ||
      q.includes('spend') ||
      q.includes('expense'))
  ) {
    const monthKey = todayIso.slice(0, 7);
    const summary = calculateMonthlySummary(state.expenses, state.flatmates, monthKey);
    const person = summary.perPerson.find((p) => p.id === matchedMember.id);
    if (person) {
      const status =
        person.netBalance > 0.01
          ? `should receive ${formatCurrency(person.netBalance, state.currency)}`
          : person.netBalance < -0.01
            ? `owes ${formatCurrency(Math.abs(person.netBalance), state.currency)}`
            : 'is completely settled';
      const nextTurn = rota.find((r) => r.cook?.id === matchedMember.id);
      return [
        `${person.name} — ${monthKey} Summary`,
        `- Paid out of pocket: ${formatCurrency(person.totalPaid, state.currency)} (${person.expenseCountPaid} entries)`,
        `- Fair share: ${formatCurrency(person.fairShare, state.currency)} (${person.expenseCountShared} shared items)`,
        `- Net status: ${person.name} ${status}.`,
        nextTurn
          ? `- Next cooking turn: ${nextTurn.isToday ? 'Today' : nextTurn.isTomorrow ? 'Tomorrow' : `${nextTurn.weekdayName} (${nextTurn.date})`} — ${nextTurn.dinner}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');
    }
  }

  // 2. Category breakdown & savings
  if (
    q.includes('category') ||
    q.includes('categories') ||
    q.includes('saving') ||
    q.includes('save money') ||
    q.includes('cut cost') ||
    q.includes('reduce')
  ) {
    return formatCategorySavingsReply(state, todayIso);
  }

  // 3. Budget, settlements, who owes whom, expenses
  if (
    q.includes('budget') ||
    q.includes('owe') ||
    q.includes('settle') ||
    q.includes('balance') ||
    q.includes('expense') ||
    q.includes('spend') ||
    q.includes('spent') ||
    q.includes('ledger') ||
    q.includes('cost')
  ) {
    return formatBudgetAndSettlementReply(state, todayIso);
  }

  // 4. Tomorrow's cook / menu
  if (q.includes('tomorrow')) {
    const tomorrowDayMenu = state.weeklyMenu.find(
      (d) => d.day === tomorrowEntry?.dayKey,
    );
    const lines = [
      `Tomorrow (${tomorrowEntry?.weekdayName}, ${tomorrowEntry?.date}):`,
      `- Cook on duty: ${tomorrowEntry?.cook?.name ?? 'Unassigned'}${tomorrowEntry?.isOverride ? ' (manual swap)' : ''}`,
      `- Lunch: ${tomorrowEntry?.lunch ?? 'Not set'}`,
      `- Dinner: ${tomorrowEntry?.dinner ?? 'Not set'}`,
    ];
    if (
      tomorrowDayMenu &&
      (q.includes('method') ||
        q.includes('recipe') ||
        q.includes('ingredient') ||
        q.includes('product') ||
        q.includes('step') ||
        q.includes('how'))
    ) {
      lines.push('', formatRecipeReply(tomorrowDayMenu, tomorrowEntry?.cook?.name));
    }
    return lines.join('\n');
  }

  // 5. Full 7-day rota / weekly menu / schedule
  if (
    q.includes('week') ||
    q.includes('7-day') ||
    q.includes('7 day') ||
    q.includes('rota') ||
    q.includes('schedule') ||
    q.includes('all menu') ||
    q.includes('full menu')
  ) {
    const rows = rota
      .map(
        (r) =>
          `- ${r.isToday ? 'Today' : r.isTomorrow ? 'Tomorrow' : r.weekdayName} (${r.date}): ${r.cook?.name ?? 'Unassigned'}${r.isOverride ? ' [swapped]' : ''} — Lunch: ${r.lunch} | Dinner: ${r.dinner}`,
      )
      .join('\n');
    return `Upcoming 7-Day Cook Rota & Menu (${state.flatName}):\n${rows}`;
  }

  // 6. Specific day or dish recipe / ingredients / steps
  const mentionedDay = findMentionedDayMenu(q, state.weeklyMenu);
  if (mentionedDay) {
    const matchingRota = rota.find((r) => r.dayKey === mentionedDay.day);
    return formatRecipeReply(mentionedDay, matchingRota?.cook?.name);
  }

  // 7. Today's cook AND/OR tonight's method/recipe/ingredients
  const asksTodayCook =
    q.includes('cook') ||
    q.includes('turn') ||
    q.includes('number') ||
    q.includes('duty') ||
    q.includes('who');
  const asksMethod =
    q.includes('method') ||
    q.includes('recipe') ||
    q.includes('ingredient') ||
    q.includes('product') ||
    q.includes('step') ||
    q.includes('shop') ||
    q.includes('dinner') ||
    q.includes('lunch') ||
    q.includes('dish') ||
    q.includes('meal') ||
    q.includes('today') ||
    q.includes('tonight') ||
    q.includes('menu');

  if (asksTodayCook || asksMethod) {
    const header = [
      `Today (${todayEntry?.weekdayName}, ${todayIso}) — ${state.flatName}`,
      `- Cook & Kitchen Duty: ${todayCookName}${todayCook.isOverride ? ' (manual swap)' : ''}`,
      `- Duty scope: Cooks meals, washes plates & cleans kitchen`,
      `- Tomorrow's cook: ${tomorrowEntry?.cook?.name ?? 'Unassigned'} (${tomorrowEntry?.dinner ?? 'Not set'})`,
      `- Lunch: ${todayMenu.lunch} | Dinner: ${todayMenu.dinner}`,
    ];
    if (
      q.includes('method') ||
      q.includes('recipe') ||
      q.includes('ingredient') ||
      q.includes('product') ||
      q.includes('step') ||
      q.includes('shop') ||
      q.includes('tonight')
    ) {
      header.push('', formatRecipeReply(todayMenu, todayCookName));
    }
    return header.join('\n');
  }

  // 8. Default helpful summary based on active role
  if (role === 'budget') {
    return formatBudgetAndSettlementReply(state, todayIso);
  }

  return [
    `Today at ${state.flatName} (${todayEntry?.weekdayName}, ${todayIso}):`,
    `- Cook on duty: ${todayCookName}`,
    `- Lunch: ${todayMenu.lunch} | Dinner: ${todayMenu.dinner}`,
    `- Tomorrow: ${tomorrowEntry?.cook?.name ?? 'Unassigned'} (${tomorrowEntry?.dinner ?? 'Not set'})`,
    '',
    'Ask me about:',
    '- Today’s or tomorrow’s cook turn and 7-day rota',
    '- Full cooking method & required products for any day or dish (e.g. "Saturday Karahi" or "Monday Daal")',
    '- Monthly budget status, category breakdown, or who owes whom',
    '',
    'Tip: Click the API Key icon above to connect your own Gemini API key for full generative AI chat.',
  ].join('\n');
}
