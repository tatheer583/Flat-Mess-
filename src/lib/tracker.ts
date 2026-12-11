import type {
  ActivityLogEntry,
  GroupMember,
  MemberAnalyticsRecord,
  TrackedTabKey,
} from './types.ts';

export const TRACKED_TAB_LABELS: Record<TrackedTabKey, string> = {
  today: 'Today',
  expenses: 'Expenses',
  menu: 'Menu & Rota',
  month: 'Month',
  reminders: 'Reminders',
  group: 'Group',
  admin: 'Admin Panel',
};

export const ALL_TRACKED_TABS: TrackedTabKey[] = [
  'today',
  'expenses',
  'menu',
  'month',
  'reminders',
  'group',
  'admin',
];

export function formatTrackedTabLabel(tab?: string): string {
  if (!tab) return '—';
  return TRACKED_TAB_LABELS[tab as TrackedTabKey] ?? tab;
}

export interface TabClickRankingItem {
  tab: TrackedTabKey;
  label: string;
  clicks: number;
  percentage: number;
}

export interface MemberTrackerSummaryRow {
  uid: string;
  displayName: string;
  username: string;
  role: 'admin' | 'member';
  status: 'active' | 'revoked';
  loginCount: number;
  totalClicks: number;
  totalActions: number;
  favoriteTabLabel: string;
  favoriteTabClicks: number;
  lastTabLabel: string;
  lastAction: string;
  lastSeenAt?: string;
  lastDevice?: string;
}

export interface TrackerAnalyticsSummary {
  totalLogins: number;
  totalTabClicks: number;
  totalActions: number;
  activeMembersTracked: number;
  topTab: TabClickRankingItem | null;
  tabRanking: TabClickRankingItem[];
  perMember: MemberTrackerSummaryRow[];
}

export function summarizeTrackerAnalytics(
  analytics: MemberAnalyticsRecord[],
  members: GroupMember[],
): TrackerAnalyticsSummary {
  const analyticsByUid = new Map<string, MemberAnalyticsRecord>();
  for (const rec of analytics) {
    analyticsByUid.set(rec.uid, rec);
  }

  const tabTotals: Record<TrackedTabKey, number> = {
    today: 0,
    expenses: 0,
    menu: 0,
    month: 0,
    reminders: 0,
    group: 0,
    admin: 0,
  };

  let totalLogins = 0;
  let totalTabClicks = 0;
  let totalActions = 0;
  let activeMembersTracked = 0;

  for (const rec of analytics) {
    totalLogins += Math.max(0, Number(rec.loginCount) || 0);
    totalTabClicks += Math.max(0, Number(rec.totalClicks) || 0);
    totalActions += Math.max(0, Number(rec.totalActions) || 0);
    if (
      (rec.loginCount ?? 0) > 0 ||
      (rec.totalClicks ?? 0) > 0 ||
      (rec.totalActions ?? 0) > 0
    ) {
      activeMembersTracked += 1;
    }
    for (const tab of ALL_TRACKED_TABS) {
      const count = Math.max(0, Number(rec.tabClicks?.[tab]) || 0);
      tabTotals[tab] += count;
    }
  }

  const summedTabClicks = ALL_TRACKED_TABS.reduce((acc, t) => acc + tabTotals[t], 0);
  const denom = summedTabClicks > 0 ? summedTabClicks : 1;

  const tabRanking: TabClickRankingItem[] = ALL_TRACKED_TABS.map((tab) => ({
    tab,
    label: TRACKED_TAB_LABELS[tab],
    clicks: tabTotals[tab],
    percentage: summedTabClicks > 0 ? Math.round((tabTotals[tab] / denom) * 100) : 0,
  })).sort((a, b) => b.clicks - a.clicks || a.label.localeCompare(b.label));

  const topTab = tabRanking[0] && tabRanking[0].clicks > 0 ? tabRanking[0] : null;

  const seenUids = new Set<string>();
  const perMember: MemberTrackerSummaryRow[] = [];

  for (const member of members) {
    seenUids.add(member.uid);
    const rec = analyticsByUid.get(member.uid);
    let favTab: TrackedTabKey | null = null;
    let favClicks = 0;
    if (rec?.tabClicks) {
      for (const tab of ALL_TRACKED_TABS) {
        const c = Math.max(0, Number(rec.tabClicks[tab]) || 0);
        if (c > favClicks) {
          favClicks = c;
          favTab = tab;
        }
      }
    }

    perMember.push({
      uid: member.uid,
      displayName: member.displayName,
      username: member.username,
      role: member.role,
      status: member.status,
      loginCount: Math.max(0, Number(rec?.loginCount) || 0),
      totalClicks: Math.max(0, Number(rec?.totalClicks) || 0),
      totalActions: Math.max(0, Number(rec?.totalActions) || 0),
      favoriteTabLabel: favTab ? TRACKED_TAB_LABELS[favTab] : '—',
      favoriteTabClicks: favClicks,
      lastTabLabel: formatTrackedTabLabel(rec?.lastTab),
      lastAction: rec?.lastAction || 'No activity yet',
      lastSeenAt: rec?.lastSeenAt || member.lastSeenAt,
      lastDevice: rec?.lastDevice || member.lastDevice,
    });
  }

  // Include any analytics records whose member doc was later removed
  for (const rec of analytics) {
    if (seenUids.has(rec.uid)) continue;
    let favTab: TrackedTabKey | null = null;
    let favClicks = 0;
    for (const tab of ALL_TRACKED_TABS) {
      const c = Math.max(0, Number(rec.tabClicks?.[tab]) || 0);
      if (c > favClicks) {
        favClicks = c;
        favTab = tab;
      }
    }
    perMember.push({
      uid: rec.uid,
      displayName: rec.displayName || 'Former member',
      username: rec.username || 'member',
      role: 'member',
      status: 'revoked',
      loginCount: Math.max(0, Number(rec.loginCount) || 0),
      totalClicks: Math.max(0, Number(rec.totalClicks) || 0),
      totalActions: Math.max(0, Number(rec.totalActions) || 0),
      favoriteTabLabel: favTab ? TRACKED_TAB_LABELS[favTab] : '—',
      favoriteTabClicks: favClicks,
      lastTabLabel: formatTrackedTabLabel(rec.lastTab),
      lastAction: rec.lastAction || '—',
      lastSeenAt: rec.lastSeenAt,
      lastDevice: rec.lastDevice,
    });
  }

  perMember.sort(
    (a, b) =>
      (b.lastSeenAt || '').localeCompare(a.lastSeenAt || '') ||
      b.totalActions - a.totalActions ||
      a.displayName.localeCompare(b.displayName),
  );

  return {
    totalLogins,
    totalTabClicks: Math.max(totalTabClicks, summedTabClicks),
    totalActions,
    activeMembersTracked,
    topTab,
    tabRanking,
    perMember,
  };
}

function escapeCsvCell(value: string): string {
  const safe = value.replace(/\r?\n/g, ' ');
  if (/[",]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildActivityTrackerCsv(logs: ActivityLogEntry[]): string {
  const header = ['Timestamp', 'Member', 'Username', 'Type', 'Summary', 'Details', 'Device'];
  const rows = [header.map(escapeCsvCell).join(',')];
  for (const log of logs) {
    rows.push(
      [
        log.createdAt,
        log.actorName,
        log.actorUsername ? `@${log.actorUsername}` : '',
        log.action,
        log.summary,
        log.detail ?? '',
        log.device ?? '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return `${rows.join('\n')}\n`;
}
