import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Crown,
  Database,
  Lock,
  LogOut,
  Plus,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShoppingBasket,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { firebaseConfigStatus } from '../lib/firebase';
import type { WorkspaceSyncStatus } from '../lib/firestoreSync';
import { validatePasswordStrength } from '../lib/groupAuth';
import {
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type GroceryItem,
  type GroupMember,
  type MessState,
} from '../lib/types';

interface GroupSecurityViewProps {
  flatId: string;
  ownerUid: string | null;
  state: MessState;
  currentMember: GroupMember;
  members: GroupMember[];
  syncStatus: WorkspaceSyncStatus;
  canChangePassword: boolean;
  onOpenAdminPanel?: () => void;
  onUpdateMyProfile: (patch: {
    displayName?: string;
    flatmateId?: string | null;
  }) => Promise<boolean>;
  onChangePassword: (params: {
    currentPassword: string;
    newPassword: string;
  }) => Promise<boolean>;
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
  syncStatus,
  canChangePassword,
  onOpenAdminPanel,
  onUpdateMyProfile,
  onChangePassword,
  onAddGroceryItem,
  onToggleGroceryItem,
  onDeleteGroceryItem,
  onConvertBoughtToExpense,
  onSignOut,
}: GroupSecurityViewProps) {
  const isAdmin = Boolean(ownerUid && currentMember.uid === ownerUid);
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
        setPwdSuccess('Password updated.');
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
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B4D3E]">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <span className="font-mono">{flatId}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            Group &amp; Groceries
          </h1>
          <p className="text-xs text-stone-500">
            {activeMemberCount} active member{activeMemberCount === 1 ? '' : 's'} ·{' '}
            {pendingGroceries.length} item{pendingGroceries.length === 1 ? '' : 's'} to buy
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {isAdmin && onOpenAdminPanel ? (
            <button
              type="button"
              onClick={onOpenAdminPanel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl fm-btn-primary text-xs font-semibold cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Admin Panel</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void onSignOut()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl fm-btn-secondary text-xs font-medium cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Out ({currentMember.username})</span>
          </button>
        </div>
      </section>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* LEFT COLUMN (7 cols): Shared Shopping List + Flat Members Directory */}
        <div className="lg:col-span-7 space-y-8">
          {/* Shared Flat Shopping Checklist */}
          <section className="fm-card overflow-hidden">
            <div className="px-6 py-4 fm-card-header flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="fm-icon-badge">
                  <ShoppingBasket className="w-4 h-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-base font-semibold text-stone-900">
                    Shopping List
                  </h2>
                  <p className="text-xs text-stone-500">
                    Add items needed &amp; check off when bought
                  </p>
                </div>
              </div>
              {boughtGroceries.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onConvertBoughtToExpense(boughtGroceries)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl fm-btn-primary text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add {boughtGroceries.length} to Bills</span>
                </button>
              ) : null}
            </div>

            <form
              onSubmit={(e) => void handleAddGrocery(e)}
              className="p-4 sm:px-6 bg-[#F7F2E7]/80 border-b border-[#EDE4D1] grid grid-cols-1 sm:grid-cols-12 gap-2.5"
            >
              <input
                type="text"
                aria-label="Grocery item name"
                placeholder="Item (e.g. Oil, Onions, Soap)"
                value={groceryName}
                onChange={(e) => setGroceryName(e.target.value)}
                required
                className="sm:col-span-5 rounded-xl fm-input bg-[#FFFDF9] px-3 py-2 text-sm"
              />
              <input
                type="text"
                aria-label="Quantity"
                placeholder="Qty (e.g. 2 kg)"
                value={groceryQty}
                onChange={(e) => setGroceryQty(e.target.value)}
                className="sm:col-span-2 rounded-xl fm-input bg-[#FFFDF9] px-3 py-2 text-xs"
              />
              <select
                aria-label="Grocery category"
                value={groceryCat}
                onChange={(e) => setGroceryCat(e.target.value as ExpenseCategory)}
                className="sm:col-span-3 rounded-xl fm-input bg-[#FFFDF9] px-2.5 py-2 text-xs"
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
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-xl fm-btn-primary text-xs font-semibold px-3 py-2 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add</span>
              </button>
            </form>

            {groceries.length === 0 ? (
              <div className="p-8 text-center text-xs text-stone-500">
                Nothing needed right now. Add oil, veggies, or supplies above.
              </div>
            ) : (
              <ul className="divide-y divide-[#EDE4D1]">
                {groceries.map((item) => {
                  const canDelete =
                    isAdmin ||
                    item.addedByUid === currentMember.uid ||
                    item.bought;
                  return (
                    <li
                      key={item.id}
                      className={`px-6 py-3 flex items-center justify-between gap-3 ${
                        item.bought ? 'bg-[#F7F2E7]/60' : ''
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
                            {item.addedByName ? ` · ${item.addedByName}` : ''}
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

          {/* Flat Members Directory (read-only; managed inside Admin Panel) */}
          <section className="fm-card overflow-hidden">
            <div className="px-6 py-4 fm-card-header flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-stone-900">
                  Flat Members ({members.length})
                </h2>
                <p className="text-xs text-stone-500">
                  People who can sign in to this flat
                </p>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F7F2E7] border border-[#E6DCC6] text-[11px] font-semibold text-stone-700">
                <Shield className="w-3 h-3 text-[#1B4D3E]" aria-hidden="true" />
                <span>{isAdmin ? 'Admin' : 'Member'}</span>
              </span>
            </div>

            <ul className="divide-y divide-[#EDE4D1]">
              {members.map((member) => {
                const isOwner = member.uid === ownerUid;
                const isSelf = member.uid === currentMember.uid;
                const linkedFlatmate = member.flatmateId
                  ? flatmateNameById.get(member.flatmateId)
                  : null;

                return (
                  <li
                    key={member.uid}
                    className="px-6 py-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5 min-w-0">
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
                        {linkedFlatmate ? ` · Rota: ${linkedFlatmate}` : ''}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        {/* RIGHT COLUMN (5 cols): Profile, Password & Sync Status */}
        <div className="lg:col-span-5 space-y-8">
          {/* My Account & Rota Link */}
          <section className="fm-card overflow-hidden">
            <div className="px-6 py-4 fm-card-header">
              <h2 className="text-base font-semibold text-stone-900">
                Your Profile
              </h2>
              <p className="text-xs text-stone-500">
                Match your login to your name on the rota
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
                  Name
                </label>
                <input
                  id="my-display-name"
                  type="text"
                  required
                  value={myDisplayName}
                  onChange={(e) => setMyDisplayName(e.target.value)}
                  className="w-full rounded-xl fm-input px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="my-flatmate-link"
                  className="block text-xs font-medium text-stone-700"
                >
                  Your name on cook rota
                </label>
                <select
                  id="my-flatmate-link"
                  value={myFlatmateId}
                  onChange={(e) => setMyFlatmateId(e.target.value)}
                  className="w-full rounded-xl fm-input px-3 py-2 text-sm"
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
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl fm-btn-primary py-2.5 px-4 text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {profileSaved ? (
                  <>
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Saved!</span>
                  </>
                ) : (
                  <span>{profileBusy ? 'Saving...' : 'Save Profile'}</span>
                )}
              </button>
            </form>
          </section>

          {/* Change Password Card */}
          {canChangePassword ? (
            <section className="fm-card overflow-hidden">
              <div className="px-6 py-4 fm-card-header flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-stone-900">
                  Change Password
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
                    className="w-full rounded-xl fm-input px-3 py-2 text-sm"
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
                    className="w-full rounded-xl fm-input px-3 py-2 text-sm"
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
                    className="w-full rounded-xl fm-input px-3 py-2 text-sm"
                  />
                </div>

                <button
                  type="submit"
                  disabled={pwdBusy}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl fm-btn-secondary py-2.5 px-4 text-xs font-semibold text-[#1B4D3E] border-[#1B4D3E]/30 hover:bg-[#1B4D3E] hover:text-white disabled:opacity-50 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{pwdBusy ? 'Updating...' : 'Update Password'}</span>
                </button>
              </form>
            </section>
          ) : null}

          {/* Sync Status */}
          <section className="fm-card overflow-hidden">
            <div className="px-6 py-3.5 fm-card-header flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-[#1B4D3E]" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-stone-900">
                  Sync Status
                </h2>
              </div>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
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

            <dl className="px-6 py-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-stone-500">Project</dt>
                <dd className="font-mono text-stone-800 truncate">
                  {firebaseConfigStatus.config.projectId}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-stone-500">Mode</dt>
                <dd
                  className={`font-semibold ${
                    firebaseConfigStatus.isDemoProject
                      ? 'text-amber-700'
                      : 'text-[#1B4D3E]'
                  }`}
                >
                  {firebaseConfigStatus.isDemoProject ? 'Demo' : 'Live Production'}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}
