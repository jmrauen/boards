import type { AppState, Board, Card, Label } from '../types';
import { DEFAULT_LABELS } from '../types';
import { loadRemote, saveRemote, pollRemote, markSynced } from './kvStore';

/** A card stored under an older schema — every field is optional. */
interface LegacyCard extends Omit<Partial<Card>, 'checklists' | 'labelIds'> {
  // V1 schema: single checklist as inline array.
  checklist?: { id: string; text: string; completed: boolean }[];
  // V2 schema: full checklist objects.
  checklists?: Card['checklists'];
  // V1/V2 schema: full label copies on each card.
  labels?: Label[];
  // V3 schema (current): just ids.
  labelIds?: string[];
}

interface LegacyBoard extends Partial<Board> {
  labels?: Label[];
}

function migrate(state: AppState): AppState {
  const cards: Record<string, Card> = {};

  // Track per-board the labels we discovered on legacy cards so they can be
  // added to the (board-owned) label list during migration.
  const labelsFoundPerBoard = new Map<string, Map<string, Label>>();

  /** Look up which board owns a given card via the list-graph. */
  const boardIdOfCard = (cardId: string): string | undefined => {
    for (const b of Object.values(state.boards)) {
      for (const lid of b.listOrder ?? []) {
        const list = state.lists[lid];
        if (list?.cardIds?.includes(cardId)) return b.id;
      }
    }
    return undefined;
  };

  for (const [id, raw] of Object.entries(state.cards)) {
    const c = raw as LegacyCard;

    // Promote legacy `checklist` → `checklists`
    const checklists =
      c.checklists ??
      (c.checklist && c.checklist.length > 0
        ? [{ id: 'cl-' + id, title: 'Checkliste', items: c.checklist }]
        : []);

    // Promote legacy `labels: Label[]` → `labelIds: string[]`.
    let labelIds: string[] = c.labelIds ?? [];
    if (!c.labelIds && Array.isArray(c.labels)) {
      labelIds = c.labels.map(l => l.id);
      const ownerBoardId = boardIdOfCard(id);
      if (ownerBoardId) {
        const bucket = labelsFoundPerBoard.get(ownerBoardId) ?? new Map<string, Label>();
        for (const l of c.labels) {
          if (!bucket.has(l.id)) bucket.set(l.id, l);
        }
        labelsFoundPerBoard.set(ownerBoardId, bucket);
      }
    }

    const migratedCard: Card = {
      id: c.id ?? id,
      title: c.title ?? '',
      description: c.description ?? '',
      labelIds,
      checklists,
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
    cards[id] = migratedCard;
  }

  // Boards: ensure `labels` is present. If the board predates board-owned
  // labels, seed with the unique labels we found on its cards + the default
  // set so users always have something to choose from.
  const boards: Record<string, Board> = {};
  for (const [bid, rawBoard] of Object.entries(state.boards)) {
    const b = rawBoard as LegacyBoard;
    if (Array.isArray(b.labels) && b.labels.length > 0) {
      boards[bid] = { ...(b as Board), labels: b.labels };
      continue;
    }
    const found = labelsFoundPerBoard.get(bid);
    const merged = new Map<string, Label>();
    // Defaults first, then anything else discovered — discovered wins on id
    // collisions because user-customised colors/names take precedence.
    for (const l of DEFAULT_LABELS) merged.set(l.id, l);
    if (found) for (const [id, l] of found) merged.set(id, l);
    boards[bid] = {
      id: b.id ?? bid,
      title: b.title ?? '',
      background: b.background ?? '#0079bf',
      listOrder: b.listOrder ?? [],
      starred: b.starred ?? false,
      createdAt: b.createdAt ?? new Date().toISOString(),
      labels: Array.from(merged.values()),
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

  return { ...state, boards, cards };
}

export async function loadState(): Promise<AppState | null> {
  const raw = await loadRemote();
  return raw ? migrate(raw) : null;
}

export function saveState(state: AppState): void {
  // fire-and-forget; kvStore writes localStorage synchronously as a mirror
  void saveRemote(state);
}

/**
 * Holt Änderungen anderer aus ChurchTools und wendet sie auf `state` an.
 * Liefert `null`, wenn es nichts zu übernehmen gibt.
 */
export async function pollChanges(): Promise<((state: AppState) => AppState) | null> {
  const changes = await pollRemote();
  if (!changes) return null;

  // Geänderte Teile durch dieselbe Normalisierung wie beim Laden schicken.
  const incoming = migrate({
    boards: Object.fromEntries(changes.boards.map(b => [b.board.id, b.board])),
    lists: Object.assign({}, ...changes.boards.map(b => b.lists)),
    cards: Object.fromEntries(changes.cards.map(c => [c.id, c])),
  });

  return state => {
    const boards = { ...state.boards };
    const lists = { ...state.lists };
    const cards = { ...state.cards };

    for (const boardId of changes.removedBoardIds) {
      for (const listId of boards[boardId]?.listOrder ?? []) {
        for (const cardId of lists[listId]?.cardIds ?? []) delete cards[cardId];
        delete lists[listId];
      }
      delete boards[boardId];
    }
    Object.assign(boards, incoming.boards);
    Object.assign(lists, incoming.lists);
    Object.assign(cards, incoming.cards);
    for (const cardId of changes.removedCardIds) delete cards[cardId];

    const next = { ...state, boards, lists, cards };
    markSynced(next, Object.keys(incoming.boards), Object.keys(incoming.cards));
    return next;
  };
}
