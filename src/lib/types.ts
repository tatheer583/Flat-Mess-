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
}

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
}

export interface MessState {
  flatName: string;
  currency: string;
  monthlyBudgetLimit: number;
  flatmates: Flatmate[];
  rotaStartDate: string; // YYYY-MM-DD
  cookOverrides: Record<string, string>; // YYYY-MM-DD -> flatmateId
  weeklyMenu: DayMenu[];
  expenses: Expense[];
  reminderConfig: ReminderConfig;
  reminderLogs: ReminderLogEntry[];
}
