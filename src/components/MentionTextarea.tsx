import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Assignee } from '../types';
import { searchPersons } from '../utils/persons';
import { Avatar } from './Avatar';
import { fullName } from '../utils/mentions';
import { useBoardAccess } from '../utils/boardAccess';
import './MentionTextarea.css';

/*
 * Textfeld mit @-Erwähnungen: Nach „@“ und mindestens einem Buchstaben
 * erscheinen passende Personen (zuerst Kartenmitglieder und zuletzt
 * zugewiesene, dann die ChurchTools-Suche). Die Auswahl fügt „@Vorname Nachname“
 * ein und merkt sich die Person; `mentionsIn` liefert beim Absenden die
 * Personen, deren Erwähnung noch im Text steht.
 */

interface MentionTextareaProps {
  value: string;
  onChange: (value: string) => void;
  /** Bekannte Personen, die zuerst vorgeschlagen werden (z. B. Kartenmitglieder). */
  suggestions?: Assignee[];
  /** Gewählte Erwähnungen (vom Elternteil gehalten, damit es sie beim Absenden kennt). */
  mentions: Assignee[];
  onMentionsChange: (m: Assignee[]) => void;
  className?: string;
  placeholder?: string;
  rows?: number;
}

/** „@abc“ direkt vor dem Cursor (Anfang oder nach Leerraum), höchstens zwei Wörter. */
const TRIGGER = /(^|\s)@([\p{L}\p{M}'-]+(?: [\p{L}\p{M}'-]*)?)$/u;

export function MentionTextarea({
  value,
  onChange,
  suggestions = [],
  mentions,
  onMentionsChange,
  className,
  placeholder,
  rows,
}: MentionTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [query, setQuery] = useState<{ text: string; start: number } | null>(null);
  const [results, setResults] = useState<Assignee[]>([]);
  const [active, setActive] = useState(0);

  // Vorschläge per Ref: Das Array ist bei jedem Rendern neu, der Effekt soll
  // aber nur bei geänderter Eingabe bzw. geänderten Personen neu laufen.
  const suggestionsRef = useRef(suggestions);
  useEffect(() => {
    suggestionsRef.current = suggestions;
  }, [suggestions]);
  const suggestionKey = suggestions.map(p => p.id).join(',');

  // Ist bekannt, wer das Board sehen darf, nur diese Personen vorschlagen:
  // Andere könnten den Link in der Erwähnungs-Mail nicht öffnen.
  const access = useBoardAccess();
  const accessRef = useRef(access);
  useEffect(() => {
    accessRef.current = access;
  }, [access]);
  const accessKey = access ? access.map(p => p.id).join(',') : '';

  // Vorschläge: zuerst bekannte Personen, dann Suche in ChurchTools
  useEffect(() => {
    if (!query) return;
    const q = query.text.toLowerCase();
    const allowed = accessRef.current;
    const ok = (p: Assignee) => !allowed || allowed.some(a => a.id === p.id);
    const local = [...suggestionsRef.current, ...(allowed ?? [])]
      .filter((p, i, arr) => arr.findIndex(x => x.id === p.id) === i)
      .filter(p => ok(p) && fullName(p).toLowerCase().includes(q));
    // Zuerst sofort die bekannten zeigen, Suchergebnisse anhängen
    let cancelled = false;
    const t = window.setTimeout(() => {
      setResults(local.slice(0, allowed ? 8 : 6));
      setActive(0);
      // Mit Zugriffsliste ist sie vollständig, keine Suche in ChurchTools nötig
      if (allowed || q.length < 2) return;
      searchPersons(query.text, 8).then(found => {
        if (cancelled) return;
        const merged = [...local, ...found].filter((p, i, arr) => arr.findIndex(x => x.id === p.id) === i);
        setResults(merged.slice(0, 8));
      });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [query, suggestionKey, accessKey]);

  const detect = (text: string, caret: number) => {
    const m = TRIGGER.exec(text.slice(0, caret));
    if (!m) {
      setQuery(null);
      return;
    }
    setQuery({ text: m[2], start: caret - m[2].length - 1 });
  };

  const pick = (p: Assignee) => {
    const ta = ref.current;
    if (!ta || !query) return;
    const caret = ta.selectionStart;
    const insert = `@${fullName(p)} `;
    const next = value.slice(0, query.start) + insert + value.slice(caret);
    onChange(next);
    onMentionsChange([...mentions.filter(m => m.id !== p.id), p]);
    setQuery(null);
    const pos = query.start + insert.length;
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(pos, pos);
    });
  };

  const open = !!query && results.length > 0;

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(a => (a + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(a => (a - 1 + results.length) % results.length);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      pick(results[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setQuery(null);
    }
  };

  return (
    <div className="mention-wrap">
      <textarea
        ref={ref}
        className={className}
        value={value}
        placeholder={placeholder}
        rows={rows}
        onChange={e => {
          onChange(e.target.value);
          detect(e.target.value, e.target.selectionStart);
        }}
        onKeyDown={onKeyDown}
        onClick={e => detect(value, e.currentTarget.selectionStart)}
        onBlur={() => window.setTimeout(() => setQuery(null), 150)}
      />
      {open && (
        <ul className="mention-list" role="listbox">
          {results.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === active}>
              <button
                type="button"
                className={i === active ? 'active' : ''}
                onMouseDown={e => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(p)}
              >
                <Avatar person={p} />
                <span>{fullName(p)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
