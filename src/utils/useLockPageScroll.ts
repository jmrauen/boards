import { useEffect } from 'react';

/**
 * Sperrt das Scrollen der ChurchTools-Seite, solange Boards angezeigt wird.
 * Scrollen findet nur noch in den eigenen Bereichen von Boards statt (Board seitlich,
 * Stapel senkrecht, Startseite, Dialoge).
 *
 * - html/body: overflow hidden und kein Überscrollen (Gummiband-Effekt).
 * - iOS Safari scrollt die Seite trotz overflow: hidden. Deshalb werden
 *   Wischbewegungen abgefangen, die kein Element in Wischrichtung
 *   scrollen könnte — sie würden sonst bei der Seite landen.
 */
export function useLockPageScroll(active = true) {
  useEffect(() => {
    if (!active) return;
    const html = document.documentElement;
    const body = document.body;
    const saved = [html.style.cssText, body.style.cssText];
    for (const el of [html, body]) {
      el.style.overflow = 'hidden';
      el.style.overscrollBehavior = 'none';
    }
    window.scrollTo({ top: 0 });

    let startX = 0;
    let startY = 0;
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
    };
    const onMove = (e: TouchEvent) => {
      if (e.touches.length !== 1 || !e.cancelable) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;
      if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
      const vertical = Math.abs(dy) >= Math.abs(dx);
      if (!canScroll(e.target, vertical, vertical ? dy : dx)) e.preventDefault();
    };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: false });

    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      [html.style.cssText, body.style.cssText] = saved;
    };
  }, [active]);
}

/**
 * Gibt es zwischen dem berührten Element und der Seite ein Element, das in
 * Wischrichtung noch scrollen kann? delta > 0 = Finger nach unten/rechts,
 * also Inhalt nach oben/links scrollen.
 */
function canScroll(target: EventTarget | null, vertical: boolean, delta: number): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body && el !== document.documentElement) {
    const style = getComputedStyle(el);
    const overflow = vertical ? style.overflowY : style.overflowX;
    if (overflow === 'auto' || overflow === 'scroll') {
      if (vertical) {
        const max = el.scrollHeight - el.clientHeight;
        if (max > 1 && (delta > 0 ? el.scrollTop > 0 : el.scrollTop < max - 1)) return true;
      } else {
        const max = el.scrollWidth - el.clientWidth;
        const left = Math.abs(el.scrollLeft); // RTL liefert negative Werte
        if (max > 1 && (delta > 0 ? left > 0 : left < max - 1)) return true;
      }
    }
    // Eingabefelder (Textauswahl, Cursor) nicht stören
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return true;
    el = el.parentElement;
  }
  return false;
}
