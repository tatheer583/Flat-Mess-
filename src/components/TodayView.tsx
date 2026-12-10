import { useMemo, useState, type ChangeEvent } from 'react';
import {
  Bell,
  Camera,
  Check,
  ChefHat,
  Copy,
  ExternalLink,
  RotateCcw,
  Share2,
  ShoppingBasket,
  Users,
  Utensils,
} from 'lucide-react';
import { motion } from 'motion/react';
import { copyTextToClipboard } from '../lib/clipboard';
import { addDaysIso, formatDisplayDate, getMonthKeyFromIso } from '../lib/dates';
import { toPublicAssetUrl } from '../lib/dishImages';
import { calculateMonthlySummary, formatCurrency } from '../lib/expenses';
import {
  buildWhatsAppShareUrl,
  formatDailyWhatsAppMessage,
  formatPersonalCookAlert,
} from '../lib/messages';
import { getEatingFlatmateIds } from '../lib/groupAuth';
import { getSevenDayRota } from '../lib/rota';
import type { DayKey, GroupMember, MessState, ReminderLogEntry } from '../lib/types';
import { DishImage } from './DishImage';

interface TodayViewProps {
  state: MessState;
  todayIso: string;
  isAdmin?: boolean;
  currentMember?: GroupMember | null;
  onToggleAttendance?: (
    dateIso: string,
    flatmateId: string,
    eating: boolean,
  ) => void;
  onSwapCook: (date: string, flatmateId: string | null) => void;
  onLogReminder: (entry: Omit<ReminderLogEntry, 'id' | 'sentAt'>) => void;
  onGoToTab: (
    tab: 'today' | 'expenses' | 'menu' | 'month' | 'reminders' | 'group',
  ) => void;
  onUploadDishPhoto: (dayKey: DayKey, file: File) => Promise<void>;
  onOpenMethod: (dayKey: DayKey, cookName?: string) => void;
}

export function TodayView({
  state,
  todayIso,
  isAdmin = true,
  currentMember,
  onToggleAttendance,
  onSwapCook,
  onLogReminder,
  onGoToTab,
  onUploadDishPhoto,
  onOpenMethod,
}: TodayViewProps) {
  const [copiedGroup, setCopiedGroup] = useState(false);
  const [copiedCook, setCopiedCook] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoFeedback, setPhotoFeedback] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const rota = useMemo(
    () =>
      getSevenDayRota(
        state.flatmates,
        state.rotaStartDate,
        todayIso,
        state.weeklyMenu,
        state.cookOverrides,
      ),
    [
      state.flatmates,
      state.rotaStartDate,
      todayIso,
      state.weeklyMenu,
      state.cookOverrides,
    ],
  );

  const todayEntry = rota[0];
  const tomorrowEntry = rota[1];
  const currentMonthKey = getMonthKeyFromIso(todayIso);
  const monthSummary = useMemo(
    () =>
      calculateMonthlySummary(
        state.expenses,
        state.flatmates,
        currentMonthKey,
        state.settlementPayments ?? [],
      ),
    [state.expenses, state.flatmates, currentMonthKey, state.settlementPayments],
  );

  const eatingIdsToday = useMemo(
    () => getEatingFlatmateIds(state.flatmates, state.mealAttendance, todayIso),
    [state.flatmates, state.mealAttendance, todayIso],
  );

  const myFlatmateId = currentMember?.flatmateId ?? null;
  const myNextTurn = useMemo(() => {
    if (!myFlatmateId) return null;
    const idx = rota.findIndex((row) => row.cook?.id === myFlatmateId);
    if (idx < 0) return null;
    return { daysAway: idx, row: rota[idx] };
  }, [myFlatmateId, rota]);

  const myPersonSummary = useMemo(() => {
    if (!myFlatmateId) return null;
    return monthSummary.perPerson.find((p) => p.id === myFlatmateId) ?? null;
  }, [myFlatmateId, monthSummary.perPerson]);

  const pendingGroceryCount = useMemo(
    () => (state.groceryItems ?? []).filter((item) => !item.bought).length,
    [state.groceryItems],
  );

  const cookName = todayEntry?.cook?.name ?? 'Unassigned';
  const tomorrowCookName = tomorrowEntry?.cook?.name ?? null;
  const todayDishTitle =
    todayEntry?.dinner && todayEntry.dinner !== 'Not set'
      ? todayEntry.dinner
      : todayEntry?.lunch ?? 'Daily Dish';

  const dailyWhatsAppText = useMemo(
    () =>
      formatDailyWhatsAppMessage({
        flatName: state.flatName,
        date: todayIso,
        cookName,
        tomorrowCookName,
        lunch: todayEntry?.lunch ?? 'Not set',
        dinner: todayEntry?.dinner ?? 'Not set',
        includeTomorrow: state.reminderConfig.includeTomorrow,
      }),
    [
      state.flatName,
      todayIso,
      cookName,
      tomorrowCookName,
      todayEntry?.lunch,
      todayEntry?.dinner,
      state.reminderConfig.includeTomorrow,
    ],
  );

  const personalAlertText = useMemo(
    () =>
      formatPersonalCookAlert({
        flatName: state.flatName,
        date: todayIso,
        cookName,
        lunch: todayEntry?.lunch ?? 'Not set',
        dinner: todayEntry?.dinner ?? 'Not set',
      }),
    [state.flatName, todayIso, cookName, todayEntry?.lunch, todayEntry?.dinner],
  );

  const groupShareUrl = buildWhatsAppShareUrl(dailyWhatsAppText);
  const cookShareUrl = buildWhatsAppShareUrl(
    personalAlertText,
    todayEntry?.cook?.phone,
  );

  const handleCopyGroup = async () => {
    await copyTextToClipboard(dailyWhatsAppText);
    setCopiedGroup(true);
    onLogReminder({
      date: todayIso,
      cookName,
      message: dailyWhatsAppText,
      channel: 'WhatsApp Copy',
    });
    window.setTimeout(() => setCopiedGroup(false), 2200);
  };

  const handleCopyCookAlert = async () => {
    await copyTextToClipboard(personalAlertText);
    setCopiedCook(true);
    window.setTimeout(() => setCopiedCook(false), 2200);
  };

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !todayEntry) return;
    setPhotoError(null);
    setUploadingPhoto(true);
    try {
      await onUploadDishPhoto(todayEntry.dayKey, file);
      setPhotoFeedback(`Updated ${todayEntry.weekdayName} dish picture.`);
      window.setTimeout(() => setPhotoFeedback(null), 3000);
    } catch (err) {
      setPhotoError(
        err instanceof Error ? err.message : 'Unable to upload dish picture.',
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleShareDishPicture = async () => {
    if (!todayEntry) return;
    setPhotoError(null);
    const caption = `${todayDishTitle} (${todayEntry.weekdayName}) by ${cookName} — ${state.flatName}\n${dailyWhatsAppText}`;

    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        const imageSrc = toPublicAssetUrl(todayEntry.imageUrl);
        const absUrl =
          imageSrc.startsWith('http') || imageSrc.startsWith('data:')
            ? imageSrc
            : `${window.location.origin}${imageSrc}`;
        try {
          const resp = await fetch(absUrl);
          const blob = await resp.blob();
          const file = new File([blob], `${todayEntry.dayKey}-dish.jpg`, {
            type: blob.type || 'image/jpeg',
          });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({
              title: `${todayDishTitle} — ${state.flatName}`,
              text: caption,
              files: [file],
            });
            setPhotoFeedback('Shared dish picture with message.');
            window.setTimeout(() => setPhotoFeedback(null), 2600);
            return;
          }
        } catch {
          // Fall back to text share or clipboard
        }
        await navigator.share({
          title: `${todayDishTitle} — ${state.flatName}`,
          text: caption,
          url: absUrl,
        });
        setPhotoFeedback('Shared dish link with message.');
        window.setTimeout(() => setPhotoFeedback(null), 2600);
        return;
      }
    } catch {
      // User dismissed native share sheet or unsupported in iframe; copy caption cleanly
    }

    await copyTextToClipboard(caption);
    setPhotoFeedback('Copied dish photo caption for WhatsApp.');
    window.setTimeout(() => setPhotoFeedback(null), 2600);
  };

  return (
    <div className="space-y-8">
      {/* Personalized Member Status Strip */}
      {currentMember ? (
        <section className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-xs text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold text-stone-900">
              Assalam-o-Alaikum, {currentMember.displayName}
            </span>
            <span className="text-stone-400" aria-hidden="true">·</span>
            {myNextTurn ? (
              <span className="text-[#1B4D3E] font-medium">
                {myNextTurn.daysAway === 0
                  ? 'You are on cooking duty today!'
                  : myNextTurn.daysAway === 1
                    ? 'Your cooking turn is tomorrow'
                    : `Your next turn: ${myNextTurn.row.weekdayName} (in ${myNextTurn.daysAway} days)`}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onGoToTab('group')}
                className="text-amber-700 hover:underline font-medium cursor-pointer"
              >
                Link your rota name in Group tab
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {myPersonSummary ? (
              <button
                type="button"
                onClick={() => onGoToTab('month')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F5EFE1] border border-[#E7DEC9] text-stone-800 hover:bg-[#EFE7D4] cursor-pointer"
              >
                <span className="text-stone-500">Your balance:</span>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    myPersonSummary.netBalance > 0.01
                      ? 'text-[#1B4D3E]'
                      : myPersonSummary.netBalance < -0.01
                        ? 'text-red-700'
                        : 'text-stone-700'
                  }`}
                >
                  {myPersonSummary.netBalance > 0.01 ? '+' : ''}
                  {formatCurrency(myPersonSummary.netBalance, state.currency)}
                </span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => onGoToTab('group')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F5EFE1] border border-[#E7DEC9] text-stone-800 hover:bg-[#EFE7D4] cursor-pointer"
            >
              <ShoppingBasket className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
              <span>
                {pendingGroceryCount > 0
                  ? `${pendingGroceryCount} grocery item${pendingGroceryCount === 1 ? '' : 's'} needed`
                  : 'Grocery list clear'}
              </span>
            </button>
          </div>
        </section>
      ) : null}

      {/* Focal Anchor: Split Editorial Kitchen Hero + Dish Photography */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl overflow-hidden shadow-xs"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          {/* Left: Today's Duty, Menu & Actions */}
          <div className="lg:col-span-7 p-6 md:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
                <span className="font-medium text-stone-700">{state.flatName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {formatDisplayDate(todayIso)}
                </span>
                <span aria-hidden="true">·</span>
                <span>{todayEntry?.weekdayName}</span>
                {todayEntry?.isOverride ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-700 font-medium">Manual swap</span>
                  </>
                ) : null}
              </div>

              <div className="space-y-1">
                <p className="text-xs font-medium text-stone-500">
                  Today&apos;s cook &amp; kitchen duty
                </p>
                <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-stone-900">
                  {cookName}
                </h1>
                <p className="text-xs text-stone-600">
                  All-in-one daily turn: cooks meals, washes plates &amp; cleans kitchen
                </p>
              </div>

              {/* Clean Lunch / Dinner + Cook Swap Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[#E7DEC9]">
                <div className="space-y-0.5">
                  <span className="text-xs text-stone-500 block">Lunch</span>
                  <p className="text-sm font-semibold text-stone-900">
                    {todayEntry?.lunch}
                  </p>
                </div>

                <div className="space-y-0.5">
                  <div className="flex items-center justify-between text-xs text-stone-500">
                    <span>Dinner</span>
                    <button
                      type="button"
                      onClick={() => onGoToTab('menu')}
                      className="text-[#1B4D3E] hover:underline font-medium cursor-pointer"
                    >
                      Edit menu
                    </button>
                  </div>
                  <p className="text-sm font-semibold text-stone-900">
                    {todayEntry?.dinner}
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-[#E7DEC9] flex flex-wrap items-center justify-between gap-3">
                <label
                  htmlFor="swap-today-cook"
                  className="text-xs font-medium text-stone-600 shrink-0"
                >
                  Swap today&apos;s cook
                </label>
                <div className="flex items-center gap-2 min-w-0">
                  <select
                    id="swap-today-cook"
                    value={todayEntry?.cook?.id ?? ''}
                    onChange={(e) => onSwapCook(todayIso, e.target.value)}
                    className="text-sm border border-[#E7DEC9] rounded-lg px-3 py-1.5 bg-[#F5EFE1] text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                  >
                    {state.flatmates.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                  {todayEntry?.isOverride ? (
                    <button
                      type="button"
                      onClick={() => onSwapCook(todayIso, null)}
                      aria-label="Reset today's cook override"
                      title="Reset to scheduled rotation"
                      className="p-2 rounded-lg border border-[#E7DEC9] text-stone-600 hover:text-stone-900 hover:bg-[#F5EFE1] cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-2.5">
              <motion.button
                type="button"
                whileHover={{ scale: 1.015 }}
                whileTap={{ scale: 0.98 }}
                onClick={handleCopyGroup}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#1B4D3E] text-white text-sm font-medium hover:bg-[#143B2F] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B4D3E] whitespace-nowrap shrink-0 cursor-pointer min-h-[42px]"
              >
                {copiedGroup ? (
                  <>
                    <Check className="w-4 h-4" aria-hidden="true" />
                    <span>Copied for WhatsApp</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" aria-hidden="true" />
                    <span>Copy for WhatsApp group</span>
                  </>
                )}
              </motion.button>

              <a
                href={groupShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-800 text-sm font-medium hover:bg-[#F5EFE1] transition-colors whitespace-nowrap shrink-0 min-h-[42px]"
              >
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
                <span>Open in WhatsApp</span>
              </a>

              <button
                type="button"
                onClick={handleCopyCookAlert}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-700 text-sm font-medium hover:bg-[#F5EFE1] hover:text-stone-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[42px]"
              >
                {copiedCook ? (
                  <>
                    <Check className="w-4 h-4 text-[#1B4D3E]" aria-hidden="true" />
                    <span>Alert copied</span>
                  </>
                ) : (
                  <>
                    <Bell className="w-4 h-4" aria-hidden="true" />
                    <span>Copy {cookName}&apos;s alert</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Right: Featured Dish Photo + Upload & Share Controls */}
          <div className="lg:col-span-5 relative border-t lg:border-t-0 lg:border-l border-[#E7DEC9] bg-[#F5EFE1] flex flex-col">
            <div className="relative flex-1 min-h-[240px] lg:min-h-[300px] overflow-hidden">
              <motion.div
                key={todayEntry?.imageUrl ?? todayDishTitle}
                initial={{ opacity: 0.85 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                whileHover={{ scale: 1.02 }}
                className="w-full h-full lg:absolute lg:inset-0"
              >
                <DishImage
                  src={todayEntry?.imageUrl ?? ''}
                  alt={`${todayDishTitle} prepared for ${todayEntry?.weekdayName}`}
                  dishTitle={todayDishTitle}
                  className="w-full h-full object-cover aspect-[4/3] lg:aspect-auto"
                />
              </motion.div>
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent pointer-events-none"
              />
              <div className="absolute inset-x-0 bottom-0 p-5 text-white space-y-1 pointer-events-none">
                <p className="text-xs text-stone-200">
                  {todayEntry?.weekdayName} featured dish
                </p>
                <p className="font-display text-xl font-bold tracking-tight">
                  {todayDishTitle}
                </p>
              </div>
            </div>

            <div className="px-4 py-3 bg-[#FFFDF9] border-t border-[#E7DEC9] flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => todayEntry && onOpenMethod(todayEntry.dayKey, cookName)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1B4D3E] text-white text-xs font-medium hover:bg-[#143B2F] transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[38px]"
                >
                  <ChefHat className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Method</span>
                </button>

                {isAdmin ? (
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] text-stone-800 text-xs font-medium hover:bg-[#EFE7D4] transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[38px]">
                    <Camera className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
                    <span>{uploadingPhoto ? 'Uploading...' : 'Share your picture'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingPhoto}
                      onChange={handleFileSelected}
                      className="sr-only"
                      aria-label="Upload or share your dish picture"
                    />
                  </label>
                ) : null}
              </div>

              <button
                type="button"
                onClick={handleShareDishPicture}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-700 text-xs font-medium hover:bg-[#F5EFE1] transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[38px]"
              >
                <Share2 className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
                <span>Share photo update</span>
              </button>
            </div>

            {photoFeedback || photoError ? (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                role={photoError ? 'alert' : 'status'}
                className={`px-4 py-2 text-xs border-t border-[#E7DEC9] ${
                  photoError
                    ? 'bg-red-50 text-red-800'
                    : 'bg-emerald-50 text-[#1B4D3E]'
                }`}
              >
                {photoError || photoFeedback}
              </motion.div>
            ) : null}
          </div>
        </div>

        {/* 4-Column Summary Strip separated by warm cream hairline dividers */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#E7DEC9] border-t border-[#E7DEC9]">
          <div className="px-5 sm:px-6 py-4 space-y-0.5 bg-[#F5EFE1]">
            <span className="text-xs text-stone-500 block">Tomorrow&apos;s cook</span>
            <span className="text-sm font-semibold text-stone-900 block">
              {tomorrowCookName ?? 'Unassigned'}
            </span>
            <span className="text-xs text-stone-500 truncate block">
              {tomorrowEntry?.dinner}
            </span>
          </div>

          <div className="px-5 sm:px-6 py-4 space-y-0.5 bg-[#F5EFE1]">
            <span className="text-xs text-stone-500 block">This month spend</span>
            <span className="text-sm font-semibold font-mono tabular-nums text-stone-900 block">
              {formatCurrency(monthSummary.totalSpent, state.currency)}
            </span>
            <span className="text-xs text-stone-500 block">
              <span className="font-mono tabular-nums">{monthSummary.entryCount}</span> entries logged
            </span>
          </div>

          <div className="px-5 sm:px-6 py-4 space-y-0.5 bg-[#F5EFE1]">
            <span className="text-xs text-stone-500 block">Daily WhatsApp bot</span>
            <span className="text-sm font-semibold font-mono tabular-nums text-stone-900 block">
              {state.reminderConfig.enabled
                ? state.reminderConfig.afternoonEnabled
                  ? `${state.reminderConfig.morningTime || state.reminderConfig.dailyTime} & ${state.reminderConfig.afternoonTime || '16:00'}`
                  : state.reminderConfig.morningTime || state.reminderConfig.dailyTime
                : 'Paused'}
            </span>
            <button
              type="button"
              onClick={() => onGoToTab('reminders')}
              className="text-xs text-[#1B4D3E] hover:underline font-medium cursor-pointer"
            >
              Configure bot alerts
            </button>
          </div>

          <div className="px-5 sm:px-6 py-4 space-y-0.5 bg-[#F5EFE1]">
            <span className="text-xs text-stone-500 block">Direct cook ping</span>
            <a
              href={cookShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1B4D3E] hover:underline"
            >
              <span>Message {cookName}</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
            <span className="text-xs text-stone-500 block">
              <span className="font-mono tabular-nums">{state.flatmates.length}</span> cooks in rota
            </span>
          </div>
        </div>
      </motion.section>

      {/* Today's Meal Attendance ("Who's Eating Today?") */}
      {onToggleAttendance ? (
        <section className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl px-6 py-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#1B4D3E]" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold text-stone-900">
                  Who&apos;s Eating Today?
                </h2>
                <p className="text-xs text-stone-500">
                  Tap a name if someone is out/skipping so {cookName} knows exact headcount
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-[#1B4D3E]/10 text-[#1B4D3E] text-xs font-semibold font-mono tabular-nums">
              {eatingIdsToday.length} / {state.flatmates.length} eating
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {state.flatmates.map((fm) => {
              const isEating = eatingIdsToday.includes(fm.id);
              const isMe = fm.id === myFlatmateId;
              return (
                <button
                  key={fm.id}
                  type="button"
                  aria-pressed={isEating}
                  onClick={() => onToggleAttendance(todayIso, fm.id, !isEating)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                    isEating
                      ? 'border-[#1B4D3E] bg-[#1B4D3E]/10 text-[#1B4D3E]'
                      : 'border-[#E7DEC9] bg-[#F5EFE1] text-stone-500 line-through'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isEating ? 'bg-[#1B4D3E]' : 'bg-stone-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{fm.name}</span>
                  {isMe ? (
                    <span className="text-[10px] opacity-75 no-underline">(You)</span>
                  ) : null}
                  <span className="text-[10px] opacity-75">
                    {isEating ? 'In' : 'Out'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Rolling 7-Day Rota with Dish Thumbnails & WhatsApp Message Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, delay: 0.03, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-8 bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl overflow-hidden shadow-xs"
        >
          <div className="px-6 py-4 border-b border-[#E7DEC9] flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                7-Day Cook Rota &amp; Dish Schedule
              </h2>
              <p className="text-xs text-stone-500">
                1 flatmate/day cooks, washes plates &amp; cleans kitchen across {state.flatmates.length} members starting{' '}
                <span className="font-mono tabular-nums">
                  {formatDisplayDate(state.rotaStartDate)}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onGoToTab('menu')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B4D3E] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Utensils className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Edit order &amp; dishes</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E7DEC9] text-xs font-medium text-stone-500 bg-[#F5EFE1]">
                  <th className="py-2.5 pl-6 pr-3 whitespace-nowrap">Day</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Cook &amp; Duty</th>
                  <th className="py-2.5 px-3">Lunch</th>
                  <th className="py-2.5 px-3">Dinner Dish</th>
                  <th className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">Recipe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7DEC9] text-sm">
                {rota.map((row) => (
                  <tr
                    key={row.date}
                    className={
                      row.isToday
                        ? 'bg-emerald-950/[0.04]'
                        : 'hover:bg-[#F5EFE1]/70 transition-colors'
                    }
                  >
                    <td className="py-3 pl-6 pr-3 whitespace-nowrap align-middle">
                      <div className="font-medium text-stone-900">
                        {row.isToday
                          ? 'Today'
                          : row.isTomorrow
                            ? 'Tomorrow'
                            : row.weekdayName}
                      </div>
                      <div className="text-xs font-mono tabular-nums text-stone-500">
                        {row.displayDate}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap align-middle">
                      <span className="font-semibold text-stone-900">
                        {row.cook?.name ?? 'Unassigned'}
                      </span>
                      {row.isOverride ? (
                        <span className="block text-xs text-amber-700">Swapped</span>
                      ) : null}
                    </td>
                    <td className="py-3 px-3 text-stone-600 align-middle min-w-[140px]">
                      {row.lunch}
                    </td>
                    <td className="py-3 px-3 text-stone-900 align-middle min-w-[170px]">
                      <div className="flex items-center gap-3 group">
                        <DishImage
                          src={row.imageUrl}
                          alt={row.dinner}
                          dishTitle={row.dinner}
                          compact
                          className="w-14 h-10 rounded-lg object-cover shrink-0 border border-[#E7DEC9] transition-transform duration-300 group-hover:scale-105"
                        />
                        <div className="min-w-0">
                          <span className="font-medium block truncate">{row.dinner}</span>
                          <span className="text-xs font-mono tabular-nums text-stone-500">
                            {row.method.ingredients.length} items · {row.method.cookTime}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pl-3 pr-6 text-right align-middle whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenMethod(row.dayKey, row.cook?.name)}
                        aria-label={`Method for ${row.weekdayName} ${row.dinner}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-[#1B4D3E] text-xs font-medium hover:bg-[#F5EFE1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ChefHat className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Method</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </motion.section>

        {/* Formatted Daily WhatsApp Preview */}
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-4 bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl overflow-hidden shadow-xs"
        >
          <div className="px-6 py-4 border-b border-[#E7DEC9] flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                Daily Group Message
              </h2>
              <p className="text-xs text-stone-500">
                Ready to paste into {state.reminderConfig.groupName}
              </p>
            </div>
          </div>

          <div className="p-6 space-y-4">
            <pre className="p-4 rounded-xl bg-[#F5EFE1] border border-[#E7DEC9] text-xs font-mono text-stone-800 whitespace-pre-wrap leading-relaxed">
              {dailyWhatsAppText}
            </pre>

            <div className="flex items-center justify-between gap-3 text-xs text-stone-500">
              <span>Includes tomorrow&apos;s handoff</span>
              <span className="font-mono tabular-nums">
                {addDaysIso(todayIso, 1)}
              </span>
            </div>

            <motion.button
              type="button"
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.985 }}
              onClick={handleCopyGroup}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-800 text-sm font-medium hover:bg-[#F5EFE1] transition-colors cursor-pointer min-h-[42px]"
            >
              {copiedGroup ? (
                <>
                  <Check className="w-4 h-4 text-[#1B4D3E]" aria-hidden="true" />
                  <span>Copied to clipboard</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" aria-hidden="true" />
                  <span>Copy daily message</span>
                </>
              )}
            </motion.button>
          </div>
        </motion.section>
      </div>
    </div>
  );
}
