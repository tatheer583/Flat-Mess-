import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  buildMessAssistantPrompt,
  extractGeminiApiError,
  normalizeChatHistory,
} from './src/lib/assistant.ts';
import { getTodayIso } from './src/lib/dates.ts';
import { validateExpenseInput } from './src/lib/expenses.ts';
import { formatPersonalCookAlert } from './src/lib/messages.ts';
import { getCookForDate, getMenuForDate } from './src/lib/rota.ts';
import { formatTime12h, getDueReminderSlots, getLocalClockInTimezone } from './src/lib/scheduler.ts';
import { createInitialMessState } from './src/lib/seed.ts';
import type { AssistantRole, Expense, MessState, ReminderLogEntry, ReminderSlot } from './src/lib/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, '.data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const STATE_FILE = path.join(DATA_DIR, 'mess-state.json');

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readStateFromDisk(): MessState {
  ensureDataDir();
  if (!fs.existsSync(STATE_FILE)) {
    const initial = createInitialMessState(getTodayIso());
    fs.writeFileSync(STATE_FILE, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<MessState>;
    const fallback = createInitialMessState(getTodayIso());
    return {
      flatName: parsed.flatName ?? fallback.flatName,
      currency: parsed.currency ?? fallback.currency,
      monthlyBudgetLimit:
        typeof parsed.monthlyBudgetLimit === 'number' &&
        Number.isFinite(parsed.monthlyBudgetLimit) &&
        parsed.monthlyBudgetLimit >= 0
          ? parsed.monthlyBudgetLimit
          : fallback.monthlyBudgetLimit,
      flatmates:
        Array.isArray(parsed.flatmates) && parsed.flatmates.length > 0
          ? parsed.flatmates
          : fallback.flatmates,
      rotaStartDate: parsed.rotaStartDate ?? fallback.rotaStartDate,
      cookOverrides: parsed.cookOverrides ?? {},
      weeklyMenu:
        Array.isArray(parsed.weeklyMenu) && parsed.weeklyMenu.length === 7
          ? parsed.weeklyMenu
          : fallback.weeklyMenu,
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : fallback.expenses,
      reminderConfig: {
        ...fallback.reminderConfig,
        ...(parsed.reminderConfig ?? {}),
        morningTime:
          parsed.reminderConfig?.morningTime ??
          parsed.reminderConfig?.dailyTime ??
          fallback.reminderConfig.morningTime,
        afternoonTime:
          parsed.reminderConfig?.afternoonTime ??
          fallback.reminderConfig.afternoonTime,
        afternoonEnabled:
          parsed.reminderConfig?.afternoonEnabled ??
          fallback.reminderConfig.afternoonEnabled,
        timezone:
          parsed.reminderConfig?.timezone ?? fallback.reminderConfig.timezone,
      },
      reminderLogs: Array.isArray(parsed.reminderLogs) ? parsed.reminderLogs : [],
    };
  } catch {
    const initial = createInitialMessState(getTodayIso());
    fs.writeFileSync(STATE_FILE, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
}

function writeStateToDisk(state: MessState): void {
  ensureDataDir();
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf-8');
}

function getWhatsAppBotCredentials(): {
  accessToken: string;
  phoneNumberId: string;
} | null {
  const accessToken = (process.env.WHATSAPP_ACCESS_TOKEN ?? '').trim();
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID ?? '').trim();
  if (!accessToken || !/^\d{5,25}$/.test(phoneNumberId)) {
    return null;
  }
  return { accessToken, phoneNumberId };
}

async function sendDirectWhatsAppMessage(params: {
  recipientPhone: string;
  bodyText: string;
}): Promise<{
  deliveryStatus: 'Sent' | 'Queued' | 'Failed';
  statusDetail: string;
}> {
  const sanitizedDigits = params.recipientPhone.replace(/[^\d]/g, '');
  if (!sanitizedDigits || sanitizedDigits.length < 8) {
    return {
      deliveryStatus: 'Queued',
      statusDetail: 'Missing cook WhatsApp phone number',
    };
  }

  const creds = getWhatsAppBotCredentials();
  if (!creds) {
    return {
      deliveryStatus: 'Queued',
      statusDetail:
        'Bot message ready (set WHATSAPP_ACCESS_TOKEN & WHATSAPP_PHONE_NUMBER_ID in Secrets for live WhatsApp sending)',
    };
  }

  try {
    const endpoint = `https://graph.facebook.com/v21.0/${creds.phoneNumberId}/messages`;
    const response = await fetch(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(4500),
      headers: {
        Authorization: `Bearer ${creds.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: sanitizedDigits,
        type: 'text',
        text: {
          preview_url: false,
          body: params.bodyText,
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      return {
        deliveryStatus: 'Failed',
        statusDetail: `WhatsApp API error (${response.status}): ${errText.slice(0, 120)}`,
      };
    }

    const data = (await response.json()) as {
      messages?: Array<{ id?: string }>;
    };
    const msgId = data.messages?.[0]?.id;
    return {
      deliveryStatus: 'Sent',
      statusDetail: msgId ? `Sent via WhatsApp Cloud API (${msgId})` : 'Sent via WhatsApp Cloud API',
    };
  } catch (err) {
    return {
      deliveryStatus: 'Failed',
      statusDetail: err instanceof Error ? err.message : 'Network error sending WhatsApp message',
    };
  }
}

async function dispatchBotReminderSlot(
  state: MessState,
  slot: Exclude<ReminderSlot, 'manual'>,
  dateIso: string,
  scheduledTime: string,
): Promise<{ state: MessState; entry: ReminderLogEntry }> {
  const todayAssignment = getCookForDate(
    state.flatmates,
    state.rotaStartDate,
    dateIso,
    state.cookOverrides,
  );
  const todayMenu = getMenuForDate(state.weeklyMenu, dateIso);
  const cookName = todayAssignment.cook?.name ?? 'Unassigned';
  const recipientPhone = todayAssignment.cook?.phone ?? '';

  const message = formatPersonalCookAlert({
    flatName: state.flatName,
    date: dateIso,
    cookName,
    lunch: todayMenu.lunch,
    dinner: todayMenu.dinner,
    slot,
    timeLabel: formatTime12h(scheduledTime),
  });

  const result = await sendDirectWhatsAppMessage({
    recipientPhone,
    bodyText: message,
  });

  const entry: ReminderLogEntry = {
    id: `rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date: dateIso,
    sentAt: new Date().toISOString(),
    cookName,
    recipientPhone,
    slot,
    message,
    channel: 'WhatsApp Bot',
    deliveryStatus: result.deliveryStatus,
    statusDetail: result.statusDetail,
  };

  const nextState: MessState = {
    ...state,
    reminderLogs: [entry, ...state.reminderLogs].slice(0, 40),
  };
  writeStateToDisk(nextState);
  return { state: nextState, entry };
}

let schedulerBusy = false;

async function processDueBotReminders(): Promise<MessState> {
  const current = readStateFromDisk();
  if (schedulerBusy) return current;

  const dueSlots = getDueReminderSlots(current, new Date());
  if (dueSlots.length === 0) return current;

  schedulerBusy = true;
  let updated = current;
  try {
    for (const due of dueSlots) {
      const dispatched = await dispatchBotReminderSlot(
        updated,
        due.slot,
        due.dateIso,
        due.scheduledTime,
      );
      updated = dispatched.state;
    }
  } finally {
    schedulerBusy = false;
  }
  return updated;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '3mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/uploads/dish-image', (req, res) => {
    const body = req.body as { dayKey?: unknown; dataUrl?: unknown };
    const dayKey =
      typeof body.dayKey === 'string' && /^[a-z]{3}$/.test(body.dayKey)
        ? body.dayKey
        : 'dish';
    const rawDataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';
    const match = rawDataUrl.match(
      /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/,
    );
    if (!match) {
      res.status(400).json({ error: 'Upload a valid JPG, PNG, or WebP image.' });
      return;
    }

    const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
      res.status(400).json({ error: 'Image size must be under 2 MB.' });
      return;
    }

    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }

    const filename = `dish_${dayKey}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, filename), buffer);
    res.status(201).json({ imageUrl: `/api/uploads/${filename}` });
  });

  app.get('/api/uploads/:filename', (req, res) => {
    const filename = String(req.params.filename ?? '');
    if (!/^[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(filename)) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    const filePath = path.join(UPLOADS_DIR, filename);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(filePath);
  });

  app.use('/src/assets/images', (_req, res, next) => {
    res.setHeader('Cache-Control', 'public, max-age=86400');
    next();
  });

  app.get('/api/reminders/bot-status', (_req, res) => {
    const state = readStateFromDisk();
    const creds = getWhatsAppBotCredentials();
    const phoneCount = state.flatmates.filter(
      (f) => f.phone.replace(/[^\d]/g, '').length >= 8,
    ).length;
    res.json({
      liveCloudApiConfigured: Boolean(creds),
      provider: creds ? 'WhatsApp Cloud API' : 'Auto-Scheduler Queue',
      cookPhoneCount: phoneCount,
      totalFlatmates: state.flatmates.length,
      timezone: state.reminderConfig.timezone,
    });
  });

  app.get('/api/state', (_req, res) => {
    const state = readStateFromDisk();
    if (!schedulerBusy && getDueReminderSlots(state, new Date()).length > 0) {
      void processDueBotReminders();
    }
    res.json(state);
  });

  app.put('/api/state', (req, res) => {
    const incoming = req.body as Partial<MessState>;
    const current = readStateFromDisk();

    if (
      incoming.flatmates &&
      (!Array.isArray(incoming.flatmates) ||
        incoming.flatmates.length < 2 ||
        incoming.flatmates.length > 8)
    ) {
      res.status(400).json({ error: 'Keep between 2 and 8 flatmates in the roster.' });
      return;
    }

    const nextConfig = incoming.reminderConfig
      ? {
          ...current.reminderConfig,
          ...incoming.reminderConfig,
          dailyTime:
            incoming.reminderConfig.morningTime ??
            incoming.reminderConfig.dailyTime ??
            current.reminderConfig.morningTime,
        }
      : current.reminderConfig;

    const updated: MessState = {
      ...current,
      ...incoming,
      flatName:
        typeof incoming.flatName === 'string' && incoming.flatName.trim()
          ? incoming.flatName.trim()
          : current.flatName,
      currency:
        typeof incoming.currency === 'string' && incoming.currency.trim()
          ? incoming.currency.trim()
          : current.currency,
      monthlyBudgetLimit:
        typeof incoming.monthlyBudgetLimit === 'number' &&
        Number.isFinite(incoming.monthlyBudgetLimit) &&
        incoming.monthlyBudgetLimit >= 0
          ? Math.round(incoming.monthlyBudgetLimit * 100) / 100
          : current.monthlyBudgetLimit,
      reminderConfig: nextConfig,
    };

    writeStateToDisk(updated);
    res.json(updated);
  });

  app.post('/api/chat', async (req, res) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        errorCode: 'MISSING_API_KEY',
        error:
          'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets to use the Mess Assistant.',
      });
      return;
    }

    const body = req.body as {
      message?: unknown;
      history?: unknown;
      assistantRole?: unknown;
      fastMode?: unknown;
      messSnapshot?: unknown;
    };

    const userMessage = typeof body.message === 'string' ? body.message.trim() : '';
    if (!userMessage || userMessage.length > 4000) {
      res.status(400).json({ error: 'Enter a message between 1 and 4000 characters.' });
      return;
    }

    const role: AssistantRole = body.assistantRole === 'budget' ? 'budget' : 'chef';
    const fastMode = Boolean(body.fastMode);
    const model = fastMode ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';

    // Ground the system instruction in active flat mess state (snapshot or disk fallback)
    const diskState = readStateFromDisk();
    const rawSnap =
      body.messSnapshot && typeof body.messSnapshot === 'object'
        ? (body.messSnapshot as Partial<MessState>)
        : null;
    const contextState: MessState = rawSnap
      ? {
          ...diskState,
          flatName:
            typeof rawSnap.flatName === 'string' && rawSnap.flatName.trim()
              ? rawSnap.flatName.trim().slice(0, 80)
              : diskState.flatName,
          currency:
            typeof rawSnap.currency === 'string' && rawSnap.currency.trim()
              ? rawSnap.currency.trim().slice(0, 10)
              : diskState.currency,
          monthlyBudgetLimit:
            typeof rawSnap.monthlyBudgetLimit === 'number' &&
            Number.isFinite(rawSnap.monthlyBudgetLimit) &&
            rawSnap.monthlyBudgetLimit >= 0
              ? rawSnap.monthlyBudgetLimit
              : diskState.monthlyBudgetLimit,
          flatmates:
            Array.isArray(rawSnap.flatmates) && rawSnap.flatmates.length > 0
              ? rawSnap.flatmates
              : diskState.flatmates,
          rotaStartDate:
            typeof rawSnap.rotaStartDate === 'string'
              ? rawSnap.rotaStartDate
              : diskState.rotaStartDate,
          cookOverrides:
            rawSnap.cookOverrides && typeof rawSnap.cookOverrides === 'object'
              ? rawSnap.cookOverrides
              : diskState.cookOverrides,
          weeklyMenu:
            Array.isArray(rawSnap.weeklyMenu) && rawSnap.weeklyMenu.length === 7
              ? rawSnap.weeklyMenu
              : diskState.weeklyMenu,
          expenses: Array.isArray(rawSnap.expenses)
            ? rawSnap.expenses
            : diskState.expenses,
        }
      : diskState;

    const flatClock = getLocalClockInTimezone(
      new Date(),
      contextState.reminderConfig.timezone,
    );
    const systemInstruction = buildMessAssistantPrompt({
      state: contextState,
      todayIso: flatClock.dateIso,
      role,
    });
    const contents = normalizeChatHistory(body.history, userMessage, 20);

    const maxAttempts = 2;
    let lastError: unknown = null;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
          },
        });

        const replyText = (response.text ?? '').trim();
        if (!replyText) {
          res.status(502).json({ error: 'Gemini returned an empty response.' });
          return;
        }

        res.json({
          reply: replyText,
          model,
          assistantRole: role,
        });
        return;
      } catch (err: unknown) {
        lastError = err;
        const parsed = extractGeminiApiError(err);
        const isTransient = parsed.status >= 500 && attempt < maxAttempts - 1;
        if (!isTransient) {
          console.error('Gemini /api/chat error:', err);
          res.status(parsed.status).json({
            errorCode: parsed.code,
            error: parsed.message,
          });
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
      }
    }

    const fallbackErr = extractGeminiApiError(lastError);
    res.status(fallbackErr.status).json({
      errorCode: fallbackErr.code,
      error: fallbackErr.message,
    });
  });

  app.post('/api/expenses', (req, res) => {
    const body = req.body as Partial<Expense>;
    const check = validateExpenseInput({
      date: body.date ?? '',
      amount: body.amount ?? '',
      paidById: body.paidById ?? '',
      description: body.description ?? '',
      splitBetweenIds: Array.isArray(body.splitBetweenIds) ? body.splitBetweenIds : [],
    });

    if (!check.valid) {
      res.status(400).json({ error: 'Validation failed', errors: check.errors });
      return;
    }

    const state = readStateFromDisk();
    const newExpense: Expense = {
      id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: String(body.date).trim(),
      amount: check.parsedAmount,
      paidById: String(body.paidById).trim(),
      description: String(body.description).trim(),
      category: body.category ?? 'Groceries',
      splitBetweenIds: body.splitBetweenIds ?? [],
      createdAt: new Date().toISOString(),
    };

    const next: MessState = {
      ...state,
      expenses: [newExpense, ...state.expenses],
    };
    writeStateToDisk(next);
    res.status(201).json(next);
  });

  app.put('/api/expenses/:id', (req, res) => {
    const { id } = req.params;
    const body = req.body as Partial<Expense>;
    const check = validateExpenseInput({
      date: body.date ?? '',
      amount: body.amount ?? '',
      paidById: body.paidById ?? '',
      description: body.description ?? '',
      splitBetweenIds: Array.isArray(body.splitBetweenIds) ? body.splitBetweenIds : [],
    });

    if (!check.valid) {
      res.status(400).json({ error: 'Validation failed', errors: check.errors });
      return;
    }

    const state = readStateFromDisk();
    const exists = state.expenses.some((e) => e.id === id);
    if (!exists) {
      res.status(404).json({ error: 'Expense not found' });
      return;
    }

    const next: MessState = {
      ...state,
      expenses: state.expenses.map((e) =>
        e.id === id
          ? {
              ...e,
              date: String(body.date).trim(),
              amount: check.parsedAmount,
              paidById: String(body.paidById).trim(),
              description: String(body.description).trim(),
              category: body.category ?? e.category,
              splitBetweenIds: body.splitBetweenIds ?? e.splitBetweenIds,
            }
          : e,
      ),
    };
    writeStateToDisk(next);
    res.json(next);
  });

  app.delete('/api/expenses/:id', (req, res) => {
    const { id } = req.params;
    const state = readStateFromDisk();
    const next: MessState = {
      ...state,
      expenses: state.expenses.filter((e) => e.id !== id),
    };
    writeStateToDisk(next);
    res.json(next);
  });

  app.post('/api/reminders/send-now', async (req, res) => {
    const rawSlot = (req.body as { slot?: unknown })?.slot;
    if (rawSlot !== 'morning' && rawSlot !== 'afternoon') {
      res.status(400).json({ error: 'Invalid reminder slot. Expected "morning" or "afternoon".' });
      return;
    }

    const state = readStateFromDisk();
    const clock = getLocalClockInTimezone(new Date(), state.reminderConfig.timezone);
    const scheduledTime =
      rawSlot === 'morning'
        ? state.reminderConfig.morningTime
        : state.reminderConfig.afternoonTime;

    const { state: nextState, entry } = await dispatchBotReminderSlot(
      state,
      rawSlot,
      clock.dateIso,
      scheduledTime,
    );

    res.status(201).json({ state: nextState, entry });
  });

  app.post('/api/reminders/log', (req, res) => {
    const { date, cookName, message, channel, slot, recipientPhone, deliveryStatus, statusDetail } =
      req.body as Partial<ReminderLogEntry>;
    const state = readStateFromDisk();
    const entry: ReminderLogEntry = {
      id: `rem-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      date: date ?? getTodayIso(),
      sentAt: new Date().toISOString(),
      cookName: cookName ?? 'Flat Cook',
      recipientPhone,
      slot: slot ?? 'manual',
      message: message ?? '',
      channel: channel ?? 'WhatsApp Copy',
      deliveryStatus,
      statusDetail,
    };
    const next: MessState = {
      ...state,
      reminderLogs: [entry, ...state.reminderLogs].slice(0, 40),
    };
    writeStateToDisk(next);
    res.status(201).json(next);
  });

  app.post('/api/reset', (_req, res) => {
    const fresh = createInitialMessState(getTodayIso());
    writeStateToDisk(fresh);
    res.json(fresh);
  });

  // Background automated scheduler tick (checks every 30s for 9:00 AM & 4:00 PM due slots)
  setInterval(() => {
    void processDueBotReminders();
  }, 30_000);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT ?? 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Flat Mess server listening on http://localhost:${port}`);
    void processDueBotReminders();
  });
}

startServer();
