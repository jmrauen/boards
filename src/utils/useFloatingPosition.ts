import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';

const GAP = 6;
const MARGIN = 8;
const MOBILE = '(max-width: 640px)';

/**
 * Feste Position für ein Popover direkt am Auslöser — gedacht für Popover,
 * die per <Portal> in <body> liegen und so nicht vom Dialog abgeschnitten
 * werden. Unter dem Auslöser, wenn Platz ist, sonst darüber; die Höhe wird
 * auf den Bildschirm begrenzt (Inhalt scrollt dann). Auf dem Handy übernimmt
 * mobile.css die Darstellung als Blatt am unteren Rand.
 *
 * Ohne `anchorRef` liefert der Hook `undefined` (normale CSS-Position).
 */
export function useFloatingPosition(
  anchorRef: RefObject<HTMLElement | null> | undefined,
  rootRef: RefObject<HTMLElement | null>
): CSSProperties | undefined {
  const [pos, setPos] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    if (!anchorRef) return;
    const place = () => {
      const anchor = anchorRef.current;
      const el = rootRef.current;
      if (!anchor || !el) return;
      if (window.matchMedia(MOBILE).matches) {
        setPos({});
        return;
      }
      const a = anchor.getBoundingClientRect();
      const width = el.offsetWidth;
      // Natürliche Höhe messen (ohne bisherige Begrenzung)
      const prevMax = el.style.maxHeight;
      el.style.maxHeight = 'none';
      const height = el.scrollHeight;
      el.style.maxHeight = prevMax;

      const spaceBelow = window.innerHeight - a.bottom - GAP - MARGIN;
      const spaceAbove = a.top - GAP - MARGIN;
      let top: number;
      let maxHeight: number | undefined;
      if (height <= spaceBelow) {
        top = a.bottom + GAP;
      } else if (height <= spaceAbove) {
        top = a.top - GAP - height;
      } else if (spaceBelow >= spaceAbove) {
        top = a.bottom + GAP;
        maxHeight = spaceBelow;
      } else {
        top = MARGIN;
        maxHeight = spaceAbove;
      }
      const left = Math.min(Math.max(MARGIN, a.left), window.innerWidth - width - MARGIN);
      setPos({
        position: 'fixed',
        top,
        left,
        right: 'auto',
        bottom: 'auto',
        margin: 0,
        ...(maxHeight !== undefined ? { maxHeight, overflowY: 'auto' } : {}),
      });
    };
    place();
    // Inhalt kann nachladen (Suchergebnisse) → bei Größenänderung neu setzen
    const ro = new ResizeObserver(place);
    if (rootRef.current) ro.observe(rootRef.current);
    // Scrollen im Popover selbst nicht beachten: Das Messen der Höhe setzt
    // sonst seine Scroll-Position zurück, und das Ende bleibt unerreichbar.
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && rootRef.current?.contains(e.target)) return;
      place();
    };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [anchorRef, rootRef]);

  if (!anchorRef) return undefined;
  return pos ?? { position: 'fixed', visibility: 'hidden', top: 0, left: 0 };
}
