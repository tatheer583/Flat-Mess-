import { getTodayIso } from './dates';
import { compressImageFileToDataUrl } from './dishImages';
import { createInitialMessState } from './seed';
import type { DayKey, Expense, MessState, ReminderLogEntry } from './types';

const LOCAL_CACHE_KEY = 'flat-mess-state-v1';

function saveLocalCache(state: MessState): void {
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
  try {
    const data = (await res.json()) as { error?: string };
    if (typeof data?.error === 'string' && data.error.trim()) {
      return data.error.trim();
    }
  } catch {
    // Response was not JSON
  }
  return `${fallback} (HTTP ${res.status})`;
}

export async function fetchMessState(): Promise<MessState> {
  try {
    const res = await fetch('/api/state');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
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
    res = await fetch('/api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(partial),
    });
  } catch {
    // Offline/network fallback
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
    res = await fetch('/api/expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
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
    res = await fetch(`/api/expenses/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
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
    res = await fetch(`/api/expenses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  } catch {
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
    res = await fetch('/api/reminders/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
    });
  } catch {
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
    const res = await fetch('/api/reminders/bot-status');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as WhatsAppBotStatus;
  } catch {
    return {
      liveCloudApiConfigured: false,
      provider: 'Auto-Scheduler Queue',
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
    'flatName' | 'flatmates' | 'rotaStartDate' | 'cookOverrides' | 'weeklyMenu' | 'reminderConfig'
  >,
): Promise<{ state: MessState; entry: ReminderLogEntry } | null> {
  try {
    const res = await fetch('/api/reminders/send-now', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slot, messSnapshot }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = (await res.json()) as {
      state: MessState;
      entry: ReminderLogEntry;
    };
    saveLocalCache(payload.state);
    return payload;
  } catch {
    return null;
  }
}

export async function resetMessStateApi(): Promise<MessState> {
  let res: Response;
  try {
    res = await fetch('/api/reset', { method: 'POST' });
  } catch {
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

export async function sendMessChatApi(params: {
  message: string;
  history: Array<{ role: 'user' | 'model'; text: string }>;
  assistantRole: 'chef' | 'budget';
  fastMode: boolean;
  messSnapshot?: {
    flatName: string;
    currency: string;
    monthlyBudgetLimit: number;
    flatmates: Array<{ id: string; name: string }>;
    rotaStartDate: string;
    cookOverrides: Record<string, string>;
    weeklyMenu: MessState['weeklyMenu'];
    expenses: Expense[];
  };
}): Promise<{ reply: string; model: string }> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    reply?: string;
    model?: string;
    error?: string;
  };
  if (!res.ok || !data.reply) {
    throw new Error(data.error || `Chat request failed (${res.status})`);
  }
  return { reply: data.reply, model: data.model ?? 'gemini-2.5-flash' };
}

export async function uploadDishImageApi(
  dayKey: DayKey,
  file: File,
): Promise<string> {
  const dataUrl = await compressImageFileToDataUrl(file);
  const res = await fetch('/api/uploads/dish-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dayKey, dataUrl }),
  });
  const data = (await res.json()) as { imageUrl?: string; error?: string };
  if (!res.ok || !data.imageUrl) {
    throw new Error(data.error || `Upload failed (${res.status})`);
  }
  return data.imageUrl;
}
