import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { Recurrence, RecurrenceUnit } from '../types';
import { addDays, formatDay, parseDay, today } from '../utils/dates';
import { WEEKDAY_LONG, WEEKDAY_SHORT, defaultRecurrence, firstDueDate, unitLabel } from '../utils/recurrence';
import { useEscape } from '../utils/useEscape';
import { Portal } from './Portal';
import './DueDatePicker.css';

interface DueDatePickerProps {
  /** Aktuelles Fälligkeitsdatum (YYYY-MM-DD) oder null. */
  value: string | null;
  /** Ein Klick auf einen Tag speichert sofort; null entfernt das Datum. */
  onChange: (value: string | null) => void;
  onClose: () => void;
  /** Zusätzliche Klasse für die Positionierung durch den Aufrufer. */
  className?: string;
  /**
   * Auslöser, an dem sich der Kalender ausrichtet. Ist er gesetzt, wird der
   * Kalender in <body> gerendert und fest positioniert — so schneidet ihn kein
   * scrollender Dialogbereich ab. Reicht der Platz nach unten nicht, klappt er
   * nach oben auf.
   */
  anchorRef?: RefObject<HTMLElement | null>;
  /** Aktuelle Wiederholung; nur mit `onRecurrenceChange` wird sie angeboten. */
  recurrence?: Recurrence | null;
  /**
   * Speichert die Wiederholung. Hat die Karte noch kein Datum, kommt der erste
   * passende Termin als `dueDate` mit.
   */
  onRecurrenceChange?: (patch: { recurrence: Recurrence | null; dueDate?: string | null }) => void;
}

type RecurrenceKind = Recurrence['kind'];

const KIND_OPTIONS: { value: RecurrenceKind | ''; label: string }[] = [
  { value: '', label: 'Nicht wiederholen' },
  { value: 'afterCompletion', label: 'Frist nach Erledigung' },
  { value: 'interval', label: 'Regelmäßig (Tage/Wochen/Monate/Jahre)' },
  { value: 'weekly', label: 'An bestimmten Wochentagen' },
  { value: 'monthDay', label: 'Fester Tag im Monat' },
  { value: 'monthWeekday', label: 'Fester Wochentag im Monat' },
];

const UNITS: RecurrenceUnit[] = ['day', 'week', 'month', 'year'];

const GAP = 6;
const MARGIN = 8;
const MOBILE = '(max-width: 640px)';

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

/** Popover mit Schnellauswahl und Minikalender für das Fälligkeitsdatum. */
export function DueDatePicker({
  value,
  onChange,
  onClose,
  className = '',
  anchorRef,
  recurrence = null,
  onRecurrenceChange,
}: DueDatePickerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties | null>(null);

  // Feste Position am Auslöser berechnen (Desktop). Auf dem Handy übernimmt
  // mobile.css die Darstellung als Blatt am unteren Rand.
  useLayoutEffect(() => {
    if (!anchorRef) return;
    const place = () => {
      const anchor = anchorRef.current;
      const el = rootRef.current;
      if (!anchor || !el) return;
      if (window.matchMedia(MOBILE).matches) {
        setPos({}); // Darstellung als Blatt übernimmt mobile.css
        return;
      }
      const a = anchor.getBoundingClientRect();
      const { width, height } = el.getBoundingClientRect();
      const below = a.bottom + GAP;
      const fitsBelow = below + height <= window.innerHeight - MARGIN;
      const top = fitsBelow ? below : Math.max(MARGIN, a.top - GAP - height);
      const left = Math.min(Math.max(MARGIN, a.left), window.innerWidth - width - MARGIN);
      setPos({ position: 'fixed', top, left, margin: 0 });
    };
    place();
    // Höhe ändert sich mit der Wiederholungs-Auswahl → neu ausrichten
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null;
    if (rootRef.current) ro?.observe(rootRef.current);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchorRef]);
  const initial = value ? parseDay(value) : new Date();
  const [month, setMonth] = useState(() => new Date(initial.getFullYear(), initial.getMonth(), 1));

  useEscape(onClose);

  // Klick außerhalb schließt.
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as Element;
      // Klick auf den Auslöser selbst übernimmt dieser (Toggle), sonst ginge es zu und sofort wieder auf.
      if (target.closest?.('[data-due-trigger]')) return;
      if (rootRef.current && !rootRef.current.contains(target)) onClose();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose]);

  const pick = (day: string) => {
    onChange(day);
    onClose();
  };

  // Kalenderraster: Montag als erster Wochentag, immer 6 Wochen → feste Höhe.
  const firstWeekday = (month.getDay() + 6) % 7;
  const gridStart = addDays(month, -firstWeekday);
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const todayStr = today();

  const shiftMonth = (delta: number) =>
    setMonth(m => new Date(m.getFullYear(), m.getMonth() + delta, 1));

  const picker = (
    <div
      ref={rootRef}
      className={`due-picker ${anchorRef ? 'floating' : ''} ${className}`}
      style={anchorRef ? pos ?? { position: 'fixed', visibility: 'hidden' } : undefined}
      role="dialog"
      aria-label="Fälligkeitsdatum wählen"
      onClick={e => e.stopPropagation()}
    >
      <div className="due-picker-header">
        <span>Fälligkeitsdatum</span>
        <button type="button" className="due-picker-close" onClick={onClose} aria-label="Schließen">
          ✕
        </button>
      </div>

      <div className="due-picker-quick">
        <button type="button" onClick={() => pick(todayStr)}>Heute</button>
        <button type="button" onClick={() => pick(formatDay(addDays(new Date(), 1)))}>Morgen</button>
        <button type="button" onClick={() => pick(formatDay(addDays(new Date(), 7)))}>In 1 Woche</button>
      </div>

      <div className="due-picker-month">
        <button type="button" onClick={() => shiftMonth(-1)} aria-label="Vorheriger Monat">‹</button>
        <span>{month.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}</span>
        <button type="button" onClick={() => shiftMonth(1)} aria-label="Nächster Monat">›</button>
      </div>

      <div className="due-picker-grid" role="grid">
        {WEEKDAYS.map(d => (
          <span key={d} className="due-picker-weekday">{d}</span>
        ))}
        {days.map(d => {
          const ds = formatDay(d);
          const classes = [
            'due-picker-day',
            d.getMonth() !== month.getMonth() ? 'outside' : '',
            ds === todayStr ? 'today' : '',
            ds === value ? 'selected' : '',
          ].join(' ');
          return (
            <button
              key={ds}
              type="button"
              className={classes}
              aria-pressed={ds === value}
              aria-label={d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}
              onClick={() => pick(ds)}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>

      {onRecurrenceChange && (
        <RecurrenceEditor
          value={recurrence}
          dueDate={value}
          onChange={(next) => {
            if (next && !value) onRecurrenceChange({ recurrence: next, dueDate: firstDueDate(next, todayStr) });
            else onRecurrenceChange({ recurrence: next });
          }}
        />
      )}

      {value && (
        <button
          type="button"
          className="due-picker-remove"
          onClick={() => {
            if (recurrence && onRecurrenceChange) onRecurrenceChange({ recurrence: null, dueDate: null });
            else onChange(null);
            onClose();
          }}
        >
          Datum entfernen
        </button>
      )}
    </div>
  );

  return anchorRef ? <Portal>{picker}</Portal> : picker;
}

interface RecurrenceEditorProps {
  value: Recurrence | null;
  /** Fälligkeitsdatum als Grundlage für die Vorbelegung (sonst heute). */
  dueDate: string | null;
  onChange: (value: Recurrence | null) => void;
}

/** Auswahl der Wiederholung unter dem Kalender; jede Änderung speichert sofort. */
function RecurrenceEditor({ value, dueDate, onChange }: RecurrenceEditorProps) {
  const base = dueDate ?? today();

  const setKind = (kind: RecurrenceKind | '') => {
    if (!kind) onChange(null);
    else onChange({ ...defaultRecurrence(kind, base), every: value?.every ?? 1 } as Recurrence);
  };

  return (
    <div className="due-picker-repeat">
      <label className="due-picker-repeat-label" htmlFor="due-repeat-kind">Wiederholen</label>
      <select
        id="due-repeat-kind"
        className="due-picker-select"
        value={value?.kind ?? ''}
        onChange={e => setKind(e.target.value as RecurrenceKind | '')}
      >
        {KIND_OPTIONS.map(o => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>

      {value && (value.kind === 'afterCompletion' || value.kind === 'interval') && (
        <div className="due-picker-repeat-row">
          <span>{value.kind === 'afterCompletion' ? 'Nach' : 'Alle'}</span>
          <EveryInput value={value.every} onChange={every => onChange({ ...value, every })} />
          <select
            className="due-picker-select"
            value={value.unit}
            aria-label="Einheit"
            onChange={e => onChange({ ...value, unit: e.target.value as RecurrenceUnit })}
          >
            {UNITS.map(u => (
              <option key={u} value={u}>{unitLabel(value.every, u)}</option>
            ))}
          </select>
        </div>
      )}

      {value?.kind === 'weekly' && (
        <>
          <div className="due-picker-repeat-row">
            <span>Alle</span>
            <EveryInput value={value.every} onChange={every => onChange({ ...value, every })} />
            <span>{unitLabel(value.every, 'week')} am</span>
          </div>
          <div className="due-picker-weekdays" role="group" aria-label="Wochentage">
            {WEEKDAY_SHORT.map((d, i) => {
              const on = value.weekdays.includes(i);
              return (
                <button
                  key={d}
                  type="button"
                  className={on ? 'on' : ''}
                  aria-pressed={on}
                  aria-label={WEEKDAY_LONG[i]}
                  onClick={() => {
                    const weekdays = on ? value.weekdays.filter(w => w !== i) : [...value.weekdays, i].sort();
                    if (weekdays.length) onChange({ ...value, weekdays });
                  }}
                >
                  {d}
                </button>
              );
            })}
          </div>
        </>
      )}

      {value?.kind === 'monthDay' && (
        <div className="due-picker-repeat-row">
          <span>Alle</span>
          <EveryInput value={value.every} onChange={every => onChange({ ...value, every })} />
          <span>{unitLabel(value.every, 'month')} am</span>
          <select
            className="due-picker-select"
            value={value.day}
            aria-label="Tag im Monat"
            onChange={e => onChange({ ...value, day: Number(e.target.value) })}
          >
            {Array.from({ length: 31 }, (_, i) => (
              <option key={i + 1} value={i + 1}>{i + 1}.</option>
            ))}
            <option value={-1}>letzten Tag</option>
          </select>
        </div>
      )}

      {value?.kind === 'monthWeekday' && (
        <>
          <div className="due-picker-repeat-row">
            <span>Alle</span>
            <EveryInput value={value.every} onChange={every => onChange({ ...value, every })} />
            <span>{unitLabel(value.every, 'month')} am</span>
          </div>
          <div className="due-picker-repeat-row">
            <select
              className="due-picker-select"
              value={value.week}
              aria-label="Woche im Monat"
              onChange={e => onChange({ ...value, week: Number(e.target.value) })}
            >
              {[1, 2, 3, 4].map(n => (
                <option key={n} value={n}>{n}.</option>
              ))}
              <option value={-1}>letzten</option>
            </select>
            <select
              className="due-picker-select"
              value={value.weekday}
              aria-label="Wochentag"
              onChange={e => onChange({ ...value, weekday: Number(e.target.value) })}
            >
              {WEEKDAY_LONG.map((d, i) => (
                <option key={d} value={i}>{d}</option>
              ))}
            </select>
          </div>
        </>
      )}

      {value && (
        <p className="due-picker-repeat-hint">
          {value.kind === 'afterCompletion'
            ? 'Beim Abhaken wird die Frist ab dem Erledigungstag neu gesetzt.'
            : 'Beim Abhaken springt das Datum auf den nächsten Termin.'}
        </p>
      )}
    </div>
  );
}

/** Zahlenfeld 1–99; leere/ungültige Eingaben werden erst beim Verlassen verworfen. */
function EveryInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setDraft(String(value));
  }
  return (
    <input
      type="number"
      className="due-picker-every"
      min={1}
      max={99}
      value={draft}
      aria-label="Anzahl"
      onChange={e => {
        setDraft(e.target.value);
        const n = Math.floor(Number(e.target.value));
        if (n >= 1 && n <= 99 && n !== value) onChange(n);
      }}
      onBlur={() => setDraft(String(value))}
    />
  );
}
