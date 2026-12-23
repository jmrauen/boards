import { churchtoolsClient, KEY, isCtReady } from './ct';
import type { AppState, Board, List, Card } from '../types';
import { deepEqual, mergeStates } from './mergeState';
import { emptyState, normalizeBoard, normalizeCard, snapshot, type LegacyCard } from './normalize';

/*
 * Speichermodell in ChurchTools
 * ─────────────────────────────
 * Pro Board eine CustomDataCategory (shorty `boards-c-<id8>`). Darin:
 *   - genau ein Wert `{ t: 'board', board, lists }` mit Board-Metadaten + Listen
 *   - ein Wert `{ t: 'card', card }` pro Karte
 *
 * Hintergrund: ChurchTools begrenzt einen CustomDataValue auf 10.000 Zeichen.
 *
 * Gleichzeitiges Arbeiten: `base` ist der letzte Stand, den dieser Tab mit
 * ChurchTools gemeinsam hatte. Vor dem Schreiben wird ein geändertes Board neu
 * gelesen und mit den eigenen Änderungen zusammengeführt (siehe mergeState.ts).
 */

const STATE_KEY = 'boards-state';
const BOARD_SHORTY_PREFIX = 'boards-c-';
/** Feldlimit von ChurchTools für CustomDataValue.value. */
const MAX_VALUE_LENGTH = 10000;

interface CustomModule {
  id: number;
  shorty: string;
  name?: string;
}
interface CustomDataCategory {
  id: number;
  name: string;
  shorty?: string;
}
interface CustomDataValue {
  id: number;
  value: string;
}

interface BoardValue {
  t: 'board';
  board: Board;
  lists: Record<string, List>;
}
interface CardValue {
  t: 'card';
  card: Card;
}

/** Was ChurchTools für ein Board zuletzt gespeichert hatte (Cache). */
interface RemoteBoard {
  categoryId: number;
  title: string;
  meta: { id: number; json: string; board: Board } | null;
  cards: Map<string, RemoteCard>;
  /** Werte gelöschter Karten, die sich noch nicht entfernen ließen. */
  pendingDeletes: Set<number>;
}
interface RemoteCard {
  id: number;
  json: string;
  card: Card;
}

/** Übernimmt fremde Änderungen in den aktuellen State. */
export type StateUpdate = (state: AppState) => AppState;

let cachedModuleId: number | null = null;
let moduleMissing = false;

const inflightCategoryLookups = new Map<string, Promise<number | null>>();
const remoteBoards = new Map<string, RemoteBoard>();

/** Letzter gemeinsamer Stand mit ChurchTools. */
let base: AppState = emptyState();
/**
 * Zählt die herausgegebenen StateUpdates. Ein State mit kleinerer `syncRev`
 * kennt `base` noch nicht vollständig und darf nicht gespeichert werden —
 * fremde Änderungen sähen sonst wie eigene Löschungen aus.
 */
let syncRev = 0;

let saveChain: Promise<unknown> = Promise.resolve();
let pollChain: Promise<unknown> = Promise.resolve();
let lastEnqueuedSave: AppState | null = null;
/** Zählt angestoßene Speichervorgänge — der Abgleich verwirft Ergebnisse, wenn sich das ändert. */
let saveGeneration = 0;
let savesInFlight = 0;
let loadPromise: Promise<AppState | null> | null = null;

// ─── Nur-Lese-Boards ───────────────────────────────────────────────────────

/** Boards, für die der User nur Leserechte hat: werden nie geschrieben. */
let readOnlyBoardIds = new Set<string>();
/** In dieser Sitzung angelegte Kategorien (eigene Boards). */
const createdCategoryIds = new Set<number>();

export function setReadOnlyBoards(ids: Iterable<string>): void {
  readOnlyBoardIds = new Set(ids);
}

/** ChurchTools-Kategorie eines Boards (null, solange es nicht gespeichert ist). */
export function boardCategoryId(boardId: string): number | null {
  return remoteBoards.get(boardId)?.categoryId ?? null;
}

export function isCategoryCreatedHere(categoryId: number): boolean {
  return createdCategoryIds.has(categoryId);
}

// ─── Speicherfehler an die Oberfläche melden ───────────────────────────────

type SaveErrorListener = (message: string | null) => void;
const saveErrorListeners = new Set<SaveErrorListener>();
let lastSaveError: string | null = null;

function setSaveError(message: string | null) {
  if (message === lastSaveError) return;
  lastSaveError = message;
  for (const l of saveErrorListeners) l(message);
}

/** Meldet Fehler beim Speichern nach ChurchTools (null = alles gespeichert). */
export function subscribeSaveError(listener: SaveErrorListener): () => void {
  saveErrorListeners.add(listener);
  listener(lastSaveError);
  return () => saveErrorListeners.delete(listener);
}

// ─── Helfer ────────────────────────────────────────────────────────────────

export function isModuleMissing(): boolean {
  return moduleMissing;
}

function asArray<T>(input: unknown): T[] {
  if (Array.isArray(input)) return input as T[];
  if (input && typeof input === 'object' && 'data' in input) {
    const d = (input as { data: unknown }).data;
    if (Array.isArray(d)) return d as T[];
  }
  return [];
}

let modulesPromise: Promise<CustomModule[]> | null = null;
function listModules(): Promise<CustomModule[]> {
  if (!modulesPromise) {
    modulesPromise = churchtoolsClient
      .get<unknown>('/custommodules')
      .then(raw => asArray<CustomModule>(raw));
    modulesPromise.catch(() => {
      modulesPromise = null;
    });
  }
  return modulesPromise;
}

export async function getModule(): Promise<number | null> {
  if (cachedModuleId) return cachedModuleId;
  try {
    const found = (await listModules()).find(m => m.shorty === KEY);
    if (found) {
      cachedModuleId = found.id;
      moduleMissing = false;
      return cachedModuleId;
    }
    if (!moduleMissing) {
      console.warn(
        `[boards] Custom-Module mit Key "${KEY}" wurde in ChurchTools nicht gefunden. ` +
          'Bitte zuerst in CT unter Admin → Apps → Eigene Apps anlegen.'
      );
    }
    moduleMissing = true;
    modulesPromise = null; // beim nächsten Versuch neu fragen
    return null;
  } catch (e) {
    console.warn('[boards] /custommodules nicht erreichbar — falle auf localStorage zurück', e);
    return null;
  }
}

const categoriesPath = (moduleId: number) =>
  `/custommodules/${moduleId}/customdatacategories`;
const valuesPath = (moduleId: number, categoryId: number) =>
  `${categoriesPath(moduleId)}/${categoryId}/customdatavalues`;

export async function listCategories(moduleId: number): Promise<CustomDataCategory[]> {
  return asArray<CustomDataCategory>(
    await churchtoolsClient.get<unknown>(categoriesPath(moduleId))
  );
}

export async function listValues(moduleId: number, categoryId: number): Promise<CustomDataValue[]> {
  return asArray<CustomDataValue>(
    await churchtoolsClient.get<unknown>(valuesPath(moduleId, categoryId))
  );
}

/** ChurchTools' `shorty` field is limited to 50 chars. */
function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

const boardId8 = (boardId: string) => boardId.replace(/-/g, '').slice(0, 8);
const boardCategoryShorty = (boardId: string) =>
  slugify(`${BOARD_SHORTY_PREFIX}${boardId8(boardId)}`);

const CATEGORY_NAME_PREFIX = 'Boards: ';
function boardCategoryDisplayName(title: string): string {
  const room = 50 - CATEGORY_NAME_PREFIX.length;
  const clean = title.length > room ? title.slice(0, room - 1) + '…' : title;
  return `${CATEGORY_NAME_PREFIX}${clean}`;
}

/**
 * CT's custom-data API needs the translated name (`nameTranslated`); the
 * plain `name` is sent alongside for older endpoints. Without it CT falls
 * back to its placeholder ("test").
 */
function buildNamePayload(name: string): Record<string, unknown> {
  const trimmed = name.slice(0, 50);
  return { name: trimmed, nameTranslated: { de: trimmed, en: trimmed } };
}

async function updateCategoryName(moduleId: number, categoryId: number, title: string) {
  await churchtoolsClient.put(
    `${categoriesPath(moduleId)}/${categoryId}`,
    buildNamePayload(boardCategoryDisplayName(title))
  );
}

export async function createCategory(
  moduleId: number,
  name: string,
  shorty: string
): Promise<number | null> {
  const lookupKey = `${moduleId}:${shorty}`;
  const existing = inflightCategoryLookups.get(lookupKey);
  if (existing) return existing;

  const promise = (async (): Promise<number | null> => {
    try {
      // Double-check the category doesn't already exist (StrictMode race).
      const found = (await listCategories(moduleId)).find(c => c.shorty === shorty);
      if (found) return found.id;
      const created = await churchtoolsClient.post<CustomDataCategory>(
        categoriesPath(moduleId),
        { customModuleId: moduleId, shorty, ...buildNamePayload(name) }
      );
      if (created?.id) createdCategoryIds.add(created.id);
      return created.id;
    } catch (e) {
      console.warn('[boards] Category konnte nicht angelegt werden', name, e);
      return null;
    }
  })();

  inflightCategoryLookups.set(lookupKey, promise);
  const id = await promise;
  if (id === null) inflightCategoryLookups.delete(lookupKey);
  return id;
}

/**
 * Schreibt einen Wert. Schlägt ein Update fehl (z. B. weil jemand anderes die
 * Karte inzwischen gelöscht hat), wird der Wert neu angelegt. Doppelte Werte
 * derselben Karte räumt das nächste Laden auf.
 */
export async function writeValue(
  moduleId: number,
  categoryId: number,
  value: string,
  existingId: number | null
): Promise<number> {
  if (existingId) {
    try {
      await churchtoolsClient.put(`${valuesPath(moduleId, categoryId)}/${existingId}`, {
        value,
      });
      return existingId;
    } catch (e) {
      console.warn('[boards] Update fehlgeschlagen, lege Wert neu an', e);
    }
  }
  const created = await churchtoolsClient.post<CustomDataValue>(
    valuesPath(moduleId, categoryId),
    { value }
  );
  return created.id;
}

async function deleteValue(moduleId: number, categoryId: number, valueId: number) {
  await churchtoolsClient.deleteApi(`${valuesPath(moduleId, categoryId)}/${valueId}`);
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

// ─── Laden ─────────────────────────────────────────────────────────────────

export function loadRemote(): Promise<AppState | null> {
  if (loadPromise) return loadPromise;
  loadPromise = doLoadRemote();
  return loadPromise;
}

async function doLoadRemote(): Promise<AppState | null> {
  if (!isCtReady()) return loadLocal();

  const moduleId = await getModule();
  if (!moduleId) return loadLocal();

  let allCategories: CustomDataCategory[];
  try {
    allCategories = await listCategories(moduleId);
  } catch (e) {
    console.warn('[boards] Categories konnten nicht geladen werden', e);
    return loadLocal();
  }

  const reads: ReadBoard[] = [];
  const boardCats = allCategories.filter(c => c.shorty?.startsWith(BOARD_SHORTY_PREFIX));
  await Promise.all(
    boardCats.map(cat =>
      loadBoardCategory(moduleId, cat, reads).catch(e =>
        console.warn(`[boards] Category ${cat.id} konnte nicht geladen werden`, e)
      )
    )
  );

  base = buildRemote(reads, emptyState());
  // Karten im alten Format roh weitergeben, damit migrate() ihre Labels findet.
  const cards: Record<string, Card> = { ...base.cards };
  for (const id of Object.keys(cards)) {
    const legacy = reads.map(r => r.legacyCards.get(id)).find(Boolean);
    if (legacy) cards[id] = legacy as Card;
  }
  return { ...base, cards };
}

interface ReadBoard {
  categoryId: number;
  board: Board;
  lists: Record<string, List>;
  cards: Map<string, RemoteCard>;
  legacyCards: Map<string, LegacyCard>;
  metaId: number;
  metaJson: string;
  duplicates: number[];
}

/** Liest eine Board-Kategorie, ohne den Cache zu verändern. */
async function readBoardCategory(moduleId: number, categoryId: number): Promise<ReadBoard | null> {
  const values = await listValues(moduleId, categoryId);
  const known = [...remoteBoards.values()].find(r => r.categoryId === categoryId);

  let meta: { id: number; json: string; data: BoardValue } | null = null;
  const cards = new Map<string, RemoteCard>();
  const legacyCards = new Map<string, LegacyCard>();
  const duplicates: number[] = [];

  // Aufsteigend nach id → bei Duplikaten gewinnt der neueste Wert.
  for (const v of [...values].sort((a, b) => a.id - b.id)) {
    if (known?.pendingDeletes.has(v.id)) continue;
    const obj = parseJson(v.value) as {
      t?: string;
      board?: Partial<Board>;
      card?: LegacyCard;
    } | null;
    if (obj?.t === 'board' && obj.board?.id && typeof obj.board.title === 'string') {
      if (meta) duplicates.push(meta.id);
      meta = { id: v.id, json: v.value, data: obj as BoardValue };
    } else if (obj?.t === 'card' && obj.card?.id) {
      const cardId = obj.card.id;
      const prev = cards.get(cardId);
      if (prev) duplicates.push(prev.id);
      const seen = known?.cards.get(cardId);
      const card = seen?.json === v.value ? seen.card : normalizeCard(obj.card, cardId);
      cards.set(cardId, { id: v.id, json: v.value, card });
      if (!obj.card.labelIds && obj.card.labels) legacyCards.set(cardId, obj.card);
      else legacyCards.delete(cardId);
    }
    // Unbekannte Werte bleiben unangetastet.
  }
  if (!meta) return null;

  return {
    categoryId,
    board: known?.meta?.json === meta.json ? known.meta.board : normalizeBoard(meta.data.board),
    lists: meta.data.lists ?? {},
    cards,
    legacyCards,
    metaId: meta.id,
    metaJson: meta.json,
    duplicates,
  };
}

function rememberRemote(read: ReadBoard) {
  remoteBoards.set(read.board.id, {
    categoryId: read.categoryId,
    title: read.board.title,
    meta: { id: read.metaId, json: read.metaJson, board: read.board },
    cards: new Map(read.cards),
    pendingDeletes: remoteBoards.get(read.board.id)?.pendingDeletes ?? new Set(),
  });
}

/** Der Stand in ChurchTools: frisch gelesene Boards, für alle anderen gilt `known`. */
function buildRemote(reads: ReadBoard[], known: AppState): AppState {
  const next: AppState = {
    boards: { ...known.boards },
    lists: { ...known.lists },
    cards: { ...known.cards },
  };
  const readById = new Map(reads.map(r => [r.board.id, r]));
  for (const read of reads) {
    next.boards[read.board.id] = read.board;
    Object.assign(next.lists, read.lists);
  }

  const homeBefore = new Map<string, string>();
  for (const board of Object.values(known.boards)) {
    for (const cardId of cardIdsOf(known, board.id)) homeBefore.set(cardId, board.id);
  }

  // Verschiebt gerade jemand eine Karte in ein anderes Board, steht sie kurz in
  // beiden. Dann zählt das neue.
  const home = new Map<string, string>();
  for (const board of Object.values(next.boards)) {
    const read = readById.get(board.id);
    for (const cardId of cardIdsOf(next, board.id)) {
      if (read && !read.cards.has(cardId)) continue;
      if (!home.has(cardId) || home.get(cardId) === homeBefore.get(cardId)) home.set(cardId, board.id);
    }
  }
  for (const board of Object.values(next.boards)) {
    const read = readById.get(board.id);
    for (const listId of board.listOrder) {
      const list = next.lists[listId];
      if (!list) continue;
      const cardIds = list.cardIds.filter(id => home.get(id) === board.id);
      next.lists[listId] = { ...list, cardIds };
      if (read) for (const id of cardIds) next.cards[id] = read.cards.get(id)!.card;
    }
  }

  // Karten, die in keiner Liste stehen (z. B. weil eine Speicherung abgebrochen
  // ist), in die erste Liste hängen statt sie zu verlieren.
  for (const read of reads) {
    const firstList = read.board.listOrder.find(id => next.lists[id] && !next.lists[id].archived);
    if (!firstList) continue;
    for (const [cardId, { card }] of read.cards) {
      if (home.has(cardId) || card.archived) continue;
      home.set(cardId, read.board.id);
      next.cards[cardId] = card;
      next.lists[firstList] = { ...next.lists[firstList], cardIds: [...next.lists[firstList].cardIds, cardId] };
    }
  }
  return snapshot(next);
}

async function loadBoardCategory(
  moduleId: number,
  cat: CustomDataCategory,
  reads: ReadBoard[]
): Promise<void> {
  const read = await readBoardCategory(moduleId, cat.id);
  if (!read) return;
  reads.push(read);
  rememberRemote(read);

  for (const id of read.duplicates) {
    deleteValue(moduleId, cat.id, id).catch(() => undefined);
  }

  const expected = boardCategoryDisplayName(read.board.title);
  if (cat.name !== expected) {
    updateCategoryName(moduleId, cat.id, read.board.title).catch(() => undefined);
  }
}

// ─── Abgleich: Änderungen anderer übernehmen ───────────────────────────────

const saving = () => savesInFlight > 0 || lastEnqueuedSave !== null;

/**
 * Überträgt den Unterschied zwischen `from` und `to` auf den aktuellen State.
 * Was dort inzwischen geändert wurde, bleibt erhalten.
 */
function createUpdate(from: AppState, to: AppState): StateUpdate {
  const rev = ++syncRev;
  return state => {
    const local = snapshot(state);
    const merged = mergeStates(from, local, to);
    // Unveränderte Objekte behalten, damit nicht alles neu gerendert wird.
    const apply = <T>(current: Record<string, T>, before: Record<string, T>, after: Record<string, T>) => {
      const next = { ...current };
      for (const id of Object.keys(before)) if (!after[id]) delete next[id];
      for (const [id, value] of Object.entries(after)) {
        if (!before[id] || !deepEqual(before[id], value)) next[id] = value;
      }
      return next;
    };
    return {
      ...state,
      boards: apply(state.boards, local.boards, merged.boards),
      lists: apply(state.lists, local.lists, merged.lists),
      cards: apply(state.cards, local.cards, merged.cards),
      syncRev: rev,
    };
  };
}

/**
 * Liest alle Boards aus ChurchTools und liefert, was sich gegenüber dem letzten
 * gemeinsamen Stand geändert hat. Läuft gerade eine eigene Speicherung (oder
 * startet während des Lesens eine), kommt `null` zurück; der nächste Abgleich
 * holt das nach. Mit `boardId` wird nur dieses Board gelesen.
 */
export function pollRemote(boardId?: string): Promise<StateUpdate | null> {
  // Nacheinander, damit ein langsamer Abgleich keinen neueren Stand zurückdreht.
  const run = pollChain.then(() => doPollRemote(boardId));
  pollChain = run.catch(() => undefined);
  return run;
}

/** Wartet, bis die bisher angestoßenen Speichervorgänge durch sind. */
export async function savesSettled(): Promise<void> {
  await saveChain.catch(() => undefined);
}

async function doPollRemote(boardId?: string): Promise<StateUpdate | null> {
  if (!isCtReady() || !loadPromise || saving()) return null;
  await loadPromise;
  const moduleId = await getModule();
  if (!moduleId) return null;

  const generation = saveGeneration;
  let reads: ReadBoard[];
  let partial: boolean;
  try {
    const categoryId = boardId && base.boards[boardId] ? boardCategoryId(boardId) : null;
    const single = categoryId ? await readBoardCategory(moduleId, categoryId) : null;
    // Fehlt eine Karte, kann sie in ein anderes Board gewandert sein → alles lesen.
    partial = !!single && cardIdsOf(base, single.board.id).every(id => single.cards.has(id));
    reads = single && partial ? [single] : await readBoards(moduleId);
  } catch (e) {
    console.warn('[boards] Abgleich mit ChurchTools fehlgeschlagen', e);
    return null;
  }
  if (generation !== saveGeneration || saving()) return null;

  const previous = base;
  const known: AppState = { ...base, boards: { ...base.boards } };
  const present = new Set(reads.map(r => r.board.id));
  for (const id of Object.keys(known.boards)) {
    if (partial || present.has(id)) continue;
    delete known.boards[id];
    remoteBoards.delete(id);
  }
  reads.forEach(rememberRemote);
  base = buildRemote(reads, known);
  return deepEqual(base, previous) ? null : createUpdate(previous, base);
}

/** Liest alle Boards, außer den Kategorien in `skip`. */
async function readBoards(moduleId: number, skip: Set<number> = new Set()): Promise<ReadBoard[]> {
  const cats = (await listCategories(moduleId)).filter(
    c => c.shorty?.startsWith(BOARD_SHORTY_PREFIX) && !skip.has(c.id)
  );
  const reads = await Promise.all(cats.map(cat => readBoardCategory(moduleId, cat.id)));
  return reads.filter(r => r !== null);
}

// ─── Speichern ─────────────────────────────────────────────────────────────

/**
 * Speichert den State. Kamen dabei Änderungen anderer dazu, liefert der Aufruf
 * ein Update, das auf den aktuellen State angewendet werden muss.
 */
export async function saveRemote(state: AppState): Promise<StateUpdate | null> {
  saveLocal(state);
  if (!isCtReady()) return null;

  lastEnqueuedSave = state;
  saveGeneration++;
  savesInFlight++;
  const run = saveChain
    .catch(() => undefined)
    .then(async () => {
      const target = lastEnqueuedSave;
      lastEnqueuedSave = null;
      // Veralteter State: Das ausstehende Update löst gleich die nächste Speicherung aus.
      if (!target || (target.syncRev ?? 0) !== syncRev) return null;
      return doSaveRemote(target);
    })
    .finally(() => {
      savesInFlight--;
    });
  saveChain = run;
  return run;
}

const cardIdsOf = (state: AppState, boardId: string): string[] =>
  (state.boards[boardId]?.listOrder ?? []).flatMap(id => state.lists[id]?.cardIds ?? []);

const listsOf = (state: AppState, boardId: string): Record<string, List> =>
  Object.fromEntries((state.boards[boardId]?.listOrder ?? []).map(id => [id, state.lists[id]]));

const sameMeta = (a: AppState, b: AppState, boardId: string): boolean =>
  deepEqual(a.boards[boardId], b.boards[boardId]) && deepEqual(listsOf(a, boardId), listsOf(b, boardId));

const sameBoard = (a: AppState, b: AppState, boardId: string): boolean =>
  sameMeta(a, b, boardId) && cardIdsOf(a, boardId).every(id => deepEqual(a.cards[id], b.cards[id]));

async function doSaveRemote(state: AppState): Promise<StateUpdate | null> {
  const moduleId = await getModule();
  if (!moduleId) return null;

  const errors: string[] = [];
  const local = snapshot(state);
  const dirty = Object.values(local.boards).filter(
    b => !readOnlyBoardIds.has(b.id) && !sameBoard(local, base, b.id)
  );

  // 1. Geänderte Boards frisch lesen und mit den eigenen Änderungen zusammenführen.
  const reads: ReadBoard[] = [];
  const writeIds = new Set<string>();
  await Promise.all(
    dirty.map(async board => {
      try {
        const { categoryId } = await ensureRemote(moduleId, board);
        const read = await readBoardCategory(moduleId, categoryId);
        if (read) reads.push(read);
        writeIds.add(board.id);
      } catch (e) {
        console.warn(`[boards] Board "${board.title}" konnte nicht gespeichert werden`, e);
        errors.push(`Board „${board.title}“ konnte nicht gespeichert werden.`);
      }
    })
  );
  let remote = buildRemote(reads, base);

  // Eine selbst bearbeitete Karte ist verschwunden: Vielleicht hat sie jemand in
  // ein anderes Board verschoben. Dann gehört die Änderung dorthin.
  const vanished = Object.keys(local.cards).some(
    id => base.cards[id] && !remote.cards[id] && !deepEqual(local.cards[id], base.cards[id])
  );
  if (vanished) {
    try {
      const others = await readBoards(moduleId, new Set(reads.map(r => r.categoryId)));
      reads.push(...others);
      for (const { board } of others) if (!readOnlyBoardIds.has(board.id)) writeIds.add(board.id);
      remote = buildRemote(reads, base);
    } catch (e) {
      console.warn('[boards] Andere Boards konnten nicht gelesen werden', e);
    }
  }
  reads.forEach(rememberRemote);

  const merged = mergeStates(base, local, remote);
  const next: AppState = {
    boards: { ...remote.boards },
    lists: { ...remote.lists },
    cards: { ...remote.cards },
  };

  // 2. Schreiben. Gelöscht wird erst, wenn alle Boards geschrieben sind — eine
  // verschobene Karte steht so immer in mindestens einem Board.
  const failedCards = new Set<string>();
  const written: string[] = [];
  for (const boardId of writeIds) {
    if (!merged.boards[boardId]) continue;
    if (await writeBoard(moduleId, boardId, merged, remote, next, failedCards, errors)) written.push(boardId);
  }
  for (const boardId of written) {
    const known = remoteBoards.get(boardId)!;
    const kept = new Set(cardIdsOf(merged, boardId));
    for (const cardId of cardIdsOf(remote, boardId)) {
      const entry = known.cards.get(cardId);
      if (!entry || kept.has(cardId) || failedCards.has(cardId)) continue;
      known.cards.delete(cardId);
      known.pendingDeletes.add(entry.id);
    }
    for (const valueId of [...known.pendingDeletes]) {
      try {
        await deleteValue(moduleId, known.categoryId, valueId);
        known.pendingDeletes.delete(valueId);
      } catch (e) {
        console.warn(`[boards] Gelöschte Karte (Wert ${valueId}) konnte nicht entfernt werden`, e);
      }
    }
  }

  // 3. Boards, die lokal gelöscht wurden, auch in CT entfernen.
  for (const boardId of Object.keys(base.boards)) {
    const known = remoteBoards.get(boardId);
    if (!known || local.boards[boardId] || readOnlyBoardIds.has(boardId)) continue;
    try {
      await churchtoolsClient.deleteApi(`${categoriesPath(moduleId)}/${known.categoryId}`);
      remoteBoards.delete(boardId);
      delete next.boards[boardId];
    } catch (e) {
      console.warn(`[boards] Konnte Category für gelöschtes Board ${boardId} nicht entfernen`, e);
    }
  }

  // Nicht Geschriebenes fehlt in `base` und wird beim nächsten Speichern erneut versucht.
  base = snapshot(next);
  setSaveError(errors.length ? errors.join(' ') : null);
  return deepEqual(merged, local) ? null : createUpdate(local, merged);
}

/** Kategorie eines Boards anlegen, falls es sie noch nicht gibt. */
async function ensureRemote(moduleId: number, board: Pick<Board, 'id' | 'title'>): Promise<RemoteBoard> {
  const known = remoteBoards.get(board.id);
  if (known) return known;
  const categoryId = await createCategory(
    moduleId,
    boardCategoryDisplayName(board.title),
    boardCategoryShorty(board.id)
  );
  if (!categoryId) throw new Error('Kategorie konnte nicht angelegt werden');
  // Während des Wartens kann ein paralleler Aufruf den Eintrag schon angelegt haben.
  const again = remoteBoards.get(board.id);
  if (again) return again;
  const remote: RemoteBoard = {
    categoryId,
    title: board.title,
    meta: null,
    cards: new Map(),
    pendingDeletes: new Set(),
  };
  remoteBoards.set(board.id, remote);
  return remote;
}

/** ChurchTools-Kategorie eines neuen Boards sofort anlegen und ihre ID liefern. */
export async function ensureBoardCategory(board: Pick<Board, 'id' | 'title'>): Promise<number> {
  const moduleId = await getModule();
  if (!moduleId) throw new Error('Die Extension „boards“ ist in ChurchTools nicht registriert.');
  return (await ensureRemote(moduleId, board)).categoryId;
}

/**
 * Schreibt, was sich in einem Board gegenüber `remote` geändert hat, und trägt
 * Erfolgreiches in `next` ein. Liefert false, wenn die Board-Struktur fehlschlug.
 */
async function writeBoard(
  moduleId: number,
  boardId: string,
  merged: AppState,
  remote: AppState,
  next: AppState,
  failedCards: Set<string>,
  errors: string[]
): Promise<boolean> {
  const known = remoteBoards.get(boardId)!;
  const board = merged.boards[boardId];

  if (board.title !== known.title) {
    try {
      await updateCategoryName(moduleId, known.categoryId, board.title);
      known.title = board.title;
    } catch (e) {
      console.warn('[boards] Category-Name konnte nicht aktualisiert werden', e);
    }
  }

  // Karten zuerst — so zeigt die Board-Struktur nie auf fehlende Karten.
  for (const cardId of cardIdsOf(merged, boardId)) {
    const card = merged.cards[cardId];
    const entry = known.cards.get(cardId);
    if (entry && deepEqual(entry.card, card)) continue;
    const json = JSON.stringify({ t: 'card', card } satisfies CardValue);
    if (json.length > MAX_VALUE_LENGTH) {
      failedCards.add(cardId);
      errors.push(
        `Karte „${card.title}“ ist zu groß für ChurchTools (${json.length} von ${MAX_VALUE_LENGTH} Zeichen) — bitte Beschreibung oder Kommentare kürzen.`
      );
      continue;
    }
    try {
      const id = await writeValue(moduleId, known.categoryId, json, entry?.id ?? null);
      known.cards.set(cardId, { id, json, card });
      next.cards[cardId] = card;
    } catch (e) {
      failedCards.add(cardId);
      console.warn(`[boards] Karte "${card.title}" konnte nicht gespeichert werden`, e);
      errors.push(`Karte „${card.title}“ konnte nicht gespeichert werden.`);
    }
  }

  // Board-Metadaten + Listen
  if (known.meta && sameMeta(merged, remote, boardId)) return true;
  const lists = listsOf(merged, boardId);
  const json = JSON.stringify({ t: 'board', board, lists } satisfies BoardValue);
  if (json.length > MAX_VALUE_LENGTH) {
    errors.push(`Board „${board.title}“ hat zu viele Listen/Labels für ChurchTools.`);
    return false;
  }
  try {
    const id = await writeValue(moduleId, known.categoryId, json, known.meta?.id ?? null);
    known.meta = { id, json, board };
    next.boards[boardId] = board;
    Object.assign(next.lists, lists);
    return true;
  } catch (e) {
    console.warn(`[boards] Board "${board.title}" konnte nicht gespeichert werden`, e);
    errors.push(`Board „${board.title}“ konnte nicht gespeichert werden.`);
    return false;
  }
}

// ─── Lokaler Fallback ──────────────────────────────────────────────────────

function loadLocal(): AppState | null {
  try {
    const data = localStorage.getItem(STATE_KEY);
    return data ? (JSON.parse(data) as AppState) : null;
  } catch {
    return null;
  }
}

function saveLocal({ boards, lists, cards }: AppState): void {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify({ boards, lists, cards }));
  } catch {
    /* noop */
  }
}
