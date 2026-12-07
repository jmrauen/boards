/*
 * Persönliche Einstellungen pro User (und Board), z. B. für den Bericht
 * oder die Gruppierung der Board-Übersicht.
 *
 * Liegen nur im Browser (localStorage `boards-prefs-<userId>`), weil normale
 * Nutzer in ChurchTools keine eigenen Kategorien anlegen dürfen.
 */

/** Welche Karten eines Stapels in den Bericht kommen. */
export type ReportListShow = 'none' | 'new' | 'changed' | 'all';
/** Wie ausführlich jede Karte erscheint. */
export type ReportListDetail = 'title' | 'text' | 'full';

export interface ReportListSetting {
  show: ReportListShow;
  detail: ReportListDetail;
}

export const DEFAULT_LIST_SETTING: ReportListSetting = { show: 'all', detail: 'title' };

export interface ReportPrefs {
  /** Darstellung pro Stapel; fehlende Stapel → DEFAULT_LIST_SETTING. */
  lists: Record<string, ReportListSetting>;
  /** Zeitpunkt des zuletzt erstellten Berichts (ISO) — Vorschlag für „seit letztem Bericht“. */
  lastReportAt: string | null;
  /** Zuletzt gewähltes „Änderungen ab“ (ISO). */
  since: string | null;
}

export interface BoardPrefs {
  report?: ReportPrefs;
}

interface PrefsValue {
  t: 'prefs';
  boards: Record<string, BoardPrefs>;
  /** Persönliche Gruppierung der Board-Übersicht. */
  boardGroups?: BoardGroup[];
}

export const DEFAULT_REPORT_PREFS: ReportPrefs = { lists: {}, lastReportAt: null, since: null };

/** Frühere Einstellung (ein Modus pro Stapel) auf das neue Schema abbilden. */
const LEGACY_MODES: Record<string, ReportListSetting> = {
  hidden: { show: 'none', detail: 'title' },
  titles: { show: 'new', detail: 'title' },
  newTitles: { show: 'new', detail: 'title' },
  allTitles: { show: 'all', detail: 'title' },
  changes: { show: 'all', detail: 'full' },
  full: { show: 'all', detail: 'full' },
};

const localKey = (userId: number) => `boards-prefs-${userId}`;

function readLocal(userId: number): PrefsValue {
  try {
    const parsed = JSON.parse(localStorage.getItem(localKey(userId)) ?? 'null') as PrefsValue | null;
    if (parsed?.t === 'prefs' && parsed.boards) return parsed;
  } catch {
    /* kaputter Cache — ignorieren */
  }
  return { t: 'prefs', boards: {} };
}

function writeLocal(userId: number, prefs: PrefsValue) {
  try {
    localStorage.setItem(localKey(userId), JSON.stringify(prefs));
  } catch {
    /* quota */
  }
}

function loadAll(userId: number): PrefsValue {
  return readLocal(userId);
}

export async function loadReportPrefs(userId: number, boardId: string): Promise<ReportPrefs> {
  const all = loadAll(userId);
  const stored = all.boards[boardId]?.report as
    | (Partial<ReportPrefs> & { listModes?: Record<string, string>; fullListIds?: string[] })
    | undefined;
  const lists: Record<string, ReportListSetting> = {};
  // Ältere Formate: fullListIds („immer komplett“) und listModes (ein Modus pro Stapel)
  for (const id of stored?.fullListIds ?? []) lists[id] = LEGACY_MODES.full;
  for (const [id, m] of Object.entries(stored?.listModes ?? {})) {
    if (LEGACY_MODES[m]) lists[id] = LEGACY_MODES[m];
  }
  Object.assign(lists, stored?.lists ?? {});
  return {
    lists,
    lastReportAt: stored?.lastReportAt ?? null,
    since: stored?.since ?? null,
  };
}

export async function saveReportPrefs(
  userId: number,
  boardId: string,
  report: ReportPrefs
): Promise<void> {
  const all = loadAll(userId);
  const next: PrefsValue = {
    ...all,
    t: 'prefs',
    boards: { ...all.boards, [boardId]: { ...all.boards[boardId], report } },
  };
  writeLocal(userId, next);
}

/** Persönliche Gruppe auf der Board-Übersicht. */
export interface BoardGroup {
  id: string;
  name: string;
  /** Boards in dieser Gruppe, in Anzeigereihenfolge. */
  boardIds: string[];
  collapsed?: boolean;
}

export function loadBoardGroups(userId: number): BoardGroup[] {
  const groups = readLocal(userId).boardGroups;
  return Array.isArray(groups) ? groups : [];
}

export function saveBoardGroups(userId: number, groups: BoardGroup[]): void {
  writeLocal(userId, { ...readLocal(userId), boardGroups: groups });
}
