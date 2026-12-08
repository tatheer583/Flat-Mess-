import { calculateMonthlySummary, evaluateMonthlyBudget, formatCurrency } from './expenses.ts';
import { resolveDishMethod } from './recipes.ts';
import { getCookForDate, getMenuForDate, getSevenDayRota } from './rota.ts';
import type { AssistantRole, MessState } from './types.ts';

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
  );
  const sevenDayRota = getSevenDayRota(
    state.flatmates,
    state.rotaStartDate,
    todayIso,
    state.weeklyMenu,
    state.cookOverrides,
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
        'Gemini API access requires a billing-enabled API key for this project. Select or update your GEMINI_API_KEY in Settings > Secrets, then retry.',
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
        'The configured GEMINI_API_KEY is invalid. Check or replace it in Settings > Secrets, then retry.',
    };
  }

  if (status === 429 || lower.includes('resource_exhausted')) {
    return {
      status: 429,
      code: 'RATE_LIMIT',
      message:
        'Gemini API quota limit reached. Wait a moment or switch to a billing-enabled API key in Settings > Secrets.',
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
