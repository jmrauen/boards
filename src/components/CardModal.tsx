import { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Card, CardActivity, CardComment, ChecklistTemplate, Label, Assignee, ChecklistItem } from '../types';
import { ChecklistTemplatesDialog } from './ChecklistTemplatesDialog';
import { DragDropContext, Draggable, Droppable, type DropResult } from '@hello-pangea/dnd';
import { ChecklistSection } from './ChecklistSection';
import { AssigneePicker } from './AssigneePicker';
import { ConfirmDialog } from './ConfirmDialog';
import { useEscape } from '../utils/useEscape';
import { labelStyle } from '../utils/color';
import { isWebUrl, markdownUrlTransform } from '../utils/links';
import { MarkdownEditor } from './MarkdownEditor';
import { DueDatePicker } from './DueDatePicker';
import { dueStatus, dueTone, DUE_LABEL, formatDueLong } from '../utils/dates';
import { describeRecurrence } from '../utils/recurrence';
import { RepeatIcon } from './RepeatIcon';
import { LabelPicker } from './LabelPicker';
import { Avatar, PersonAvatar } from './Avatar';
import { usePersonImages } from '../utils/personImages';
import { Portal } from './Portal';
import { AttachmentsSection } from './AttachmentsSection';
import { MentionTextarea } from './MentionTextarea';
import { mentionsIn } from '../utils/mentions';
import { CommentMarkdown } from './CommentMarkdown';
import { MoveCardDialog, type MoveTarget } from './MoveCardDialog';

interface CardModalProps {
  card: Card;
  /** Nur ansehen: alle Bearbeitungsmöglichkeiten ausblenden. */
  readOnly?: boolean;
  listId: string;
  listTitle: string;
  /** All non-archived lists on this board, so the header dropdown can move the card. */
  availableLists: Array<{ id: string; title: string }>;
  /** Labels defined on the parent board — source of truth for the picker. */
  boardLabels: Label[];
  /** Checklisten-Vorlagen des Boards. */
  checklistTemplates?: ChecklistTemplate[];
  /** Vorlagen des Boards ändern (fehlt = nicht erlaubt). */
  onUpdateChecklistTemplates?: (templates: ChecklistTemplate[]) => void;
  /** Wiki-Kategorie des Boards für Anhänge (null = keine Uploads). */
  wikiCategoryId?: number | null;
  /** Name des angemeldeten Users (für „hochgeladen von“). */
  currentUserName?: string;
  /** Zuletzt zugewiesene Personen dieses Boards (Vorschläge). */
  boardPeople?: Assignee[];
  onClose: () => void;
  onUpdate: (updates: Partial<Card>) => void;
  onMoveToList: (destListId: string) => void;
  /** Andere Boards, in die die Karte verschoben werden darf. */
  moveTargets?: MoveTarget[];
  onMoveToBoard?: (boardId: string, listId: string) => void;
  /** `mentions`: per @ erwähnte Personen, deren Erwähnung im Text steht. */
  onAddComment: (body: string, mentions: Assignee[]) => void;
  onUpdateComment: (commentId: string, body: string) => void;
  onDeleteComment: (commentId: string) => void;
  onArchive: () => void;
  onToggleLabel: (labelId: string) => void;
  onCreateBoardLabel: (name: string, color: string) => string;
  onUpdateBoardLabel: (labelId: string, updates: Partial<Label>) => void;
  onDeleteBoardLabel: (labelId: string) => void;
  onToggleAssignee: (
    person: Assignee
  ) => { changed: boolean; blockedBy: ChecklistItem[] };
  onAddChecklist: (title: string, items?: string[]) => string;
  onUpdateChecklistTitle: (checklistId: string, title: string) => void;
  onDeleteChecklist: (checklistId: string) => void;
  onAddChecklistItem: (checklistId: string, text: string | string[]) => void;
  onToggleChecklistItem: (checklistId: string, itemId: string) => void;
  onDeleteChecklistItem: (checklistId: string, itemId: string) => void;
  onMoveChecklistItem: (srcClId: string, destClId: string, srcIdx: number, destIdx: number) => void;
  onMoveChecklist: (srcIdx: number, destIdx: number) => void;
  onUpdateChecklistItemText: (checklistId: string, itemId: string, text: string) => void;
  onSetChecklistItemAssignee: (
    checklistId: string,
    itemId: string,
    person: Assignee | null
  ) => void;
}

type ChipPopover = null | 'add' | 'labels' | 'date' | 'duePill' | 'checklist';

/** Muss zur Dauer von cm-modal-out in CardModal.css passen. */
const CLOSE_ANIMATION_MS = 150;

const SHOW_DETAILS_KEY = 'boards-card-show-details';

function readShowDetails(): boolean {
  try {
    return localStorage.getItem(SHOW_DETAILS_KEY) === '1';
  } catch {
    return false;
  }
}

export function CardModal({
  card,
  readOnly = false,
  listId,
  listTitle,
  availableLists,
  boardLabels,
  checklistTemplates = [],
  onUpdateChecklistTemplates,
  wikiCategoryId = null,
  currentUserName,
  boardPeople = [],
  onClose,
  onUpdate,
  onMoveToList,
  moveTargets = [],
  onMoveToBoard,
  onAddComment,
  onUpdateComment,
  onDeleteComment,
  onArchive,
  onToggleLabel,
  onCreateBoardLabel,
  onUpdateBoardLabel,
  onDeleteBoardLabel,
  onToggleAssignee,
  onAddChecklist,
  onUpdateChecklistTitle,
  onDeleteChecklist,
  onAddChecklistItem,
  onToggleChecklistItem,
  onDeleteChecklistItem,
  onMoveChecklistItem,
  onMoveChecklist,
  onUpdateChecklistItemText,
  onSetChecklistItemAssignee,
}: CardModalProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description);
  const [editingDesc, setEditingDesc] = useState(false);
  const [activeChip, setActiveChip] = useState<ChipPopover>(null);
  const [newChecklistTitle, setNewChecklistTitle] = useState('Checkliste');
  /** Gewählte Vorlage im „Checkliste“-Popover ('' = leere Checkliste). */
  const [checklistTemplateId, setChecklistTemplateId] = useState('');
  const [showTemplatesDialog, setShowTemplatesDialog] = useState(false);
  const selectedTemplate = checklistTemplates.find(t => t.id === checklistTemplateId);
  const [showArchiveConfirm, setShowArchiveConfirm] = useState(false);
  const [showListMenu, setShowListMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showMoveBoard, setShowMoveBoard] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentMentions, setCommentMentions] = useState<Assignee[]>([]);
  const [editingComment, setEditingComment] = useState<string | null>(null);
  const [editingCommentDraft, setEditingCommentDraft] = useState('');

  const listMenuRef = useRef<HTMLDivElement>(null);
  const dateChipRef = useRef<HTMLButtonElement>(null);
  const addChipRef = useRef<HTMLButtonElement>(null);
  const labelsChipRef = useRef<HTMLButtonElement>(null);
  const duePillRef = useRef<HTMLButtonElement>(null);

  // Schließen mit Animation: erst ausblenden, dann wirklich schließen.
  const [closing, setClosing] = useState(false);
  const requestClose = () => {
    if (closing) return;
    setClosing(true);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.setTimeout(onClose, reduced ? 0 : CLOSE_ANIMATION_MS);
  };

  // Esc: zuerst offene Menüs/Popover schließen, dann die Karte.
  useEscape(() => {
    if (showListMenu || showMoreMenu) {
      setShowListMenu(false);
      setShowMoreMenu(false);
    } else if (activeChip) {
      setActiveChip(null);
    } else {
      requestClose();
    }
  });
  const moreMenuRef = useRef<HTMLDivElement>(null);

  // Close header menus when clicking outside.
  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (showListMenu && listMenuRef.current && !listMenuRef.current.contains(e.target as Node)) {
        setShowListMenu(false);
      }
      if (showMoreMenu && moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false);
      }
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [showListMenu, showMoreMenu]);

  /** Wrap onToggleAssignee so the UI surfaces a clear message when removal
   *  is blocked by open todos. */
  const handleToggleAssignee = (person: Assignee) => {
    const result = onToggleAssignee(person);
    if (!result.changed && result.blockedBy.length > 0) {
      const list = result.blockedBy.map(i => `  • ${i.text}`).join('\n');
      alert(
        `${person.firstName} ${person.lastName} kann nicht entfernt werden – ` +
          `die Person ist noch bei ${result.blockedBy.length} offenen Todo(s) eingeteilt:\n\n${list}\n\n` +
          'Hake die Todos ab oder weise dort jemand anderen zu.'
      );
    }
  };

  const handleAddChecklist = () => {
    const t = newChecklistTitle.trim();
    if (!t) return;
    onAddChecklist(t, selectedTemplate?.items);
    setNewChecklistTitle('Checkliste');
    setChecklistTemplateId('');
    setActiveChip(null);
  };

  /** Checkliste als Vorlage speichern; gleichnamige Vorlage auf Nachfrage ersetzen. */
  const saveChecklistAsTemplate = (title: string, items: string[]) => {
    if (!onUpdateChecklistTemplates) return;
    const existing = checklistTemplates.find(t => t.title.trim().toLowerCase() === title.trim().toLowerCase());
    if (existing) {
      if (!confirm(`Es gibt schon eine Vorlage „${existing.title}“. Ersetzen?`)) return;
      onUpdateChecklistTemplates(
        checklistTemplates.map(t => (t.id === existing.id ? { ...t, title, items } : t))
      );
    } else {
      onUpdateChecklistTemplates([...checklistTemplates, { id: crypto.randomUUID(), title, items }]);
    }
  };

  const cardLabels = useMemo(
    () => card.labelIds.map(id => boardLabels.find(l => l.id === id)).filter(Boolean) as Label[],
    [card.labelIds, boardLabels]
  );

  const comments = card.comments ?? [];
  // Synthesise a "created" entry for legacy cards stored before activity logging
  // landed — keeps the feed informative without a data migration.
  const activity: CardActivity[] = useMemo(() => {
    const real = card.activity ?? [];
    if (real.length > 0) return real;
    if (!card.createdAt) return real;
    const synthetic: CardActivity = {
      id: `synthetic-${card.id}`,
      kind: 'created',
      actorName: 'Jemand',
      message: listTitle
        ? `hat diese Karte zu ${listTitle} hinzugefügt`
        : 'hat diese Karte erstellt',
      createdAt: card.createdAt,
    };
    return [synthetic];
  }, [card.activity, card.createdAt, card.id, listTitle]);

  // Aktivitäten („Details“) sind standardmäßig ausgeblendet; die Wahl merkt sich der Browser.
  const [showDetails, setShowDetailsState] = useState(() => readShowDetails());
  const setShowDetails = (v: boolean) => {
    setShowDetailsState(v);
    try {
      if (v) localStorage.setItem(SHOW_DETAILS_KEY, '1');
      else localStorage.removeItem(SHOW_DETAILS_KEY);
    } catch {
      /* privater Modus */
    }
  };

  // Comments + activity, newest first.
  const feed = useMemo(() => {
    type Entry =
      | { kind: 'comment'; ts: string; comment: CardComment }
      | { kind: 'activity'; ts: string; activity: CardActivity };
    const items: Entry[] = [
      ...comments.map(c => ({ kind: 'comment' as const, ts: c.createdAt, comment: c })),
      ...(showDetails
        ? activity.map(a => ({ kind: 'activity' as const, ts: a.createdAt, activity: a }))
        : []),
    ];
    items.sort((a, b) => b.ts.localeCompare(a.ts));
    return items;
  }, [comments, activity, showDetails]);

  const handleChecklistDragEnd = (result: DropResult) => {
    const { source, destination, type } = result;
    if (!destination) return;
    if (source.droppableId === destination.droppableId && source.index === destination.index) return;
    if (type === 'checklist') {
      onMoveChecklist(source.index, destination.index);
    } else {
      onMoveChecklistItem(source.droppableId, destination.droppableId, source.index, destination.index);
    }
  };

  return (
    <Portal>
      <div className={`modal-overlay cm-overlay${closing ? ' closing' : ''}`} onClick={requestClose}>
        <div className="modal card-modal v2" onClick={e => e.stopPropagation()}>
          {/* ── Top bar ───────────────────────────────────────────── */}
          <div className="cm-topbar">
            <div className="cm-topbar-left">
              <div className="cm-list-selector" ref={listMenuRef}>
                <button
                  className={`cm-list-chip${readOnly ? ' readonly' : ''}`}
                  onClick={() => !readOnly && setShowListMenu(v => !v)}
                  title={readOnly ? undefined : 'Liste wechseln'}
                  disabled={readOnly}
                >
                  <span>{listTitle}</span>
                  {!readOnly && <span className="cm-caret">▾</span>}
                </button>
                {showListMenu && !readOnly && (
                  <div className="cm-menu">
                    {availableLists.map(l => (
                      <button
                        key={l.id}
                        className={`cm-menu-item ${l.id === listId ? 'active' : ''}`}
                        onClick={() => {
                          if (l.id !== listId) onMoveToList(l.id);
                          setShowListMenu(false);
                        }}
                      >
                        {l.title}
                        {l.id === listId && <span className="cm-menu-check">✓</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="cm-topbar-right">
              {!readOnly && (
              <div className="cm-more-menu" ref={moreMenuRef}>
                <button
                  className="cm-icon-btn"
                  title="Mehr"
                  onClick={() => setShowMoreMenu(v => !v)}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="5" cy="12" r="2" />
                    <circle cx="12" cy="12" r="2" />
                    <circle cx="19" cy="12" r="2" />
                  </svg>
                </button>
                {showMoreMenu && (
                  <div className="cm-menu cm-menu-right">
                    {onMoveToBoard && moveTargets.length > 0 && (
                      <button
                        className="cm-menu-item"
                        onClick={() => {
                          setShowMoreMenu(false);
                          setShowMoveBoard(true);
                        }}
                      >
                        ↪ In anderes Board …
                      </button>
                    )}
                    <button
                      className="cm-menu-item danger"
                      onClick={() => {
                        setShowMoreMenu(false);
                        setShowArchiveConfirm(true);
                      }}
                    >
                      📦 Archivieren
                    </button>
                  </div>
                )}
              </div>
              )}
              <button className="cm-icon-btn" onClick={requestClose} title="Schließen" aria-label="Schließen">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 6L6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          {/* ── Body: 2-column layout ─────────────────────────────── */}
          <div className="cm-body">
            <div className="cm-main">
              {/* Title row */}
              <div className="cm-title-row">
                <button
                  type="button"
                  className={`cm-status-dot ${card.completed ? 'completed' : ''}`}
                  role="checkbox"
                  aria-checked={!!card.completed}
                  aria-label={card.completed ? 'Als nicht erledigt markieren' : 'Als erledigt markieren'}
                  title={readOnly ? (card.completed ? 'Erledigt' : 'Offen') : card.completed ? 'Als nicht erledigt markieren' : 'Als erledigt markieren'}
                  disabled={readOnly}
                  onClick={() => onUpdate({ completed: !card.completed })}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                </button>
                {editingTitle ? (
                  <input
                    className="cm-title-input"
                    autoFocus
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    onBlur={() => {
                      if (title.trim()) onUpdate({ title: title.trim() });
                      setEditingTitle(false);
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        if (title.trim()) onUpdate({ title: title.trim() });
                        setEditingTitle(false);
                      }
                      if (e.key === 'Escape') {
                        setTitle(card.title);
                        setEditingTitle(false);
                      }
                    }}
                  />
                ) : (
                  <h2 className={`cm-title${readOnly ? ' readonly' : ''}`} onClick={() => {
                    if (readOnly) return;
                    // Der Titel kann inzwischen von jemand anderem geändert worden sein.
                    setTitle(card.title);
                    setEditingTitle(true);
                  }}>
                    {card.title}
                  </h2>
                )}
              </div>

              {/* Action chips */}
              {!readOnly && (
              <div className="cm-chip-row">
                <div className="cm-chip-wrap">
                  <button
                    ref={addChipRef}
                    className="cm-chip"
                    onClick={() => setActiveChip(activeChip === 'add' ? null : 'add')}
                  >
                    <span className="cm-chip-icon">＋</span> Hinzufügen
                  </button>
                  {activeChip === 'add' && (
                    <AssigneePicker
                      anchorRef={addChipRef}
                      recent={boardPeople}
                      selected={card.assignees}
                      onToggle={handleToggleAssignee}
                      onClose={() => setActiveChip(null)}
                    />
                  )}
                </div>

                <div className="cm-chip-wrap">
                  <button
                    ref={labelsChipRef}
                    className="cm-chip"
                    onClick={() => setActiveChip(activeChip === 'labels' ? null : 'labels')}
                  >
                    <span className="cm-chip-icon">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M21.41 11.58l-9-9A2 2 0 0 0 11 2H4a2 2 0 0 0-2 2v7a2 2 0 0 0 .59 1.42l9 9a2 2 0 0 0 2.83 0l7-7a2 2 0 0 0-.01-2.84zM6.5 8A1.5 1.5 0 1 1 8 6.5 1.5 1.5 0 0 1 6.5 8z" />
                      </svg>
                    </span>{' '}
                    Labels
                  </button>
                  {activeChip === 'labels' && (
                    <LabelPicker
                      anchorRef={labelsChipRef}
                      boardLabels={boardLabels}
                      selectedIds={card.labelIds}
                      onToggle={onToggleLabel}
                      onCreate={onCreateBoardLabel}
                      onUpdate={onUpdateBoardLabel}
                      onDelete={onDeleteBoardLabel}
                      onClose={() => setActiveChip(null)}
                    />
                  )}
                </div>

                <div className="cm-chip-wrap">
                  <button
                    ref={dateChipRef}
                    className="cm-chip"
                    data-due-trigger
                    onClick={() => setActiveChip(activeChip === 'date' ? null : 'date')}
                  >
                    <span className="cm-chip-icon">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 7v5l3 2" />
                      </svg>
                    </span>{' '}
                    Datum
                  </button>
                  {activeChip === 'date' && (
                    <DueDatePicker
                      anchorRef={dateChipRef}
                      value={card.dueDate}
                      onChange={dueDate => onUpdate({ dueDate })}
                      recurrence={card.recurrence}
                      onRecurrenceChange={onUpdate}
                      onClose={() => setActiveChip(null)}
                    />
                  )}
                </div>

                <div className="cm-chip-wrap">
                  <button
                    className="cm-chip"
                    onClick={() => setActiveChip(activeChip === 'checklist' ? null : 'checklist')}
                  >
                    <span className="cm-chip-icon">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="4" width="18" height="16" rx="2" />
                        <path d="M8 10l2 2 4-4" />
                      </svg>
                    </span>{' '}
                    Checkliste
                  </button>
                  {activeChip === 'checklist' && (
                    <div className="add-checklist-form popover-form">
                      {checklistTemplates.length > 0 && (
                        <>
                          <label htmlFor="checklist-template">Vorlage</label>
                          <select
                            id="checklist-template"
                            className="checklist-template-select"
                            value={checklistTemplateId}
                            onChange={e => {
                              const tpl = checklistTemplates.find(t => t.id === e.target.value);
                              setChecklistTemplateId(e.target.value);
                              setNewChecklistTitle(tpl ? tpl.title : 'Checkliste');
                            }}
                          >
                            <option value="">– keine (leere Checkliste) –</option>
                            {checklistTemplates.map(t => (
                              <option key={t.id} value={t.id}>
                                {t.title} ({t.items.length})
                              </option>
                            ))}
                          </select>
                        </>
                      )}
                      <label>Titel der Checkliste</label>
                      <input
                        autoFocus
                        value={newChecklistTitle}
                        onChange={e => setNewChecklistTitle(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') handleAddChecklist();
                          if (e.key === 'Escape') setActiveChip(null);
                        }}
                        placeholder="z.B. Aufgaben"
                      />
                      {selectedTemplate && selectedTemplate.items.length > 0 && (
                        <ul className="checklist-template-preview">
                          {selectedTemplate.items.slice(0, 5).map((text, i) => (
                            <li key={i}>{text}</li>
                          ))}
                          {selectedTemplate.items.length > 5 && (
                            <li className="more">… und {selectedTemplate.items.length - 5} weitere</li>
                          )}
                        </ul>
                      )}
                      <div className="add-check-actions">
                        <button className="btn-primary" onClick={handleAddChecklist}>Hinzufügen</button>
                        <button className="btn-cancel" onClick={() => setActiveChip(null)}>Abbrechen</button>
                      </div>
                      {onUpdateChecklistTemplates && (
                        <button
                          type="button"
                          className="checklist-templates-manage"
                          onClick={() => {
                            setActiveChip(null);
                            setShowTemplatesDialog(true);
                          }}
                        >
                          Vorlagen verwalten …
                        </button>
                      )}
                    </div>
                  )}
                  {showTemplatesDialog && onUpdateChecklistTemplates && (
                    <ChecklistTemplatesDialog
                      templates={checklistTemplates}
                      onSave={onUpdateChecklistTemplates}
                      onClose={() => setShowTemplatesDialog(false)}
                    />
                  )}
                </div>
              </div>
              )}

              {/* Labels chips display */}
              {cardLabels.length > 0 && (
                <div className="cm-labels-display">
                  {cardLabels.map(l => (
                    <span key={l.id} className="card-label" style={labelStyle(l.color)}>
                      {l.name}
                    </span>
                  ))}
                </div>
              )}

              {/* Assignees display */}
              {card.assignees.length > 0 && (
                <section className="cm-section">
                  <h4 className="cm-section-title">Mitglieder</h4>
                  <div className="assignee-row">
                    {card.assignees.map(a => {
                      const blockingCount = card.checklists.reduce(
                        (sum, cl) =>
                          sum + cl.items.filter(i => !i.completed && i.assignee?.id === a.id).length,
                        0
                      );
                      const tooltip =
                        blockingCount > 0
                          ? `${a.firstName} ${a.lastName} hat ${blockingCount} offene Todo(s) – erst dort entfernen oder abhaken`
                          : `${a.firstName} ${a.lastName} entfernen`;
                      return (
                        <button
                          key={a.id}
                          className={`assignee-chip ${blockingCount > 0 ? 'locked' : ''}${readOnly ? ' readonly' : ''}`}
                          title={readOnly ? `${a.firstName} ${a.lastName}` : tooltip}
                          disabled={readOnly}
                          onClick={() => handleToggleAssignee(a)}
                        >
                          <Avatar person={a} />
                          <span>{a.firstName} {a.lastName}</span>
                          {!readOnly && <span className="assignee-remove">{blockingCount > 0 ? '🔒' : '✕'}</span>}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Due date display */}
              {card.dueDate && (
                <section className="cm-section">
                  <h4 className="cm-section-title">Fälligkeitsdatum</h4>
                  <div className="due-date-display">
                    <button
                      type="button"
                      ref={duePillRef}
                      data-due-trigger
                      className={`due-date-pill due-${dueTone(dueStatus(card.dueDate, card.completed))}`}
                      title={readOnly ? undefined : 'Fälligkeitsdatum ändern'}
                      disabled={readOnly}
                      onClick={() => setActiveChip(activeChip === 'duePill' ? null : 'duePill')}
                    >
                      {formatDueLong(card.dueDate)}
                      {DUE_LABEL[dueStatus(card.dueDate, card.completed)] && (
                        <span className={`due-tag due-${dueTone(dueStatus(card.dueDate, card.completed))}`}>
                          {DUE_LABEL[dueStatus(card.dueDate, card.completed)]}
                        </span>
                      )}
                      {!readOnly && (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M6 9l6 6 6-6" />
                        </svg>
                      )}
                    </button>
                    {card.recurrence && (
                      <span className="due-recurrence" title="Wiederholung">
                        <RepeatIcon size={15} /> {describeRecurrence(card.recurrence)}
                      </span>
                    )}
                    {activeChip === 'duePill' && (
                      <DueDatePicker
                        anchorRef={duePillRef}
                        value={card.dueDate}
                        onChange={dueDate => onUpdate({ dueDate })}
                        recurrence={card.recurrence}
                        onRecurrenceChange={onUpdate}
                        onClose={() => setActiveChip(null)}
                      />
                    )}
                  </div>
                </section>
              )}

              {/* Description */}
              <section className="cm-section">
                <div className="cm-section-header">
                  <h4 className="cm-section-title">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M4 5h16v2H4V5zm0 4h16v2H4V9zm0 4h10v2H4v-2z" />
                    </svg>{' '}
                    Beschreibung
                  </h4>
                  {!editingDesc && card.description && !readOnly && (
                    <button
                      className="cm-section-action"
                      onClick={() => {
                        setDescription(card.description);
                        setEditingDesc(true);
                      }}
                    >
                      Bearbeiten
                    </button>
                  )}
                </div>
                {editingDesc ? (
                  <div>
                    <MarkdownEditor
                      autoFocus
                      value={description}
                      onChange={setDescription}
                      placeholder="Detailliertere Beschreibung hinzufügen…"
                      onSubmit={() => {
                        onUpdate({ description });
                        setEditingDesc(false);
                      }}
                    />
                    <div className="desc-actions">
                      <button
                        className="btn-primary"
                        onClick={() => {
                          onUpdate({ description });
                          setEditingDesc(false);
                        }}
                      >
                        Speichern
                      </button>
                      <button
                        className="btn-cancel"
                        onClick={() => {
                          setDescription(card.description);
                          setEditingDesc(false);
                        }}
                      >
                        Abbrechen
                      </button>
                    </div>
                  </div>
                ) : card.description ? (
                  <div
                    className={`desc-display${readOnly ? ' readonly' : ''}`}
                    onClick={() => {
                      if (readOnly) return;
                      setDescription(card.description);
                      setEditingDesc(true);
                    }}
                    title={readOnly ? undefined : 'Klicken zum Bearbeiten'}
                  >
                    <div className="desc-markdown">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        urlTransform={markdownUrlTransform}
                        components={{
                          // Links öffnen sich in einem neuen Fenster (App-Links
                          // direkt in der App) und schalten die Beschreibung
                          // nicht in den Bearbeiten-Modus.
                          a: ({ href, children }) => (
                            <a
                              href={href}
                              {...(isWebUrl(href) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                              onClick={e => e.stopPropagation()}
                            >
                              {children}
                            </a>
                          ),
                        }}
                      >
                        {card.description}
                      </ReactMarkdown>
                    </div>
                  </div>
                ) : readOnly ? (
                  <p className="cm-readonly-empty">Keine Beschreibung.</p>
                ) : (
                  <button
                    className="desc-empty-btn"
                    onClick={() => {
                      setDescription('');
                      setEditingDesc(true);
                    }}
                  >
                    Detailliertere Beschreibung hinzufügen…
                  </button>
                )}
              </section>

              <AttachmentsSection
                attachments={card.attachments ?? []}
                wikiCategoryId={wikiCategoryId}
                readOnly={readOnly}
                authorName={currentUserName || undefined}
                onChange={attachments => onUpdate({ attachments })}
              />

              {/* Checklists — Punkte und ganze Checklisten per Drag & Drop sortierbar */}
              <DragDropContext onDragEnd={handleChecklistDragEnd}>
                <Droppable droppableId="checklists" type="checklist">
                  {provided => (
                    <div ref={provided.innerRef} {...provided.droppableProps}>
                      {card.checklists.map((checklist, index) => (
                        <Draggable key={checklist.id} draggableId={`cl-${checklist.id}`} index={index} isDragDisabled={readOnly}>
                          {(drag, snapshot) => (
                            <div
                              ref={drag.innerRef}
                              {...drag.draggableProps}
                              className={`checklist-draggable${snapshot.isDragging ? ' dragging' : ''}`}
                            >
                              <ChecklistSection
                                boardPeople={boardPeople}
                                checklist={checklist}
                                readOnly={readOnly}
                                dragHandleProps={drag.dragHandleProps}
                                onUpdateTitle={(t) => onUpdateChecklistTitle(checklist.id, t)}
                                onDelete={() => onDeleteChecklist(checklist.id)}
                                onSaveAsTemplate={
                                  onUpdateChecklistTemplates
                                    ? () => saveChecklistAsTemplate(checklist.title, checklist.items.map(i => i.text))
                                    : undefined
                                }
                                onAddItem={(text) => onAddChecklistItem(checklist.id, text)}
                                onToggleItem={(itemId) => onToggleChecklistItem(checklist.id, itemId)}
                                onDeleteItem={(itemId) => onDeleteChecklistItem(checklist.id, itemId)}
                                onUpdateItemText={(itemId, text) => onUpdateChecklistItemText(checklist.id, itemId, text)}
                                onSetItemAssignee={(itemId, person) =>
                                  onSetChecklistItemAssignee(checklist.id, itemId, person)
                                }
                              />
                            </div>
                          )}
                        </Draggable>
                      ))}
                      {provided.placeholder}
                    </div>
                  )}
                </Droppable>
              </DragDropContext>
            </div>

            {/* ── Right column: comments + activity ───────────────── */}
            <aside className="cm-aside">
              <div className="cm-aside-header">
                <h4 className="cm-aside-title">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  </svg>{' '}
                  Kommentare und Aktivität
                </h4>
                <button
                  className={`cm-details-toggle${showDetails ? ' active' : ''}`}
                  onClick={() => setShowDetails(!showDetails)}
                  aria-pressed={showDetails}
                  title={showDetails ? 'Details ausblenden: nur Kommentare zeigen' : 'Details anzeigen: auch Aktivitäten (Verschieben, Änderungen …)'}
                >
                  {showDetails ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M17.94 17.94A10.1 10.1 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94M9.9 4.24A9.1 9.1 0 0 1 12 4c6.5 0 10 7 10 7a18.6 18.6 0 0 1-2.16 3.19M1 1l22 22" />
                    </svg>
                  )}
                  Details
                </button>
              </div>

              {/* Comment composer */}
              {!readOnly && (
              <div className="cm-comment-composer">
                <MentionTextarea
                  className="cm-comment-input"
                  value={commentDraft}
                  onChange={setCommentDraft}
                  suggestions={[...card.assignees, ...boardPeople]}
                  mentions={commentMentions}
                  onMentionsChange={setCommentMentions}
                  placeholder="Kommentar schreiben … (@ erwähnt jemanden)"
                  rows={commentDraft ? 3 : 1}
                />
                {commentDraft.trim() && (
                  <div className="cm-comment-actions">
                    <button
                      className="btn-primary"
                      onClick={() => {
                        onAddComment(commentDraft, mentionsIn(commentDraft, commentMentions));
                        setCommentDraft('');
                        setCommentMentions([]);
                      }}
                    >
                      Speichern
                    </button>
                    <button className="btn-cancel" onClick={() => { setCommentDraft(''); setCommentMentions([]); }}>
                      Abbrechen
                    </button>
                  </div>
                )}
              </div>
              )}

              {/* Feed */}
              <div className="cm-feed">
                {feed
                  .map(item => {
                    if (item.kind === 'comment') {
                      const c = item.comment;
                      const isEditing = editingComment === c.id;
                      return (
                        <div key={c.id} className="cm-feed-item">
                          <CommentAvatar name={c.authorName} personId={c.authorId} imageUrl={c.authorImageUrl} />
                          <div className="cm-feed-body">
                            <div className="cm-feed-meta">
                              <strong>{c.authorName}</strong>
                              <span className="cm-feed-time">{formatRelative(c.createdAt)}</span>
                              {c.editedAt && <span className="cm-feed-edited"> (bearbeitet)</span>}
                            </div>
                            {isEditing ? (
                              <div>
                                <textarea
                                  className="cm-comment-input"
                                  autoFocus
                                  value={editingCommentDraft}
                                  onChange={e => setEditingCommentDraft(e.target.value)}
                                  rows={3}
                                />
                                <div className="cm-comment-actions">
                                  <button
                                    className="btn-primary"
                                    onClick={() => {
                                      onUpdateComment(c.id, editingCommentDraft);
                                      setEditingComment(null);
                                    }}
                                  >
                                    Speichern
                                  </button>
                                  <button className="btn-cancel" onClick={() => setEditingComment(null)}>
                                    Abbrechen
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <div className="cm-comment-bubble desc-markdown">
                                  <CommentMarkdown body={c.body} mentions={c.mentions} />
                                </div>
                                {!readOnly && (
                                <div className="cm-comment-row-actions">
                                  <button
                                    className="cm-link-btn"
                                    onClick={() => {
                                      setEditingComment(c.id);
                                      setEditingCommentDraft(c.body);
                                    }}
                                  >
                                    Bearbeiten
                                  </button>
                                  <button
                                    className="cm-link-btn"
                                    onClick={() => {
                                      if (confirm('Diesen Kommentar löschen?')) onDeleteComment(c.id);
                                    }}
                                  >
                                    Löschen
                                  </button>
                                </div>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      );
                    }
                    const a = item.activity;
                    return (
                      <div key={a.id} className="cm-feed-item activity">
                        <CommentAvatar name={a.actorName} personId={a.actorId} imageUrl={a.actorImageUrl} />
                        <div className="cm-feed-body">
                          <div className="cm-activity-line">
                            <strong>{a.actorName}</strong> {a.message}
                          </div>
                          <span className="cm-feed-time">{formatRelative(a.createdAt)}</span>
                        </div>
                      </div>
                    );
                  })}
                {feed.length === 0 && (
                  <div className="cm-feed-empty">
                    {showDetails ? 'Noch keine Aktivität.' : 'Noch keine Kommentare.'}
                  </div>
                )}
              </div>
            </aside>
          </div>

          {showMoveBoard && onMoveToBoard && (
            <MoveCardDialog
              cardTitle={card.title}
              targets={moveTargets}
              onCancel={() => setShowMoveBoard(false)}
              onMove={(boardId, destListId) => {
                setShowMoveBoard(false);
                onMoveToBoard(boardId, destListId);
              }}
            />
          )}

          {showArchiveConfirm && (
            <ConfirmDialog
              title="Karte archivieren?"
              message={
                <>
                  Möchtest du die Karte <strong>„{card.title}"</strong> wirklich
                  archivieren? Sie verschwindet aus der Liste, lässt sich aber
                  später wiederherstellen.
                </>
              }
              confirmLabel="Archivieren"
              danger
              onConfirm={() => {
                setShowArchiveConfirm(false);
                onArchive();
              }}
              onCancel={() => setShowArchiveConfirm(false)}
            />
          )}
        </div>
      </div>
    </Portal>
  );
}

function CommentAvatar({
  name,
  personId,
  imageUrl: ownImageUrl,
}: {
  name: string;
  personId?: number | null;
  imageUrl?: string | null;
}) {
  const urls = usePersonImages({ id: personId, imageUrl: ownImageUrl ?? null });
  const parts = name.trim().split(/\s+/);
  const initials = ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
  return <PersonAvatar urls={urls} alt={name} initials={initials} />;
}



function formatRelative(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
