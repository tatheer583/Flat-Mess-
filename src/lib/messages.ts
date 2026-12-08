import { formatDisplayDate, formatMonthLabel } from './dates.ts';
import { formatCurrency, type MonthlySummary } from './expenses.ts';

export interface DailyWhatsAppParams {
  flatName: string;
  date: string;
  cookName: string;
  tomorrowCookName?: string | null;
  lunch: string;
  dinner: string;
  includeTomorrow?: boolean;
}

export function formatDailyWhatsAppMessage({
  flatName,
  date,
  cookName,
  tomorrowCookName,
  lunch,
  dinner,
  includeTomorrow = true,
}: DailyWhatsAppParams): string {
  const lines = [
    `*${flatName} — Daily Mess Update*`,
    `${formatDisplayDate(date)}`,
    ``,
    `Cook today: *${cookName}*`,
    `Duty: Cook food, wash plates & kitchen cleanup`,
    `Lunch: ${lunch}`,
    `Dinner: ${dinner}`,
  ];

  if (includeTomorrow && tomorrowCookName) {
    lines.push(``, `Tomorrow's cook: ${tomorrowCookName}`);
  }

  return lines.join('\n');
}

export function formatPersonalCookAlert({
  flatName,
  date,
  cookName,
  lunch,
  dinner,
  slot = 'morning',
  timeLabel,
}: Omit<DailyWhatsAppParams, 'tomorrowCookName' | 'includeTomorrow'> & {
  slot?: 'morning' | 'afternoon';
  timeLabel?: string;
}): string {
  const displayDate = formatDisplayDate(date);
  if (slot === 'afternoon') {
    const label = timeLabel ?? '4:00 PM';
    return [
      `Salam ${cookName}, reminder (${label}): today is your cooking day (${displayDate}) at ${flatName}.`,
      `Duty: Cook food, wash plates & kitchen cleanup`,
      `Dinner tonight: ${dinner}`,
    ].join('\n');
  }

  const label = timeLabel ?? '9:00 AM';
  return [
    `Salam ${cookName}, morning reminder (${label}): today is your cooking day (${displayDate}) at ${flatName}.`,
    `Duty: Cook food, wash plates & kitchen cleanup`,
    `Lunch: ${lunch}`,
    `Dinner: ${dinner}`,
  ].join('\n');
}

export interface MonthlyWhatsAppParams {
  flatName: string;
  monthKey: string;
  currency: string;
  summary: MonthlySummary;
}

export function formatMonthlyWhatsAppMessage({
  flatName,
  monthKey,
  currency,
  summary,
}: MonthlyWhatsAppParams): string {
  const lines: string[] = [
    `*${flatName} — ${formatMonthLabel(monthKey)} Mess Summary*`,
    `Total spent: ${formatCurrency(summary.totalSpent, currency)} (${summary.entryCount} entries)`,
    ``,
    `*Member breakdown:*`,
  ];

  for (const person of summary.perPerson) {
    const status =
      person.netBalance > 0.01
        ? `gets back ${formatCurrency(person.netBalance, currency)}`
        : person.netBalance < -0.01
          ? `owes ${formatCurrency(Math.abs(person.netBalance), currency)}`
          : 'settled';
    lines.push(
      `- ${person.name}: paid ${formatCurrency(person.totalPaid, currency)} / share ${formatCurrency(person.fairShare, currency)} (${status})`,
    );
  }

  lines.push(``);
  if (summary.settlements.length === 0) {
    lines.push(`*Settlements:* All balances are settled.`);
  } else {
    lines.push(`*Who pays whom:*`);
    for (const transfer of summary.settlements) {
      lines.push(
        `- ${transfer.fromName} pays ${transfer.toName}: ${formatCurrency(transfer.amount, currency)}`,
      );
    }
  }

  return lines.join('\n');
}

export function buildWhatsAppShareUrl(message: string, phone?: string): string {
  const cleanedPhone = phone ? phone.replace(/[^\d]/g, '') : '';
  const encoded = encodeURIComponent(message);
  if (cleanedPhone) {
    return `https://wa.me/${cleanedPhone}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}
