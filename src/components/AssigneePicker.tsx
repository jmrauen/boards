import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Assignee } from '../types';
import { searchPersons } from '../utils/persons';
import { Avatar } from './Avatar';
import { useEscape } from '../utils/useEscape';
import { getNotifyByMail, setNotifyByMail } from '../utils/assignMail';
import { isCtReady } from '../utils/ct';
import { useFloatingPosition } from '../utils/useFloatingPosition';
import { Portal } from './Portal';
import { useBoardAccess } from '../utils/boardAccess';
import { normalize } from '../utils/search';

interface AssigneePickerProps {
  selected: Assignee[];
  onToggle: (person: Assignee) => void;
  onClose: () => void;
  /** Auslöser: Popover liegt dann in <body> und wird vom Dialog nicht abgeschnitten. */
  anchorRef?: RefObject<HTMLElement | null>;
  /** Vorschläge „Zuletzt zugewiesen“ — Personen aus dem aktuellen Board. */
  recent?: Assignee[];
}

export function AssigneePicker({ selected, onToggle, onClose, anchorRef, recent = [] }: AssigneePickerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const floatStyle = useFloatingPosition(anchorRef, rootRef);

  // Klick außerhalb schließt. Klicks auf den Auslöser übernimmt dieser (Umschalten).
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as Element;
      if (rootRef.current?.contains(target)) return;
      if (anchorRef?.current?.contains(target)) return;
      if (target.closest?.('[data-picker-trigger]')) return;
      // Dialoge, die aus der Auswahl heraus geöffnet werden (z. B. Rückfrage)
      if (target.closest?.('.confirm-overlay, .confirm-dialog')) return;
      onClose();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose, anchorRef]);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Assignee[]>([]);
  const [loading, setLoading] = useState(false);
  const [notify, setNotify] = useState(getNotifyByMail);
  const debounceRef = useRef<number | null>(null);
  useEscape(onClose);

  const toggle = (p: Assignee) => onToggle(p);

  // Ist bekannt, wer das Board sehen darf, kommen nur diese Personen in Frage.
  const access = useBoardAccess();

  useEffect(() => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    if (access || query.trim().length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    debounceRef.current = window.setTimeout(() => {
      searchPersons(query, 12).then(rs => {
        setResults(rs);
        setLoading(false);
      });
    }, 250);
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [query, access]);

  const isSelected = (id: number) => selected.some(s => s.id === id);
  const hasAccess = (id: number) => !access || access.some(p => p.id === id);
  const recentSuggestions = recent.filter(p => !isSelected(p.id) && hasAccess(p.id));
  const q = normalize(query.trim());
  const accessMatches = access
    ? access.filter(
        p =>
          !isSelected(p.id) &&
          (q
            ? normalize(`${p.firstName} ${p.lastName}`).includes(q) ||
              normalize(`${p.lastName} ${p.firstName}`).includes(q)
            : !recentSuggestions.some(r => r.id === p.id))
      )
    : [];

  const popover = (
    <div ref={rootRef} className={`assignee-popover ${anchorRef ? 'floating' : ''}`} style={floatStyle}>
      <div className="date-picker-header">
        <span>Mitglieder</span>
        <button className="date-picker-close" onClick={onClose}>✕</button>
      </div>

      <input
        type="text"
        autoFocus
        className="assignee-search"
        placeholder="Person suchen…"
        value={query}
        onChange={e => setQuery(e.target.value)}
      />

      {isCtReady() && (
        <label className="assignee-notify">
          <input
            type="checkbox"
            checked={notify}
            onChange={e => {
              setNotify(e.target.checked);
              setNotifyByMail(e.target.checked);
            }}
          />
          Per E-Mail benachrichtigen
        </label>
      )}

      {selected.length > 0 && (
        <>
          <div className="assignee-section-label">Auf dieser Karte</div>
          <div className="assignee-list">
            {selected.map(p => (
              <button
                key={p.id}
                className="assignee-row-btn selected"
                onClick={() => toggle(p)}
              >
                <Avatar person={p} />
                <span className="assignee-name">{p.firstName} {p.lastName}</span>
                {!hasAccess(p.id) && (
                  <span className="assignee-no-access" title="Hat keinen Zugriff auf dieses Board">
                    kein Zugriff
                  </span>
                )}
                <span className="check">✓</span>
              </button>
            ))}
          </div>
        </>
      )}

      {(access ? !q : query.trim().length < 2) && recentSuggestions.length > 0 && (
        <>
          <div className="assignee-section-label">Zuletzt zugewiesen</div>
          <div className="assignee-list">
            {recentSuggestions.map(p => (
              <button key={p.id} className="assignee-row-btn" onClick={() => toggle(p)}>
                <Avatar person={p} />
                <span className="assignee-name">{p.firstName} {p.lastName}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {access ? (
        <>
          <div className="assignee-section-label">
            {q ? 'Suchergebnisse' : `Zugriff auf dieses Board (${access.length})`}
          </div>
          <div className="assignee-list">
            {accessMatches.length === 0 ? (
              <div className="assignee-empty">
                {q ? 'Niemand mit Zugriff auf dieses Board' : 'Keine weiteren Personen'}
              </div>
            ) : (
              accessMatches.map(p => (
                <button key={p.id} className="assignee-row-btn" onClick={() => toggle(p)}>
                  <Avatar person={p} />
                  <span className="assignee-name">{p.firstName} {p.lastName}</span>
                </button>
              ))
            )}
          </div>
        </>
      ) : (
      <>
      <div className="assignee-section-label">
        {query.trim().length < 2 ? 'Suche' : loading ? 'Lädt…' : 'Suchergebnisse'}
      </div>
      <div className="assignee-list">
        {query.trim().length < 2 ? (
          <div className="assignee-empty">Tippe mind. 2 Zeichen…</div>
        ) : !loading && results.length === 0 ? (
          <div className="assignee-empty">Keine Ergebnisse</div>
        ) : (
          results
            .filter(p => !isSelected(p.id))
            .map(p => (
              <button
                key={p.id}
                className="assignee-row-btn"
                onClick={() => toggle(p)}
              >
                <Avatar person={p} />
                <span className="assignee-name">{p.firstName} {p.lastName}</span>
              </button>
            ))
        )}
      </div>
      </>
      )}

    </div>
  );
  return anchorRef ? <Portal>{popover}</Portal> : popover;
}
