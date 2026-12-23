import type { AppState, Board, Card, CardActivity, Checklist, ChecklistItem, List } from '../types';

/*
 * Drei-Wege-Merge
 * ───────────────
 * `base` ist der letzte gemeinsame Stand, `local` der eigene, `remote` der aus
 * ChurchTools. Übernommen wird, was sich gegenüber `base` geändert hat. Regeln:
 *   - Haben beide dasselbe Feld geändert, gewinnt `local` (wer zuletzt speichert).
 *   - Ohne gemeinsamen Stand gewinnt der Inhalt von `remote`.
 *   - Bearbeiten schlägt Löschen: Lieber taucht etwas wieder auf, als dass
 *     eine Änderung verloren geht. Ausnahme: ganze Boards.
 */

type Id = string | number;

/** Eine Karte darf in ChurchTools max. 10.000 Zeichen haben — Puffer für das Log lassen. */
const MAX_CARD_JSON = 8500;
const MAX_ACTIVITY = 60;

/** Wirft die ältesten Einträge (außer „erstellt“) weg, bis die Karte ins Größenlimit passt. */
export function trimActivity(card: Card, activity: CardActivity[]): CardActivity[] {
  const log = [...activity];
  const size = () => JSON.stringify({ ...card, activity: log }).length;
  while (log.length > 1 && (log.length > MAX_ACTIVITY || size() > MAX_CARD_JSON)) {
    const idx = log.findIndex(a => a.kind !== 'created');
    if (idx === -1 || idx === log.length - 1) break;
    log.splice(idx, 1);
  }
  return log;
}

/** Inhaltlicher Vergleich; ein fehlendes Feld gilt wie `undefined`. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => deepEqual(v, b[i]))
    );
  }
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every(k => deepEqual(x[k], y[k]));
}

/** Führt zwei Objekte Feld für Feld zusammen. */
function mergeFields<T extends object>(base: T | undefined, local: T, remote: T): T {
  if (deepEqual(local, remote)) return local;
  if (!base || deepEqual(local, base)) return remote;
  if (deepEqual(remote, base)) return local;
  const out: Partial<T> = {};
  for (const key of new Set([...Object.keys(remote), ...Object.keys(local)]) as Set<keyof T & string>) {
    const value = deepEqual(local[key], base[key]) ? remote[key] : local[key];
    if (value !== undefined) out[key] = value;
  }
  return out as T;
}

/** Wie `mergeFields`, aber eine Seite kann das Objekt neu angelegt oder gelöscht haben. */
function mergeOptional<T extends object>(
  base: T | undefined,
  local: T | undefined,
  remote: T | undefined,
  merge: (base: T | undefined, local: T, remote: T) => T = mergeFields
): T | undefined {
  if (local && remote) return merge(base, local, remote);
  const only = local ?? remote;
  return only && base && deepEqual(only, base) ? undefined : only;
}

/**
 * Bringt genau die `members` in eine Reihenfolge. Hat `local` umsortiert, gilt
 * dessen Reihenfolge, sonst die von `remote`; was dort fehlt, kommt hinter
 * seinen Vorgänger aus der anderen Liste.
 */
export function mergeOrder<T extends Id>(base: T[], local: T[], remote: T[], members: Set<T>): T[] {
  const inBase = new Set(base);
  const inLocal = new Set(local);
  const reordered = !deepEqual(
    local.filter(id => inBase.has(id)),
    base.filter(id => inLocal.has(id))
  );
  const [first, second] = reordered ? [local, remote] : [remote, local];
  const out = first.filter(id => members.has(id));
  second.forEach((id, i) => {
    if (!members.has(id) || out.includes(id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const pos = out.indexOf(second[j]);
      if (pos < 0) continue;
      at = pos + 1;
      break;
    }
    out.splice(at, 0, id);
  });
  return out;
}

const byId = <T extends { id: Id }>(items: T[]) => new Map(items.map(i => [i.id, i]));
const idsOf = <I extends Id>(items: { id: I }[]): I[] => items.map(i => i.id);

/** Führt Aufzählungen über die ID der Einträge zusammen (Kommentare, Labels, Personen …). */
function mergeById<T extends { id: Id }>(base: T[] = [], local: T[] = [], remote: T[] = []): T[] {
  if (deepEqual(local, remote) || deepEqual(remote, base)) return local;
  if (deepEqual(local, base)) return remote;
  const [b, l, r] = [byId(base), byId(local), byId(remote)];
  const merged = new Map<Id, T>();
  for (const id of new Set([...r.keys(), ...l.keys()])) {
    const item = mergeOptional(b.get(id), l.get(id), r.get(id));
    if (item) merged.set(id, item);
  }
  return mergeOrder(idsOf(base), idsOf(local), idsOf(remote), new Set(merged.keys())).map(id => merged.get(id)!);
}

function mergeByTime<T extends { id: Id; createdAt: string }>(base?: T[], local?: T[], remote?: T[]): T[] {
  const merged = mergeById(base, local, remote);
  // Unverändert übernommene Listen nicht umsortieren.
  if (merged === local || merged === remote) return merged;
  return [...merged].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

function mergeIdSet(base: string[], local: string[], remote: string[]): string[] {
  const wrap = (ids: string[]) => ids.map(id => ({ id }));
  return idsOf(mergeById(wrap(base), wrap(local), wrap(remote)));
}

// ─── Einträge in Behältern (Karten in Listen, Elemente in Checklisten) ─────

type Containers = Map<string, string[]>;

function locate(containers: Containers): Map<string, string> {
  const at = new Map<string, string>();
  for (const [containerId, ids] of containers) for (const id of ids) at.set(id, containerId);
  return at;
}

/**
 * Verteilt die `children` auf ihre Behälter — jedes landet in genau einem, auch
 * wenn eine Seite es verschoben und die andere es bearbeitet hat.
 */
function mergeContainers(
  base: Containers,
  local: Containers,
  remote: Containers,
  children: Iterable<string>,
  isValid: (containerId: string) => boolean = () => true
): Containers {
  const [b, l, r] = [locate(base), locate(local), locate(remote)];
  const members = new Map<string, Set<string>>();
  for (const id of children) {
    // Fehlt der gemeinsame Stand, ist ein eigenes Verschieben noch nicht gespeichert.
    const movedLocally = l.has(id) && l.get(id) !== b.get(id);
    const options = movedLocally ? [l.get(id), r.get(id)] : [r.get(id), l.get(id)];
    const target = options.find(c => c !== undefined && isValid(c));
    if (target === undefined) continue;
    members.set(target, (members.get(target) ?? new Set()).add(id));
  }
  return new Map(
    [...members].map(([c, ids]) => [
      c,
      mergeOrder(base.get(c) ?? [], local.get(c) ?? [], remote.get(c) ?? [], ids),
    ])
  );
}

// ─── Karten ────────────────────────────────────────────────────────────────

function mergeChecklists(base: Checklist[], local: Checklist[], remote: Checklist[]): Checklist[] {
  if (deepEqual(local, remote) || deepEqual(remote, base)) return local;
  if (deepEqual(local, base)) return remote;

  const sides = [base, local, remote];
  const [bi, li, ri] = sides.map(cls => byId(cls.flatMap(cl => cl.items)));
  const items = new Map<string, ChecklistItem>();
  for (const id of new Set([...ri.keys(), ...li.keys()]) as Set<string>) {
    const item = mergeOptional(bi.get(id), li.get(id), ri.get(id));
    if (item) items.set(id, item);
  }
  const [bc, lc, rc] = sides.map((cls): Containers => new Map(cls.map(cl => [cl.id, idsOf(cl.items)])));
  const placed = mergeContainers(bc, lc, rc, items.keys());

  const [bh, lh, rh] = sides.map(cls => byId(cls.map(cl => ({ id: cl.id, title: cl.title }))));
  const merged = new Map<string, Checklist>();
  for (const id of new Set([...rh.keys(), ...lh.keys()]) as Set<string>) {
    const head =
      mergeOptional(bh.get(id), lh.get(id), rh.get(id)) ??
      // Gelöscht, enthält aber noch etwas, das die andere Seite geändert hat.
      (placed.has(id) ? (lh.get(id) ?? rh.get(id)) : undefined);
    if (head) merged.set(id, { ...head, items: (placed.get(id) ?? []).map(i => items.get(i)!) });
  }
  return mergeOrder(idsOf(base), idsOf(local), idsOf(remote), new Set(merged.keys())).map(id => merged.get(id)!);
}

export function mergeCard(base: Card | undefined, local: Card, remote: Card): Card {
  if (deepEqual(local, remote)) return local;
  if (!base || deepEqual(local, base)) return remote;
  if (deepEqual(remote, base)) return local;
  const merged: Card = {
    ...mergeFields(base, local, remote),
    labelIds: mergeIdSet(base.labelIds, local.labelIds, remote.labelIds),
    assignees: mergeById(base.assignees, local.assignees, remote.assignees),
    checklists: mergeChecklists(base.checklists, local.checklists, remote.checklists),
    comments: mergeByTime(base.comments, local.comments, remote.comments),
    attachments: mergeById(base.attachments, local.attachments, remote.attachments),
  };
  merged.activity = trimActivity(merged, mergeByTime(base.activity, local.activity, remote.activity));
  return merged;
}

// ─── Gesamter State ────────────────────────────────────────────────────────

const listBoards = (s: AppState): Map<string, string> =>
  locate(new Map(Object.values(s.boards).map(b => [b.id, b.listOrder])));

const listCards = (s: AppState): Containers =>
  new Map(Object.values(s.lists).map(l => [l.id, l.cardIds]));

const listHead = (list: List | undefined): List | undefined => list && { ...list, cardIds: [] };

/** Führt drei Stände zusammen. Alle müssen aus `snapshot()` stammen. */
export function mergeStates(base: AppState, local: AppState, remote: AppState): AppState {
  const out: AppState = { boards: {}, lists: {}, cards: {} };

  // Boards: Löschen gewinnt immer.
  const boardIds = [...new Set([...Object.keys(remote.boards), ...Object.keys(local.boards)])].filter(
    id => (local.boards[id] && remote.boards[id]) || !base.boards[id]
  );
  const live = new Set(boardIds);
  const localBoards = listBoards(local);
  const remoteBoards = listBoards(remote);
  const boardOfList = (listId: string) => remoteBoards.get(listId) ?? localBoards.get(listId);

  // Karten und ihre Listen
  const cards = new Map<string, Card>();
  for (const id of new Set([...Object.keys(remote.cards), ...Object.keys(local.cards)])) {
    const card = mergeOptional(base.cards[id], local.cards[id], remote.cards[id], mergeCard);
    if (card) cards.set(id, card);
  }
  const placed = mergeContainers(listCards(base), listCards(local), listCards(remote), cards.keys(), listId =>
    live.has(boardOfList(listId) ?? '')
  );

  const listsOfBoard = new Map<string, Set<string>>();
  for (const id of new Set([...Object.keys(remote.lists), ...Object.keys(local.lists)])) {
    const boardId = boardOfList(id);
    if (!boardId || !live.has(boardId)) continue;
    const head =
      mergeOptional(listHead(base.lists[id]), listHead(local.lists[id]), listHead(remote.lists[id])) ??
      // Gelöscht, enthält aber noch eine Karte, die die andere Seite geändert hat.
      (placed.has(id) ? (local.lists[id] ?? remote.lists[id]) : undefined);
    if (!head) continue;
    out.lists[id] = { ...head, cardIds: placed.get(id) ?? [] };
    listsOfBoard.set(boardId, (listsOfBoard.get(boardId) ?? new Set()).add(id));
  }

  for (const id of boardIds) {
    const [b, l, r] = [base.boards[id], local.boards[id], remote.boards[id]] as (Board | undefined)[];
    const fields = l && r ? mergeFields(b, l, r) : (l ?? r)!;
    out.boards[id] = {
      ...fields,
      ...(l && r
        ? {
            labels: mergeById(b?.labels, l.labels, r.labels),
            checklistTemplates: mergeById(b?.checklistTemplates, l.checklistTemplates, r.checklistTemplates),
          }
        : {}),
      listOrder: mergeOrder(b?.listOrder ?? [], l?.listOrder ?? [], r?.listOrder ?? [], listsOfBoard.get(id) ?? new Set()),
    };
  }

  // Labels gehören zum Board: beim Boardwechsel gelten die der verschiebenden
  // Seite, und gelöschte Labels verschwinden auch von der Karte.
  const localLists = locate(listCards(local));
  const remoteLists = locate(listCards(remote));
  for (const [listId, cardIds] of placed) {
    const boardId = boardOfList(listId)!;
    const kept = new Set(out.boards[boardId].labels.map(l => l.id));
    const dropped = new Set((base.boards[boardId]?.labels ?? []).map(l => l.id).filter(id => !kept.has(id)));
    for (const cardId of cardIds) {
      let card = cards.get(cardId)!;
      const localBoard = localBoards.get(localLists.get(cardId) ?? '');
      const remoteBoard = remoteBoards.get(remoteLists.get(cardId) ?? '');
      if (localBoard && remoteBoard && localBoard !== remoteBoard) {
        const side = localBoard === boardId ? local : remote;
        card = { ...card, labelIds: side.cards[cardId].labelIds };
      }
      if (card.labelIds.some(id => dropped.has(id))) {
        card = { ...card, labelIds: card.labelIds.filter(id => !dropped.has(id)) };
      }
      out.cards[cardId] = card;
    }
  }
  return out;
}
