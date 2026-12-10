import { useEffect, useMemo, useState } from 'react';
import { Bell, Bot, Check, Copy, ExternalLink, Send } from 'lucide-react';
import {
  fetchBotStatusApi,
  triggerBotReminderNowApi,
  type WhatsAppBotStatus,
} from '../lib/api';
import { copyTextToClipboard } from '../lib/clipboard';
import { formatDisplayDate } from '../lib/dates';
import {
  buildWhatsAppShareUrl,
  formatPersonalCookAlert,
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
  onMergeReminderLogs,
}: RemindersViewProps) {
  const [config, setConfig] = useState<ReminderConfig>(state.reminderConfig);
  const [savedConfig, setSavedConfig] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [botNotice, setBotNotice] = useState<string | null>(null);
  const [sendingSlot, setSendingSlot] = useState<'morning' | 'afternoon' | null>(
    null,
  );
  const [botStatus, setBotStatus] = useState<WhatsAppBotStatus | null>(null);

  useEffect(() => {
    setConfig(state.reminderConfig);
  }, [state.reminderConfig]);

  const flatmatePhoneSignature = useMemo(
    () => state.flatmates.map((f) => `${f.id}:${f.phone}`).join('|'),
    [state.flatmates],
  );

  useEffect(() => {
    let active = true;
    fetchBotStatusApi().then((status) => {
      if (active) setBotStatus(status);
    });
    return () => {
      active = false;
    };
  }, [flatmatePhoneSignature]);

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
  const todayCookName = todayEntry?.cook?.name ?? 'Unassigned';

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

  const handleRunBotSlotNow = async (slot: 'morning' | 'afternoon') => {
    setSendingSlot(slot);
    const result = await triggerBotReminderNowApi(slot, {
      flatName: state.flatName,
      flatmates: state.flatmates,
      rotaStartDate: state.rotaStartDate,
      cookOverrides: state.cookOverrides,
      weeklyMenu: state.weeklyMenu,
      reminderConfig: config,
    });
    setSendingSlot(null);

    if (result) {
      onMergeReminderLogs(result.state.reminderLogs);
      const label = slot === 'morning' ? morningLabel : afternoonLabel;
      setBotNotice(
        `${slot === 'morning' ? 'Morning' : 'Afternoon'} (${label}) bot alert processed for ${result.entry.cookName}: ${result.entry.deliveryStatus ?? 'Queued'}.`,
      );
      window.setTimeout(() => setBotNotice(null), 5000);
    } else {
      setBotNotice('Unable to reach reminder bot endpoint.');
      window.setTimeout(() => setBotNotice(null), 4000);
    }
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
        <section className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-[#E7DEC9] flex items-start justify-between gap-3">
            <div>
              <h1 className="text-base font-semibold text-stone-900">
                Automated WhatsApp Cooking Bot
              </h1>
              <p className="text-xs text-stone-500">
                Sends today&apos;s cook a direct cooking-day reminder twice daily
              </p>
            </div>
            <Bot className="w-4 h-4 text-[#1B4D3E] shrink-0 mt-0.5" aria-hidden="true" />
          </div>

          <form onSubmit={handleSaveConfig} className="p-6 space-y-5">
            {/* Delivery readiness notice */}
            <div className="px-3.5 py-3 rounded-xl bg-[#F5EFE1] border border-[#E7DEC9] space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-stone-900">
                  {botStatus?.liveCloudApiConfigured
                    ? 'WhatsApp Cloud API: Active'
                    : 'Auto-Scheduler Active (Queue Mode)'}
                </span>
                <span className="font-mono tabular-nums text-stone-600">
                  {state.flatmates.filter((f) => f.phone.replace(/[^\d]/g, '').length >= 8).length}/
                  {state.flatmates.length} phones
                </span>
              </div>
              <p className="text-stone-600 leading-relaxed">
                {botStatus?.liveCloudApiConfigured
                  ? 'Server bot will send live WhatsApp messages directly to today’s cook at your scheduled morning and afternoon times.'
                  : 'Scheduler runs automatically at your configured morning and afternoon times. Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID in your server .env file to send live WhatsApp Cloud API messages.'}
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
                  Enable automatic daily bot reminders
                </span>
                <span className="block text-xs text-stone-500">
                  Server checks the rota and dispatches direct cooking-day alerts automatically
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
                  Include tomorrow&apos;s cook in group summary
                </span>
                <span className="block text-xs text-stone-500">
                  Gives the next person 24 hours heads-up for prep or groceries
                </span>
              </div>
            </label>

            <div className="pt-2 flex flex-wrap items-center gap-3">
              {isAdmin ? (
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1B4D3E] text-white text-sm font-medium hover:bg-[#143B2F] transition-colors cursor-pointer"
                >
                  {savedConfig ? (
                    <>
                      <Check className="w-4 h-4" aria-hidden="true" />
                      <span>Schedule saved</span>
                    </>
                  ) : (
                    <span>Save Schedule</span>
                  )}
                </button>
              ) : (
                <span className="px-3 py-1.5 rounded-lg bg-[#F5EFE1] border border-[#E7DEC9] text-xs font-medium text-stone-600">
                  Schedule managed by Flat Admin
                </span>
              )}

              <button
                type="button"
                onClick={handleTriggerBrowserNotification}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-800 text-xs font-medium hover:bg-[#F5EFE1] transition-colors cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Send Browser Test</span>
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
        <section className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-[#E7DEC9]">
            <h2 className="text-base font-semibold text-stone-900">
              Today&apos;s Bot Messages ({todayCookName})
            </h2>
            <p className="text-xs text-stone-500">
              Sent automatically to {todayEntry?.cook?.phone || 'cook phone'}
            </p>
          </div>

          <div className="divide-y divide-[#E7DEC9]">
            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-stone-800">
                  1st Dispatch · Morning ({morningLabel})
                </span>
                <button
                  type="button"
                  disabled={sendingSlot !== null}
                  onClick={() => handleRunBotSlotNow('morning')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1B4D3E] text-white text-xs font-medium hover:bg-[#143B2F] disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3 h-3" aria-hidden="true" />
                  <span>
                    {sendingSlot === 'morning' ? 'Sending...' : 'Run Morning Bot Now'}
                  </span>
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-[#F5EFE1] border border-[#E7DEC9] text-xs font-mono text-stone-800 whitespace-pre-wrap leading-relaxed">
                {morningPreview}
              </pre>
            </div>

            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-stone-800">
                  2nd Dispatch · Afternoon ({afternoonLabel})
                </span>
                <button
                  type="button"
                  disabled={sendingSlot !== null}
                  onClick={() => handleRunBotSlotNow('afternoon')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E7DEC9] bg-[#FFFDF9] text-stone-800 text-xs font-medium hover:bg-[#F5EFE1] disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3 h-3" aria-hidden="true" />
                  <span>
                    {sendingSlot === 'afternoon' ? 'Sending...' : 'Run Afternoon Bot Now'}
                  </span>
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-[#F5EFE1] border border-[#E7DEC9] text-xs font-mono text-stone-800 whitespace-pre-wrap leading-relaxed">
                {afternoonPreview}
              </pre>
            </div>
          </div>
        </section>
      </div>

      {/* Upcoming Cook Alerts + Bot Dispatch Activity */}
      <div className="lg:col-span-7 space-y-8">
        <section className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-[#E7DEC9]">
            <h2 className="text-base font-semibold text-stone-900">
              Upcoming Cook Notifications (Next 5 Days)
            </h2>
            <p className="text-xs text-stone-500">
              Each cook automatically receives a morning and afternoon reminder on their cooking day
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

        {/* Bot Dispatch Activity Log */}
        <section className="bg-[#FFFDF9] border border-[#E7DEC9] rounded-2xl overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-[#E7DEC9] flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                Bot Dispatch Activity
              </h2>
              <p className="text-xs text-stone-500">
                Automated 9:00 AM &amp; 4:00 PM WhatsApp reminders and manual triggers
              </p>
            </div>
            <Bot className="w-4 h-4 text-stone-400" aria-hidden="true" />
          </div>

          {state.reminderLogs.length === 0 ? (
            <div className="p-6 text-xs text-stone-500">
              No reminders dispatched yet. Click &ldquo;Run Morning Bot Now&rdquo; or
              wait for the next scheduled 9:00 AM / 4:00 PM slot.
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
