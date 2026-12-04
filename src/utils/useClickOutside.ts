import { useEffect, useRef, type RefObject } from 'react';

/**
 * Ruft `onOutside` auf, sobald außerhalb von `ref` geklickt oder getippt wird.
 * Gedacht für kleine Menüs/Popover; nur aktiv, solange `enabled` gilt.
 */
export function useClickOutside(
  ref: RefObject<HTMLElement | null>,
  onOutside: () => void,
  enabled = true
) {
  const handler = useRef(onOutside);
  useEffect(() => {
    handler.current = onOutside;
  });

  useEffect(() => {
    if (!enabled) return;
    const onDown = (e: PointerEvent) => {
      const el = ref.current;
      if (el && e.target instanceof Node && !el.contains(e.target)) handler.current();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [ref, enabled]);
}
