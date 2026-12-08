import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Plus, X } from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import { DishMethodModal } from './components/DishMethodModal';
import { ExpensesView } from './components/ExpensesView';
import { MenuRotaView } from './components/MenuRotaView';
import { MessAssistantDrawer } from './components/MessAssistantDrawer';
import { MonthSummaryView } from './components/MonthSummaryView';
import { RemindersView } from './components/RemindersView';
import { TodayView } from './components/TodayView';
import {
  createExpenseApi,
  deleteExpenseApi,
  fetchMessState,
  logReminderDispatchApi,
  readLocalCache,
  resetMessStateApi,
  updateExpenseApi,
  updateMessState,
  uploadDishImageApi,
} from './lib/api';
import { getTodayIso } from './lib/dates';
import { DEFAULT_DAY_IMAGE } from './lib/dishImages';
import { auth } from './lib/firebase';
import {
  addChatMessageInFirestore,
  addExpenseInFirestore,
  clearChatMessagesInFirestore,
  deleteExpenseInFirestore,
  ensureUserWorkspace,
  resetWorkspaceInFirestore,
  subscribeUserWorkspace,
  syncUserProfile,
  updateExpenseInFirestore,
  updateWorkspaceInFirestore,
} from './lib/firestoreSync';
import type {
  ChatMessageItem,
  DayKey,
  DayMenu,
  DishCookingMethod,
  Expense,
  Flatmate,
  MessState,
  ReminderConfig,
  ReminderLogEntry,
} from './lib/types';

type ActiveTab = 'today' | 'expenses' | 'menu' | 'month' | 'reminders';

const NAV_ITEMS: { id: ActiveTab; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'menu', label: 'Menu & Rota' },
  { id: 'month', label: 'Month' },
  { id: 'reminders', label: 'Reminders' },
];

const LOCAL_CHAT_KEY = 'flat-mess-chat-v1';

function readLocalChatCache(): ChatMessageItem[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_CHAT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (m): m is ChatMessageItem =>
        Boolean(m) &&
        typeof m === 'object' &&
        typeof (m as ChatMessageItem).id === 'string' &&
        ((m as ChatMessageItem).role === 'user' || (m as ChatMessageItem).role === 'model') &&
        typeof (m as ChatMessageItem).text === 'string',
    );
  } catch {
    return [];
  }
}

function saveLocalChatCache(messages: ChatMessageItem[]): void {
  try {
    window.localStorage.setItem(LOCAL_CHAT_KEY, JSON.stringify(messages.slice(-40)));
  } catch {
    // Ignore storage quota errors
  }
}

export default function App() {
  const [todayIso] = useState(() => getTodayIso());
  const [activeTab, setActiveTab] = useState<ActiveTab>('today');
  const [state, setState] = useState<MessState>(() => readLocalCache());
  const stateRef = useRef<MessState>(state);
  stateRef.current = state;
  const [focusFormSignal, setFocusFormSignal] = useState(0);

  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState('');
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>(() =>
    readLocalChatCache(),
  );
  const [methodModalTarget, setMethodModalTarget] = useState<{
    dayKey: DayKey;
    cookName?: string;
  } | null>(null);

  const initialFetchPromiseRef = useRef<Promise<MessState> | null>(null);

  const getInitialServerState = useCallback(() => {
    if (!initialFetchPromiseRef.current) {
      initialFetchPromiseRef.current = fetchMessState();
    }
    return initialFetchPromiseRef.current;
  }, []);

  useEffect(() => {
    let active = true;
    void getInitialServerState().then((loaded) => {
      if (active && !auth.currentUser) {
        setState(loaded);
      }
    });
    return () => {
      active = false;
    };
  }, [getInitialServerState]);

  useEffect(() => {
    let unsubWorkspace: (() => void) | null = null;
    let firstAuthCheck = true;

    const unsubAuth = onAuthStateChanged(auth, async (nextUser) => {
      const isInitialCheck = firstAuthCheck;
      firstAuthCheck = false;

      if (unsubWorkspace) {
        unsubWorkspace();
        unsubWorkspace = null;
      }

      setUser(nextUser);
      setAuthError('');

      if (!nextUser) {
        setChatMessages(readLocalChatCache());
        if (!isInitialCheck) {
          const loaded = await fetchMessState();
          setState(loaded);
        }
        return;
      }

      try {
        const seedSource = await getInitialServerState();
        await syncUserProfile(nextUser);
        await ensureUserWorkspace(nextUser.uid, seedSource);

        unsubWorkspace = subscribeUserWorkspace(
          nextUser.uid,
          seedSource,
          (patch) => {
            setState((prev) => ({ ...prev, ...patch }));
          },
          (expenses) => {
            setState((prev) => ({ ...prev, expenses }));
          },
          (messages) => {
            setChatMessages(messages);
          },
        );
      } catch (err) {
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Unable to connect to Cloud Firestore workspace.',
        );
      }
    });

    return () => {
      unsubAuth();
      if (unsubWorkspace) {
        unsubWorkspace();
      }
    };
  }, [getInitialServerState]);

  const handleGoToLogExpense = () => {
    setActiveTab('expenses');
    setFocusFormSignal((n) => n + 1);
  };

  const reportSyncError = (err: unknown, fallback: string) => {
    setAuthError(err instanceof Error ? err.message : fallback);
  };

  const handleSwapCook = async (date: string, flatmateId: string | null) => {
    const prev = stateRef.current;
    const nextOverrides = { ...prev.cookOverrides };
    if (flatmateId) {
      nextOverrides[date] = flatmateId;
    } else {
      delete nextOverrides[date];
    }
    const optimistic: MessState = { ...prev, cookOverrides: nextOverrides };
    setState(optimistic);
    try {
      if (user) {
        await updateWorkspaceInFirestore(user.uid, { cookOverrides: nextOverrides });
      } else {
        const saved = await updateMessState({ cookOverrides: nextOverrides }, optimistic);
        setState(saved);
      }
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to save cook swap.');
    }
  };

  const handleAddExpense = async (payload: Omit<Expense, 'id' | 'createdAt'>) => {
    const prev = stateRef.current;
    try {
      if (user) {
        await addExpenseInFirestore(user.uid, payload);
        return;
      }
      const tempExpense: Expense = {
        ...payload,
        id: `exp-local-${Date.now()}`,
        createdAt: new Date().toISOString(),
      };
      const optimistic: MessState = {
        ...prev,
        expenses: [tempExpense, ...prev.expenses],
      };
      setState(optimistic);
      const saved = await createExpenseApi(payload, optimistic);
      setState(saved);
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to add expense.');
    }
  };

  const handleUpdateExpense = async (
    id: string,
    payload: Omit<Expense, 'id' | 'createdAt'>,
  ) => {
    const prev = stateRef.current;
    try {
      if (user) {
        await updateExpenseInFirestore(user.uid, id, payload);
        return;
      }
      const optimistic: MessState = {
        ...prev,
        expenses: prev.expenses.map((e) =>
          e.id === id ? { ...e, ...payload } : e,
        ),
      };
      setState(optimistic);
      const saved = await updateExpenseApi(id, payload, optimistic);
      setState(saved);
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to update expense.');
    }
  };

  const handleDeleteExpense = async (id: string) => {
    const prev = stateRef.current;
    try {
      if (user) {
        await deleteExpenseInFirestore(user.uid, id);
        return;
      }
      const optimistic: MessState = {
        ...prev,
        expenses: prev.expenses.filter((e) => e.id !== id),
      };
      setState(optimistic);
      const saved = await deleteExpenseApi(id, optimistic);
      setState(saved);
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to delete expense.');
    }
  };

  const handleSaveMenuAndSettings = async (patch: {
    flatName: string;
    currency: string;
    rotaStartDate: string;
    weeklyMenu: DayMenu[];
    flatmates: Flatmate[];
  }) => {
    const prev = stateRef.current;
    const optimistic: MessState = { ...prev, ...patch };
    setState(optimistic);
    try {
      if (user) {
        await updateWorkspaceInFirestore(user.uid, patch);
      } else {
        const saved = await updateMessState(patch, optimistic);
        setState(saved);
      }
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to save menu & rotation.');
    }
  };

  const handleUploadDishPhoto = async (dayKey: DayKey, file: File) => {
    const prev = stateRef.current;
    const imageUrl = await uploadDishImageApi(dayKey, file);
    const nextMenu = prev.weeklyMenu.map((day) =>
      day.day === dayKey ? { ...day, imageUrl } : day,
    );
    const optimistic: MessState = { ...prev, weeklyMenu: nextMenu };
    setState(optimistic);
    try {
      if (user) {
        await updateWorkspaceInFirestore(user.uid, { weeklyMenu: nextMenu });
      } else {
        const saved = await updateMessState({ weeklyMenu: nextMenu }, optimistic);
        setState(saved);
      }
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to save uploaded photo.');
      throw err;
    }
  };

  const handleResetDishPhoto = async (dayKey: DayKey) => {
    const prev = stateRef.current;
    const nextMenu = prev.weeklyMenu.map((day) =>
      day.day === dayKey ? { ...day, imageUrl: DEFAULT_DAY_IMAGE[dayKey] } : day,
    );
    const optimistic: MessState = { ...prev, weeklyMenu: nextMenu };
    setState(optimistic);
    try {
      if (user) {
        await updateWorkspaceInFirestore(user.uid, { weeklyMenu: nextMenu });
      } else {
        const saved = await updateMessState({ weeklyMenu: nextMenu }, optimistic);
        setState(saved);
      }
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to reset dish photo.');
    }
  };

  const handleSaveDishMethod = async (
    dayKey: DayKey,
    method: DishCookingMethod,
  ) => {
    const prev = stateRef.current;
    const nextMenu = prev.weeklyMenu.map((day) =>
      day.day === dayKey ? { ...day, method } : day,
    );
    const optimistic: MessState = { ...prev, weeklyMenu: nextMenu };
    setState(optimistic);
    try {
      if (user) {
        await updateWorkspaceInFirestore(user.uid, { weeklyMenu: nextMenu });
      } else {
        const saved = await updateMessState({ weeklyMenu: nextMenu }, optimistic);
        setState(saved);
      }
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to save cooking method.');
      throw err;
    }
  };

  const handleUpdateBudgetLimit = async (monthlyBudgetLimit: number) => {
    const prev = stateRef.current;
    const optimistic: MessState = { ...prev, monthlyBudgetLimit };
    setState(optimistic);
    try {
      if (user) {
        await updateWorkspaceInFirestore(user.uid, { monthlyBudgetLimit });
      } else {
        const saved = await updateMessState({ monthlyBudgetLimit }, optimistic);
        setState(saved);
      }
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to update monthly budget limit.');
    }
  };

  const handleUpdateReminderConfig = async (reminderConfig: ReminderConfig) => {
    const prev = stateRef.current;
    const optimistic: MessState = { ...prev, reminderConfig };
    setState(optimistic);
    try {
      if (user) {
        await updateWorkspaceInFirestore(user.uid, { reminderConfig });
        void updateMessState({ reminderConfig }, optimistic);
      } else {
        const saved = await updateMessState({ reminderConfig }, optimistic);
        setState(saved);
      }
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to save reminder schedule.');
    }
  };

  const handleLogReminder = async (
    entry: Omit<ReminderLogEntry, 'id' | 'sentAt'>,
  ) => {
    const prev = stateRef.current;
    const tempEntry: ReminderLogEntry = {
      ...entry,
      id: `rem-local-${Date.now()}`,
      sentAt: new Date().toISOString(),
    };
    const optimistic: MessState = {
      ...prev,
      reminderLogs: [tempEntry, ...prev.reminderLogs].slice(0, 30),
    };
    setState(optimistic);
    try {
      const saved = await logReminderDispatchApi(entry, optimistic);
      setState((curr) => ({ ...curr, reminderLogs: saved.reminderLogs }));
    } catch (err) {
      reportSyncError(err, 'Failed to log reminder activity.');
    }
  };

  const handleResetToSample = async () => {
    try {
      const fresh = await resetMessStateApi();
      if (user) {
        await resetWorkspaceInFirestore(user.uid, fresh);
      } else {
        setState(fresh);
      }
    } catch (err) {
      reportSyncError(err, 'Failed to reset sample data.');
    }
  };

  const handleAppendChatMessages = async (
    userMsg: Omit<ChatMessageItem, 'id' | 'createdAt'>,
    modelMsg: Omit<ChatMessageItem, 'id' | 'createdAt'>,
  ) => {
    if (user) {
      await addChatMessageInFirestore(user.uid, userMsg);
      await addChatMessageInFirestore(user.uid, modelMsg);
      return;
    }
    const now = Date.now();
    setChatMessages((prev) => {
      const next = [
        ...prev,
        {
          ...userMsg,
          id: `chat-u-${now}`,
          createdAt: new Date(now).toISOString(),
        },
        {
          ...modelMsg,
          id: `chat-m-${now + 1}`,
          createdAt: new Date(now + 1).toISOString(),
        },
      ];
      saveLocalChatCache(next);
      return next;
    });
  };

  const handleClearChatMessages = async () => {
    if (user) {
      await clearChatMessagesInFirestore(user.uid);
      return;
    }
    setChatMessages([]);
    saveLocalChatCache([]);
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#FBF6EB] text-stone-900 flex flex-col">
        {/* Strict 3-Zone Top Bar */}
        <header className="bg-[#FFFDF9]/95 backdrop-blur-xs border-b border-[#E7DEC9] sticky top-0 z-30">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-8">
            <button
              type="button"
              onClick={() => setActiveTab('today')}
              className="font-display text-lg font-bold tracking-tight text-stone-900 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B4D3E]"
            >
              Flat Mess
            </button>

            <nav
              aria-label="Primary navigation"
              className="hidden md:flex items-center gap-6"
            >
              {NAV_ITEMS.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'text-stone-900'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {item.label}
                    {isActive ? (
                      <motion.span
                        layoutId="desktop-nav-underline"
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                        className="absolute inset-x-0 bottom-0 h-0.5 bg-[#1B4D3E]"
                      />
                    ) : null}
                  </button>
                );
              })}
            </nav>

            <div className="shrink-0">
              <motion.button
                type="button"
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.97 }}
                onClick={handleGoToLogExpense}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1B4D3E] text-white text-xs font-medium hover:bg-[#143B2F] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B4D3E]"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Log Expense</span>
              </motion.button>
            </div>
          </div>

          {/* Mobile navigation row — compact single horizontal line, <= 40px */}
          <nav
            aria-label="Mobile navigation"
            className="md:hidden border-t border-[#E7DEC9] bg-[#FFFDF9] overflow-x-auto"
          >
            <div className="px-4 flex items-center gap-5 min-w-max">
              {NAV_ITEMS.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`h-10 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'border-[#1B4D3E] text-stone-900'
                        : 'border-transparent text-stone-600'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </nav>
        </header>

        {/* Main Content */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-20 space-y-6">
          {authError ? (
            <div
              role="alert"
              className="bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-red-800"
            >
              <span>{authError}</span>
              <button
                type="button"
                onClick={() => setAuthError('')}
                aria-label="Dismiss error"
                className="p-1 rounded hover:bg-red-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : null}

          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
          >
            {activeTab === 'today' ? (
              <TodayView
                state={state}
                todayIso={todayIso}
                onSwapCook={handleSwapCook}
                onLogReminder={handleLogReminder}
                onGoToTab={setActiveTab}
                onUploadDishPhoto={handleUploadDishPhoto}
                onOpenMethod={(dayKey, cookName) =>
                  setMethodModalTarget({ dayKey, cookName })
                }
              />
            ) : null}

            {activeTab === 'expenses' ? (
              <ExpensesView
                state={state}
                todayIso={todayIso}
                focusFormSignal={focusFormSignal}
                onAddExpense={handleAddExpense}
                onUpdateExpense={handleUpdateExpense}
                onDeleteExpense={handleDeleteExpense}
              />
            ) : null}

            {activeTab === 'menu' ? (
              <MenuRotaView
                state={state}
                onSaveMenuAndSettings={handleSaveMenuAndSettings}
                onResetToSample={handleResetToSample}
                onUploadDishPhoto={handleUploadDishPhoto}
                onResetDishPhoto={handleResetDishPhoto}
                onOpenMethod={(dayKey) => setMethodModalTarget({ dayKey })}
              />
            ) : null}

            {activeTab === 'month' ? (
              <MonthSummaryView
                state={state}
                todayIso={todayIso}
                onLogFirstExpense={handleGoToLogExpense}
                onUpdateBudgetLimit={handleUpdateBudgetLimit}
              />
            ) : null}

            {activeTab === 'reminders' ? (
              <RemindersView
                state={state}
                todayIso={todayIso}
                onUpdateReminderConfig={handleUpdateReminderConfig}
                onLogReminder={handleLogReminder}
                onReplaceState={setState}
              />
            ) : null}
          </motion.div>
        </main>

        <DishMethodModal
          dayMenu={
            methodModalTarget
              ? state.weeklyMenu.find((d) => d.day === methodModalTarget.dayKey) ?? null
              : null
          }
          cookName={methodModalTarget?.cookName}
          onClose={() => setMethodModalTarget(null)}
          onSaveMethod={handleSaveDishMethod}
        />

        <MessAssistantDrawer
          state={state}
          messages={chatMessages}
          onAppendMessages={handleAppendChatMessages}
          onClearMessages={handleClearChatMessages}
        />
      </div>
    </MotionConfig>
  );
}
