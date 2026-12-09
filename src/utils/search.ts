import type { Card, Label } from '../types';

/** Für die Suche: Groß-/Kleinschreibung und Akzente ignorieren. */
export const normalize = (s: string) =>
  s.toLocaleLowerCase('de').normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Passt die Karte zur Suche? `q` muss bereits mit `normalize` aufbereitet sein.
 * Durchsucht Titel, Beschreibung, Labels, Zuständige, Checklisten und Kommentare.
 * Mehrere Wörter müssen alle vorkommen (in beliebigen Feldern).
 */
export function cardMatches(card: Card, q: string, boardLabels: Label[]): boolean {
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const parts: string[] = [card.title, card.description];
  for (const id of card.labelIds) {
    const label = boardLabels.find(l => l.id === id);
    if (label?.name) parts.push(label.name);
  }
  for (const a of card.assignees) parts.push(`${a.firstName} ${a.lastName}`);
  for (const cl of card.checklists) {
    parts.push(cl.title);
    for (const item of cl.items) parts.push(item.text);
  }
  for (const c of card.comments ?? []) parts.push(c.body);
  const text = normalize(parts.join('\n'));
  return words.every(w => text.includes(w));
}
