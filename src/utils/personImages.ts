import { createContext, useContext } from 'react';
import type { AppState, Assignee } from '../types';

/**
 * Personen werden an Karten, Checklisten und Kommentaren als Kopie gespeichert,
 * mit dem Bild-Link vom Zeitpunkt der Zuweisung. Fehlt der dort, soll trotzdem
 * das Bild erscheinen, das von derselben Person irgendwo anders bekannt ist.
 */
export function collectPersonImages(
  state: AppState,
  extra: { id: number; imageUrl?: string | null }[] = []
): Map<number, string> {
  const images = new Map<number, string>();
  const note = (id: number | null | undefined, url: string | null | undefined) => {
    if (id == null || !url || images.has(id)) return;
    images.set(id, url);
  };

  for (const p of extra) note(p.id, p.imageUrl);
  for (const card of Object.values(state.cards)) {
    for (const a of card.assignees) note(a.id, a.imageUrl);
    for (const cl of card.checklists) {
      for (const item of cl.items) note(item.assignee?.id, item.assignee?.imageUrl);
    }
    for (const c of card.comments ?? []) {
      note(c.authorId, c.authorImageUrl);
      for (const p of c.mentions ?? []) note(p.id, p.imageUrl);
    }
    for (const a of card.activity ?? []) note(a.actorId, a.actorImageUrl);
  }
  return images;
}

export const PersonImagesContext = createContext<Map<number, string>>(new Map());

/** Bild-Link einer Person: der eigene, sonst der anderswo bekannte. */
export function usePersonImage(
  person: Pick<Assignee, 'imageUrl'> & { id?: number | null }
): string | null {
  const images = useContext(PersonImagesContext);
  return person.imageUrl || (person.id != null ? images.get(person.id) : undefined) || null;
}
