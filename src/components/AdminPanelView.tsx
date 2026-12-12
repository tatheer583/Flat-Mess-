import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MousePointerClick,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import { parseWorkspaceBackup, serializeWorkspaceBackup } from '../lib/backup';
import { copyTextToClipboard } from '../lib/clipboard';
import { triggerTextFileDownload } from '../lib/export';
import {
  formatGroupInviteWhatsAppMessage,
  formatMemberCredentialsWhatsAppMessage,
  generateInviteCode,
  generateReplacementUsername,
  generateUniqueMemberPassword,
  loginIdentifierToAuthEmail,
  normalizeUsername,
  validatePasswordStrength,
} from '../lib/groupAuth';
import { buildWhatsAppShareUrl } from '../lib/messages';
import {
  buildActivityTrackerCsv,
  summarizeTrackerAnalytics,
} from '../lib/tracker';
import type {
  ActivityLogEntry,
  GroupInviteConfig,
  GroupMember,
  MemberAnalyticsRecord,
  MemberStatus,
  MessState,
} from '../lib/types';

function formatShortTimestamp(iso?: string): string {
  if (!iso) return 'Not yet';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Not yet';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

type TrackerFilter = 'all' | 'logins' | 'prices' | 'tabs' | 'daily' | 'admin';

interface CreatedCredentialCard {
  displayName: string;
  username: string;
  password: string;
  phone?: string;
}

interface AdminPanelViewProps {
  flatId: string;
  ownerUid: string | null;
  state: MessState;
  currentMember: GroupMember;
  members: GroupMember[];
  activityLogs: ActivityLogEntry[];
  memberAnalytics: MemberAnalyticsRecord[];
  inviteConfig: GroupInviteConfig | null;
  usesPasswordAuth: boolean;
  isUnlocked: boolean;
  onUnlockWithPassword: (password: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  onUnlockWithGoogle: () => Promise<{ ok: true } | { ok: false; error: string }>;
  onLockPanel: () => void;
  onRenameFlat: (flatName: string) => Promise<boolean>;
  onMergeBackup: (imported: MessState) => Promise<boolean>;
  onProvisionMember: (params: {
    displayName: string;
    identifier: string;
    password: string;
    flatmateId?: string | null;
  }) => Promise<
    { ok: true; username: string; displayName: string } | { ok: false; error: string; loginTaken?: boolean }
  >;
  onUpdateMemberStatus: (
    memberUid: string,
    status: MemberStatus,
  ) => Promise<boolean>;
  onRemoveMember: (memberUid: string) => Promise<boolean>;
  onUpdateInviteConfig: (config: {
    inviteCode: string;
    allowJoin: boolean;
  }) => Promise<boolean>;
}

export function AdminPanelView({
  flatId,
  ownerUid,
  state,
  currentMember,
  members,
  activityLogs,
  memberAnalytics,
  inviteConfig,
  usesPasswordAuth,
  isUnlocked,
  onUnlockWithPassword,
  onUnlockWithGoogle,
  onLockPanel,
  onRenameFlat,
  onMergeBackup,
  onProvisionMember,
  onUpdateMemberStatus,
  onRemoveMember,
  onUpdateInviteConfig,
}: AdminPanelViewProps) {
  // Password unlock gate state
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPwd, setShowAdminPwd] = useState(false);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState('');

  // Create member login state
  const [selectedFlatmateId, setSelectedFlatmateId] = useState('');
  const [memberName, setMemberName] = useState('');
  const [memberUsername, setMemberUsername] = useState('');
  const [memberPassword, setMemberPassword] = useState(() =>
    generateUniqueMemberPassword(),
  );
  const [showMemberPwd, setShowMemberPwd] = useState(true);
  const [createBusy, setCreateBusy] = useState(false);
  const [replacementUsername, setReplacementUsername] = useState('');
  const [createError, setCreateError] = useState('');
  const [createdCreds, setCreatedCreds] = useState<CreatedCredentialCard | null>(
    null,
  );
  const [sessionCreatedList, setSessionCreatedList] = useState<CreatedCredentialCard[]>(
    [],
  );
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [copiedAllSession, setCopiedAllSession] = useState(false);

  // Member, invite, flat rename & tracker state
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<string | null>(null);
  const [showInviteCode, setShowInviteCode] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);

  const [flatNameInput, setFlatNameInput] = useState(state.flatName);
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameSaved, setRenameSaved] = useState(false);
  const [backupNotice, setBackupNotice] = useState('');
  const [backupError, setBackupError] = useState('');
  const [trackerFilter, setTrackerFilter] = useState<TrackerFilter>('all');
  const [memberFilterUid, setMemberFilterUid] = useState<string>('all');

  useEffect(() => {
    setFlatNameInput(state.flatName);
  }, [state.flatName]);

  const trackerSummary = useMemo(
    () => summarizeTrackerAnalytics(memberAnalytics, members),
    [memberAnalytics, members],
  );

  const filteredLogs = useMemo(() => {
    return activityLogs.filter((l) => {
      if (memberFilterUid !== 'all' && l.actorUid !== memberFilterUid) {
        return false;
      }
      if (trackerFilter === 'all') return true;
      if (trackerFilter === 'logins') return l.action === 'login';
      if (trackerFilter === 'tabs') return l.action === 'tab_click';
      if (trackerFilter === 'prices') {
        return [
          'expense_add',
          'expense_edit',
          'expense_delete',
          'settlement_paid',
          'settlement_delete',
          'budget_update',
        ].includes(l.action);
      }
      if (trackerFilter === 'daily') {
        return [
          'grocery_action',
          'attendance_toggle',
          'cook_swap',
          'reminder_action',
          'assistant_query',
          'export_action',
        ].includes(l.action);
      }
      return ['member_access', 'settings_update', 'backup_merge'].includes(
        l.action,
      );
    });
  }, [activityLogs, trackerFilter, memberFilterUid]);

  const handleExportTrackerCsv = () => {
    const csv = buildActivityTrackerCsv(filteredLogs);
    const dateStamp = new Date().toISOString().slice(0, 10);
    triggerTextFileDownload(
      `ghareeb-khana-tracker-${dateStamp}.csv`,
      csv,
      'text/csv;charset=utf-8',
    );
  };

  const flatmateById = useMemo(() => {
    const map = new Map<string, { name: string; phone: string }>();
    for (const f of state.flatmates) {
      map.set(f.id, { name: f.name, phone: f.phone });
    }
    return map;
  }, [state.flatmates]);

  const appBaseUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}${window.location.pathname}`;
  }, []);

  const inviteWhatsAppMessage = useMemo(() => {
    if (!inviteConfig) return '';
    return formatGroupInviteWhatsAppMessage({
      flatName: state.flatName,
      flatId,
      inviteCode: inviteConfig.inviteCode,
      appUrl: `${appBaseUrl}?join=${encodeURIComponent(flatId)}`,
      adminName: currentMember.displayName,
    });
  }, [inviteConfig, state.flatName, flatId, appBaseUrl, currentMember.displayName]);

  const handleUnlockSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setUnlockError('');
    if (!adminPassword) {
      setUnlockError('Enter your Admin password.');
      return;
    }
    setUnlockBusy(true);
    try {
      const res = await onUnlockWithPassword(adminPassword);
      if (res.ok === false) {
        setUnlockError(res.error);
      } else {
        setAdminPassword('');
      }
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleUnlockGoogleClick = async () => {
    setUnlockError('');
    setUnlockBusy(true);
    try {
      const res = await onUnlockWithGoogle();
      if (res.ok === false) {
        setUnlockError(res.error);
      }
    } finally {
      setUnlockBusy(false);
    }
  };

  const linkedMember = members.find((member) =>
    (selectedFlatmateId && member.flatmateId === selectedFlatmateId) ||
    (memberUsername.trim() && member.username.toLowerCase() === memberUsername.trim().toLowerCase()),
  );

  const handleSelectFlatmate = (fmId: string) => {
    setSelectedFlatmateId(fmId);
    setCreatedCreds(null);
    setReplacementUsername('');
    setCreateError('');
    setShowMemberPwd(false);
    const fm = state.flatmates.find((f) => f.id === fmId);
    if (fm) {
      setMemberName(fm.name);
      setMemberUsername(normalizeUsername(fm.name));
      setMemberPassword(generateUniqueMemberPassword());
    } else {
      setMemberName('');
      setMemberUsername('');
      setMemberPassword(generateUniqueMemberPassword());
    }
  };

  const handleCreateMember = async (identifier: string) => {
    if (createBusy || linkedMember) return;
    setCreateError('');
    setCreatedCreds(null);

    if (memberName.trim().length < 2) {
      setCreateError('Enter the flatmate name.');
      return;
    }
    const idCheck = loginIdentifierToAuthEmail(identifier);
    if (!idCheck.ok) {
      setCreateError(idCheck.error);
      return;
    }
    const pwdCheck = validatePasswordStrength(memberPassword);
    if (!pwdCheck.valid) {
      setCreateError(pwdCheck.error || 'Choose a stronger password.');
      return;
    }

    const savedPassword = memberPassword;
    const matchedPhone = selectedFlatmateId
      ? flatmateById.get(selectedFlatmateId)?.phone
      : undefined;

    setCreateBusy(true);
    try {
      const res = await onProvisionMember({
        displayName: memberName.trim(),
        identifier: identifier.trim(),
        password: savedPassword,
        flatmateId: selectedFlatmateId || null,
      });
      if (res.ok === false) {
        if (res.loginTaken) {
          setReplacementUsername(generateReplacementUsername(memberName));
          setShowMemberPwd(false);
          setMemberPassword(generateUniqueMemberPassword());
        } else {
          setCreateError(res.error);
        }
        return;
      }
      const createdItem: CreatedCredentialCard = {
        displayName: res.displayName,
        username: res.username,
        password: savedPassword,
        phone: matchedPhone,
      };
      setReplacementUsername('');
      setCreatedCreds(createdItem);
      setSessionCreatedList((prev) => [createdItem, ...prev]);
      setSelectedFlatmateId('');
      setMemberName('');
      setMemberUsername('');
      setMemberPassword(generateUniqueMemberPassword());
    } finally {
      setCreateBusy(false);
    }
  };

  const handleCopyCredentials = async (card: CreatedCredentialCard | null = createdCreds) => {
    if (!card) return;
    const msg = formatMemberCredentialsWhatsAppMessage({
      flatName: state.flatName,
      memberName: card.displayName,
      username: card.username,
      password: card.password,
      appUrl: appBaseUrl,
    });
    await copyTextToClipboard(msg);
    setCopiedCreds(true);
    window.setTimeout(() => setCopiedCreds(false), 2400);
  };

  const handleCopyAllSessionLogins = async () => {
    if (sessionCreatedList.length === 0) return;
    const lines = [
      `*${state.flatName} — Member Logins*`,
      appBaseUrl ? `App link: ${appBaseUrl}` : '',
      '',
      ...sessionCreatedList.map(
        (c) => `• ${c.displayName} — Username: ${c.username} | Password: ${c.password}`,
      ),
    ].filter(Boolean);
    await copyTextToClipboard(lines.join('\n'));
    setCopiedAllSession(true);
    window.setTimeout(() => setCopiedAllSession(false), 2400);
  };

  const handleLockAndClear = () => {
    setCreatedCreds(null);
    setSessionCreatedList([]);
    onLockPanel();
  };

  const handleSaveFlatName = async (nextName: string) => {
    const clean = nextName.trim();
    if (clean.length < 2 || renameBusy) return;
    setRenameBusy(true);
    try {
      const ok = await onRenameFlat(clean);
      if (ok) {
        setFlatNameInput(clean);
        setRenameSaved(true);
        window.setTimeout(() => setRenameSaved(false), 2400);
      }
    } finally {
      setRenameBusy(false);
    }
  };

  const handleDownloadCloudBackup = () => {
    setBackupError('');
    const json = serializeWorkspaceBackup(state);
    const slug = (state.flatName || 'ghareeb-khana-mess')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const dateStamp = new Date().toISOString().slice(0, 10);
    triggerTextFileDownload(`${slug}-backup-${dateStamp}.json`, json, 'application/json');
    setBackupNotice('Full cloud backup downloaded safely.');
    window.setTimeout(() => setBackupNotice(''), 3000);
  };

  const handleMergeBackupFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBackupError('');
    setBackupNotice('');
    try {
      const raw = await file.text();
      const parsed = parseWorkspaceBackup(raw);
      if (parsed.ok === false) {
        setBackupError(parsed.error);
        return;
      }
      const ok = await onMergeBackup(parsed.state);
      if (ok) {
        setBackupNotice('Merged missing records safely — all existing data kept intact.');
        window.setTimeout(() => setBackupNotice(''), 4000);
      }
    } catch {
      setBackupError('Unable to read backup file.');
    }
  };

  const handleCopyInvite = async (existing = false) => {
    if (!inviteConfig?.allowJoin || !inviteWhatsAppMessage) return;
    const message = existing
      ? formatGroupInviteWhatsAppMessage({
          flatName: state.flatName,
          flatId,
          inviteCode: inviteConfig.inviteCode,
          appUrl: appBaseUrl + '?join=' + encodeURIComponent(flatId) + '&existing=1',
          adminName: currentMember.displayName,
          existingLogin: memberUsername.trim(),
        })
      : inviteWhatsAppMessage;
    const copied = await copyTextToClipboard(message);
    setCopyFailed(!copied);
    if (!copied) return;
    setCopiedInvite(true);
    window.setTimeout(() => setCopiedInvite(false), 2400);
  };

  const handleRotateCode = async () => {
    if (!inviteConfig || inviteBusy) return;
    setInviteBusy(true);
    try {
      await onUpdateInviteConfig({
        inviteCode: generateInviteCode(),
        allowJoin: inviteConfig.allowJoin,
      });
      setShowInviteCode(true);
    } finally {
      setInviteBusy(false);
    }
  };

  const handleToggleAllowJoin = async () => {
    if (!inviteConfig || inviteBusy) return;
    setInviteBusy(true);
    try {
      await onUpdateInviteConfig({
        inviteCode: inviteConfig.inviteCode,
        allowJoin: !inviteConfig.allowJoin,
      });
    } finally {
      setInviteBusy(false);
    }
  };

  // --- LOCKED ADMIN PANEL GATE ---
  if (!isUnlocked) {
    return (
      <div className="max-w-md mx-auto py-8">
        <section className="fm-card overflow-hidden">
          <div className="px-6 py-5 fm-card-header flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl fm-btn-primary inline-flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5 text-white" aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-lg font-bold text-stone-900">Admin Panel</h1>
              <p className="text-xs text-stone-500">
                Enter your Admin password to unlock
              </p>
            </div>
          </div>

          <div className="p-6 space-y-5">
            <div className="rounded-xl bg-[#F7F2E7] border border-[#E6DCC6] px-4 py-3 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Crown className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                <span className="font-semibold text-stone-900 truncate">
                  {currentMember.displayName} (@{currentMember.username})
                </span>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-[#1B4D3E]/10 text-[#1B4D3E] text-[10px] font-semibold shrink-0">
                Only Admin
              </span>
            </div>

            {unlockError ? (
              <div
                role="alert"
                className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2"
              >
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{unlockError}</span>
              </div>
            ) : null}

            {usesPasswordAuth ? (
              <form onSubmit={(e) => void handleUnlockSubmit(e)} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-panel-password"
                    className="block text-xs font-medium text-stone-700"
                  >
                    Admin Password
                  </label>
                  <div className="relative">
                    <input
                      id="admin-panel-password"
                      type={showAdminPwd ? 'text' : 'password'}
                      autoComplete="current-password"
                      autoFocus
                      required
                      placeholder="Re-enter your password"
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      className="w-full rounded-xl fm-input pl-3.5 pr-11 py-2.5 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPwd((v) => !v)}
                      aria-label={showAdminPwd ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-stone-500 hover:text-stone-800 cursor-pointer"
                    >
                      {showAdminPwd ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={unlockBusy}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl fm-btn-primary py-2.5 px-4 text-sm font-semibold disabled:opacity-60 cursor-pointer min-h-[44px]"
                >
                  <Unlock className="w-4 h-4" aria-hidden="true" />
                  <span>{unlockBusy ? 'Verifying...' : 'Unlock Admin Panel'}</span>
                </button>
              </form>
            ) : (
              <button
                type="button"
                disabled={unlockBusy}
                onClick={() => void handleUnlockGoogleClick()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl fm-btn-primary py-2.5 px-4 text-sm font-semibold disabled:opacity-60 cursor-pointer min-h-[44px]"
              >
                <Unlock className="w-4 h-4" aria-hidden="true" />
                <span>{unlockBusy ? 'Verifying...' : 'Verify with Google'}</span>
              </button>
            )}

            <p className="text-[11px] text-stone-500 text-center">
              Only 1 person in the flat can open this panel.
            </p>
          </div>
        </section>
      </div>
    );
  }

  // --- UNLOCKED ADMIN PANEL ---
  const createdWhatsAppUrl = createdCreds
    ? buildWhatsAppShareUrl(
        formatMemberCredentialsWhatsAppMessage({
          flatName: state.flatName,
          memberName: createdCreds.displayName,
          username: createdCreds.username,
          password: createdCreds.password,
          appUrl: appBaseUrl,
        }),
        createdCreds.phone,
      )
    : '';

  return (
    <div className="space-y-8">
      {/* Admin Header */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B4D3E]">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <span>Single-Admin Mode · Only {currentMember.displayName}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            Admin Panel
          </h1>
          <p className="text-xs text-stone-500">
            Create unique logins for your flatmates and control group access
          </p>
        </div>

        <button
          type="button"
          onClick={handleLockAndClear}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl fm-btn-secondary text-xs font-semibold self-start sm:self-auto cursor-pointer"
        >
          <Lock className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
          <span>Lock Admin Panel</span>
        </button>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* LEFT (7 cols): Create Unique Member Logins + Manage Members */}
        <div className="lg:col-span-7 space-y-8">
          {/* Create Unique Member Login */}
          <section className="fm-card overflow-hidden">
            <div className="px-6 py-4 fm-card-header flex items-center gap-2.5">
              <span className="fm-icon-badge">
                <UserPlus className="w-4 h-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-semibold text-stone-900">
                  Create Member Login
                </h2>
                <p className="text-xs text-stone-500">
                  Pick a flatmate and generate a unique password for them
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!replacementUsername) void handleCreateMember(memberUsername);
              }}
              className="p-6 space-y-4"
            >
              {createError ? (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2"
                >
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{createError}</span>
                </div>
              ) : null}

              {createdCreds ? (
                <div
                  role="status"
                  className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-3 text-xs text-[#164637]"
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Login ready for {createdCreds.displayName}!</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 bg-[#FFFDF9] border border-emerald-200 rounded-lg p-3 font-mono text-stone-900">
                    <div>
                      <span className="block text-[10px] font-sans text-stone-500">
                        Username
                      </span>
                      <span className="font-bold select-all">{createdCreds.username}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-sans text-stone-500">
                        Unique Password
                      </span>
                      <span className="font-bold select-all">{createdCreds.password}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyCredentials(createdCreds)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg fm-btn-primary text-xs font-semibold cursor-pointer"
                    >
                      {copiedCreds ? (
                        <>
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copy Login</span>
                        </>
                      )}
                    </button>
                    <a
                      href={createdWhatsAppUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg fm-btn-secondary text-xs font-semibold"
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Send on WhatsApp</span>
                    </a>
                  </div>
                </div>
              ) : null}

              {sessionCreatedList.length > 1 ? (
                <div className="rounded-xl bg-[#F7F2E7] border border-[#E6DCC6] p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-stone-900">
                      Created this session ({sessionCreatedList.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyAllSessionLogins()}
                      className="inline-flex items-center gap-1 text-[#1B4D3E] font-semibold hover:underline cursor-pointer"
                    >
                      {copiedAllSession ? (
                        <>
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copied all!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copy All Logins</span>
                        </>
                      )}
                    </button>
                  </div>
                  <ul className="space-y-1 font-mono text-[11px] text-stone-700">
                    {sessionCreatedList.map((item, i) => (
                      <li
                        key={`${item.username}-${i}`}
                        className="flex flex-wrap items-center justify-between gap-2 py-1 border-t border-[#E6DCC6]/70"
                      >
                        <span className="font-sans font-medium text-stone-900">
                          {item.displayName}
                        </span>
                        <span className="select-all">
                          {item.username} · {item.password}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-[10px] text-stone-500">
                    Clears automatically when you lock or leave this panel.
                  </p>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <label
                  htmlFor="admin-pick-flatmate"
                  className="block text-xs font-medium text-stone-700"
                >
                  Choose Flatmate
                </label>
                <select
                  id="admin-pick-flatmate"
                  disabled={createBusy}
                  value={selectedFlatmateId}
                  onChange={(e) => handleSelectFlatmate(e.target.value)}
                  className="w-full rounded-xl fm-input px-3 py-2 text-sm"
                >
                  <option value="">Select flatmate (or type below)</option>
                  {state.flatmates.map((f) => {
                    const hasAccount = members.some(
                      (m) => m.flatmateId === f.id && m.status === 'active',
                    );
                    return (
                      <option key={f.id} value={f.id}>
                        {f.name}
                        {hasAccount ? ' ✓ already has login' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="admin-member-name"
                    className="block text-xs font-medium text-stone-700"
                  >
                    Name
                  </label>
                  <input
                    id="admin-member-name"
                    type="text"
                    required
                    placeholder="e.g. Waqar"
                    disabled={createBusy || !!linkedMember}
                    value={memberName}
                    onChange={(e) => setMemberName(e.target.value)}
                    className="w-full rounded-xl fm-input px-3 py-2 text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="admin-member-username"
                    className="block text-xs font-medium text-stone-700"
                  >
                    Username
                  </label>
                  <input
                    id="admin-member-username"
                    type="text"
                    required
                    placeholder="e.g. waqar"
                    value={memberUsername}
                    disabled={createBusy}
                    onChange={(e) => {
                      setMemberUsername(e.target.value);
                      setReplacementUsername('');
                      setCreateError('');
                    }}
                    className="w-full rounded-xl fm-input px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>

              {linkedMember ? (
                <div role="status" className="rounded-xl fm-card p-4 text-sm">
                  {linkedMember.displayName} already has a login in this flat (@{linkedMember.username}).{' '}
                  {linkedMember.status === 'active'
                    ? 'Choose Sign in and use the existing password.'
                    : 'Restore access in Member Access before signing in.'}
                </div>
              ) : replacementUsername ? (
                <div role="status" className="rounded-xl fm-card p-4 space-y-3 text-sm">
                  <p><strong>{memberUsername}</strong> is still registered with Firebase. Removing a member from the flat keeps their login.</p>
                  {inviteConfig?.allowJoin ? (
                    <>
                      <p>If this is {memberName}’s login, send them an invite to join with their current password.</p>
                      <button type="button" className="rounded-xl fm-btn-primary px-4 py-2"
                        disabled={createBusy} onClick={() => void handleCopyInvite(true)}>
                        {copiedInvite ? 'Invite copied' : 'Copy invite for existing login'}
                      </button>
                      {copyFailed && <p>Copy failed. Share the group ID and invite passcode from the invite section.</p>}
                    </>
                  ) : (
                    <p>Check that group invites are enabled before inviting an existing account.</p>
                  )}
                  <p>If they lost their password or this login belongs to someone else, create a new login for {memberName}. Their rota and expenses stay with the selected flatmate.</p>
                  <button type="button" disabled={createBusy}
                    className="rounded-xl fm-btn-primary px-4 py-2 disabled:opacity-50"
                    onClick={() => void handleCreateMember(replacementUsername)}>
                    {createBusy ? 'Creating login...' : 'Create new login as ' + replacementUsername}
                  </button>
                </div>
              ) : (
                <fieldset disabled={createBusy} className="space-y-4 min-w-0">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="admin-member-password"
                        className="block text-xs font-medium text-stone-700"
                      >
                        Unique Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setMemberPassword(generateUniqueMemberPassword());
                          setShowMemberPwd(true);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B4D3E] hover:underline cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Generate New</span>
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="admin-member-password"
                        type={showMemberPwd ? 'text' : 'password'}
                        required
                        placeholder="Min 8 chars, letters + numbers"
                        value={memberPassword}
                        onChange={(e) => setMemberPassword(e.target.value)}
                        className="w-full rounded-xl fm-input pl-3.5 pr-11 py-2 text-sm font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowMemberPwd((v) => !v)}
                        aria-label={showMemberPwd ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-500 hover:text-stone-800 cursor-pointer"
                      >
                        {showMemberPwd ? (
                          <EyeOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    <p className="text-[11px] text-stone-500">
                      Created as a regular <strong>Member</strong> (Admin access stays yours only).
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={createBusy}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl fm-btn-primary py-2.5 px-4 text-sm font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" aria-hidden="true" />
                    <span>{createBusy ? 'Creating Login...' : 'Create Member Login'}</span>
                  </button>
                </fieldset>
              )}
            </form>
          </section>

          {/* Manage Flat Members (No second admin allowed) */}
          <section className="fm-card overflow-hidden">
            <div className="px-6 py-4 fm-card-header flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-stone-900">
                  Member Access ({members.length})
                </h2>
                <p className="text-xs text-stone-500">
                  Pause access to restore it later. Removing a member keeps their Firebase login.
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-semibold">
                1 Admin Max
              </span>
            </div>

            <ul className="divide-y divide-[#EDE4D1]">
              {members.map((member) => {
                const isOwner = member.uid === ownerUid;
                const linked = member.flatmateId
                  ? flatmateById.get(member.flatmateId)?.name
                  : null;
                return (
                  <li
                    key={member.uid}
                    className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-stone-900">
                          {member.displayName}
                        </span>
                        {isOwner ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-semibold">
                            <Crown className="w-3 h-3" aria-hidden="true" />
                            <span>Admin</span>
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-[#F7F2E7] text-stone-600 text-[10px] font-medium">
                            Member
                          </span>
                        )}
                        {member.status === 'revoked' ? (
                          <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 text-[10px] font-semibold">
                            Paused
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs text-stone-500">
                        <span className="font-mono">@{member.username}</span>
                        {linked ? ` · Rota: ${linked}` : ''}
                      </div>
                      <div className="text-[11px] text-stone-400">
                        Last active: {formatShortTimestamp(member.lastSeenAt)}
                        {member.lastDevice ? ` · ${member.lastDevice}` : ''}
                      </div>
                    </div>

                    {!isOwner ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateMemberStatus(
                              member.uid,
                              member.status === 'active' ? 'revoked' : 'active',
                            )
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer ${
                            member.status === 'active'
                              ? 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
                              : 'border-emerald-200 bg-emerald-50 text-[#1B4D3E] hover:bg-emerald-100'
                          }`}
                        >
                          {member.status === 'active' ? (
                            <>
                              <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Pause</span>
                            </>
                          ) : (
                            <>
                              <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Restore</span>
                            </>
                          )}
                        </button>

                        {confirmRemoveUid === member.uid ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                void onRemoveMember(member.uid);
                                setConfirmRemoveUid(null);
                              }}
                              className="px-2 py-1 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 cursor-pointer"
                            >
                              Remove
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveUid(null)}
                              className="px-2 py-1 rounded-lg fm-btn-secondary text-xs cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveUid(member.uid)}
                            aria-label={`Remove ${member.displayName}`}
                            className="p-1.5 rounded-lg text-stone-400 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        {/* RIGHT (5 cols): Flat Identity, Data Safety & Join Lock */}
        <div className="lg:col-span-5 space-y-8">
          {/* Flat Name & Data Protection */}
          <section className="fm-card overflow-hidden">
            <div className="px-6 py-4 fm-card-header flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="fm-icon-badge">
                  <Database className="w-4 h-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-base font-semibold text-stone-900">
                    Flat Name &amp; Data Safety
                  </h2>
                  <p className="text-xs text-stone-500">
                    Cloud-saved · updates never erase existing data
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-[#1B4D3E] text-[10px] font-semibold">
                Safe v2
              </span>
            </div>

            <div className="p-6 space-y-4">
              {state.flatName !== 'Ghareeb Khana Mess' ? (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 space-y-2 text-xs text-amber-950">
                  <p className="font-semibold">
                    Current flat name is &ldquo;{state.flatName}&rdquo;
                  </p>
                  <button
                    type="button"
                    disabled={renameBusy}
                    onClick={() => void handleSaveFlatName('Ghareeb Khana Mess')}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg fm-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {renameBusy
                        ? 'Renaming...'
                        : 'Update Name to "Ghareeb Khana Mess"'}
                    </span>
                  </button>
                </div>
              ) : null}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveFlatName(flatNameInput);
                }}
                className="space-y-2"
              >
                <label
                  htmlFor="admin-flat-name"
                  className="block text-xs font-medium text-stone-700"
                >
                  Flat Name
                </label>
                <div className="flex gap-2">
                  <input
                    id="admin-flat-name"
                    type="text"
                    value={flatNameInput}
                    onChange={(e) => setFlatNameInput(e.target.value)}
                    placeholder="Ghareeb Khana Mess"
                    className="flex-1 rounded-xl fm-input px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={renameBusy || flatNameInput.trim().length < 2}
                    className="px-3.5 py-2 rounded-xl fm-btn-secondary text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {renameSaved ? 'Saved!' : 'Save'}
                  </button>
                </div>
              </form>

              <div className="pt-3 border-t border-[#EDE4D1] space-y-2.5">
                <div className="rounded-xl bg-[#F7F2E7] border border-[#E6DCC6] px-3.5 py-2.5 text-xs text-stone-700 space-y-1">
                  <div className="font-semibold text-stone-900">
                    Protected Cloud Data
                  </div>
                  <div className="font-mono text-[11px] text-stone-600">
                    {state.expenses.length} expenses ·{' '}
                    {(state.settlementPayments ?? []).length} payments ·{' '}
                    {members.length} logins
                  </div>
                  <p className="text-[11px] text-stone-500 leading-relaxed">
                    New features and code updates only upgrade the app interface. All saved prices, bills, menu, and logins stay untouched in Cloud Firestore.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadCloudBackup}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl fm-btn-secondary text-xs font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
                    <span>Export Backup</span>
                  </button>
                  <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl fm-btn-secondary text-xs font-semibold cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
                    <span>Safe Merge</span>
                    <input
                      type="file"
                      accept="application/json,.json"
                      onChange={(e) => void handleMergeBackupFile(e)}
                      className="sr-only"
                      aria-label="Safely merge backup file"
                    />
                  </label>
                </div>
                {backupError ? (
                  <p role="alert" className="text-xs text-red-700">
                    {backupError}
                  </p>
                ) : null}
                {backupNotice ? (
                  <p role="status" className="text-xs font-medium text-[#1B4D3E]">
                    {backupNotice}
                  </p>
                ) : null}
              </div>
            </div>
          </section>

          {inviteConfig ? (
            <section className="fm-card overflow-hidden">
              <div className="px-6 py-4 fm-card-header flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="fm-icon-badge">
                    <KeyRound className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <h2 className="text-base font-semibold text-stone-900">
                    Join Lock &amp; Invite Code
                  </h2>
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                    inviteConfig.allowJoin
                      ? 'bg-emerald-100 text-[#1B4D3E]'
                      : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {inviteConfig.allowJoin ? (
                    <>
                      <Unlock className="w-3 h-3" aria-hidden="true" />
                      <span>Open</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3 h-3" aria-hidden="true" />
                      <span>Locked</span>
                    </>
                  )}
                </span>
              </div>

              <div className="p-6 space-y-4">
                <button
                  type="button"
                  disabled={inviteBusy}
                  onClick={() => void handleToggleAllowJoin()}
                  className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-semibold disabled:opacity-50 cursor-pointer ${
                    inviteConfig.allowJoin
                      ? 'border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100'
                      : 'border-emerald-300 bg-emerald-50 text-[#164637] hover:bg-emerald-100'
                  }`}
                >
                  {inviteConfig.allowJoin ? (
                    <>
                      <Lock className="w-4 h-4" aria-hidden="true" />
                      <span>Lock New Joins (Recommended)</span>
                    </>
                  ) : (
                    <>
                      <Unlock className="w-4 h-4" aria-hidden="true" />
                      <span>Unlock Invite Joins</span>
                    </>
                  )}
                </button>

                <p className="text-[11px] text-stone-500 leading-relaxed">
                  {inviteConfig.allowJoin
                    ? 'Send the full invite. Your friend appears in Members after they select Activate & Enter Flat.'
                    : 'Unlock invite joins to let friends use the passcode. Members with an existing login can still sign in.'}
                </p>

                <div className="pt-3 border-t border-[#EDE4D1] space-y-3">
                  <div className="rounded-xl bg-[#F7F2E7] border border-[#E6DCC6] px-4 py-3 space-y-1">
                    <span className="text-[11px] font-medium text-stone-500 block">
                      Group ID
                    </span>
                    <span className="font-mono text-sm font-bold text-stone-900 select-all">
                      {flatId}
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#F7F2E7] border border-[#E6DCC6] px-4 py-3 flex items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <span className="text-[11px] font-medium text-stone-500 block">
                        Invite Passcode
                      </span>
                      <span className="font-mono text-sm font-bold tracking-wider text-stone-900 select-all">
                        {showInviteCode ? inviteConfig.inviteCode : '••-••••-••••'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowInviteCode((v) => !v)}
                      aria-label={showInviteCode ? 'Hide invite code' : 'Show invite code'}
                      className="p-2 rounded-lg fm-btn-secondary cursor-pointer shrink-0"
                    >
                      {showInviteCode ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyInvite()}
                      disabled={inviteBusy || !inviteConfig.allowJoin}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl fm-btn-secondary text-xs font-semibold cursor-pointer"
                    >
                      {copiedInvite ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
                          <span>Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copy Invite</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={inviteBusy}
                      onClick={() => void handleRotateCode()}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl fm-btn-secondary text-xs font-medium disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>New Code</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>
          ) : null}

          {/* Single-Admin Security Note */}
          <section className="fm-card p-5 space-y-2 text-xs text-stone-600">
            <div className="flex items-center gap-2 font-semibold text-stone-900">
              <ShieldCheck className="w-4 h-4 text-[#1B4D3E]" aria-hidden="true" />
              <span>Single-Admin Protection</span>
            </div>
            <p className="leading-relaxed">
              Only your account has Admin privileges. Other flatmates can log expenses, toggle attendance, use the shopping list, and mark settlements paid, but cannot change group settings or open this Admin Panel.
            </p>
          </section>
        </div>
      </div>

      {/* FULL REAL USAGE, TAB CLICKS & ACTIVITY TRACKER */}
      <div className="space-y-6">
        {/* KPI Strip */}
        <section className="fm-card overflow-hidden">
          <div className="px-6 py-4 fm-card-header flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="fm-icon-badge">
                <BarChart3 className="w-4 h-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-semibold text-stone-900">
                  Full Real Usage &amp; Click Tracker
                </h2>
                <p className="text-xs text-stone-500">
                  Live Cloud Firestore tracking of logins, tab clicks, and every member action
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleExportTrackerCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl fm-btn-secondary text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
              <span>Export Tracker CSV</span>
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#EDE4D1]">
            <div className="px-5 py-4 bg-[#FFFDF9] space-y-0.5">
              <span className="text-xs text-stone-500 block">Total Logins</span>
              <span className="text-xl font-bold font-mono tabular-nums text-stone-900 block">
                {trackerSummary.totalLogins}
              </span>
              <span className="text-[11px] text-stone-500 block">
                {trackerSummary.activeMembersTracked}/{members.length} members active
              </span>
            </div>

            <div className="px-5 py-4 bg-[#FFFDF9] space-y-0.5">
              <span className="text-xs text-stone-500 block">Total Tab Clicks</span>
              <span className="text-xl font-bold font-mono tabular-nums text-stone-900 block">
                {trackerSummary.totalTabClicks}
              </span>
              <span className="text-[11px] text-stone-500 block">
                Across all tabs
              </span>
            </div>

            <div className="px-5 py-4 bg-[#FFFDF9] space-y-0.5">
              <span className="text-xs text-stone-500 block">Most Clicked Tab</span>
              <span className="text-xl font-bold text-[#1B4D3E] block truncate">
                {trackerSummary.topTab ? trackerSummary.topTab.label : '—'}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-stone-500 block">
                {trackerSummary.topTab
                  ? `${trackerSummary.topTab.clicks} clicks (${trackerSummary.topTab.percentage}%)`
                  : 'Waiting for clicks'}
              </span>
            </div>

            <div className="px-5 py-4 bg-[#FFFDF9] space-y-0.5">
              <span className="text-xs text-stone-500 block">Actions Logged</span>
              <span className="text-xl font-bold font-mono tabular-nums text-stone-900 block">
                {trackerSummary.totalActions}
              </span>
              <span className="text-[11px] text-stone-500 block">
                Bills, groceries, updates
              </span>
            </div>
          </div>
        </section>

        {/* 2-Col Analytics: Most Clicked Tabs + Per-Member Activity Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Tab Click Leaderboard */}
          <section className="lg:col-span-5 fm-card overflow-hidden">
            <div className="px-6 py-4 fm-card-header flex items-center gap-2.5">
              <span className="fm-icon-badge">
                <MousePointerClick className="w-4 h-4" aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-stone-900">
                  Most Clicked Tabs
                </h3>
                <p className="text-xs text-stone-500">
                  Which tabs your flatmates open most
                </p>
              </div>
            </div>

            <div className="p-6 space-y-3.5">
              {trackerSummary.tabRanking.map((item, idx) => (
                <div key={item.tab} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-stone-900 truncate">
                        {item.label}
                      </span>
                      {idx === 0 && item.clicks > 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-[#1B4D3E] text-[10px] font-semibold shrink-0">
                          #1 Most Clicked
                        </span>
                      ) : null}
                    </div>
                    <span className="font-mono tabular-nums text-stone-600 shrink-0">
                      {item.clicks} ({item.percentage}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#F5EFE1] border border-[#E6DCC6] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        idx === 0 && item.clicks > 0
                          ? 'bg-[#1B4D3E]'
                          : 'bg-[#1B4D3E]/55'
                      }`}
                      style={{
                        width: `${item.clicks > 0 ? Math.max(4, item.percentage) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Per-Member Login & Activity Summary */}
          <section className="lg:col-span-7 fm-card overflow-hidden">
            <div className="px-6 py-4 fm-card-header flex items-center gap-2.5">
              <span className="fm-icon-badge">
                <Users className="w-4 h-4" aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-stone-900">
                  Who Logged In &amp; What They Do
                </h3>
                <p className="text-xs text-stone-500">
                  Click any member to filter their exact timeline below
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#EDE4D1] bg-[#F7F2E7] text-stone-500 font-medium">
                    <th className="py-2.5 pl-5 pr-3">Member</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Logins</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Clicks</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Actions</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Top Tab</th>
                    <th className="py-2.5 pl-3 pr-5">Last Seen &amp; Last Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDE4D1]">
                  {trackerSummary.perMember.map((row) => {
                    const isSelected = memberFilterUid === row.uid;
                    return (
                      <tr
                        key={row.uid}
                        onClick={() =>
                          setMemberFilterUid(isSelected ? 'all' : row.uid)
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-emerald-50/70'
                            : 'hover:bg-[#F7F2E7]/60'
                        }`}
                      >
                        <td className="py-3 pl-5 pr-3 align-top whitespace-nowrap">
                          <div className="font-semibold text-stone-900">
                            {row.displayName}
                          </div>
                          <div className="font-mono text-[11px] text-stone-500">
                            @{row.username}
                          </div>
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums font-semibold text-stone-900 align-top">
                          {row.loginCount}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums text-stone-700 align-top">
                          {row.totalClicks}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums text-[#1B4D3E] font-semibold align-top">
                          {row.totalActions}
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded-full bg-[#F7F2E7] border border-[#E6DCC6] text-[11px] font-medium text-stone-800">
                            {row.favoriteTabLabel}
                          </span>
                        </td>
                        <td className="py-3 pl-3 pr-5 align-top min-w-[180px]">
                          <div className="font-medium text-stone-800 truncate max-w-[230px]">
                            {row.lastAction}
                          </div>
                          <div className="text-[11px] text-stone-500">
                            {formatShortTimestamp(row.lastSeenAt)}
                            {row.lastDevice ? ` · ${row.lastDevice}` : ''}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Chronological Real Activity Timeline */}
        <section className="fm-card overflow-hidden">
          <div className="px-6 py-4 fm-card-header flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="fm-icon-badge">
                  <Activity className="w-4 h-4" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-base font-semibold text-stone-900">
                    Real Activity Timeline ({filteredLogs.length})
                  </h3>
                  <p className="text-xs text-stone-500">
                    Exact time, member, device, tab clicks, price changes, and every action
                  </p>
                </div>
              </div>

              <select
                aria-label="Filter timeline by member"
                value={memberFilterUid}
                onChange={(e) => setMemberFilterUid(e.target.value)}
                className="rounded-xl fm-input px-3 py-1.5 text-xs font-medium self-start sm:self-auto"
              >
                <option value="all">All members</option>
                {members.map((m) => (
                  <option key={m.uid} value={m.uid}>
                    {m.displayName} (@{m.username})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'logins', label: 'Logins' },
                  { id: 'prices', label: 'Prices & Bills' },
                  { id: 'tabs', label: 'Tab Clicks' },
                  { id: 'daily', label: 'Daily Actions' },
                  { id: 'admin', label: 'Admin' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTrackerFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    trackerFilter === tab.id
                      ? 'bg-[#1B4D3E] text-white'
                      : 'bg-[#F7F2E7] text-stone-600 hover:bg-[#EFE7D4]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-6 text-xs text-stone-500 text-center">
              No tracked events match this filter yet. Member logins, tab clicks, price edits, groceries, and updates appear here live.
            </div>
          ) : (
            <ul className="divide-y divide-[#EDE4D1] max-h-[440px] overflow-y-auto">
              {filteredLogs.slice(0, 80).map((log) => {
                const badgeStyle =
                  log.action === 'login'
                    ? 'bg-emerald-50 text-[#1B4D3E] border-emerald-200'
                    : log.action === 'expense_edit' || log.action === 'budget_update'
                      ? 'bg-amber-50 text-amber-900 border-amber-200'
                      : log.action === 'expense_delete' || log.action === 'settlement_delete'
                        ? 'bg-red-50 text-red-800 border-red-200'
                        : log.action === 'tab_click'
                          ? 'bg-stone-100 text-stone-600 border-stone-200'
                          : 'bg-[#F7F2E7] text-stone-700 border-[#E6DCC6]';
                const actionLabel =
                  log.action === 'login'
                    ? 'Login'
                    : log.action === 'tab_click'
                      ? 'Tab Click'
                      : log.action === 'expense_add'
                        ? 'Expense Added'
                        : log.action === 'expense_edit'
                          ? 'Price / Bill Edit'
                          : log.action === 'expense_delete'
                            ? 'Bill Deleted'
                            : log.action === 'settlement_paid'
                              ? 'Paid'
                              : log.action === 'grocery_action'
                                ? 'Grocery'
                                : log.action === 'attendance_toggle'
                                  ? 'Attendance'
                                  : log.action === 'cook_swap'
                                    ? 'Cook Swap'
                                    : log.action === 'reminder_action'
                                      ? 'Reminder'
                                      : log.action === 'assistant_query'
                                        ? 'Assistant'
                                        : log.action === 'export_action'
                                          ? 'Recipe / View'
                                          : log.action === 'budget_update'
                                            ? 'Budget Update'
                                            : log.action === 'backup_merge'
                                              ? 'Backup Merge'
                                              : log.action === 'settings_update'
                                                ? 'Settings'
                                                : 'Access';

                return (
                  <li
                    key={log.id}
                    className="px-6 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${badgeStyle}`}
                        >
                          {actionLabel}
                        </span>
                        <span className="font-semibold text-stone-900">
                          {log.summary}
                        </span>
                      </div>
                      {log.detail ? (
                        <p className="text-stone-600">{log.detail}</p>
                      ) : null}
                      <p className="text-[11px] text-stone-400">
                        By {log.actorName}
                        {log.actorUsername ? ` (@${log.actorUsername})` : ''}
                        {log.device ? ` · ${log.device}` : ''}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-[11px] text-stone-500 shrink-0">
                      {formatShortTimestamp(log.createdAt)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
