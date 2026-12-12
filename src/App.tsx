import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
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
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  UtensilsCrossed,
  WifiOff,
  X,
} from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import type { ExpensePrefillDraft } from './components/ExpensesView';
import { LoginView } from './components/LoginView';
import { ThemeSwitcher } from './components/ThemeSwitcher';
import { TodayView } from './components/TodayView';

// Lazy-load secondary tabs & modals so initial boot and login stay ultra-lightweight
const loadExpensesView = () => import('./components/ExpensesView');
const loadMenuRotaView = () => import('./components/MenuRotaView');
const loadMonthSummaryView = () => import('./components/MonthSummaryView');
const loadRemindersView = () => import('./components/RemindersView');
const loadGroupSecurityView = () => import('./components/GroupSecurityView');
const loadAdminPanelView = () => import('./components/AdminPanelView');
const loadDishMethodModal = () => import('./components/DishMethodModal');
const loadMessAssistantDrawer = () => import('./components/MessAssistantDrawer');

const ExpensesView = lazy(() =>
  loadExpensesView().then((m) => ({ default: m.ExpensesView })),
);
const MenuRotaView = lazy(() =>
  loadMenuRotaView().then((m) => ({ default: m.MenuRotaView })),
);
const MonthSummaryView = lazy(() =>
  loadMonthSummaryView().then((m) => ({ default: m.MonthSummaryView })),
);
const RemindersView = lazy(() =>
  loadRemindersView().then((m) => ({ default: m.RemindersView })),
);
const GroupSecurityView = lazy(() =>
  loadGroupSecurityView().then((m) => ({ default: m.GroupSecurityView })),
);
const AdminPanelView = lazy(() =>
  loadAdminPanelView().then((m) => ({ default: m.AdminPanelView })),
);
const DishMethodModal = lazy(() =>
  loadDishMethodModal().then((m) => ({ default: m.DishMethodModal })),
);
const MessAssistantDrawer = lazy(() =>
  loadMessAssistantDrawer().then((m) => ({ default: m.MessAssistantDrawer })),
);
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
import { formatCurrency } from './lib/expenses';
import type { WorkspaceSyncStatus } from './lib/firestoreSync';
import {
  formatLoginNameFromEmail,
  loginIdentifierToAuthEmail,
} from './lib/groupAuth';
import { createInitialMessState } from './lib/seed';
import {
  applyThemeToDocument,
  loadSavedTheme,
  saveAndApplyTheme,
  type AppTheme,
} from './lib/theme';
import { TRACKED_TAB_LABELS } from './lib/tracker';
import type {
  ActivityLogEntry,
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
  MemberAnalyticsRecord,
  MemberStatus,
  MessState,
  ReminderConfig,
  ReminderLogEntry,
  SettlementPayment,
  TrackedTabKey,
} from './lib/types';

type ActiveTab = TrackedTabKey;

const BASE_NAV_ITEMS: { id: ActiveTab; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'menu', label: 'Menu & Rota' },
  { id: 'month', label: 'Month' },
  { id: 'reminders', label: 'Reminders' },
  { id: 'group', label: 'Group' },
];

const ADMIN_UNLOCK_DURATION_MS = 15 * 60_000;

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

// Overlap the database download with authentication. This hint contains no account data.
const WORKSPACE_HINT = 'gkm-workspace-used';
function warmWorkspace() {
  void import('./lib/firestoreSync').catch(() => {
    // The session loader handles a failed download and offers a retry.
  });
}

try {
  if (localStorage.getItem(WORKSPACE_HINT)) warmWorkspace();
} catch {
  // Private browsing may restrict storage.
}

export default function App() {
  const [todayIso, setTodayIso] = useState(() => getTodayIso());
  const [theme, setTheme] = useState<AppTheme>(() => loadSavedTheme());
  const [activeTab, setActiveTab] = useState<ActiveTab>('today');
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeTab]);

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const handleChangeTheme = useCallback((next: AppTheme) => {
    setTheme(next);
    saveAndApplyTheme(next);
  }, []);
  const [state, setState] = useState<MessState>(() =>
    createCleanEmptyState(getTodayIso()),
  );
  const stateRef = useRef<MessState>(state);
  stateRef.current = state;

  const [focusFormSignal, setFocusFormSignal] = useState(0);
  const [expensePrefill, setExpensePrefill] =
    useState<ExpensePrefillDraft | null>(null);

  // Auth & Group session state
  const [workspace, setWorkspace] = useState<typeof import('./lib/firestoreSync') | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [groupLoading, setGroupLoading] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [activeFlatId, setActiveFlatId] = useState<string | null>(null);
  const [ownerUid, setOwnerUid] = useState<string | null>(null);
  const [currentMember, setCurrentMember] = useState<GroupMember | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>([]);
  const [memberAnalytics, setMemberAnalytics] = useState<MemberAnalyticsRecord[]>(
    [],
  );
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

  const [adminUnlockedUntil, setAdminUnlockedUntil] = useState<number>(0);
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

  // Strictly single-admin model: ONLY the single flat owner holds Admin privileges.
  const isAdmin = useMemo(
    () => Boolean(user && ownerUid && user.uid === ownerUid),
    [user, ownerUid],
  );

  const navItems = useMemo(
    () =>
      isAdmin
        ? [...BASE_NAV_ITEMS, { id: 'admin' as ActiveTab, label: 'Admin' }]
        : BASE_NAV_ITEMS,
    [isAdmin],
  );

  const isAdminPanelUnlocked =
    isAdmin && adminUnlockedUntil > Date.now();

  // Auto-lock Admin Panel after timeout and guard non-admins out of 'admin' tab
  useEffect(() => {
    if (!isAdmin && activeTab === 'admin') {
      setActiveTab('today');
    }
  }, [isAdmin, activeTab]);

  useEffect(() => {
    if (!adminUnlockedUntil) return;
    const remaining = adminUnlockedUntil - Date.now();
    if (remaining <= 0) {
      setAdminUnlockedUntil(0);
      return;
    }
    const timer = window.setTimeout(() => {
      setAdminUnlockedUntil(0);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [adminUnlockedUntil]);

  // Desktop keyboard shortcuts: Alt+1..7 switches main tabs when logged in
  useEffect(() => {
    const handleTabShortcut = (e: KeyboardEvent) => {
      if (!activeFlatId || !e.altKey || e.ctrlKey || e.metaKey) return;
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < navItems.length) {
        e.preventDefault();
        setActiveTab(navItems[idx].id);
      }
    };
    window.addEventListener('keydown', handleTabShortcut);
    return () => window.removeEventListener('keydown', handleTabShortcut);
  }, [activeFlatId, navItems]);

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
      try {
        if (nextUser) localStorage.setItem(WORKSPACE_HINT, '1');
        else localStorage.removeItem(WORKSPACE_HINT);
      } catch {
        // The hint is optional.
      }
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
        setAdminUnlockedUntil(0);
        setState(createCleanEmptyState(getTodayIso()));
        setGroupLoading(false);
        clearSensitiveLocalCaches();
      }
    });
    return () => unsubAuth();
  }, []);

  // Resolve user's active flat membership and subscribe to live Firestore updates
  // Keyed on user?.uid so background Firebase token refreshes never restart listeners
  const userRef = useRef<User | null>(user);
  userRef.current = user;
  const userUid = user?.uid ?? null;

  useEffect(() => {
    const activeUser = userRef.current;
    if (!userUid || !activeUser) return;

    let cancelled = false;
    let unsubWorkspace: (() => void) | null = null;

    const loadSession = async () => {
      setGroupLoading(true);
      setSessionOfflineError(null);
      try {
        const sync = await import('./lib/firestoreSync').catch(() => null);
        if (!sync) {
          if (!cancelled) {
            setSessionOfflineError('Could not download the workspace. Check your connection and retry.');
            setGroupLoading(false);
          }
          return;
        }
        if (cancelled) return;
        const resolution = await sync.resolveUserFlatSession(activeUser);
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

        // Hydrate initial workspace immediately on frame 1 from flatSnap (cache or parallel fetch)
        if (resolution.initialWorkspacePatch) {
          setState((prev) => ({
            ...prev,
            ...resolution.initialWorkspacePatch,
          }));
        }

        setRevokedFlatId(undefined);
        setWorkspace(sync);
        setActiveFlatId(resolvedFlatId);
        setOwnerUid(resolution.ownerUid);
        setCurrentMember(resolvedMember);
        setGroupLoading(false);

        const fallbackSeed = createCleanEmptyState(getTodayIso());

        unsubWorkspace = sync.subscribeFlatWorkspace({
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
            const me = nextMembers.find((m) => m.uid === userUid);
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
  }, [userUid, sessionRefreshNonce]);

  // Subscribe to admin data only while the admin panel is visible.
  useEffect(() => {
    if (!workspace || !activeFlatId || !isAdmin || activeTab !== 'admin') {
      setInviteConfig(null);
      setActivityLogs([]);
      setMemberAnalytics([]);
      return;
    }
    const unsubInvite = workspace.subscribeFlatInviteConfig(activeFlatId, setInviteConfig);
    const unsubTracker = workspace.subscribeFlatAdminTracker({
      flatId: activeFlatId,
      onActivityLogsUpdate: setActivityLogs,
      onAnalyticsUpdate: setMemberAnalytics,
    });
    return () => {
      unsubInvite();
      unsubTracker();
    };
  }, [workspace, activeFlatId, isAdmin, activeTab]);

  // Real Access Tracker: updates member's Last Seen & logs one real login event per browser session
  useEffect(() => {
    if (!workspace || !activeFlatId || !user || !currentMember || currentMember.status !== 'active') {
      return;
    }
    void workspace.touchMemberPresenceInFirestore(activeFlatId, user.uid);
    const sessionKey = `gkm-access-logged:${activeFlatId}:${user.uid}`;
    let alreadyLogged = false;
    try {
      alreadyLogged = window.sessionStorage.getItem(sessionKey) === '1';
      if (!alreadyLogged) {
        window.sessionStorage.setItem(sessionKey, '1');
      }
    } catch {
      alreadyLogged = false;
    }
    if (!alreadyLogged) {
      const loginActor = {
        uid: user.uid,
        displayName: currentMember.displayName,
        username: currentMember.username,
      };
      void workspace.trackMemberLoginInFirestore(activeFlatId, loginActor);
      void workspace.recordActivityLogInFirestore(activeFlatId, loginActor, {
        action: 'login',
        summary: `${currentMember.displayName} signed in`,
        detail: `@${currentMember.username} opened workspace`,
      });
    }
  }, [workspace, activeFlatId, user, currentMember?.uid, currentMember?.status]);

  const actor = useMemo(
    () => ({
      uid: user?.uid ?? '',
      displayName:
        currentMember?.displayName ||
        user?.displayName ||
        formatLoginNameFromEmail(user?.email),
      username: currentMember?.username,
    }),
    [user, currentMember],
  );
  const actorRef = useRef(actor);
  actorRef.current = actor;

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
      warmWorkspace();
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
      warmWorkspace();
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
    existingAccount?: boolean;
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
        const authenticate = params.existingAccount ? signInWithEmailAndPassword : createUserWithEmailAndPassword;
        const cred = await authenticate(
          auth,
          parsed.email,
          params.password ?? '',
        );
        targetUser = cred.user;
        username = parsed.username;
        if (!params.existingAccount) {
          await updateProfile(targetUser, { displayName: params.displayName }).catch(() => {});
        }
      }

      const { joinFlatGroupInFirestore } = await import('./lib/firestoreSync');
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
      setAuthError(err && typeof err === 'object' && 'code' in err && err.code === 'auth/email-already-in-use'
        ? 'That login is already registered. If it is yours, select “I already have a login” and enter your existing password. Otherwise choose a different username.'
        : formatAuthErrorMessage(err));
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
      const { createFlatGroupInFirestore } = await import('./lib/firestoreSync');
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
    setAdminUnlockedUntil(0);
    setActivityLogs([]);
    setMemberAnalytics([]);
    try {
      try {
        if (activeFlatId && user) {
          window.sessionStorage.removeItem(
            `gkm-access-logged:${activeFlatId}:${user.uid}`,
          );
        }
      } catch {
        // ignore storage errors
      }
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

  const navigateToTab = useCallback(
    (nextTab: ActiveTab) => {
      setActiveTab(nextTab);
      const currentActor = actorRef.current;
      if (!workspace || !activeFlatId || !currentActor.uid) {
        return;
      }
      void workspace.trackMemberTabClickInFirestore(activeFlatId, currentActor, nextTab);
      void workspace.recordActivityLogInFirestore(activeFlatId, currentActor, {
        action: 'tab_click',
        summary: `Opened ${TRACKED_TAB_LABELS[nextTab]} tab`,
      });
    },
    [workspace, activeFlatId],
  );

  // --- GATE 1: Loading session (smooth responsive skeleton) ---
  if (!authReady || (user && groupLoading && !activeFlatId)) {
    return (
      <div className="min-h-screen text-stone-800 flex flex-col">
        <div className="h-15 border-b border-[#E6DCC6] bg-[#FFFDF9]/85 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-full flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl fm-btn-primary inline-flex items-center justify-center">
                <UtensilsCrossed className="w-4 h-4 text-white" aria-hidden="true" />
              </span>
              <span className="font-display text-lg font-bold text-stone-900">
                Ghareeb Khana Mess
              </span>
            </div>
            <div className="inline-flex items-center gap-2 text-xs font-medium text-stone-500">
              <ShieldCheck
                className="w-4 h-4 text-[#1B4D3E] animate-pulse"
                aria-hidden="true"
              />
              <span>Loading...</span>
            </div>
          </div>
        </div>
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6 animate-pulse">
          <div className="h-12 fm-card" />
          <div className="h-72 fm-card" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="h-44 fm-card" />
            <div className="h-44 fm-card" />
          </div>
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
  if (!workspace || !user || !activeFlatId || !currentMember || currentMember.status !== 'active') {
    return (
      <MotionConfig reducedMotion="user">
        <LoginView
          stage={user ? 'needsGroup' : 'signedOut'}
          theme={theme}
          onChangeTheme={handleChangeTheme}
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

  const handleGoToLogExpense = () => {
    navigateToTab('expenses');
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
    const ok = await runOfflineSafeWrite(
      () => workspace.updateWorkspaceInFirestore(activeFlatId, { cookOverrides: nextOverrides }),
      'Failed to save cook swap.',
    );
    if (!ok) {
      setState(prev);
      return;
    }
    const targetName = flatmateId
      ? stateRef.current.flatmates.find((f) => f.id === flatmateId)?.name ?? 'Flatmate'
      : null;
    void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
      action: 'cook_swap',
      summary: targetName
        ? `Swapped cook for ${date} to ${targetName}`
        : `Reset cook override for ${date}`,
    });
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
    const ok = await runOfflineSafeWrite(
      () => workspace.updateWorkspaceInFirestore(activeFlatId, { mealAttendance: nextAttendance }),
      'Failed to update meal attendance.',
    );
    if (!ok) {
      setState(prev);
      return;
    }
    const memberName =
      stateRef.current.flatmates.find((f) => f.id === flatmateId)?.name ?? 'Member';
    void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
      action: 'attendance_toggle',
      summary: `Marked ${memberName} as ${eating ? 'Eating' : 'Out'}`,
      detail: `Meal attendance for ${dateIso}`,
    });
  };

  const handleAddExpense = async (
    payload: Omit<Expense, 'id' | 'createdAt'>,
  ): Promise<boolean> => {
    if (!activeFlatId) return false;
    const ok = await runOfflineSafeWrite(
      () => workspace.addExpenseInFirestore(activeFlatId, actor, payload),
      'Failed to add expense.',
    );
    if (ok) {
      const curr = stateRef.current.currency;
      const payerName =
        stateRef.current.flatmates.find((f) => f.id === payload.paidById)?.name ??
        'Flatmate';
      void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
        action: 'expense_add',
        summary: `Added ${payload.description} (${formatCurrency(payload.amount, curr)})`,
        detail: `Paid by ${payerName} · ${payload.category} · Split among ${payload.splitBetweenIds.length}`,
      });
    }
    return ok;
  };

  const handleUpdateExpense = async (
    id: string,
    payload: Omit<Expense, 'id' | 'createdAt'>,
  ): Promise<boolean> => {
    if (!activeFlatId) return false;
    const prevExp = stateRef.current.expenses.find((e) => e.id === id);
    const ok = await runOfflineSafeWrite(
      () => workspace.updateExpenseInFirestore(activeFlatId, id, payload, actor.displayName),
      'Failed to update expense.',
    );
    if (ok) {
      const curr = stateRef.current.currency;
      const priceNote =
        prevExp && prevExp.amount !== payload.amount
          ? `Price updated: ${formatCurrency(prevExp.amount, curr)} → ${formatCurrency(payload.amount, curr)}`
          : `Amount: ${formatCurrency(payload.amount, curr)} · ${payload.category}`;
      void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
        action: 'expense_edit',
        summary: `Updated ${payload.description}`,
        detail: priceNote,
      });
    }
    return ok;
  };

  const handleDeleteExpense = async (id: string): Promise<boolean> => {
    if (!activeFlatId) return false;
    const prevExp = stateRef.current.expenses.find((e) => e.id === id);
    const ok = await runOfflineSafeWrite(
      () => workspace.deleteExpenseInFirestore(activeFlatId, id),
      'Failed to delete expense.',
    );
    if (ok && prevExp) {
      const curr = stateRef.current.currency;
      void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
        action: 'expense_delete',
        summary: `Deleted ${prevExp.description} (${formatCurrency(prevExp.amount, curr)})`,
        detail: `Category: ${prevExp.category}`,
      });
    }
    return ok;
  };

  const handleRecordSettlement = async (
    payload: Omit<
      SettlementPayment,
      'id' | 'createdAt' | 'createdByUid' | 'createdByName'
    >,
  ): Promise<boolean> => {
    if (!activeFlatId) return false;
    const ok = await runOfflineSafeWrite(
      () => workspace.addSettlementPaymentInFirestore(activeFlatId, actor, payload),
      'Failed to record settlement payment.',
    );
    if (ok) {
      const curr = stateRef.current.currency;
      const fromName =
        stateRef.current.flatmates.find((f) => f.id === payload.fromId)?.name ??
        'Member';
      const toName =
        stateRef.current.flatmates.find((f) => f.id === payload.toId)?.name ??
        'Member';
      void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
        action: 'settlement_paid',
        summary: `Marked paid: ${fromName} → ${toName} (${formatCurrency(payload.amount, curr)})`,
        detail: `Method: ${payload.method}${payload.note ? ` · ${payload.note}` : ''}`,
      });
    }
    return ok;
  };

  const handleDeleteSettlement = async (settlementId: string): Promise<void> => {
    if (!activeFlatId) return;
    const prevPay = (stateRef.current.settlementPayments ?? []).find(
      (p) => p.id === settlementId,
    );
    const ok = await runOfflineSafeWrite(
      () => workspace.deleteSettlementPaymentInFirestore(activeFlatId, settlementId),
      'Failed to remove settlement payment.',
    );
    if (ok && prevPay) {
      const curr = stateRef.current.currency;
      void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
        action: 'settlement_delete',
        summary: `Removed payment record (${formatCurrency(prevPay.amount, curr)})`,
        detail: `Month ${prevPay.monthKey}`,
      });
    }
  };

  const handleAddGroceryItem = async (payload: {
    name: string;
    quantity?: string;
    category: ExpenseCategory;
  }): Promise<boolean> => {
    if (!activeFlatId) return false;
    const ok = await runOfflineSafeWrite(
      () => workspace.addGroceryItemInFirestore(activeFlatId, actor, payload),
      'Failed to add grocery item.',
    );
    if (ok) {
      void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
        action: 'grocery_action',
        summary: `Added to shopping list: ${payload.name}`,
        detail: payload.quantity
          ? `${payload.quantity} · ${payload.category}`
          : payload.category,
      });
    }
    return ok;
  };

  const handleToggleGroceryItem = async (item: GroceryItem): Promise<void> => {
    if (!activeFlatId) return;
    const nextBought = !item.bought;
    const ok = await runOfflineSafeWrite(
      () =>
        workspace.toggleGroceryItemInFirestore(
          activeFlatId,
          item.id,
          nextBought,
          nextBought ? actor.displayName : null,
        ),
      'Failed to update grocery item.',
    );
    if (ok) {
      void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
        action: 'grocery_action',
        summary: `${nextBought ? 'Bought' : 'Unchecked'} grocery: ${item.name}`,
      });
    }
  };

  const handleDeleteGroceryItem = async (itemId: string): Promise<void> => {
    if (!activeFlatId) return;
    const prevItem = (stateRef.current.groceryItems ?? []).find(
      (g) => g.id === itemId,
    );
    const ok = await runOfflineSafeWrite(
      () => workspace.deleteGroceryItemInFirestore(activeFlatId, itemId),
      'Failed to remove grocery item.',
    );
    if (ok && prevItem) {
      void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
        action: 'grocery_action',
        summary: `Removed from shopping list: ${prevItem.name}`,
      });
    }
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
    navigateToTab('expenses');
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
    const ok = await runOfflineSafeWrite(
      () => workspace.updateWorkspaceInFirestore(activeFlatId, patch),
      'Failed to save menu & rotation.',
    );
    if (!ok) {
      setState(prev);
      return false;
    }
    void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
      action: 'settings_update',
      summary: `Updated flat menu, rota & settings`,
      detail: `Flat: ${patch.flatName} · ${patch.flatmates.length} flatmates`,
    });
    return true;
  };

  const handleRenameFlat = async (nextFlatName: string): Promise<boolean> => {
    if (!activeFlatId || !isAdmin) return false;
    const cleanName = nextFlatName.trim().slice(0, 80);
    if (cleanName.length < 2) return false;
    const prev = stateRef.current;
    setState({ ...prev, flatName: cleanName });
    const ok = await runOfflineSafeWrite(
      () => workspace.updateWorkspaceInFirestore(activeFlatId, { flatName: cleanName }),
      'Failed to update flat name.',
    );
    if (!ok) {
      setState(prev);
      return false;
    }
    void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
      action: 'settings_update',
      summary: `Renamed flat: ${prev.flatName} → ${cleanName}`,
      detail: 'All existing expenses, members, and settlements preserved',
    });
    return true;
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
      await workspace.updateWorkspaceInFirestore(activeFlatId, { weeklyMenu: nextMenu });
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
      await workspace.updateWorkspaceInFirestore(activeFlatId, { weeklyMenu: nextMenu });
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
      await workspace.updateWorkspaceInFirestore(activeFlatId, { weeklyMenu: nextMenu });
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
    const ok = await runOfflineSafeWrite(
      () => workspace.updateWorkspaceInFirestore(activeFlatId, { monthlyBudgetLimit }),
      'Failed to update monthly budget limit.',
    );
    if (!ok) {
      setState(prev);
      return false;
    }
    void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
      action: 'budget_update',
      summary: `Updated monthly budget limit`,
      detail: `${formatCurrency(prev.monthlyBudgetLimit, prev.currency)} → ${formatCurrency(monthlyBudgetLimit, prev.currency)}`,
    });
    return true;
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
    const ok = await runOfflineSafeWrite(
      () => workspace.updateWorkspaceInFirestore(activeFlatId, { reminderConfig }),
      'Failed to save reminder schedule.',
    );
    if (!ok) {
      setState(prev);
      return false;
    }
    void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
      action: 'settings_update',
      summary: 'Updated reminder schedule',
      detail: `Morning ${reminderConfig.morningTime} · Afternoon ${reminderConfig.afternoonTime}`,
    });
    return true;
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
    if (activeFlatId) {
      void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
        action: 'reminder_action',
        summary: `Reminder for ${entry.cookName} (${entry.channel})`,
        detail: entry.statusDetail || `Cook date ${entry.date}`,
      });
    }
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
      await workspace.resetWorkspaceInFirestore(activeFlatId, actor, fresh);
    } catch (err) {
      reportSyncError(err, 'Failed to reset sample data.');
    }
  };

  const handleImportWorkspace = async (
    imported: MessState,
  ): Promise<boolean> => {
    if (!activeFlatId || !isAdmin) return false;
    try {
      // Safe non-destructive merge: adds missing expenses/settlements without wiping existing cloud data
      const res = await workspace.mergeWorkspaceBackupInFirestore({
        flatId: activeFlatId,
        actor,
        existingExpenses: stateRef.current.expenses,
        existingSettlements: stateRef.current.settlementPayments ?? [],
        incoming: imported,
      });
      void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
        action: 'backup_merge',
        summary: `Safely merged backup (+${res.addedExpenses} expenses, +${res.addedSettlements} settlements)`,
        detail: `Preserved existing data (${res.skippedExpenses} duplicate expenses skipped)`,
      });
      return true;
    } catch (err) {
      reportSyncError(err, 'Failed to merge workspace backup.');
      return false;
    }
  };

  const handleUpdateMyProfile = async (patch: {
    displayName?: string;
    flatmateId?: string | null;
  }): Promise<boolean> => {
    if (!activeFlatId || !user) return false;
    try {
      await workspace.updateGroupMemberInFirestore(activeFlatId, user.uid, patch);
      if (patch.displayName) {
        await updateProfile(user, { displayName: patch.displayName }).catch(() => {});
      }
      return true;
    } catch (err) {
      reportSyncError(err, 'Failed to update your profile.');
      return false;
    }
  };

  const handleUnlockAdminWithPassword = async (
    password: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    if (!user || !user.email || !isAdmin) {
      return { ok: false, error: 'Only the single Flat Admin can unlock this panel.' };
    }
    try {
      const cred = EmailAuthProvider.credential(user.email, password);
      await reauthenticateWithCredential(user, cred);
      setAdminUnlockedUntil(Date.now() + ADMIN_UNLOCK_DURATION_MS);
      if (activeFlatId) {
        void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
          action: 'member_access',
          summary: 'Admin Panel unlocked',
          detail: 'Verified Admin password',
        });
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: formatAuthErrorMessage(err) };
    }
  };

  const handleUnlockAdminWithGoogle = async (): Promise<
    { ok: true } | { ok: false; error: string }
  > => {
    if (!user || !isAdmin) {
      return { ok: false, error: 'Only the single Flat Admin can unlock this panel.' };
    }
    try {
      await reauthenticateWithPopup(user, googleAuthProvider);
      setAdminUnlockedUntil(Date.now() + ADMIN_UNLOCK_DURATION_MS);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: formatAuthErrorMessage(err) };
    }
  };

  const handleUpdateMemberStatus = async (
    memberUid: string,
    status: MemberStatus,
  ): Promise<boolean> => {
    if (!activeFlatId || !isAdmin) return false;
    try {
      await workspace.updateGroupMemberInFirestore(activeFlatId, memberUid, { status });
      const target = members.find((m) => m.uid === memberUid);
      void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
        action: 'member_access',
        summary: `${status === 'revoked' ? 'Paused' : 'Restored'} access for ${target?.displayName ?? 'member'}`,
        detail: target?.username ? `@${target.username}` : undefined,
      });
      return true;
    } catch (err) {
      reportSyncError(err, 'Failed to update member access.');
      return false;
    }
  };

  const handleRemoveMember = async (memberUid: string): Promise<boolean> => {
    if (!activeFlatId || !isAdmin) return false;
    try {
      const target = members.find((m) => m.uid === memberUid);
      await workspace.removeGroupMemberInFirestore(activeFlatId, memberUid);
      void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
        action: 'member_access',
        summary: `Removed ${target?.displayName ?? 'member'} from flat`,
        detail: target?.username ? `@${target.username}` : undefined,
      });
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
      await workspace.updateInviteConfigInFirestore(activeFlatId, user.uid, config);
      void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
        action: 'member_access',
        summary: config.allowJoin
          ? 'Unlocked group invite joins'
          : 'Locked new group joins',
      });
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
  }): Promise<
    { ok: true; username: string; displayName: string } | { ok: false; error: string; loginTaken?: boolean }
  > => {
    if (!activeFlatId || !isAdmin) {
      return { ok: false, error: 'Only the Flat Admin can create member accounts.' };
    }
    try {
      // Strictly enforce single-admin model: all provisioned flatmates are regular members.
      const created = await workspace.provisionGroupMemberAccount({
        flatId: activeFlatId,
        ...params,
        role: 'member',
      });
      void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
        action: 'member_access',
        summary: `Created unique login for ${created.displayName} (@${created.username})`,
        detail: 'Role: Member (Single-Admin locked)',
      });
      return {
        ok: true,
        username: created.username,
        displayName: created.displayName,
      };
    } catch (err) {
      if (err instanceof Error && 'code' in err && err.code === 'auth/email-already-in-use') {
        return { ok: false, loginTaken: true, error: 'This login is already registered.' };
      }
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
    await workspace.addChatMessageInFirestore(activeFlatId, actor, userMsg);
    await workspace.addChatMessageInFirestore(activeFlatId, actor, modelMsg);
    void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
      action: 'assistant_query',
      summary: `Asked Mess Assistant: ${userMsg.text.trim().slice(0, 120)}`,
    });
  };

  const handleClearChatMessages = async () => {
    if (!activeFlatId || !user) return;
    try {
      await workspace.clearChatMessagesInFirestore(activeFlatId, {
        uid: user.uid,
        isAdmin,
      });
    } catch (err) {
      reportSyncError(err, 'Failed to clear chat messages.');
    }
  };

  // --- AUTHENTICATED SHARED FLAT WORKSPACE ---
  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen text-stone-900 flex flex-col">
        {/* Glassmorphic 3-Zone Top Bar */}
        <header className="bg-[#FFFDF9]/85 backdrop-blur-md border-b border-[#E6DCC6] shadow-[0_1px_12px_-6px_rgba(28,25,23,0.08)] sticky top-0 z-30">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-15 flex items-center justify-between gap-3 sm:gap-8">
            <button
              type="button"
              onClick={() => navigateToTab('today')}
              className="min-w-0 inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-stone-900 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B4D3E]"
            >
              <span className="w-8 h-8 rounded-xl fm-btn-primary inline-flex items-center justify-center shrink-0">
                <UtensilsCrossed className="w-4 h-4 text-white" aria-hidden="true" />
              </span>
              <span className="truncate">{state.flatName || 'Ghareeb Khana Mess'}</span>
            </button>

            <nav
              aria-label="Primary navigation"
              className="hidden xl:flex items-center gap-1"
            >
              {navItems.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateToTab(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`relative inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'text-[#164637] font-semibold'
                        : 'text-stone-600 hover:text-stone-900 hover:bg-[#F5EFE1]/70'
                    }`}
                  >
                    {isActive ? (
                      <motion.span
                        layoutId="desktop-nav-underline"
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                        className="absolute inset-0 rounded-xl bg-[#1B4D3E]/10 border border-[#1B4D3E]/15 -z-10"
                      />
                    ) : null}
                    {item.id === 'admin' ? (
                      <Lock className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
                    ) : null}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="shrink-0 flex items-center gap-2">
              <div className="hidden sm:block">
                <ThemeSwitcher
                  theme={theme}
                  onChange={handleChangeTheme}
                  compact
                />
              </div>

              <button
                type="button"
                onClick={() => navigateToTab('group')}
                title={`${currentMember.displayName} (@${currentMember.username}) · ${isAdmin ? 'Admin' : 'Member'} · ${syncStatus}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl fm-btn-secondary text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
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
                <span className="max-w-[60px] sm:max-w-[96px] truncate">
                  {currentMember.displayName.split(' ')[0]}
                </span>
                {isAdmin ? (
                  <span className="hidden sm:inline px-1.5 py-0.5 rounded-md bg-[#1B4D3E]/10 text-[#1B4D3E] text-[10px] font-semibold">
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
                className="hidden sm:inline-flex p-2 rounded-xl fm-btn-secondary text-stone-600 hover:text-stone-900 cursor-pointer disabled:opacity-50"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <motion.button
                type="button"
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.97 }}
                onClick={handleGoToLogExpense}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl fm-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B4D3E]"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Bill</span>
              </motion.button>
            </div>
          </div>

          <nav aria-label="Workspace navigation" className="fm-compact-nav xl:hidden">
            <label htmlFor="workspace-destination">Go to</label>
            <select id="workspace-destination" value={activeTab}
              onChange={event => navigateToTab(event.target.value as ActiveTab)}>
              {navItems.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
            <div className="sm:hidden"><ThemeSwitcher theme={theme} onChange={handleChangeTheme} compact /></div>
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
              className="fm-card px-4 py-2.5 flex items-center gap-2.5 text-xs text-stone-700"
            >
              <WifiOff className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
              <span>Offline — changes will sync automatically when you reconnect.</span>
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
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.09, ease: [0.16, 1, 0.3, 1] }}
          >
            <Suspense
              fallback={
                <div className="space-y-4 animate-pulse">
                  <div className="h-56 fm-card" />
                  <div className="h-40 fm-card" />
                </div>
              }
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
                onGoToTab={navigateToTab}
                onUploadDishPhoto={handleUploadDishPhoto}
                onOpenMethod={(dayKey, cookName) => {
                  setMethodModalTarget({ dayKey, cookName });
                  if (activeFlatId) {
                    const dayObj = state.weeklyMenu.find((d) => d.day === dayKey);
                    void workspace.recordActivityLogInFirestore(activeFlatId, actor, {
                      action: 'export_action',
                      summary: `Viewed recipe: ${dayObj?.dinner || dayObj?.label || dayKey}`,
                    });
                  }
                }}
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
                todayIso={todayIso}
                onCookingPause={async (id, paused) => {
                  if (activeFlatId && isAdmin) await runOfflineSafeWrite(
                    () => workspace.setCookingPaused(activeFlatId, id, todayIso, paused),
                    "Could not update cooking availability.",
                  );
                }}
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
                syncStatus={syncStatus}
                canChangePassword={canChangePassword}
                theme={theme}
                onChangeTheme={handleChangeTheme}
                onOpenAdminPanel={isAdmin ? () => navigateToTab('admin') : undefined}
                onUpdateMyProfile={handleUpdateMyProfile}
                onChangePassword={handleChangePassword}
                onAddGroceryItem={handleAddGroceryItem}
                onToggleGroceryItem={handleToggleGroceryItem}
                onDeleteGroceryItem={handleDeleteGroceryItem}
                onConvertBoughtToExpense={handleConvertBoughtToExpense}
                onSignOut={handleSignOut}
              />
            ) : null}

            {activeTab === 'admin' && isAdmin ? (
              <AdminPanelView
                flatId={activeFlatId}
                ownerUid={ownerUid}
                state={state}
                currentMember={currentMember}
                members={members}
                activityLogs={activityLogs}
                memberAnalytics={memberAnalytics}
                inviteConfig={inviteConfig}
                usesPasswordAuth={canChangePassword}
                isUnlocked={isAdminPanelUnlocked}
                onUnlockWithPassword={handleUnlockAdminWithPassword}
                onUnlockWithGoogle={handleUnlockAdminWithGoogle}
                onLockPanel={() => setAdminUnlockedUntil(0)}
                onRenameFlat={handleRenameFlat}
                onMergeBackup={handleImportWorkspace}
                onProvisionMember={handleProvisionMember}
                onUpdateMemberStatus={handleUpdateMemberStatus}
                onRemoveMember={handleRemoveMember}
                onUpdateInviteConfig={handleUpdateInviteConfig}
              />
            ) : null}
            </Suspense>
          </motion.div>
        </main>

        <Suspense fallback={null}>
          {methodModalTarget ? (
            <DishMethodModal
              dayMenu={
                state.weeklyMenu.find((d) => d.day === methodModalTarget.dayKey) ?? null
              }
              cookName={methodModalTarget.cookName}
              canEdit={isAdmin}
              onClose={() => setMethodModalTarget(null)}
              onSaveMethod={handleSaveDishMethod}
            />
          ) : null}

          <MessAssistantDrawer
            state={state}
            messages={chatMessages}
            onAppendMessages={handleAppendChatMessages}
            onClearMessages={handleClearChatMessages}
          />
        </Suspense>
      </div>
    </MotionConfig>
  );
}
