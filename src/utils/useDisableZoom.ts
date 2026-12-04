import { useEffect } from 'react';

const NO_ZOOM = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no';

/**
 * Verhindert das Zoomen auf dem Handy, solange Boards angezeigt wird.
 *
 * - Viewport-Meta-Tag (gehört ChurchTools) wird auf „kein Zoom“ gesetzt und
 *   beim Verlassen wiederhergestellt. maximum-scale=1 verhindert auch das
 *   automatische Hineinzoomen von iOS beim Antippen von Eingabefeldern.
 * - iOS Safari ignoriert user-scalable=no beim Zwei-Finger-Zoom, deshalb
 *   zusätzlich die Gesten-Ereignisse und Mehrfinger-Bewegungen abfangen.
 * - Doppeltipp-Zoom verhindert `touch-action: manipulation` (mobile.css).
 */
export function useDisableZoom() {
  useEffect(() => {
    let meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const created = !meta;
    const previous = meta?.getAttribute('content') ?? null;
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'viewport';
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', NO_ZOOM);

    const prevent = (e: Event) => e.preventDefault();
    const preventPinch = (e: TouchEvent) => {
      if (e.touches.length > 1) e.preventDefault();
    };
    // gesture*-Ereignisse gibt es nur in Safari
    document.addEventListener('gesturestart', prevent, { passive: false });
    document.addEventListener('gesturechange', prevent, { passive: false });
    document.addEventListener('touchmove', preventPinch, { passive: false });

    return () => {
      document.removeEventListener('gesturestart', prevent);
      document.removeEventListener('gesturechange', prevent);
      document.removeEventListener('touchmove', preventPinch);
      if (created) meta!.remove();
      else if (previous !== null) meta!.setAttribute('content', previous);
    };
  }, []);
}
