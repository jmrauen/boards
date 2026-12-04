import { churchtoolsClient } from './ct';
import type { Assignee, Board, Card, List } from '../types';

interface CtPerson {
  id: number;
  firstName?: string;
  lastName?: string;
  nickname?: string;
  imageUrl?: string | null;
  isArchived?: boolean;
}

/**
 * Search for persons in ChurchTools by free-text. Returns a slim view of the
 * person record suitable for assignment to a card.
 */
export async function searchPersons(
  query: string,
  limit = 10
): Promise<Assignee[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  try {
    const raw = await churchtoolsClient.get<unknown>('/persons', {
      query: trimmed,
      limit,
    });
    const list = Array.isArray(raw)
      ? (raw as CtPerson[])
      : raw && typeof raw === 'object' && 'data' in raw && Array.isArray((raw as { data: unknown }).data)
      ? ((raw as { data: CtPerson[] }).data)
      : [];
    return list
      .filter(p => !p.isArchived)
      .map(p => ({
        id: p.id,
        firstName: p.firstName ?? '',
        lastName: p.lastName ?? '',
        imageUrl: p.imageUrl ?? null,
      }));
  } catch (e) {
    console.warn('[boards] Personen-Suche fehlgeschlagen', e);
    return [];
  }
}

const RECENT_KEY = 'boards-recent-assignees';
const MAX_RECENT = 10;

/** Die zuletzt zugewiesenen Personen, neueste zuerst (nur in diesem Browser). */
export function loadRecentAssignees(): Assignee[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(parsed)
      ? (parsed as Assignee[]).filter(p => p && typeof p.id === 'number').slice(0, MAX_RECENT)
      : [];
  } catch {
    return [];
  }
}

/** Merkt sich eine zugewiesene Person ganz vorne in der Liste. */
export function rememberAssignee(person: Assignee): void {
  try {
    const next = [person, ...loadRecentAssignees().filter(p => p.id !== person.id)].slice(
      0,
      MAX_RECENT
    );
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* quota — ignorieren */
  }
}

/**
 * Personen, die auf einem Board Karten oder Checklistenpunkten zugewiesen
 * sind — die zuletzt zugewiesenen zuerst. Zeitpunkt ist der letzte passende
 * Eintrag im Aktivitätslog der Karte („hat X hinzugefügt“ bzw. Checklisten-
 * Zuweisung), sonst das Anlagedatum der Karte.
 */
export function boardAssignees(
  board: Board,
  lists: Record<string, List>,
  cards: Record<string, Card>,
  limit = 8
): Assignee[] {
  const latest = new Map<number, { person: Assignee; at: string }>();
  const note = (person: Assignee, at: string) => {
    const prev = latest.get(person.id);
    if (!prev || at > prev.at) latest.set(person.id, { person, at });
  };
  for (const listId of board.listOrder) {
    const list = lists[listId];
    if (!list || list.archived) continue;
    for (const cardId of list.cardIds) {
      const card = cards[cardId];
      if (!card || card.archived) continue;
      const people = [
        ...card.assignees,
        ...card.checklists.flatMap(cl => cl.items.map(i => i.assignee).filter((a): a is Assignee => !!a)),
      ];
      for (const person of people) {
        const name = `${person.firstName} ${person.lastName}`.trim();
        const hit = (card.activity ?? [])
          .filter(a => (a.kind === 'assignee' || a.kind === 'checklist') && a.message.includes(name))
          .reduce<string | null>((max, a) => (!max || a.createdAt > max ? a.createdAt : max), null);
        note(person, hit ?? card.createdAt);
      }
    }
  }
  return [...latest.values()]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit)
    .map(e => e.person);
}
