import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
} from 'firebase/auth';
import bundledFirebaseConfig from '../../firebase-applet-config.json';
import {
  resolveFirebaseConfigFromEnv,
  type ResolvedFirebaseConfigResult,
} from './firebaseConfig';

function readViteEnv(): Record<string, string | undefined> {
  if (typeof import.meta === 'undefined') return {};
  return (
    (import.meta as { env?: Record<string, string | undefined> }).env ?? {}
  );
}

function isViteProd(): boolean {
  if (typeof import.meta === 'undefined') return false;
  return Boolean((import.meta as { env?: { PROD?: boolean } }).env?.PROD);
}

export const firebaseConfigStatus: ResolvedFirebaseConfigResult =
  resolveFirebaseConfigFromEnv({
    env: readViteEnv(),
    bundledConfig: bundledFirebaseConfig,
    isProductionBuild: isViteProd(),
  });

const { config: firebaseConfig } =
  firebaseConfigStatus;

if (typeof console !== 'undefined') {
  if (firebaseConfigStatus.hasPartialEnvConfig) {
    console.warn(
      `[Flat Mess] Partial VITE_FIREBASE_* configuration detected. Missing required variables: ${firebaseConfigStatus.missingEnvKeys.join(', ')}. Falling back to bundled config (${firebaseConfig.projectId}).`,
    );
  } else if (firebaseConfigStatus.isDemoProject) {
    console.warn(
      `[Flat Mess] Running with bundled demo Firebase project (${firebaseConfig.projectId}). Configure your own Firebase project via .env / GitHub Actions Variables or firebase-applet-config.json before production use.`,
    );
  }
}

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const firebaseProjectId = firebaseConfig.projectId;
export const isUsingBundledDemoProject = firebaseConfigStatus.isDemoProject;

void setPersistence(auth, browserLocalPersistence).catch(() => {
  // Fallback to default persistence in restricted storage contexts
});

export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isOfflineOrUnavailableError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code).toLowerCase()
      : '';
  const msg =
    error instanceof Error
      ? error.message.toLowerCase()
      : String(error).toLowerCase();

  return (
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    code === 'auth/network-request-failed' ||
    msg.includes('client is offline') ||
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('network error') ||
    msg.includes('unavailable')
  );
}

export function isPermissionDeniedError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code).toLowerCase()
      : '';
  const msg =
    error instanceof Error
      ? error.message.toLowerCase()
      : String(error).toLowerCase();

  return (
    code === 'permission-denied' ||
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions')
  );
}

export function formatAuthErrorMessage(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const hostname =
    typeof window !== 'undefined' ? window.location.hostname : 'this domain';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect login name or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'That login name or email is already registered. Sign in instead or choose another login name.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 8 characters with letters and numbers.';
    case 'auth/invalid-email':
      return 'Enter a valid member login name (3+ letters/numbers) or email address.';
    case 'auth/too-many-requests':
      return 'Too many login attempts. Please wait a few minutes before trying again.';
    case 'auth/operation-not-allowed':
      return `Email/Password sign-in is not enabled in Firebase Console for "${firebaseProjectId}". Enable Authentication → Sign-in method → Email/Password.`;
    case 'auth/requires-recent-login':
      return 'Please re-enter your current password or sign in again before making this security change.';
    case 'auth/unauthorized-domain':
      return `Sign-in is blocked for "${hostname}". Add "${hostname}" under Authorized Domains in Firebase Console for project "${firebaseProjectId}".`;
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Redirecting to Google Sign-In...';
    case 'auth/network-request-failed':
      return 'Network error while connecting to authentication service. Check your internet connection and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled by the administrator.';
    default:
      if (error instanceof Error && error.message) {
        return error.message;
      }
      return 'Authentication failed. Please try again.';
  }
}

export function formatFirestoreErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  if (isPermissionDeniedError(error)) {
    return 'Access denied by group security rules. Verify your Group ID, Invite Passcode, and active membership (or publish updated firestore.rules).';
  }
  if (isOfflineOrUnavailableError(error)) {
    return 'Cloud sync is currently offline. Your changes are queued locally and will sync automatically when reconnected.';
  }
  if (lower.includes('unauthenticated')) {
    return 'Your sign-in session expired. Please sign in again.';
  }
  return raw || 'Cloud Firestore sync failed.';
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', errInfo);
  throw new Error(formatFirestoreErrorMessage(error));
}
