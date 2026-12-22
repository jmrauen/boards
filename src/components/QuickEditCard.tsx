import { useState } from 'react';
import type { Assignee, Card, ChecklistItem, Label, List } from '../types';
import { LabelPicker } from './LabelPicker';
import { labelStyle } from '../utils/color';
import { AssigneePicker } from './AssigneePicker';
import { ConfirmDialog } from './ConfirmDialog';
import { DueDatePicker } from './DueDatePicker';
import { useEscape } from '../utils/useEscape';
import './QuickEditCard.css';
import { Portal } from './Portal';

type Panel = null | 'labels' | 'members' | 'date' | 'move';

interface QuickEditCardProps {
  card: Card;
  /** Zuletzt zugewiesene Personen dieses Boards (Vorschläge). */
  boardPeople?: Assignee[];
  /** Position der Karte in der Liste — der Editor legt sich genau darüber. */
  rect: DOMRect;
  listId: string;
  lists: List[];
  boardLabels: Label[];
  onClose: () => void;
  onOpen: () => void;
  onUpdate: (updates: Partial<Card>) => void;
  onToggleLabel: (labelId: string) => void;
  onCreateLabel: (name: string, color: string) => string;
  onUpdateLabel: (labelId: string, updates: Partial<Label>) => void;
  onDeleteLabel: (labelId: string) => void;
  onToggleAssignee: (person: Assignee) => { changed: boolean; blockedBy: ChecklistItem[] };
  onMoveToList: (destListId: string) => void;
  onArchive: () => void;
}

const MENU_WIDTH = 220;
const PANEL_WIDTH = 296;

/**
 * Schnellbearbeitung wie bei Trello: Die Karte wird abgedunkelt hervorgehoben,
 * der Titel ist direkt editierbar, daneben ein Menü mit den häufigsten Aktionen.
 */
export function QuickEditCard({
  card,
  boardPeople = [],
  rect,
  listId,
  lists,
  boardLabels,
  onClose,
  onOpen,
  onUpdate,
  onToggleLabel,
  onCreateLabel,
  onUpdateLabel,
  onDeleteLabel,
  onToggleAssignee,
  onMoveToList,
  onArchive,
}: QuickEditCardProps) {
  const [title, setTitle] = useState(card.title);
  const [panel, setPanel] = useState<Panel>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);

  const saveTitle = () => {
    const t = title.trim();
    if (t && t !== card.title) onUpdate({ title: t });
  };
  const saveAndClose = () => {
    saveTitle();
    onClose();
  };

  useEscape(() => (panel ? setPanel(null) : onClose()), !confirmArchive);

  const togglePanel = (p: Panel) => setPanel(cur => (cur === p ? null : p));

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

  // Position: Editor exakt über der Karte, Menü rechts daneben — oder links,
  // wenn rechts kein Platz ist.
  const editorWidth = Math.max(rect.width, 256);
  const roomRight = window.innerWidth - (rect.left + editorWidth);
  const menuLeftSide = roomRight < MENU_WIDTH + 16;
  const top = Math.min(rect.top, window.innerHeight - 320);
  const cardLabels = card.labelIds
    .map(id => boardLabels.find(l => l.id === id))
    .filter(Boolean) as Label[];

  const otherLists = lists.filter(l => !l.archived);

  return (
    <Portal>
      <div className="qe-overlay" onClick={saveAndClose}>
        <div
          className={`qe-wrap ${menuLeftSide ? 'menu-left' : ''}`}
          style={{ top, left: menuLeftSide ? rect.left - MENU_WIDTH - 8 : rect.left }}
          onClick={e => e.stopPropagation()}
        >
          <div className="qe-editor" style={{ width: editorWidth }}>
            <div className="qe-card">
              {cardLabels.length > 0 && (
                <div className="card-labels">
                  {cardLabels.map(l => (
                    <span key={l.id} className="card-label" style={labelStyle(l.color)}>
                      {l.name}
                    </span>
                  ))}
                </div>
              )}
              <textarea
                className="qe-title"
                autoFocus
                rows={3}
                value={title}
                onChange={e => setTitle(e.target.value)}
                onFocus={e => e.currentTarget.select()}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    saveAndClose();
                  }
                  if (e.key === 'Escape') onClose();
                }}
              />
            </div>
            <button className="btn-primary qe-save" onClick={saveAndClose}>
              Speichern
            </button>
          </div>

          <div className="qe-menu" style={{ width: MENU_WIDTH }}>
            <MenuButton icon={<IconOpen />} label="Karte öffnen" onClick={onOpen} index={0} />
            <span data-picker-trigger className="qe-trigger">
              <MenuButton
                icon={<IconLabel />}
                label="Labels bearbeiten"
                active={panel === 'labels'}
                onClick={() => togglePanel('labels')}
                index={1}
              />
            </span>
            <span data-picker-trigger className="qe-trigger">
              <MenuButton
                icon={<IconPerson />}
                label="Mitglieder ändern"
                active={panel === 'members'}
                onClick={() => togglePanel('members')}
                index={2}
              />
            </span>
            <span data-due-trigger className="qe-trigger">
              <MenuButton
                icon={<IconClock />}
                label="Fälligkeit ändern"
                active={panel === 'date'}
                onClick={() => togglePanel('date')}
                index={3}
              />
            </span>
            <MenuButton
              icon={<IconMove />}
              label="Verschieben"
              active={panel === 'move'}
              onClick={() => togglePanel('move')}
              index={4}
            />
            <MenuButton
              icon={<IconCheck />}
              label={card.completed ? 'Als offen markieren' : 'Als erledigt markieren'}
              onClick={() => onUpdate({ completed: !card.completed })}
              index={5}
            />
            <MenuButton
              icon={<IconArchive />}
              label="Archivieren"
              onClick={() => setConfirmArchive(true)}
              index={6}
            />

            {panel && (
              <div className="qe-panel" style={{ width: PANEL_WIDTH }}>
                {panel === 'labels' && (
                  <LabelPicker
                    boardLabels={boardLabels}
                    selectedIds={card.labelIds}
                    onToggle={onToggleLabel}
                    onCreate={onCreateLabel}
                    onUpdate={onUpdateLabel}
                    onDelete={onDeleteLabel}
                    onClose={() => setPanel(null)}
                  />
                )}
                {panel === 'members' && (
                  <AssigneePicker
                    recent={boardPeople}
                    selected={card.assignees}
                    onToggle={handleToggleAssignee}
                    onClose={() => setPanel(null)}
                  />
                )}
                {panel === 'date' && (
                  <DueDatePicker
                    value={card.dueDate}
                    onChange={dueDate => onUpdate({ dueDate })}
                    recurrence={card.recurrence}
                    onRecurrenceChange={onUpdate}
                    onClose={() => setPanel(null)}
                  />
                )}
                {panel === 'move' && (
                  <div className="qe-popover">
                    <div className="qe-popover-title">Karte verschieben nach</div>
                    {otherLists.map(l => (
                      <button
                        key={l.id}
                        className={`qe-list-option ${l.id === listId ? 'current' : ''}`}
                        disabled={l.id === listId}
                        onClick={() => {
                          onMoveToList(l.id);
                          saveAndClose();
                        }}
                      >
                        {l.title}
                        {l.id === listId && <span className="qe-current-tag">aktuell</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {confirmArchive && (
          <ConfirmDialog
            title="Karte archivieren?"
            message={
              <>
                Möchtest du die Karte <strong>„{card.title}“</strong> wirklich archivieren? Sie
                verschwindet aus der Liste, lässt sich aber später wiederherstellen.
              </>
            }
            confirmLabel="Archivieren"
            danger
            onConfirm={() => {
              setConfirmArchive(false);
              onArchive();
              onClose();
            }}
            onCancel={() => setConfirmArchive(false)}
          />
        )}
      </div>
    </Portal>
  );
}

function MenuButton({
  icon,
  label,
  onClick,
  active = false,
  index,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
  index: number;
}) {
  return (
    <button
      className={`qe-menu-btn ${active ? 'active' : ''}`}
      style={{ animationDelay: `${index * 25}ms` }}
      onClick={onClick}
    >
      <span className="qe-menu-icon">{icon}</span>
      {label}
    </button>
  );
}

const svgProps = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};
const IconOpen = () => (
  <svg {...svgProps}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 9h10M7 13h6" /></svg>
);
const IconLabel = () => (
  <svg {...svgProps}><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" /><circle cx="7.5" cy="7.5" r="1.5" /></svg>
);
const IconPerson = () => (
  <svg {...svgProps}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
);
const IconClock = () => (
  <svg {...svgProps}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
);
const IconMove = () => (
  <svg {...svgProps}><path d="M5 12h14M13 6l6 6-6 6" /></svg>
);
const IconCheck = () => (
  <svg {...svgProps}><circle cx="12" cy="12" r="9" /><path d="M8 12.5l3 3 5-6" /></svg>
);
const IconArchive = () => (
  <svg {...svgProps}><rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4" /></svg>
);
