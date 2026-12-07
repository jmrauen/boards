/*
 * Flug-Animation für Karten, die durch das Abhaken automatisch in eine andere
 * Liste wandern (Board-Einstellung „Abgehakte Karten verschieben nach …“).
 *
 * Ablauf:
 *   1. prepareCardFlight() legt vor dem Verschieben eine Kopie der Karte
 *      (fixiert, in <body>) genau über die alte Position.
 *   2. Nach dem Verschieben meldet sich die neue Karte per landCardFlight().
 *      Sie bleibt unsichtbar, während die Kopie zu ihr fliegt; danach
 *      verschwindet die Kopie und die echte Karte erscheint.
 *
 * Eine Kopie statt der Karte selbst, weil die Listen eigene Scrollbereiche
 * sind (overflow) und eine verschobene Karte dort abgeschnitten würde.
 */

/** Pause nach dem Abhaken, damit der grüne Haken sichtbar ist. */
export const FLIGHT_DELAY_MS = 380;
const FLIGHT_MS = 520;
/** Landet die Karte nicht (Ziel nicht sichtbar), Kopie nach dieser Zeit ausblenden. */
const LAND_TIMEOUT_MS = 600;

interface Flight {
  ghost: HTMLElement;
  from: DOMRect;
  timeout: number;
}

const flights = new Map<string, Flight>();

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function findCardElement(cardId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `.card-item[data-rbd-draggable-id="${CSS.escape(cardId)}"]`
  );
}

function removeGhost(cardId: string, fade: boolean) {
  const f = flights.get(cardId);
  if (!f) return;
  flights.delete(cardId);
  window.clearTimeout(f.timeout);
  if (!fade) {
    f.ghost.remove();
    return;
  }
  const anim = f.ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' });
  anim.onfinish = () => f.ghost.remove();
}

/** Vor dem Verschieben aufrufen: Kopie der Karte über die alte Position legen. */
export function prepareCardFlight(cardId: string): void {
  if (prefersReducedMotion()) return;
  removeGhost(cardId, false);
  const el = findCardElement(cardId);
  if (!el) return;
  const from = el.getBoundingClientRect();
  // Nicht sichtbar (z. B. weggescrollt) → kein Flug
  if (from.width === 0 || from.bottom < 0 || from.top > window.innerHeight) return;

  // Wrapper mit .boards-app, damit die darauf begrenzten Styles greifen
  const ghost = document.createElement('div');
  ghost.className = 'boards-app card-flight-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${from.left}px`,
    top: `${from.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
    margin: '0',
    zIndex: '1030', // über dem Board, unter Dialogen und der ChurchTools-Navigation
    pointerEvents: 'none',
    background: 'transparent',
    transformOrigin: '0 0', // translate bezieht sich auf die linke obere Ecke
  });
  const clone = el.cloneNode(true) as HTMLElement;
  clone.removeAttribute('data-rbd-draggable-id');
  clone.removeAttribute('data-rbd-drag-handle-draggable-id');
  clone.style.cssText = 'margin:0;width:100%;height:100%;box-sizing:border-box;transform:none;';
  clone.querySelector('.card-insert')?.remove();
  ghost.appendChild(clone);
  document.body.appendChild(ghost);

  const timeout = window.setTimeout(() => removeGhost(cardId, true), LAND_TIMEOUT_MS);
  flights.set(cardId, { ghost, from, timeout });
}

/** Von der Karte nach dem Einhängen aufrufen: Flug zur neuen Position starten. */
export function landCardFlight(cardId: string, el: HTMLElement): void {
  const f = flights.get(cardId);
  if (!f) return;
  window.clearTimeout(f.timeout);
  flights.delete(cardId);

  const to = el.getBoundingClientRect();
  if (to.width === 0) {
    f.ghost.remove();
    return;
  }
  // Ziel weit außerhalb des Fensters: dorthin scrollen wäre unruhig — einfach ausblenden
  const offscreen =
    to.right < 0 || to.left > window.innerWidth || to.bottom < 0 || to.top > window.innerHeight;
  if (offscreen) {
    const fade = f.ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' });
    fade.onfinish = () => f.ghost.remove();
    return;
  }

  const dx = to.left - f.from.left;
  const dy = to.top - f.from.top;
  const sx = to.width / f.from.width;
  const sy = to.height / f.from.height;
  const lift = 'scale(1.04) rotate(-2deg)';

  el.style.visibility = 'hidden';
  const anim = f.ghost.animate(
    [
      { transform: 'translate(0, 0)', boxShadow: '0 1px 2px rgba(9,30,66,.2)', offset: 0 },
      {
        transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 24}px) ${lift}`,
        boxShadow: '0 12px 24px rgba(9,30,66,.3)',
        offset: 0.5,
      },
      {
        transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`,
        boxShadow: '0 1px 2px rgba(9,30,66,.2)',
        offset: 1,
      },
    ],
    { duration: FLIGHT_MS, easing: 'cubic-bezier(0.45, 0, 0.25, 1)', fill: 'forwards' }
  );
  // Schatten liegt auf der Kopie der Karte selbst — Wrapper rund machen
  f.ghost.style.borderRadius = '8px';
  const finish = () => {
    el.style.visibility = '';
    f.ghost.remove();
  };
  anim.onfinish = finish;
  anim.oncancel = finish;
}
