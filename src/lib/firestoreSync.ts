import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  formatFirestoreErrorMessage,
  handleFirestoreError,
  OperationType,
} from './firebase';
import type {
  ChatMessageItem,
  DayMenu,
  Expense,
  Flatmate,
  MessState,
  ReminderConfig,
} from './types';

function workspaceIdForUser(uid: string): string {
  const safe = uid.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
  return `flat_${safe}`;
}

function timestampToIso(value: unknown, fallbackIso: string): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  return fallbackIso;
}

export async function syncUserProfile(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: (user.email ?? '').slice(0, 254),
        displayName: (user.displayName ?? 'Flatmate').slice(0, 100),
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        email: (user.email ?? '').slice(0, 254),
        displayName: (user.displayName ?? 'Flatmate').slice(0, 100),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function ensureUserWorkspace(
  uid: string,
  seedState: MessState,
): Promise<string> {
  const flatId = workspaceIdForUser(uid);
  const flatPath = `flats/${flatId}`;
  const flatRef = doc(db, 'flats', flatId);

  let exists = false;
  try {
    const snap = await getDoc(flatRef);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, flatPath);
  }

  if (!exists) {
    try {
      await setDoc(flatRef, {
        ownerUid: uid,
        flatName: seedState.flatName.slice(0, 80),
        currency: seedState.currency.slice(0, 10),
        monthlyBudgetLimit: seedState.monthlyBudgetLimit,
        rotaStartDate: seedState.rotaStartDate,
        flatmates: seedState.flatmates.slice(0, 8),
        weeklyMenu: seedState.weeklyMenu.slice(0, 7),
        cookOverrides: seedState.cookOverrides,
        reminderConfig: seedState.reminderConfig,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const batch = writeBatch(db);
      for (const exp of seedState.expenses) {
        const expRef = doc(collection(db, `flats/${flatId}/expenses`));
        batch.set(expRef, {
          ownerUid: uid,
          date: exp.date,
          amount: exp.amount,
          paidById: exp.paidById,
          description: exp.description.slice(0, 200),
          category: exp.category,
          splitBetweenIds: exp.splitBetweenIds.slice(0, 8),
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, flatPath);
    }
  }
  return flatId;
}

export function subscribeUserWorkspace(
  uid: string,
  fallbackState: MessState,
  onWorkspaceUpdate: (patch: Partial<MessState>) => void,
  onExpensesUpdate: (expenses: Expense[]) => void,
  onChatUpdate: (messages: ChatMessageItem[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const flatId = workspaceIdForUser(uid);
  const flatPath = `flats/${flatId}`;
  const expensesPath = `flats/${flatId}/expenses`;
  const chatPath = `flats/${flatId}/chatMessages`;

  const reportListenerError = (error: unknown, op: OperationType, path: string) => {
    console.error('Firestore listener error:', { op, path, error });
    if (onError) {
      onError(new Error(formatFirestoreErrorMessage(error)));
    }
  };

  const unsubFlat = onSnapshot(
    doc(db, 'flats', flatId),
    (snapshot) => {
      if (!snapshot.exists()) return;
      const data = snapshot.data();
      onWorkspaceUpdate({
        flatName: typeof data.flatName === 'string' ? data.flatName : fallbackState.flatName,
        currency: typeof data.currency === 'string' ? data.currency : fallbackState.currency,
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
        cookOverrides:
          data.cookOverrides && typeof data.cookOverrides === 'object'
            ? (data.cookOverrides as Record<string, string>)
            : {},
        reminderConfig:
          data.reminderConfig && typeof data.reminderConfig === 'object'
            ? {
                ...fallbackState.reminderConfig,
                ...(data.reminderConfig as Partial<ReminderConfig>),
              }
            : fallbackState.reminderConfig,
      });
    },
    (error) => {
      reportListenerError(error, OperationType.GET, flatPath);
    },
  );

  const expensesQuery = query(
    collection(db, expensesPath),
    where('ownerUid', '==', uid),
  );

  const unsubExpenses = onSnapshot(
    expensesQuery,
    (snapshot) => {
      const items: Expense[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          date: String(d.date ?? ''),
          amount: Number(d.amount ?? 0),
          paidById: String(d.paidById ?? ''),
          description: String(d.description ?? ''),
          category: d.category as Expense['category'],
          splitBetweenIds: Array.isArray(d.splitBetweenIds)
            ? (d.splitBetweenIds as string[])
            : [],
          createdAt: timestampToIso(
            d.createdAt,
            typeof d.date === 'string' && d.date
              ? `${d.date}T00:00:00.000Z`
              : '1970-01-01T00:00:00.000Z',
          ),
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

  const chatQuery = query(
    collection(db, chatPath),
    where('ownerUid', '==', uid),
  );

  const unsubChat = onSnapshot(
    chatQuery,
    (snapshot) => {
      const msgs: ChatMessageItem[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          role: d.role === 'model' ? 'model' : 'user',
          assistantRole: d.assistantRole === 'budget' ? 'budget' : 'chef',
          text: String(d.text ?? ''),
          createdAt: timestampToIso(d.createdAt, '9999-12-31T23:59:59.999Z'),
        };
      });
      msgs.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      onChatUpdate(msgs);
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, chatPath);
    },
  );

  return () => {
    unsubFlat();
    unsubExpenses();
    unsubChat();
  };
}

export async function updateWorkspaceInFirestore(
  uid: string,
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
      | 'reminderConfig'
    >
  >,
): Promise<void> {
  const flatId = workspaceIdForUser(uid);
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

export async function addExpenseInFirestore(
  uid: string,
  payload: Omit<Expense, 'id' | 'createdAt'>,
): Promise<void> {
  const flatId = workspaceIdForUser(uid);
  const path = `flats/${flatId}/expenses`;
  try {
    await addDoc(collection(db, path), {
      ownerUid: uid,
      date: payload.date,
      amount: payload.amount,
      paidById: payload.paidById,
      description: payload.description.slice(0, 200),
      category: payload.category,
      splitBetweenIds: payload.splitBetweenIds.slice(0, 8),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateExpenseInFirestore(
  uid: string,
  expenseId: string,
  payload: Omit<Expense, 'id' | 'createdAt'>,
): Promise<void> {
  const flatId = workspaceIdForUser(uid);
  const path = `flats/${flatId}/expenses/${expenseId}`;
  try {
    await updateDoc(doc(db, 'flats', flatId, 'expenses', expenseId), {
      date: payload.date,
      amount: payload.amount,
      paidById: payload.paidById,
      description: payload.description.slice(0, 200),
      category: payload.category,
      splitBetweenIds: payload.splitBetweenIds.slice(0, 8),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteExpenseInFirestore(
  uid: string,
  expenseId: string,
): Promise<void> {
  const flatId = workspaceIdForUser(uid);
  const path = `flats/${flatId}/expenses/${expenseId}`;
  try {
    await deleteDoc(doc(db, 'flats', flatId, 'expenses', expenseId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addChatMessageInFirestore(
  uid: string,
  msg: Omit<ChatMessageItem, 'id' | 'createdAt'>,
): Promise<void> {
  const flatId = workspaceIdForUser(uid);
  const path = `flats/${flatId}/chatMessages`;
  try {
    await addDoc(collection(db, path), {
      ownerUid: uid,
      role: msg.role,
      assistantRole: msg.assistantRole ?? 'chef',
      text: msg.text.slice(0, 8000),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function clearChatMessagesInFirestore(uid: string): Promise<void> {
  const flatId = workspaceIdForUser(uid);
  const path = `flats/${flatId}/chatMessages`;
  try {
    const q = query(collection(db, path), where('ownerUid', '==', uid));
    const snap = await getDocs(q);
    for (let i = 0; i < snap.docs.length; i += 450) {
      const batch = writeBatch(db);
      snap.docs.slice(i, i + 450).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function resetWorkspaceInFirestore(
  uid: string,
  freshState: MessState,
): Promise<void> {
  const flatId = workspaceIdForUser(uid);
  const flatPath = `flats/${flatId}`;
  const expensesPath = `flats/${flatId}/expenses`;
  try {
    await updateDoc(doc(db, 'flats', flatId), {
      flatName: freshState.flatName.slice(0, 80),
      currency: freshState.currency.slice(0, 10),
      monthlyBudgetLimit: freshState.monthlyBudgetLimit,
      rotaStartDate: freshState.rotaStartDate,
      flatmates: freshState.flatmates.slice(0, 8),
      weeklyMenu: freshState.weeklyMenu.slice(0, 7),
      cookOverrides: freshState.cookOverrides,
      reminderConfig: freshState.reminderConfig,
      updatedAt: serverTimestamp(),
    });

    const existingSnap = await getDocs(
      query(collection(db, expensesPath), where('ownerUid', '==', uid)),
    );
    for (let i = 0; i < existingSnap.docs.length; i += 450) {
      const delBatch = writeBatch(db);
      existingSnap.docs.slice(i, i + 450).forEach((d) => delBatch.delete(d.ref));
      await delBatch.commit();
    }
    for (let i = 0; i < freshState.expenses.length; i += 450) {
      const addBatch = writeBatch(db);
      for (const exp of freshState.expenses.slice(i, i + 450)) {
        const expRef = doc(collection(db, expensesPath));
        addBatch.set(expRef, {
          ownerUid: uid,
          date: exp.date,
          amount: exp.amount,
          paidById: exp.paidById,
          description: exp.description.slice(0, 200),
          category: exp.category,
          splitBetweenIds: exp.splitBetweenIds.slice(0, 8),
          createdAt: serverTimestamp(),
        });
      }
      await addBatch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, flatPath);
  }
}
