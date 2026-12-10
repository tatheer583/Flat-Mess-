import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  AlertTriangle,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import { DishMethodModal } from './components/DishMethodModal';
import {
  ExpensesView,
  type ExpensePrefillDraft,
} from './components/ExpensesView';
import { GroupSecurityView } from './components/GroupSecurityView';
import { LoginView } from './components/LoginView';
import { MenuRotaView } from './components/MenuRotaView';
import { MessAssistantDrawer } from './components/MessAssistantDrawer';
import { MonthSummaryView } from './components/MonthSummaryView';
import { RemindersView } from './components/RemindersView';
import { TodayView } from './components/TodayView';
import {
  logReminderDispatchApi,
  resetMessStateApi,
  uploadDishImageApi,
} from './lib/api';
import { getTodayIso } from './lib/dates';
import { DEFAULT_DAY_IMAGE } from './lib/dishImages';
import {
  auth,
  firebaseConfigStatus,
  formatAuthErrorMessage,
  googleAuthProvider,
} from './lib/firebase';
import {
  addChatMessageInFirestore,
  addExpenseInFirestore,
  addGroceryItemInFirestore,
  addSettlementPaymentInFirestore,
  clearChatMessagesInFirestore,
  createFlatGroupInFirestore,
  deleteExpenseInFirestore,
  deleteGroceryItemInFirestore,
  deleteSettlementPaymentInFirestore,
  joinFlatGroupInFirestore,
  provisionGroupMemberAccount,
  removeGroupMemberInFirestore,
  resetWorkspaceInFirestore,
  resolveUserFlatSession,
  subscribeFlatInviteConfig,
  subscribeFlatWorkspace,
  toggleGroceryItemInFirestore,
  updateExpenseInFirestore,
  updateGroupMemberInFirestore,
  updateInviteConfigInFirestore,
  updateWorkspaceInFirestore,
  type WorkspaceSyncStatus,
} from './lib/firestoreSync';
import {
  formatLoginNameFromEmail,
  loginIdentifierToAuthEmail,
} from './lib/groupAuth';
import { createInitialMessState } from './lib/seed';
import type {
  ChatMessageItem,
  DayKey,
  DayMenu,
  DishCookingMethod,
  Expense,
  ExpenseCategory,
  Flatmate,
  GroceryItem,
  GroupInviteConfig,
  GroupMember,
  GroupRole,
  MemberStatus,
  MessState,
  ReminderConfig,
  ReminderLogEntry,
  SettlementPayment,
} from './lib/types';

type ActiveTab = 'today' | 'expenses' | 'menu' | 'month' | 'reminders' | 'group';

const NAV_ITEMS: { id: ActiveTab; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'menu', label: 'Menu & Rota' },
  { id: 'month', label: 'Month' },
  { id: 'reminders', label: 'Reminders' },
  { id: 'group', label: 'Group' },
];

declare const __APP_BUILD_ID__: string | undefined;

const LOCAL_CACHE_KEY = 'flat-mess-state-v1';
const LOCAL_CHAT_KEY = 'flat-mess-chat-v1';

function clearSensitiveLocalCaches(): void {
  try {
    window.localStorage.removeItem(LOCAL_CACHE_KEY);
    window.localStorage.removeItem(LOCAL_CHAT_KEY);
  } catch {
    // Ignore storage access errors
  }
}

function createCleanEmptyState(todayIso: string): MessState {
  const seed = createInitialMessState(todayIso);
  return {
    ...seed,
    expenses: [],
    settlementPayments: [],
    groceryItems: [],
    mealAttendance: {},
    reminderLogs: [],
  };
}

export default function App() {
  const [todayIso, setTodayIso] = useState(() => getTodayIso());
  const [activeTab, setActiveTab] = useState<ActiveTab>('today');
  const [state, setState] = useState<MessState>(() =>
    createCleanEmptyState(getTodayIso()),
  );
  const stateRef = useRef<MessState>(state);
  stateRef.current = state;

  const [focusFormSignal, setFocusFormSignal] = useState(0);
  const [expensePrefill, setExpensePrefill] =
    useState<ExpensePrefillDraft | null>(null);

  // Auth & Group session state
  const [authReady, setAuthReady] = useState(false);
  const [groupLoading, setGroupLoading] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [activeFlatId, setActiveFlatId] = useState<string | null>(null);
  const [ownerUid, setOwnerUid] = useState<string | null>(null);
  const [currentMember, setCurrentMember] = useState<GroupMember | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [inviteConfig, setInviteConfig] = useState<GroupInviteConfig | null>(
    null,
  );
  const [revokedFlatId, setRevokedFlatId] = useState<string | undefined>(
    undefined,
  );
  const [sessionOfflineError, setSessionOfflineError] = useState<string | null>(
    null,
  );
  const [syncStatus, setSyncStatus] = useState<WorkspaceSyncStatus>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'syncing',
  );
  const [sessionRefreshNonce, setSessionRefreshNonce] = useState(0);

  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [welcomeInviteBanner, setWelcomeInviteBanner] = useState<{
    flatId: string;
    inviteCode: string;
  } | null>(null);

  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [methodModalTarget, setMethodModalTarget] = useState<{
    dayKey: DayKey;
    cookName?: string;
  } | null>(null);

  // Keep todayIso accurate past midnight
  useEffect(() => {
    const refreshDate = () => {
      const next = getTodayIso();
      setTodayIso((prev) => (prev === next ? prev : next));
    };
    const timer = window.setInterval(refreshDate, 60_000);
    window.addEventListener('focus', refreshDate);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshDate);
    };
  }, []);

  // Detect newly deployed static builds on GitHub Pages
  useEffect(() => {
    const currentBuildId =
      typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : '';
    if (!currentBuildId || import.meta.env.DEV) return;

    const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
    const checkForUpdate = async () => {
      try {
        const res = await fetch(`${base}version.json?t=${Date.now()}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as { buildId?: string };
        if (data?.buildId && data.buildId !== currentBuildId) {
          setUpdateAvailable(true);
        }
      } catch {
        // Ignore offline/network failures
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdate();
      }
    };

    void checkForUpdate();
    window.addEventListener('focus', checkForUpdate);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', checkForUpdate);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Complete mobile Google redirect sign-in if returning from OAuth
  useEffect(() => {
    void getRedirectResult(auth).catch((err) => {
      setAuthError(formatAuthErrorMessage(err));
    });
  }, []);

  // Desktop keyboard shortcuts: Alt+1..6 switches main tabs when logged in
  useEffect(() => {
    const handleTabShortcut = (e: KeyboardEvent) => {
      if (!activeFlatId || !e.altKey || e.ctrlKey || e.metaKey) return;
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < NAV_ITEMS.length) {
        e.preventDefault();
        setActiveTab(NAV_ITEMS[idx].id);
      }
    };
    window.addEventListener('keydown', handleTabShortcut);
    return () => window.removeEventListener('keydown', handleTabShortcut);
  }, [activeFlatId]);

  // Track browser online/offline transitions for instant reconnect UX
  useEffect(() => {
    const handleOnline = () => {
      setSyncStatus((prev) => (prev === 'offline' ? 'syncing' : prev));
      setSessionOfflineError((prev) => {
        if (prev) setSessionRefreshNonce((n) => n + 1);
        return null;
      });
    };
    const handleOffline = () => {
      setSyncStatus('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Listen to Firebase Auth state changes
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setActiveFlatId(null);
        setOwnerUid(null);
        setCurrentMember(null);
        setMembers([]);
        setInviteConfig(null);
        setRevokedFlatId(undefined);
        setSessionOfflineError(null);
        setChatMessages([]);
        setState(createCleanEmptyState(getTodayIso()));
        setGroupLoading(false);
        clearSensitiveLocalCaches();
      }
    });
    return () => unsubAuth();
  }, []);

  // Resolve user's active flat membership and subscribe to live Firestore updates
  useEffect(() => {
    if (!user) return;

    let cancelled = false;
    let unsubWorkspace: (() => void) | null = null;

    const loadSession = async () => {
      setGroupLoading(true);
      setSessionOfflineError(null);
      try {
        const resolution = await resolveUserFlatSession(user);
        if (cancelled) return;

        if (resolution.offlineError) {
          setSessionOfflineError(resolution.offlineError);
          setSyncStatus('offline');
          setGroupLoading(false);
          return;
        }

        if (!resolution.flatId || !resolution.membership) {
          setActiveFlatId(null);
          setOwnerUid(null);
          setCurrentMember(null);
          setMembers([]);
          setInviteConfig(null);
          setRevokedFlatId(resolution.revokedFlatId);
          setGroupLoading(false);
          return;
        }

        const resolvedFlatId = resolution.flatId;
        const resolvedMember = resolution.membership;

        setRevokedFlatId(undefined);
        setActiveFlatId(resolvedFlatId);
        setOwnerUid(resolution.ownerUid);
        setCurrentMember(resolvedMember);

        const fallbackSeed = createCleanEmptyState(getTodayIso());

        unsubWorkspace = subscribeFlatWorkspace({
          flatId: resolvedFlatId,
          fallbackState: fallbackSeed,
          onWorkspaceUpdate: (patch, nextOwnerUid) => {
            if (cancelled) return;
            if (nextOwnerUid) setOwnerUid(nextOwnerUid);
            setState((prev) => ({ ...prev, ...patch }));
          },
          onExpensesUpdate: (expenses) => {
            if (cancelled) return;
            setState((prev) => ({ ...prev, expenses }));
          },
          onSettlementsUpdate: (settlementPayments) => {
            if (cancelled) return;
            setState((prev) => ({ ...prev, settlementPayments }));
          },
          onGroceriesUpdate: (groceryItems) => {
            if (cancelled) return;
            setState((prev) => ({ ...prev, groceryItems }));
          },
          onMembersUpdate: (nextMembers) => {
            if (cancelled) return;
            setMembers(nextMembers);
            const me = nextMembers.find((m) => m.uid === user.uid);
            if (!me || me.status !== 'active') {
              // Revoked or removed in real time by Admin
              if (unsubWorkspace) {
                unsubWorkspace();
                unsubWorkspace = null;
              }
              setActiveFlatId(null);
              setCurrentMember(null);
              setInviteConfig(null);
              setRevokedFlatId(resolvedFlatId);
              setState(createCleanEmptyState(getTodayIso()));
              return;
            }
            setCurrentMember(me);
          },
          onChatUpdate: (msgs) => {
            if (cancelled) return;
            setChatMessages(msgs);
          },
          onSyncStatusChange: (nextStatus) => {
            if (!cancelled) setSyncStatus(nextStatus);
          },
          onError: (err) => {
            if (cancelled) return;
            setAuthError(err.message);
          },
        });
      } catch (err) {
        if (!cancelled) {
          setAuthError(
            err instanceof Error
              ? err.message
              : 'Unable to load your flat workspace.',
          );
        }
      } finally {
        if (!cancelled) {
          setGroupLoading(false);
        }
      }
    };

    void loadSession();

    return () => {
      cancelled = true;
      if (unsubWorkspace) {
        unsubWorkspace();
      }
    };
  }, [user, sessionRefreshNonce]);

  const isAdmin = useMemo(
    () =>
      Boolean(
        currentMember &&
          (currentMember.role === 'admin' ||
            (ownerUid && currentMember.uid === ownerUid)),
      ),
    [currentMember, ownerUid],
  );

  // Reactive admin-only subscription to `/flats/{flatId}/meta/invite`
  // Handles live role promotion/demotion without requiring a page reload.
  useEffect(() => {
    if (!activeFlatId || !isAdmin) {
      setInviteConfig(null);
      return;
    }
    return subscribeFlatInviteConfig(activeFlatId, setInviteConfig);
  }, [activeFlatId, isAdmin]);

  const actor = useMemo(
    () => ({
      uid: user?.uid ?? '',
      displayName:
        currentMember?.displayName ||
        user?.displayName ||
        formatLoginNameFromEmail(user?.email),
    }),
    [user, currentMember],
  );

  const canChangePassword = useMemo(
    () =>
      Boolean(
        user?.providerData?.some((p) => p.providerId === 'password') &&
          user.email,
      ),
    [user],
  );

  const reportSyncError = useCallback((err: unknown, fallback: string) => {
    setAuthError(err instanceof Error ? err.message : fallback);
  }, []);

  /**
   * When offline, Firestore's persistent local cache applies writes immediately and
   * holds the returned Promise until reconnection. Return immediately while offline so
   * forms don't freeze on "Saving...", while still surfacing errors if sync later fails.
   */
  const runOfflineSafeWrite = useCallback(
    async (
      writeOp: () => Promise<void>,
      fallbackError: string,
    ): Promise<boolean> => {
      const isCurrentlyOffline =
        typeof navigator !== 'undefined' && !navigator.onLine;
      if (isCurrentlyOffline) {
        setSyncStatus('offline');
        void writeOp().catch((err) => reportSyncError(err, fallbackError));
        return true;
      }
      try {
        await writeOp();
        return true;
      } catch (err) {
        reportSyncError(err, fallbackError);
        return false;
      }
    },
    [reportSyncError],
  );

  // --- Auth & Onboarding Handlers ---

  const handleSignInWithPassword = async (params: {
    identifier: string;
    password: string;
  }) => {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      const parsed = loginIdentifierToAuthEmail(params.identifier);
      if (!parsed.ok) {
        setAuthError(parsed.error);
        return;
      }
      await signInWithEmailAndPassword(auth, parsed.email, params.password);
    } catch (err) {
      setAuthError(formatAuthErrorMessage(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignInWithGoogle = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, googleAuthProvider);
          return;
        } catch (redirectErr) {
          setAuthError(formatAuthErrorMessage(redirectErr));
          return;
        }
      }
      if (
        code !== 'auth/popup-closed-by-user' &&
        code !== 'auth/cancelled-popup-request'
      ) {
        setAuthError(formatAuthErrorMessage(err));
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSendPasswordReset = async (identifier: string) => {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      const parsed = loginIdentifierToAuthEmail(identifier);
      if (!parsed.ok || !parsed.isDirectEmail) {
        setAuthError('Enter a registered email address to send a reset link.');
        return;
      }
      await sendPasswordResetEmail(auth, parsed.email);
      setAuthNotice(
        `If an account exists for ${parsed.email}, a password reset link has been sent.`,
      );
    } catch (err) {
      setAuthError(formatAuthErrorMessage(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleJoinGroup = async (params: {
    flatId: string;
    inviteCode: string;
    displayName: string;
    identifier?: string;
    password?: string;
  }) => {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      let targetUser = auth.currentUser;
      let username = formatLoginNameFromEmail(targetUser?.email);

      if (!targetUser) {
        const parsed = loginIdentifierToAuthEmail(params.identifier ?? '');
        if (!parsed.ok) {
          setAuthError(parsed.error);
          return;
        }
        const cred = await createUserWithEmailAndPassword(
          auth,
          parsed.email,
          params.password ?? '',
        );
        targetUser = cred.user;
        username = parsed.username;
        await updateProfile(targetUser, {
          displayName: params.displayName,
        }).catch(() => {});
      }

      await joinFlatGroupInFirestore({
        user: targetUser,
        rawFlatId: params.flatId,
        rawInviteCode: params.inviteCode,
        displayName: params.displayName,
        username,
      });

      // Clear ?join=... query parameter from URL cleanly
      if (typeof window !== 'undefined' && window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      }

      setRevokedFlatId(undefined);
      setSessionRefreshNonce((n) => n + 1);
    } catch (err) {
      setAuthError(formatAuthErrorMessage(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCreateGroup = async (params: {
    flatName: string;
    flatId: string;
    displayName: string;
    identifier?: string;
    password?: string;
    includeSampleExpenses: boolean;
  }) => {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      let targetUser = auth.currentUser;
      let username = formatLoginNameFromEmail(targetUser?.email);

      if (!targetUser) {
        const parsed = loginIdentifierToAuthEmail(params.identifier ?? '');
        if (!parsed.ok) {
          setAuthError(parsed.error);
          return;
        }
        const cred = await createUserWithEmailAndPassword(
          auth,
          parsed.email,
          params.password ?? '',
        );
        targetUser = cred.user;
        username = parsed.username;
        await updateProfile(targetUser, {
          displayName: params.displayName,
        }).catch(() => {});
      }

      const seedSource = createInitialMessState(todayIso);
      const created = await createFlatGroupInFirestore({
        user: targetUser,
        rawFlatId: params.flatId,
        flatName: params.flatName,
        adminDisplayName: params.displayName,
        adminUsername: username,
        seedState: seedSource,
        includeSampleExpenses: params.includeSampleExpenses,
      });

      setWelcomeInviteBanner({
        flatId: created.flatId,
        inviteCode: created.inviteCode,
      });
      setRevokedFlatId(undefined);
      setSessionRefreshNonce((n) => n + 1);
    } catch (err) {
      setAuthError(formatAuthErrorMessage(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    setWelcomeInviteBanner(null);
    try {
      clearSensitiveLocalCaches();
      await signOut(auth);
    } catch (err) {
      reportSyncError(err, 'Unable to sign out right now.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleChangePassword = async (params: {
    currentPassword: string;
    newPassword: string;
  }): Promise<boolean> => {
    if (!user || !user.email) {
      setAuthError('Password change is only available for login-name/email accounts.');
      return false;
    }
    try {
      const cred = EmailAuthProvider.credential(user.email, params.currentPassword);
      await reauthenticateWithCredential(user, cred);
      await updatePassword(user, params.newPassword);
      return true;
    } catch (err) {
      setAuthError(formatAuthErrorMessage(err));
      return false;
    }
  };

  // --- Shared Flat Workspace Handlers ---

  const handleGoToLogExpense = () => {
    setActiveTab('expenses');
    setFocusFormSignal((n) => n + 1);
  };

  const handleSwapCook = async (date: string, flatmateId: string | null) => {
    if (!activeFlatId) return;
    const prev = stateRef.current;
    const nextOverrides = { ...prev.cookOverrides };
    if (flatmateId) {
      nextOverrides[date] = flatmateId;
    } else {
      delete nextOverrides[date];
    }
    setState({ ...prev, cookOverrides: nextOverrides });
    try {
      await updateWorkspaceInFirestore(activeFlatId, {
        cookOverrides: nextOverrides,
      });
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to save cook swap.');
    }
  };

  const handleToggleAttendance = async (
    dateIso: string,
    flatmateId: string,
    eating: boolean,
  ) => {
    if (!activeFlatId) return;
    const prev = stateRef.current;
    const prevMap = prev.mealAttendance ?? {};
    const nextDay = { ...(prevMap[dateIso] ?? {}), [flatmateId]: eating };
    const nextAttendance = { ...prevMap, [dateIso]: nextDay };
    setState({ ...prev, mealAttendance: nextAttendance });
    try {
      await updateWorkspaceInFirestore(activeFlatId, {
        mealAttendance: nextAttendance,
      });
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to update meal attendance.');
    }
  };

  const handleAddExpense = async (
    payload: Omit<Expense, 'id' | 'createdAt'>,
  ): Promise<boolean> => {
    if (!activeFlatId) return false;
    return runOfflineSafeWrite(
      () => addExpenseInFirestore(activeFlatId, actor, payload),
      'Failed to add expense.',
    );
  };

  const handleUpdateExpense = async (
    id: string,
    payload: Omit<Expense, 'id' | 'createdAt'>,
  ): Promise<boolean> => {
    if (!activeFlatId) return false;
    return runOfflineSafeWrite(
      () => updateExpenseInFirestore(activeFlatId, id, payload),
      'Failed to update expense.',
    );
  };

  const handleDeleteExpense = async (id: string): Promise<boolean> => {
    if (!activeFlatId) return false;
    return runOfflineSafeWrite(
      () => deleteExpenseInFirestore(activeFlatId, id),
      'Failed to delete expense.',
    );
  };

  const handleRecordSettlement = async (
    payload: Omit<
      SettlementPayment,
      'id' | 'createdAt' | 'createdByUid' | 'createdByName'
    >,
  ): Promise<boolean> => {
    if (!activeFlatId) return false;
    return runOfflineSafeWrite(
      () => addSettlementPaymentInFirestore(activeFlatId, actor, payload),
      'Failed to record settlement payment.',
    );
  };

  const handleDeleteSettlement = async (settlementId: string): Promise<void> => {
    if (!activeFlatId) return;
    await runOfflineSafeWrite(
      () => deleteSettlementPaymentInFirestore(activeFlatId, settlementId),
      'Failed to remove settlement payment.',
    );
  };

  const handleAddGroceryItem = async (payload: {
    name: string;
    quantity?: string;
    category: ExpenseCategory;
  }): Promise<boolean> => {
    if (!activeFlatId) return false;
    return runOfflineSafeWrite(
      () => addGroceryItemInFirestore(activeFlatId, actor, payload),
      'Failed to add grocery item.',
    );
  };

  const handleToggleGroceryItem = async (item: GroceryItem): Promise<void> => {
    if (!activeFlatId) return;
    await runOfflineSafeWrite(
      () =>
        toggleGroceryItemInFirestore(
          activeFlatId,
          item.id,
          !item.bought,
          !item.bought ? actor.displayName : null,
        ),
      'Failed to update grocery item.',
    );
  };

  const handleDeleteGroceryItem = async (itemId: string): Promise<void> => {
    if (!activeFlatId) return;
    await runOfflineSafeWrite(
      () => deleteGroceryItemInFirestore(activeFlatId, itemId),
      'Failed to remove grocery item.',
    );
  };

  const handleConvertBoughtToExpense = (boughtItems: GroceryItem[]) => {
    if (boughtItems.length === 0) return;
    const summary = boughtItems
      .map((item) => (item.quantity ? `${item.name} (${item.quantity})` : item.name))
      .join(', ')
      .slice(0, 195);
    const primaryCategory = boughtItems[0]?.category ?? 'Groceries';
    setExpensePrefill({
      id: Date.now(),
      description: summary,
      category: primaryCategory,
    });
    setActiveTab('expenses');
    setFocusFormSignal((n) => n + 1);
  };

  const handleSaveMenuAndSettings = async (patch: {
    flatName: string;
    currency: string;
    rotaStartDate: string;
    weeklyMenu: DayMenu[];
    flatmates: Flatmate[];
  }): Promise<boolean> => {
    if (!activeFlatId || !isAdmin) return false;
    const prev = stateRef.current;
    setState({ ...prev, ...patch });
    try {
      await updateWorkspaceInFirestore(activeFlatId, patch);
      return true;
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to save menu & rotation.');
      return false;
    }
  };

  const handleUploadDishPhoto = async (dayKey: DayKey, file: File) => {
    if (!activeFlatId || !isAdmin) {
      throw new Error('Only Flat Admin can update weekly menu dish photos.');
    }
    const prev = stateRef.current;
    const imageUrl = await uploadDishImageApi(dayKey, file);
    const nextMenu = prev.weeklyMenu.map((day) =>
      day.day === dayKey ? { ...day, imageUrl } : day,
    );
    setState({ ...prev, weeklyMenu: nextMenu });
    try {
      await updateWorkspaceInFirestore(activeFlatId, { weeklyMenu: nextMenu });
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to save uploaded photo.');
      throw err;
    }
  };

  const handleResetDishPhoto = async (dayKey: DayKey) => {
    if (!activeFlatId || !isAdmin) return;
    const prev = stateRef.current;
    const nextMenu = prev.weeklyMenu.map((day) =>
      day.day === dayKey ? { ...day, imageUrl: DEFAULT_DAY_IMAGE[dayKey] } : day,
    );
    setState({ ...prev, weeklyMenu: nextMenu });
    try {
      await updateWorkspaceInFirestore(activeFlatId, { weeklyMenu: nextMenu });
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to reset dish photo.');
    }
  };

  const handleSaveDishMethod = async (
    dayKey: DayKey,
    method: DishCookingMethod,
  ) => {
    if (!activeFlatId || !isAdmin) {
      throw new Error('Only Flat Admin can edit saved dish recipes.');
    }
    const prev = stateRef.current;
    const nextMenu = prev.weeklyMenu.map((day) =>
      day.day === dayKey ? { ...day, method } : day,
    );
    setState({ ...prev, weeklyMenu: nextMenu });
    try {
      await updateWorkspaceInFirestore(activeFlatId, { weeklyMenu: nextMenu });
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to save cooking method.');
      throw err;
    }
  };

  const handleUpdateBudgetLimit = async (
    monthlyBudgetLimit: number,
  ): Promise<boolean> => {
    if (!activeFlatId || !isAdmin) return false;
    const prev = stateRef.current;
    setState({ ...prev, monthlyBudgetLimit });
    try {
      await updateWorkspaceInFirestore(activeFlatId, { monthlyBudgetLimit });
      return true;
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to update monthly budget limit.');
      return false;
    }
  };

  const handleUpdateReminderConfig = async (
    reminderConfig: ReminderConfig,
  ): Promise<boolean> => {
    if (!activeFlatId || !isAdmin) {
      setAuthError('Only Flat Admin can change reminder settings.');
      return false;
    }
    const prev = stateRef.current;
    setState({ ...prev, reminderConfig });
    try {
      await updateWorkspaceInFirestore(activeFlatId, { reminderConfig });
      return true;
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to save reminder schedule.');
      return false;
    }
  };

  const handleMergeReminderLogs = (reminderLogs: ReminderLogEntry[]) => {
    setState((curr) => ({ ...curr, reminderLogs }));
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
    } catch {
      // Static GitHub Pages uses optimistic local log cleanly
    }
  };

  const handleResetToSample = async () => {
    if (!activeFlatId || !isAdmin) return;
    try {
      const fresh = await resetMessStateApi();
      await resetWorkspaceInFirestore(activeFlatId, actor, fresh);
    } catch (err) {
      reportSyncError(err, 'Failed to reset sample data.');
    }
  };

  const handleImportWorkspace = async (
    imported: MessState,
  ): Promise<boolean> => {
    if (!activeFlatId || !isAdmin) return false;
    const prev = stateRef.current;
    setState(imported);
    try {
      await resetWorkspaceInFirestore(activeFlatId, actor, imported);
      return true;
    } catch (err) {
      setState(prev);
      reportSyncError(err, 'Failed to restore workspace backup.');
      return false;
    }
  };

  const handleUpdateMyProfile = async (patch: {
    displayName?: string;
    flatmateId?: string | null;
  }): Promise<boolean> => {
    if (!activeFlatId || !user) return false;
    try {
      await updateGroupMemberInFirestore(activeFlatId, user.uid, patch);
      if (patch.displayName) {
        await updateProfile(user, { displayName: patch.displayName }).catch(() => {});
      }
      return true;
    } catch (err) {
      reportSyncError(err, 'Failed to update your profile.');
      return false;
    }
  };

  const handleUpdateMember = async (
    memberUid: string,
    patch: Partial<{
      role: GroupRole;
      status: MemberStatus;
      flatmateId: string | null;
    }>,
  ): Promise<boolean> => {
    if (!activeFlatId || !isAdmin) return false;
    try {
      await updateGroupMemberInFirestore(activeFlatId, memberUid, patch);
      return true;
    } catch (err) {
      reportSyncError(err, 'Failed to update member permissions.');
      return false;
    }
  };

  const handleRemoveMember = async (memberUid: string): Promise<boolean> => {
    if (!activeFlatId || !isAdmin) return false;
    try {
      await removeGroupMemberInFirestore(activeFlatId, memberUid);
      return true;
    } catch (err) {
      reportSyncError(err, 'Failed to remove member.');
      return false;
    }
  };

  const handleUpdateInviteConfig = async (config: {
    inviteCode: string;
    allowJoin: boolean;
  }): Promise<boolean> => {
    if (!activeFlatId || !user || !isAdmin) return false;
    try {
      await updateInviteConfigInFirestore(activeFlatId, user.uid, config);
      return true;
    } catch (err) {
      reportSyncError(err, 'Failed to update group invite settings.');
      return false;
    }
  };

  const handleProvisionMember = async (params: {
    displayName: string;
    identifier: string;
    password: string;
    flatmateId?: string | null;
    role: GroupRole;
  }): Promise<
    { ok: true; username: string; displayName: string } | { ok: false; error: string }
  > => {
    if (!activeFlatId || !isAdmin) {
      return { ok: false, error: 'Only Flat Admin can create member accounts.' };
    }
    try {
      const created = await provisionGroupMemberAccount({
        flatId: activeFlatId,
        ...params,
      });
      return {
        ok: true,
        username: created.username,
        displayName: created.displayName,
      };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to create member login right now.',
      };
    }
  };

  const handleAppendChatMessages = async (
    userMsg: Omit<ChatMessageItem, 'id' | 'createdAt'>,
    modelMsg: Omit<ChatMessageItem, 'id' | 'createdAt'>,
  ) => {
    if (!activeFlatId) return;
    await addChatMessageInFirestore(activeFlatId, actor, userMsg);
    await addChatMessageInFirestore(activeFlatId, actor, modelMsg);
  };

  const handleClearChatMessages = async () => {
    if (!activeFlatId || !user) return;
    try {
      await clearChatMessagesInFirestore(activeFlatId, {
        uid: user.uid,
        isAdmin,
      });
    } catch (err) {
      reportSyncError(err, 'Failed to clear chat messages.');
    }
  };

  // --- GATE 1: Loading session ---
  if (!authReady || (user && groupLoading && !activeFlatId)) {
    return (
      <div className="min-h-screen bg-[#FBF6EB] text-stone-800 flex items-center justify-center px-4">
        <div className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl px-6 py-5 shadow-xs flex items-center gap-3 text-sm">
          <ShieldCheck
            className="w-5 h-5 text-[#1B4D3E] animate-pulse"
            aria-hidden="true"
          />
          <span>Verifying group member session...</span>
        </div>
      </div>
    );
  }

  // --- GATE 1B: Offline on first load before cache is hydrated ---
  if (user && sessionOfflineError && !activeFlatId) {
    return (
      <div className="min-h-screen bg-[#FBF6EB] text-stone-900 flex items-center justify-center px-4">
        <div className="w-full max-w-md bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl p-6 shadow-xs space-y-4">
          <div className="flex items-start gap-3">
            <WifiOff className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h1 className="text-base font-semibold text-stone-900">
                Waiting for internet connection
              </h1>
              <p className="text-xs text-stone-600 leading-relaxed">
                {sessionOfflineError}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSessionRefreshNonce((n) => n + 1)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#1B4D3E] text-white text-xs font-semibold hover:bg-[#143B2F] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Retry Connection</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-700 text-xs font-medium hover:bg-[#F5EFE1] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- GATE 2: Mandatory Member Login / Group Onboarding ---
  if (!user || !activeFlatId || !currentMember || currentMember.status !== 'active') {
    return (
      <MotionConfig reducedMotion="user">
        <LoginView
          stage={user ? 'needsGroup' : 'signedOut'}
          signedInLabel={
            user
              ? `${user.displayName || formatLoginNameFromEmail(user.email)} (@${formatLoginNameFromEmail(user.email)})`
              : undefined
          }
          revokedFlatId={revokedFlatId}
          busy={authBusy}
          error={authError}
          notice={authNotice}
          onClearError={() => {
            setAuthError('');
            setAuthNotice('');
          }}
          onSignInWithPassword={handleSignInWithPassword}
          onSignInWithGoogle={handleSignInWithGoogle}
          onSendPasswordReset={handleSendPasswordReset}
          onJoinGroup={handleJoinGroup}
          onCreateGroup={handleCreateGroup}
          onSignOut={user ? handleSignOut : undefined}
        />
      </MotionConfig>
    );
  }

  // --- AUTHENTICATED SHARED FLAT WORKSPACE ---
  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#FBF6EB] text-stone-900 flex flex-col">
        {/* Strict 3-Zone Top Bar */}
        <header className="bg-[#FFFDF9]/95 backdrop-blur-xs border-b border-[#E7DEC9] sticky top-0 z-30">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-3 sm:gap-8">
            <button
              type="button"
              onClick={() => setActiveTab('today')}
              className="font-display text-lg font-bold tracking-tight text-stone-900 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B4D3E]"
            >
              {state.flatName || 'Flat Mess'}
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

            <div className="shrink-0 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('group')}
                title={`Signed in as ${currentMember.displayName} (@${currentMember.username}) · ${isAdmin ? 'Admin' : 'Member'} · Sync: ${syncStatus}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-700 text-xs font-medium hover:bg-[#F5EFE1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    syncStatus === 'live'
                      ? 'bg-[#1B4D3E]'
                      : syncStatus === 'syncing'
                        ? 'bg-amber-500 animate-pulse'
                        : 'bg-stone-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="max-w-[96px] truncate">
                  {currentMember.displayName.split(' ')[0]}
                </span>
                {isAdmin ? (
                  <span className="hidden sm:inline px-1.5 py-0.5 rounded bg-[#1B4D3E]/10 text-[#1B4D3E] text-[10px] font-semibold">
                    Admin
                  </span>
                ) : null}
              </button>

              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleSignOut()}
                title="Sign out"
                aria-label="Sign out"
                className="p-2 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-600 hover:text-stone-900 hover:bg-[#F5EFE1] transition-colors cursor-pointer disabled:opacity-50"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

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

          {/* Mobile navigation row */}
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
          {firebaseConfigStatus.isDemoProject ? (
            <div
              role="status"
              className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-2.5 flex items-center gap-2.5 text-xs text-amber-950"
            >
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
              <span>
                <strong>Demo Firebase Mode (Not Production):</strong> Connected to{' '}
                <code className="font-mono">{firebaseConfigStatus.config.projectId}</code>.
                Switch to your own Firebase project before sharing with your flat (see{' '}
                <code className="font-mono">DEPLOYMENT.md</code>).
              </span>
            </div>
          ) : null}

          {syncStatus === 'offline' ? (
            <div
              role="status"
              className="bg-[#FFFDF9] border border-amber-300/80 rounded-xl px-4 py-2.5 flex items-center gap-2.5 text-xs text-stone-800 shadow-xs"
            >
              <WifiOff className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
              <span>
                Offline mode — viewing cached flat data. Any new expenses or attendance changes will sync automatically once reconnected.
              </span>
            </div>
          ) : null}

          {updateAvailable ? (
            <div
              role="status"
              className="bg-[#FFFDF9] border border-[#1B4D3E]/30 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-stone-800 shadow-xs"
            >
              <span>A newer version of Flat Mess is available.</span>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1B4D3E] text-white font-medium hover:bg-[#143B2F] cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Update now</span>
              </button>
            </div>
          ) : null}

          {welcomeInviteBanner ? (
            <div
              role="status"
              className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#1B4D3E]"
            >
              <div>
                <strong>Flat group created!</strong> Share Group ID{' '}
                <code className="font-mono font-bold">{welcomeInviteBanner.flatId}</code>{' '}
                and Invite Passcode{' '}
                <code className="font-mono font-bold">
                  {welcomeInviteBanner.inviteCode}
                </code>{' '}
                with your roommates so they can create their own logins.
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('group');
                    setWelcomeInviteBanner(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#1B4D3E] text-white font-semibold hover:bg-[#143B2F] cursor-pointer"
                >
                  Open Invite Controls
                </button>
                <button
                  type="button"
                  onClick={() => setWelcomeInviteBanner(null)}
                  aria-label="Dismiss welcome notice"
                  className="p-1 rounded hover:bg-emerald-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}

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
                isAdmin={isAdmin}
                currentMember={currentMember}
                onToggleAttendance={handleToggleAttendance}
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
                currentUid={user.uid}
                currentRole={isAdmin ? 'admin' : 'member'}
                activeFlatmateId={currentMember.flatmateId ?? null}
                prefillDraft={expensePrefill}
                onAddExpense={handleAddExpense}
                onUpdateExpense={handleUpdateExpense}
                onDeleteExpense={handleDeleteExpense}
              />
            ) : null}

            {activeTab === 'menu' ? (
              <MenuRotaView
                state={state}
                isAdmin={isAdmin}
                onSaveMenuAndSettings={handleSaveMenuAndSettings}
                onResetToSample={handleResetToSample}
                onImportWorkspace={handleImportWorkspace}
                onUploadDishPhoto={handleUploadDishPhoto}
                onResetDishPhoto={handleResetDishPhoto}
                onOpenMethod={(dayKey) => setMethodModalTarget({ dayKey })}
              />
            ) : null}

            {activeTab === 'month' ? (
              <MonthSummaryView
                state={state}
                todayIso={todayIso}
                currentUid={user.uid}
                currentRole={isAdmin ? 'admin' : 'member'}
                onLogFirstExpense={handleGoToLogExpense}
                onUpdateBudgetLimit={handleUpdateBudgetLimit}
                onRecordSettlement={handleRecordSettlement}
                onDeleteSettlement={handleDeleteSettlement}
              />
            ) : null}

            {activeTab === 'reminders' ? (
              <RemindersView
                state={state}
                todayIso={todayIso}
                isAdmin={isAdmin}
                onUpdateReminderConfig={handleUpdateReminderConfig}
                onLogReminder={handleLogReminder}
                onMergeReminderLogs={handleMergeReminderLogs}
              />
            ) : null}

            {activeTab === 'group' ? (
              <GroupSecurityView
                flatId={activeFlatId}
                ownerUid={ownerUid}
                state={state}
                currentMember={currentMember}
                members={members}
                inviteConfig={inviteConfig}
                syncStatus={syncStatus}
                canChangePassword={canChangePassword}
                onUpdateMyProfile={handleUpdateMyProfile}
                onChangePassword={handleChangePassword}
                onUpdateMember={handleUpdateMember}
                onRemoveMember={handleRemoveMember}
                onUpdateInviteConfig={handleUpdateInviteConfig}
                onProvisionMember={handleProvisionMember}
                onAddGroceryItem={handleAddGroceryItem}
                onToggleGroceryItem={handleToggleGroceryItem}
                onDeleteGroceryItem={handleDeleteGroceryItem}
                onConvertBoughtToExpense={handleConvertBoughtToExpense}
                onSignOut={handleSignOut}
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
          canEdit={isAdmin}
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
