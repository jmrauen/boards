import { useState } from 'react';
import type { AppState, Board, Card, Checklist, ChecklistItem, Label, List } from '../types';
import { DUE_LABEL, addDays, dueStatus, dueTone, formatDay, formatDueShort } from '../utils/dates';
import { labelStyle } from '../utils/color';
import { RepeatIcon } from './RepeatIcon';
import './MyTodos.css';

/*
 * „Meine Aufgaben“ auf der Startseite: offene Karten, denen ich zugewiesen
 * bin, und offene Checklistenpunkte, die mir zugewiesen sind — über alle Boards.
 */

interface TodoEntry {
  board: Board;
  list: List;
  /** Position des Stapels im Board (für die Sortierung nach Board). */
  listIndex: number;
  card: Card;
  /** Labels der Karte (aufgelöst aus den Board-Labels). */
  labels: Label[];
  /** Ich bin der Karte selbst zugewiesen. */
  cardAssigned: boolean;
  /** Mir zugewiesene, offene Checklistenpunkte dieser Karte. */
  items: { checklist: Checklist; item: ChecklistItem }[];
}

function collectMyTodos(state: AppState, userId: number): TodoEntry[] {
  const out: TodoEntry[] = [];
  for (const board of Object.values(state.boards)) {
    board.listOrder.forEach((listId, listIndex) => {
      const list = state.lists[listId];
      if (!list || list.archived) return;
      for (const cardId of list.cardIds) {
        const card = state.cards[cardId];
        if (!card || card.archived || card.completed) continue;
        const cardAssigned = card.assignees.some(a => a.id === userId);
        const items = card.checklists.flatMap(checklist =>
          checklist.items
            .filter(item => !item.completed && item.assignee?.id === userId)
            .map(item => ({ checklist, item }))
        );
        if (!cardAssigned && !items.length) continue;
        const labels = card.labelIds
          .map(id => board.labels?.find(l => l.id === id))
          .filter((l): l is Label => !!l);
        out.push({ board, list, listIndex, card, labels, cardAssigned, items });
      }
    });
  }
  return out;
}

// ─── Sortierung und Filter ─────────────────────────────────────────────────

type SortKey = 'due' | 'board' | 'title' | 'created';
type DueFilter = 'all' | 'urgent' | 'week' | 'dated' | 'undated';

interface ViewPrefs {
  sort: SortKey;
  boardId: string;
  /** Label-Name (kleingeschrieben); leer = alle. */
  label: string;
  due: DueFilter;
}

const DEFAULT_VIEW: ViewPrefs = { sort: 'due', boardId: '', label: '', due: 'all' };
const VIEW_KEY = 'boards-mytodos-view';

function readView(): ViewPrefs {
  try {
    return { ...DEFAULT_VIEW, ...(JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}') as Partial<ViewPrefs>) };
  } catch {
    return DEFAULT_VIEW;
  }
}

function writeView(v: ViewPrefs) {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(v));
  } catch {
    /* quota / privater Modus */
  }
}

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'due', label: 'Fälligkeit' },
  { value: 'board', label: 'Board und Stapel' },
  { value: 'title', label: 'Titel A–Z' },
  { value: 'created', label: 'Neueste zuerst' },
];

const DUE_OPTIONS: { value: DueFilter; label: string }[] = [
  { value: 'all', label: 'Alle' },
  { value: 'urgent', label: 'Überfällig, heute, morgen' },
  { value: 'week', label: 'Nächste 7 Tage (inkl. überfällig)' },
  { value: 'dated', label: 'Mit Fälligkeit' },
  { value: 'undated', label: 'Ohne Fälligkeit' },
];

const byTitle = (a: TodoEntry, b: TodoEntry) => a.card.title.localeCompare(b.card.title, 'de');
const byDue = (a: TodoEntry, b: TodoEntry) =>
  (a.card.dueDate ?? '9999-99-99').localeCompare(b.card.dueDate ?? '9999-99-99');
const byBoard = (a: TodoEntry, b: TodoEntry) =>
  a.board.title.localeCompare(b.board.title, 'de') || a.listIndex - b.listIndex;

function sortTodos(list: TodoEntry[], sort: SortKey): TodoEntry[] {
  const cmp: Record<SortKey, (a: TodoEntry, b: TodoEntry) => number> = {
    due: (a, b) => byDue(a, b) || byBoard(a, b) || byTitle(a, b),
    board: (a, b) => byBoard(a, b) || byDue(a, b) || byTitle(a, b),
    title: (a, b) => byTitle(a, b) || byDue(a, b),
    created: (a, b) => b.card.createdAt.localeCompare(a.card.createdAt) || byTitle(a, b),
  };
  return [...list].sort(cmp[sort]);
}

function matchesDue(card: Card, due: DueFilter): boolean {
  const d = card.dueDate;
  switch (due) {
    case 'all': return true;
    case 'dated': return !!d;
    case 'undated': return !d;
    case 'urgent': return !!d && d <= formatDay(addDays(new Date(), 1));
    case 'week': return !!d && d <= formatDay(addDays(new Date(), 7));
  }
}

function TodoLabels({ labels }: { labels: Label[] }) {
  if (!labels.length) return null;
  return (
    <span className="my-todo-labels">
      {labels.map(l => (
        <span
          key={l.id}
          className={`my-todo-label ${l.name.trim() ? '' : 'empty'}`}
          style={labelStyle(l.color)}
          title={l.name || undefined}
        >
          {l.name}
        </span>
      ))}
    </span>
  );
}

interface MyTodosProps {
  state: AppState;
  userId: number;
  onOpenCard: (boardId: string, cardId: string) => void;
  onCompleteCard: (cardId: string) => void;
  onToggleChecklistItem: (cardId: string, checklistId: string, itemId: string) => void;
}

/**
 * Runder Erledigt-Haken wie auf den Karten. Nach dem Klick kurz grün
 * anzeigen, dann erst abhaken — sonst verschwindet der Eintrag kommentarlos.
 */
function TodoCheck({ label, onDone }: { label: string; onDone: () => void }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={label}
      title={label}
      className={`todo-check ${done ? 'done' : ''}`}
      onClick={() => {
        if (done) return;
        setDone(true);
        window.setTimeout(onDone, 350);
      }}
    >
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    </button>
  );
}

export function MyTodos({ state, userId, onOpenCard, onCompleteCard, onToggleChecklistItem }: MyTodosProps) {
  const all = collectMyTodos(state, userId);
  const [view, setViewState] = useState<ViewPrefs>(readView);
  const [showFilters, setShowFilters] = useState(false);
  const setView = (patch: Partial<ViewPrefs>) =>
    setViewState(v => {
      const next = { ...v, ...patch };
      writeView(next);
      return next;
    });

  // Auswahllisten nur aus Boards/Labels, die in meinen Aufgaben vorkommen
  const boardOptions = [...new Map(all.map(t => [t.board.id, t.board])).values()].sort((a, b) =>
    a.title.localeCompare(b.title, 'de')
  );
  const labelOptions = [
    ...new Map(
      all.flatMap(t => t.labels).filter(l => l.name.trim()).map(l => [l.name.trim().toLowerCase(), l.name.trim()])
    ),
  ].sort((a, b) => a[1].localeCompare(b[1], 'de'));

  // Gespeicherte Auswahl, die es nicht mehr gibt, ignorieren
  const boardId = boardOptions.some(b => b.id === view.boardId) ? view.boardId : '';
  const label = labelOptions.some(([k]) => k === view.label) ? view.label : '';
  const activeFilters = [boardId, label, view.due !== 'all' ? view.due : ''].filter(Boolean).length;

  const todos = sortTodos(
    all.filter(
      t =>
        (!boardId || t.board.id === boardId) &&
        (!label || t.labels.some(l => l.name.trim().toLowerCase() === label)) &&
        matchesDue(t.card, view.due)
    ),
    view.sort
  );

  return (
    <section className="my-todos">
      <h2 className="my-todos-head">
        <span className="my-todos-icon">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 11l3 3 8-8" />
            <path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9" />
          </svg>
        </span>
        Meine Aufgaben
        {all.length > 0 && (
          <span className="my-todos-count" title={activeFilters ? `${todos.length} von ${all.length} sichtbar` : undefined}>
            {activeFilters ? `${todos.length}/${all.length}` : all.length}
          </span>
        )}
      </h2>

      {all.length > 0 && (
        <div className="my-todos-toolbar">
          <label className="my-todos-sort">
            <span>Sortieren</span>
            <select value={view.sort} onChange={e => setView({ sort: e.target.value as SortKey })}>
              {SORT_OPTIONS.map(o => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className={`my-todos-filter-btn ${activeFilters ? 'active' : ''}`}
            aria-expanded={showFilters}
            onClick={() => setShowFilters(s => !s)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 5h18l-7 8v6l-4-2v-4L3 5z" />
            </svg>
            Filter{activeFilters ? ` (${activeFilters})` : ''}
          </button>
        </div>
      )}

      {showFilters && all.length > 0 && (
        <div className="my-todos-filters">
          <label>
            <span>Board</span>
            <select value={boardId} onChange={e => setView({ boardId: e.target.value })}>
              <option value="">Alle Boards</option>
              {boardOptions.map(b => (
                <option key={b.id} value={b.id}>{b.title}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Label</span>
            <select value={label} onChange={e => setView({ label: e.target.value })} disabled={!labelOptions.length}>
              <option value="">{labelOptions.length ? 'Alle Labels' : 'Keine Labels'}</option>
              {labelOptions.map(([key, name]) => (
                <option key={key} value={key}>{name}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Fälligkeit</span>
            <select value={view.due} onChange={e => setView({ due: e.target.value as DueFilter })}>
              {DUE_OPTIONS.map(o => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </label>
          {activeFilters > 0 && (
            <button type="button" className="my-todos-reset" onClick={() => setView({ boardId: '', label: '', due: 'all' })}>
              Filter zurücksetzen
            </button>
          )}
        </div>
      )}

      {all.length === 0 ? (
        <p className="my-todos-empty">Dir ist gerade nichts zugewiesen.</p>
      ) : todos.length === 0 ? (
        <p className="my-todos-empty">Keine Aufgaben passen zum Filter.</p>
      ) : (
        <ul className="my-todos-list">
          {todos.map(t => {
            const status = t.card.dueDate ? dueStatus(t.card.dueDate) : null;
            const label = status ? DUE_LABEL[status] : null;
            return (
              <li key={t.card.id} className="my-todo">
                <div className="my-todo-main">
                  {t.cardAssigned ? (
                    <TodoCheck
                      label={`„${t.card.title}“ als erledigt markieren`}
                      onDone={() => onCompleteCard(t.card.id)}
                    />
                  ) : (
                    <span className="my-todo-check-spacer" aria-hidden="true" />
                  )}
                  <button className="my-todo-open" onClick={() => onOpenCard(t.board.id, t.card.id)}>
                    <span className="my-todo-title">{t.card.title}</span>
                    <span className="my-todo-where">
                      <span className="my-todo-dot" style={{ backgroundColor: t.board.background }} />
                      {t.board.title} · {t.list.title}
                    </span>
                  </button>
                  {((t.card.dueDate && status) || t.labels.length > 0) && (
                    <div className="my-todo-side">
                      {t.card.dueDate && status && (
                        <span
                          className={`my-todo-due tone-${dueTone(status)}`}
                          title={label ?? undefined}
                        >
                          {formatDueShort(t.card.dueDate)}
                          {t.card.recurrence && (
                            <span className="due-repeat" aria-label="wiederkehrend"> <RepeatIcon size={12} /></span>
                          )}
                        </span>
                      )}
                      <TodoLabels labels={t.labels} />
                    </div>
                  )}
                </div>
                {t.items.length > 0 && (
                  <ul className="my-todo-items">
                    {t.items.map(({ checklist, item }) => (
                      <li key={item.id}>
                        <TodoCheck
                          label={`„${item.text}“ als erledigt markieren`}
                          onDone={() => onToggleChecklistItem(t.card.id, checklist.id, item.id)}
                        />
                        <span className="my-todo-item-text">{item.text}</span>
                        <span className="my-todo-cl">{checklist.title}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
