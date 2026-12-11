import { addDaysIso, getMonthKeyFromIso, getTodayIso } from './dates.ts';
import { DEFAULT_DAY_IMAGE } from './dishImages.ts';
import { DEFAULT_DAY_RECIPE } from './recipes.ts';
import type { DayMenu, Expense, Flatmate, MessState } from './types.ts';

export const DEFAULT_WEEKLY_MENU: DayMenu[] = [
  {
    day: 'mon',
    label: 'Monday',
    lunch: 'Off (Dinner only)',
    dinner: 'Daal',
    imageUrl: DEFAULT_DAY_IMAGE.mon,
    method: DEFAULT_DAY_RECIPE.mon,
  },
  {
    day: 'tue',
    label: 'Tuesday',
    lunch: 'Off (Dinner only)',
    dinner: 'Sabzi Pindi',
    imageUrl: DEFAULT_DAY_IMAGE.tue,
    method: DEFAULT_DAY_RECIPE.tue,
  },
  {
    day: 'wed',
    label: 'Wednesday',
    lunch: 'Off (Dinner only)',
    dinner: 'Palak Sabzi',
    imageUrl: DEFAULT_DAY_IMAGE.wed,
    method: DEFAULT_DAY_RECIPE.wed,
  },
  {
    day: 'thu',
    label: 'Thursday',
    lunch: 'Off (Dinner only)',
    dinner: 'Daal',
    imageUrl: DEFAULT_DAY_IMAGE.thu,
    method: DEFAULT_DAY_RECIPE.thu,
  },
  {
    day: 'fri',
    label: 'Friday',
    lunch: 'Off (Dinner only)',
    dinner: 'Pulow Chawal',
    imageUrl: DEFAULT_DAY_IMAGE.fri,
    method: DEFAULT_DAY_RECIPE.fri,
  },
  {
    day: 'sat',
    label: 'Saturday',
    lunch: 'Karahi (Weekend Lunch)',
    dinner: 'Karahi',
    imageUrl: DEFAULT_DAY_IMAGE.sat,
    method: DEFAULT_DAY_RECIPE.sat,
  },
  {
    day: 'sun',
    label: 'Sunday',
    lunch: 'Biryani (Weekend Lunch)',
    dinner: 'Biryani',
    imageUrl: DEFAULT_DAY_IMAGE.sun,
    method: DEFAULT_DAY_RECIPE.sun,
  },
];

export const DEFAULT_FLATMATES: Flatmate[] = [
  { id: 'fm-saqlain', name: 'Saqlain', phone: '+923001112201' },
  { id: 'fm-waqar', name: 'Waqar', phone: '+923001112202' },
  { id: 'fm-imran', name: 'Imran', phone: '+923001112203' },
  { id: 'fm-tatheer', name: 'Tatheer', phone: '+923001112204' },
  { id: 'fm-akram', name: 'Akram', phone: '+923001112205' },
];

export function createSampleExpenses(todayIso: string): Expense[] {
  const allIds = DEFAULT_FLATMATES.map((f) => f.id);
  const currentMonth = getMonthKeyFromIso(todayIso);
  const dayOfMonth = Number(todayIso.slice(8, 10));

  // Anchor sample expenses cleanly inside the active month up to today
  const d1 = `${currentMonth}-01`;
  const d2 = `${currentMonth}-${String(Math.max(1, Math.min(dayOfMonth, 3))).padStart(2, '0')}`;
  const d3 = `${currentMonth}-${String(Math.max(1, Math.min(dayOfMonth, 6))).padStart(2, '0')}`;
  const d4 = addDaysIso(todayIso, -2);
  const d5 = addDaysIso(todayIso, -1);
  const safeD4 = getMonthKeyFromIso(d4) === currentMonth ? d4 : todayIso;
  const safeD5 = getMonthKeyFromIso(d5) === currentMonth ? d5 : todayIso;

  return [
    {
      id: 'exp-1',
      date: d1,
      amount: 4200,
      paidById: 'fm-saqlain',
      description: 'Basmati rice 10kg, cooking oil 5L & lentils',
      category: 'Groceries',
      splitBetweenIds: allIds,
      createdAt: `${d1}T09:15:00Z`,
    },
    {
      id: 'exp-2',
      date: d2,
      amount: 2650,
      paidById: 'fm-waqar',
      description: 'Chicken 3kg for weekend Karahi & Biryani',
      category: 'Meat & Poultry',
      splitBetweenIds: allIds,
      createdAt: `${d2}T17:30:00Z`,
    },
    {
      id: 'exp-3',
      date: d3,
      amount: 1480,
      paidById: 'fm-imran',
      description: 'Spinach, bhindi, onions, tomatoes & garlic',
      category: 'Vegetables',
      splitBetweenIds: allIds,
      createdAt: `${d3}T12:10:00Z`,
    },
    {
      id: 'exp-4',
      date: safeD4,
      amount: 1200,
      paidById: 'fm-tatheer',
      description: 'Yogurt, dish soap, sponge & tandoori rotis',
      category: 'Dairy & Bread',
      splitBetweenIds: ['fm-saqlain', 'fm-waqar', 'fm-imran', 'fm-tatheer'],
      createdAt: `${safeD4}T19:45:00Z`,
    },
    {
      id: 'exp-5',
      date: safeD5,
      amount: 1850,
      paidById: 'fm-akram',
      description: 'LPG cylinder refill share & spices',
      category: 'Gas & Utilities',
      splitBetweenIds: allIds,
      createdAt: `${safeD5}T15:20:00Z`,
    },
  ];
}

export function createInitialMessState(referenceDate: string = getTodayIso()): MessState {
  const startAnchor = addDaysIso(referenceDate, -2);
  return {
    flatName: 'Ghareeb Khana Mess',
    currency: 'Rs.',
    monthlyBudgetLimit: 15000,
    flatmates: DEFAULT_FLATMATES.map((f) => ({ ...f })),
    rotaStartDate: startAnchor,
    cookOverrides: {},
    weeklyMenu: DEFAULT_WEEKLY_MENU.map((m) => ({ ...m })),
    expenses: createSampleExpenses(referenceDate),
    reminderConfig: {
      enabled: true,
      dailyTime: '09:00',
      morningTime: '09:00',
      afternoonTime: '16:00',
      afternoonEnabled: true,
      timezone: 'Asia/Karachi',
      includeTomorrow: true,
      autoBrowserNotify: false,
      groupName: 'Ghareeb Khana Kitchen & Mess',
    },
    reminderLogs: [
      {
        id: 'rem-init-1',
        date: addDaysIso(referenceDate, -1),
        sentAt: `${addDaysIso(referenceDate, -1)}T09:00:00Z`,
        cookName: DEFAULT_FLATMATES[1].name,
        recipientPhone: DEFAULT_FLATMATES[1].phone,
        slot: 'morning',
        message: 'Salam Waqar, morning reminder (9:00 AM): today is your duty day (cook food, wash plates & kitchen cleanup).',
        channel: 'WhatsApp Bot',
        deliveryStatus: 'Queued',
        statusDetail: 'Scheduled 9:00 AM slot',
      },
    ],
  };
}
