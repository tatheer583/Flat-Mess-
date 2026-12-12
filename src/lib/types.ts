export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export type ExpenseCategory =
  | 'Groceries'
  | 'Meat & Poultry'
  | 'Vegetables'
  | 'Dairy & Bread'
  | 'Spices & Oil'
  | 'Gas & Utilities'
  | 'Other';

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Groceries',
  'Meat & Poultry',
  'Vegetables',
  'Dairy & Bread',
  'Spices & Oil',
  'Gas & Utilities',
  'Other',
];

export type GroupRole = 'admin' | 'member';
export type MemberStatus = 'active' | 'revoked';

export type PaymentMethod =
  | 'Cash'
  | 'JazzCash'
  | 'EasyPaisa'
  | 'Bank Transfer'
  | 'Other';

export const PAYMENT_METHODS: PaymentMethod[] = [
  'Cash',
  'JazzCash',
  'EasyPaisa',
  'Bank Transfer',
  'Other',
];

export interface GroupMember {
  uid: string;
  username: string;
  displayName: string;
  flatmateId?: string;
  role: GroupRole;
  status: MemberStatus;
  joinedAt: string;
  lastSeenAt?: string;
  lastDevice?: string;
}

export type TrackedTabKey =
  | 'today'
  | 'expenses'
  | 'menu'
  | 'month'
  | 'reminders'
  | 'group'
  | 'admin';

export type ActivityAction =
  | 'login'
  | 'tab_click'
  | 'expense_add'
  | 'expense_edit'
  | 'expense_delete'
  | 'settlement_paid'
  | 'settlement_delete'
  | 'grocery_action'
  | 'attendance_toggle'
  | 'cook_swap'
  | 'reminder_action'
  | 'assistant_query'
  | 'export_action'
  | 'budget_update'
  | 'settings_update'
  | 'member_access'
  | 'backup_merge';

export interface ActivityLogEntry {
  id: string;
  action: ActivityAction;
  summary: string;
  detail?: string;
  actorUid: string;
  actorName: string;
  actorUsername?: string;
  device?: string;
  createdAt: string;
}

export interface MemberAnalyticsRecord {
  uid: string;
  displayName: string;
  username?: string;
  loginCount: number;
  totalClicks: number;
  totalActions: number;
  tabClicks: Partial<Record<TrackedTabKey, number>>;
  lastTab?: TrackedTabKey | string;
  lastAction?: string;
  lastDevice?: string;
  lastSeenAt?: string;
  updatedAt?: string;
}

export interface GroupInviteConfig {
  flatId: string;
  inviteCode: string;
  allowJoin: boolean;
  rotatedAt?: string;
}

export type CookingPauses = Record<string, Record<string, boolean>>;

export interface Flatmate {
  id: string;
  name: string;
  phone: string;
}

export interface DishIngredient {
  id: string;
  item: string;
  quantity: string;
  category?: 'Pantry & Grains' | 'Fresh Produce' | 'Meat & Dairy' | 'Spices & Oil';
}

export interface DishCookingMethod {
  prepTime: string;
  cookTime: string;
  difficulty: 'Easy' | 'Medium';
  servingsNote: string;
  ingredients: DishIngredient[];
  steps: string[];
  cookTips?: string;
}

export interface DayMenu {
  day: DayKey;
  label: string;
  lunch: string;
  dinner: string;
  imageUrl?: string;
  method?: DishCookingMethod;
}

export interface Expense {
  id: string;
  date: string; // YYYY-MM-DD
  amount: number;
  paidById: string;
  description: string;
  category: ExpenseCategory;
  splitBetweenIds: string[];
  createdAt: string;
  createdByUid?: string;
  createdByName?: string;
  updatedAt?: string;
  updatedByName?: string;
}

export interface SettlementPayment {
  id: string;
  monthKey: string; // YYYY-MM
  date: string; // YYYY-MM-DD
  fromId: string;
  toId: string;
  amount: number;
  method: PaymentMethod;
  note?: string;
  createdAt: string;
  createdByUid?: string;
  createdByName?: string;
}

export interface GroceryItem {
  id: string;
  name: string;
  quantity?: string;
  category: ExpenseCategory;
  bought: boolean;
  addedByUid?: string;
  addedByName?: string;
  boughtByName?: string;
  createdAt: string;
}

/**
 * Date (YYYY-MM-DD) -> { [flatmateId]: boolean }
 * Missing entries default to true (eating). Explicit false means skipping meals.
 */
export type MealAttendanceMap = Record<string, Record<string, boolean>>;

export type ReminderSlot = 'morning' | 'afternoon' | 'manual';

export interface ReminderConfig {
  enabled: boolean;
  dailyTime: string; // legacy alias kept in sync with morningTime (HH:MM 24h)
  morningTime: string; // e.g. '09:00'
  afternoonTime: string; // e.g. '16:00'
  afternoonEnabled: boolean;
  timezone: string; // IANA timezone e.g. 'Asia/Karachi'
  includeTomorrow: boolean;
  autoBrowserNotify: boolean;
  groupName: string;
}

export interface ReminderLogEntry {
  id: string;
  date: string; // YYYY-MM-DD
  sentAt: string;
  cookName: string;
  recipientPhone?: string;
  slot?: ReminderSlot;
  message: string;
  channel: 'WhatsApp Bot' | 'Browser' | 'WhatsApp Copy' | 'Scheduled';
  deliveryStatus?: 'Sent' | 'Queued' | 'Failed';
  statusDetail?: string;
}

export type AssistantRole = 'chef' | 'budget';

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'model';
  assistantRole?: AssistantRole;
  text: string;
  createdAt: string;
  createdByUid?: string;
  createdByName?: string;
}

export interface MessState {
  flatName: string;
  currency: string;
  monthlyBudgetLimit: number;
  flatmates: Flatmate[];
  rotaStartDate: string; // YYYY-MM-DD
  cookingPauses?: CookingPauses; // effective date -> flatmate ID -> paused
  cookOverrides: Record<string, string>; // YYYY-MM-DD -> flatmateId
  mealAttendance?: MealAttendanceMap;
  weeklyMenu: DayMenu[];
  expenses: Expense[];
  settlementPayments?: SettlementPayment[];
  groceryItems?: GroceryItem[];
  reminderConfig: ReminderConfig;
  reminderLogs: ReminderLogEntry[];
}
