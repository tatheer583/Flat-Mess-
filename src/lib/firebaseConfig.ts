export const BUNDLED_DEMO_PROJECT_ID = 'gen-lang-client-0437245916';

export interface FirebaseWebConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId?: string;
  firestoreDatabaseId?: string;
}

export interface ResolvedFirebaseConfigResult {
  config: FirebaseWebConfig;
  databaseId: string | undefined;
  displayDatabaseId: string;
  source: 'env' | 'bundled-json';
  isDemoProject: boolean;
  hasPartialEnvConfig: boolean;
  missingEnvKeys: string[];
  isProductionBuild: boolean;
  productionDemoBlocked: boolean;
}

const REQUIRED_ENV_KEYS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_APP_ID',
] as const;

const PLACEHOLDER_RE = /^(your[_-]|replace[_-]|placeholder|example|demo-project)/i;

function cleanEnvValue(raw: string | undefined): string {
  return (raw ?? '').trim();
}

export function isDemoOrPlaceholderFirebaseConfig(
  config: Pick<FirebaseWebConfig, 'projectId' | 'apiKey' | 'appId' | 'authDomain'>,
): boolean {
  const pid = config.projectId.trim();
  const key = config.apiKey.trim();
  const appId = config.appId.trim();
  const authDomain = config.authDomain.trim();

  if (!pid || !key || !appId || !authDomain) {
    return true;
  }
  if (pid === BUNDLED_DEMO_PROJECT_ID) {
    return true;
  }
  return (
    PLACEHOLDER_RE.test(pid) ||
    PLACEHOLDER_RE.test(key) ||
    PLACEHOLDER_RE.test(appId) ||
    PLACEHOLDER_RE.test(authDomain)
  );
}

export function resolveFirebaseConfigFromEnv(params: {
  env: Record<string, string | undefined>;
  bundledConfig: FirebaseWebConfig;
  isProductionBuild: boolean;
}): ResolvedFirebaseConfigResult {
  const { env, bundledConfig, isProductionBuild } = params;

  const envApiKey = cleanEnvValue(env.VITE_FIREBASE_API_KEY);
  const envAuthDomain = cleanEnvValue(env.VITE_FIREBASE_AUTH_DOMAIN);
  const envProjectId = cleanEnvValue(env.VITE_FIREBASE_PROJECT_ID);
  const envAppId = cleanEnvValue(env.VITE_FIREBASE_APP_ID);
  const envStorageBucket = cleanEnvValue(env.VITE_FIREBASE_STORAGE_BUCKET);
  const envMessagingSenderId = cleanEnvValue(env.VITE_FIREBASE_MESSAGING_SENDER_ID);
  const envMeasurementId = cleanEnvValue(env.VITE_FIREBASE_MEASUREMENT_ID);
  const envDatabaseId = cleanEnvValue(env.VITE_FIREBASE_DATABASE_ID);
  const allowDemoInProd =
    cleanEnvValue(env.VITE_ALLOW_DEMO_FIREBASE).toLowerCase() === 'true';

  const requiredMap: Record<(typeof REQUIRED_ENV_KEYS)[number], string> = {
    VITE_FIREBASE_API_KEY: envApiKey,
    VITE_FIREBASE_AUTH_DOMAIN: envAuthDomain,
    VITE_FIREBASE_PROJECT_ID: envProjectId,
    VITE_FIREBASE_APP_ID: envAppId,
  };

  const anyEnvProvided =
    Boolean(
      envApiKey ||
        envAuthDomain ||
        envProjectId ||
        envAppId ||
        envStorageBucket ||
        envMessagingSenderId ||
        envMeasurementId ||
        envDatabaseId,
    );

  const missingEnvKeys = anyEnvProvided
    ? REQUIRED_ENV_KEYS.filter((k) => !requiredMap[k])
    : [];

  const allRequiredEnvPresent =
    Boolean(envApiKey && envAuthDomain && envProjectId && envAppId);

  const source: 'env' | 'bundled-json' = allRequiredEnvPresent
    ? 'env'
    : 'bundled-json';

  const config: FirebaseWebConfig = allRequiredEnvPresent
    ? {
        projectId: envProjectId,
        appId: envAppId,
        apiKey: envApiKey,
        authDomain: envAuthDomain,
        storageBucket: envStorageBucket || `${envProjectId}.firebasestorage.app`,
        messagingSenderId: envMessagingSenderId,
        measurementId: envMeasurementId || undefined,
        firestoreDatabaseId: envDatabaseId || undefined,
      }
    : {
        projectId: cleanEnvValue(bundledConfig.projectId),
        appId: cleanEnvValue(bundledConfig.appId),
        apiKey: cleanEnvValue(bundledConfig.apiKey),
        authDomain: cleanEnvValue(bundledConfig.authDomain),
        storageBucket: cleanEnvValue(bundledConfig.storageBucket),
        messagingSenderId: cleanEnvValue(bundledConfig.messagingSenderId),
        measurementId: cleanEnvValue(bundledConfig.measurementId) || undefined,
        firestoreDatabaseId:
          cleanEnvValue(bundledConfig.firestoreDatabaseId) || undefined,
      };

  const rawDbId = cleanEnvValue(config.firestoreDatabaseId);
  const databaseId = rawDbId && rawDbId !== '(default)' ? rawDbId : undefined;
  const displayDatabaseId = databaseId ?? '(default)';

  const hasPartialEnvConfig = anyEnvProvided && missingEnvKeys.length > 0;
  const isDemoProject = isDemoOrPlaceholderFirebaseConfig(config);
  const productionDemoBlocked =
    isProductionBuild && (isDemoProject || hasPartialEnvConfig) && !allowDemoInProd;

  return {
    config,
    databaseId,
    displayDatabaseId,
    source,
    isDemoProject,
    hasPartialEnvConfig,
    missingEnvKeys,
    isProductionBuild,
    productionDemoBlocked,
  };
}
