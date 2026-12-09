import { getMonthKeyFromIso } from './dates.ts';
import { calculateMonthlySummary, roundMoney } from './expenses.ts';
import type { Expense, Flatmate } from './types.ts';

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function csvRow(cells: Array<string | number>): string {
  return cells.map(escapeCsvCell).join(',');
}

/**
 * Generates an RFC-4180 CSV report for a selected month containing all expenses,
 * per-person balances, and minimum-transfer settlement instructions.
 */
export function buildMonthlyLedgerCsv(params: {
  flatName: string;
  monthKey: string;
  currency: string;
  expenses: Expense[];
  flatmates: Flatmate[];
}): string {
  const { flatName, monthKey, currency, expenses, flatmates } = params;
  const flatmateById = new Map(flatmates.map((f) => [f.id, f.name]));
  const monthExpenses = expenses
    .filter((e) => getMonthKeyFromIso(e.date) === monthKey)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  const summary = calculateMonthlySummary(expenses, flatmates, monthKey);

  const lines: string[] = [
    csvRow([`${flatName} — Monthly Mess Ledger (${monthKey})`, '', '', '', '', `Currency: ${currency}`]),
    '',
    csvRow(['Date', 'Description', 'Category', 'Paid By', 'Split Between', `Amount (${currency})`]),
  ];

  for (const exp of monthExpenses) {
    const payer = flatmateById.get(exp.paidById) ?? 'Former member';
    const splitNames = exp.splitBetweenIds
      .map((id) => flatmateById.get(id))
      .filter(Boolean)
      .join('; ');
    lines.push(
      csvRow([
        exp.date,
        exp.description,
        exp.category,
        payer,
        splitNames || 'All',
        roundMoney(exp.amount).toFixed(2),
      ]),
    );
  }

  lines.push(
    csvRow(['', 'TOTAL SPENT', '', '', `${monthExpenses.length} entries`, summary.totalSpent.toFixed(2)]),
    '',
    csvRow(['Per-Person Summary', `Paid (${currency})`, `Fair Share (${currency})`, `Net Balance (${currency})`, 'Status', '']),
  );

  for (const person of summary.perPerson) {
    const status =
      person.netBalance > 0.01
        ? 'Gets back'
        : person.netBalance < -0.01
          ? 'Owes'
          : 'Settled';
    lines.push(
      csvRow([
        person.name,
        person.totalPaid.toFixed(2),
        person.fairShare.toFixed(2),
        person.netBalance.toFixed(2),
        status,
        '',
      ]),
    );
  }

  lines.push('', csvRow(['Settlement Plan', 'From', 'To', `Amount (${currency})`, '', '']));
  if (summary.settlements.length === 0) {
    lines.push(csvRow(['All balances settled', '', '', '0.00', '', '']));
  } else {
    for (const transfer of summary.settlements) {
      lines.push(
        csvRow([
          'Transfer',
          transfer.fromName,
          transfer.toName,
          transfer.amount.toFixed(2),
          '',
          '',
        ]),
      );
    }
  }

  return `${lines.join('\r\n')}\r\n`;
}

export function triggerTextFileDownload(
  filename: string,
  content: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
