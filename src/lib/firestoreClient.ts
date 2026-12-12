import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAuth, inMemoryPersistence, type Auth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import { auth, firebaseConfigStatus } from './firebase';

const { config: firebaseConfig, databaseId: resolvedDatabaseId } = firebaseConfigStatus;
const app = auth.app;

function createFirestoreInstance(): Firestore {
  const settings = {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  };
  try {
    return resolvedDatabaseId
      ? initializeFirestore(app, settings, resolvedDatabaseId)
      : initializeFirestore(app, settings);
  } catch {
    return resolvedDatabaseId
      ? getFirestore(app, resolvedDatabaseId)
      : getFirestore(app);
  }
}

export const db = createFirestoreInstance();

/**
 * Creates a short-lived, memory-only secondary Firebase App so a Flat Admin can
 * provision member username/password accounts without signing out their own session.
 */
export function createEphemeralFirebaseContext(): {
  secondaryApp: FirebaseApp;
  secondaryAuth: Auth;
  secondaryDb: Firestore;
  cleanup: () => Promise<void>;
} {
  const secondaryApp = initializeApp(
    firebaseConfig,
    `flat-mess-provision-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  );
  const secondaryAuth = initializeAuth(secondaryApp, {
    persistence: inMemoryPersistence,
  });
  const secondaryDb = resolvedDatabaseId
    ? getFirestore(secondaryApp, resolvedDatabaseId)
    : getFirestore(secondaryApp);

  return {
    secondaryApp,
    secondaryAuth,
    secondaryDb,
    cleanup: async () => {
      await deleteApp(secondaryApp).catch(() => {});
    },
  };
}
