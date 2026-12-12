import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  LogOut,
  ShieldCheck,
  UserPlus,
  UtensilsCrossed,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  isValidFlatGroupId,
  loginIdentifierToAuthEmail,
  normalizeFlatId,
  normalizeInviteCode,
  validatePasswordStrength,
} from '../lib/groupAuth';
import { firebaseConfigStatus, firebaseProjectId } from '../lib/firebase';
import type { AppTheme } from '../lib/theme';
import { ThemeSwitcher } from './ThemeSwitcher';

export type LoginStage = 'signedOut' | 'needsGroup';

interface LoginViewProps {
  stage: LoginStage;
  theme?: AppTheme;
  onChangeTheme?: (next: AppTheme) => void;
  signedInLabel?: string;
  revokedFlatId?: string;
  busy: boolean;
  error: string;
  notice?: string;
  onClearError: () => void;
  onSignInWithPassword: (params: {
    identifier: string;
    password: string;
  }) => Promise<void>;
  onSignInWithGoogle: () => Promise<void>;
  onSendPasswordReset: (identifier: string) => Promise<void>;
  onJoinGroup: (params: {
    flatId: string;
    inviteCode: string;
    displayName: string;
    existingAccount?: boolean;
    identifier?: string;
    password?: string;
  }) => Promise<void | 'existing-login'>;
  onCreateGroup: (params: {
    flatName: string;
    flatId: string;
    displayName: string;
    identifier?: string;
    password?: string;
    includeSampleExpenses: boolean;
  }) => Promise<void>;
  onSignOut?: () => Promise<void>;
}

type AuthMode = 'signin' | 'join' | 'create';

// Password managers can update the inputs without firing React's change events.
function readLoginFields(form: HTMLFormElement) {
  const fields = new FormData(form);
  return {
    identifier: String(fields.get('username') ?? ''),
    password: String(fields.get('password') ?? ''),
    confirmation: String(fields.get('confirmPassword') ?? ''),
  };
}

function readInitialJoinParam(): string {
  if (typeof window === 'undefined') return '';
  try {
    const params = new URLSearchParams(window.location.search);
    const join = params.get('join') ?? '';
    return normalizeFlatId(join);
  } catch {
    return '';
  }
}

export function LoginView({
  stage,
  theme = 'normal',
  onChangeTheme,
  signedInLabel,
  revokedFlatId,
  busy,
  error,
  notice,
  onClearError,
  onSignInWithPassword,
  onSignInWithGoogle,
  onSendPasswordReset,
  onJoinGroup,
  onCreateGroup,
  onSignOut,
}: LoginViewProps) {
  const initialJoinId = useMemo(() => readInitialJoinParam(), []);
  const [mode, setMode] = useState<AuthMode>(() => {
    if (stage === 'needsGroup') return 'join';
    return initialJoinId ? 'join' : 'signin';
  });

  // Sign-in form state
  const [loginId, setLoginId] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPwd, setShowLoginPwd] = useState(false);

  // Join group form state
  const [joinFlatId, setJoinFlatId] = useState(initialJoinId);
  const [joinInviteCode, setJoinInviteCode] = useState('');
  const [joinDisplayName, setJoinDisplayName] = useState('');
  const [joinLoginId, setJoinLoginId] = useState('');
  const [existingAccount, setExistingAccount] = useState(() =>
    Boolean(initialJoinId) && new URLSearchParams(window.location.search).get('existing') === '1',
  );
  const [joinPassword, setJoinPassword] = useState('');
  const [joinConfirmPassword, setJoinConfirmPassword] = useState('');
  const [showJoinPwd, setShowJoinPwd] = useState(false);

  // Create flat (Admin) form state
  const [createFlatName, setCreateFlatName] = useState('Ghareeb Khana Mess');
  const [createFlatId, setCreateFlatId] = useState('ghareeb-khana-mess');
  const [flatIdManuallyEdited, setFlatIdManuallyEdited] = useState(false);
  const [createAdminName, setCreateAdminName] = useState('');
  const [createLoginId, setCreateLoginId] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [createConfirmPassword, setCreateConfirmPassword] = useState('');
  const [showCreatePwd, setShowCreatePwd] = useState(false);
  const [includeSampleExpenses, setIncludeSampleExpenses] = useState(false);

  const [localError, setLocalError] = useState('');

  useEffect(() => {
    if (stage === 'needsGroup' && mode === 'signin') {
      setMode('join');
    }
  }, [stage, mode]);

  const activePassword = mode === 'join' ? joinPassword : createPassword;
  const passwordStrength = useMemo(
    () => validatePasswordStrength(activePassword),
    [activePassword],
  );

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setLocalError('');
    onClearError();
  };

  const handleFlatNameChange = (value: string) => {
    setCreateFlatName(value);
    if (!flatIdManuallyEdited) {
      setCreateFlatId(normalizeFlatId(value) || 'flat-mess');
    }
  };

  const handleSubmitSignIn = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const { identifier, password } = readLoginFields(e.currentTarget);
    setLoginId(identifier);
    setLoginPassword(password);
    setLocalError('');
    onClearError();

    const parsed = loginIdentifierToAuthEmail(identifier);
    if (!parsed.ok) {
      setLocalError(parsed.error);
      return;
    }
    if (!password) {
      setLocalError('Enter your password.');
      return;
    }
    await onSignInWithPassword({ identifier, password });
  };

  const switchJoinAccount = (existing: boolean) => {
    setExistingAccount(existing);
    setJoinPassword('');
    setJoinConfirmPassword('');
    setShowJoinPwd(false);
    setLocalError('');
    onClearError();
  };

  const handleSubmitJoin = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLocalError('');
    onClearError();

    const cleanFlatId = normalizeFlatId(joinFlatId);
    if (!isValidFlatGroupId(cleanFlatId)) {
      setLocalError('Enter a valid Flat Group ID (e.g. ghareeb-khana-mess).');
      return;
    }
    const cleanCode = normalizeInviteCode(joinInviteCode);
    if (cleanCode.length < 6) {
      setLocalError('Enter the Group Invite Passcode from your Flat Admin.');
      return;
    }
    if (joinDisplayName.trim().length < 2) {
      setLocalError('Enter your name (at least 2 characters).');
      return;
    }

    if (stage === 'signedOut') {
      const { identifier, password, confirmation } = readLoginFields(e.currentTarget);
      setJoinLoginId(identifier);
      setJoinPassword(password);
      setJoinConfirmPassword(confirmation);
      const parsed = loginIdentifierToAuthEmail(identifier);
      if (!parsed.ok) {
        setLocalError(parsed.error);
        return;
      }
      const pwdCheck = validatePasswordStrength(password);
      if (!existingAccount && !pwdCheck.valid) {
        setLocalError(pwdCheck.error || 'Choose a stronger password.');
        return;
      }
      if (!existingAccount && password !== confirmation) {
        setLocalError('Passwords do not match.');
        return;
      }
      const result = await onJoinGroup({
        flatId: cleanFlatId,
        inviteCode: cleanCode,
        displayName: joinDisplayName.trim(),
        identifier,
        password,
        existingAccount,
      });
      if (result === 'existing-login') {
        switchJoinAccount(true);
        setLocalError('This login is already registered. Enter your current Flat Mess password to join, or choose a different login.');
        document.getElementById('join-password')?.focus();
      }
      return;
    }

    await onJoinGroup({
      flatId: cleanFlatId,
      inviteCode: cleanCode,
      displayName: joinDisplayName.trim(),
    });
  };

  const handleSubmitCreate = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError('');
    onClearError();

    if (createFlatName.trim().length < 2) {
      setLocalError('Enter your flat or mess group name.');
      return;
    }
    const cleanFlatId = normalizeFlatId(createFlatId);
    if (!isValidFlatGroupId(cleanFlatId)) {
      setLocalError(
        'Flat Group ID must be 3–48 lowercase letters, numbers, "-" or "_".',
      );
      return;
    }
    if (createAdminName.trim().length < 2) {
      setLocalError('Enter your name (Admin).');
      return;
    }

    if (stage === 'signedOut') {
      const parsed = loginIdentifierToAuthEmail(createLoginId);
      if (!parsed.ok) {
        setLocalError(parsed.error);
        return;
      }
      const pwdCheck = validatePasswordStrength(createPassword);
      if (!pwdCheck.valid) {
        setLocalError(pwdCheck.error || 'Choose a stronger password.');
        return;
      }
      if (createPassword !== createConfirmPassword) {
        setLocalError('Passwords do not match.');
        return;
      }
      await onCreateGroup({
        flatName: createFlatName.trim(),
        flatId: cleanFlatId,
        displayName: createAdminName.trim(),
        identifier: createLoginId,
        password: createPassword,
        includeSampleExpenses,
      });
      return;
    }

    await onCreateGroup({
      flatName: createFlatName.trim(),
      flatId: cleanFlatId,
      displayName: createAdminName.trim(),
      includeSampleExpenses,
    });
  };

  const handleResetPasswordClick = async (identifier: string) => {
    setLocalError('');
    onClearError();
    if (!identifier.includes('@')) {
      setLocalError(
        'Password reset emails work for accounts using a real email. For short group usernames, contact your Flat Admin.',
      );
      return;
    }
    await onSendPasswordReset(identifier);
  };

  const combinedError = localError || error;
  const authActionsDisabled = busy || firebaseConfigStatus.productionDemoBlocked;

  return (
    <div className="fm-login min-h-screen text-stone-900 flex flex-col justify-center px-4 py-5 sm:py-10">
      {onChangeTheme ? (
        <div className="w-full max-w-4xl mx-auto flex justify-end mb-3 lg:mb-6">
          <ThemeSwitcher theme={theme} onChange={onChangeTheme} />
        </div>
      ) : null}
      <div className="w-full max-w-4xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-10 items-center">
        {/* Left: Clean Editorial Brand Panel */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className="lg:col-span-5 space-y-3 lg:space-y-6"
        >
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl fm-btn-primary flex items-center justify-center shrink-0">
              <UtensilsCrossed className="w-5 h-5 text-white" aria-hidden="true" />
            </div>
            <div>

              <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-stone-900 leading-none">
                Ghareeb Khana Mess
              </h1>
            </div>
          </div>

          <p className="text-sm sm:text-base text-stone-600 leading-relaxed max-w-sm">
            Plan meals, check your cooking turn, and split household expenses.
          </p>

          {firebaseConfigStatus.hasPartialEnvConfig ? (
            <div
              role="alert"
              className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 space-y-1"
            >
              <p className="font-semibold">Firebase setup incomplete</p>
              <p className="leading-relaxed">
                Missing:{' '}
                <code className="font-mono font-semibold">
                  {firebaseConfigStatus.missingEnvKeys.join(', ')}
                </code>
              </p>
            </div>
          ) : firebaseConfigStatus.productionDemoBlocked ? (
            <div
              role="alert"
              className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 space-y-1"
            >
              <p className="font-semibold">Connect your Firebase project</p>
              <p className="leading-relaxed">
                Demo project (<code className="font-mono">{firebaseProjectId}</code>) is blocked in production. Add your Firebase config in{' '}
                <code className="font-mono">firebase-applet-config.json</code> or GitHub Variables.
              </p>
            </div>
          ) : firebaseConfigStatus.isDemoProject ? (
            <div className="rounded-xl border border-amber-300/80 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 space-y-1">
              <p className="font-semibold">Demo Mode (Local Dev)</p>
              <p className="leading-relaxed">
                Project: <code className="font-mono">{firebaseProjectId}</code>
              </p>
            </div>
          ) : null}
        </motion.section>

        {/* Right: Focused Member Login Card */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.04 }}
          className="lg:col-span-7 fm-card overflow-hidden"
        >
          {stage === 'needsGroup' ? (
            <div className="px-6 py-4 bg-[#F5EFE1] border-b border-[#E7DEC9] flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs">
                <p className="text-stone-500">Signed in as</p>
                <p className="font-semibold text-stone-900">{signedInLabel || 'Member'}</p>
              </div>
              {onSignOut ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onSignOut()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-xs font-medium text-stone-700 hover:bg-[#EFE7D4] cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Switch account</span>
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="p-6 sm:p-8 space-y-5">
            {revokedFlatId ? (
              <div
                role="alert"
                className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Your access to <strong className="font-mono">{revokedFlatId}</strong> is
                  inactive or was removed by the Flat Admin. Contact your Admin to restore access.
                </span>
              </div>
            ) : null}

            {stage === 'signedOut' && mode !== 'create' && (
              <div className="fm-entry-choice" role="group" aria-label="Account access">
                <button type="button" aria-pressed={mode === 'signin'} disabled={busy} onClick={() => switchMode('signin')}>Sign in</button>
                <button type="button" aria-pressed={mode === 'join'} disabled={busy} onClick={() => switchMode('join')}>Join with invite</button>
              </div>
            )}

            {notice ? (
              <div
                role="status"
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-[#1B4D3E] flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{notice}</span>
              </div>
            ) : null}

            {combinedError ? (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{combinedError}</span>
              </div>
            ) : null}

            {/* PRIMARY VIEW: PRIVATE MEMBER SIGN IN */}
            {stage === 'signedOut' && mode === 'signin' ? (
              <form onSubmit={(e) => void handleSubmitSignIn(e)} className="space-y-4">
                <div className="space-y-1">
                  <h2 className="text-xl font-bold text-stone-900">
                    Member sign-in
                  </h2>
                  <p className="text-xs text-stone-500">
                    Use your member username or email and your password.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="member-login-id"
                    className="block text-xs font-medium text-stone-700"
                  >
                    Username or email
                  </label>
                  <input
                    id="member-login-id"
                    name="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    type="text"
                    autoComplete="username"
                    autoFocus
                    required
                    placeholder="e.g. tatheer"
                    defaultValue={loginId}
                    onChange={(e) => setLoginId(e.target.value)}
                    className="w-full rounded-xl fm-input px-3.5 py-2.5 text-sm placeholder:text-stone-400"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="member-login-password"
                      className="block text-xs font-medium text-stone-700"
                    >
                      Password
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(e) => void handleResetPasswordClick(readLoginFields(e.currentTarget.form!).identifier)}
                      className="text-xs font-medium text-[#1B4D3E] hover:underline cursor-pointer"
                    >
                      Forgot?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="member-login-password"
                      name="password"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      type={showLoginPwd ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      placeholder="Enter your password"
                      defaultValue={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      className="w-full rounded-xl fm-input pl-3.5 pr-11 py-2.5 text-sm placeholder:text-stone-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPwd((v) => !v)}
                      aria-label={showLoginPwd ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-stone-500 hover:text-stone-800 cursor-pointer"
                    >
                      {showLoginPwd ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={authActionsDisabled}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl fm-btn-primary py-3 px-4 text-sm font-semibold disabled:opacity-60 cursor-pointer min-h-[46px]"
                >
                  <LogIn className="w-4 h-4" aria-hidden="true" />
                  <span>{busy ? 'Signing in...' : 'Sign In'}</span>
                </button>

                <div className="pt-4 border-t border-[#EDE4D1] flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">

                  <button
                    type="button"
                    disabled={authActionsDisabled}
                    onClick={() => void onSignInWithGoogle()}
                    className="text-stone-600 hover:text-stone-900 hover:underline cursor-pointer disabled:opacity-50"
                  >
                    Sign in with Google
                  </button>
                </div>
              </form>
            ) : null}

            {/* SECONDARY VIEW: MEMBER INVITE ACTIVATION */}
            {mode === 'join' ? (
              <form onSubmit={(e) => void handleSubmitJoin(e)} className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <h2 className="text-lg font-bold text-stone-900">
                      Join Your Flat
                    </h2>
                    <p className="text-xs text-stone-500">
                      Use the group ID and invite passcode your flat admin sent you.
                    </p>
                  </div>

                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="join-flat-id"
                      className="block text-xs font-medium text-stone-700"
                    >
                      Flat Group ID
                    </label>
                    <input
                      id="join-flat-id"
                      type="text"
                      required
                      placeholder="e.g. ghareeb-khana-mess"
                      value={joinFlatId}
                      onChange={(e) => setJoinFlatId(e.target.value)}
                      className="w-full rounded-xl border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm font-mono text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="join-invite-code"
                      className="block text-xs font-medium text-stone-700"
                    >
                      Invite Passcode
                    </label>
                    <input
                      id="join-invite-code"
                      type="text"
                      required
                      placeholder="e.g. FM-7K4P-9X2M"
                      value={joinInviteCode}
                      onChange={(e) => setJoinInviteCode(e.target.value.toUpperCase())}
                      className="w-full rounded-xl border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm font-mono uppercase tracking-wider text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="join-display-name"
                    className="block text-xs font-medium text-stone-700"
                  >
                    Your Name
                  </label>
                  <input
                    id="join-display-name"
                    type="text"
                    required
                    placeholder="e.g. Waqar"
                    value={joinDisplayName}
                    onChange={(e) => setJoinDisplayName(e.target.value)}
                    className="w-full rounded-xl border border-[#E7DEC9] bg-[#F5EFE1] px-3.5 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                  />
                </div>

                {stage === 'signedOut' ? (
                  <>
                    <div className="space-y-1">
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={existingAccount} disabled={busy}
                          onChange={e => switchJoinAccount(e.target.checked)} />
                        I already have a login
                      </label>
                      <label
                        htmlFor="join-login-id"
                        className="block text-xs font-medium text-stone-700"
                      >
                        {existingAccount ? 'Your Login Name or Email' : 'Choose Your Username (Login Name)'}
                      </label>
                      <input
                        id="join-login-id"
                        name="username"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        type="text"
                        autoComplete="username"
                        required
                        placeholder="e.g. waqar (lowercase, no spaces)"
                        disabled={busy}
                        value={joinLoginId}
                        onChange={(e) => setJoinLoginId(e.target.value)}
                        className="w-full rounded-xl border border-[#E7DEC9] bg-[#F5EFE1] px-3.5 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label
                          htmlFor="join-password"
                          className="block text-xs font-medium text-stone-700"
                        >
                          {existingAccount ? 'Your Existing Password' : 'Create Password'}
                        </label>
                        <div className="relative">
                          <input
                            id="join-password"
                            name="password"
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            type={showJoinPwd ? 'text' : 'password'}
                            autoComplete={existingAccount ? "current-password" : "new-password"}
                            required
                            placeholder={existingAccount ? "Enter your current password" : "Min 8 chars, letters + numbers"}
                            value={joinPassword}
                            onChange={(e) => setJoinPassword(e.target.value)}
                            className="w-full rounded-xl border border-[#E7DEC9] bg-[#F5EFE1] pl-3 pr-9 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowJoinPwd((v) => !v)}
                            aria-label={showJoinPwd ? 'Hide password' : 'Show password'}
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-stone-500 hover:text-stone-800 cursor-pointer"
                          >
                            {showJoinPwd ? (
                              <EyeOff className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <Eye className="w-4 h-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>

                      {!existingAccount && <div className="space-y-1">
                        <label
                          htmlFor="join-confirm-password"
                          className="block text-xs font-medium text-stone-700"
                        >
                          Confirm Password
                        </label>
                        <input
                          id="join-confirm-password"
                          name="confirmPassword"
                          type={showJoinPwd ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          placeholder="Re-enter password"
                          value={joinConfirmPassword}
                          onChange={(e) => setJoinConfirmPassword(e.target.value)}
                          className="w-full rounded-xl border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                        />
                      </div>}
                    </div>

                    {existingAccount && (
                      joinLoginId.includes('@') ? (
                        <button
                          type="button"
                          disabled={authActionsDisabled}
                          onClick={(e) => void handleResetPasswordClick(readLoginFields(e.currentTarget.form!).identifier)}
                          className="text-sm font-semibold underline cursor-pointer disabled:opacity-60"
                        >
                          Email me a password reset link
                        </button>
                      ) : (
                        <p className="text-xs text-stone-600">Forgot your username password? Ask your flat admin for help.</p>
                      )
                    )}

                    {!existingAccount && joinPassword ? (
                      <PasswordStrengthBar
                        score={passwordStrength.score}
                        label={passwordStrength.label}
                      />
                    ) : null}
                  </>
                ) : null}

                <button
                  type="submit"
                  disabled={authActionsDisabled}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#1B4D3E] text-white py-2.5 px-4 text-sm font-semibold hover:bg-[#143B2F] transition-colors disabled:opacity-60 cursor-pointer min-h-[44px]"
                >
                  <UserPlus className="w-4 h-4" aria-hidden="true" />
                  <span>{busy ? 'Please wait...' : stage === 'signedOut' && existingAccount ? 'Sign in and join flat' : 'Join flat'}</span>
                </button>
              </form>
            ) : null}

            {/* SECONDARY VIEW: FIRST-TIME ADMIN SETUP */}
            {mode === 'create' ? (
              <form onSubmit={(e) => void handleSubmitCreate(e)} className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <h2 className="text-lg font-semibold text-stone-900">
                      First-Time Admin Setup
                    </h2>
                    <p className="text-xs text-stone-500">
                      Create your flat group once, then add logins for all 5 flatmates inside the Group tab.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => switchMode(stage === 'signedOut' ? 'signin' : 'join')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1B4D3E] hover:underline shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{stage === 'signedOut' ? 'Back to Login' : 'Join instead'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="create-flat-name"
                      className="block text-xs font-medium text-stone-700"
                    >
                      Flat / Mess Name
                    </label>
                    <input
                      id="create-flat-name"
                      type="text"
                      required
                      placeholder="e.g. Ghareeb Khana Mess"
                      value={createFlatName}
                      onChange={(e) => handleFlatNameChange(e.target.value)}
                      className="w-full rounded-xl border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="create-flat-id"
                      className="block text-xs font-medium text-stone-700"
                    >
                      Unique Flat Group ID
                    </label>
                    <input
                      id="create-flat-id"
                      type="text"
                      required
                      placeholder="e.g. ghareeb-khana-mess"
                      value={createFlatId}
                      onChange={(e) => {
                        setFlatIdManuallyEdited(true);
                        setCreateFlatId(e.target.value);
                      }}
                      className="w-full rounded-xl border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm font-mono text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="create-admin-name"
                    className="block text-xs font-medium text-stone-700"
                  >
                    Your Name (Admin)
                  </label>
                  <input
                    id="create-admin-name"
                    type="text"
                    required
                    placeholder="e.g. Tatheer"
                    value={createAdminName}
                    onChange={(e) => setCreateAdminName(e.target.value)}
                    className="w-full rounded-xl border border-[#E7DEC9] bg-[#F5EFE1] px-3.5 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                  />
                </div>

                {stage === 'signedOut' ? (
                  <>
                    <div className="space-y-1">
                      <label
                        htmlFor="create-login-id"
                        className="block text-xs font-medium text-stone-700"
                      >
                        Admin Username (Login Name)
                      </label>
                      <input
                        id="create-login-id"
                        type="text"
                        autoComplete="username"
                        required
                        placeholder="e.g. tatheer"
                        value={createLoginId}
                        onChange={(e) => setCreateLoginId(e.target.value)}
                        className="w-full rounded-xl border border-[#E7DEC9] bg-[#F5EFE1] px-3.5 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label
                          htmlFor="create-password"
                          className="block text-xs font-medium text-stone-700"
                        >
                          Admin Password
                        </label>
                        <div className="relative">
                          <input
                            id="create-password"
                            type={showCreatePwd ? 'text' : 'password'}
                            autoComplete="new-password"
                            required
                            placeholder="Min 8 chars, letters + numbers"
                            value={createPassword}
                            onChange={(e) => setCreatePassword(e.target.value)}
                            className="w-full rounded-xl border border-[#E7DEC9] bg-[#F5EFE1] pl-3 pr-9 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowCreatePwd((v) => !v)}
                            aria-label={showCreatePwd ? 'Hide password' : 'Show password'}
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-stone-500 hover:text-stone-800 cursor-pointer"
                          >
                            {showCreatePwd ? (
                              <EyeOff className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <Eye className="w-4 h-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="create-confirm-password"
                          className="block text-xs font-medium text-stone-700"
                        >
                          Confirm Password
                        </label>
                        <input
                          id="create-confirm-password"
                          type={showCreatePwd ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          placeholder="Re-enter password"
                          value={createConfirmPassword}
                          onChange={(e) => setCreateConfirmPassword(e.target.value)}
                          className="w-full rounded-xl border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                        />
                      </div>
                    </div>

                    {createPassword ? (
                      <PasswordStrengthBar
                        score={passwordStrength.score}
                        label={passwordStrength.label}
                      />
                    ) : null}
                  </>
                ) : null}

                <label className="flex items-start gap-2.5 text-xs text-stone-600 cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={includeSampleExpenses}
                    onChange={(e) => setIncludeSampleExpenses(e.target.checked)}
                    className="mt-0.5 accent-[#1B4D3E]"
                  />
                  <span>
                    Pre-fill sample expenses for testing (uncheck to start with a clean ledger)
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={authActionsDisabled}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#1B4D3E] text-white py-2.5 px-4 text-sm font-semibold hover:bg-[#143B2F] transition-colors disabled:opacity-60 cursor-pointer min-h-[44px]"
                >
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>{busy ? 'Creating flat group...' : 'Create Flat Group'}</span>
                </button>
              </form>
            ) : null}
          </div>
        </motion.section>
      </div>
    </div>
  );
}

function PasswordStrengthBar({
  score,
  label,
}: {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
}) {
  const color =
    score >= 4
      ? 'bg-[#1B4D3E]'
      : score === 3
        ? 'bg-emerald-600'
        : score === 2
          ? 'bg-amber-500'
          : 'bg-red-500';
  return (
    <div className="space-y-1">
      <div className="grid grid-cols-4 gap-1.5">
        {[1, 2, 3, 4].map((step) => (
          <div
            key={step}
            className={`h-1.5 rounded-full transition-colors ${
              score >= step ? color : 'bg-[#E7DEC9]'
            }`}
          />
        ))}
      </div>
      <p className="text-[11px] text-stone-500">
        Password strength: <span className="font-medium text-stone-700">{label}</span>
      </p>
    </div>
  );
}
