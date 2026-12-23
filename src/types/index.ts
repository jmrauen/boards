export interface Label {
  id: string;
  name: string;
  color: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  completed: boolean;
  assignee?: Assignee | null;
}

export interface Checklist {
  id: string;
  title: string;
  items: ChecklistItem[];
}

/** Vorlage für eine Checkliste (pro Board). */
export interface ChecklistTemplate {
  id: string;
  title: string;
  /** Texte der Elemente, in dieser Reihenfolge. */
  items: string[];
}

export interface Assignee {
  id: number;
  firstName: string;
  lastName: string;
  imageUrl: string | null;
}

export interface CardComment {
  id: string;
  /** Display name of the author at write-time (snapshot — survives renames). */
  authorName: string;
  /** Optional ChurchTools person ID, when known. */
  authorId?: number | null;
  /** Optional avatar URL, when known. */
  authorImageUrl?: string | null;
  /** Markdown body. */
  body: string;
  createdAt: string;
  /** Set when the comment has been edited at least once. */
  editedAt?: string | null;
  /** Per @ erwähnte Personen (für Link und Tooltip in der Anzeige). */
  mentions?: Assignee[];
}

export type CardActivityKind =
  | 'created'
  | 'moved'
  | 'archived'
  | 'description'
  | 'comment'
  | 'title'
  | 'due'
  | 'completed'
  | 'assignee'
  | 'checklist';

export interface CardActivity {
  id: string;
  kind: CardActivityKind;
  /** Display name of the actor at the time of the event. */
  actorName: string;
  actorId?: number | null;
  actorImageUrl?: string | null;
  /** Human-readable message — pre-rendered so old entries stay stable. */
  message: string;
  createdAt: string;
}

/** Datei, Bild oder Link an einer Karte. Dateien liegen in der Wiki-Dateiablage des Boards. */
export interface CardAttachment {
  id: string;
  /** Datei-ID in ChurchTools (zum Löschen); null bei reinen Links. */
  fileId: number | null;
  name: string;
  /** Download-/Anzeige-URL. */
  url: string;
  /** Vorschaubild (nur bei Bildern). */
  imageUrl?: string | null;
  size?: number | null;
  isImage: boolean;
  /** Reiner Link (keine Datei im Wiki). */
  isLink?: boolean;
  createdAt: string;
  authorName?: string;
}

export type RecurrenceUnit = 'day' | 'week' | 'month' | 'year';

/**
 * Wiederkehrende Fälligkeit. Beim Abhaken bekommt die Karte das nächste Datum
 * und ist wieder offen. Wochentage: 0 = Montag … 6 = Sonntag.
 */
export type Recurrence =
  /** Feste Frist ab dem Tag der Erledigung, z. B. 2 Wochen danach. */
  | { kind: 'afterCompletion'; every: number; unit: RecurrenceUnit }
  /** Fester Rhythmus ab dem bisherigen Fälligkeitsdatum, z. B. alle 3 Monate. */
  | { kind: 'interval'; every: number; unit: RecurrenceUnit }
  /** An bestimmten Wochentagen, jede bzw. jede n-te Woche. */
  | { kind: 'weekly'; every: number; weekdays: number[] }
  /** Fester Tag im Monat (1–31, -1 = letzter Tag), jeden bzw. jeden n-ten Monat. */
  | { kind: 'monthDay'; every: number; day: number }
  /** n-ter Wochentag im Monat (1–4, -1 = letzter), z. B. jeden 1. Montag. */
  | { kind: 'monthWeekday'; every: number; week: number; weekday: number };

export interface Card {
  id: string;
  title: string;
  description: string;
  /** IDs of labels defined on the parent board. */
  labelIds: string[];
  checklists: Checklist[];
  dueDate: string | null;
  /** Wiederholung der Fälligkeit; fehlt/null = einmalig. */
  recurrence?: Recurrence | null;
  assignees: Assignee[];
  archived: boolean;
  /** Als erledigt abgehakt (Haken auf der Karte). Optional für ältere Daten. */
  completed?: boolean;
  createdAt: string;
  /** Comment thread on the card. Optional for backwards compat with stored boards. */
  comments?: CardComment[];
  /** Append-only activity log. Optional for backwards compat with stored boards. */
  activity?: CardActivity[];
  /** Angehängte Dateien und Bilder (Wiki-Dateiablage). */
  attachments?: CardAttachment[];
}

export interface List {
  id: string;
  title: string;
  cardIds: string[];
  archived: boolean;
  /** Hilfetext: was in diese Liste gehört (optional, kurz). */
  helpText?: string;
}

export interface Board {
  id: string;
  title: string;
  background: string;
  listOrder: string[];
  starred: boolean;
  createdAt: string;
  /** Labels available on this board — owned and edited at the board level. */
  labels: Label[];
  /** Optionales Hintergrundbild (https-URL); überlagert die Hintergrundfarbe. */
  backgroundImage?: string | null;
  /** Bildausschnitt als CSS-Position, z. B. "50% 30%". */
  backgroundPosition?: string | null;
  /** Liste, in die eine Karte beim Abhaken automatisch verschoben wird. */
  completedListId?: string | null;
  /** Wiki-Kategorie, in deren Seite „Dateiablage“ Uploads landen. */
  wikiCategoryId?: number | null;
  /** ChurchTools-Gruppe, der das Board zugeordnet ist (optional). */
  groupId?: number | null;
  groupName?: string | null;
  /** Erstes Bild-Anhang als Vorschau auf der Karte zeigen (Standard: an). */
  showCardCovers?: boolean;
  /** Vorlagen, aus denen sich Checklisten anlegen lassen. */
  checklistTemplates?: ChecklistTemplate[];
  /**
   * Personen mit Zugriff auf das Board (Recht „view custom data“), zuletzt
   * ermittelt von jemandem mit „Personen administrieren“. null = unbekannt.
   */
  accessPersons?: Assignee[] | null;
}

export type NotificationType = 'assigned' | 'due' | 'changed' | 'mention';

export interface Notification {
  id: string;
  type: NotificationType;
  /** Card the notification refers to, if any. */
  cardId: string;
  boardId: string;
  /** Snapshot — kept so the entry still makes sense if the card is later deleted/renamed. */
  cardTitle: string;
  boardTitle: string;
  message: string;
  /** Bezug innerhalb der Karte, z. B. die Kommentar-ID bei `mention`. */
  refId?: string;
  /** Display name of the person who triggered it (for `assigned` / `changed` / `mention`). */
  actorName?: string;
  createdAt: string;
  read: boolean;
}

export interface AppState {
  boards: Record<string, Board>;
  lists: Record<string, List>;
  cards: Record<string, Card>;
  /** Letzte übernommene Änderung aus ChurchTools (nur zur Laufzeit, siehe kvStore). */
  syncRev?: number;
}

export const DEFAULT_LABELS: Label[] = [
  { id: 'l1', name: 'Urgent', color: '#eb5a46' },
  { id: 'l2', name: 'Important', color: '#f2d600' },
  { id: 'l3', name: 'Feature', color: '#61bd4f' },
  { id: 'l4', name: 'Bug', color: '#c377e0' },
  { id: 'l5', name: 'Design', color: '#0079bf' },
  { id: 'l6', name: 'Research', color: '#ff9f1a' },
];

export const BOARD_BACKGROUNDS = [
  '#0079bf',
  '#d29034',
  '#519839',
  '#b04632',
  '#89609e',
  '#cd5a91',
  '#4bbf6b',
  '#00aecc',
  '#838c91',
];

/** Trello-style palette for board labels. */
export const LABEL_COLORS = [
  '#61bd4f', // green
  '#f2d600', // yellow
  '#ff9f1a', // orange
  '#eb5a46', // red
  '#c377e0', // purple
  '#0079bf', // blue
  '#00c2e0', // sky
  '#51e898', // lime
  '#ff78cb', // pink
  '#344563', // dark
  '#b3bac5', // grey
];
