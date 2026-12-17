import { churchtoolsClient, KEY, isCtReady } from './ct';
import type { AppState, Board, List, Card } from '../types';

/*
 * Speichermodell in ChurchTools
 * ─────────────────────────────
 * Pro Board eine CustomDataCategory (shorty `boards-c-<id8>`). Darin:
 *   - genau ein Wert `{ t: 'board', board, lists }` mit Board-Metadaten + Listen
 *   - ein Wert `{ t: 'card', card }` pro Karte
 *
 * Hintergrund: ChurchTools begrenzt einen CustomDataValue auf 10.000 Zeichen.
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

/** Was ChurchTools für ein Board aktuell gespeichert hat (Cache). */
interface RemoteBoard {
  categoryId: number;
  title: string;
  metaValueId: number | null;
  metaJson: string | null;
  cardValueIds: Map<string, number>;
  cardJson: Map<string, string>;
  /** Wortlaut in ChurchTools beim letzten Lesen/Schreiben — Grundlage für den Abgleich. */
  seenMetaJson: string | null;
  seenCardJson: Map<string, string>;
}

let cachedModuleId: number | null = null;
let moduleMissing = false;

const inflightCategoryLookups = new Map<string, Promise<number | null>>();
const remoteBoards = new Map<string, RemoteBoard>();

let saveChain: Promise<void> = Promise.resolve();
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

function normalizeBoard(b: Partial<Board> & { id: string; title: string }): Board {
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

  const state: AppState = { boards: {}, lists: {}, cards: {} };

  // 1. Boards im aktuellen Format
  const boardCats = allCategories.filter(c => c.shorty?.startsWith(BOARD_SHORTY_PREFIX));
  await Promise.all(
    boardCats.map(cat =>
      loadBoardCategory(moduleId, cat, state).catch(e =>
        console.warn(`[boards] Category ${cat.id} konnte nicht geladen werden`, e)
      )
    )
  );

  return state;
}

interface ReadBoard {
  board: Board;
  lists: Record<string, List>;
  cards: Map<string, { id: number; json: string; card: Card }>;
  metaId: number;
  metaJson: string;
  duplicates: number[];
}

/** Liest eine Board-Kategorie, ohne den Cache zu verändern. */
async function readBoardCategory(
  moduleId: number,
  cat: CustomDataCategory
): Promise<ReadBoard | null> {
  const values = await listValues(moduleId, cat.id);

  let meta: { id: number; json: string; data: BoardValue } | null = null;
  const cards = new Map<string, { id: number; json: string; card: Card }>();
  const duplicates: number[] = [];

  // Aufsteigend nach id → bei Duplikaten gewinnt der neueste Wert.
  for (const v of [...values].sort((a, b) => a.id - b.id)) {
    const obj = parseJson(v.value) as {
      t?: string;
      board?: Partial<Board>;
      card?: Card;
    } | null;
    if (obj?.t === 'board' && obj.board?.id && typeof obj.board.title === 'string') {
      if (meta) duplicates.push(meta.id);
      meta = { id: v.id, json: v.value, data: obj as BoardValue };
    } else if (obj?.t === 'card' && obj.card?.id) {
      const prev = cards.get(obj.card.id);
      if (prev) duplicates.push(prev.id);
      cards.set(obj.card.id, { id: v.id, json: v.value, card: obj.card });
    }
    // Unbekannte Werte bleiben unangetastet.
  }
  if (!meta) return null;

  const board = normalizeBoard(meta.data.board);
  const lists = meta.data.lists ?? {};

  // Karten, die in keiner Liste stehen (z. B. weil zwei Personen gleichzeitig
  // gespeichert haben), in die erste Liste hängen statt sie zu verlieren.
  const referenced = new Set(board.listOrder.flatMap(lid => lists[lid]?.cardIds ?? []));
  const firstList = board.listOrder.map(lid => lists[lid]).find(l => l && !l.archived);
  for (const [cardId, entry] of cards) {
    if (!referenced.has(cardId) && !entry.card.archived && firstList) {
      firstList.cardIds = [...firstList.cardIds, cardId];
    }
  }

  return { board, lists, cards, metaId: meta.id, metaJson: meta.json, duplicates };
}

function rememberRemote(cat: CustomDataCategory, read: ReadBoard) {
  remoteBoards.set(read.board.id, {
    categoryId: cat.id,
    title: read.board.title,
    metaValueId: read.metaId,
    metaJson: read.metaJson,
    cardValueIds: new Map([...read.cards].map(([id, e]) => [id, e.id])),
    cardJson: new Map([...read.cards].map(([id, e]) => [id, e.json])),
    seenMetaJson: read.metaJson,
    seenCardJson: new Map([...read.cards].map(([id, e]) => [id, e.json])),
  });
}

async function loadBoardCategory(
  moduleId: number,
  cat: CustomDataCategory,
  state: AppState
): Promise<void> {
  const read = await readBoardCategory(moduleId, cat);
  if (!read) return;
  const { board, lists, cards, duplicates } = read;

  state.boards[board.id] = board;
  Object.assign(state.lists, lists);
  for (const [cardId, entry] of cards) state.cards[cardId] = entry.card;

  rememberRemote(cat, read);

  for (const id of duplicates) {
    deleteValue(moduleId, cat.id, id).catch(() => undefined);
  }

  const expected = boardCategoryDisplayName(board.title);
  if (cat.name !== expected) {
    updateCategoryName(moduleId, cat.id, board.title).catch(() => undefined);
  }
}

// ─── Abgleich: Änderungen anderer übernehmen ───────────────────────────────

/** Was sich in ChurchTools seit dem letzten bekannten Stand geändert hat. */
export interface RemoteChanges {
  /** Neue oder geänderte Boards samt ihrer Listen. */
  boards: { board: Board; lists: Record<string, List> }[];
  /** Boards, deren Kategorie in ChurchTools verschwunden ist. */
  removedBoardIds: string[];
  /** Neue oder geänderte Karten. */
  cards: Card[];
  /** Karten, die in ChurchTools gelöscht wurden. */
  removedCardIds: string[];
}

const saving = () => savesInFlight > 0 || lastEnqueuedSave !== null;

/**
 * Liest alle Boards aus ChurchTools und liefert nur, was sich gegenüber dem
 * zuletzt gelesenen/geschriebenen Stand geändert hat. Läuft gerade eine
 * eigene Speicherung (oder startet während des Lesens eine), kommt `null`
 * zurück — eigene, noch nicht gespeicherte Änderungen werden so nie
 * überschrieben; der nächste Abgleich holt das nach.
 */
export async function pollRemote(): Promise<RemoteChanges | null> {
  if (!isCtReady() || !loadPromise || saving()) return null;
  await loadPromise;
  const moduleId = await getModule();
  if (!moduleId) return null;

  const generation = saveGeneration;
  let reads: { cat: CustomDataCategory; read: ReadBoard }[];
  try {
    const cats = (await listCategories(moduleId)).filter(c =>
      c.shorty?.startsWith(BOARD_SHORTY_PREFIX)
    );
    const results = await Promise.all(
      cats.map(async cat => ({ cat, read: await readBoardCategory(moduleId, cat) }))
    );
    reads = results.filter((r): r is { cat: CustomDataCategory; read: ReadBoard } => !!r.read);
  } catch (e) {
    console.warn('[boards] Abgleich mit ChurchTools fehlgeschlagen', e);
    return null;
  }
  if (generation !== saveGeneration || saving()) return null;

  const changes: RemoteChanges = { boards: [], removedBoardIds: [], cards: [], removedCardIds: [] };
  const seenBoards = new Set<string>();

  for (const { cat, read } of reads) {
    const boardId = read.board.id;
    seenBoards.add(boardId);
    const known = remoteBoards.get(boardId);

    if (!known || known.seenMetaJson !== read.metaJson) {
      changes.boards.push({ board: read.board, lists: read.lists });
    }
    for (const [cardId, entry] of read.cards) {
      if (known?.seenCardJson.get(cardId) !== entry.json) changes.cards.push(entry.card);
    }
    if (known) {
      for (const cardId of known.seenCardJson.keys()) {
        if (!read.cards.has(cardId)) changes.removedCardIds.push(cardId);
      }
    }
    rememberRemote(cat, read);
  }

  for (const boardId of [...remoteBoards.keys()]) {
    if (seenBoards.has(boardId)) continue;
    changes.removedBoardIds.push(boardId);
    remoteBoards.delete(boardId);
  }

  // In ein anderes Board verschobene Karten sind nicht gelöscht.
  const present = new Set(reads.flatMap(r => [...r.read.cards.keys()]));
  changes.removedCardIds = changes.removedCardIds.filter(id => !present.has(id));

  const empty =
    !changes.boards.length &&
    !changes.removedBoardIds.length &&
    !changes.cards.length &&
    !changes.removedCardIds.length;
  return empty ? null : changes;
}

// ─── Speichern ─────────────────────────────────────────────────────────────

export async function saveRemote(state: AppState): Promise<void> {
  saveLocal(state);
  if (!isCtReady()) return;

  lastEnqueuedSave = state;
  saveGeneration++;
  savesInFlight++;
  saveChain = saveChain
    .catch(() => undefined)
    .then(async () => {
      const target = lastEnqueuedSave;
      lastEnqueuedSave = null;
      if (!target) return;
      await doSaveRemote(target);
    })
    .finally(() => {
      savesInFlight--;
    });
  return saveChain;
}

async function doSaveRemote(state: AppState): Promise<void> {
  const moduleId = await getModule();
  if (!moduleId) return;

  const errors: string[] = [];
  const activeBoardIds = new Set<string>();

  for (const board of Object.values(state.boards)) {
    activeBoardIds.add(board.id);
    if (readOnlyBoardIds.has(board.id)) continue;
    try {
      await saveBoard(moduleId, state, board, errors);
    } catch (e) {
      console.warn(`[boards] Board "${board.title}" konnte nicht gespeichert werden`, e);
      errors.push(`Board „${board.title}“ konnte nicht gespeichert werden.`);
    }
  }

  // Boards, die lokal gelöscht wurden, auch in CT entfernen.
  for (const [boardId, remote] of [...remoteBoards]) {
    if (activeBoardIds.has(boardId) || readOnlyBoardIds.has(boardId)) continue;
    try {
      await churchtoolsClient.deleteApi(`${categoriesPath(moduleId)}/${remote.categoryId}`);
      remoteBoards.delete(boardId);
    } catch (e) {
      console.warn(`[boards] Konnte Category für gelöschtes Board ${boardId} nicht entfernen`, e);
    }
  }

  setSaveError(errors.length ? errors.join(' ') : null);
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
    metaValueId: null,
    metaJson: null,
    cardValueIds: new Map(),
    cardJson: new Map(),
    seenMetaJson: null,
    seenCardJson: new Map(),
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

async function saveBoard(
  moduleId: number,
  state: AppState,
  board: Board,
  errors: string[]
): Promise<void> {
  const lists = pickListsForBoard(state, board);
  const cards = pickCardsForLists(state, lists);

  const remote = await ensureRemote(moduleId, board);

  if (board.title !== remote.title) {
    try {
      await updateCategoryName(moduleId, remote.categoryId, board.title);
      remote.title = board.title;
    } catch (e) {
      console.warn('[boards] Category-Name konnte nicht aktualisiert werden', e);
    }
  }


  // 1. Karten zuerst — so zeigt die Board-Struktur nie auf fehlende Karten.
  for (const card of Object.values(cards)) {
    const json = JSON.stringify({ t: 'card', card } satisfies CardValue);
    if (json === remote.cardJson.get(card.id)) continue;
    if (json.length > MAX_VALUE_LENGTH) {
      errors.push(
        `Karte „${card.title}“ ist zu groß für ChurchTools (${json.length} von ${MAX_VALUE_LENGTH} Zeichen) — bitte Beschreibung oder Kommentare kürzen.`
      );
      continue;
    }
    try {
      const id = await writeValue(
        moduleId,
        remote.categoryId,
        json,
        remote.cardValueIds.get(card.id) ?? null
      );
      remote.cardValueIds.set(card.id, id);
      remote.cardJson.set(card.id, json);
      remote.seenCardJson.set(card.id, json);
    } catch (e) {
      console.warn(`[boards] Karte "${card.title}" konnte nicht gespeichert werden`, e);
      errors.push(`Karte „${card.title}“ konnte nicht gespeichert werden.`);
    }
  }

  // 2. Board-Metadaten + Listen
  const metaJson = JSON.stringify({ t: 'board', board, lists } satisfies BoardValue);
  if (metaJson !== remote.metaJson) {
    if (metaJson.length > MAX_VALUE_LENGTH) {
      errors.push(`Board „${board.title}“ hat zu viele Listen/Labels für ChurchTools.`);
    } else {
      try {
        remote.metaValueId = await writeValue(
          moduleId,
          remote.categoryId,
          metaJson,
          remote.metaValueId
        );
        remote.metaJson = metaJson;
        remote.seenMetaJson = metaJson;
      } catch (e) {
        console.warn(`[boards] Board "${board.title}" konnte nicht gespeichert werden`, e);
        errors.push(`Board „${board.title}“ konnte nicht gespeichert werden.`);
      }
    }
  }

  // 3. Gelöschte Karten entfernen (nur solche, die wir selbst kennen).
  for (const [cardId, valueId] of [...remote.cardValueIds]) {
    if (cards[cardId]) continue;
    try {
      await deleteValue(moduleId, remote.categoryId, valueId);
      remote.cardValueIds.delete(cardId);
      remote.cardJson.delete(cardId);
      remote.seenCardJson.delete(cardId);
    } catch (e) {
      console.warn(`[boards] Gelöschte Karte ${cardId} konnte nicht entfernt werden`, e);
    }
  }
}

function pickListsForBoard(state: AppState, board: Board): Record<string, List> {
  const result: Record<string, List> = {};
  for (const listId of board.listOrder) {
    const list = state.lists[listId];
    if (list) result[listId] = list;
  }
  return result;
}

function pickCardsForLists(state: AppState, lists: Record<string, List>): Record<string, Card> {
  const result: Record<string, Card> = {};
  for (const list of Object.values(lists)) {
    for (const cardId of list.cardIds) {
      const card = state.cards[cardId];
      if (card) result[cardId] = card;
    }
  }
  return result;
}

/**
 * Nach dem Übernehmen von Änderungen: Die normalisierte Fassung gilt als
 * gespeichert, damit sie nicht (mit anderer Feldreihenfolge) zurückgeschrieben
 * wird und dabei womöglich eine neuere Änderung von jemand anderem überschreibt.
 */
export function markSynced(state: AppState, boardIds: string[], cardIds: string[]): void {
  for (const boardId of boardIds) {
    const remote = remoteBoards.get(boardId);
    const board = state.boards[boardId];
    if (!remote || !board) continue;
    const lists = pickListsForBoard(state, board);
    remote.metaJson = JSON.stringify({ t: 'board', board, lists } satisfies BoardValue);
  }
  for (const cardId of cardIds) {
    const card = state.cards[cardId];
    if (!card) continue;
    for (const remote of remoteBoards.values()) {
      if (!remote.cardValueIds.has(cardId)) continue;
      remote.cardJson.set(cardId, JSON.stringify({ t: 'card', card } satisfies CardValue));
    }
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

function saveLocal(state: AppState): void {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    /* noop */
  }
}
