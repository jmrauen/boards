import { useEffect } from 'react';

/** iOS-Standard für -apple-system-body bei Textgröße „Standard“. */
const IOS_DEFAULT_BODY_PX = 17;
const MIN_SCALE = 0.85;
const MAX_SCALE = 2;

/**
 * Übernimmt die Textgröße des iPhones/iPads (Einstellungen → Anzeige &
 * Helligkeit → Textgröße, inkl. Bedienungshilfen) in Boards.
 *
 * Die Systemschrift `-apple-system-body` folgt in Safari und in WebViews der
 * iOS-Einstellung. Ihre Größe im Verhältnis zum Standard (17px) ergibt den
 * Faktor --boards-font-scale, mit dem beim Build alle px-Schriftgrößen
 * multipliziert werden (Plugin boards-font-scale in vite.config.ts).
 *
 * Android braucht das nicht: Chrome und die meisten WebViews skalieren
 * Schrift dort bereits selbst nach der Systemeinstellung.
 */
export function useSystemFontScale() {
  useEffect(() => {
    if (!isAppleTouchDevice() || !CSS.supports('font', '-apple-system-body')) return;
    const root = document.documentElement;

    const update = () => {
      const probe = document.createElement('span');
      probe.style.cssText = 'font: -apple-system-body; position: absolute; visibility: hidden;';
      probe.textContent = 'x';
      document.body.appendChild(probe);
      const px = parseFloat(getComputedStyle(probe).fontSize);
      probe.remove();
      if (!px) return;
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, px / IOS_DEFAULT_BODY_PX));
      root.style.setProperty('--boards-font-scale', scale.toFixed(3));
    };

    update();
    // Nach Änderung der Textgröße in den Einstellungen und Rückkehr zur App
    const onVisible = () => document.visibilityState === 'visible' && update();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', update);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', update);
      root.style.removeProperty('--boards-font-scale');
    };
  }, []);
}

function isAppleTouchDevice(): boolean {
  const ua = navigator.userAgent;
  // iPadOS meldet sich als „Macintosh“, hat aber Touch
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}
