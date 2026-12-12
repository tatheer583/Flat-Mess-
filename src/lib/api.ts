import {
  buildMessAssistantPrompt,
  extractGeminiApiError,
  generateLocalMessReply,
  normalizeChatHistory,
} from './assistant';
import { getTodayIso } from './dates';
import { compressImageFileToDataUrl } from './dishImages';
import { formatPersonalCookAlert } from './messages';
import { getCookForDate, getMenuForDate } from './rota';
import { formatTime12h, getLocalClockInTimezone } from './scheduler';
import { createInitialMessState } from './seed';
import type { DayKey, Expense, MessState, ReminderLogEntry } from './types';

const LOCAL_CACHE_KEY = 'flat-mess-state-v1';
const USER_GEMINI_KEY_STORAGE = 'flat-mess-user-gemini-key-v1';

export function readUserGeminiApiKey(): string {
  try {
    return (window.localStorage.getItem(USER_GEMINI_KEY_STORAGE) ?? '').trim();
  } catch {
    return '';
  }
}

export function saveUserGeminiApiKey(apiKey: string): void {
  try {
    const clean = apiKey.trim();
    if (clean) {
      window.localStorage.setItem(USER_GEMINI_KEY_STORAGE, clean);
    } else {
      window.localStorage.removeItem(USER_GEMINI_KEY_STORAGE);
    }
  } catch {
    // Ignore storage quota errors
  }
}

const API_BASE_URL = (
  (typeof import.meta !== 'undefined' &&
    (import.meta as { env?: { VITE_API_BASE_URL?: string } }).env?.VITE_API_BASE_URL) ||
  ''
)
  .trim()
  .replace(/\/+$/, '');

function apiUrl(endpoint: string): string {
  return API_BASE_URL ? `${API_BASE_URL}${endpoint}` : endpoint;
}

function isJsonResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') || '';
  return ct.toLowerCase().includes('application/json');
}

function isStaticHostFallback(res: Response): boolean {
  return !res.ok && !isJsonResponse(res) && (res.status === 404 || res.status === 405);
}

export function saveLocalCache(state: MessState): void {
  try {
    window.localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function readLocalCache(): MessState {
  try {
    const raw = window.localStorage.getItem(LOCAL_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MessState>;
      const fallback = createInitialMessState(getTodayIso());
      if (
        Array.isArray(parsed.flatmates) &&
        parsed.flatmates.length > 0 &&
        Array.isArray(parsed.weeklyMenu) &&
        parsed.weeklyMenu.length === 7
      ) {
        return {
          ...fallback,
          ...parsed,
          reminderConfig: {
            ...fallback.reminderConfig,
            ...(parsed.reminderConfig ?? {}),
          },
          expenses: Array.isArray(parsed.expenses) ? parsed.expenses : fallback.expenses,
          reminderLogs: Array.isArray(parsed.reminderLogs) ? parsed.reminderLogs : [],
          cookingPauses: parsed.cookingPauses ?? {},
          cookOverrides: parsed.cookOverrides ?? {},
        };
      }
    }
  } catch {
    // Ignore parse errors
  }
  return createInitialMessState(getTodayIso());
}

async function parseApiError(res: Response, fallback: string): Promise<string> {
  if (isJsonResponse(res)) {
    try {
      const data = (await res.json()) as { error?: string };
      if (typeof data?.error === 'string' && data.error.trim()) {
        return data.error.trim();
      }
    } catch {
      // Ignore parse failure
    }
  }
  return `${fallback} (HTTP ${res.status})`;
}

export async function fetchMessState(): Promise<MessState> {
  try {
    const res = await fetch(apiUrl('/api/state'));
    if (!res.ok || !isJsonResponse(res)) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as MessState;
    saveLocalCache(data);
    return data;
  } catch {
    return readLocalCache();
  }
}

export async function updateMessState(
  partial: Partial<MessState>,
  optimisticNext: MessState,
): Promise<MessState> {
  let res: Response;
  try {
    res = await fetch(apiUrl('/api/state'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(partial),
    });
  } catch {
    saveLocalCache(optimisticNext);
    return optimisticNext;
  }

  if (isStaticHostFallback(res)) {
    saveLocalCache(optimisticNext);
    return optimisticNext;
  }

  if (!res.ok) {
    throw new Error(await parseApiError(res, 'Failed to save changes'));
  }
  const data = (await res.json()) as MessState;
  saveLocalCache(data);
  return data;
}

export async function createExpenseApi(
  payload: Omit<Expense, 'id' | 'createdAt'>,
  fallbackNext: MessState,
): Promise<MessState> {
  let res: Response;
  try {
    res = await fetch(apiUrl('/api/expenses'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    saveLocalCache(fallbackNext);
    return fallbackNext;
  }

  if (isStaticHostFallback(res)) {
    saveLocalCache(fallbackNext);
    return fallbackNext;
  }

  if (!res.ok) {
    throw new Error(await parseApiError(res, 'Failed to add expense'));
  }
  const data = (await res.json()) as MessState;
  saveLocalCache(data);
  return data;
}

export async function updateExpenseApi(
  id: string,
  payload: Omit<Expense, 'id' | 'createdAt'>,
  fallbackNext: MessState,
): Promise<MessState> {
  let res: Response;
  try {
    res = await fetch(apiUrl(`/api/expenses/${encodeURIComponent(id)}`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    saveLocalCache(fallbackNext);
    return fallbackNext;
  }

  if (isStaticHostFallback(res)) {
    saveLocalCache(fallbackNext);
    return fallbackNext;
  }

  if (!res.ok) {
    throw new Error(await parseApiError(res, 'Failed to update expense'));
  }
  const data = (await res.json()) as MessState;
  saveLocalCache(data);
  return data;
}

export async function deleteExpenseApi(
  id: string,
  fallbackNext: MessState,
): Promise<MessState> {
  let res: Response;
  try {
    res = await fetch(apiUrl(`/api/expenses/${encodeURIComponent(id)}`), {
      method: 'DELETE',
    });
  } catch {
    saveLocalCache(fallbackNext);
    return fallbackNext;
  }

  if (isStaticHostFallback(res)) {
    saveLocalCache(fallbackNext);
    return fallbackNext;
  }

  if (!res.ok) {
    throw new Error(await parseApiError(res, 'Failed to delete expense'));
  }
  const data = (await res.json()) as MessState;
  saveLocalCache(data);
  return data;
}

export async function logReminderDispatchApi(
  entry: Omit<ReminderLogEntry, 'id' | 'sentAt'>,
  fallbackNext: MessState,
): Promise<MessState> {
  let res: Response;
  try {
    res = await fetch(apiUrl('/api/reminders/log'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
    });
  } catch {
    saveLocalCache(fallbackNext);
    return fallbackNext;
  }

  if (isStaticHostFallback(res)) {
    saveLocalCache(fallbackNext);
    return fallbackNext;
  }

  if (!res.ok) {
    throw new Error(await parseApiError(res, 'Failed to log reminder'));
  }
  const data = (await res.json()) as MessState;
  saveLocalCache(data);
  return data;
}

export interface WhatsAppBotStatus {
  liveCloudApiConfigured: boolean;
  provider: string;
  cookPhoneCount: number;
  totalFlatmates: number;
  timezone: string;
}

export async function fetchBotStatusApi(): Promise<WhatsAppBotStatus> {
  try {
    const res = await fetch(apiUrl('/api/reminders/bot-status'));
    if (!res.ok || !isJsonResponse(res)) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as WhatsAppBotStatus;
  } catch {
    return {
      liveCloudApiConfigured: false,
      provider: 'Browser Mode (Static Host)',
      cookPhoneCount: 0,
      totalFlatmates: 0,
      timezone: 'Asia/Karachi',
    };
  }
}

export async function triggerBotReminderNowApi(
  slot: 'morning' | 'afternoon',
  messSnapshot?: Pick<
    MessState,
    'flatName' | 'flatmates' | 'rotaStartDate' | 'cookOverrides' | 'cookingPauses' | 'weeklyMenu' | 'reminderConfig'
  >,
): Promise<{ state: MessState; entry: ReminderLogEntry } | null> {
  try {
    const res = await fetch(apiUrl('/api/reminders/send-now'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slot, messSnapshot }),
    });
    if (res.ok && isJsonResponse(res)) {
      const payload = (await res.json()) as {
        state: MessState;
        entry: ReminderLogEntry;
      };
      saveLocalCache(payload.state);
      return payload;
    }
    if (!isStaticHostFallback(res)) {
      return null;
    }
  } catch {
    // Fall through to local queue log for static/offline hosting
  }

  const cached = readLocalCache();
  const active: MessState = messSnapshot ? { ...cached, ...messSnapshot } : cached;
  const clock = getLocalClockInTimezone(new Date(), active.reminderConfig.timezone);
  const scheduledTime =
    slot === 'morning'
      ? active.reminderConfig.morningTime
      : active.reminderConfig.afternoonTime;
  const todayAssignment = getCookForDate(
    active.flatmates,
    active.rotaStartDate,
    clock.dateIso,
    active.cookOverrides,
    active.cookingPauses,
  );
  const todayMenu = getMenuForDate(active.weeklyMenu, clock.dateIso);
  const cookName = todayAssignment.cook?.name ?? 'Unassigned';
  const recipientPhone = todayAssignment.cook?.phone ?? '';
  const message = formatPersonalCookAlert({
    flatName: active.flatName,
    date: clock.dateIso,
    cookName,
    lunch: todayMenu.lunch,
    dinner: todayMenu.dinner,
    slot,
    timeLabel: formatTime12h(scheduledTime),
  });
  const entry: ReminderLogEntry = {
    id: `rem-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date: clock.dateIso,
    sentAt: new Date().toISOString(),
    cookName,
    recipientPhone,
    slot,
    message,
    channel: 'WhatsApp Bot',
    deliveryStatus: 'Queued',
    statusDetail: 'Queued locally — use the WhatsApp button to send directly, or connect a backend server for automated API delivery.',
  };
  const nextState: MessState = {
    ...active,
    reminderLogs: [entry, ...active.reminderLogs].slice(0, 40),
  };
  saveLocalCache(nextState);
  return { state: nextState, entry };
}

export async function resetMessStateApi(): Promise<MessState> {
  let res: Response;
  try {
    res = await fetch(apiUrl('/api/reset'), { method: 'POST' });
  } catch {
    const fresh = createInitialMessState(getTodayIso());
    saveLocalCache(fresh);
    return fresh;
  }

  if (isStaticHostFallback(res)) {
    const fresh = createInitialMessState(getTodayIso());
    saveLocalCache(fresh);
    return fresh;
  }

  if (!res.ok) {
    throw new Error(await parseApiError(res, 'Failed to reset sample data'));
  }
  const data = (await res.json()) as MessState;
  saveLocalCache(data);
  return data;
}

async function callDirectGeminiApi(params: {
  apiKey: string;
  message: string;
  history: Array<{ role: 'user' | 'model'; text: string }>;
  assistantRole: 'chef' | 'budget';
  fastMode: boolean;
  fullState: MessState;
}): Promise<{ reply: string; model: string; source: 'gemini-direct' }> {
  const model = params.fastMode ? 'gemini-2.5-flash-lite' : 'gemini-2.5-flash';
  const clock = getLocalClockInTimezone(
    new Date(),
    params.fullState.reminderConfig.timezone,
  );
  const systemInstruction = buildMessAssistantPrompt({
    state: params.fullState,
    todayIso: clock.dateIso,
    role: params.assistantRole,
  });
  const contents = normalizeChatHistory(params.history, params.message, 20);

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(params.apiKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents,
    }),
  });

  const body = (await res.json().catch(() => ({}))) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    error?: { message?: string; code?: number; status?: string };
  };

  if (!res.ok) {
    const parsed = extractGeminiApiError(
      Object.assign(
        new Error(body.error?.message || `Gemini request failed (${res.status})`),
        { status: res.status },
      ),
    );
    throw new Error(parsed.message);
  }

  const reply = (
    body.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? '')
      .join('') ?? ''
  ).trim();
  if (!reply) {
    throw new Error('Gemini returned an empty response. Please try again.');
  }

  return { reply, model, source: 'gemini-direct' };
}

export async function sendMessChatApi(params: {
  message: string;
  history: Array<{ role: 'user' | 'model'; text: string }>;
  assistantRole: 'chef' | 'budget';
  fastMode: boolean;
  fullState?: MessState;
  messSnapshot?: {
    flatName: string;
    currency: string;
    monthlyBudgetLimit: number;
    flatmates: Array<{ id: string; name: string }>;
    rotaStartDate: string;
    cookingPauses?: MessState['cookingPauses'];
    cookOverrides: Record<string, string>;
    weeklyMenu: MessState['weeklyMenu'];
    expenses: Expense[];
  };
}): Promise<{ reply: string; model: string; source: 'server' | 'gemini-direct' | 'local' }> {
  const effectiveState: MessState = params.fullState ?? readLocalCache();

  // Tier 1: User-provided browser Gemini API key (works live on GitHub Pages)
  const userApiKey = readUserGeminiApiKey();
  if (userApiKey) {
    return callDirectGeminiApi({
      apiKey: userApiKey,
      message: params.message,
      history: params.history,
      assistantRole: params.assistantRole,
      fastMode: params.fastMode,
      fullState: effectiveState,
    });
  }

  // Tier 2: Express backend /api/chat (local dev or deployed backend)
  let res: Response | null = null;
  try {
    res = await fetch(apiUrl('/api/chat'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: params.message,
        history: params.history,
        assistantRole: params.assistantRole,
        fastMode: params.fastMode,
        messSnapshot: params.messSnapshot,
      }),
    });
  } catch {
    res = null;
  }

  if (res && res.ok && isJsonResponse(res)) {
    const data = (await res.json()) as {
      reply?: string;
      model?: string;
    };
    if (data.reply) {
      return {
        reply: data.reply,
        model: data.model ?? 'gemini-2.5-flash',
        source: 'server',
      };
    }
  }

  // If backend responded with a genuine user/rate error (400/429), surface it;
  // if hosted statically (404/405 HTML), offline, or unconfigured/unbilled backend (503/403),
  // seamlessly answer with the built-in live-data Mess Assistant engine.
  if (res && isJsonResponse(res) && (res.status === 400 || res.status === 429)) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Chat request failed (${res.status})`);
  }

  // Tier 3: Instant built-in live-data Mess Assistant (works on GitHub Pages with zero setup)
  const clock = getLocalClockInTimezone(
    new Date(),
    effectiveState.reminderConfig.timezone,
  );
  const localReply = generateLocalMessReply({
    message: params.message,
    state: effectiveState,
    role: params.assistantRole,
    todayIso: clock.dateIso,
  });
  return {
    reply: localReply,
    model: 'built-in-mess-assistant',
    source: 'local',
  };
}

export async function uploadDishImageApi(
  dayKey: DayKey,
  file: File,
): Promise<string> {
  const dataUrl = await compressImageFileToDataUrl(file);
  let res: Response | null = null;
  try {
    res = await fetch(apiUrl('/api/uploads/dish-image'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dayKey, dataUrl }),
    });
  } catch {
    res = null;
  }

  if (res && res.ok && isJsonResponse(res)) {
    const data = (await res.json()) as { imageUrl?: string; error?: string };
    if (data.imageUrl) {
      return data.imageUrl;
    }
  }

  if (res && !res.ok && !isStaticHostFallback(res)) {
    throw new Error(await parseApiError(res, 'Upload failed'));
  }

  // Static-host / offline fallback: store a compact data URL directly (safe for Firestore 1MB doc limit)
  return compressImageFileToDataUrl(file, 560, 0.65);
}
