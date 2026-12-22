import type { Recurrence, RecurrenceUnit } from '../types';
import { addDays, formatDay, parseDay } from './dates';

/*
 * Wiederkehrende Fälligkeiten. Alle Daten sind Kalendertage (YYYY-MM-DD),
 * Wochentage zählen ab Montag (0) bis Sonntag (6).
 */

export const WEEKDAY_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const WEEKDAY_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

const UNIT_LABEL: Record<RecurrenceUnit, [string, string]> = {
  day: ['Tag', 'Tage'],
  week: ['Woche', 'Wochen'],
  month: ['Monat', 'Monate'],
  year: ['Jahr', 'Jahre'],
};

const UNIT_ADVERB: Record<RecurrenceUnit, string> = {
  day: 'Täglich',
  week: 'Wöchentlich',
  month: 'Monatlich',
  year: 'Jährlich',
};

/** Sicherung gegen Endlosschleifen bei kaputten Daten. */
const MAX_STEPS = 2000;

export const weekdayIndex = (d: Date): number => (d.getDay() + 6) % 7;

export function unitLabel(n: number, unit: RecurrenceUnit): string {
  return UNIT_LABEL[unit][n === 1 ? 0 : 1];
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

/** Monate addieren; der Tag wird aufs Monatsende begrenzt (31.01. + 1 → 28./29.02.). */
function addMonths(d: Date, n: number): Date {
  const first = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const day = Math.min(d.getDate(), daysInMonth(first.getFullYear(), first.getMonth()));
  return new Date(first.getFullYear(), first.getMonth(), day);
}

function addUnit(d: Date, every: number, unit: RecurrenceUnit): Date {
  switch (unit) {
    case 'day':
      return addDays(d, every);
    case 'week':
      return addDays(d, every * 7);
    case 'month':
      return addMonths(d, every);
    case 'year':
      return addMonths(d, every * 12);
  }
}

/** Tag im Monat; -1 = letzter Tag, zu große Tage werden aufs Monatsende begrenzt. */
function monthDayDate(year: number, month: number, day: number): Date {
  const last = daysInMonth(year, month);
  return new Date(year, month, day === -1 ? last : Math.min(Math.max(day, 1), last));
}

/** n-ter Wochentag im Monat (1–4) oder der letzte (-1). */
function nthWeekdayDate(year: number, month: number, week: number, weekday: number): Date {
  if (week === -1) {
    const last = new Date(year, month, daysInMonth(year, month));
    return addDays(last, -((weekdayIndex(last) - weekday + 7) % 7));
  }
  const first = new Date(year, month, 1);
  const offset = (weekday - weekdayIndex(first) + 7) % 7;
  return new Date(year, month, 1 + offset + (Math.min(Math.max(week, 1), 4) - 1) * 7);
}

/** Ganze Tage zwischen zwei lokalen Kalendertagen (sommerzeitfest). */
function dayDiff(a: Date, b: Date): number {
  return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
    Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
}

/** Nächster Termin eines festen Rhythmus, der echt nach `base` liegt. */
function occurrenceAfter(r: Recurrence, base: Date): Date {
  const every = Math.max(1, Math.floor(r.every) || 1);
  switch (r.kind) {
    case 'afterCompletion':
    case 'interval':
      return addUnit(base, every, r.unit);
    case 'weekly': {
      const days = r.weekdays.length ? r.weekdays : [weekdayIndex(base)];
      const baseMonday = addDays(base, -weekdayIndex(base));
      for (let i = 1; i <= every * 7 + 7; i++) {
        const d = addDays(base, i);
        const weeks = Math.floor(dayDiff(baseMonday, d) / 7);
        if (weeks % every === 0 && days.includes(weekdayIndex(d))) return d;
      }
      return addDays(base, every * 7);
    }
    case 'monthDay':
    case 'monthWeekday': {
      for (let k = 0; k <= every * 2; k += every) {
        const m = new Date(base.getFullYear(), base.getMonth() + k, 1);
        const d = r.kind === 'monthDay'
          ? monthDayDate(m.getFullYear(), m.getMonth(), r.day)
          : nthWeekdayDate(m.getFullYear(), m.getMonth(), r.week, r.weekday);
        if (d > base) return d;
      }
      return addMonths(base, every);
    }
  }
}

/**
 * Nächstes Fälligkeitsdatum nach dem Abhaken.
 * - „nach Erledigung“: Frist ab dem Erledigungstag.
 * - Feste Rhythmen: nächster Termin nach dem bisherigen Datum; liegt der
 *   noch in der Vergangenheit (spät erledigt), wird bis heute oder später
 *   weitergezählt — verpasste Termine werden übersprungen.
 */
export function nextDueDate(r: Recurrence, dueDate: string | null, completedOn: string): string {
  const done = parseDay(completedOn);
  if (r.kind === 'afterCompletion') {
    return formatDay(addUnit(done, Math.max(1, Math.floor(r.every) || 1), r.unit));
  }
  let d = occurrenceAfter(r, dueDate ? parseDay(dueDate) : done);
  for (let i = 0; d < done && i < MAX_STEPS; i++) d = occurrenceAfter(r, d);
  return formatDay(d);
}

/** Erster Termin ab `from` (inklusive) — für Karten, die noch kein Datum haben. */
export function firstDueDate(r: Recurrence, from: string): string {
  if (r.kind === 'afterCompletion' || r.kind === 'interval') return from;
  const start = parseDay(from);
  return formatDay(occurrenceAfter(r, addDays(start, -1)));
}

/** Sinnvolle Vorbelegung für eine Wiederholungsart, abgeleitet vom Datum. */
export function defaultRecurrence(kind: Recurrence['kind'], date: string): Recurrence {
  const d = parseDay(date);
  const wd = weekdayIndex(d);
  switch (kind) {
    case 'afterCompletion':
      return { kind, every: 1, unit: 'week' };
    case 'interval':
      return { kind, every: 1, unit: 'month' };
    case 'weekly':
      return { kind, every: 1, weekdays: [wd] };
    case 'monthDay':
      return { kind, every: 1, day: d.getDate() };
    case 'monthWeekday': {
      const n = Math.ceil(d.getDate() / 7);
      return { kind, every: 1, week: n > 4 ? -1 : n, weekday: wd };
    }
  }
}

function everyPrefix(every: number, unit: RecurrenceUnit): string {
  return every === 1 ? UNIT_ADVERB[unit] : `Alle ${every} ${unitLabel(every, unit)}`;
}

/** Lesbare Beschreibung, z. B. „Monatlich am 3. Freitag“. */
export function describeRecurrence(r: Recurrence): string {
  const every = Math.max(1, Math.floor(r.every) || 1);
  switch (r.kind) {
    case 'afterCompletion':
      return `${every} ${unitLabel(every, r.unit)} nach Erledigung`;
    case 'interval':
      return everyPrefix(every, r.unit);
    case 'weekly': {
      const days = [...r.weekdays].sort((a, b) => a - b).map(i => WEEKDAY_SHORT[i]).join(', ');
      return `${everyPrefix(every, 'week')} ${days}`.trim();
    }
    case 'monthDay':
      return `${everyPrefix(every, 'month')} am ${r.day === -1 ? 'letzten Tag' : `${r.day}.`}`;
    case 'monthWeekday':
      return `${everyPrefix(every, 'month')} am ${r.week === -1 ? 'letzten' : `${r.week}.`} ${WEEKDAY_LONG[r.weekday]}`;
  }
}

/** Grobe Prüfung gespeicherter Daten (Altbestände, fremde Clients). */
export function isValidRecurrence(r: unknown): r is Recurrence {
  if (!r || typeof r !== 'object') return false;
  const x = r as Record<string, unknown>;
  if (typeof x.every !== 'number' || x.every < 1) return false;
  switch (x.kind) {
    case 'afterCompletion':
    case 'interval':
      return ['day', 'week', 'month', 'year'].includes(x.unit as string);
    case 'weekly':
      return Array.isArray(x.weekdays) && x.weekdays.length > 0;
    case 'monthDay':
      return typeof x.day === 'number';
    case 'monthWeekday':
      return typeof x.week === 'number' && typeof x.weekday === 'number';
    default:
      return false;
  }
}
