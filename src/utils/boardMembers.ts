import type { AppState, Assignee } from '../types';

export type MemberRole = 'assigned' | 'mentioned' | 'creator';

export interface BoardMember {
  person: Assignee;
  roles: Set<MemberRole>;
  /** Wie oft die Person auf dem Board vorkommt — für die Sortierung. */
  count: number;
}

export const ROLE_LABEL: Record<MemberRole, string> = {
  assigned: 'zugeordnet',
  mentioned: 'erwähnt',
  creator: 'hat Karten erstellt',
};

/** „Vorname Nachname“ aus dem Aktivitätslog in ein Assignee zerlegen. */
function personFromName(id: number, name: string, imageUrl?: string | null): Assignee {
  const parts = name.trim().split(/\s+/);
  const lastName = parts.length > 1 ? parts.pop()! : '';
  return { id, firstName: parts.join(' '), lastName, imageUrl: imageUrl ?? null };
}

/**
 * Alle Personen, die auf einem Board vorkommen: Karten- und Checklisten-
 * Zuordnungen, @-Erwähnungen in Kommentaren und Ersteller von Karten.
 * Leserechte lassen sich ohne Admin-Rechte in ChurchTools nicht abfragen,
 * daher diese Näherung.
 */
export function getBoardMembers(state: AppState, boardId: string): BoardMember[] {
  const board = state.boards[boardId];
  if (!board) return [];
  const members = new Map<number, BoardMember>();

  const add = (person: Assignee, role: MemberRole) => {
    const m = members.get(person.id);
    if (m) {
      m.roles.add(role);
      m.count++;
      // Ein vorhandenes Bild gewinnt gegen keins.
      if (!m.person.imageUrl && person.imageUrl) m.person = { ...m.person, imageUrl: person.imageUrl };
    } else {
      members.set(person.id, { person, roles: new Set([role]), count: 1 });
    }
  };

  for (const listId of board.listOrder) {
    for (const cardId of state.lists[listId]?.cardIds ?? []) {
      const card = state.cards[cardId];
      if (!card) continue;
      for (const a of card.assignees) add(a, 'assigned');
      for (const cl of card.checklists) {
        for (const item of cl.items) if (item.assignee) add(item.assignee, 'assigned');
      }
      for (const c of card.comments ?? []) {
        for (const p of c.mentions ?? []) add(p, 'mentioned');
      }
      const created = card.activity?.find(a => a.kind === 'created');
      if (created?.actorId != null) {
        add(personFromName(created.actorId, created.actorName, created.actorImageUrl), 'creator');
      }
    }
  }

  return [...members.values()].sort(
    (a, b) =>
      b.count - a.count ||
      `${a.person.firstName} ${a.person.lastName}`.localeCompare(
        `${b.person.firstName} ${b.person.lastName}`,
        'de'
      )
  );
}
