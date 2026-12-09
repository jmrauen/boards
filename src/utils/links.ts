/*
 * Links in Beschreibungen und Kommentaren. Neben Web-Adressen sind auch
 * App-Links erlaubt (z. B. minimail:, outlook:, msteams:). Gesperrt sind nur
 * Protokolle, mit denen sich Code einschleusen lässt.
 */

const BLOCKED_PROTOCOL = /^(javascript|vbscript|data|file):/i;
const SCHEME = /^([a-z][a-z0-9+.-]*):/i;

/** Darf der Link angezeigt und angeklickt werden? */
export function isSafeUrl(url: string): boolean {
  // Steuerzeichen und Leerraum entfernen, wie es Browser beim Auswerten tun
  // eslint-disable-next-line no-control-regex
  return !BLOCKED_PROTOCOL.test(url.replace(/[\u0000- ]/g, ''));
}

/** urlTransform für react-markdown: sichere Links unverändert lassen. */
export const markdownUrlTransform = (url: string): string => (isSafeUrl(url) ? url : '');

/**
 * Web-Adresse (oder relativer Link)? Die öffnen wir in einem neuen Tab.
 * App-Links dagegen ohne neuen Tab, sonst bleibt ein leeres Fenster zurück.
 */
export function isWebUrl(url: string | undefined): boolean {
  if (!url) return false;
  const m = SCHEME.exec(url);
  return !m || /^https?$/i.test(m[1]);
}
