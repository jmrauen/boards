import { createContext, useContext } from 'react';
import type { AppState, Assignee } from '../types';

/**
 * Personen werden an Karten, Checklisten und Kommentaren als Kopie gespeichert,
 * mit dem Bild-Link vom Zeitpunkt der Zuweisung. Der kann fehlen oder nicht
 * laden. Deshalb sammeln wir alle bekannten Bild-Links je Person: zuerst die
 * aus der eigenen Anmeldung (/whoami: Verlauf, Kommentare), die zuverlässig
 * laden, danach die aus der Personensuche (Zuweisungen, Erwähnungen).
 */
export function collectPersonImages(
  state: AppState,
  extra: { id: number; imageUrl?: string | null }[] = []
): Map<number, string[]> {
  const images = new Map<number, string[]>();
  const note = (id: number | null | undefined, url: string | null | undefined) => {
    if (id == null || !url) return;
    const list = images.get(id);
    if (!list) images.set(id, [url]);
    else if (!list.includes(url)) list.push(url);
  };

  const cards = Object.values(state.cards);
  for (const p of extra) note(p.id, p.imageUrl);
  for (const card of cards) {
    for (const a of card.activity ?? []) note(a.actorId, a.actorImageUrl);
    for (const c of card.comments ?? []) note(c.authorId, c.authorImageUrl);
  }
  for (const card of cards) {
    for (const a of card.assignees) note(a.id, a.imageUrl);
    for (const cl of card.checklists) {
      for (const item of cl.items) note(item.assignee?.id, item.assignee?.imageUrl);
    }
    for (const c of card.comments ?? []) {
      for (const p of c.mentions ?? []) note(p.id, p.imageUrl);
    }
  }
  return images;
}

export const PersonImagesContext = createContext<Map<number, string[]>>(new Map());

/**
 * Alle Bild-Links einer Person in der Reihenfolge, in der sie probiert werden:
 * die gesammelten (zuverlässigeren) zuerst, zuletzt der eigene.
 */
export function usePersonImages(
  person: Pick<Assignee, 'imageUrl'> & { id?: number | null }
): string[] {
  const images = useContext(PersonImagesContext);
  const known = person.id != null ? images.get(person.id) ?? [] : [];
  const own = person.imageUrl;
  return own && !known.includes(own) ? [...known, own] : known;
}
