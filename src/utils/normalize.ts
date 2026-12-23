import type { AppState, Board, Card, Label, List } from '../types';

/** A card stored under an older schema — every field is optional. */
export interface LegacyCard extends Omit<Partial<Card>, 'checklists' | 'labelIds'> {
  // V1 schema: single checklist as inline array.
  checklist?: { id: string; text: string; completed: boolean }[];
  // V2 schema: full checklist objects.
  checklists?: Card['checklists'];
  // V1/V2 schema: full label copies on each card.
  labels?: Label[];
  // V3 schema (current): just ids.
  labelIds?: string[];
}

export const emptyState = (): AppState => ({ boards: {}, lists: {}, cards: {} });

export function normalizeCard(c: LegacyCard, id: string): Card {
  return {
    id: c.id ?? id,
    title: c.title ?? '',
    description: c.description ?? '',
    // Promote legacy `labels: Label[]` → `labelIds: string[]`.
    labelIds: c.labelIds ?? (Array.isArray(c.labels) ? c.labels.map(l => l.id) : []),
    // Promote legacy `checklist` → `checklists`
    checklists:
      c.checklists ??
      (c.checklist && c.checklist.length > 0
        ? [{ id: 'cl-' + id, title: 'Checkliste', items: c.checklist }]
        : []),
    dueDate: c.dueDate ?? null,
    recurrence: c.recurrence ?? null,
    assignees: c.assignees ?? [],
    archived: c.archived ?? false,
    completed: c.completed ?? false,
    createdAt: c.createdAt ?? new Date().toISOString(),
    comments: c.comments ?? [],
    activity: c.activity ?? [],
    attachments: c.attachments ?? [],
  };
}

export function normalizeBoard(b: Partial<Board> & { id: string; title: string }): Board {
  return {
    id: b.id,
    title: b.title,
    background: b.background ?? '#0079bf',
    listOrder: Array.isArray(b.listOrder) ? b.listOrder : [],
    starred: !!b.starred,
    createdAt: b.createdAt ?? new Date().toISOString(),
    labels: Array.isArray(b.labels) ? b.labels : [],
    backgroundImage: b.backgroundImage ?? null,
    backgroundPosition: b.backgroundPosition ?? null,
    completedListId: b.completedListId ?? null,
    wikiCategoryId: b.wikiCategoryId ?? null,
    groupId: b.groupId ?? null,
    groupName: b.groupName ?? null,
    showCardCovers: b.showCardCovers ?? true,
    checklistTemplates: Array.isArray(b.checklistTemplates) ? b.checklistTemplates : [],
    accessPersons: Array.isArray(b.accessPersons) ? b.accessPersons : null,
  };
}

/**
 * Der Teil des States, der in ChurchTools gespeichert wird, in einheitlicher
 * Form: nur Listen, die in einem Board stehen, und nur Karten, die in einer
 * solchen Liste stehen (jede genau einmal). Archivierte fallen damit heraus.
 */
export function snapshot(state: AppState): AppState {
  const boards: Record<string, Board> = {};
  const lists: Record<string, List> = {};
  const cards: Record<string, Card> = {};
  for (const raw of Object.values(state.boards)) {
    const board = normalizeBoard(raw);
    board.listOrder = board.listOrder.filter(id => state.lists[id]);
    boards[board.id] = board;
    for (const listId of board.listOrder) {
      const cardIds: string[] = [];
      for (const cardId of state.lists[listId].cardIds) {
        if (!state.cards[cardId] || cards[cardId]) continue;
        cards[cardId] = normalizeCard(state.cards[cardId], cardId);
        cardIds.push(cardId);
      }
      lists[listId] = { ...state.lists[listId], cardIds };
    }
  }
  return { boards, lists, cards };
}
