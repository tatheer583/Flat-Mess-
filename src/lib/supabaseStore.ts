import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  DayMenu,
  Expense,
  ExpenseCategory,
  Flatmate,
  MessState,
  ReminderConfig,
  ReminderLogEntry,
  ReminderSlot,
} from './types.ts';

export const SUPABASE_WORKSPACE_ID = 'default';
export const SUPABASE_DISH_BUCKET = 'dish-images';

export interface SupabaseWorkspaceRow {
  id: string;
  flat_name: string;
  currency: string;
  monthly_budget_limit: number | string;
  rota_start_date: string;
  flatmates: Flatmate[];
  weekly_menu: DayMenu[];
  cook_overrides: Record<string, string>;
  reminder_config: Partial<ReminderConfig>;
  updated_at?: string;
}

export interface SupabaseExpenseRow {
  id: string;
  workspace_id: string;
  expense_date: string;
  amount: number | string;
  paid_by_id: string;
  description: string;
  category: string;
  split_between_ids: string[];
  created_at: string;
}

export interface SupabaseReminderLogRow {
  id: string;
  workspace_id: string;
  log_date: string;
  sent_at: string;
  cook_name: string;
  recipient_phone: string | null;
  slot: string | null;
  message: string;
  channel: string;
  delivery_status: string | null;
  status_detail: string | null;
}

export function sanitizeSupabaseEnvValue(raw: string | undefined): string {
  let value = (raw ?? '').trim();
  // Strip accidental ENV_NAME= prefix if someone pasted an entire .env line
  value = value.replace(
    /^(?:SUPABASE_URL|SUPABASE_SERVICE_ROLE_KEY|SUPABASE_PUBLISHABLE_KEY)\s*=\s*/i,
    '',
  );
  // Strip matching surrounding quotes
  while (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1).trim();
  }
  // Strip accidental Bearer prefix
  if (/^bearer\s+/i.test(value)) {
    value = value.replace(/^bearer\s+/i, '').trim();
  }
  return value;
}

export function isValidSupabaseUrl(raw: string | undefined): boolean {
  const value = sanitizeSupabaseEnvValue(raw);
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function isValidSupabaseApiKey(raw: string | undefined): boolean {
  const value = sanitizeSupabaseEnvValue(raw);
  if (!value || value.length < 20 || /\s/.test(value)) {
    return false;
  }
  const upper = value.toUpperCase();
  if (
    upper.includes('[YOUR') ||
    upper.includes('YOUR_') ||
    upper.includes('PLACEHOLDER') ||
    upper.includes('<') ||
    upper.includes('>')
  ) {
    return false;
  }
  // Accept legacy Supabase service_role/anon JWTs (eyJ...) or modern sb_secret_/sb_publishable_ keys
  if (value.startsWith('sb_secret_') || value.startsWith('sb_publishable_')) {
    return value.length >= 24;
  }
  const parts = value.split('.');
  return parts.length === 3 && parts[0].startsWith('eyJ') && parts.every((p) => p.length >= 8);
}

export function getSupabaseServerConfig(): {
  url: string;
  serviceRoleKey: string;
} | null {
  const url = sanitizeSupabaseEnvValue(process.env.SUPABASE_URL);
  const serviceRoleKey = sanitizeSupabaseEnvValue(
    process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
  if (!isValidSupabaseUrl(url) || !isValidSupabaseApiKey(serviceRoleKey)) {
    return null;
  }
  return { url, serviceRoleKey };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseServerConfig() !== null;
}

let cachedClientKey = '';
let cachedClient: SupabaseClient | null = null;

interface SupabaseCircuitState {
  configKey: string;
  disabledUntil: number;
  reason: string | null;
  loggedForConfig: boolean;
}

const circuitState: SupabaseCircuitState = {
  configKey: '',
  disabledUntil: 0,
  reason: null,
  loggedForConfig: false,
};

function syncCircuitConfig(configKey: string): void {
  if (circuitState.configKey !== configKey) {
    circuitState.configKey = configKey;
    circuitState.disabledUntil = 0;
    circuitState.reason = null;
    circuitState.loggedForConfig = false;
  }
}

export function resetSupabaseCircuitBreaker(): void {
  circuitState.configKey = '';
  circuitState.disabledUntil = 0;
  circuitState.reason = null;
  circuitState.loggedForConfig = false;
}

export function isSupabaseActive(): boolean {
  const config = getSupabaseServerConfig();
  if (!config) return false;
  const key = `${config.url}::${config.serviceRoleKey}`;
  syncCircuitConfig(key);
  return Date.now() >= circuitState.disabledUntil;
}

export function getSupabaseFallbackReason(): string | null {
  const config = getSupabaseServerConfig();
  if (!config) {
    const rawKey = sanitizeSupabaseEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
    if (rawKey) {
      return 'SUPABASE_SERVICE_ROLE_KEY format is invalid; using local store.';
    }
    return null;
  }
  const key = `${config.url}::${config.serviceRoleKey}`;
  syncCircuitConfig(key);
  return Date.now() < circuitState.disabledUntil ? circuitState.reason : null;
}

export function recordSupabaseFallback(context: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  const config = getSupabaseServerConfig();
  const key = config ? `${config.url}::${config.serviceRoleKey}` : '';
  syncCircuitConfig(key);

  const lower = message.toLowerCase();
  const isAuthOrKeyError =
    lower.includes('invalid api key') ||
    lower.includes('jwt') ||
    lower.includes('unauthorized') ||
    lower.includes('permission denied');
  const isMissingSchema =
    lower.includes('pgrst205') ||
    lower.includes('could not find the table') ||
    lower.includes('does not exist');

  if (isAuthOrKeyError) {
    circuitState.disabledUntil = Date.now() + 5 * 60_000;
    circuitState.reason =
      'Invalid Supabase API key in Settings > Secrets; using local store.';
  } else if (isMissingSchema) {
    circuitState.disabledUntil = Date.now() + 60_000;
    circuitState.reason =
      'Supabase tables not created yet (run SQL migration); using local store.';
  } else {
    circuitState.disabledUntil = Date.now() + 30_000;
    circuitState.reason = `Supabase unavailable (${message}); using local store.`;
  }

  if (!circuitState.loggedForConfig) {
    circuitState.loggedForConfig = true;
    console.log(
      `[Ghareeb Khana] ${context}: ${circuitState.reason}`,
    );
  }
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  const config = getSupabaseServerConfig();
  if (!config) return null;

  const key = `${config.url}::${config.serviceRoleKey}`;
  syncCircuitConfig(key);
  if (Date.now() < circuitState.disabledUntil) {
    return null;
  }
  if (!cachedClient || cachedClientKey !== key) {
    cachedClient = createClient(config.url, config.serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedClientKey = key;
  }
  return cachedClient;
}

export function stateToWorkspaceRow(state: MessState): SupabaseWorkspaceRow {
  return {
    id: SUPABASE_WORKSPACE_ID,
    flat_name: state.flatName.slice(0, 80),
    currency: state.currency.slice(0, 10),
    monthly_budget_limit: state.monthlyBudgetLimit,
    rota_start_date: state.rotaStartDate,
    flatmates: state.flatmates.slice(0, 8),
    weekly_menu: state.weeklyMenu.slice(0, 7),
    cook_overrides: state.cookOverrides ?? {},
    reminder_config: state.reminderConfig,
    updated_at: new Date().toISOString(),
  };
}

export function workspaceRowToState(
  row: Partial<SupabaseWorkspaceRow>,
  fallback: MessState,
  expenses: Expense[],
  reminderLogs: ReminderLogEntry[],
): MessState {
  const legacyNames = new Set(['Flat 4B Mess', 'Flat Mess']);
  const flatName =
    typeof row.flat_name === 'string' &&
    row.flat_name.trim() &&
    !legacyNames.has(row.flat_name.trim())
      ? row.flat_name.trim()
      : fallback.flatName;
  const rawGroupName = row.reminder_config?.groupName;
  const groupName =
    typeof rawGroupName === 'string' && rawGroupName !== 'Flat 4B Kitchen & Mess'
      ? rawGroupName
      : fallback.reminderConfig.groupName;

  const parsedBudget = Number(row.monthly_budget_limit);
  return {
    flatName,
    currency:
      typeof row.currency === 'string' && row.currency.trim()
        ? row.currency.trim()
        : fallback.currency,
    monthlyBudgetLimit:
      Number.isFinite(parsedBudget) && parsedBudget >= 0
        ? parsedBudget
        : fallback.monthlyBudgetLimit,
    flatmates:
      Array.isArray(row.flatmates) && row.flatmates.length > 0
        ? row.flatmates
        : fallback.flatmates,
    rotaStartDate:
      typeof row.rota_start_date === 'string' && row.rota_start_date
        ? row.rota_start_date
        : fallback.rotaStartDate,
    cookOverrides:
      row.cook_overrides && typeof row.cook_overrides === 'object'
        ? row.cook_overrides
        : {},
    weeklyMenu:
      Array.isArray(row.weekly_menu) && row.weekly_menu.length === 7
        ? row.weekly_menu
        : fallback.weeklyMenu,
    expenses,
    reminderConfig: {
      ...fallback.reminderConfig,
      ...(row.reminder_config ?? {}),
      groupName,
      morningTime:
        row.reminder_config?.morningTime ??
        row.reminder_config?.dailyTime ??
        fallback.reminderConfig.morningTime,
      afternoonTime:
        row.reminder_config?.afternoonTime ??
        fallback.reminderConfig.afternoonTime,
      afternoonEnabled:
        row.reminder_config?.afternoonEnabled ??
        fallback.reminderConfig.afternoonEnabled,
      timezone:
        row.reminder_config?.timezone ?? fallback.reminderConfig.timezone,
    },
    reminderLogs,
  };
}

export function expenseToRow(expense: Expense): SupabaseExpenseRow {
  return {
    id: expense.id,
    workspace_id: SUPABASE_WORKSPACE_ID,
    expense_date: expense.date,
    amount: expense.amount,
    paid_by_id: expense.paidById,
    description: expense.description.slice(0, 200),
    category: expense.category,
    split_between_ids: expense.splitBetweenIds.slice(0, 8),
    created_at: expense.createdAt,
  };
}

export function rowToExpense(row: SupabaseExpenseRow): Expense {
  return {
    id: row.id,
    date: row.expense_date,
    amount: Number(row.amount ?? 0),
    paidById: row.paid_by_id,
    description: row.description,
    category: row.category as ExpenseCategory,
    splitBetweenIds: Array.isArray(row.split_between_ids)
      ? row.split_between_ids
      : [],
    createdAt: row.created_at,
  };
}

export function entryToLogRow(entry: ReminderLogEntry): SupabaseReminderLogRow {
  return {
    id: entry.id,
    workspace_id: SUPABASE_WORKSPACE_ID,
    log_date: entry.date,
    sent_at: entry.sentAt,
    cook_name: entry.cookName,
    recipient_phone: entry.recipientPhone ?? null,
    slot: entry.slot ?? null,
    message: entry.message,
    channel: entry.channel,
    delivery_status: entry.deliveryStatus ?? null,
    status_detail: entry.statusDetail ?? null,
  };
}

export function logRowToEntry(row: SupabaseReminderLogRow): ReminderLogEntry {
  return {
    id: row.id,
    date: row.log_date,
    sentAt: row.sent_at,
    cookName: row.cook_name,
    recipientPhone: row.recipient_phone ?? undefined,
    slot: (row.slot ?? undefined) as ReminderSlot | undefined,
    message: row.message,
    channel: row.channel as ReminderLogEntry['channel'],
    deliveryStatus: (row.delivery_status ?? undefined) as
      | ReminderLogEntry['deliveryStatus']
      | undefined,
    statusDetail: row.status_detail ?? undefined,
  };
}

export async function loadStateFromSupabase(
  seedState: MessState,
): Promise<MessState | null> {
  const client = getSupabaseAdminClient();
  if (!client) return null;

  const { data: workspace, error: wsErr } = await client
    .from('mess_workspaces')
    .select('*')
    .eq('id', SUPABASE_WORKSPACE_ID)
    .maybeSingle();

  if (wsErr) {
    throw new Error(`Supabase workspace read failed: ${wsErr.message}`);
  }

  if (!workspace) {
    await seedWorkspaceInSupabase(client, seedState);
    return seedState;
  }

  const [{ data: expRows, error: expErr }, { data: logRows, error: logErr }] =
    await Promise.all([
      client
        .from('mess_expenses')
        .select('*')
        .eq('workspace_id', SUPABASE_WORKSPACE_ID)
        .order('expense_date', { ascending: false })
        .order('created_at', { ascending: false }),
      client
        .from('mess_reminder_logs')
        .select('*')
        .eq('workspace_id', SUPABASE_WORKSPACE_ID)
        .order('sent_at', { ascending: false })
        .limit(40),
    ]);

  if (expErr) {
    throw new Error(`Supabase expenses read failed: ${expErr.message}`);
  }
  if (logErr) {
    throw new Error(`Supabase reminder logs read failed: ${logErr.message}`);
  }

  const expenses = ((expRows ?? []) as SupabaseExpenseRow[]).map(rowToExpense);
  const logs = ((logRows ?? []) as SupabaseReminderLogRow[]).map(logRowToEntry);
  return workspaceRowToState(
    workspace as Partial<SupabaseWorkspaceRow>,
    seedState,
    expenses,
    logs,
  );
}

async function seedWorkspaceInSupabase(
  client: SupabaseClient,
  seedState: MessState,
): Promise<void> {
  const { error: wsErr } = await client
    .from('mess_workspaces')
    .upsert(stateToWorkspaceRow(seedState), { onConflict: 'id' });
  if (wsErr) {
    throw new Error(`Supabase workspace seed failed: ${wsErr.message}`);
  }

  if (seedState.expenses.length > 0) {
    const { error: expErr } = await client
      .from('mess_expenses')
      .upsert(seedState.expenses.map(expenseToRow), { onConflict: 'id' });
    if (expErr) {
      throw new Error(`Supabase expenses seed failed: ${expErr.message}`);
    }
  }

  if (seedState.reminderLogs.length > 0) {
    const { error: logErr } = await client
      .from('mess_reminder_logs')
      .upsert(seedState.reminderLogs.map(entryToLogRow), { onConflict: 'id' });
    if (logErr) {
      throw new Error(`Supabase reminder seed failed: ${logErr.message}`);
    }
  }
}

export async function saveWorkspaceToSupabase(state: MessState): Promise<void> {
  const client = getSupabaseAdminClient();
  if (!client) return;

  const { error } = await client
    .from('mess_workspaces')
    .upsert(stateToWorkspaceRow(state), { onConflict: 'id' });
  if (error) {
    throw new Error(`Supabase workspace save failed: ${error.message}`);
  }
}

export async function insertExpenseInSupabase(expense: Expense): Promise<void> {
  const client = getSupabaseAdminClient();
  if (!client) return;

  const { error } = await client
    .from('mess_expenses')
    .insert(expenseToRow(expense));
  if (error) {
    throw new Error(`Supabase expense insert failed: ${error.message}`);
  }
}

export async function updateExpenseInSupabase(
  expenseId: string,
  expense: Expense,
): Promise<void> {
  const client = getSupabaseAdminClient();
  if (!client) return;

  const row = expenseToRow(expense);
  const { error } = await client
    .from('mess_expenses')
    .update({
      expense_date: row.expense_date,
      amount: row.amount,
      paid_by_id: row.paid_by_id,
      description: row.description,
      category: row.category,
      split_between_ids: row.split_between_ids,
    })
    .eq('id', expenseId)
    .eq('workspace_id', SUPABASE_WORKSPACE_ID);
  if (error) {
    throw new Error(`Supabase expense update failed: ${error.message}`);
  }
}

export async function deleteExpenseInSupabase(expenseId: string): Promise<void> {
  const client = getSupabaseAdminClient();
  if (!client) return;

  const { error } = await client
    .from('mess_expenses')
    .delete()
    .eq('id', expenseId)
    .eq('workspace_id', SUPABASE_WORKSPACE_ID);
  if (error) {
    throw new Error(`Supabase expense delete failed: ${error.message}`);
  }
}

export async function insertReminderLogInSupabase(
  entry: ReminderLogEntry,
): Promise<void> {
  const client = getSupabaseAdminClient();
  if (!client) return;

  const { error } = await client
    .from('mess_reminder_logs')
    .insert(entryToLogRow(entry));
  if (error) {
    throw new Error(`Supabase reminder log insert failed: ${error.message}`);
  }
}

export async function resetStateInSupabase(freshState: MessState): Promise<void> {
  const client = getSupabaseAdminClient();
  if (!client) return;

  await client
    .from('mess_expenses')
    .delete()
    .eq('workspace_id', SUPABASE_WORKSPACE_ID);
  await client
    .from('mess_reminder_logs')
    .delete()
    .eq('workspace_id', SUPABASE_WORKSPACE_ID);

  await seedWorkspaceInSupabase(client, freshState);
}

export async function uploadDishImageToSupabase(
  filename: string,
  buffer: Buffer,
  contentType: string,
): Promise<string | null> {
  const client = getSupabaseAdminClient();
  if (!client) return null;

  const { data: existingBucket } = await client.storage.getBucket(
    SUPABASE_DISH_BUCKET,
  );
  if (!existingBucket) {
    await client.storage.createBucket(SUPABASE_DISH_BUCKET, {
      public: true,
      fileSizeLimit: 2 * 1024 * 1024,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    });
  }

  const { error: uploadErr } = await client.storage
    .from(SUPABASE_DISH_BUCKET)
    .upload(filename, buffer, {
      contentType,
      cacheControl: '31536000',
      upsert: false,
    });

  if (uploadErr) {
    throw new Error(`Supabase storage upload failed: ${uploadErr.message}`);
  }

  const { data } = client.storage
    .from(SUPABASE_DISH_BUCKET)
    .getPublicUrl(filename);
  return data.publicUrl || null;
}
