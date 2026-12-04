/**
 * Die App hieß früher „Chello“; ihre Einstellungen lagen im Browser unter
 * Schlüsseln mit dem Präfix `chello-`. Einmalig nach `boards-` kopieren,
 * ohne bereits vorhandene neue Werte zu überschreiben. Die alten Schlüssel
 * bleiben stehen.
 */
const OLD_PREFIX = 'chello-';
const NEW_PREFIX = 'boards-';
const DONE_KEY = 'boards-migrated-from-chello';

export function migrateLocalStorage(): void {
  try {
    if (localStorage.getItem(DONE_KEY)) return;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(OLD_PREFIX)) continue;
      const target = NEW_PREFIX + key.slice(OLD_PREFIX.length);
      const value = localStorage.getItem(key);
      if (value !== null && localStorage.getItem(target) === null) {
        localStorage.setItem(target, value);
      }
    }
    localStorage.setItem(DONE_KEY, '1');
  } catch {
    /* kein localStorage verfügbar */
  }
}
