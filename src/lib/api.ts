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
  saveLocalCache(optimisticNext);
  try {
    const res = await fetch('/api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(partial),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as MessState;
    saveLocalCache(data);
    return data;
  } catch {
    return optimisticNext;
  }
}

export async function createExpenseApi(
  payload: Omit<Expense, 'id' | 'createdAt'>,
  fallbackNext: MessState,
): Promise<MessState> {
  saveLocalCache(fallbackNext);
  try {
    const res = await fetch('/api/expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as MessState;
    saveLocalCache(data);
    return data;
  } catch {
    return fallbackNext;
  }
}

export async function updateExpenseApi(
  id: string,
  payload: Omit<Expense, 'id' | 'createdAt'>,
  fallbackNext: MessState,
): Promise<MessState> {
  saveLocalCache(fallbackNext);
  try {
    const res = await fetch(`/api/expenses/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as MessState;
    saveLocalCache(data);
    return data;
  } catch {
    return fallbackNext;
  }
}

export async function deleteExpenseApi(
  id: string,
  fallbackNext: MessState,
): Promise<MessState> {
  saveLocalCache(fallbackNext);
  try {
    const res = await fetch(`/api/expenses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as MessState;
    saveLocalCache(data);
    return data;
  } catch {
    return fallbackNext;
  }
}

export async function logReminderDispatchApi(
  entry: Omit<ReminderLogEntry, 'id' | 'sentAt'>,
  fallbackNext: MessState,
): Promise<MessState> {
  saveLocalCache(fallbackNext);
  try {
    const res = await fetch('/api/reminders/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as MessState;
    saveLocalCache(data);
    return data;
  } catch {
    return fallbackNext;
  }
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
): Promise<{ state: MessState; entry: ReminderLogEntry } | null> {
  try {
    const res = await fetch('/api/reminders/send-now', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slot }),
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
  try {
    const res = await fetch('/api/reset', { method: 'POST' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as MessState;
    saveLocalCache(data);
    return data;
  } catch {
    const fresh = createInitialMessState(getTodayIso());
    saveLocalCache(fresh);
    return fresh;
  }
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
  return { reply: data.reply, model: data.model ?? 'gemini-4-hydrogen' };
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
