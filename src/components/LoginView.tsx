import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  ShieldCheck,
  UserPlus,
  Users,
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

export type LoginStage = 'signedOut' | 'needsGroup';

interface LoginViewProps {
  stage: LoginStage;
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
    identifier?: string;
    password?: string;
  }) => Promise<void>;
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
  const [joinPassword, setJoinPassword] = useState('');
  const [joinConfirmPassword, setJoinConfirmPassword] = useState('');
  const [showJoinPwd, setShowJoinPwd] = useState(false);

  // Create flat (Admin) form state
  const [createFlatName, setCreateFlatName] = useState('Flat 4B Mess');
  const [createFlatId, setCreateFlatId] = useState('flat-4b-mess');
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

  const handleSubmitSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError('');
    onClearError();

    const parsed = loginIdentifierToAuthEmail(loginId);
    if (!parsed.ok) {
      setLocalError(parsed.error);
      return;
    }
    if (!loginPassword) {
      setLocalError('Enter your password.');
      return;
    }
    await onSignInWithPassword({
      identifier: loginId,
      password: loginPassword,
    });
  };

  const handleSubmitJoin = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError('');
    onClearError();

    const cleanFlatId = normalizeFlatId(joinFlatId);
    if (!isValidFlatGroupId(cleanFlatId)) {
      setLocalError('Enter a valid Flat Group ID (e.g. flat-4b-mess).');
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
      const parsed = loginIdentifierToAuthEmail(joinLoginId);
      if (!parsed.ok) {
        setLocalError(parsed.error);
        return;
      }
      const pwdCheck = validatePasswordStrength(joinPassword);
      if (!pwdCheck.valid) {
        setLocalError(pwdCheck.error || 'Choose a stronger password.');
        return;
      }
      if (joinPassword !== joinConfirmPassword) {
        setLocalError('Passwords do not match.');
        return;
      }
      await onJoinGroup({
        flatId: cleanFlatId,
        inviteCode: cleanCode,
        displayName: joinDisplayName.trim(),
        identifier: joinLoginId,
        password: joinPassword,
      });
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

  const handleResetPasswordClick = async () => {
    setLocalError('');
    onClearError();
    if (!loginId.includes('@')) {
      setLocalError(
        'Password reset emails work for accounts using a real email. For short group usernames, contact your Flat Admin.',
      );
      return;
    }
    await onSendPasswordReset(loginId);
  };

  const combinedError = localError || error;
  const authActionsDisabled = busy || firebaseConfigStatus.productionDemoBlocked;

  return (
    <div className="min-h-screen bg-[#FBF6EB] text-stone-900 flex flex-col justify-center px-4 py-10">
      <div className="w-full max-w-4xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left: Private Group Brand & Security Trust */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="lg:col-span-5 space-y-6"
        >
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#FFFDF9] border border-[#E7DEC9] text-xs font-medium text-[#1B4D3E]">
            <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Private Flat Members Only</span>
          </div>

          <div className="space-y-3">
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-stone-900">
              Flat Mess
            </h1>
            <p className="text-sm sm:text-base text-stone-600 leading-relaxed">
              This workspace is private to our flat group. Enter your assigned{' '}
              <strong className="text-stone-800">username</strong> and{' '}
              <strong className="text-stone-800">password</strong> to view today&apos;s
              cook, attendance, groceries, and monthly mess ledger.
            </p>
          </div>

          <ul className="space-y-3 text-xs sm:text-sm text-stone-700">
            <li className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#1B4D3E] mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                <strong className="text-stone-900">Members-only access:</strong>{' '}
                Outsiders cannot view our menu, expenses, or phone numbers.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Users className="w-4 h-4 text-[#1B4D3E] mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                <strong className="text-stone-900">5 personal logins, 1 live flat:</strong>{' '}
                Each roommate logs in with their own password and stays synced in real time.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <KeyRound className="w-4 h-4 text-[#1B4D3E] mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                <strong className="text-stone-900">Server-verified security:</strong>{' '}
                Passwords are verified by Firebase Auth — never stored in browser code.
              </span>
            </li>
          </ul>

          {firebaseConfigStatus.hasPartialEnvConfig ? (
            <div
              role="alert"
              className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 space-y-1"
            >
              <p className="font-semibold">Incomplete Firebase environment configuration</p>
              <p className="leading-relaxed">
                Missing required <code className="font-mono">VITE_FIREBASE_*</code> keys:{' '}
                <code className="font-mono font-semibold">
                  {firebaseConfigStatus.missingEnvKeys.join(', ')}
                </code>
                . See <code className="font-mono">DEPLOYMENT.md</code>.
              </p>
            </div>
          ) : firebaseConfigStatus.productionDemoBlocked ? (
            <div
              role="alert"
              className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 space-y-1.5"
            >
              <p className="font-semibold">
                Production Firebase configuration required (Demo blocked)
              </p>
              <p className="leading-relaxed">
                This production build is still pointing to the bundled demo project (
                <code className="font-mono">{firebaseProjectId}</code>). Configure your own
                Firebase project via GitHub Actions Variables (
                <code className="font-mono">VITE_FIREBASE_*</code>) or{' '}
                <code className="font-mono">firebase-applet-config.json</code>.
              </p>
            </div>
          ) : firebaseConfigStatus.isDemoProject ? (
            <div className="rounded-xl border border-amber-300/80 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 space-y-1">
              <p className="font-semibold">Demo Firebase Mode (Development Only — Not Production)</p>
              <p className="leading-relaxed">
                Project: <code className="font-mono">{firebaseProjectId}</code> · DB:{' '}
                <code className="font-mono">{firebaseConfigStatus.displayDatabaseId}</code>.
                Connect your own Firebase project before deploying live.
              </p>
            </div>
          ) : null}
        </motion.section>

        {/* Right: Focused Member Login Card */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.04 }}
          className="lg:col-span-7 bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl shadow-sm overflow-hidden"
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
                    Member Login
                  </h2>
                  <p className="text-xs text-stone-500">
                    Enter your flat member username and password to continue.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="member-login-id"
                    className="block text-xs font-medium text-stone-700"
                  >
                    Username (Login Name)
                  </label>
                  <input
                    id="member-login-id"
                    type="text"
                    autoComplete="username"
                    autoFocus
                    required
                    placeholder="Enter your username"
                    value={loginId}
                    onChange={(e) => setLoginId(e.target.value)}
                    className="w-full rounded-xl border border-[#E7DEC9] bg-[#F5EFE1] px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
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
                      onClick={() => void handleResetPasswordClick()}
                      className="text-xs font-medium text-[#1B4D3E] hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="member-login-password"
                      type={showLoginPwd ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      placeholder="Enter your password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      className="w-full rounded-xl border border-[#E7DEC9] bg-[#F5EFE1] pl-3.5 pr-11 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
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
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#1B4D3E] text-white py-3 px-4 text-sm font-semibold hover:bg-[#143B2F] transition-colors disabled:opacity-60 cursor-pointer min-h-[46px]"
                >
                  <LogIn className="w-4 h-4" aria-hidden="true" />
                  <span>{busy ? 'Signing in...' : 'Sign In to Flat Mess'}</span>
                </button>

                <div className="pt-4 border-t border-[#E7DEC9] flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
                  <button
                    type="button"
                    onClick={() => switchMode('join')}
                    className="text-[#1B4D3E] font-medium hover:underline cursor-pointer"
                  >
                    Activate with Invite Code
                  </button>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={authActionsDisabled}
                      onClick={() => void onSignInWithGoogle()}
                      className="text-stone-600 hover:text-stone-900 hover:underline cursor-pointer disabled:opacity-50"
                    >
                      Google Sign-In
                    </button>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => switchMode('create')}
                      className="text-stone-600 hover:text-stone-900 hover:underline cursor-pointer"
                    >
                      First-Time Admin Setup
                    </button>
                  </div>
                </div>
              </form>
            ) : null}

            {/* SECONDARY VIEW: MEMBER INVITE ACTIVATION */}
            {mode === 'join' ? (
              <form onSubmit={(e) => void handleSubmitJoin(e)} className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <h2 className="text-lg font-semibold text-stone-900">
                      Activate Member Access
                    </h2>
                    <p className="text-xs text-stone-500">
                      Enter the Flat Group ID and Invite Passcode shared by your Flat Admin.
                    </p>
                  </div>
                  {stage === 'signedOut' ? (
                    <button
                      type="button"
                      onClick={() => switchMode('signin')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#1B4D3E] hover:underline shrink-0 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Back to Login</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => switchMode('create')}
                      className="text-xs font-medium text-[#1B4D3E] hover:underline shrink-0 cursor-pointer"
                    >
                      Create Flat instead
                    </button>
                  )}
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
                      placeholder="e.g. flat-4b-mess"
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
                      <label
                        htmlFor="join-login-id"
                        className="block text-xs font-medium text-stone-700"
                      >
                        Choose Your Username (Login Name)
                      </label>
                      <input
                        id="join-login-id"
                        type="text"
                        autoComplete="username"
                        required
                        placeholder="e.g. waqar (lowercase, no spaces)"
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
                          Create Password
                        </label>
                        <div className="relative">
                          <input
                            id="join-password"
                            type={showJoinPwd ? 'text' : 'password'}
                            autoComplete="new-password"
                            required
                            placeholder="Min 8 chars, letters + numbers"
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

                      <div className="space-y-1">
                        <label
                          htmlFor="join-confirm-password"
                          className="block text-xs font-medium text-stone-700"
                        >
                          Confirm Password
                        </label>
                        <input
                          id="join-confirm-password"
                          type={showJoinPwd ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          placeholder="Re-enter password"
                          value={joinConfirmPassword}
                          onChange={(e) => setJoinConfirmPassword(e.target.value)}
                          className="w-full rounded-xl border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                        />
                      </div>
                    </div>

                    {joinPassword ? (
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
                  <span>{busy ? 'Verifying invite...' : 'Activate & Enter Flat'}</span>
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
                      placeholder="e.g. Flat 4B Mess"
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
                      placeholder="e.g. flat-4b-mess"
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
