import type { AppState, Notification } from '../types';

const STORAGE_PREFIX = 'boards-notifications-';
const DISMISSED_PREFIX = 'boards-dismissed-';
/** Keep at most this many entries per user so the dropdown stays sane. */
const MAX_NOTIFICATIONS = 100;

function storageKey(userId: number | null): string {
  return `${STORAGE_PREFIX}${userId ?? 'local'}`;
}

function dismissedKey(userId: number | null): string {
  return `${DISMISSED_PREFIX}${userId ?? 'local'}`;
}

/** Load the set of dismissed dedup-keys for a user. */
export function loadDismissed(userId: number | null): Set<string> {
  try {
    const raw = localStorage.getItem(dismissedKey(userId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as string[];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

/** Persist the dismissed set, pruning entries older than 30 days. */
export function saveDismissed(userId: number | null, keys: Set<string>): void {
  try {
    // Dedup keys for 'due'/'mention' end with a date like "due:cardId:2026-05-13".
    // Prune those older than 30 days; keep all others indefinitely.
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 30);
    const cutoffStr = cutoff.toISOString().slice(0, 10);
    const pruned = [...keys].filter(k => {
      const m = k.match(/^(?:due|mention):[^:]+:(\d{4}-\d{2}-\d{2})$/);
      if (!m) return true; // non-dated keys: keep
      return m[1] >= cutoffStr;
    });
    localStorage.setItem(dismissedKey(userId), JSON.stringify(pruned));
  } catch {
    /* quota — silently drop */
  }
}

export function loadNotifications(userId: number | null): Notification[] {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Notification[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveNotifications(
  userId: number | null,
  notifications: Notification[]
): void {
  try {
    // Newest first, capped.
    const trimmed = [...notifications]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, MAX_NOTIFICATIONS);
    localStorage.setItem(storageKey(userId), JSON.stringify(trimmed));
  } catch {
    /* quota — silently drop */
  }
}

/** Locate the board that contains this card via the list-graph. */
function findBoardForCard(state: AppState, cardId: string): string | null {
  for (const board of Object.values(state.boards)) {
    for (const listId of board.listOrder) {
      const list = state.lists[listId];
      if (list?.cardIds.includes(cardId)) return board.id;
    }
  }
  return null;
}

export interface DueScanResult {
  cardId: string;
  boardId: string;
  cardTitle: string;
  boardTitle: string;
  /** -1 = due today, n>0 = n days overdue. */
  daysOverdue: number;
}

/**
 * Return cards the user is currently assigned to that are due today or overdue
 * — caller decides which of these to convert into notifications (de-duped).
 */
export function scanDueCards(
  state: AppState,
  userId: number | null,
  now: Date = new Date()
): DueScanResult[] {
  if (userId === null) return [];
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const out: DueScanResult[] = [];

  for (const card of Object.values(state.cards)) {
    if (card.archived || card.completed) continue;
    if (!card.dueDate) continue;
    if (!card.assignees.some(a => a.id === userId)) continue;

    const due = new Date(card.dueDate);
    if (Number.isNaN(due.getTime())) continue;
    const dueDay = new Date(due.getFullYear(), due.getMonth(), due.getDate());
    if (dueDay > today) continue;

    const boardId = findBoardForCard(state, card.id);
    if (!boardId) continue;
    const board = state.boards[boardId];
    if (!board) continue;

    const dayMs = 24 * 60 * 60 * 1000;
    const diff = Math.round((today.getTime() - dueDay.getTime()) / dayMs);

    out.push({
      cardId: card.id,
      boardId,
      cardTitle: card.title,
      boardTitle: board.title,
      daysOverdue: diff, // 0 = today, >0 = overdue by n days
    });
  }
  return out;
}

export interface MentionScanResult {
  cardId: string;
  boardId: string;
  cardTitle: string;
  boardTitle: string;
  commentId: string;
  authorName: string;
  createdAt: string;
}

/** Erwähnungen werden nur so weit zurück gemeldet (passt zur Dismissed-Bereinigung). */
const MENTION_MAX_AGE_DAYS = 30;

/**
 * Kommentare der letzten 30 Tage, in denen der User von jemand anderem per @
 * erwähnt wurde — Dedup übernimmt der Aufrufer.
 */
export function scanMentions(
  state: AppState,
  userId: number | null,
  now: Date = new Date()
): MentionScanResult[] {
  if (userId === null) return [];
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() - MENTION_MAX_AGE_DAYS);
  const cutoffIso = cutoff.toISOString();
  const out: MentionScanResult[] = [];

  for (const card of Object.values(state.cards)) {
    if (card.archived || !card.comments?.length) continue;
    const hits = card.comments.filter(
      c =>
        c.authorId !== userId &&
        c.createdAt >= cutoffIso &&
        c.mentions?.some(p => p.id === userId)
    );
    if (!hits.length) continue;
    const boardId = findBoardForCard(state, card.id);
    const board = boardId ? state.boards[boardId] : null;
    if (!boardId || !board) continue;
    for (const c of hits) {
      out.push({
        cardId: card.id,
        boardId,
        cardTitle: card.title,
        boardTitle: board.title,
        commentId: c.id,
        authorName: c.authorName,
        createdAt: c.createdAt,
      });
    }
  }
  return out;
}

/** Build the dedup key for a notification — same key within MAX → drop. */
export function dedupKey(
  n: Pick<Notification, 'type' | 'cardId' | 'createdAt' | 'refId'>
): string {
  if (n.type === 'mention') {
    // Eine Meldung pro Kommentar; Datum für die 30-Tage-Bereinigung.
    return `mention:${n.refId ?? n.cardId}:${n.createdAt.slice(0, 10)}`;
  }
  if (n.type === 'due') {
    // One "due" notification per card per calendar day.
    return `due:${n.cardId}:${n.createdAt.slice(0, 10)}`;
  }
  if (n.type === 'assigned') {
    return `assigned:${n.cardId}`;
  }
  // 'changed' — coarse-grained: one entry per card per 10-minute window.
  const t = new Date(n.createdAt);
  const bucket = Math.floor(t.getTime() / (10 * 60 * 1000));
  return `changed:${n.cardId}:${bucket}`;
}

/** Whether a new notification should be discarded because we already have an
 *  equivalent one or it was explicitly dismissed before.
 *
 * - `due`      → deduplicate regardless of read state AND against the
 *               dismissed-keys set: one reminder per card per calendar day,
 *               never re-created once the user cleared it.
 * - `mention`  → wie `due`: pro Kommentar genau einmal, auch nach „Leeren“ nicht erneut.
 * - `assigned` → only suppress if an unread one exists.
 * - `changed`  → unread-only dedup within the 10-min window.
 */
export function isDuplicate(
  existing: Notification[],
  incoming: Pick<Notification, 'type' | 'cardId' | 'createdAt' | 'refId'>,
  dismissed: Set<string> = new Set()
): boolean {
  const key = dedupKey(incoming);
  if (incoming.type === 'due' || incoming.type === 'mention') {
    return dismissed.has(key) || existing.some(n => dedupKey(n) === key);
  }
  return existing.some(n => !n.read && dedupKey(n) === key);
}

/** Drop notifications that point at cards/boards which no longer exist, and
 *  Fälligkeits-Meldungen zu Karten, die inzwischen erledigt oder archiviert sind. */
export function pruneStale(
  notifications: Notification[],
  state: AppState
): Notification[] {
  return notifications.filter(n => {
    const card = state.cards[n.cardId];
    if (!state.boards[n.boardId] || !card) return false;
    if (n.type === 'due' && (card.completed || card.archived)) return false;
    return true;
  });
}

export function timeAgo(iso: string, now: Date = new Date()): string {
  const t = new Date(iso).getTime();
  const diffSec = Math.max(0, Math.floor((now.getTime() - t) / 1000));
  if (diffSec < 60) return 'gerade eben';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `vor ${min} Min.`;
  const h = Math.floor(min / 60);
  if (h < 24) return `vor ${h} Std.`;
  const d = Math.floor(h / 24);
  if (d < 7) return `vor ${d} Tag${d === 1 ? '' : 'en'}`;
  return new Date(iso).toLocaleDateString('de-DE', {
    day: '2-digit',
    month: 'short',
  });
}

/** Helper for use sites that need to find which board a card lives on. */
export { findBoardForCard };

/** Format a "card is due" message based on how far overdue it is. */
export function buildDueMessage(daysOverdue: number, cardTitle: string): string {
  if (daysOverdue === 0) return `„${cardTitle}" ist heute fällig`;
  if (daysOverdue === 1) return `„${cardTitle}" ist seit gestern überfällig`;
  return `„${cardTitle}" ist seit ${daysOverdue} Tagen überfällig`;
}
