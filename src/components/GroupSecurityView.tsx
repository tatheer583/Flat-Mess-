import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShoppingBasket,
  Trash2,
  Unlock,
  UserCheck,
  UserPlus,
  UserX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { copyTextToClipboard } from '../lib/clipboard';
import { firebaseConfigStatus } from '../lib/firebase';
import type { WorkspaceSyncStatus } from '../lib/firestoreSync';
import {
  formatGroupInviteWhatsAppMessage,
  generateInviteCode,
  loginIdentifierToAuthEmail,
  normalizeUsername,
  validatePasswordStrength,
} from '../lib/groupAuth';
import { buildWhatsAppShareUrl } from '../lib/messages';
import {
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type GroceryItem,
  type GroupInviteConfig,
  type GroupMember,
  type GroupRole,
  type MemberStatus,
  type MessState,
} from '../lib/types';

interface GroupSecurityViewProps {
  flatId: string;
  ownerUid: string | null;
  state: MessState;
  currentMember: GroupMember;
  members: GroupMember[];
  inviteConfig: GroupInviteConfig | null;
  syncStatus: WorkspaceSyncStatus;
  canChangePassword: boolean;
  onUpdateMyProfile: (patch: {
    displayName?: string;
    flatmateId?: string | null;
  }) => Promise<boolean>;
  onChangePassword: (params: {
    currentPassword: string;
    newPassword: string;
  }) => Promise<boolean>;
  onUpdateMember: (
    memberUid: string,
    patch: Partial<{
      role: GroupRole;
      status: MemberStatus;
      flatmateId: string | null;
    }>,
  ) => Promise<boolean>;
  onRemoveMember: (memberUid: string) => Promise<boolean>;
  onUpdateInviteConfig: (config: {
    inviteCode: string;
    allowJoin: boolean;
  }) => Promise<boolean>;
  onProvisionMember: (params: {
    displayName: string;
    identifier: string;
    password: string;
    flatmateId?: string | null;
    role: GroupRole;
  }) => Promise<{ ok: true; username: string; displayName: string } | { ok: false; error: string }>;
  onAddGroceryItem: (payload: {
    name: string;
    quantity?: string;
    category: ExpenseCategory;
  }) => Promise<boolean>;
  onToggleGroceryItem: (item: GroceryItem) => Promise<void>;
  onDeleteGroceryItem: (itemId: string) => Promise<void>;
  onConvertBoughtToExpense: (items: GroceryItem[]) => void;
  onSignOut: () => Promise<void>;
}

export function GroupSecurityView({
  flatId,
  ownerUid,
  state,
  currentMember,
  members,
  inviteConfig,
  syncStatus,
  canChangePassword,
  onUpdateMyProfile,
  onChangePassword,
  onUpdateMember,
  onRemoveMember,
  onUpdateInviteConfig,
  onProvisionMember,
  onAddGroceryItem,
  onToggleGroceryItem,
  onDeleteGroceryItem,
  onConvertBoughtToExpense,
  onSignOut,
}: GroupSecurityViewProps) {
  const isAdmin = currentMember.role === 'admin' || currentMember.uid === ownerUid;
  const groceries = state.groceryItems ?? [];
  const boughtGroceries = useMemo(
    () => groceries.filter((g) => g.bought),
    [groceries],
  );
  const pendingGroceries = useMemo(
    () => groceries.filter((g) => !g.bought),
    [groceries],
  );

  // Grocery form state
  const [groceryName, setGroceryName] = useState('');
  const [groceryQty, setGroceryQty] = useState('');
  const [groceryCat, setGroceryCat] = useState<ExpenseCategory>('Groceries');
  const [groceryBusy, setGroceryBusy] = useState(false);

  // Invite controls state
  const [showInviteCode, setShowInviteCode] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<string | null>(null);

  // Admin direct member login creator state
  const [newMemberFlatmateId, setNewMemberFlatmateId] = useState('');
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberUsername, setNewMemberUsername] = useState('');
  const [newMemberPassword, setNewMemberPassword] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<GroupRole>('member');
  const [showNewMemberPwd, setShowNewMemberPwd] = useState(false);
  const [provisionBusy, setProvisionBusy] = useState(false);
  const [provisionError, setProvisionError] = useState('');
  const [provisionSuccess, setProvisionSuccess] = useState('');

  // Account profile & password state
  const [myDisplayName, setMyDisplayName] = useState(currentMember.displayName);
  const [myFlatmateId, setMyFlatmateId] = useState(currentMember.flatmateId ?? '');
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);

  useEffect(() => {
    setMyDisplayName(currentMember.displayName);
    setMyFlatmateId(currentMember.flatmateId ?? '');
  }, [currentMember.displayName, currentMember.flatmateId]);

  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmNewPwd, setConfirmNewPwd] = useState('');
  const [showPwdFields, setShowPwdFields] = useState(false);
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');

  const inviteShareUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}?join=${encodeURIComponent(flatId)}`;
  }, [flatId]);

  const inviteWhatsAppMessage = useMemo(() => {
    if (!inviteConfig) return '';
    return formatGroupInviteWhatsAppMessage({
      flatName: state.flatName,
      flatId,
      inviteCode: inviteConfig.inviteCode,
      appUrl: inviteShareUrl,
      adminName: currentMember.displayName,
    });
  }, [inviteConfig, state.flatName, flatId, inviteShareUrl, currentMember.displayName]);

  const handleCopyInvite = async () => {
    if (!inviteWhatsAppMessage) return;
    await copyTextToClipboard(inviteWhatsAppMessage);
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

  const handleAddGrocery = async (e: FormEvent) => {
    e.preventDefault();
    if (!groceryName.trim() || groceryBusy) return;
    setGroceryBusy(true);
    try {
      const ok = await onAddGroceryItem({
        name: groceryName.trim(),
        quantity: groceryQty.trim() || undefined,
        category: groceryCat,
      });
      if (ok) {
        setGroceryName('');
        setGroceryQty('');
      }
    } finally {
      setGroceryBusy(false);
    }
  };

  const handleSaveMyProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (profileBusy) return;
    const cleanName = myDisplayName.trim();
    if (cleanName.length < 2) return;
    setProfileBusy(true);
    try {
      const ok = await onUpdateMyProfile({
        displayName: cleanName,
        flatmateId: myFlatmateId || null,
      });
      if (ok) {
        setProfileSaved(true);
        window.setTimeout(() => setProfileSaved(false), 2200);
      }
    } finally {
      setProfileBusy(false);
    }
  };

  const handlePickFlatmatePreset = (fmId: string) => {
    setNewMemberFlatmateId(fmId);
    const found = state.flatmates.find((f) => f.id === fmId);
    if (found) {
      setNewMemberName(found.name);
      setNewMemberUsername(normalizeUsername(found.name));
    }
  };

  const handleProvisionMemberSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setProvisionError('');
    setProvisionSuccess('');

    if (newMemberName.trim().length < 2) {
      setProvisionError('Enter the flatmate name (at least 2 characters).');
      return;
    }
    const idCheck = loginIdentifierToAuthEmail(newMemberUsername);
    if (!idCheck.ok) {
      setProvisionError(idCheck.error);
      return;
    }
    const pwdCheck = validatePasswordStrength(newMemberPassword);
    if (!pwdCheck.valid) {
      setProvisionError(pwdCheck.error || 'Choose a stronger password.');
      return;
    }

    setProvisionBusy(true);
    try {
      const result = await onProvisionMember({
        displayName: newMemberName.trim(),
        identifier: newMemberUsername.trim(),
        password: newMemberPassword,
        flatmateId: newMemberFlatmateId || null,
        role: newMemberRole,
      });
      if (result.ok === false) {
        setProvisionError(result.error);
        return;
      }
      setProvisionSuccess(
        `Created login for ${result.displayName} (username: ${result.username}). Share their username and password privately; they can change their password after signing in.`,
      );
      setNewMemberFlatmateId('');
      setNewMemberName('');
      setNewMemberUsername('');
      setNewMemberPassword('');
      setNewMemberRole('member');
    } finally {
      setProvisionBusy(false);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPwdError('');
    setPwdSuccess('');

    if (!currentPwd) {
      setPwdError('Enter your current password.');
      return;
    }
    const check = validatePasswordStrength(newPwd);
    if (!check.valid) {
      setPwdError(check.error || 'Choose a stronger new password.');
      return;
    }
    if (newPwd !== confirmNewPwd) {
      setPwdError('New passwords do not match.');
      return;
    }

    setPwdBusy(true);
    try {
      const ok = await onChangePassword({
        currentPassword: currentPwd,
        newPassword: newPwd,
      });
      if (ok) {
        setCurrentPwd('');
        setNewPwd('');
        setConfirmNewPwd('');
        setPwdSuccess('Password updated securely.');
        window.setTimeout(() => setPwdSuccess(''), 3500);
      }
    } finally {
      setPwdBusy(false);
    }
  };

  const flatmateNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of state.flatmates) map.set(f.id, f.name);
    return map;
  }, [state.flatmates]);

  const activeMemberCount = members.filter((m) => m.status === 'active').length;

  return (
    <div className="space-y-8">
      {/* Header summary */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[#1B4D3E]">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <span>
              Group ID: <span className="font-mono font-semibold">{flatId}</span>
            </span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            Group Hub, Shopping List &amp; Security
          </h1>
          <p className="text-xs text-stone-500">
            {activeMemberCount} active member{activeMemberCount === 1 ? '' : 's'} ·{' '}
            {pendingGroceries.length} item{pendingGroceries.length === 1 ? '' : 's'} needed on shopping list
          </p>
        </div>

        <button
          type="button"
          onClick={() => void onSignOut()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-700 text-xs font-medium hover:bg-[#F5EFE1] transition-colors self-start sm:self-auto cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Sign Out ({currentMember.username})</span>
        </button>
      </section>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* LEFT COLUMN (7 cols): Shared Grocery List + Group Members */}
        <div className="lg:col-span-7 space-y-8">
          {/* Shared Flat Grocery & Supplies Checklist */}
          <section className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl overflow-hidden shadow-xs">
            <div className="px-6 py-4 border-b border-[#E7DEC9] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ShoppingBasket className="w-5 h-5 text-[#1B4D3E]" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-semibold text-stone-900">
                    Shared Grocery &amp; Supplies List
                  </h2>
                  <p className="text-xs text-stone-500">
                    Anyone can add low pantry items or tick them off while shopping
                  </p>
                </div>
              </div>
              {boughtGroceries.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onConvertBoughtToExpense(boughtGroceries)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1B4D3E] text-white text-xs font-medium hover:bg-[#143B2F] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Log {boughtGroceries.length} bought as Expense</span>
                </button>
              ) : null}
            </div>

            <form
              onSubmit={(e) => void handleAddGrocery(e)}
              className="p-4 sm:px-6 bg-[#F5EFE1]/70 border-b border-[#E7DEC9] grid grid-cols-1 sm:grid-cols-12 gap-2.5"
            >
              <input
                type="text"
                aria-label="Grocery item name"
                placeholder="Item needed (e.g. Cooking oil, Onions, Dish soap)"
                value={groceryName}
                onChange={(e) => setGroceryName(e.target.value)}
                required
                className="sm:col-span-5 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
              />
              <input
                type="text"
                aria-label="Quantity"
                placeholder="Qty (e.g. 2 kg)"
                value={groceryQty}
                onChange={(e) => setGroceryQty(e.target.value)}
                className="sm:col-span-2 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] px-3 py-2 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
              />
              <select
                aria-label="Grocery category"
                value={groceryCat}
                onChange={(e) => setGroceryCat(e.target.value as ExpenseCategory)}
                className="sm:col-span-3 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] px-2.5 py-2 text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
              >
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={groceryBusy}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-[#1B4D3E] text-white text-xs font-semibold px-3 py-2 hover:bg-[#143B2F] disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add</span>
              </button>
            </form>

            {groceries.length === 0 ? (
              <div className="p-8 text-center text-xs text-stone-500">
                Pantry list is clear. Add oil, flour, vegetables, or gas cylinder reminders here so the next person going to the market sees it live.
              </div>
            ) : (
              <ul className="divide-y divide-[#E7DEC9]">
                {groceries.map((item) => {
                  const canDelete =
                    isAdmin ||
                    item.addedByUid === currentMember.uid ||
                    item.bought;
                  return (
                    <li
                      key={item.id}
                      className={`px-6 py-3 flex items-center justify-between gap-3 ${
                        item.bought ? 'bg-[#F5EFE1]/50' : ''
                      }`}
                    >
                      <label className="flex items-start gap-3 cursor-pointer flex-1 min-w-0">
                        <input
                          type="checkbox"
                          checked={item.bought}
                          onChange={() => void onToggleGroceryItem(item)}
                          className="mt-1 accent-[#1B4D3E] w-4 h-4 shrink-0 cursor-pointer"
                        />
                        <div className="min-w-0">
                          <div
                            className={`text-sm font-medium ${
                              item.bought
                                ? 'line-through text-stone-400'
                                : 'text-stone-900'
                            }`}
                          >
                            {item.name}
                            {item.quantity ? (
                              <span className="ml-1.5 text-xs font-mono text-stone-500">
                                ({item.quantity})
                              </span>
                            ) : null}
                          </div>
                          <div className="text-[11px] text-stone-500">
                            {item.category}
                            {item.addedByName ? ` · Added by ${item.addedByName}` : ''}
                            {item.bought && item.boughtByName
                              ? ` · Bought by ${item.boughtByName}`
                              : ''}
                          </div>
                        </div>
                      </label>

                      {canDelete ? (
                        <button
                          type="button"
                          onClick={() => void onDeleteGroceryItem(item.id)}
                          aria-label={`Remove ${item.name}`}
                          className="p-1.5 rounded-lg text-stone-400 hover:text-red-700 hover:bg-red-50 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Registered Group Members & Access Control */}
          <section className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl overflow-hidden shadow-xs">
            <div className="px-6 py-4 border-b border-[#E7DEC9] flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-stone-900">
                  Registered Group Members ({members.length})
                </h2>
                <p className="text-xs text-stone-500">
                  Only active members listed here can access this flat&apos;s data
                </p>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F5EFE1] border border-[#E7DEC9] text-[11px] font-medium text-stone-700">
                <Shield className="w-3 h-3 text-[#1B4D3E]" aria-hidden="true" />
                <span>{isAdmin ? 'Admin access' : 'Member access'}</span>
              </span>
            </div>

            <ul className="divide-y divide-[#E7DEC9]">
              {members.map((member) => {
                const isOwner = member.uid === ownerUid;
                const isSelf = member.uid === currentMember.uid;
                const linkedFlatmate = member.flatmateId
                  ? flatmateNameById.get(member.flatmateId)
                  : null;

                return (
                  <li
                    key={member.uid}
                    className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-stone-900">
                          {member.displayName}
                        </span>
                        {isSelf ? (
                          <span className="px-1.5 py-0.5 rounded bg-[#1B4D3E]/10 text-[#1B4D3E] text-[10px] font-semibold">
                            You
                          </span>
                        ) : null}
                        {isOwner ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-semibold">
                            <Crown className="w-3 h-3" aria-hidden="true" />
                            <span>Owner</span>
                          </span>
                        ) : member.role === 'admin' ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-[#1B4D3E] text-[10px] font-semibold">
                            Admin
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-[#F5EFE1] text-stone-600 text-[10px] font-medium">
                            Member
                          </span>
                        )}
                        {member.status === 'revoked' ? (
                          <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 text-[10px] font-semibold">
                            Revoked
                          </span>
                        ) : null}
                      </div>

                      <div className="text-xs text-stone-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-mono">@{member.username}</span>
                        {linkedFlatmate ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Rota profile: {linkedFlatmate}</span>
                          </>
                        ) : (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700">Not linked to rota</span>
                          </>
                        )}
                      </div>
                    </div>

                    {isAdmin && !isOwner ? (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateMember(member.uid, {
                              role: member.role === 'admin' ? 'member' : 'admin',
                            })
                          }
                          className="px-2.5 py-1 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-xs font-medium text-stone-700 hover:bg-[#F5EFE1] cursor-pointer"
                        >
                          {member.role === 'admin' ? 'Make Member' : 'Make Admin'}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateMember(member.uid, {
                              status:
                                member.status === 'active' ? 'revoked' : 'active',
                            })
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
                              <span>Revoke</span>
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
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveUid(null)}
                              className="px-2 py-1 rounded-lg border border-[#E7DEC9] text-xs text-stone-600 cursor-pointer"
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

        {/* RIGHT COLUMN (5 cols): Admin Member Provisioner + Invite + Account */}
        <div className="lg:col-span-5 space-y-8">
          {/* Admin Direct Member Login Creator (ideal for private 5-member flats) */}
          {isAdmin ? (
            <section className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl overflow-hidden shadow-xs">
              <div className="px-6 py-4 border-b border-[#E7DEC9] flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#1B4D3E]" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-semibold text-stone-900">
                    Create Member Login
                  </h2>
                  <p className="text-xs text-stone-500">
                    Set up a private username &amp; password for each flatmate directly
                  </p>
                </div>
              </div>

              <form
                onSubmit={(e) => void handleProvisionMemberSubmit(e)}
                className="p-6 space-y-3.5"
              >
                {provisionError ? (
                  <div
                    role="alert"
                    className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800 flex items-start gap-2"
                  >
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{provisionError}</span>
                  </div>
                ) : null}

                {provisionSuccess ? (
                  <div
                    role="status"
                    className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-[#1B4D3E] flex items-start gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{provisionSuccess}</span>
                  </div>
                ) : null}

                <div className="space-y-1">
                  <label
                    htmlFor="provision-flatmate-preset"
                    className="block text-xs font-medium text-stone-700"
                  >
                    Select Flatmate from Rota
                  </label>
                  <select
                    id="provision-flatmate-preset"
                    value={newMemberFlatmateId}
                    onChange={(e) => handlePickFlatmatePreset(e.target.value)}
                    className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                  >
                    <option value="">Choose flatmate (or type manually below)</option>
                    {state.flatmates.map((f) => {
                      const alreadyLinked = members.some(
                        (m) => m.flatmateId === f.id && m.status === 'active',
                      );
                      return (
                        <option key={f.id} value={f.id}>
                          {f.name}
                          {alreadyLinked ? ' (has login)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="provision-name"
                      className="block text-xs font-medium text-stone-700"
                    >
                      Member Name
                    </label>
                    <input
                      id="provision-name"
                      type="text"
                      required
                      placeholder="e.g. Waqar"
                      value={newMemberName}
                      onChange={(e) => setNewMemberName(e.target.value)}
                      className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="provision-username"
                      className="block text-xs font-medium text-stone-700"
                    >
                      Username (Login Name)
                    </label>
                    <input
                      id="provision-username"
                      type="text"
                      required
                      placeholder="e.g. waqar"
                      value={newMemberUsername}
                      onChange={(e) => setNewMemberUsername(e.target.value)}
                      className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm font-mono text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2 space-y-1">
                    <label
                      htmlFor="provision-password"
                      className="block text-xs font-medium text-stone-700"
                    >
                      Initial Password
                    </label>
                    <div className="relative">
                      <input
                        id="provision-password"
                        type={showNewMemberPwd ? 'text' : 'password'}
                        required
                        placeholder="Min 8 chars, letters + numbers"
                        value={newMemberPassword}
                        onChange={(e) => setNewMemberPassword(e.target.value)}
                        className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] pl-3 pr-9 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewMemberPwd((v) => !v)}
                        aria-label={showNewMemberPwd ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-stone-500 hover:text-stone-800 cursor-pointer"
                      >
                        {showNewMemberPwd ? (
                          <EyeOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="provision-role"
                      className="block text-xs font-medium text-stone-700"
                    >
                      Role
                    </label>
                    <select
                      id="provision-role"
                      value={newMemberRole}
                      onChange={(e) => setNewMemberRole(e.target.value as GroupRole)}
                      className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-2.5 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                    >
                      <option value="member">Member</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={provisionBusy}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1B4D3E] text-white py-2.5 px-4 text-xs font-semibold hover:bg-[#143B2F] disabled:opacity-50 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{provisionBusy ? 'Creating account...' : 'Create Member Login'}</span>
                </button>
              </form>
            </section>
          ) : null}

          {/* Admin Invite Passcode & Group Lock */}
          {isAdmin && inviteConfig ? (
            <section className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl overflow-hidden shadow-xs">
              <div className="px-6 py-4 border-b border-[#E7DEC9] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#1B4D3E]" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-stone-900">
                    Group Invite &amp; Join Lock
                  </h2>
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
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
                <div className="grid grid-cols-1 gap-3">
                  <div className="rounded-xl bg-[#F5EFE1] border border-[#E7DEC9] px-4 py-3 space-y-1">
                    <span className="text-[11px] font-medium text-stone-500 block">
                      Flat Group ID
                    </span>
                    <span className="font-mono text-sm font-bold text-stone-900 select-all">
                      {flatId}
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#F5EFE1] border border-[#E7DEC9] px-4 py-3 flex items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <span className="text-[11px] font-medium text-stone-500 block">
                        Secret Invite Passcode
                      </span>
                      <span className="font-mono text-sm font-bold tracking-wider text-stone-900 select-all">
                        {showInviteCode ? inviteConfig.inviteCode : '••-••••-••••'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowInviteCode((v) => !v)}
                      aria-label={showInviteCode ? 'Hide invite passcode' : 'Show invite passcode'}
                      className="p-2 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-600 hover:text-stone-900 cursor-pointer shrink-0"
                    >
                      {showInviteCode ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyInvite()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#1B4D3E] text-white text-xs font-semibold hover:bg-[#143B2F] cursor-pointer"
                  >
                    {copiedInvite ? (
                      <>
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Invite Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copy Invite</span>
                      </>
                    )}
                  </button>

                  <a
                    href={buildWhatsAppShareUrl(inviteWhatsAppMessage)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-800 text-xs font-semibold hover:bg-[#F5EFE1]"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>WhatsApp Invite</span>
                  </a>
                </div>

                <div className="pt-3 border-t border-[#E7DEC9] flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={inviteBusy}
                    onClick={() => void handleRotateCode()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-700 text-xs font-medium hover:bg-[#F5EFE1] disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Rotate Passcode</span>
                  </button>

                  <button
                    type="button"
                    disabled={inviteBusy}
                    onClick={() => void handleToggleAllowJoin()}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium disabled:opacity-50 cursor-pointer ${
                      inviteConfig.allowJoin
                        ? 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
                        : 'border-emerald-200 bg-emerald-50 text-[#1B4D3E] hover:bg-emerald-100'
                    }`}
                  >
                    {inviteConfig.allowJoin ? (
                      <>
                        <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Lock New Joins</span>
                      </>
                    ) : (
                      <>
                        <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Unlock Joins</span>
                      </>
                    )}
                  </button>
                </div>

                <p className="text-[11px] text-stone-500 leading-relaxed">
                  Tip: Once all your flatmates have joined, tap <strong>Lock New Joins</strong> so no outsider can join even with an old invite code.
                </p>
              </div>
            </section>
          ) : null}

          {/* My Account & Rota Link */}
          <section className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl overflow-hidden shadow-xs">
            <div className="px-6 py-4 border-b border-[#E7DEC9]">
              <h2 className="text-base font-semibold text-stone-900">
                Your Member Profile
              </h2>
              <p className="text-xs text-stone-500">
                Link your login to your name on the cooking rota
              </p>
            </div>

            <form
              onSubmit={(e) => void handleSaveMyProfile(e)}
              className="p-6 space-y-4"
            >
              <div className="space-y-1">
                <label
                  htmlFor="my-display-name"
                  className="block text-xs font-medium text-stone-700"
                >
                  Display Name
                </label>
                <input
                  id="my-display-name"
                  type="text"
                  required
                  value={myDisplayName}
                  onChange={(e) => setMyDisplayName(e.target.value)}
                  className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="my-flatmate-link"
                  className="block text-xs font-medium text-stone-700"
                >
                  Who are you in the cooking rota?
                </label>
                <select
                  id="my-flatmate-link"
                  value={myFlatmateId}
                  onChange={(e) => setMyFlatmateId(e.target.value)}
                  className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                >
                  <option value="">Not linked yet</option>
                  {state.flatmates.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={profileBusy}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1B4D3E] text-white py-2 px-4 text-xs font-semibold hover:bg-[#143B2F] disabled:opacity-50 cursor-pointer"
              >
                {profileSaved ? (
                  <>
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Profile saved</span>
                  </>
                ) : (
                  <span>{profileBusy ? 'Saving...' : 'Save Profile'}</span>
                )}
              </button>
            </form>
          </section>

          {/* Change Password Card */}
          {canChangePassword ? (
            <section className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl overflow-hidden shadow-xs">
              <div className="px-6 py-4 border-b border-[#E7DEC9] flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-stone-900">
                  Change Your Password
                </h2>
                <button
                  type="button"
                  onClick={() => setShowPwdFields((v) => !v)}
                  className="text-xs font-medium text-[#1B4D3E] hover:underline cursor-pointer"
                >
                  {showPwdFields ? 'Hide' : 'Show'}
                </button>
              </div>

              <form
                onSubmit={(e) => void handlePasswordSubmit(e)}
                className="p-6 space-y-3"
              >
                {pwdError ? (
                  <div
                    role="alert"
                    className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800 flex items-start gap-2"
                  >
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{pwdError}</span>
                  </div>
                ) : null}

                {pwdSuccess ? (
                  <div
                    role="status"
                    className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-[#1B4D3E] flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{pwdSuccess}</span>
                  </div>
                ) : null}

                <div className="space-y-1">
                  <label
                    htmlFor="current-password"
                    className="block text-xs font-medium text-stone-700"
                  >
                    Current Password
                  </label>
                  <input
                    id="current-password"
                    type={showPwdFields ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={currentPwd}
                    onChange={(e) => setCurrentPwd(e.target.value)}
                    className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="new-password"
                    className="block text-xs font-medium text-stone-700"
                  >
                    New Password
                  </label>
                  <input
                    id="new-password"
                    type={showPwdFields ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Min 8 chars, letters + numbers"
                    value={newPwd}
                    onChange={(e) => setNewPwd(e.target.value)}
                    className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="confirm-new-password"
                    className="block text-xs font-medium text-stone-700"
                  >
                    Confirm New Password
                  </label>
                  <input
                    id="confirm-new-password"
                    type={showPwdFields ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmNewPwd}
                    onChange={(e) => setConfirmNewPwd(e.target.value)}
                    className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={pwdBusy}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#1B4D3E] bg-[#FFFDF9] text-[#1B4D3E] py-2 px-4 text-xs font-semibold hover:bg-[#1B4D3E] hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{pwdBusy ? 'Updating...' : 'Update Password'}</span>
                </button>
              </form>
            </section>
          ) : null}

          {/* Firebase & Sync Connection Status */}
          <section className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl overflow-hidden shadow-xs">
            <div className="px-6 py-3.5 border-b border-[#E7DEC9] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-[#1B4D3E]" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-stone-900">
                  Cloud Sync &amp; Firebase Project
                </h2>
              </div>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                  syncStatus === 'live'
                    ? 'bg-emerald-100 text-[#1B4D3E]'
                    : syncStatus === 'syncing'
                      ? 'bg-amber-100 text-amber-900'
                      : 'bg-stone-200 text-stone-700'
                }`}
              >
                {syncStatus === 'offline' ? (
                  <WifiOff className="w-3 h-3" aria-hidden="true" />
                ) : (
                  <Wifi className="w-3 h-3" aria-hidden="true" />
                )}
                <span>
                  {syncStatus === 'live'
                    ? 'Live'
                    : syncStatus === 'syncing'
                      ? 'Syncing'
                      : 'Offline'}
                </span>
              </span>
            </div>

            <dl className="px-6 py-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-stone-500">Project ID</dt>
                <dd className="font-mono font-medium text-stone-900 truncate">
                  {firebaseConfigStatus.config.projectId}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-stone-500">Firestore DB</dt>
                <dd className="font-mono text-stone-700 truncate">
                  {firebaseConfigStatus.displayDatabaseId}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-stone-500">Config source</dt>
                <dd className="font-mono text-stone-700">
                  {firebaseConfigStatus.source === 'env'
                    ? 'VITE_FIREBASE_* env'
                    : 'firebase-applet-config.json'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-stone-500">Environment</dt>
                <dd
                  className={`font-semibold ${
                    firebaseConfigStatus.isDemoProject
                      ? 'text-amber-700'
                      : 'text-[#1B4D3E]'
                  }`}
                >
                  {firebaseConfigStatus.isDemoProject
                    ? 'Demo Project (Not Production)'
                    : 'Custom Firebase Project'}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}
