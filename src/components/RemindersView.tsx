import { useEffect, useMemo, useState } from 'react';
import { Bell, Check, Copy, ExternalLink, MessageSquare } from 'lucide-react';
import { copyTextToClipboard } from '../lib/clipboard';
import { formatDisplayDate } from '../lib/dates';
import {
  buildWhatsAppShareUrl,
  formatPersonalCookAlert,
  formatTomorrowCookAlert,
} from '../lib/messages';
import { getSevenDayRota } from '../lib/rota';
import { formatTime12h } from '../lib/scheduler';
import type { MessState, ReminderConfig, ReminderLogEntry } from '../lib/types';

const TIMEZONE_OPTIONS = [
  { value: 'Asia/Karachi', label: 'Pakistan (Asia/Karachi · UTC+5)' },
  { value: 'Asia/Dubai', label: 'UAE (Asia/Dubai · UTC+4)' },
  { value: 'Asia/Riyadh', label: 'Saudi Arabia (Asia/Riyadh · UTC+3)' },
  { value: 'Asia/Kolkata', label: 'India (Asia/Kolkata · UTC+5:30)' },
  { value: 'Europe/London', label: 'UK (Europe/London)' },
  { value: 'America/New_York', label: 'US Eastern (America/New_York)' },
  { value: 'America/Los_Angeles', label: 'US Pacific (America/Los_Angeles)' },
  { value: 'UTC', label: 'UTC' },
];

interface RemindersViewProps {
  state: MessState;
  todayIso: string;
  isAdmin?: boolean;
  onUpdateReminderConfig: (config: ReminderConfig) => Promise<boolean> | void;
  onLogReminder: (entry: Omit<ReminderLogEntry, 'id' | 'sentAt'>) => void;
  onMergeReminderLogs: (reminderLogs: ReminderLogEntry[]) => void;
}

export function RemindersView({
  state,
  todayIso,
  isAdmin = true,
  onUpdateReminderConfig,
  onLogReminder,
}: RemindersViewProps) {
  const [config, setConfig] = useState<ReminderConfig>(state.reminderConfig);
  const [savedConfig, setSavedConfig] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [botNotice, setBotNotice] = useState<string | null>(null);

  useEffect(() => {
    setConfig(state.reminderConfig);
  }, [state.reminderConfig]);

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
  const todayCookName = todayEntry?.cook?.name ?? 'Unassigned';
  const tomorrowCookName = tomorrowEntry?.cook?.name ?? 'Unassigned';

  const morningLabel = formatTime12h(config.morningTime || '09:00');
  const afternoonLabel = formatTime12h(config.afternoonTime || '16:00');

  const morningPreview = useMemo(
    () =>
      formatPersonalCookAlert({
        flatName: state.flatName,
        date: todayIso,
        cookName: todayCookName,
        lunch: todayEntry?.lunch ?? 'Not set',
        dinner: todayEntry?.dinner ?? 'Not set',
        slot: 'morning',
        timeLabel: morningLabel,
      }),
    [
      state.flatName,
      todayIso,
      todayCookName,
      todayEntry?.lunch,
      todayEntry?.dinner,
      morningLabel,
    ],
  );

  const afternoonPreview = useMemo(
    () =>
      formatPersonalCookAlert({
        flatName: state.flatName,
        date: todayIso,
        cookName: todayCookName,
        lunch: todayEntry?.lunch ?? 'Not set',
        dinner: todayEntry?.dinner ?? 'Not set',
        slot: 'afternoon',
        timeLabel: afternoonLabel,
      }),
    [
      state.flatName,
      todayIso,
      todayCookName,
      todayEntry?.lunch,
      todayEntry?.dinner,
      afternoonLabel,
    ],
  );

  const tomorrowPreview = useMemo(
    () =>
      tomorrowEntry
        ? formatTomorrowCookAlert({
            flatName: state.flatName,
            date: tomorrowEntry.date,
            cookName: tomorrowCookName,
            lunch: tomorrowEntry.lunch,
            dinner: tomorrowEntry.dinner,
          })
        : '',
    [
      state.flatName,
      tomorrowEntry,
      tomorrowCookName,
    ],
  );

  const morningWhatsAppUrl = buildWhatsAppShareUrl(
    morningPreview,
    todayEntry?.cook?.phone,
  );
  const afternoonWhatsAppUrl = buildWhatsAppShareUrl(
    afternoonPreview,
    todayEntry?.cook?.phone,
  );
  const tomorrowWhatsAppUrl = buildWhatsAppShareUrl(
    tomorrowPreview,
    tomorrowEntry?.cook?.phone,
  );

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const normalized: ReminderConfig = {
      ...config,
      dailyTime: config.morningTime,
    };
    const ok = await onUpdateReminderConfig(normalized);
    if (ok !== false) {
      setSavedConfig(true);
      window.setTimeout(() => setSavedConfig(false), 2200);
    }
  };

  const logWhatsAppSend = (params: {
    date: string;
    cookName: string;
    phone?: string;
    slot: 'morning' | 'afternoon' | 'manual';
    message: string;
    detail: string;
  }) => {
    onLogReminder({
      date: params.date,
      cookName: params.cookName,
      recipientPhone: params.phone,
      slot: params.slot,
      message: params.message,
      channel: 'WhatsApp Copy',
      deliveryStatus: 'Sent',
      statusDetail: params.detail,
    });
  };

  const handleTriggerBrowserNotification = async () => {
    const title = `${state.flatName}: Today is ${todayCookName}'s cooking day`;
    const body = `Lunch: ${todayEntry?.lunch} · Dinner: ${todayEntry?.dinner}`;

    if (typeof window !== 'undefined' && 'Notification' in window) {
      let permission = Notification.permission;
      if (permission === 'default') {
        try {
          permission = await Notification.requestPermission();
        } catch {
          permission = 'denied';
        }
      }

      if (permission === 'granted') {
        new Notification(title, { body });
        setBotNotice(`Browser notification triggered for ${todayCookName}.`);
      } else {
        setBotNotice(
          `Logged browser alert for ${todayCookName} (browser notification permission is disabled here).`,
        );
      }
    } else {
      setBotNotice(`Logged browser alert for ${todayCookName}.`);
    }

    onLogReminder({
      date: todayIso,
      cookName: todayCookName,
      recipientPhone: todayEntry?.cook?.phone,
      slot: 'manual',
      message: morningPreview,
      channel: 'Browser',
      deliveryStatus: 'Sent',
      statusDetail: 'Manual browser check',
    });

    window.setTimeout(() => setBotNotice(null), 4000);
  };

  const handleCopyForCook = async (cookId: string, text: string) => {
    await copyTextToClipboard(text);
    setCopiedId(cookId);
    window.setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Automated Twice-Daily WhatsApp Bot Configuration */}
      <div className="lg:col-span-5 space-y-8">
        <section className="fm-card overflow-hidden">
          <div className="px-6 py-4 fm-card-header flex items-start justify-between gap-3">
            <div>
              <h1 className="text-base font-semibold text-stone-900">
                Daily Cook Reminders
              </h1>
              <p className="text-xs text-stone-500">
                Morning &amp; afternoon alerts for today&apos;s cook
              </p>
            </div>
            <span className="fm-icon-badge">
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
            </span>
          </div>

          <form onSubmit={handleSaveConfig} className="p-6 space-y-5">
            {/* Delivery readiness notice */}
            <div className="px-3.5 py-3 rounded-xl bg-[#F7F2E7] border border-[#E6DCC6] space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-stone-900">
                  1-Tap WhatsApp Reminders
                </span>
                <span className="font-mono tabular-nums text-stone-600">
                  {state.flatmates.filter((f) => f.phone.replace(/[^\d]/g, '').length >= 8).length}/
                  {state.flatmates.length} phones
                </span>
              </div>
              <p className="text-stone-600 leading-relaxed">
                Tap WhatsApp on any reminder to open that cook&apos;s chat with the message ready to send.
              </p>
            </div>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={config.enabled}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, enabled: e.target.checked }))
                }
                className="mt-0.5 rounded border-stone-300 text-[#1B4D3E] focus:ring-[#1B4D3E]"
              />
              <div>
                <span className="block text-sm font-medium text-stone-900">
                  Enable daily reminders
                </span>
                <span className="block text-xs text-stone-500">
                  Prepare morning &amp; afternoon cook alerts
                </span>
              </div>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="morning-time" className="block text-xs font-medium text-stone-700">
                  Morning reminder (1st)
                </label>
                <input
                  id="morning-time"
                  type="time"
                  value={config.morningTime}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      morningTime: e.target.value,
                      dailyTime: e.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm font-mono tabular-nums text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="afternoon-time" className="block text-xs font-medium text-stone-700">
                  Afternoon reminder (2nd)
                </label>
                <input
                  id="afternoon-time"
                  type="time"
                  disabled={!config.afternoonEnabled}
                  value={config.afternoonTime}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      afternoonTime: e.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm font-mono tabular-nums text-stone-900 disabled:bg-stone-100 disabled:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                />
              </div>
            </div>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={config.afternoonEnabled}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    afternoonEnabled: e.target.checked,
                  }))
                }
                className="mt-0.5 rounded border-stone-300 text-[#1B4D3E] focus:ring-[#1B4D3E]"
              />
              <div>
                <span className="block text-sm font-medium text-stone-900">
                  Send second reminder in the afternoon
                </span>
                <span className="block text-xs text-stone-500">
                  Reminds the cook before dinner prep (default 4:00 PM)
                </span>
              </div>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="reminder-timezone" className="block text-xs font-medium text-stone-700">
                  Local timezone
                </label>
                <select
                  id="reminder-timezone"
                  value={config.timezone}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, timezone: e.target.value }))
                  }
                  className="w-full rounded-lg border border-[#E7DEC9] px-2.5 py-2 text-xs text-stone-900 bg-[#F5EFE1] focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                >
                  {TIMEZONE_OPTIONS.map((tz) => (
                    <option key={tz.value} value={tz.value}>
                      {tz.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="group-name" className="block text-xs font-medium text-stone-700">
                  WhatsApp group label
                </label>
                <input
                  id="group-name"
                  type="text"
                  value={config.groupName}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, groupName: e.target.value }))
                  }
                  className="w-full rounded-lg border border-[#E7DEC9] bg-[#F5EFE1] px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#1B4D3E]"
                />
              </div>
            </div>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={config.includeTomorrow}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    includeTomorrow: e.target.checked,
                  }))
                }
                className="mt-0.5 rounded border-stone-300 text-[#1B4D3E] focus:ring-[#1B4D3E]"
              />
              <div>
                <span className="block text-sm font-medium text-stone-900">
                  Mention tomorrow&apos;s cook
                </span>
                <span className="block text-xs text-stone-500">
                  Gives the next person a day&apos;s heads-up
                </span>
              </div>
            </label>

            <div className="pt-2 flex flex-wrap items-center gap-3">
              {isAdmin ? (
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl fm-btn-primary text-sm font-semibold cursor-pointer"
                >
                  {savedConfig ? (
                    <>
                      <Check className="w-4 h-4" aria-hidden="true" />
                      <span>Saved!</span>
                    </>
                  ) : (
                    <span>Save Times</span>
                  )}
                </button>
              ) : (
                <span className="px-3 py-1.5 rounded-xl bg-[#F7F2E7] border border-[#E6DCC6] text-xs font-medium text-stone-600">
                  Admin manages schedule
                </span>
              )}

              <button
                type="button"
                onClick={handleTriggerBrowserNotification}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl fm-btn-secondary text-xs font-medium cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Test Alert</span>
              </button>
            </div>

            {botNotice ? (
              <div
                role="status"
                className="px-3.5 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-[#1B4D3E]"
              >
                {botNotice}
              </div>
            ) : null}
          </form>
        </section>

        {/* Direct Bot Message Previews for Today's Cook */}
        <section className="fm-card overflow-hidden">
          <div className="px-6 py-4 fm-card-header">
            <h2 className="text-base font-semibold text-stone-900">
              Today&apos;s Messages ({todayCookName})
            </h2>
            <p className="text-xs text-stone-500">
              Ready to send to {todayEntry?.cook?.phone || 'today’s cook'}
            </p>
          </div>

          <div className="divide-y divide-[#E7DEC9]">
            <div className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-stone-800">
                  Morning · {morningLabel}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void handleCopyForCook('today-morning', morningPreview);
                      logWhatsAppSend({
                        date: todayIso,
                        cookName: todayCookName,
                        phone: todayEntry?.cook?.phone,
                        slot: 'morning',
                        message: morningPreview,
                        detail: 'Copied morning alert',
                      });
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg fm-btn-secondary text-xs font-medium cursor-pointer"
                  >
                    {copiedId === 'today-morning' ? (
                      <>
                        <Check className="w-3 h-3 text-[#1B4D3E]" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" aria-hidden="true" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                  <a
                    href={morningWhatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      logWhatsAppSend({
                        date: todayIso,
                        cookName: todayCookName,
                        phone: todayEntry?.cook?.phone,
                        slot: 'morning',
                        message: morningPreview,
                        detail: 'Opened in WhatsApp',
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg fm-btn-primary text-xs font-semibold"
                  >
                    <span>WhatsApp</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                </div>
              </div>
              <pre className="p-3 rounded-xl bg-[#F5EFE1] border border-[#E7DEC9] text-xs font-mono text-stone-800 whitespace-pre-wrap leading-relaxed">
                {morningPreview}
              </pre>
            </div>

            <div className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-stone-800">
                  Afternoon · {afternoonLabel}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void handleCopyForCook('today-afternoon', afternoonPreview);
                      logWhatsAppSend({
                        date: todayIso,
                        cookName: todayCookName,
                        phone: todayEntry?.cook?.phone,
                        slot: 'afternoon',
                        message: afternoonPreview,
                        detail: 'Copied afternoon alert',
                      });
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg fm-btn-secondary text-xs font-medium cursor-pointer"
                  >
                    {copiedId === 'today-afternoon' ? (
                      <>
                        <Check className="w-3 h-3 text-[#1B4D3E]" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" aria-hidden="true" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                  <a
                    href={afternoonWhatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      logWhatsAppSend({
                        date: todayIso,
                        cookName: todayCookName,
                        phone: todayEntry?.cook?.phone,
                        slot: 'afternoon',
                        message: afternoonPreview,
                        detail: 'Opened in WhatsApp',
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg fm-btn-primary text-xs font-semibold"
                  >
                    <span>WhatsApp</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                </div>
              </div>
              <pre className="p-3 rounded-xl bg-[#F5EFE1] border border-[#E7DEC9] text-xs font-mono text-stone-800 whitespace-pre-wrap leading-relaxed">
                {afternoonPreview}
              </pre>
            </div>

            {tomorrowEntry ? (
              <div className="p-5 space-y-3 bg-[#FBF7EC]/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-stone-800">
                    Next Cook Heads-Up · {tomorrowCookName} (Tomorrow)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void handleCopyForCook('tomorrow-headsup', tomorrowPreview);
                        logWhatsAppSend({
                          date: tomorrowEntry.date,
                          cookName: tomorrowCookName,
                          phone: tomorrowEntry.cook?.phone,
                          slot: 'manual',
                          message: tomorrowPreview,
                          detail: "Copied tomorrow's heads-up",
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg fm-btn-secondary text-xs font-medium cursor-pointer"
                    >
                      {copiedId === 'tomorrow-headsup' ? (
                        <>
                          <Check className="w-3 h-3 text-[#1B4D3E]" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" aria-hidden="true" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                    <a
                      href={tomorrowWhatsAppUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        logWhatsAppSend({
                          date: tomorrowEntry.date,
                          cookName: tomorrowCookName,
                          phone: tomorrowEntry.cook?.phone,
                          slot: 'manual',
                          message: tomorrowPreview,
                          detail: "Sent tomorrow's heads-up on WhatsApp",
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg fm-btn-primary text-xs font-semibold"
                    >
                      <span>WhatsApp</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                </div>
                <pre className="p-3 rounded-xl bg-[#F5EFE1] border border-[#E7DEC9] text-xs font-mono text-stone-800 whitespace-pre-wrap leading-relaxed">
                  {tomorrowPreview}
                </pre>
              </div>
            ) : null}
          </div>
        </section>
      </div>

      {/* Upcoming Cook Alerts + Bot Dispatch Activity */}
      <div className="lg:col-span-7 space-y-8">
        <section className="fm-card overflow-hidden">
          <div className="px-6 py-4 fm-card-header">
            <h2 className="text-base font-semibold text-stone-900">
              Next 5 Days · Cook Alerts
            </h2>
            <p className="text-xs text-stone-500">
              Send a ready-made reminder to any upcoming cook in one tap
            </p>
          </div>

          <ul className="divide-y divide-[#E7DEC9]">
            {rota.slice(0, 5).map((day) => {
              const cookName = day.cook?.name ?? 'Unassigned';
              const personalText = formatPersonalCookAlert({
                flatName: state.flatName,
                date: day.date,
                cookName,
                lunch: day.lunch,
                dinner: day.dinner,
                slot: 'morning',
                timeLabel: morningLabel,
              });
              const waLink = buildWhatsAppShareUrl(personalText, day.cook?.phone);
              const isCopied = copiedId === day.date;

              return (
                <li
                  key={day.date}
                  className="px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-[#F5EFE1]/40 transition-colors"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-stone-900">
                        {cookName}
                      </span>
                      <span aria-hidden="true" className="text-stone-400">·</span>
                      <span className="text-xs font-mono tabular-nums text-stone-500">
                        {day.isToday
                          ? 'Today'
                          : day.isTomorrow
                            ? 'Tomorrow'
                            : formatDisplayDate(day.date)}
                      </span>
                      {day.cook?.phone ? (
                        <>
                          <span aria-hidden="true" className="text-stone-400">·</span>
                          <span className="text-xs font-mono text-stone-500">
                            {day.cook.phone}
                          </span>
                        </>
                      ) : null}
                    </div>
                    <p className="text-xs text-stone-600 truncate">
                      Lunch: {day.lunch} · Dinner: {day.dinner}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopyForCook(day.date, personalText)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-xs font-medium text-stone-700 hover:bg-[#F5EFE1] cursor-pointer"
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#1B4D3E]" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copy alert</span>
                        </>
                      )}
                    </button>

                    <a
                      href={waLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F5EFE1] border border-[#E7DEC9] text-xs font-medium text-[#1B4D3E] hover:bg-[#EFE7D4]"
                    >
                      <span>WhatsApp</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Recent Reminder Activity */}
        <section className="fm-card overflow-hidden">
          <div className="px-6 py-4 fm-card-header flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                Recent Sent Reminders
              </h2>
              <p className="text-xs text-stone-500">
                WhatsApp alerts &amp; test notifications sent by your flat
              </p>
            </div>
            <Bell className="w-4 h-4 text-stone-400" aria-hidden="true" />
          </div>

          {state.reminderLogs.length === 0 ? (
            <div className="p-6 text-xs text-stone-500">
              No reminders sent yet. Tap WhatsApp or Copy on any message above.
            </div>
          ) : (
            <ul className="divide-y divide-[#E7DEC9]">
              {state.reminderLogs.slice(0, 12).map((log) => {
                const slotText =
                  log.slot === 'morning'
                    ? 'Morning'
                    : log.slot === 'afternoon'
                      ? 'Afternoon'
                      : 'Manual';
                const statusColor =
                  log.deliveryStatus === 'Sent'
                    ? 'text-[#1B4D3E]'
                    : log.deliveryStatus === 'Failed'
                      ? 'text-red-700'
                      : 'text-stone-600';

                return (
                  <li
                    key={log.id}
                    className="px-6 py-3.5 flex items-start justify-between gap-4 text-sm"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-medium text-stone-900">
                        {log.cookName} — {formatDisplayDate(log.date)}
                      </div>
                      <div className="text-xs text-stone-500">
                        <span>{log.channel}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{slotText}</span>
                        {log.recipientPhone ? (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="font-mono">{log.recipientPhone}</span>
                          </>
                        ) : null}
                        {log.deliveryStatus ? (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className={`font-medium ${statusColor}`}>
                              {log.deliveryStatus}
                            </span>
                          </>
                        ) : null}
                      </div>
                      {log.statusDetail ? (
                        <div className="text-xs text-stone-500 truncate">
                          {log.statusDetail}
                        </div>
                      ) : null}
                    </div>
                    <span className="text-xs font-mono tabular-nums text-stone-500 shrink-0">
                      {new Date(log.sentAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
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
