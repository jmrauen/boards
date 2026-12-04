import { useLayoutEffect, type RefObject } from 'react';

/**
 * Macht das Element genau so hoch, dass es vom eigenen oberen Rand bis zur
 * Unterkante des Fensters reicht.
 *
 * Die App sitzt in ChurchTools unter dessen Kopfzeile. Mit `height: 100vh`
 * wäre sie um diese Kopfzeile zu hoch und die ganze Seite würde nach unten
 * scrollen. Bleibt danach noch Überhang (z. B. Innenabstand des
 * ChurchTools-Containers), wird er zusätzlich abgezogen.
 */
export function useFitToViewport(ref: RefObject<HTMLElement | null>, active = true) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !active) return;

    let frame = 0;
    /** Zusätzlicher Überhang unterhalb der App (bleibt gemerkt, sonst pendelt die Höhe). */
    let extra = 0;
    const apply = (h: number) => {
      const px = `${Math.max(200, Math.floor(h))}px`;
      if (el.style.height !== px) el.style.height = px;
    };
    const fit = () => {
      cancelAnimationFrame(frame);
      const viewport = window.visualViewport?.height ?? window.innerHeight;
      // Position relativ zum Dokument, unabhängig davon, wie weit gescrollt ist
      const top = el.getBoundingClientRect().top + window.scrollY;
      apply(viewport - top - extra);

      // Restlichen Überhang des Dokuments ebenfalls abziehen
      frame = requestAnimationFrame(() => {
        const doc = document.scrollingElement ?? document.documentElement;
        const overflow = doc.scrollHeight - doc.clientHeight;
        if (overflow > 0) {
          extra += overflow;
          apply(viewport - top - extra);
        }
        if (window.scrollY > 0) window.scrollTo({ top: 0 });
      });
    };

    fit();
    window.addEventListener('resize', fit);
    window.visualViewport?.addEventListener('resize', fit);
    // Kopfbereich von ChurchTools kann sich nachträglich ändern (Banner usw.)
    const ro = new ResizeObserver(fit);
    if (el.parentElement) ro.observe(el.parentElement);
    ro.observe(document.body);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', fit);
      window.visualViewport?.removeEventListener('resize', fit);
      ro.disconnect();
      el.style.height = '';
    };
  }, [ref, active]);
}
