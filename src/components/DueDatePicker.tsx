import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { addDays, formatDay, parseDay, today } from '../utils/dates';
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
}

const GAP = 6;
const MARGIN = 8;
const MOBILE = '(max-width: 640px)';

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

/** Popover mit Schnellauswahl und Minikalender für das Fälligkeitsdatum. */
export function DueDatePicker({ value, onChange, onClose, className = '', anchorRef }: DueDatePickerProps) {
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
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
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

      {value && (
        <button
          type="button"
          className="due-picker-remove"
          onClick={() => {
            onChange(null);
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
