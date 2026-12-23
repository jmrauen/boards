import { useState, useCallback, useEffect, useRef } from 'react';
import type {
  AppState,
  Board,
  List,
  Card,
  CardComment,
  CardActivity,
  CardActivityKind,
  Label,
  ChecklistItem,
  Checklist,
  Assignee,
  Notification,
  NotificationType,
} from '../types';
import { DEFAULT_LABELS } from '../types';
import { describeRecurrence, isValidRecurrence, nextDueDate } from '../utils/recurrence';
import { today } from '../utils/dates';
import { trimActivity } from '../utils/mergeState';
import { loadState, saveState, pollChanges, pollBoard } from '../utils/storage';

/** Wie oft Änderungen anderer aus ChurchTools geholt werden. */
const POLL_MS = 30 * 1000;
/** So lange wartet das Speichern einer Beschreibung höchstens auf den Stand aus ChurchTools. */
const REFRESH_TIMEOUT_MS = 5000;

/** Eingebaute UUID (ChurchTools läuft immer über HTTPS → sicherer Kontext). */
const uuid = (): string => crypto.randomUUID();

/** Änderungen dieser Art von derselben Person innerhalb des Fensters werden zusammengefasst. */
const COALESCE_KINDS: CardActivityKind[] = ['title', 'description', 'due'];
const COALESCE_MS = 5 * 60 * 1000;
/** So lange bleibt eine wiederkehrende Karte nach dem Abhaken sichtbar erledigt. */
const RECUR_DELAY_MS = 1200;

/**
 * Hängt einen Eintrag an das Aktivitätslog einer Karte. Fasst schnelle
 * Wiederholungen zusammen und wirft die ältesten Einträge (außer „erstellt“)
 * weg, damit die Karte unter dem Größenlimit von ChurchTools bleibt.
 */
function withActivity(card: Card, entry: CardActivity): CardActivity[] {
  let log = [...(card.activity ?? [])];
  const last = log[log.length - 1];
  if (
    last &&
    COALESCE_KINDS.includes(entry.kind) &&
    last.kind === entry.kind &&
    last.actorId === entry.actorId &&
    Date.parse(entry.createdAt) - Date.parse(last.createdAt) < COALESCE_MS
  ) {
    log = log.slice(0, -1);
  }
  log.push(entry);

  return trimActivity(card, log);
}

const personName = (p: Assignee) => `${p.firstName} ${p.lastName}`.trim();

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('de-DE');
}

/** Übersetzt ein Karten-Update in Aktivitätseinträge. */
function describeCardUpdate(
  before: Card,
  updates: Partial<Card>
): { kind: CardActivityKind; message: string }[] {
  const out: { kind: CardActivityKind; message: string }[] = [];
  if (updates.title !== undefined && updates.title !== before.title) {
    out.push({ kind: 'title', message: `hat die Karte umbenannt (vorher „${before.title}“)` });
  }
  if (updates.description !== undefined && updates.description !== before.description) {
    out.push({ kind: 'description', message: 'hat die Beschreibung geändert' });
  }
  if (updates.dueDate !== undefined && updates.dueDate !== before.dueDate) {
    out.push({
      kind: 'due',
      message: updates.dueDate
        ? `hat das Fälligkeitsdatum auf ${formatDate(updates.dueDate)} gesetzt`
        : 'hat das Fälligkeitsdatum entfernt',
    });
  }
  if (updates.recurrence !== undefined && JSON.stringify(updates.recurrence ?? null) !== JSON.stringify(before.recurrence ?? null)) {
    out.push({
      kind: 'due',
      message: updates.recurrence
        ? `hat die Wiederholung auf „${describeRecurrence(updates.recurrence)}“ gesetzt`
        : 'hat die Wiederholung entfernt',
    });
  }
  if (updates.completed !== undefined && !!updates.completed !== !!before.completed) {
    out.push({
      kind: 'completed',
      message: updates.completed ? 'hat die Karte als erledigt abgehakt' : 'hat den Erledigt-Haken entfernt',
    });
  }
  return out;
}
import { initChurchTools } from '../utils/ct';
import { getOpenTodosAssignedTo } from '../utils/cardLogic';
import { FLIGHT_DELAY_MS, prefersReducedMotion, prepareCardFlight } from '../utils/cardFlight';
import {
  loadNotifications,
  saveNotifications,
  loadDismissed,
  saveDismissed,
  scanDueCards,
  scanMentions,
  isDuplicate,
  dedupKey,
  pruneStale,
  findBoardForCard,
  buildDueMessage,
} from '../utils/notifications';

const initialState: AppState = {
  boards: {},
  lists: {},
  cards: {},
};

/** Fügt `id` vor `beforeId` ein; ohne (gültiges) `beforeId` ans Ende. */
function insertBefore(ids: string[], id: string, beforeId?: string): string[] {
  const at = beforeId ? ids.indexOf(beforeId) : -1;
  if (at < 0) return [...ids, id];
  return [...ids.slice(0, at), id, ...ids.slice(at)];
}

export function useAppState() {
  const [state, setState] = useState<AppState>(initialState);
  const [loaded, setLoaded] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<number | null>(null);
  const [currentUserName, setCurrentUserName] = useState<string>('');
  const [currentUserImageUrl, setCurrentUserImageUrl] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(new Set());

  // Keep a live ref so callbacks can read the current state without becoming
  // dependencies of useCallback (and re-firing every render).
  const stateRef = useRef(state);
  stateRef.current = state;
  const userIdRef = useRef<number | null>(null);
  userIdRef.current = currentUserId;
  const userNameRef = useRef<string>('');
  userNameRef.current = currentUserName;
  const userImageUrlRef = useRef<string | null>(null);
  userImageUrlRef.current = currentUserImageUrl;
  const notificationsRef = useRef<Notification[]>([]);
  notificationsRef.current = notifications;
  const dismissedKeysRef = useRef<Set<string>>(new Set());
  dismissedKeysRef.current = dismissedKeys;

  /** Identify the current user. Called from App.tsx once /whoami resolves. */
  const setCurrentUser = useCallback((id: number, name: string, imageUrl?: string | null) => {
    setCurrentUserId(id);
    setCurrentUserName(name);
    setCurrentUserImageUrl(imageUrl ?? null);
  }, []);

  /** Centralised notification creator — applies dedup and persists. */
  const pushNotification = useCallback(
    (input: {
      type: NotificationType;
      cardId: string;
      boardId?: string;
      cardTitle?: string;
      boardTitle?: string;
      message: string;
      actorName?: string;
      refId?: string;
      /** Zeitpunkt des Ereignisses; Standard: jetzt. */
      createdAt?: string;
    }) => {
      const createdAt = input.createdAt ?? new Date().toISOString();
      const s = stateRef.current;
      const boardId = input.boardId ?? findBoardForCard(s, input.cardId) ?? '';
      const cardTitle = input.cardTitle ?? s.cards[input.cardId]?.title ?? '';
      const boardTitle =
        input.boardTitle ?? (boardId ? s.boards[boardId]?.title ?? '' : '');

      const candidate: Notification = {
        id: uuid(),
        type: input.type,
        cardId: input.cardId,
        boardId,
        cardTitle,
        boardTitle,
        message: input.message,
        actorName: input.actorName,
        ...(input.refId ? { refId: input.refId } : {}),
        createdAt,
        read: false,
      };
      if (isDuplicate(notificationsRef.current, candidate, dismissedKeysRef.current)) return;
      // Ref sofort mitführen, damit mehrere Aufrufe im selben Durchlauf deduplizieren.
      notificationsRef.current = [candidate, ...notificationsRef.current];
      setNotifications(prev => [candidate, ...prev]);
    },
    []
  );

  const markNotificationRead = useCallback((id: string) => {
    setNotifications(prev =>
      prev.map(n => (n.id === id ? { ...n, read: true } : n))
    );
  }, []);

  /** Alle ungelesenen Benachrichtigungen zu einer Karte als gelesen merken (beim Öffnen der Karte). */
  const markCardNotificationsRead = useCallback((cardId: string) => {
    if (!notificationsRef.current.some(n => n.cardId === cardId && !n.read)) return;
    setNotifications(prev =>
      prev.map(n => (n.cardId === cardId && !n.read ? { ...n, read: true } : n))
    );
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
  }, []);

  const clearAllNotifications = useCallback(() => {
    // Remember the dedup-keys of all current notifications so they are never
    // re-created after the user explicitly dismissed them.
    setDismissedKeys(prev => {
      const next = new Set(prev);
      for (const n of notificationsRef.current) {
        next.add(dedupKey(n));
      }
      saveDismissed(userIdRef.current, next);
      return next;
    });
    setNotifications([]);
  }, []);

  /** When the user (id) changes, load that user's stored notifications + dismissed keys. */
  useEffect(() => {
    const stored = loadNotifications(currentUserId);
    const dismissed = loadDismissed(currentUserId);
    // Refs sofort setzen, damit Scans im selben Commit schon gegen die
    // gespeicherten Einträge deduplizieren.
    notificationsRef.current = stored;
    dismissedKeysRef.current = dismissed;
    setNotifications(stored);
    setDismissedKeys(dismissed);
  }, [currentUserId]);

  /** Persist notifications whenever they change. */
  useEffect(() => {
    saveNotifications(currentUserId, notifications);
  }, [notifications, currentUserId]);

  /** Run a due-date scan after data loads + every 10 minutes. */
  useEffect(() => {
    if (!loaded) return;
    const run = () => {
      const uid = userIdRef.current;
      if (uid === null) return;
      const results = scanDueCards(stateRef.current, uid);
      for (const r of results) {
        pushNotification({
          type: 'due',
          cardId: r.cardId,
          boardId: r.boardId,
          cardTitle: r.cardTitle,
          boardTitle: r.boardTitle,
          message: buildDueMessage(r.daysOverdue, r.cardTitle),
        });
      }
    };
    run();
    const handle = window.setInterval(run, 10 * 60 * 1000);
    return () => window.clearInterval(handle);
  }, [loaded, pushNotification]);

  /** Erwähnungen in Kommentaren melden — nach dem Laden und bei jeder Datenänderung. */
  useEffect(() => {
    if (!loaded || currentUserId === null) return;
    for (const m of scanMentions(state, currentUserId)) {
      pushNotification({
        type: 'mention',
        cardId: m.cardId,
        boardId: m.boardId,
        cardTitle: m.cardTitle,
        boardTitle: m.boardTitle,
        refId: m.commentId,
        actorName: m.authorName,
        createdAt: m.createdAt,
        message: `${m.authorName} hat dich in „${m.cardTitle}" erwähnt`,
      });
    }
  }, [state, loaded, currentUserId, pushNotification]);

  /** Prune notifications that point at deleted cards/boards. */
  useEffect(() => {
    if (!loaded) return;
    setNotifications(prev => {
      const next = pruneStale(prev, stateRef.current);
      return next.length === prev.length ? prev : next;
    });
  }, [state, loaded]);

  useEffect(() => {
    let cancelled = false;
    // Wait for ChurchTools init (success or failure) before reading state,
    // so the KV-store knows whether it can talk to the API.
    initChurchTools()
      .catch(() => undefined)
      .then(() => loadState())
      .then(loadedState => {
        if (cancelled) return;
        if (loadedState) setState(loadedState);
        setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!loaded) return;
    void saveState(state).then(apply => {
      if (apply) setState(apply);
    });
  }, [state, loaded]);

  /** Alle 30 Sekunden (und beim Zurückkehren in den Tab) Änderungen anderer holen. */
  useEffect(() => {
    if (!loaded) return;
    let running = false;
    const poll = async () => {
      if (running || document.visibilityState !== 'visible') return;
      running = true;
      try {
        const apply = await pollChanges();
        if (apply) setState(apply);
      } finally {
        running = false;
      }
    };
    const handle = window.setInterval(poll, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void poll();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(handle);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loaded]);

  /** Holt sofort Änderungen anderer und liefert die Karte in ihrer neuesten Fassung. */
  const refreshCard = useCallback(async (cardId: string): Promise<Card | undefined> => {
    const latest = pollBoard(findBoardForCard(stateRef.current, cardId) ?? undefined)
      .then(apply => {
        if (!apply) return stateRef.current.cards[cardId];
        setState(apply);
        return apply(stateRef.current).cards[cardId];
      })
      .catch(() => stateRef.current.cards[cardId]);
    const timeout = new Promise<Card | undefined>(resolve => {
      window.setTimeout(() => resolve(stateRef.current.cards[cardId]), REFRESH_TIMEOUT_MS);
    });
    return Promise.race([latest, timeout]);
  }, []);

  const createBoard = useCallback((title: string, background: string): string => {
    const id = uuid();
    const board: Board = {
      id,
      title,
      background,
      listOrder: [],
      starred: false,
      createdAt: new Date().toISOString(),
      // Start every new board with the default label set — users can rename,
      // recolour or delete them right away from the card label picker.
      labels: DEFAULT_LABELS.map(l => ({ ...l })),
    };
    setState(s => ({ ...s, boards: { ...s.boards, [id]: board } }));
    return id;
  }, []);

  const updateBoard = useCallback((id: string, updates: Partial<Board>) => {
    setState(s => ({
      ...s,
      boards: { ...s.boards, [id]: { ...s.boards[id], ...updates } },
    }));
  }, []);

  const deleteBoard = useCallback((id: string) => {
    setState(s => {
      const board = s.boards[id];
      if (!board) return s;
      const newLists = { ...s.lists };
      const newCards = { ...s.cards };
      for (const listId of board.listOrder) {
        const list = newLists[listId];
        if (list) {
          for (const cardId of list.cardIds) {
            delete newCards[cardId];
          }
          delete newLists[listId];
        }
      }
      const newBoards = { ...s.boards };
      delete newBoards[id];
      return { ...s, boards: newBoards, lists: newLists, cards: newCards };
    });
  }, []);

  const createList = useCallback((boardId: string, title: string): string => {
    const id = uuid();
    const list: List = { id, title, cardIds: [], archived: false };
    setState(s => ({
      ...s,
      lists: { ...s.lists, [id]: list },
      boards: {
        ...s.boards,
        [boardId]: {
          ...s.boards[boardId],
          listOrder: [...s.boards[boardId].listOrder, id],
        },
      },
    }));
    return id;
  }, []);

  const updateList = useCallback((id: string, updates: Partial<List>) => {
    setState(s => ({
      ...s,
      lists: { ...s.lists, [id]: { ...s.lists[id], ...updates } },
    }));
  }, []);

  const archiveList = useCallback((boardId: string, listId: string) => {
    setState(s => ({
      ...s,
      lists: { ...s.lists, [listId]: { ...s.lists[listId], archived: true } },
      boards: {
        ...s.boards,
        [boardId]: {
          ...s.boards[boardId],
          listOrder: s.boards[boardId].listOrder.filter(id => id !== listId),
        },
      },
    }));
  }, []);

  /** Legt eine Karte am Ende des Stapels an — oder vor `beforeCardId`, falls angegeben. */
  const createCard = useCallback((listId: string, title: string, beforeCardId?: string): string => {
    const id = uuid();
    const now = new Date().toISOString();
    const listTitle = stateRef.current.lists[listId]?.title ?? '';
    const actorName = userNameRef.current || 'Jemand';
    const actorId = userIdRef.current;
    const actorImageUrl = userImageUrlRef.current;
    const initialActivity: CardActivity = {
      id: uuid(),
      kind: 'created',
      actorName,
      actorId,
      actorImageUrl,
      message: listTitle
        ? `hat diese Karte zu ${listTitle} hinzugefügt`
        : 'hat diese Karte erstellt',
      createdAt: now,
    };
    const card: Card = {
      id,
      title,
      description: '',
      labelIds: [],
      checklists: [],
      dueDate: null,
      assignees: [],
      archived: false,
      createdAt: now,
      comments: [],
      activity: [initialActivity],
    };
    setState(s => ({
      ...s,
      cards: { ...s.cards, [id]: card },
      lists: {
        ...s.lists,
        [listId]: { ...s.lists[listId], cardIds: insertBefore(s.lists[listId].cardIds, id, beforeCardId) },
      },
    }));
    return id;
  }, []);

  /** Append a new activity entry to a card. Pure helper used by other actions. */
  const appendActivity = useCallback(
    (cardId: string, kind: CardActivityKind, message: string) => {
      const entry: CardActivity = {
        id: uuid(),
        kind,
        actorName: userNameRef.current || 'Jemand',
        actorId: userIdRef.current,
        actorImageUrl: userImageUrlRef.current,
        message,
        createdAt: new Date().toISOString(),
      };
      setState(s => {
        const c = s.cards[cardId];
        if (!c) return s;
        return {
          ...s,
          cards: {
            ...s.cards,
            [cardId]: { ...c, activity: withActivity(c, entry) },
          },
        };
      });
    },
    []
  );

  /** Move a card to a different list within the same board. */
  const moveCardToList = useCallback(
    (sourceListId: string, destListId: string, cardId: string, toTop = false) => {
      if (sourceListId === destListId) return;
      setState(s => {
        const source = s.lists[sourceListId];
        const dest = s.lists[destListId];
        if (!source || !dest) return s;
        return {
          ...s,
          lists: {
            ...s.lists,
            [sourceListId]: {
              ...source,
              cardIds: source.cardIds.filter(id => id !== cardId),
            },
            [destListId]: {
              ...dest,
              cardIds: toTop ? [cardId, ...dest.cardIds] : [...dest.cardIds, cardId],
            },
          },
        };
      });
      const destTitle = stateRef.current.lists[destListId]?.title ?? '';
      appendActivity(
        cardId,
        'moved',
        destTitle ? `hat diese Karte nach ${destTitle} verschoben` : 'hat diese Karte verschoben'
      );
    },
    [appendActivity]
  );

  /**
   * Karte in eine Liste eines anderen Boards verschieben (oben einsortiert).
   * Labels gibt es pro Board: passende (gleicher Name und Farbe) werden
   * übernommen, fehlende im Ziel-Board angelegt.
   */
  const moveCardToBoard = useCallback(
    (cardId: string, destBoardId: string, destListId: string) => {
      const before = stateRef.current;
      const card = before.cards[cardId];
      const destBoard = before.boards[destBoardId];
      const destList = before.lists[destListId];
      const sourceBoard = Object.values(before.boards).find(b =>
        b.listOrder.some(lid => before.lists[lid]?.cardIds.includes(cardId))
      );
      if (!card || !destBoard || !destList || !sourceBoard || sourceBoard.id === destBoardId) return;
      if (!destBoard.listOrder.includes(destListId)) return;

      setState(s => {
        const c = s.cards[cardId];
        const target = s.boards[destBoardId];
        const src = s.boards[sourceBoard.id];
        if (!c || !target || !src) return s;

        // Labels ins Ziel-Board übertragen
        const destLabels = [...(target.labels ?? [])];
        const labelIds: string[] = [];
        for (const id of c.labelIds) {
          const label = (src.labels ?? []).find(l => l.id === id);
          if (!label) continue;
          const match = destLabels.find(
            l => l.name.trim().toLowerCase() === label.name.trim().toLowerCase() && l.color === label.color
          );
          if (match) {
            labelIds.push(match.id);
          } else {
            const copy = { id: uuid(), name: label.name, color: label.color };
            destLabels.push(copy);
            labelIds.push(copy.id);
          }
        }

        const lists = { ...s.lists };
        for (const lid of src.listOrder) {
          const l = lists[lid];
          if (l?.cardIds.includes(cardId)) lists[lid] = { ...l, cardIds: l.cardIds.filter(id => id !== cardId) };
        }
        const dest = lists[destListId];
        if (!dest) return s;
        lists[destListId] = { ...dest, cardIds: [cardId, ...dest.cardIds.filter(id => id !== cardId)] };

        return {
          ...s,
          lists,
          boards: { ...s.boards, [destBoardId]: { ...target, labels: destLabels } },
          cards: { ...s.cards, [cardId]: { ...c, labelIds } },
        };
      });
      appendActivity(
        cardId,
        'moved',
        `hat diese Karte von „${sourceBoard.title}“ nach „${destBoard.title}“ (${destList.title}) verschoben`
      );
    },
    [appendActivity]
  );

  const addCardComment = useCallback((cardId: string, body: string, mentions: Assignee[] = []) => {
    const trimmed = body.trim();
    if (!trimmed) return;
    const comment: CardComment = {
      id: uuid(),
      authorName: userNameRef.current || 'Jemand',
      authorId: userIdRef.current,
      authorImageUrl: userImageUrlRef.current,
      body: trimmed,
      createdAt: new Date().toISOString(),
      editedAt: null,
      ...(mentions.length ? { mentions } : {}),
    };
    setState(s => {
      const c = s.cards[cardId];
      if (!c) return s;
      return {
        ...s,
        cards: {
          ...s.cards,
          [cardId]: { ...c, comments: [...(c.comments ?? []), comment] },
        },
      };
    });
  }, []);

  const updateCardComment = useCallback(
    (cardId: string, commentId: string, body: string) => {
      const trimmed = body.trim();
      if (!trimmed) return;
      setState(s => {
        const c = s.cards[cardId];
        if (!c) return s;
        return {
          ...s,
          cards: {
            ...s.cards,
            [cardId]: {
              ...c,
              comments: (c.comments ?? []).map(cm =>
                cm.id === commentId
                  ? { ...cm, body: trimmed, editedAt: new Date().toISOString() }
                  : cm
              ),
            },
          },
        };
      });
    },
    []
  );

  const deleteCardComment = useCallback((cardId: string, commentId: string) => {
    setState(s => {
      const c = s.cards[cardId];
      if (!c) return s;
      return {
        ...s,
        cards: {
          ...s.cards,
          [cardId]: {
            ...c,
            comments: (c.comments ?? []).filter(cm => cm.id !== commentId),
          },
        },
      };
    });
  }, []);

  const updateCard = useCallback((id: string, updates: Partial<Card>) => {
    const before = stateRef.current;
    const wasCompleted = !!before.cards[id]?.completed;
    setState(s => ({
      ...s,
      cards: { ...s.cards, [id]: { ...s.cards[id], ...updates } },
    }));
    if (before.cards[id]) {
      for (const a of describeCardUpdate(before.cards[id], updates)) {
        appendActivity(id, a.kind, a.message);
      }
    }

    // Wiederkehrende Fälligkeit: kurz den Haken zeigen, dann mit dem nächsten
    // Datum wieder öffnen (Checklisten zurückgesetzt). Die Karte bleibt in
    // ihrer Liste, „Abgehakte Karten verschieben nach …“ greift hier nicht.
    const recurrence = updates.recurrence !== undefined ? updates.recurrence : before.cards[id]?.recurrence;
    if (updates.completed === true && !wasCompleted && isValidRecurrence(recurrence)) {
      const roll = () => {
        const c = stateRef.current.cards[id];
        // Inzwischen wieder geöffnet oder Wiederholung entfernt → nichts tun
        if (!c?.completed || !isValidRecurrence(c.recurrence)) return;
        const next = nextDueDate(c.recurrence, c.dueDate, today());
        setState(s => {
          const cur = s.cards[id];
          if (!cur) return s;
          return {
            ...s,
            cards: {
              ...s.cards,
              [id]: {
                ...cur,
                completed: false,
                dueDate: next,
                checklists: cur.checklists.map(cl => ({
                  ...cl,
                  items: cl.items.map(it => (it.completed ? { ...it, completed: false } : it)),
                })),
              },
            },
          };
        });
        appendActivity(id, 'due', `Wiederholung: nächste Fälligkeit am ${formatDate(next)}`);
      };
      window.setTimeout(roll, prefersReducedMotion() ? 0 : RECUR_DELAY_MS);
      return;
    }

    // Board-Einstellung „Abgehakte Karten verschieben nach …“
    if (updates.completed === true && !wasCompleted) {
      const board = Object.values(before.boards).find(b =>
        b.listOrder.some(lid => before.lists[lid]?.cardIds.includes(id))
      );
      const target = board?.completedListId;
      const source = board?.listOrder.find(lid => before.lists[lid]?.cardIds.includes(id));
      if (board && target && source && source !== target && before.lists[target] && !before.lists[target].archived) {
        // Erst kurz den Haken zeigen, dann die Karte hinüberfliegen lassen
        const move = () => {
          const now = stateRef.current;
          // Inzwischen wieder geöffnet oder anderweitig verschoben → nichts tun
          if (!now.cards[id]?.completed || !now.lists[source]?.cardIds.includes(id)) return;
          if (!now.lists[target] || now.lists[target].archived) return;
          prepareCardFlight(id);
          moveCardToList(source, target, id, true);
        };
        if (prefersReducedMotion()) move();
        else window.setTimeout(move, FLIGHT_DELAY_MS);
      }
    }
  }, [moveCardToList, appendActivity]);

  const archiveCard = useCallback((listId: string, cardId: string) => {
    setState(s => ({
      ...s,
      cards: { ...s.cards, [cardId]: { ...s.cards[cardId], archived: true } },
      lists: {
        ...s.lists,
        [listId]: {
          ...s.lists[listId],
          cardIds: s.lists[listId].cardIds.filter(id => id !== cardId),
        },
      },
    }));
  }, []);

  /**
   * Toggle a person on a card. If the person is currently assigned and they
   * still have open (uncompleted) todos on this card, the removal is refused
   * and the blocking todos are returned so the UI can explain why.
   */
  const toggleCardAssignee = useCallback(
    (cardId: string, person: Assignee): { changed: boolean; blockedBy: ChecklistItem[] } => {
      const card = stateRef.current.cards[cardId];
      if (!card) return { changed: false, blockedBy: [] };
      const has = card.assignees.some(a => a.id === person.id);
      if (has) {
        const blocking = getOpenTodosAssignedTo(card, person.id);
        if (blocking.length > 0) {
          return { changed: false, blockedBy: blocking };
        }
      }
      setState(s => {
        const c = s.cards[cardId];
        if (!c) return s;
        return {
          ...s,
          cards: {
            ...s.cards,
            [cardId]: {
              ...c,
              assignees: has
                ? c.assignees.filter(a => a.id !== person.id)
                : [...c.assignees, person],
            },
          },
        };
      });

      appendActivity(
        cardId,
        'assignee',
        has ? `hat ${personName(person)} entfernt` : `hat ${personName(person)} hinzugefügt`
      );

      // No notification on self-assignment — the user obviously knows when
      // they added themselves. „assigned" notifications should only fire when
      // *someone else* puts the current user on a card; that case is detected
      // later by the remote-sync diff (when multi-user storage lands).
      return { changed: true, blockedBy: [] };
    },
    [appendActivity]
  );

  const toggleCardLabel = useCallback((cardId: string, labelId: string) => {
    setState(s => {
      const card = s.cards[cardId];
      const has = card.labelIds.includes(labelId);
      return {
        ...s,
        cards: {
          ...s.cards,
          [cardId]: {
            ...card,
            labelIds: has
              ? card.labelIds.filter(id => id !== labelId)
              : [...card.labelIds, labelId],
          },
        },
      };
    });
  }, []);

  // ─── Board labels (CRUD) ──────────────────────────────────────────────────

  const createBoardLabel = useCallback(
    (boardId: string, name: string, color: string): string => {
      const id = uuid();
      const label: Label = { id, name, color };
      setState(s => ({
        ...s,
        boards: {
          ...s.boards,
          [boardId]: {
            ...s.boards[boardId],
            labels: [...(s.boards[boardId].labels ?? []), label],
          },
        },
      }));
      return id;
    },
    []
  );

  const updateBoardLabel = useCallback(
    (boardId: string, labelId: string, updates: Partial<Label>) => {
      setState(s => ({
        ...s,
        boards: {
          ...s.boards,
          [boardId]: {
            ...s.boards[boardId],
            labels: (s.boards[boardId].labels ?? []).map(l =>
              l.id === labelId ? { ...l, ...updates } : l
            ),
          },
        },
      }));
    },
    []
  );

  /** Delete a label from the board AND strip it from every card on that board. */
  const deleteBoardLabel = useCallback((boardId: string, labelId: string) => {
    setState(s => {
      const board = s.boards[boardId];
      if (!board) return s;
      const affectedCardIds = new Set<string>();
      for (const listId of board.listOrder) {
        const list = s.lists[listId];
        if (!list) continue;
        for (const cId of list.cardIds) affectedCardIds.add(cId);
      }
      const nextCards = { ...s.cards };
      for (const cId of affectedCardIds) {
        const c = nextCards[cId];
        if (c && c.labelIds.includes(labelId)) {
          nextCards[cId] = { ...c, labelIds: c.labelIds.filter(id => id !== labelId) };
        }
      }
      return {
        ...s,
        boards: {
          ...s.boards,
          [boardId]: {
            ...board,
            labels: (board.labels ?? []).filter(l => l.id !== labelId),
          },
        },
        cards: nextCards,
      };
    });
  }, []);

  /** Neue Checkliste; mit `items` (z. B. aus einer Vorlage) gleich mit Elementen. */
  const addChecklist = useCallback((cardId: string, title: string, items: string[] = []): string => {
    const id = uuid();
    const texts = items.map(t => t.trim()).filter(Boolean);
    const checklist: Checklist = {
      id,
      title,
      items: texts.map(t => ({ id: uuid(), text: t, completed: false })),
    };
    setState(s => ({
      ...s,
      cards: {
        ...s.cards,
        [cardId]: {
          ...s.cards[cardId],
          checklists: [...s.cards[cardId].checklists, checklist],
        },
      },
    }));
    if (texts.length) {
      appendActivity(cardId, 'checklist', `hat die Checkliste „${title}“ mit ${texts.length} ${texts.length === 1 ? 'Element' : 'Elementen'} angelegt`);
    }
    return id;
  }, [appendActivity]);

  const updateChecklistTitle = useCallback((cardId: string, checklistId: string, title: string) => {
    setState(s => ({
      ...s,
      cards: {
        ...s.cards,
        [cardId]: {
          ...s.cards[cardId],
          checklists: s.cards[cardId].checklists.map(cl =>
            cl.id === checklistId ? { ...cl, title } : cl
          ),
        },
      },
    }));
  }, []);

  const deleteChecklist = useCallback((cardId: string, checklistId: string) => {
    setState(s => ({
      ...s,
      cards: {
        ...s.cards,
        [cardId]: {
          ...s.cards[cardId],
          checklists: s.cards[cardId].checklists.filter(cl => cl.id !== checklistId),
        },
      },
    }));
  }, []);

  /** Ein oder mehrere Elemente (z. B. eingefügte Zeilen) an eine Checkliste anhängen. */
  const addChecklistItem = useCallback((cardId: string, checklistId: string, text: string | string[]) => {
    const texts = (Array.isArray(text) ? text : [text]).map(t => t.trim()).filter(Boolean);
    if (!texts.length) return;
    const items: ChecklistItem[] = texts.map(t => ({ id: uuid(), text: t, completed: false }));
    setState(s => ({
      ...s,
      cards: {
        ...s.cards,
        [cardId]: {
          ...s.cards[cardId],
          checklists: s.cards[cardId].checklists.map(cl =>
            cl.id === checklistId ? { ...cl, items: [...cl.items, ...items] } : cl
          ),
        },
      },
    }));
    appendActivity(
      cardId,
      'checklist',
      texts.length === 1
        ? `hat „${texts[0]}“ zur Checkliste hinzugefügt`
        : `hat ${texts.length} Elemente zur Checkliste hinzugefügt`
    );
  }, [appendActivity]);

  const toggleChecklistItem = useCallback((cardId: string, checklistId: string, itemId: string) => {
    const prev = stateRef.current.cards[cardId]?.checklists
      .find(cl => cl.id === checklistId)
      ?.items.find(i => i.id === itemId);
    if (prev) {
      appendActivity(
        cardId,
        'checklist',
        prev.completed ? `hat „${prev.text}“ wieder geöffnet` : `hat „${prev.text}“ abgehakt`
      );
    }
    setState(s => ({
      ...s,
      cards: {
        ...s.cards,
        [cardId]: {
          ...s.cards[cardId],
          checklists: s.cards[cardId].checklists.map(cl =>
            cl.id === checklistId
              ? {
                  ...cl,
                  items: cl.items.map(item =>
                    item.id === itemId ? { ...item, completed: !item.completed } : item
                  ),
                }
              : cl
          ),
        },
      },
    }));
  }, [appendActivity]);

  const setChecklistItemAssignee = useCallback(
    (cardId: string, checklistId: string, itemId: string, person: Assignee | null) => {
      const prevItem = stateRef.current.cards[cardId]?.checklists
        .find(cl => cl.id === checklistId)
        ?.items.find(i => i.id === itemId);
      if (prevItem && (prevItem.assignee?.id ?? null) !== (person?.id ?? null)) {
        appendActivity(
          cardId,
          'assignee',
          person
            ? `hat „${prevItem.text}“ ${personName(person)} zugewiesen`
            : `hat die Zuweisung von „${prevItem.text}“ entfernt`
        );
      }
      setState(s => {
        const card = s.cards[cardId];
        if (!card) return s;

        const updatedChecklists = card.checklists.map(cl =>
          cl.id === checklistId
            ? {
                ...cl,
                items: cl.items.map(item =>
                  item.id === itemId ? { ...item, assignee: person } : item
                ),
              }
            : cl
        );

        // When assigning, also add the person to the card if not present.
        const cardAlreadyHas = person
          ? card.assignees.some(a => a.id === person.id)
          : true;
        const updatedAssignees =
          person && !cardAlreadyHas ? [...card.assignees, person] : card.assignees;

        return {
          ...s,
          cards: {
            ...s.cards,
            [cardId]: {
              ...card,
              checklists: updatedChecklists,
              assignees: updatedAssignees,
            },
          },
        };
      });
      // No notification on self-assignment via a todo, by the same reasoning
      // as `toggleCardAssignee` above.
    },
    [appendActivity]
  );

  const updateChecklistItemText = useCallback(
    (cardId: string, checklistId: string, itemId: string, text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      setState(s => ({
        ...s,
        cards: {
          ...s.cards,
          [cardId]: {
            ...s.cards[cardId],
            checklists: s.cards[cardId].checklists.map(cl =>
              cl.id === checklistId
                ? {
                    ...cl,
                    items: cl.items.map(item =>
                      item.id === itemId ? { ...item, text: trimmed } : item
                    ),
                  }
                : cl
            ),
          },
        },
      }));
    },
    []
  );

  const deleteChecklistItem = useCallback((cardId: string, checklistId: string, itemId: string) => {
    setState(s => ({
      ...s,
      cards: {
        ...s.cards,
        [cardId]: {
          ...s.cards[cardId],
          checklists: s.cards[cardId].checklists.map(cl =>
            cl.id === checklistId
              ? { ...cl, items: cl.items.filter(item => item.id !== itemId) }
              : cl
          ),
        },
      },
    }));
  }, []);

  /** Checklistenpunkt innerhalb einer Karte verschieben (auch zwischen Checklisten). */
  const moveChecklistItem = useCallback(
    (cardId: string, srcClId: string, destClId: string, srcIdx: number, destIdx: number) => {
      setState(s => {
        const card = s.cards[cardId];
        if (!card) return s;
        const src = card.checklists.find(cl => cl.id === srcClId);
        const dest = card.checklists.find(cl => cl.id === destClId);
        if (!src || !dest) return s;
        const srcItems = [...src.items];
        const [moved] = srcItems.splice(srcIdx, 1);
        if (!moved) return s;
        const destItems = srcClId === destClId ? srcItems : [...dest.items];
        destItems.splice(destIdx, 0, moved);
        return {
          ...s,
          cards: {
            ...s.cards,
            [cardId]: {
              ...card,
              checklists: card.checklists.map(cl =>
                cl.id === destClId
                  ? { ...cl, items: destItems }
                  : cl.id === srcClId
                    ? { ...cl, items: srcItems }
                    : cl
              ),
            },
          },
        };
      });
    },
    []
  );

  /** Reihenfolge der Checklisten einer Karte ändern. */
  const moveChecklist = useCallback((cardId: string, srcIdx: number, destIdx: number) => {
    setState(s => {
      const card = s.cards[cardId];
      if (!card) return s;
      const checklists = [...card.checklists];
      const [moved] = checklists.splice(srcIdx, 1);
      if (!moved) return s;
      checklists.splice(destIdx, 0, moved);
      return { ...s, cards: { ...s.cards, [cardId]: { ...card, checklists } } };
    });
  }, []);

  const moveCard = useCallback(
    (sourceListId: string, destListId: string, sourceIndex: number, destIndex: number) => {
      setState(s => {
        const sourceList = s.lists[sourceListId];
        const destList = s.lists[destListId];
        const newSourceCards = [...sourceList.cardIds];
        const [movedCardId] = newSourceCards.splice(sourceIndex, 1);

        if (sourceListId === destListId) {
          newSourceCards.splice(destIndex, 0, movedCardId);
          return {
            ...s,
            lists: { ...s.lists, [sourceListId]: { ...sourceList, cardIds: newSourceCards } },
          };
        }

        const newDestCards = [...destList.cardIds];
        newDestCards.splice(destIndex, 0, movedCardId);
        return {
          ...s,
          lists: {
            ...s.lists,
            [sourceListId]: { ...sourceList, cardIds: newSourceCards },
            [destListId]: { ...destList, cardIds: newDestCards },
          },
        };
      });
      // Verschieben per Drag & Drop in eine andere Liste protokollieren.
      const before = stateRef.current;
      const movedId = before.lists[sourceListId]?.cardIds[sourceIndex];
      const destTitle = before.lists[destListId]?.title ?? '';
      if (movedId && sourceListId !== destListId) {
        appendActivity(
          movedId,
          'moved',
          destTitle ? `hat diese Karte nach ${destTitle} verschoben` : 'hat diese Karte verschoben'
        );
      }
    },
    [appendActivity]
  );

  const moveList = useCallback((boardId: string, sourceIndex: number, destIndex: number) => {
    setState(s => {
      const board = s.boards[boardId];
      const newOrder = [...board.listOrder];
      const [movedListId] = newOrder.splice(sourceIndex, 1);
      newOrder.splice(destIndex, 0, movedListId);
      return {
        ...s,
        boards: { ...s.boards, [boardId]: { ...board, listOrder: newOrder } },
      };
    });
  }, []);

  return {
    state,
    loaded,
    createBoard,
    updateBoard,
    deleteBoard,
    createList,
    updateList,
    archiveList,
    createCard,
    updateCard,
    refreshCard,
    archiveCard,
    moveCardToList,
    moveCardToBoard,
    addCardComment,
    updateCardComment,
    deleteCardComment,
    toggleCardLabel,
    createBoardLabel,
    updateBoardLabel,
    deleteBoardLabel,
    toggleCardAssignee,
    addChecklist,
    updateChecklistTitle,
    deleteChecklist,
    addChecklistItem,
    toggleChecklistItem,
    deleteChecklistItem,
    moveChecklistItem,
    moveChecklist,
    updateChecklistItemText,
    setChecklistItemAssignee,
    moveCard,
    moveList,
    // Notifications
    notifications,
    setCurrentUser,
    markNotificationRead,
    markCardNotificationsRead,
    markAllNotificationsRead,
    clearAllNotifications,
  };
}
