import { useEffect, useRef } from 'react';

/*
 * Esc schließt immer nur die oberste offene Ebene (Popover → Dialog → Karte).
 * Jede Ebene meldet sich mit useEscape an; ein einziger globaler Listener ruft
 * nur den zuletzt angemeldeten Handler auf.
 *
 * Steht der Fokus in einem Eingabefeld, verlässt der erste Esc nur das Feld
 * (wie bei Trello); erst der nächste schließt die Ebene.
 */

const stack: { current: () => void }[] = [];

function isEditable(el: EventTarget | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  return (
    el.isContentEditable ||
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT'
  );
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.defaultPrevented || stack.length === 0) return;
  if (isEditable(e.target)) {
    // Feld-eigene Esc-Logik (z. B. Titel zurücksetzen) ist schon gelaufen.
    if (e.target.isConnected) e.target.blur();
    return;
  }
  e.preventDefault();
  stack[stack.length - 1].current();
}

export function useEscape(handler: () => void, enabled = true) {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });

  useEffect(() => {
    if (!enabled) return;
    const entry = { current: () => ref.current() };
    stack.push(entry);
    if (stack.length === 1) document.addEventListener('keydown', onKeyDown);
    return () => {
      const i = stack.indexOf(entry);
      if (i >= 0) stack.splice(i, 1);
      if (stack.length === 0) document.removeEventListener('keydown', onKeyDown);
    };
  }, [enabled]);
}
