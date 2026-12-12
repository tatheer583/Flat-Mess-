import type {
  Expense,
  Flatmate,
  GroupRole,
  MealAttendanceMap,
} from './types.ts';

export const DEFAULT_AUTH_EMAIL_DOMAIN = 'members.flatmess.app';

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const FLAT_ID_RE = /^[a-z0-9][a-z0-9_-]{1,46}[a-z0-9]$/;
const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function getAuthEmailDomain(): string {
  const configured =
    typeof import.meta !== 'undefined'
      ? (
          import.meta as { env?: { VITE_AUTH_EMAIL_DOMAIN?: string } }
        ).env?.VITE_AUTH_EMAIL_DOMAIN?.trim()
      : '';
  return configured && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(configured)
    ? configured.toLowerCase()
    : DEFAULT_AUTH_EMAIL_DOMAIN;
}

export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '');
}

export function generateReplacementUsername(displayName: string): string {
  const base = normalizeUsername(displayName)
    .replace(/^[^a-z0-9]+/, '')
    .slice(0, 25)
    .replace(/[^a-z0-9]+$/, '') || 'member';
  const suffix = generateInviteCode().slice(-4).toLowerCase();
  return base + '.' + suffix;
}

export function loginIdentifierToAuthEmail(
  rawIdentifier: string,
  domain: string = getAuthEmailDomain(),
):
  | { ok: true; email: string; username: string; isDirectEmail: boolean }
  | { ok: false; error: string } {
  const trimmed = rawIdentifier.trim().toLowerCase();
  if (!trimmed) {
    return { ok: false, error: 'Enter your member login name or email.' };
  }

  if (trimmed.includes('@')) {
    if (!EMAIL_RE.test(trimmed) || trimmed.length > 254) {
      return { ok: false, error: 'Enter a valid email address.' };
    }
    const localPart = trimmed.split('@')[0] || 'member';
    return {
      ok: true,
      email: trimmed,
      username: localPart.slice(0, 32),
      isDirectEmail: true,
    };
  }

  const normalized = normalizeUsername(trimmed);
  if (normalized.length < 3 || normalized.length > 32) {
    return {
      ok: false,
      error: 'Login name must be 3 to 32 characters (letters, numbers, ".", "_", "-").',
    };
  }
  if (!USERNAME_RE.test(normalized)) {
    return {
      ok: false,
      error: 'Login name must start and end with a letter or number.',
    };
  }

  return {
    ok: true,
    email: `${normalized}@${domain}`,
    username: normalized,
    isDirectEmail: false,
  };
}

export function formatLoginNameFromEmail(
  email: string | null | undefined,
  domain: string = getAuthEmailDomain(),
): string {
  const clean = (email ?? '').trim().toLowerCase();
  if (!clean) return 'member';
  const suffix = `@${domain.toLowerCase()}`;
  if (clean.endsWith(suffix)) {
    return clean.slice(0, -suffix.length);
  }
  return clean;
}

export interface PasswordValidation {
  valid: boolean;
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Empty' | 'Weak' | 'Fair' | 'Good' | 'Strong';
  error?: string;
}

export function validatePasswordStrength(password: string): PasswordValidation {
  if (!password) {
    return {
      valid: false,
      score: 0,
      label: 'Empty',
      error: 'Enter a password.',
    };
  }

  const hasLength = password.length >= 8;
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasMixedOrSymbol =
    (/[a-z]/.test(password) && /[A-Z]/.test(password)) ||
    /[^a-zA-Z0-9]/.test(password);

  let score = 0;
  if (hasLength) score += 1;
  if (hasLetter && hasNumber) score += 1;
  if (hasMixedOrSymbol) score += 1;
  if (password.length >= 12) score += 1;

  if (!hasLength) {
    return {
      valid: false,
      score: 1,
      label: 'Weak',
      error: 'Password must be at least 8 characters long.',
    };
  }

  if (!hasLetter || !hasNumber) {
    return {
      valid: false,
      score: 1,
      label: 'Weak',
      error: 'Include at least one letter and one number in your password.',
    };
  }

  const labels: Record<number, PasswordValidation['label']> = {
    1: 'Weak',
    2: 'Fair',
    3: 'Good',
    4: 'Strong',
  };

  return {
    valid: true,
    score: Math.min(4, Math.max(2, score)) as 2 | 3 | 4,
    label: labels[Math.min(4, Math.max(2, score))],
  };
}

export function normalizeFlatId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned;
}

export function isValidFlatGroupId(flatId: string): boolean {
  return FLAT_ID_RE.test(flatId);
}

export function normalizeInviteCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function generateInviteCode(): string {
  const pickChars = (count: number): string => {
    const bytes = new Uint8Array(count);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < count; i += 1) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    let out = '';
    for (let i = 0; i < count; i += 1) {
      out += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
    }
    return out;
  };
  return `FM-${pickChars(4)}-${pickChars(4)}`;
}

/**
 * Generates a unique, strong, easy-to-read password for a flatmate
 * (e.g. "Flat-7K4P-83" — 12 chars, upper+lower+digits+hyphen, no 0/O/1/I/L confusion).
 */
export function generateUniqueMemberPassword(): string {
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const digits = '23456789';
  const randomIndex = (max: number): number => {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const arr = new Uint8Array(1);
      crypto.getRandomValues(arr);
      return arr[0] % max;
    }
    return Math.floor(Math.random() * max);
  };
  const pick = (pool: string, count: number): string => {
    let out = '';
    for (let i = 0; i < count; i += 1) {
      out += pool[randomIndex(pool.length)];
    }
    return out;
  };
  return `Flat-${pick(letters, 2)}${pick(digits, 2)}-${pick(letters, 1)}${pick(digits, 2)}`;
}

export function formatMemberCredentialsWhatsAppMessage(params: {
  flatName: string;
  memberName: string;
  username: string;
  password: string;
  appUrl: string;
}): string {
  return [
    `Salam ${params.memberName}!`,
    `Your *${params.flatName}* login is ready:`,
    '',
    `Link: ${params.appUrl}`,
    `Username: *${params.username}*`,
    `Password: *${params.password}*`,
    '',
    '_You can change your password anytime in the Group tab._',
  ].join('\n');
}

export function canModifyExpense(
  expense: Pick<Expense, 'createdByUid'>,
  currentUid: string | null | undefined,
  role: GroupRole | null | undefined,
): boolean {
  if (role === 'admin') return true;
  if (!currentUid) return false;
  return Boolean(expense.createdByUid && expense.createdByUid === currentUid);
}

export function canManageWorkspaceSettings(
  role: GroupRole | null | undefined,
): boolean {
  return role === 'admin';
}

export function getEatingFlatmateIds(
  flatmates: Flatmate[],
  attendance: MealAttendanceMap | undefined,
  dateIso: string,
): string[] {
  const dayMap = attendance?.[dateIso];
  if (!dayMap) {
    return flatmates.map((f) => f.id);
  }
  return flatmates
    .filter((f) => dayMap[f.id] !== false)
    .map((f) => f.id);
}

export function matchFlatmateByName(
  flatmates: Flatmate[],
  displayName: string | null | undefined,
  username?: string | null,
): Flatmate | null {
  const candidates = [displayName, username]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());

  for (const cand of candidates) {
    const firstWord = cand.split(/[\s._-]+/)[0];
    const exact = flatmates.find((f) => f.name.trim().toLowerCase() === cand);
    if (exact) return exact;
    if (firstWord && firstWord.length >= 2) {
      const partial = flatmates.find(
        (f) => f.name.trim().toLowerCase() === firstWord,
      );
      if (partial) return partial;
    }
  }
  return null;
}

export function formatGroupInviteWhatsAppMessage(params: {
  flatName: string;
  flatId: string;
  inviteCode: string;
  appUrl: string;
  adminName: string;
  existingLogin?: string;
}): string {
  return [
    `*${params.flatName} — Member Access Invite*`,
    `Invited by: ${params.adminName}`,
    '',
    `1. Open Flat Mess: ${params.appUrl}`,
    '2. Tap *"Join with invite"*',
    `3. Flat Group ID: *${params.flatId}*`,
    `4. Invite Passcode: *${params.inviteCode}*`,
    params.existingLogin
      ? '5. Select *I already have a login* and enter ' + params.existingLogin + ' with your current password.'
      : '5. Choose a new login or select *I already have a login* to use your current password.',
    '',
    '_Keep this invite passcode inside our flat group only._',
  ].join('\n');
}
