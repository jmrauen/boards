import type { AppState, Board, Card, Label } from '../types';
import { DEFAULT_LABELS } from '../types';
import { loadRemote, saveRemote, savesSettled, pollRemote, type StateUpdate } from './kvStore';
import { normalizeCard, type LegacyCard } from './normalize';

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

    // Labels aus dem alten Format für das Board merken.
    if (!c.labelIds && Array.isArray(c.labels)) {
      const ownerBoardId = boardIdOfCard(id);
      if (ownerBoardId) {
        const bucket = labelsFoundPerBoard.get(ownerBoardId) ?? new Map<string, Label>();
        for (const l of c.labels) {
          if (!bucket.has(l.id)) bucket.set(l.id, l);
        }
        labelsFoundPerBoard.set(ownerBoardId, bucket);
      }
    }

    cards[id] = normalizeCard(c, id);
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

/** Speichert den State; liefert ein Update, wenn dabei Änderungen anderer dazukamen. */
export async function saveState(state: AppState): Promise<StateUpdate | null> {
  try {
    // kvStore writes localStorage synchronously as a mirror
    return await saveRemote(state);
  } catch (e) {
    console.warn('[boards] Speichern fehlgeschlagen', e);
    return null;
  }
}

/** Holt Änderungen anderer aus ChurchTools; `null`, wenn es nichts zu übernehmen gibt. */
export function pollChanges(): Promise<StateUpdate | null> {
  return pollRemote();
}

/** Holt Änderungen anderer an einem Board, sobald laufende Speicherungen durch sind. */
export async function pollBoard(boardId?: string): Promise<StateUpdate | null> {
  await savesSettled();
  return pollRemote(boardId);
}
