import { useEffect, useState, type ChangeEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  ChefHat,
  Download,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  parseWorkspaceBackup,
  serializeWorkspaceBackup,
} from '../lib/backup';
import { DEFAULT_DAY_IMAGE, resolveDishImageUrl } from '../lib/dishImages';
import { triggerTextFileDownload } from '../lib/export';
import { getDefaultMethodForDish, resolveDishMethod } from '../lib/recipes';
import type { DayKey, DayMenu, Flatmate, MessState } from '../lib/types';
import { isCookingPaused } from '../lib/rota';
import { DishImage } from './DishImage';

interface MenuRotaViewProps {
  state: MessState;
  todayIso: string;
  onCookingPause: (id: string, paused: boolean) => Promise<void>;
  isAdmin?: boolean;
  onSaveMenuAndSettings: (patch: {
    flatName: string;
    currency: string;
    rotaStartDate: string;
    weeklyMenu: DayMenu[];
    flatmates: Flatmate[];
  }) => Promise<boolean> | void;
  onResetToSample: () => Promise<void> | void;
  onImportWorkspace?: (imported: MessState) => Promise<boolean> | void;
  onUploadDishPhoto: (dayKey: DayKey, file: File) => Promise<void>;
  onResetDishPhoto: (dayKey: DayKey) => Promise<void> | void;
  onOpenMethod: (dayKey: DayKey) => void;
}

export function MenuRotaView({
  state,
  todayIso,
  onCookingPause,
  isAdmin = true,
  onSaveMenuAndSettings,
  onResetToSample,
  onImportWorkspace,
  onUploadDishPhoto,
  onResetDishPhoto,
  onOpenMethod,
}: MenuRotaViewProps) {
  const [flatName, setFlatName] = useState(state.flatName);
  const [currency, setCurrency] = useState(state.currency);
  const [rotaStartDate, setRotaStartDate] = useState(state.rotaStartDate);
  const [weeklyMenu, setWeeklyMenu] = useState<DayMenu[]>(state.weeklyMenu);
  const [flatmates, setFlatmates] = useState<Flatmate[]>(state.flatmates);

  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [memberError, setMemberError] = useState<string | null>(null);
  const [uploadingDay, setUploadingDay] = useState<DayKey | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    setFlatName(state.flatName);
    setCurrency(state.currency);
    setRotaStartDate(state.rotaStartDate);
    setWeeklyMenu(state.weeklyMenu);
    setFlatmates(state.flatmates);
  }, [
    state.flatName,
    state.currency,
    state.rotaStartDate,
    state.weeklyMenu,
    state.flatmates,
  ]);

  const handleMenuChange = (
    index: number,
    field: 'lunch' | 'dinner',
    value: string,
  ) => {
    setWeeklyMenu((prev) =>
      prev.map((day, idx) => {
        if (idx !== index) return day;
        const updated = { ...day, [field]: value };
        if (field === 'dinner' && !day.method) {
          updated.method = getDefaultMethodForDish(value, day.day);
        }
        return updated;
      }),
    );
  };

  const handleDayPhotoUpload = async (
    dayKey: DayKey,
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    setUploadingDay(dayKey);
    try {
      await onUploadDishPhoto(dayKey, file);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Unable to upload dish image.',
      );
    } finally {
      setUploadingDay(null);
    }
  };

  const moveFlatmate = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= flatmates.length) return;
    const copy = [...flatmates];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    setFlatmates(copy);
  };

  const updateFlatmateField = (
    id: string,
    field: 'name' | 'phone',
    value: string,
  ) => {
    setFlatmates((prev) =>
      prev.map((f) => (f.id === id ? { ...f, [field]: value } : f)),
    );
  };

  const removeFlatmate = (id: string) => {
    if (flatmates.length <= 2) {
      setMemberError('Keep at least 2 flatmates for the cooking rota.');
      return;
    }
    setMemberError(null);
    setFlatmates((prev) => prev.filter((f) => f.id !== id));
  };

  const handleAddFlatmate = () => {
    const trimmed = newName.trim();
    if (trimmed.length < 2) {
      setMemberError('Enter a name (at least 2 characters).');
      return;
    }
    if (flatmates.length >= 8) {
      setMemberError('Maximum 8 flatmates supported in one rota.');
      return;
    }
    setMemberError(null);
    const id = `fm-${trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36).slice(-4)}`;
    const nextList = [...flatmates, { id, name: trimmed, phone: newPhone.trim() }];
    setFlatmates(nextList);
    setNewName('');
    setNewPhone('');
  };

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const cleanedFlatmates = flatmates
      .map((f) => ({ ...f, name: f.name.trim(), phone: f.phone.trim() }))
      .filter((f) => f.name.length > 0);

    if (cleanedFlatmates.length < 2) {
      setMemberError('Keep at least 2 named flatmates.');
      return;
    }
    setMemberError(null);

    const ok = await onSaveMenuAndSettings({
      flatName: flatName.trim() || 'Flat Mess',
      currency: currency.trim() || 'Rs.',
      rotaStartDate,
      weeklyMenu: weeklyMenu.map((d) => ({
        ...d,
        lunch: d.lunch.trim() || 'Not set',
        dinner: d.dinner.trim() || 'Not set',
        imageUrl: resolveDishImageUrl(d),
        method: resolveDishMethod(d),
      })),
      flatmates: cleanedFlatmates,
    });

    if (ok !== false) {
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2400);
    }
  };

  const handleExportBackup = () => {
    setBackupError(null);
    const safeFlat =
      state.flatName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'flat-mess';
    const stamp = new Date().toISOString().slice(0, 10);
    triggerTextFileDownload(
      `${safeFlat}-backup-${stamp}.json`,
      serializeWorkspaceBackup(state),
      'application/json;charset=utf-8',
    );
    setBackupNotice('Downloaded full flat backup (.json).');
    window.setTimeout(() => setBackupNotice(null), 2600);
  };

  const handleImportBackupFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportWorkspace) return;
    setBackupError(null);
    setBackupNotice(null);
    try {
      const text = await file.text();
      const result = parseWorkspaceBackup(text);
      if (result.ok === false) {
        setBackupError(result.error);
        return;
      }
      const ok = await onImportWorkspace(result.state);
      if (ok !== false) {
        setBackupNotice(
          `Restored "${result.state.flatName}" (${result.state.flatmates.length} flatmates, ${result.state.expenses.length} expenses).`,
        );
        window.setTimeout(() => setBackupNotice(null), 3500);
      }
    } catch {
      setBackupError('Could not read the selected backup file.');
    }
  };

  return (
    <form onSubmit={handleSaveAll} className="space-y-8">
      {/* Header action strip */}
      <div className="fm-card px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-base font-semibold text-stone-900">
            Weekly Menu &amp; Cook Order
          </h1>
          <p className="text-xs text-stone-500">
            Edit dishes, photos, and daily turn order
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!isAdmin ? (
            <span className="px-3 py-1.5 rounded-xl bg-[#F7F2E7] border border-[#E6DCC6] text-xs font-medium text-stone-600">
              View only · Admin can edit
            </span>
          ) : (
            <>
              {confirmReset ? (
                <div className="inline-flex items-center gap-2 text-xs">
                  <span className="text-stone-600">Reset to sample data?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onResetToSample();
                      setConfirmReset(false);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white font-medium hover:bg-red-700 cursor-pointer"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-2.5 py-1.5 rounded-lg fm-btn-secondary text-stone-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl fm-btn-secondary text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer min-h-[38px]"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reset Sample</span>
                </button>
              )}

              <motion.button
                type="submit"
                whileHover={{ scale: 1.015 }}
                whileTap={{ scale: 0.98 }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl fm-btn-primary text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer min-h-[38px]"
              >
                {savedNotice ? (
                  <>
                    <Check className="w-4 h-4" aria-hidden="true" />
                    <span>Saved!</span>
                  </>
                ) : (
                  <span>Save Changes</span>
                )}
              </motion.button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Editable 7-Day Weekly Menu with Dish Photos */}
        <section className="lg:col-span-7 fm-card overflow-hidden">
          <div className="px-6 py-4 fm-card-header">
            <h2 className="text-base font-semibold text-stone-900">
              7-Day Menu
            </h2>
            <p className="text-xs text-stone-500">
              Lunch &amp; dinner for each day
            </p>
          </div>

          {uploadError ? (
            <div
              role="alert"
              className="mx-6 mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
            >
              {uploadError}
            </div>
          ) : null}

          <div className="divide-y divide-[#E7DEC9]">
            {weeklyMenu.map((day, idx) => {
              const resolvedUrl = resolveDishImageUrl(day);
              const isCustomPhoto =
                Boolean(day.imageUrl) && day.imageUrl !== DEFAULT_DAY_IMAGE[day.day];
              return (
                <div
                  key={day.day}
                  className="px-6 py-4 flex flex-col sm:flex-row gap-4 sm:items-center hover:bg-[#F5EFE1]/40 transition-colors"
                >
                  <div className="flex items-center gap-3 sm:w-52 shrink-0">
                    <div className="w-20 h-[60px] rounded-xl overflow-hidden shrink-0 border border-[#E7DEC9] bg-[#F5EFE1]">
                      <DishImage
                        src={resolvedUrl}
                        alt={`${day.label} dish: ${day.dinner}`}
                        dishTitle={day.dinner}
                        compact
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="space-y-1.5 min-w-0">
                      <div className="text-sm font-semibold text-stone-900">
                        {day.label}
                      </div>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => onOpenMethod(day.day)}
                          aria-label={`Recipe for ${day.label} ${day.dinner}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#E6DCC6] bg-[#F7F2E7] text-xs font-medium text-[#1B4D3E] hover:bg-[#EFE7D4] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <ChefHat className="w-3 h-3" aria-hidden="true" />
                          <span>Recipe</span>
                        </button>
                        {isAdmin ? (
                          <>
                            <label className="inline-flex items-center gap-1 text-xs font-medium text-stone-700 hover:text-[#1B4D3E] hover:underline cursor-pointer">
                              <Camera className="w-3 h-3" aria-hidden="true" />
                              <span>
                                {uploadingDay === day.day ? 'Uploading...' : 'Photo'}
                              </span>
                              <input
                                type="file"
                                accept="image/*"
                                disabled={uploadingDay === day.day}
                                onChange={(e) => handleDayPhotoUpload(day.day, e)}
                                className="sr-only"
                                aria-label={`Upload picture for ${day.label}`}
                              />
                            </label>
                            {isCustomPhoto ? (
                              <button
                                type="button"
                                onClick={() => void onResetDishPhoto(day.day)}
                                className="text-xs text-stone-500 hover:text-stone-800 underline cursor-pointer"
                              >
                                Reset
                              </button>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label
                        htmlFor={`menu-${day.day}-lunch`}
                        className="block text-xs text-stone-500"
                      >
                        Lunch
                      </label>
                      <input
                        id={`menu-${day.day}-lunch`}
                        type="text"
                        value={day.lunch}
                        onChange={(e) => handleMenuChange(idx, 'lunch', e.target.value)}
                        className="w-full rounded-lg border border-[#E7DEC9] px-3 py-1.5 text-sm text-stone-900 bg-[#F5EFE1] focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor={`menu-${day.day}-dinner`}
                        className="block text-xs text-stone-500"
                      >
                        Dinner
                      </label>
                      <input
                        id={`menu-${day.day}-dinner`}
                        type="text"
                        value={day.dinner}
                        onChange={(e) => handleMenuChange(idx, 'dinner', e.target.value)}
                        className="w-full rounded-lg border border-[#E7DEC9] px-3 py-1.5 text-sm text-stone-900 bg-[#F5EFE1] focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Flatmates & Cooking Order */}
        <section className="lg:col-span-5 fm-card overflow-hidden">
          <div className="px-6 py-4 fm-card-header">
            <h2 className="text-base font-semibold text-stone-900">
              Cook Order ({flatmates.length})
            </h2>
            <p className="text-xs text-stone-500">
              1 person per day in turn order
            </p>
          </div>

          <div className="p-6 space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1">
                <label htmlFor="flat-name-input" className="block text-xs font-medium text-stone-700">
                  Flat name
                </label>
                <input
                  id="flat-name-input"
                  type="text"
                  value={flatName}
                  onChange={(e) => setFlatName(e.target.value)}
                  className="w-full rounded-lg border border-[#E7DEC9] px-3 py-1.5 text-sm text-stone-900 bg-[#F5EFE1] focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="currency-select" className="block text-xs font-medium text-stone-700">
                  Currency
                </label>
                <select
                  id="currency-select"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full rounded-lg border border-[#E7DEC9] px-2.5 py-1.5 text-sm text-stone-900 bg-[#F5EFE1] focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                >
                  <option value="Rs.">Rs. (PKR)</option>
                  <option value="INR">INR</option>
                  <option value="AED">AED</option>
                  <option value="$">$ (USD)</option>
                  <option value="£">£ (GBP)</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="rota-start-date" className="block text-xs font-medium text-stone-700">
                Cycle start date (Cook #1 starts here)
              </label>
              <input
                id="rota-start-date"
                type="date"
                value={rotaStartDate}
                onChange={(e) => setRotaStartDate(e.target.value)}
                className="w-full rounded-lg border border-[#E7DEC9] px-3 py-1.5 text-sm font-mono tabular-nums text-stone-900 bg-[#F5EFE1] focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
              />
            </div>

            <div className="border-t border-[#E7DEC9] pt-4 space-y-2.5">
              <div className="text-xs font-medium text-stone-700">
                Cooking availability
              </div>

              <div className="space-y-1.5">
                <p className="text-xs text-stone-600">Pause or resume a cook here. Changes take effect today and keep everyone in shared expenses.</p>
                {state.flatmates.map(person => {
                  const paused = isCookingPaused(state.cookingPauses, person.id, todayIso);
                  return (
                    <div key={person.id} className="fm-availability-row">
                      <div className="min-w-0"><strong className="block break-words">{person.name}</strong><span className="text-xs text-stone-600">{paused ? 'Paused' : 'In rotation'}</span></div>
                      {isAdmin && <button type="button" className="fm-btn-secondary rounded-lg px-3 py-1.5"
                        aria-label={`${paused ? 'Resume' : 'Pause'} cooking for ${person.name}`}
                        onClick={() => void onCookingPause(person.id, !paused)}>
                        {paused ? 'Resume' : 'Pause'}
                      </button>}
                    </div>
                  );
                })}
              </div>

              {memberError ? (
                <p className="text-xs text-red-700">{memberError}</p>
              ) : null}

              {isAdmin && <details className="fm-roster-editor">
                <summary>Edit names, numbers and turn order</summary>
              <div className="divide-y divide-[#E7DEC9] border border-[#E7DEC9] rounded-xl overflow-hidden">
                {flatmates.map((f, index) => (
                  <div
                    key={f.id}
                    className="fm-roster-row px-3 py-2.5 flex items-center gap-2 bg-[#FFFDF9]"
                  >
                    <span className="w-5 text-xs font-mono tabular-nums text-stone-400 shrink-0">
                      {index + 1}.
                    </span>

                    <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        aria-label={`Flatmate ${index + 1} name`}
                        value={f.name}
                        onChange={(e) => updateFlatmateField(f.id, 'name', e.target.value)}
                        className="w-full rounded border border-[#E7DEC9] px-2.5 py-1 text-sm font-medium text-stone-900 bg-[#F5EFE1] focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                      />
                      <input
                        type="tel"
                        aria-label={`${f.name} WhatsApp number`}
                        placeholder="WhatsApp (optional)"
                        value={f.phone}
                        onChange={(e) => updateFlatmateField(f.id, 'phone', e.target.value)}
                        className="w-full rounded border border-[#E7DEC9] px-2.5 py-1 text-xs font-mono text-stone-700 bg-[#F5EFE1] focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                      />
                    </div>

                    <div className="fm-roster-actions flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => moveFlatmate(index, -1)}
                        aria-label={`Move ${f.name} up`}
                        className="p-1.5 rounded text-stone-500 hover:text-stone-900 hover:bg-[#F5EFE1] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={index === flatmates.length - 1}
                        onClick={() => moveFlatmate(index, 1)}
                        aria-label={`Move ${f.name} down`}
                        className="p-1.5 rounded text-stone-500 hover:text-stone-900 hover:bg-[#F5EFE1] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeFlatmate(f.id)}
                        aria-label={`Remove ${f.name}`}
                        className="p-1.5 rounded text-stone-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              </details>}
            </div>

            {/* Add Flatmate Row */}
            {isAdmin && <div className="pt-2 border-t border-[#E7DEC9] space-y-2">
              <span className="block text-xs font-medium text-stone-700">
                Add flatmate to rota
              </span>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  aria-label="New flatmate name"
                  placeholder="Name (e.g. Tariq)"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="flex-1 rounded-lg border border-[#E7DEC9] px-3 py-1.5 text-sm text-stone-900 bg-[#F5EFE1] focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                />
                <input
                  type="tel"
                  aria-label="New flatmate WhatsApp number"
                  placeholder="+92300..."
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="sm:w-36 rounded-lg border border-[#E7DEC9] px-3 py-1.5 text-xs font-mono text-stone-700 bg-[#F5EFE1] focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                />
                <button
                  type="button"
                  onClick={handleAddFlatmate}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-800 text-sm font-medium hover:bg-[#F5EFE1] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add</span>
                </button>
              </div>
            </div>}

            {/* Workspace Backup & Restore */}
            <div className="pt-4 border-t border-[#E7DEC9] space-y-2.5">
              <div>
                <span className="block text-xs font-medium text-stone-700">
                  Backup &amp; Restore
                </span>
                <span className="block text-xs text-stone-500">
                  Save a copy or safely merge missing records (never deletes existing data)
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-700 text-xs font-medium hover:bg-[#F5EFE1] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
                  <span>Export Backup</span>
                </button>
                {isAdmin && onImportWorkspace ? (
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] text-stone-800 text-xs font-medium hover:bg-[#EFE7D4] cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
                    <span>Safe Merge</span>
                    <input
                      type="file"
                      accept="application/json,.json"
                      onChange={handleImportBackupFile}
                      className="sr-only"
                      aria-label="Import flat mess JSON backup"
                    />
                  </label>
                ) : null}
              </div>
              {backupError ? (
                <p role="alert" className="text-xs text-red-700">
                  {backupError}
                </p>
              ) : null}
              {backupNotice ? (
                <p role="status" className="text-xs text-[#1B4D3E] font-medium">
                  {backupNotice}
                </p>
              ) : null}
            </div>
          </div>
        </section>
      </div>
    </form>
  );
}
