import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, MessageSquare } from 'lucide-react';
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
        state.cookingPauses,
      ),
    [
      state.flatmates,
      state.rotaStartDate,
      todayIso,
      state.weeklyMenu,
      state.cookOverrides,
      state.cookingPauses,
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

  const handleCopyForCook = async (cookId: string, text: string) => {
    await copyTextToClipboard(text);
    setCopiedId(cookId);
    window.setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Left: Simple Reminder Times + Today & Tomorrow Quick Send */}
      <div className="lg:col-span-5 space-y-6">
        <section className="fm-card overflow-hidden">
          <div className="px-6 py-4 fm-card-header flex items-center justify-between gap-3">
            <div>
              <h1 className="text-base font-semibold text-stone-900">
                WhatsApp Reminders
              </h1>
              <p className="text-xs text-stone-500">
                Send ready-made cook reminders in one tap
              </p>
            </div>
            <span className="fm-icon-badge">
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
            </span>
          </div>

          {isAdmin ? (
            <form onSubmit={handleSaveConfig} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="morning-time" className="block text-xs font-medium text-stone-700">
                    Morning time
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
                    className="w-full rounded-xl fm-input px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="afternoon-time" className="block text-xs font-medium text-stone-700">
                    Afternoon time
                  </label>
                  <input
                    id="afternoon-time"
                    type="time"
                    value={config.afternoonTime}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        afternoonTime: e.target.value,
                      }))
                    }
                    className="w-full rounded-xl fm-input px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl fm-btn-primary text-xs font-semibold cursor-pointer"
              >
                {savedConfig ? (
                  <>
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Saved!</span>
                  </>
                ) : (
                  <span>Save Times</span>
                )}
              </button>
            </form>
          ) : (
            <div className="px-6 py-4 text-xs text-stone-500">
              Morning: <strong className="font-mono text-stone-800">{morningLabel}</strong> · Afternoon:{' '}
              <strong className="font-mono text-stone-800">{afternoonLabel}</strong>
            </div>
          )}
        </section>

        {/* Direct Message Cards for Today & Tomorrow */}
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
      </div>
    </div>
  );
}
