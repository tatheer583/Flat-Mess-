import {
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  updateProfile as firebaseUpdateProfile,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  FieldPath,
  getDocFromCache,
  getDocFromServer,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type DocumentReference,
  type DocumentSnapshot,
} from 'firebase/firestore';
import { createEphemeralFirebaseContext, db } from './firestoreClient';
import {
  formatAuthErrorMessage,
  formatFirestoreErrorMessage,
  handleFirestoreError,
  isOfflineOrUnavailableError,
  isPermissionDeniedError,
  OperationType,
} from './firebase';
import {
  formatLoginNameFromEmail,
  generateInviteCode,
  getAuthEmailDomain,
  isValidFlatGroupId,
  loginIdentifierToAuthEmail,
  matchFlatmateByName,
  normalizeFlatId,
  normalizeInviteCode,
  validatePasswordStrength,
} from './groupAuth';
import { computeNonDestructiveMergeDiff } from './backup';
import type {
  ActivityAction,
  ActivityLogEntry,
  ChatMessageItem,
  DayMenu,
  Expense,
  ExpenseCategory,
  Flatmate,
  GroceryItem,
  GroupInviteConfig,
  GroupMember,
  GroupRole,
  MealAttendanceMap,
  MemberAnalyticsRecord,
  MemberStatus,
  MessState,
  PaymentMethod,
  ReminderConfig,
  SettlementPayment,
  TrackedTabKey,
} from './types';

export const CURRENT_FLAT_SCHEMA_VERSION = 2;

export function getShortDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web';
  const ua = navigator.userAgent || '';
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'iPhone/iOS'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Mac OS X/i.test(ua)
          ? 'Mac'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Device';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
      ? 'Chrome'
      : /Safari\//i.test(ua) && !/Chrome\//i.test(ua)
        ? 'Safari'
        : /Firefox\//i.test(ua)
          ? 'Firefox'
          : 'Browser';
  return `${os} · ${browser}`.slice(0, 80);
}

export type WorkspaceSyncStatus = 'live' | 'syncing' | 'offline';

function timestampToIso(value: unknown, fallbackIso: string): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  return fallbackIso;
}

function buildSafeUserEmail(user: User, fallbackUsername: string): string {
  const email = (user.email ?? '').trim();
  if (email.length >= 3) {
    return email.slice(0, 254);
  }
  return `${fallbackUsername || 'member'}@${getAuthEmailDomain()}`.slice(0, 254);
}

export interface UserProfileRecord {
  uid: string;
  email: string;
  username: string;
  displayName: string;
  activeFlatId: string | null;
}

export interface FlatSessionResolution {
  profile: UserProfileRecord | null;
  flatId: string | null;
  membership: GroupMember | null;
  ownerUid: string | null;
  initialWorkspacePatch?: Partial<MessState>;
  revokedFlatId?: string;
  offlineError?: string;
}

/**
 * Cache-first Firestore read: returns immediately (< 5ms) from IndexedDB cache on
 * returning devices while live `onSnapshot` listeners verify and refresh from server.
 */
async function getDocFast(ref: DocumentReference): Promise<DocumentSnapshot> {
  try {
    const cached = await getDocFromCache(ref);
    if (cached.exists()) return cached;
  } catch {
    // Cache miss — fall through to network fetch
  }
  return getDoc(ref);
}

function mapFlatDataToWorkspacePatch(data: Record<string, unknown>): Partial<MessState> {
  const patch: Partial<MessState> = {};
  if (typeof data.flatName === 'string') patch.flatName = data.flatName;
  if (typeof data.currency === 'string') patch.currency = data.currency;
  if (typeof data.monthlyBudgetLimit === 'number') {
    patch.monthlyBudgetLimit = data.monthlyBudgetLimit;
  }
  if (typeof data.rotaStartDate === 'string') {
    patch.rotaStartDate = data.rotaStartDate;
  }
  if (Array.isArray(data.flatmates)) {
    patch.flatmates = data.flatmates as Flatmate[];
  }
  if (Array.isArray(data.weeklyMenu)) {
    patch.weeklyMenu = data.weeklyMenu as DayMenu[];
  }
  patch.cookingPauses = (data.cookingPauses ?? {}) as MessState['cookingPauses'];
  if (data.cookOverrides && typeof data.cookOverrides === 'object') {
    patch.cookOverrides = data.cookOverrides as Record<string, string>;
  }
  if (data.mealAttendance && typeof data.mealAttendance === 'object') {
    patch.mealAttendance = data.mealAttendance as MealAttendanceMap;
  }
  if (data.reminderConfig && typeof data.reminderConfig === 'object') {
    patch.reminderConfig = data.reminderConfig as ReminderConfig;
  }
  return patch;
}

export async function syncUserProfile(
  user: User,
  overrides?: {
    username?: string;
    displayName?: string;
    activeFlatId?: string | null;
  },
): Promise<UserProfileRecord> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const derivedUsername =
    overrides?.username?.trim() || formatLoginNameFromEmail(user.email);
  const derivedDisplayName =
    overrides?.displayName?.trim() ||
    user.displayName?.trim() ||
    derivedUsername;
  const safeEmail = buildSafeUserEmail(user, derivedUsername);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const activeFlatId = overrides?.activeFlatId ?? null;
      await setDoc(userRef, {
        uid: user.uid,
        email: safeEmail,
        username: derivedUsername.slice(0, 64),
        displayName: derivedDisplayName.slice(0, 100),
        activeFlatId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        uid: user.uid,
        email: safeEmail,
        username: derivedUsername.slice(0, 64),
        displayName: derivedDisplayName.slice(0, 100),
        activeFlatId,
      };
    }

    const existing = snap.data();
    const nextActiveFlatId =
      overrides && 'activeFlatId' in overrides
        ? overrides.activeFlatId ?? null
        : typeof existing.activeFlatId === 'string' && existing.activeFlatId
          ? existing.activeFlatId
          : null;
    const nextUsername =
      overrides?.username?.trim() ||
      (typeof existing.username === 'string' && existing.username.trim()
        ? existing.username.trim()
        : derivedUsername);
    const nextDisplayName =
      overrides?.displayName?.trim() ||
      (typeof existing.displayName === 'string' && existing.displayName.trim()
        ? existing.displayName.trim()
        : derivedDisplayName);
    const nextEmail =
      safeEmail ||
      (typeof existing.email === 'string' && existing.email.length >= 3
        ? existing.email
        : `${nextUsername}@${getAuthEmailDomain()}`);

    await updateDoc(userRef, {
      email: nextEmail.slice(0, 254),
      username: nextUsername.slice(0, 64),
      displayName: nextDisplayName.slice(0, 100),
      activeFlatId: nextActiveFlatId,
      updatedAt: serverTimestamp(),
    });

    return {
      uid: user.uid,
      email: nextEmail.slice(0, 254),
      username: nextUsername,
      displayName: nextDisplayName,
      activeFlatId: nextActiveFlatId,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function setUserActiveFlat(
  uid: string,
  flatId: string | null,
): Promise<void> {
  const userPath = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      activeFlatId: flatId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

function mapMemberSnap(uid: string, data: Record<string, unknown>): GroupMember {
  return {
    uid: typeof data.uid === 'string' ? data.uid : uid,
    username: typeof data.username === 'string' ? data.username : 'member',
    displayName: typeof data.displayName === 'string' ? data.displayName : 'Flatmate',
    flatmateId:
      typeof data.flatmateId === 'string' && data.flatmateId.trim()
        ? data.flatmateId.trim()
        : undefined,
    role: data.role === 'admin' ? 'admin' : 'member',
    status: data.status === 'revoked' ? 'revoked' : 'active',
    joinedAt: timestampToIso(data.joinedAt, new Date().toISOString()),
    lastSeenAt: data.lastSeenAt
      ? timestampToIso(data.lastSeenAt, '')
      : undefined,
    lastDevice:
      typeof data.lastDevice === 'string' && data.lastDevice.trim()
        ? data.lastDevice.trim()
        : undefined,
  };
}

/**
 * Offline-resilient session resolution:
 * - Reads `/users/{uid}` from local persistent cache or server without blocking on a write.
 * - Distinguishes offline/network failures from real access revocation.
 */
export async function resolveUserFlatSession(
  user: User,
): Promise<FlatSessionResolution> {
  const userRef = doc(db, 'users', user.uid);
  const derivedUsername = formatLoginNameFromEmail(user.email);
  const derivedDisplayName = user.displayName?.trim() || derivedUsername;
  const safeEmail = buildSafeUserEmail(user, derivedUsername);

  let profile: UserProfileRecord;
  try {
    const userSnap = await getDocFast(userRef);
    if (!userSnap.exists()) {
      // Brand new user (e.g., first Google Sign-In) — create profile when online
      profile = await syncUserProfile(user);
    } else {
      const existing = userSnap.data();
      profile = {
        uid: user.uid,
        email:
          typeof existing.email === 'string' && existing.email
            ? existing.email
            : safeEmail,
        username:
          typeof existing.username === 'string' && existing.username.trim()
            ? existing.username.trim()
            : derivedUsername,
        displayName:
          typeof existing.displayName === 'string' && existing.displayName.trim()
            ? existing.displayName.trim()
            : derivedDisplayName,
        activeFlatId:
          typeof existing.activeFlatId === 'string' && existing.activeFlatId.trim()
            ? existing.activeFlatId.trim()
            : null,
      };
    }
  } catch (error) {
    if (isOfflineOrUnavailableError(error)) {
      return {
        profile: null,
        flatId: null,
        membership: null,
        ownerUid: null,
        offlineError:
          'You appear to be offline and this device has no cached flat session yet. Reconnect and tap Retry.',
      };
    }
    throw new Error(formatFirestoreErrorMessage(error));
  }

  const candidateFlatId = profile.activeFlatId;
  if (!candidateFlatId) {
    return {
      profile,
      flatId: null,
      membership: null,
      ownerUid: null,
    };
  }

  try {
    // Fetch membership and flat root in PARALLEL (cache-first for instant returning boot)
    const memberRef = doc(db, 'flats', candidateFlatId, 'members', user.uid);
    const flatRef = doc(db, 'flats', candidateFlatId);
    const [memberSnap, flatSnap] = await Promise.all([
      getDocFast(memberRef),
      getDocFast(flatRef).catch(() => null),
    ]);

    if (!memberSnap.exists()) {
      // Legacy workspace upgrade: if user owns this flat doc without a member record, bootstrap admin doc
      try {
        const resolvedFlatSnap = flatSnap ?? (await getDoc(flatRef));
        if (resolvedFlatSnap.exists() && resolvedFlatSnap.data().ownerUid === user.uid) {
          await setDoc(memberRef, {
            uid: user.uid,
            username: profile.username.slice(0, 64),
            displayName: profile.displayName.slice(0, 100),
            flatmateId: null,
            role: 'admin',
            status: 'active',
            joinedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          const inviteRef = doc(db, 'flats', candidateFlatId, 'meta', 'invite');
          const inviteSnap = await getDoc(inviteRef);
          if (!inviteSnap.exists()) {
            await setDoc(inviteRef, {
              inviteCode: generateInviteCode(),
              allowJoin: true,
              rotatedAt: serverTimestamp(),
              updatedByUid: user.uid,
            });
          }
          return {
            profile,
            flatId: candidateFlatId,
            membership: {
              uid: user.uid,
              username: profile.username,
              displayName: profile.displayName,
              role: 'admin',
              status: 'active',
              joinedAt: new Date().toISOString(),
            },
            ownerUid: user.uid,
            initialWorkspacePatch: mapFlatDataToWorkspacePatch(
              resolvedFlatSnap.data() as Record<string, unknown>,
            ),
          };
        }
      } catch (legacyErr) {
        if (isOfflineOrUnavailableError(legacyErr)) {
          return {
            profile,
            flatId: null,
            membership: null,
            ownerUid: null,
            offlineError:
              'Unable to verify flat membership while offline. Reconnect and tap Retry.',
          };
        }
      }
      return {
        profile,
        flatId: null,
        membership: null,
        ownerUid: null,
        revokedFlatId: candidateFlatId,
      };
    }

    const membership = mapMemberSnap(
      user.uid,
      memberSnap.data() as Record<string, unknown>,
    );
    if (membership.status !== 'active') {
      return {
        profile,
        flatId: null,
        membership,
        ownerUid: null,
        revokedFlatId: candidateFlatId,
      };
    }

    const resolvedFlatSnap = flatSnap && flatSnap.exists() ? flatSnap : await getDoc(flatRef);
    if (!resolvedFlatSnap.exists()) {
      return {
        profile,
        flatId: null,
        membership: null,
        ownerUid: null,
      };
    }

    const flatData = resolvedFlatSnap.data() as Record<string, unknown>;
    return {
      profile,
      flatId: candidateFlatId,
      membership,
      ownerUid: String(flatData.ownerUid ?? ''),
      initialWorkspacePatch: mapFlatDataToWorkspacePatch(flatData),
    };
  } catch (error) {
    if (isOfflineOrUnavailableError(error)) {
      return {
        profile,
        flatId: null,
        membership: null,
        ownerUid: null,
        offlineError:
          'Cloud Firestore is currently offline and this flat is not cached on this device yet. Reconnect and tap Retry.',
      };
    }
    if (isPermissionDeniedError(error)) {
      return {
        profile,
        flatId: null,
        membership: null,
        ownerUid: null,
        revokedFlatId: candidateFlatId,
      };
    }
    throw new Error(formatFirestoreErrorMessage(error));
  }
}

export async function createFlatGroupInFirestore(params: {
  user: User;
  rawFlatId: string;
  flatName: string;
  adminDisplayName: string;
  adminUsername: string;
  seedState: MessState;
  includeSampleExpenses: boolean;
  customInviteCode?: string;
}): Promise<{ flatId: string; inviteCode: string }> {
  const flatId = normalizeFlatId(params.rawFlatId);
  if (!isValidFlatGroupId(flatId)) {
    throw new Error(
      'Flat Group ID must be 3–48 characters using lowercase letters, numbers, "-" or "_".',
    );
  }

  const cleanFlatName = params.flatName.trim().slice(0, 80) || 'Flat Mess';
  const cleanAdminName =
    params.adminDisplayName.trim().slice(0, 100) || params.adminUsername;
  const inviteCode =
    params.customInviteCode &&
    normalizeInviteCode(params.customInviteCode).length >= 6
      ? normalizeInviteCode(params.customInviteCode).slice(0, 32)
      : generateInviteCode();

  const flatmates = params.seedState.flatmates.slice(0, 8);
  const matched = matchFlatmateByName(
    flatmates,
    cleanAdminName,
    params.adminUsername,
  );

  const flatPath = `flats/${flatId}`;
  const flatRef = doc(db, 'flats', flatId);

  try {
    await setDoc(flatRef, {
      ownerUid: params.user.uid,
      flatName: cleanFlatName,
      currency: params.seedState.currency.slice(0, 10),
      monthlyBudgetLimit: params.seedState.monthlyBudgetLimit,
      rotaStartDate: params.seedState.rotaStartDate,
      flatmates,
      weeklyMenu: params.seedState.weeklyMenu.slice(0, 7),
      cookOverrides: params.seedState.cookOverrides ?? {},
      mealAttendance: {},
      reminderConfig: {
        ...params.seedState.reminderConfig,
        groupName: `${cleanFlatName} Kitchen`,
      },
      schemaVersion: CURRENT_FLAT_SCHEMA_VERSION,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      throw new Error(
        `Group ID "${flatId}" is already taken or Firestore rules have not been published yet. Try a unique Group ID (e.g. "${flatId}-1").`,
      );
    }
    handleFirestoreError(error, OperationType.CREATE, flatPath);
  }

  try {
    await setDoc(doc(db, 'flats', flatId, 'members', params.user.uid), {
      uid: params.user.uid,
      username: params.adminUsername.slice(0, 64),
      displayName: cleanAdminName,
      flatmateId: matched?.id ?? null,
      role: 'admin',
      status: 'active',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'flats', flatId, 'meta', 'invite'), {
      inviteCode,
      allowJoin: true,
      rotatedAt: serverTimestamp(),
      updatedByUid: params.user.uid,
    });

    await syncUserProfile(params.user, {
      username: params.adminUsername,
      displayName: cleanAdminName,
      activeFlatId: flatId,
    });

    if (params.includeSampleExpenses && params.seedState.expenses.length > 0) {
      const batch = writeBatch(db);
      for (const exp of params.seedState.expenses) {
        const expRef = doc(collection(db, `flats/${flatId}/expenses`));
        batch.set(expRef, {
          ownerUid: params.user.uid,
          createdByUid: params.user.uid,
          createdByName: cleanAdminName,
          date: exp.date,
          amount: exp.amount,
          paidById: exp.paidById,
          description: exp.description.trim().slice(0, 200) || 'Mess item',
          category: exp.category,
          splitBetweenIds: exp.splitBetweenIds.slice(0, 8),
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, flatPath);
  }

  return { flatId, inviteCode };
}

export async function joinFlatGroupInFirestore(params: {
  user: User;
  rawFlatId: string;
  rawInviteCode: string;
  displayName: string;
  username: string;
}): Promise<{ flatId: string }> {
  const flatId = normalizeFlatId(params.rawFlatId);
  if (!isValidFlatGroupId(flatId)) {
    throw new Error('Enter a valid Flat Group ID (e.g. ghareeb-khana-mess).');
  }
  const inviteCode = normalizeInviteCode(params.rawInviteCode);
  if (inviteCode.length < 6) {
    throw new Error('Enter the Group Invite Passcode provided by your Flat Admin.');
  }

  const cleanName = params.displayName.trim().slice(0, 100) || params.username;
  const memberRef = doc(db, 'flats', flatId, 'members', params.user.uid);
  const memberPath = `flats/${flatId}/members/${params.user.uid}`;

  try {
    const existingMember = await getDocFromServer(memberRef);
    if (existingMember.exists()) {
      const member = existingMember.data();
      if (member.status !== 'active') {
        throw new Error('Your membership is inactive. Ask your Flat Admin to restore access.');
      }
      await syncUserProfile(params.user, {
        username: member.username,
        displayName: member.displayName,
        activeFlatId: flatId,
      });
      if ('inviteCode' in member) {
        await updateDoc(memberRef, { inviteCode: deleteField(), updatedAt: serverTimestamp() });
      }
      return { flatId };
    }
    await setDoc(memberRef, {
      uid: params.user.uid,
      username: params.username.slice(0, 64),
      displayName: cleanName,
      flatmateId: null,
      role: 'member',
      status: 'active',
      inviteCode,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await syncUserProfile(params.user, {
      username: params.username,
      displayName: cleanName,
      activeFlatId: flatId,
    });

    // Scrub the join inviteCode from the member doc and auto-link matching flatmate profile
    try {
      let matchedId: string | null = null;
      const flatSnap = await getDoc(doc(db, 'flats', flatId));
      if (flatSnap.exists()) {
        const flatmates = Array.isArray(flatSnap.data().flatmates)
          ? (flatSnap.data().flatmates as Flatmate[])
          : [];
        const matched = matchFlatmateByName(flatmates, cleanName, params.username);
        if (matched) matchedId = matched.id;
      }

      const cleanupPatch: Record<string, unknown> = {
        inviteCode: deleteField(),
        updatedAt: serverTimestamp(),
      };
      if (matchedId) {
        cleanupPatch.flatmateId = matchedId;
      }
      await updateDoc(memberRef, cleanupPatch);
    } catch {
      // Non-blocking cleanup; member can link rota profile manually in Group tab
    }
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      throw new Error(
        'Could not join flat. Check that the Flat Group ID and Invite Passcode are exact, confirm your Admin has not locked new joins, and ensure your access has not been revoked.',
      );
    }
    handleFirestoreError(error, OperationType.CREATE, memberPath);
  }

  return { flatId };
}

export function subscribeFlatInviteConfig(
  flatId: string,
  onInviteConfigUpdate: (invite: GroupInviteConfig | null) => void,
): () => void {
  return onSnapshot(
    doc(db, 'flats', flatId, 'meta', 'invite'),
    (snap) => {
      if (!snap.exists()) {
        onInviteConfigUpdate(null);
        return;
      }
      const d = snap.data();
      onInviteConfigUpdate({
        flatId,
        inviteCode: String(d.inviteCode ?? ''),
        allowJoin: d.allowJoin !== false,
        rotatedAt: timestampToIso(d.rotatedAt, new Date().toISOString()),
      });
    },
    () => {
      onInviteConfigUpdate(null);
    },
  );
}

export function subscribeFlatWorkspace(params: {
  flatId: string;
  fallbackState: MessState;
  onWorkspaceUpdate: (patch: Partial<MessState>, ownerUid: string) => void;
  onExpensesUpdate: (expenses: Expense[]) => void;
  onSettlementsUpdate: (payments: SettlementPayment[]) => void;
  onGroceriesUpdate: (items: GroceryItem[]) => void;
  onMembersUpdate: (members: GroupMember[]) => void;
  onChatUpdate: (messages: ChatMessageItem[]) => void;
  onActivityLogsUpdate?: (logs: ActivityLogEntry[]) => void;
  onAnalyticsUpdate?: (records: MemberAnalyticsRecord[]) => void;
  onSyncStatusChange?: (status: WorkspaceSyncStatus) => void;
  onError?: (err: Error) => void;
}): () => void {
  const {
    flatId,
    fallbackState,
    onWorkspaceUpdate,
    onExpensesUpdate,
    onSettlementsUpdate,
    onGroceriesUpdate,
    onMembersUpdate,
    onChatUpdate,
    onActivityLogsUpdate,
    onAnalyticsUpdate,
    onSyncStatusChange,
    onError,
  } = params;

  const flatPath = `flats/${flatId}`;
  const expensesPath = `flats/${flatId}/expenses`;
  const settlementsPath = `flats/${flatId}/settlements`;
  const groceriesPath = `flats/${flatId}/groceries`;
  const membersPath = `flats/${flatId}/members`;
  const chatPath = `flats/${flatId}/chatMessages`;
  const activityLogsPath = `flats/${flatId}/activityLogs`;
  const analyticsPath = `flats/${flatId}/analytics`;

  const reportListenerError = (
    error: unknown,
    op: OperationType,
    path: string,
  ) => {
    console.error('Firestore listener error:', { op, path, error });
    if (isOfflineOrUnavailableError(error)) {
      onSyncStatusChange?.('offline');
    }
    if (onError) {
      onError(new Error(formatFirestoreErrorMessage(error)));
    }
  };

  const unsubFlat = onSnapshot(
    doc(db, 'flats', flatId),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (onSyncStatusChange) {
        if (snapshot.metadata.hasPendingWrites) {
          onSyncStatusChange('syncing');
        } else if (
          snapshot.metadata.fromCache &&
          typeof navigator !== 'undefined' &&
          !navigator.onLine
        ) {
          onSyncStatusChange('offline');
        } else if (snapshot.metadata.fromCache) {
          onSyncStatusChange('syncing');
        } else {
          onSyncStatusChange('live');
        }
      }

      if (!snapshot.exists()) return;
      const data = snapshot.data();
      onWorkspaceUpdate(
        {
          flatName:
            typeof data.flatName === 'string'
              ? data.flatName
              : fallbackState.flatName,
          currency:
            typeof data.currency === 'string'
              ? data.currency
              : fallbackState.currency,
          monthlyBudgetLimit:
            typeof data.monthlyBudgetLimit === 'number'
              ? data.monthlyBudgetLimit
              : fallbackState.monthlyBudgetLimit,
          rotaStartDate:
            typeof data.rotaStartDate === 'string'
              ? data.rotaStartDate
              : fallbackState.rotaStartDate,
          flatmates: Array.isArray(data.flatmates)
            ? (data.flatmates as Flatmate[])
            : fallbackState.flatmates,
          weeklyMenu: Array.isArray(data.weeklyMenu)
            ? (data.weeklyMenu as DayMenu[])
            : fallbackState.weeklyMenu,
          cookingPauses: (data.cookingPauses ?? {}) as MessState['cookingPauses'],
          cookOverrides:
            data.cookOverrides && typeof data.cookOverrides === 'object'
              ? (data.cookOverrides as Record<string, string>)
              : {},
          mealAttendance:
            data.mealAttendance && typeof data.mealAttendance === 'object'
              ? (data.mealAttendance as MealAttendanceMap)
              : {},
          reminderConfig:
            data.reminderConfig && typeof data.reminderConfig === 'object'
              ? {
                  ...fallbackState.reminderConfig,
                  ...(data.reminderConfig as Partial<ReminderConfig>),
                }
              : fallbackState.reminderConfig,
        },
        String(data.ownerUid ?? ''),
      );
    },
    (error) => {
      reportListenerError(error, OperationType.GET, flatPath);
    },
  );

  const unsubExpenses = onSnapshot(
    collection(db, expensesPath),
    (snapshot) => {
      const items: Expense[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          date: String(d.date ?? ''),
          amount: Number(d.amount ?? 0),
          paidById: String(d.paidById ?? ''),
          description: String(d.description ?? ''),
          category: d.category as ExpenseCategory,
          splitBetweenIds: Array.isArray(d.splitBetweenIds)
            ? (d.splitBetweenIds as string[])
            : [],
          createdAt: timestampToIso(
            d.createdAt,
            typeof d.date === 'string' && d.date
              ? `${d.date}T00:00:00.000Z`
              : '1970-01-01T00:00:00.000Z',
          ),
          createdByUid:
            typeof d.createdByUid === 'string'
              ? d.createdByUid
              : typeof d.ownerUid === 'string'
                ? d.ownerUid
                : undefined,
          createdByName:
            typeof d.createdByName === 'string' ? d.createdByName : undefined,
          updatedAt: d.updatedAt ? timestampToIso(d.updatedAt, '') : undefined,
          updatedByName:
            typeof d.updatedByName === 'string' ? d.updatedByName : undefined,
        };
      });
      items.sort(
        (a, b) =>
          b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
      );
      onExpensesUpdate(items);
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, expensesPath);
    },
  );

  const unsubSettlements = onSnapshot(
    collection(db, settlementsPath),
    (snapshot) => {
      const items: SettlementPayment[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          monthKey: String(d.monthKey ?? ''),
          date: String(d.date ?? ''),
          fromId: String(d.fromId ?? ''),
          toId: String(d.toId ?? ''),
          amount: Number(d.amount ?? 0),
          method: (d.method as PaymentMethod) || 'Cash',
          note: typeof d.note === 'string' && d.note ? d.note : undefined,
          createdAt: timestampToIso(d.createdAt, new Date().toISOString()),
          createdByUid:
            typeof d.createdByUid === 'string' ? d.createdByUid : undefined,
          createdByName:
            typeof d.createdByName === 'string' ? d.createdByName : undefined,
          updatedAt: d.updatedAt ? timestampToIso(d.updatedAt, '') : undefined,
          updatedByName:
            typeof d.updatedByName === 'string' ? d.updatedByName : undefined,
        };
      });
      items.sort(
        (a, b) =>
          b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
      );
      onSettlementsUpdate(items);
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, settlementsPath);
    },
  );

  const unsubGroceries = onSnapshot(
    collection(db, groceriesPath),
    (snapshot) => {
      const items: GroceryItem[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          name: String(d.name ?? ''),
          quantity: typeof d.quantity === 'string' ? d.quantity : '',
          category: (d.category as ExpenseCategory) || 'Groceries',
          bought: Boolean(d.bought),
          addedByUid: typeof d.addedByUid === 'string' ? d.addedByUid : undefined,
          addedByName:
            typeof d.addedByName === 'string' ? d.addedByName : undefined,
          boughtByName:
            typeof d.boughtByName === 'string' ? d.boughtByName : undefined,
          createdAt: timestampToIso(d.createdAt, new Date().toISOString()),
        };
      });
      items.sort(
        (a, b) =>
          Number(a.bought) - Number(b.bought) ||
          b.createdAt.localeCompare(a.createdAt),
      );
      onGroceriesUpdate(items);
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, groceriesPath);
    },
  );

  const unsubMembers = onSnapshot(
    collection(db, membersPath),
    (snapshot) => {
      const members = snapshot.docs.map((docSnap) =>
        mapMemberSnap(docSnap.id, docSnap.data() as Record<string, unknown>),
      );
      members.sort(
        (a, b) =>
          (a.role === 'admin' ? 0 : 1) - (b.role === 'admin' ? 0 : 1) ||
          a.displayName.localeCompare(b.displayName),
      );
      onMembersUpdate(members);
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, membersPath);
    },
  );

  const unsubChat = onSnapshot(
    collection(db, chatPath),
    (snapshot) => {
      const msgs: ChatMessageItem[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          role: d.role === 'model' ? 'model' : 'user',
          assistantRole: d.assistantRole === 'budget' ? 'budget' : 'chef',
          text: String(d.text ?? ''),
          createdAt: timestampToIso(d.createdAt, '9999-12-31T23:59:59.999Z'),
          createdByUid:
            typeof d.createdByUid === 'string' ? d.createdByUid : undefined,
          createdByName:
            typeof d.createdByName === 'string' ? d.createdByName : undefined,
        };
      });
      msgs.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      onChatUpdate(msgs);
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, chatPath);
    },
  );

  const unsubActivityLogs = onActivityLogsUpdate
    ? onSnapshot(
        query(
          collection(db, activityLogsPath),
          orderBy('createdAt', 'desc'),
          limit(120),
        ),
        (snapshot) => {
          const logs: ActivityLogEntry[] = snapshot.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              action: (d.action as ActivityAction) || 'settings_update',
              summary: String(d.summary ?? ''),
              detail:
                typeof d.detail === 'string' && d.detail ? d.detail : undefined,
              actorUid: String(d.actorUid ?? ''),
              actorName: String(d.actorName ?? 'Member'),
              actorUsername:
                typeof d.actorUsername === 'string' && d.actorUsername
                  ? d.actorUsername
                  : undefined,
              device:
                typeof d.device === 'string' && d.device ? d.device : undefined,
              createdAt: timestampToIso(
                d.createdAt,
                new Date().toISOString(),
              ),
            };
          });
          logs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          onActivityLogsUpdate(logs);
        },
        () => {
          // Graceful fallback if rules for activityLogs haven't been published yet
        },
      )
    : () => {};

  const unsubAnalytics = onAnalyticsUpdate
    ? onSnapshot(
        collection(db, analyticsPath),
        (snapshot) => {
          const records: MemberAnalyticsRecord[] = snapshot.docs.map((docSnap) => {
            const d = docSnap.data();
            const rawTabs =
              d.tabClicks && typeof d.tabClicks === 'object'
                ? (d.tabClicks as Record<string, unknown>)
                : {};
            const tabClicks: Partial<Record<TrackedTabKey, number>> = {};
            for (const key of [
              'today',
              'expenses',
              'menu',
              'month',
              'reminders',
              'group',
              'admin',
            ] as TrackedTabKey[]) {
              if (typeof rawTabs[key] === 'number' && Number.isFinite(rawTabs[key])) {
                tabClicks[key] = Math.max(0, Math.floor(rawTabs[key] as number));
              }
            }
            return {
              uid: typeof d.uid === 'string' ? d.uid : docSnap.id,
              displayName:
                typeof d.displayName === 'string' ? d.displayName : 'Member',
              username:
                typeof d.username === 'string' && d.username
                  ? d.username
                  : undefined,
              loginCount:
                typeof d.loginCount === 'number' && Number.isFinite(d.loginCount)
                  ? Math.max(0, Math.floor(d.loginCount))
                  : 0,
              totalClicks:
                typeof d.totalClicks === 'number' && Number.isFinite(d.totalClicks)
                  ? Math.max(0, Math.floor(d.totalClicks))
                  : 0,
              totalActions:
                typeof d.totalActions === 'number' && Number.isFinite(d.totalActions)
                  ? Math.max(0, Math.floor(d.totalActions))
                  : 0,
              tabClicks,
              lastTab: typeof d.lastTab === 'string' ? d.lastTab : undefined,
              lastAction:
                typeof d.lastAction === 'string' ? d.lastAction : undefined,
              lastDevice:
                typeof d.lastDevice === 'string' ? d.lastDevice : undefined,
              lastSeenAt: d.lastSeenAt
                ? timestampToIso(d.lastSeenAt, '')
                : undefined,
              updatedAt: d.updatedAt ? timestampToIso(d.updatedAt, '') : undefined,
            };
          });
          onAnalyticsUpdate(records);
        },
        () => {
          // Graceful fallback if analytics rules haven't been published yet
        },
      )
    : () => {};

  return () => {
    unsubFlat();
    unsubExpenses();
    unsubSettlements();
    unsubGroceries();
    unsubMembers();
    unsubChat();
    unsubActivityLogs();
    unsubAnalytics();
  };
}

/**
 * Admin-only tracker subscription: subscribes to capped recent `/activityLogs`
 * and `/analytics` ONLY when the single Flat Admin is signed in, so regular
 * flatmates never download Admin tracker data during login.
 */
export function subscribeFlatAdminTracker(params: {
  flatId: string;
  onActivityLogsUpdate: (logs: ActivityLogEntry[]) => void;
  onAnalyticsUpdate: (records: MemberAnalyticsRecord[]) => void;
}): () => void {
  const { flatId, onActivityLogsUpdate, onAnalyticsUpdate } = params;
  const activityLogsPath = `flats/${flatId}/activityLogs`;
  const analyticsPath = `flats/${flatId}/analytics`;

  const unsubLogs = onSnapshot(
    query(
      collection(db, activityLogsPath),
      orderBy('createdAt', 'desc'),
      limit(120),
    ),
    (snapshot) => {
      const logs: ActivityLogEntry[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          action: (d.action as ActivityAction) || 'settings_update',
          summary: String(d.summary ?? ''),
          detail:
            typeof d.detail === 'string' && d.detail ? d.detail : undefined,
          actorUid: String(d.actorUid ?? ''),
          actorName: String(d.actorName ?? 'Member'),
          actorUsername:
            typeof d.actorUsername === 'string' && d.actorUsername
              ? d.actorUsername
              : undefined,
          device:
            typeof d.device === 'string' && d.device ? d.device : undefined,
          createdAt: timestampToIso(d.createdAt, new Date().toISOString()),
        };
      });
      logs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onActivityLogsUpdate(logs);
    },
    () => {
      // Graceful fallback
    },
  );

  const unsubAnalytics = onSnapshot(
    collection(db, analyticsPath),
    (snapshot) => {
      const records: MemberAnalyticsRecord[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const rawTabs =
          d.tabClicks && typeof d.tabClicks === 'object'
            ? (d.tabClicks as Record<string, unknown>)
            : {};
        const tabClicks: Partial<Record<TrackedTabKey, number>> = {};
        for (const key of [
          'today',
          'expenses',
          'menu',
          'month',
          'reminders',
          'group',
          'admin',
        ] as TrackedTabKey[]) {
          if (typeof rawTabs[key] === 'number' && Number.isFinite(rawTabs[key])) {
            tabClicks[key] = Math.max(0, Math.floor(rawTabs[key] as number));
          }
        }
        return {
          uid: typeof d.uid === 'string' ? d.uid : docSnap.id,
          displayName:
            typeof d.displayName === 'string' ? d.displayName : 'Member',
          username:
            typeof d.username === 'string' && d.username ? d.username : undefined,
          loginCount:
            typeof d.loginCount === 'number' && Number.isFinite(d.loginCount)
              ? Math.max(0, Math.floor(d.loginCount))
              : 0,
          totalClicks:
            typeof d.totalClicks === 'number' && Number.isFinite(d.totalClicks)
              ? Math.max(0, Math.floor(d.totalClicks))
              : 0,
          totalActions:
            typeof d.totalActions === 'number' && Number.isFinite(d.totalActions)
              ? Math.max(0, Math.floor(d.totalActions))
              : 0,
          tabClicks,
          lastTab: typeof d.lastTab === 'string' ? d.lastTab : undefined,
          lastAction: typeof d.lastAction === 'string' ? d.lastAction : undefined,
          lastDevice: typeof d.lastDevice === 'string' ? d.lastDevice : undefined,
          lastSeenAt: d.lastSeenAt ? timestampToIso(d.lastSeenAt, '') : undefined,
          updatedAt: d.updatedAt ? timestampToIso(d.updatedAt, '') : undefined,
        };
      });
      onAnalyticsUpdate(records);
    },
    () => {
      // Graceful fallback
    },
  );

  return () => {
    unsubLogs();
    unsubAnalytics();
  };
}

export async function updateWorkspaceInFirestore(
  flatId: string,
  patch: Partial<
    Pick<
      MessState,
      | 'flatName'
      | 'currency'
      | 'monthlyBudgetLimit'
      | 'rotaStartDate'
      | 'flatmates'
      | 'weeklyMenu'
      | 'cookOverrides'
      | 'mealAttendance'
      | 'reminderConfig'
    >
  >,
): Promise<void> {
  const flatPath = `flats/${flatId}`;
  try {
    await updateDoc(doc(db, 'flats', flatId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, flatPath);
  }
}

export function setCookingPaused(flatId: string, id: string, date: string, paused: boolean): Promise<void> {
  return updateDoc(doc(db, 'flats', flatId),
    new FieldPath('cookingPauses', date, id), paused,
    'updatedAt', serverTimestamp());
}

export async function updateInviteConfigInFirestore(
  flatId: string,
  uid: string,
  config: { inviteCode: string; allowJoin: boolean },
): Promise<void> {
  const path = `flats/${flatId}/meta/invite`;
  try {
    await setDoc(doc(db, 'flats', flatId, 'meta', 'invite'), {
      inviteCode: normalizeInviteCode(config.inviteCode).slice(0, 32),
      allowJoin: Boolean(config.allowJoin),
      rotatedAt: serverTimestamp(),
      updatedByUid: uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateGroupMemberInFirestore(
  flatId: string,
  memberUid: string,
  patch: Partial<{
    role: GroupRole;
    status: MemberStatus;
    flatmateId: string | null;
    displayName: string;
  }>,
): Promise<void> {
  const path = `flats/${flatId}/members/${memberUid}`;
  const cleanPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.role !== undefined) cleanPatch.role = patch.role;
  if (patch.status !== undefined) cleanPatch.status = patch.status;
  if ('flatmateId' in patch) cleanPatch.flatmateId = patch.flatmateId ?? null;
  if (patch.displayName !== undefined) {
    cleanPatch.displayName = patch.displayName.trim().slice(0, 100);
  }

  try {
    await updateDoc(doc(db, 'flats', flatId, 'members', memberUid), cleanPatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeGroupMemberInFirestore(
  flatId: string,
  memberUid: string,
): Promise<void> {
  const path = `flats/${flatId}/members/${memberUid}`;
  try {
    await deleteDoc(doc(db, 'flats', flatId, 'members', memberUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Allows a Flat Admin to create a private member Login Name + Password account
 * directly for one of the flatmates without signing out the Admin's own session.
 */
export async function provisionGroupMemberAccount(params: {
  flatId: string;
  displayName: string;
  identifier: string;
  password: string;
  flatmateId?: string | null;
  role: GroupRole;
}): Promise<{ uid: string; username: string; displayName: string }> {
  const parsed = loginIdentifierToAuthEmail(params.identifier);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  const pwdCheck = validatePasswordStrength(params.password);
  if (!pwdCheck.valid) {
    throw new Error(pwdCheck.error || 'Choose a stronger password.');
  }
  const cleanName = params.displayName.trim().slice(0, 100);
  if (cleanName.length < 2) {
    throw new Error('Enter the member name (at least 2 characters).');
  }

  const { secondaryAuth, secondaryDb, cleanup } = createEphemeralFirebaseContext();
  try {
    const cred = await createUserWithEmailAndPassword(
      secondaryAuth,
      parsed.email,
      params.password,
    );
    const newUid = cred.user.uid;
    await firebaseUpdateProfile(cred.user, { displayName: cleanName }).catch(
      () => {},
    );

    // 1. Admin's authenticated primary Firestore writes the flat membership doc (works even when group joins are locked)
    await setDoc(doc(db, 'flats', params.flatId, 'members', newUid), {
      uid: newUid,
      username: parsed.username.slice(0, 64),
      displayName: cleanName,
      flatmateId: params.flatmateId ?? null,
      role: params.role,
      status: 'active',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 2. Newly created member's isolated Firestore writes their own private /users/{newUid} profile
    await setDoc(doc(secondaryDb, 'users', newUid), {
      uid: newUid,
      email: parsed.email.slice(0, 254),
      username: parsed.username.slice(0, 64),
      displayName: cleanName,
      activeFlatId: params.flatId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      uid: newUid,
      username: parsed.username,
      displayName: cleanName,
    };
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'auth/email-already-in-use') {
      throw error;
    }
    throw new Error(formatAuthErrorMessage(error));
  } finally {
    await firebaseSignOut(secondaryAuth).catch(() => {});
    await cleanup();
  }
}

export async function addExpenseInFirestore(
  flatId: string,
  actor: { uid: string; displayName: string },
  payload: Omit<Expense, 'id' | 'createdAt'>,
): Promise<void> {
  const path = `flats/${flatId}/expenses`;
  const cleanDesc = payload.description.trim().slice(0, 200);
  const cleanActorName = actor.displayName.trim().slice(0, 100) || 'Flatmate';
  try {
    await addDoc(collection(db, path), {
      ownerUid: actor.uid,
      createdByUid: actor.uid,
      createdByName: cleanActorName,
      date: payload.date,
      amount: payload.amount,
      paidById: payload.paidById,
      description: cleanDesc,
      category: payload.category,
      splitBetweenIds: payload.splitBetweenIds.slice(0, 8),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateExpenseInFirestore(
  flatId: string,
  expenseId: string,
  payload: Omit<Expense, 'id' | 'createdAt'>,
  updatedByName?: string,
): Promise<void> {
  const path = `flats/${flatId}/expenses/${expenseId}`;
  const patch: Record<string, unknown> = {
    date: payload.date,
    amount: payload.amount,
    paidById: payload.paidById,
    description: payload.description.trim().slice(0, 200),
    category: payload.category,
    splitBetweenIds: payload.splitBetweenIds.slice(0, 8),
  };
  if (updatedByName && updatedByName.trim()) {
    patch.updatedByName = updatedByName.trim().slice(0, 100);
    patch.updatedAt = serverTimestamp();
  }
  try {
    await updateDoc(doc(db, 'flats', flatId, 'expenses', expenseId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function touchMemberPresenceInFirestore(
  flatId: string,
  memberUid: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'flats', flatId, 'members', memberUid), {
      lastSeenAt: serverTimestamp(),
      lastDevice: getShortDeviceLabel(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking presence update (safe before rules update or while offline)
  }
}

export async function trackMemberLoginInFirestore(
  flatId: string,
  actor: { uid: string; displayName: string; username?: string },
): Promise<void> {
  if (!actor.uid) return;
  const payload: Record<string, unknown> = {
    uid: actor.uid,
    displayName: actor.displayName.trim().slice(0, 100) || 'Flatmate',
    loginCount: increment(1),
    totalClicks: increment(1),
    tabClicks: { today: increment(1) },
    lastTab: 'today',
    lastAction: 'Signed in',
    lastDevice: getShortDeviceLabel(),
    lastSeenAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (actor.username && actor.username.trim()) {
    payload.username = actor.username.trim().slice(0, 64);
  }
  try {
    await setDoc(doc(db, 'flats', flatId, 'analytics', actor.uid), payload, {
      merge: true,
    });
  } catch {
    // Non-blocking analytics write
  }
}

export async function trackMemberTabClickInFirestore(
  flatId: string,
  actor: { uid: string; displayName: string; username?: string },
  tab: TrackedTabKey,
): Promise<void> {
  if (!actor.uid) return;
  const payload: Record<string, unknown> = {
    uid: actor.uid,
    displayName: actor.displayName.trim().slice(0, 100) || 'Flatmate',
    totalClicks: increment(1),
    tabClicks: { [tab]: increment(1) },
    lastTab: tab,
    lastDevice: getShortDeviceLabel(),
    lastSeenAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (actor.username && actor.username.trim()) {
    payload.username = actor.username.trim().slice(0, 64);
  }
  try {
    await setDoc(doc(db, 'flats', flatId, 'analytics', actor.uid), payload, {
      merge: true,
    });
  } catch {
    // Non-blocking analytics write
  }
}

export async function recordActivityLogInFirestore(
  flatId: string,
  actor: { uid: string; displayName: string; username?: string },
  entry: {
    action: ActivityAction;
    summary: string;
    detail?: string;
  },
): Promise<void> {
  const cleanSummary = entry.summary.trim().slice(0, 180);
  if (!cleanSummary || !actor.uid) return;
  const device = getShortDeviceLabel();
  const cleanActorName = actor.displayName.trim().slice(0, 100) || 'Flatmate';
  const payload: Record<string, unknown> = {
    action: entry.action,
    summary: cleanSummary,
    actorUid: actor.uid,
    actorName: cleanActorName,
    device,
    createdAt: serverTimestamp(),
  };
  if (actor.username && actor.username.trim()) {
    payload.actorUsername = actor.username.trim().slice(0, 64);
  }
  if (entry.detail && entry.detail.trim()) {
    payload.detail = entry.detail.trim().slice(0, 240);
  }
  try {
    await addDoc(collection(db, `flats/${flatId}/activityLogs`), payload);
  } catch {
    // Non-blocking audit write so primary user actions never fail if offline or pre-deploy
  }

  // Also atomically increment cumulative action counter + lastAction for real actions
  if (entry.action !== 'login' && entry.action !== 'tab_click') {
    const analyticsPatch: Record<string, unknown> = {
      uid: actor.uid,
      displayName: cleanActorName,
      totalActions: increment(1),
      lastAction: cleanSummary,
      lastDevice: device,
      lastSeenAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (actor.username && actor.username.trim()) {
      analyticsPatch.username = actor.username.trim().slice(0, 64);
    }
    try {
      await setDoc(
        doc(db, 'flats', flatId, 'analytics', actor.uid),
        analyticsPatch,
        { merge: true },
      );
    } catch {
      // Non-blocking analytics increment
    }
  }
}

/**
 * Non-destructive additive backup merge:
 * Preserves ALL existing cloud expenses, settlements, and settings while adding
 * only records from the backup that do not already exist in Firestore.
 */
export async function mergeWorkspaceBackupInFirestore(params: {
  flatId: string;
  actor: { uid: string; displayName: string };
  existingExpenses: Expense[];
  existingSettlements: SettlementPayment[];
  incoming: MessState;
}): Promise<{
  addedExpenses: number;
  skippedExpenses: number;
  addedSettlements: number;
  skippedSettlements: number;
}> {
  const { flatId, actor, existingExpenses, existingSettlements, incoming } = params;
  const expensesPath = `flats/${flatId}/expenses`;
  const settlementsPath = `flats/${flatId}/settlements`;
  const cleanActorName = actor.displayName.trim().slice(0, 100) || 'Flatmate';

  const diff = computeNonDestructiveMergeDiff({
    existingExpenses,
    existingSettlements,
    incoming,
  });

  try {
    for (let i = 0; i < diff.newExpenses.length; i += 450) {
      const batch = writeBatch(db);
      for (const exp of diff.newExpenses.slice(i, i + 450)) {
        const cleanDesc = exp.description.trim().slice(0, 200);
        if (cleanDesc.length < 2 || exp.amount <= 0) continue;
        const expRef = doc(collection(db, expensesPath));
        batch.set(expRef, {
          ownerUid: actor.uid,
          createdByUid: actor.uid,
          createdByName: (exp.createdByName ?? '').trim().slice(0, 100) || cleanActorName,
          date: exp.date,
          amount: exp.amount,
          paidById: exp.paidById,
          description: cleanDesc,
          category: exp.category,
          splitBetweenIds: exp.splitBetweenIds.slice(0, 8),
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    for (let i = 0; i < diff.newSettlements.length; i += 450) {
      const batch = writeBatch(db);
      for (const pay of diff.newSettlements.slice(i, i + 450)) {
        if (!pay.fromId || !pay.toId || pay.fromId === pay.toId || pay.amount <= 0) {
          continue;
        }
        const payRef = doc(collection(db, settlementsPath));
        const payDoc: Record<string, unknown> = {
          monthKey: pay.monthKey,
          date: pay.date,
          fromId: pay.fromId,
          toId: pay.toId,
          amount: pay.amount,
          method: pay.method || 'Cash',
          createdByUid: actor.uid,
          createdByName: (pay.createdByName ?? '').trim().slice(0, 100) || cleanActorName,
          createdAt: serverTimestamp(),
        };
        if (pay.note && pay.note.trim()) {
          payDoc.note = pay.note.trim().slice(0, 160);
        }
        batch.set(payRef, payDoc);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `flats/${flatId}`);
  }

  return {
    addedExpenses: diff.newExpenses.length,
    skippedExpenses: diff.skippedExpenses,
    addedSettlements: diff.newSettlements.length,
    skippedSettlements: diff.skippedSettlements,
  };
}

export async function deleteExpenseInFirestore(
  flatId: string,
  expenseId: string,
): Promise<void> {
  const path = `flats/${flatId}/expenses/${expenseId}`;
  try {
    await deleteDoc(doc(db, 'flats', flatId, 'expenses', expenseId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addSettlementPaymentInFirestore(
  flatId: string,
  actor: { uid: string; displayName: string },
  payload: Omit<
    SettlementPayment,
    'id' | 'createdAt' | 'createdByUid' | 'createdByName'
  >,
): Promise<void> {
  const path = `flats/${flatId}/settlements`;
  const cleanActorName = actor.displayName.trim().slice(0, 100) || 'Flatmate';
  try {
    const docPayload: Record<string, unknown> = {
      monthKey: payload.monthKey,
      date: payload.date,
      fromId: payload.fromId,
      toId: payload.toId,
      amount: payload.amount,
      method: payload.method,
      createdByUid: actor.uid,
      createdByName: cleanActorName,
      createdAt: serverTimestamp(),
    };
    if (payload.note && payload.note.trim()) {
      docPayload.note = payload.note.trim().slice(0, 160);
    }
    await addDoc(collection(db, path), docPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteSettlementPaymentInFirestore(
  flatId: string,
  settlementId: string,
): Promise<void> {
  const path = `flats/${flatId}/settlements/${settlementId}`;
  try {
    await deleteDoc(doc(db, 'flats', flatId, 'settlements', settlementId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addGroceryItemInFirestore(
  flatId: string,
  actor: { uid: string; displayName: string },
  payload: { name: string; quantity?: string; category: ExpenseCategory },
): Promise<void> {
  const path = `flats/${flatId}/groceries`;
  const cleanActorName = actor.displayName.trim().slice(0, 100) || 'Flatmate';
  try {
    await addDoc(collection(db, path), {
      name: payload.name.trim().slice(0, 120),
      quantity: (payload.quantity ?? '').trim().slice(0, 40),
      category: payload.category,
      bought: false,
      addedByUid: actor.uid,
      addedByName: cleanActorName,
      boughtByName: null,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleGroceryItemInFirestore(
  flatId: string,
  itemId: string,
  bought: boolean,
  boughtByName: string | null,
): Promise<void> {
  const path = `flats/${flatId}/groceries/${itemId}`;
  try {
    await updateDoc(doc(db, 'flats', flatId, 'groceries', itemId), {
      bought,
      boughtByName: bought ? (boughtByName?.trim().slice(0, 100) ?? null) : null,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteGroceryItemInFirestore(
  flatId: string,
  itemId: string,
): Promise<void> {
  const path = `flats/${flatId}/groceries/${itemId}`;
  try {
    await deleteDoc(doc(db, 'flats', flatId, 'groceries', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addChatMessageInFirestore(
  flatId: string,
  actor: { uid: string; displayName: string },
  msg: Omit<ChatMessageItem, 'id' | 'createdAt'>,
): Promise<void> {
  const path = `flats/${flatId}/chatMessages`;
  const cleanText = msg.text.trim().slice(0, 8000);
  if (!cleanText) return;
  const cleanActorName = actor.displayName.trim().slice(0, 100) || 'Flatmate';
  try {
    await addDoc(collection(db, path), {
      ownerUid: actor.uid,
      createdByUid: actor.uid,
      createdByName: cleanActorName,
      role: msg.role,
      assistantRole: msg.assistantRole ?? 'chef',
      text: cleanText,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Admins clear all flat chat messages; regular members clear only their own messages
 * (matches `firestore.rules` delete policy so batch commit never fails with PERMISSION_DENIED).
 */
export async function clearChatMessagesInFirestore(
  flatId: string,
  actor: { uid: string; isAdmin: boolean },
): Promise<void> {
  const path = `flats/${flatId}/chatMessages`;
  try {
    const snap = await getDocs(collection(db, path));
    const deletableDocs = actor.isAdmin
      ? snap.docs
      : snap.docs.filter((d) => d.data().createdByUid === actor.uid);

    for (let i = 0; i < deletableDocs.length; i += 450) {
      const batch = writeBatch(db);
      deletableDocs.slice(i, i + 450).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function resetWorkspaceInFirestore(
  flatId: string,
  actor: { uid: string; displayName: string },
  freshState: MessState,
): Promise<void> {
  const flatPath = `flats/${flatId}`;
  const expensesPath = `flats/${flatId}/expenses`;
  const settlementsPath = `flats/${flatId}/settlements`;
  const cleanActorName = actor.displayName.trim().slice(0, 100) || 'Flatmate';

  try {
    await updateDoc(doc(db, 'flats', flatId), {
      flatName: freshState.flatName.trim().slice(0, 80) || 'Flat Mess',
      currency: freshState.currency.trim().slice(0, 10) || 'Rs.',
      monthlyBudgetLimit: freshState.monthlyBudgetLimit,
      rotaStartDate: freshState.rotaStartDate,
      flatmates: freshState.flatmates.slice(0, 8),
      weeklyMenu: freshState.weeklyMenu.slice(0, 7),
      cookingPauses: freshState.cookingPauses ?? {},
      cookOverrides: freshState.cookOverrides ?? {},
      mealAttendance: freshState.mealAttendance ?? {},
      reminderConfig: freshState.reminderConfig,
      updatedAt: serverTimestamp(),
    });

    const existingExpSnap = await getDocs(collection(db, expensesPath));
    for (let i = 0; i < existingExpSnap.docs.length; i += 450) {
      const delBatch = writeBatch(db);
      existingExpSnap.docs.slice(i, i + 450).forEach((d) => delBatch.delete(d.ref));
      await delBatch.commit();
    }

    const existingSettleSnap = await getDocs(collection(db, settlementsPath));
    for (let i = 0; i < existingSettleSnap.docs.length; i += 450) {
      const delBatch = writeBatch(db);
      existingSettleSnap.docs
        .slice(i, i + 450)
        .forEach((d) => delBatch.delete(d.ref));
      await delBatch.commit();
    }

    for (let i = 0; i < freshState.expenses.length; i += 450) {
      const addBatch = writeBatch(db);
      for (const exp of freshState.expenses.slice(i, i + 450)) {
        const cleanDesc = exp.description.trim().slice(0, 200);
        if (cleanDesc.length < 2 || exp.amount <= 0) continue;
        const safeCreator =
          (exp.createdByName ?? '').trim().slice(0, 100) || cleanActorName;
        const expRef = doc(collection(db, expensesPath));
        addBatch.set(expRef, {
          ownerUid: actor.uid,
          createdByUid: actor.uid,
          createdByName: safeCreator,
          date: exp.date,
          amount: exp.amount,
          paidById: exp.paidById,
          description: cleanDesc,
          category: exp.category,
          splitBetweenIds: exp.splitBetweenIds.slice(0, 8),
          createdAt: serverTimestamp(),
        });
      }
      await addBatch.commit();
    }

    const restoredPayments = freshState.settlementPayments ?? [];
    for (let i = 0; i < restoredPayments.length; i += 450) {
      const payBatch = writeBatch(db);
      for (const pay of restoredPayments.slice(i, i + 450)) {
        if (!pay.fromId || !pay.toId || pay.fromId === pay.toId || pay.amount <= 0) {
          continue;
        }
        const safeCreator =
          (pay.createdByName ?? '').trim().slice(0, 100) || cleanActorName;
        const payRef = doc(collection(db, settlementsPath));
        const payDoc: Record<string, unknown> = {
          monthKey: pay.monthKey,
          date: pay.date,
          fromId: pay.fromId,
          toId: pay.toId,
          amount: pay.amount,
          method: pay.method || 'Cash',
          createdByUid: actor.uid,
          createdByName: safeCreator,
          createdAt: serverTimestamp(),
        };
        if (pay.note && pay.note.trim()) {
          payDoc.note = pay.note.trim().slice(0, 160);
        }
        payBatch.set(payRef, payDoc);
      }
      await payBatch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, flatPath);
  }
}
