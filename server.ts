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
import { getCookForDate, getMenuForDate, isCookingPauseHistory } from './src/lib/rota.ts';
import { formatTime12h, getDueReminderSlots, getLocalClockInTimezone } from './src/lib/scheduler.ts';
import { createInitialMessState } from './src/lib/seed.ts';
import {
  EXPENSE_CATEGORIES,
  type AssistantRole,
  type DayKey,
  type DayMenu,
  type Expense,
  type ExpenseCategory,
  type Flatmate,
  type MessState,
  type ReminderLogEntry,
  type ReminderSlot,
} from './src/lib/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, '.data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const STATE_FILE = path.join(DATA_DIR, 'mess-state.json');

const VALID_DAY_KEYS: ReadonlySet<DayKey> = new Set([
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
]);
const VALID_CATEGORIES: ReadonlySet<ExpenseCategory> = new Set(EXPENSE_CATEGORIES);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const recent = (hits.get(ip) ?? []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      res.status(429).json({
        error: 'Too many requests. Please wait a moment before trying again.',
      });
      return;
    }
    recent.push(now);
    hits.set(ip, recent);
    if (hits.size > 1000) {
      for (const [k, timestamps] of hits.entries()) {
        if (timestamps.every((ts) => now - ts >= windowMs)) {
          hits.delete(k);
        }
      }
    }
    next();
  };
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (
    !apiKey ||
    apiKey === 'MY_GEMINI_API_KEY' ||
    apiKey === 'YOUR_GEMINI_API_KEY'
  ) {
    return null;
  }
  return new GoogleGenAI({ apiKey });
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function writeStateToDisk(state: MessState): void {
  ensureDataDir();
  const payload = JSON.stringify(state, null, 2);
  const tempFile = `${STATE_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempFile, payload, 'utf-8');
  fs.renameSync(tempFile, STATE_FILE);
}

function readStateFromDisk(): MessState {
  ensureDataDir();
  if (!fs.existsSync(STATE_FILE)) {
    const initial = createInitialMessState(getTodayIso());
    writeStateToDisk(initial);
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
      cookingPauses: parsed.cookingPauses ?? {},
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
    writeStateToDisk(initial);
    return initial;
  }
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
        'Bot message ready (set WHATSAPP_ACCESS_TOKEN & WHATSAPP_PHONE_NUMBER_ID in .env for live WhatsApp sending)',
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
    state.cookingPauses,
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
  app.disable('x-powered-by');
  const allowedCorsOrigin = (process.env.CORS_ORIGIN ?? '').trim();
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (allowedCorsOrigin && req.path.startsWith('/api/')) {
      res.setHeader('Access-Control-Allow-Origin', allowedCorsOrigin);
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });
  app.use(express.json({ limit: '3mb' }));

  const chatRateLimit = createRateLimiter(30, 5 * 60_000);
  const uploadRateLimit = createRateLimiter(20, 5 * 60_000);

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      timestamp: new Date().toISOString(),
      aiConfigured: createGeminiClient() !== null,
      whatsappConfigured: getWhatsAppBotCredentials() !== null,
    });
  });

  app.post('/api/uploads/dish-image', uploadRateLimit, (req, res) => {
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

    let nextFlatmates: Flatmate[] = current.flatmates;
    if (incoming.flatmates !== undefined) {
      if (
        !Array.isArray(incoming.flatmates) ||
        incoming.flatmates.length < 2 ||
        incoming.flatmates.length > 8
      ) {
        res.status(400).json({ error: 'Keep between 2 and 8 flatmates in the roster.' });
        return;
      }
      const sanitizedFlatmates: Flatmate[] = [];
      for (const fm of incoming.flatmates) {
        if (!fm || typeof fm !== 'object') {
          res.status(400).json({ error: 'Invalid flatmate entry.' });
          return;
        }
        const id = typeof fm.id === 'string' ? fm.id.trim().slice(0, 64) : '';
        const name = typeof fm.name === 'string' ? fm.name.trim().slice(0, 80) : '';
        const phone = typeof fm.phone === 'string' ? fm.phone.trim().slice(0, 32) : '';
        if (!id || !name) {
          res.status(400).json({ error: 'Each flatmate must have a valid id and name.' });
          return;
        }
        sanitizedFlatmates.push({ id, name, phone });
      }
      nextFlatmates = sanitizedFlatmates;
    }

    let nextRotaStartDate = current.rotaStartDate;
    if (incoming.rotaStartDate !== undefined) {
      if (typeof incoming.rotaStartDate !== 'string' || !ISO_DATE_RE.test(incoming.rotaStartDate)) {
        res.status(400).json({ error: 'Rota start date must be in YYYY-MM-DD format.' });
        return;
      }
      nextRotaStartDate = incoming.rotaStartDate;
    }

    let nextWeeklyMenu: DayMenu[] = current.weeklyMenu;
    if (incoming.weeklyMenu !== undefined) {
      if (!Array.isArray(incoming.weeklyMenu) || incoming.weeklyMenu.length !== 7) {
        res.status(400).json({ error: 'Weekly menu must contain exactly 7 days.' });
        return;
      }
      const sanitizedMenu: DayMenu[] = [];
      for (const day of incoming.weeklyMenu) {
        if (!day || typeof day !== 'object' || !VALID_DAY_KEYS.has(day.day)) {
          res.status(400).json({ error: 'Weekly menu contains an invalid day entry.' });
          return;
        }
        sanitizedMenu.push({
          ...day,
          label: typeof day.label === 'string' && day.label.trim() ? day.label.trim().slice(0, 20) : day.day,
          lunch: typeof day.lunch === 'string' ? day.lunch.trim().slice(0, 120) || 'Not set' : 'Not set',
          dinner: typeof day.dinner === 'string' ? day.dinner.trim().slice(0, 120) || 'Not set' : 'Not set',
        });
      }
      nextWeeklyMenu = sanitizedMenu;
    }

    let nextCookOverrides = current.cookOverrides;
    if (incoming.cookingPauses !== undefined && !isCookingPauseHistory(incoming.cookingPauses)) {
      res.status(400).json({ error: 'Invalid cooking availability.' });
      return;
    }
    if (incoming.cookOverrides !== undefined) {
      if (!incoming.cookOverrides || typeof incoming.cookOverrides !== 'object' || Array.isArray(incoming.cookOverrides)) {
        res.status(400).json({ error: 'Cook overrides must be an object mapping dates to flatmate IDs.' });
        return;
      }
      const cleanedOverrides: Record<string, string> = {};
      for (const [dateKey, fmId] of Object.entries(incoming.cookOverrides)) {
        if (ISO_DATE_RE.test(dateKey) && typeof fmId === 'string' && fmId.trim()) {
          cleanedOverrides[dateKey] = fmId.trim().slice(0, 64);
        }
      }
      nextCookOverrides = cleanedOverrides;
    }

    if (
      incoming.monthlyBudgetLimit !== undefined &&
      (typeof incoming.monthlyBudgetLimit !== 'number' ||
        !Number.isFinite(incoming.monthlyBudgetLimit) ||
        incoming.monthlyBudgetLimit < 0 ||
        incoming.monthlyBudgetLimit > 10_000_000)
    ) {
      res.status(400).json({ error: 'Monthly budget limit must be between 0 and 10,000,000.' });
      return;
    }

    let nextConfig = current.reminderConfig;
    if (incoming.reminderConfig !== undefined) {
      const rc = incoming.reminderConfig;
      const morningTime = rc.morningTime ?? rc.dailyTime ?? current.reminderConfig.morningTime;
      const afternoonTime = rc.afternoonTime ?? current.reminderConfig.afternoonTime;
      const timezone = rc.timezone ?? current.reminderConfig.timezone;
      if (!TIME_HHMM_RE.test(morningTime) || !TIME_HHMM_RE.test(afternoonTime)) {
        res.status(400).json({ error: 'Reminder times must be in HH:MM (24-hour) format.' });
        return;
      }
      if (!isValidTimezone(timezone)) {
        res.status(400).json({ error: 'Invalid reminder timezone.' });
        return;
      }
      nextConfig = {
        ...current.reminderConfig,
        ...rc,
        morningTime,
        afternoonTime,
        dailyTime: morningTime,
        timezone,
        groupName:
          typeof rc.groupName === 'string' && rc.groupName.trim()
            ? rc.groupName.trim().slice(0, 80)
            : current.reminderConfig.groupName,
      };
    }

    const updated: MessState = {
      ...current,
      flatName:
        typeof incoming.flatName === 'string' && incoming.flatName.trim()
          ? incoming.flatName.trim().slice(0, 80)
          : current.flatName,
      currency:
        typeof incoming.currency === 'string' && incoming.currency.trim()
          ? incoming.currency.trim().slice(0, 10)
          : current.currency,
      monthlyBudgetLimit:
        typeof incoming.monthlyBudgetLimit === 'number'
          ? Math.round(incoming.monthlyBudgetLimit * 100) / 100
          : current.monthlyBudgetLimit,
      flatmates: nextFlatmates,
      rotaStartDate: nextRotaStartDate,
      weeklyMenu: nextWeeklyMenu,
      cookOverrides: nextCookOverrides,
      cookingPauses: incoming.cookingPauses ?? current.cookingPauses ?? {},
      reminderConfig: nextConfig,
    };

    writeStateToDisk(updated);
    res.json(updated);
  });

  app.post('/api/chat', chatRateLimit, async (req, res) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        errorCode: 'MISSING_API_KEY',
        error:
          'Gemini API key is not configured. Add GEMINI_API_KEY in your server .env file to use the Mess Assistant.',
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
    const defaultModel = (process.env.GEMINI_MODEL ?? '').trim() || 'gemini-2.5-flash';
    const fastModel = (process.env.GEMINI_FAST_MODEL ?? '').trim() || 'gemini-2.5-flash-lite';
    const model = fastMode ? fastModel : defaultModel;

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
          cookingPauses: rawSnap.cookingPauses ?? diskState.cookingPauses,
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
    const uniqueSplitIds = Array.isArray(body.splitBetweenIds)
      ? Array.from(new Set(body.splitBetweenIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)))
      : [];
    const check = validateExpenseInput({
      date: body.date ?? '',
      amount: body.amount ?? '',
      paidById: body.paidById ?? '',
      description: body.description ?? '',
      splitBetweenIds: uniqueSplitIds,
    });

    if (!check.valid) {
      res.status(400).json({ error: 'Validation failed', errors: check.errors });
      return;
    }

    const category: ExpenseCategory =
      typeof body.category === 'string' && VALID_CATEGORIES.has(body.category as ExpenseCategory)
        ? (body.category as ExpenseCategory)
        : 'Groceries';

    const state = readStateFromDisk();
    const newExpense: Expense = {
      id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: String(body.date).trim(),
      amount: check.parsedAmount,
      paidById: String(body.paidById).trim().slice(0, 64),
      description: String(body.description).trim().slice(0, 200),
      category,
      splitBetweenIds: uniqueSplitIds.slice(0, 8),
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
    const uniqueSplitIds = Array.isArray(body.splitBetweenIds)
      ? Array.from(new Set(body.splitBetweenIds.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)))
      : [];
    const check = validateExpenseInput({
      date: body.date ?? '',
      amount: body.amount ?? '',
      paidById: body.paidById ?? '',
      description: body.description ?? '',
      splitBetweenIds: uniqueSplitIds,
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
              paidById: String(body.paidById).trim().slice(0, 64),
              description: String(body.description).trim().slice(0, 200),
              category:
                typeof body.category === 'string' &&
                VALID_CATEGORIES.has(body.category as ExpenseCategory)
                  ? (body.category as ExpenseCategory)
                  : e.category,
              splitBetweenIds: uniqueSplitIds.slice(0, 8),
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
    const exists = state.expenses.some((e) => e.id === id);
    if (!exists) {
      res.status(404).json({ error: 'Expense not found' });
      return;
    }
    const next: MessState = {
      ...state,
      expenses: state.expenses.filter((e) => e.id !== id),
    };
    writeStateToDisk(next);
    res.json(next);
  });

  app.post('/api/reminders/send-now', async (req, res) => {
    const reqBody = req.body as {
      slot?: unknown;
      messSnapshot?: Partial<MessState>;
    };
    const rawSlot = reqBody?.slot;
    if (rawSlot !== 'morning' && rawSlot !== 'afternoon') {
      res.status(400).json({ error: 'Invalid reminder slot. Expected "morning" or "afternoon".' });
      return;
    }

    const diskState = readStateFromDisk();
    const snap = reqBody?.messSnapshot;
    const activeState: MessState =
      snap && typeof snap === 'object'
        ? {
            ...diskState,
            flatName:
              typeof snap.flatName === 'string' && snap.flatName.trim()
                ? snap.flatName.trim().slice(0, 80)
                : diskState.flatName,
            flatmates:
              Array.isArray(snap.flatmates) && snap.flatmates.length > 0
                ? snap.flatmates
                : diskState.flatmates,
            rotaStartDate:
              typeof snap.rotaStartDate === 'string' && ISO_DATE_RE.test(snap.rotaStartDate)
                ? snap.rotaStartDate
                : diskState.rotaStartDate,
            cookingPauses: snap.cookingPauses ?? diskState.cookingPauses,
            cookOverrides:
              snap.cookOverrides && typeof snap.cookOverrides === 'object'
                ? snap.cookOverrides
                : diskState.cookOverrides,
            weeklyMenu:
              Array.isArray(snap.weeklyMenu) && snap.weeklyMenu.length === 7
                ? snap.weeklyMenu
                : diskState.weeklyMenu,
            reminderConfig:
              snap.reminderConfig && typeof snap.reminderConfig === 'object'
                ? { ...diskState.reminderConfig, ...snap.reminderConfig }
                : diskState.reminderConfig,
          }
        : diskState;

    const clock = getLocalClockInTimezone(new Date(), activeState.reminderConfig.timezone);
    const scheduledTime =
      rawSlot === 'morning'
        ? activeState.reminderConfig.morningTime
        : activeState.reminderConfig.afternoonTime;

    const { state: nextState, entry } = await dispatchBotReminderSlot(
      activeState,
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
      date: typeof date === 'string' && ISO_DATE_RE.test(date) ? date : getTodayIso(),
      sentAt: new Date().toISOString(),
      cookName: typeof cookName === 'string' && cookName.trim() ? cookName.trim().slice(0, 80) : 'Flat Cook',
      recipientPhone: typeof recipientPhone === 'string' ? recipientPhone.trim().slice(0, 32) : undefined,
      slot: slot === 'morning' || slot === 'afternoon' || slot === 'manual' ? slot : 'manual',
      message: typeof message === 'string' ? message.slice(0, 4000) : '',
      channel:
        channel === 'WhatsApp Bot' ||
        channel === 'Browser' ||
        channel === 'WhatsApp Copy' ||
        channel === 'Scheduled'
          ? channel
          : 'WhatsApp Copy',
      deliveryStatus:
        deliveryStatus === 'Sent' || deliveryStatus === 'Queued' || deliveryStatus === 'Failed'
          ? deliveryStatus
          : undefined,
      statusDetail: typeof statusDetail === 'string' ? statusDetail.slice(0, 200) : undefined,
    };
    const next: MessState = {
      ...state,
      reminderLogs: [entry, ...state.reminderLogs].slice(0, 40),
    };
    writeStateToDisk(next);
    res.status(201).json(next);
  });

  app.post('/api/reset', (req, res) => {
    const adminToken = (process.env.API_ADMIN_TOKEN ?? '').trim();
    if (adminToken) {
      const provided = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '').trim();
      if (provided !== adminToken) {
        res.status(401).json({ error: 'Unauthorized: admin token required to reset state.' });
        return;
      }
    }
    const fresh = createInitialMessState(getTodayIso());
    writeStateToDisk(fresh);
    res.json(fresh);
  });

  // Catch-all for unknown /api routes so they return clean JSON 404 instead of SPA HTML
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // JSON parse & unexpected error handler
  app.use(
    (
      err: Error & { type?: string; status?: number },
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      if (err?.type === 'entity.parse.failed') {
        res.status(400).json({ error: 'Invalid JSON request body.' });
        return;
      }
      if (err?.type === 'entity.too.large') {
        res.status(413).json({ error: 'Request payload is too large.' });
        return;
      }
      if (req.path.startsWith('/api/')) {
        console.error('Unhandled API error:', err);
        res.status(err.status && err.status >= 400 && err.status < 600 ? err.status : 500).json({
          error: 'Internal server error.',
        });
        return;
      }
      next(err);
    },
  );

  // Background automated scheduler tick (checks every 30s for morning & afternoon due slots)
  const schedulerTimer = setInterval(() => {
    void processDueBotReminders();
  }, 30_000);
  schedulerTimer.unref?.();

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
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`Flat Mess server listening on http://localhost:${port}`);
    void processDueBotReminders();
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down Flat Mess server...`);
    clearInterval(schedulerTimer);
    server.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer();
