import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';

/**
 * Rendert Overlays (Dialoge, Schnellbearbeitung) direkt in <body>.
 *
 * In ChurchTools — vor allem im Webview der App — steckt Boards in Containern,
 * die eine eigene Stapel-Ebene bzw. einen eigenen Scrollbereich bilden. Dort
 * kommt kein z-index heraus und `position: fixed` bezieht sich nicht mehr auf
 * den Bildschirm: Die Kopfzeile von ChurchTools lag über dem Karten-Dialog.
 *
 * Der Wrapper trägt die Klasse `boards-app`, damit die auf `.boards-app` begrenzten
 * Styles (siehe vite.config.ts) auch im Portal greifen.
 */
export function Portal({ children }: { children: ReactNode }) {
  return createPortal(<div className="boards-app boards-portal">{children}</div>, document.body);
}
