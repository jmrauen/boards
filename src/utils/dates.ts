/*
 * Fälligkeitsdaten sind reine Kalendertage im Format YYYY-MM-DD.
 * `new Date('2026-11-30')` würde als Mitternacht UTC gelesen; deshalb hier
 * immer in lokaler Zeit parsen und formatieren.
 */

export function parseDay(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function formatDay(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function today(): string {
  return formatDay(new Date());
}

export type DueStatus = 'done' | 'overdue' | 'today' | 'tomorrow' | 'later';

/** Einstufung eines Fälligkeitsdatums; abgehakte Karten gelten immer als erledigt. */
export function dueStatus(value: string, completed?: boolean): DueStatus {
  if (completed) return 'done';
  const t = today();
  if (value < t) return 'overdue';
  if (value === t) return 'today';
  if (value === formatDay(addDays(new Date(), 1))) return 'tomorrow';
  return 'later';
}

/** Farbe: rot = heute/überfällig, gelb = morgen, grün = später oder erledigt. */
export function dueTone(status: DueStatus): 'red' | 'yellow' | 'green' {
  if (status === 'overdue' || status === 'today') return 'red';
  if (status === 'tomorrow') return 'yellow';
  return 'green';
}

export const DUE_LABEL: Record<DueStatus, string | null> = {
  done: 'Erledigt',
  overdue: 'Überfällig',
  today: 'Heute fällig',
  tomorrow: 'Morgen fällig',
  later: null,
};

export function formatDueShort(value: string): string {
  return parseDay(value).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function formatDueLong(value: string): string {
  return parseDay(value).toLocaleDateString('de-DE', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
