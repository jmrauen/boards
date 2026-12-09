import { useRef, useState } from 'react';
import { Draggable, Droppable, type DraggableProvidedDragHandleProps } from '@hello-pangea/dnd';
import type { Checklist, Assignee } from '../types';
import { Avatar } from './Avatar';
import { AssigneePicker } from './AssigneePicker';
import { splitChecklistLines } from '../utils/checklistLines';

interface ChecklistSectionProps {
  checklist: Checklist;
  /** Nur ansehen: Abhaken, Bearbeiten und Verschieben aus. */
  readOnly?: boolean;
  /** Griff zum Verschieben der ganzen Checkliste (Kopfzeile). */
  dragHandleProps?: DraggableProvidedDragHandleProps | null;
  /** Zuletzt zugewiesene Personen dieses Boards (Vorschläge). */
  boardPeople?: Assignee[];
  onUpdateTitle: (title: string) => void;
  onDelete: () => void;
  /** Checkliste als Vorlage fürs Board speichern (fehlt = nicht möglich). */
  onSaveAsTemplate?: () => void;
  onAddItem: (text: string | string[]) => void;
  onToggleItem: (itemId: string) => void;
  onDeleteItem: (itemId: string) => void;
  onUpdateItemText: (itemId: string, text: string) => void;
  onSetItemAssignee: (itemId: string, person: Assignee | null) => void;
}

export function ChecklistSection({
  checklist,
  readOnly = false,
  dragHandleProps,
  boardPeople = [],
  onUpdateTitle,
  onDelete,
  onSaveAsTemplate,
  onAddItem,
  onToggleItem,
  onDeleteItem,
  onUpdateItemText,
  onSetItemAssignee,
}: ChecklistSectionProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(checklist.title);
  const [adding, setAdding] = useState(false);
  const [newItemText, setNewItemText] = useState('');
  const [pickerForItem, setPickerForItem] = useState<string | null>(null);
  const assigneeAnchorRef = useRef<HTMLButtonElement>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemDraft, setItemDraft] = useState('');

  const startEditItem = (id: string, text: string) => {
    setEditingItemId(id);
    setItemDraft(text);
  };
  const saveEditItem = () => {
    if (!editingItemId) return;
    const t = itemDraft.trim();
    const original = checklist.items.find(i => i.id === editingItemId)?.text;
    if (t && t !== original) onUpdateItemText(editingItemId, t);
    setEditingItemId(null);
  };

  const completedCount = checklist.items.filter(i => i.completed).length;
  const total = checklist.items.length;
  const progress = total > 0 ? Math.round((completedCount / total) * 100) : 0;

  const handleSaveTitle = () => {
    const t = titleDraft.trim();
    if (t && t !== checklist.title) onUpdateTitle(t);
    else setTitleDraft(checklist.title);
    setEditingTitle(false);
  };

  const newLines = splitChecklistLines(newItemText);

  const handleAddItem = () => {
    if (!newLines.length) return;
    onAddItem(newLines.length === 1 ? newLines[0] : newLines);
    setNewItemText('');
  };

  return (
    <section className="modal-section checklist-section">
      <div className="checklist-header" {...dragHandleProps} title={readOnly ? undefined : 'Ziehen zum Verschieben'}>
        <h4>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z"/>
          </svg>
          {editingTitle ? (
            <input
              className="checklist-title-input"
              autoFocus
              value={titleDraft}
              onChange={e => setTitleDraft(e.target.value)}
              onBlur={handleSaveTitle}
              onKeyDown={e => {
                if (e.key === 'Enter') handleSaveTitle();
                if (e.key === 'Escape') { setTitleDraft(checklist.title); setEditingTitle(false); }
              }}
            />
          ) : (
            <span className="checklist-title-text" onClick={() => !readOnly && setEditingTitle(true)}>
              {checklist.title}
            </span>
          )}
        </h4>
        {!readOnly && onSaveAsTemplate && checklist.items.length > 0 && (
        <button
          className="checklist-template-btn"
          onClick={onSaveAsTemplate}
          title="Diese Checkliste als Vorlage für das Board speichern"
        >
          Als Vorlage
        </button>
        )}
        {!readOnly && (
        <button
          className="checklist-delete-btn"
          onClick={() => {
            if (confirm(`Checkliste "${checklist.title}" löschen?`)) onDelete();
          }}
        >
          Löschen
        </button>
        )}
      </div>

      <div className="checklist-progress">
        <span className="progress-text">{progress}%</span>
        <div className="progress-bar">
          <div
            className={`progress-fill ${progress === 100 && total > 0 ? 'complete' : ''}`}
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      <Droppable droppableId={checklist.id} type="checklist-item">
        {dropProvided => (
      <div className="checklist-items" ref={dropProvided.innerRef} {...dropProvided.droppableProps}>
        {checklist.items.map((item, index) => (
          <Draggable
            key={item.id}
            draggableId={item.id}
            index={index}
            isDragDisabled={readOnly || editingItemId === item.id}
          >
            {(drag, snapshot) => (
          <div
            ref={drag.innerRef}
            {...drag.draggableProps}
            {...drag.dragHandleProps}
            className={`checklist-item ${editingItemId === item.id ? 'editing' : ''}${snapshot.isDragging ? ' dragging' : ''}`}
          >
            <input
              type="checkbox"
              checked={item.completed}
              disabled={readOnly}
              onChange={() => onToggleItem(item.id)}
            />
            {editingItemId === item.id ? (
              <div className="checklist-item-edit">
                <textarea
                  className="checklist-item-input"
                  autoFocus
                  rows={1}
                  value={itemDraft}
                  onChange={e => setItemDraft(e.target.value)}
                  onFocus={e => e.currentTarget.select()}
                  onBlur={saveEditItem}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      saveEditItem();
                    }
                    if (e.key === 'Escape') setEditingItemId(null);
                  }}
                />
                <div className="add-check-actions">
                  {/* onMouseDown statt onClick: sonst speichert das Blur des Feldes vorher */}
                  <button className="btn-primary" onMouseDown={e => { e.preventDefault(); saveEditItem(); }}>
                    Speichern
                  </button>
                  <button className="btn-cancel" onMouseDown={e => { e.preventDefault(); setEditingItemId(null); }}>
                    Abbrechen
                  </button>
                </div>
              </div>
            ) : (
              <span
                className={`checklist-item-text ${item.completed ? 'completed' : ''}`}
                role={readOnly ? undefined : 'button'}
                tabIndex={readOnly ? undefined : 0}
                onClick={() => !readOnly && startEditItem(item.id, item.text)}
                onKeyDown={e => {
                  if (!readOnly && e.key === 'Enter') startEditItem(item.id, item.text);
                }}
              >
                {item.text}
              </span>
            )}
            {readOnly ? (
              item.assignee && (
                <div className="checklist-item-actions readonly">
                  <span className="checklist-assignee-btn assigned" title={`${item.assignee.firstName} ${item.assignee.lastName}`}>
                    <Avatar person={item.assignee} />
                  </span>
                </div>
              )
            ) : (
            <div className="checklist-item-actions">
              <div className="checklist-assignee-wrapper">
                <button
                  ref={pickerForItem === item.id ? assigneeAnchorRef : undefined}
                  className={`checklist-assignee-btn ${item.assignee ? 'assigned' : ''}`}
                  title={item.assignee ? `${item.assignee.firstName} ${item.assignee.lastName}` : 'Person zuweisen'}
                  onClick={() => setPickerForItem(pickerForItem === item.id ? null : item.id)}
                >
                  {item.assignee ? (
                    <Avatar person={item.assignee} />
                  ) : (
                    <span className="checklist-assignee-add">+</span>
                  )}
                </button>
                {pickerForItem === item.id && (
                  <AssigneePicker
                    anchorRef={assigneeAnchorRef}
                    recent={boardPeople}
                    selected={item.assignee ? [item.assignee] : []}
                    onToggle={person => {
                      // Toggle: same person → unassign, different → assign
                      if (item.assignee && item.assignee.id === person.id) {
                        onSetItemAssignee(item.id, null);
                      } else {
                        onSetItemAssignee(item.id, person);
                      }
                      setPickerForItem(null);
                    }}
                    onClose={() => setPickerForItem(null)}
                  />
                )}
              </div>
              <button
                className="checklist-delete"
                onClick={() => onDeleteItem(item.id)}
                title="Element löschen"
              >
                ✕
              </button>
            </div>
            )}
          </div>
            )}
          </Draggable>
        ))}
        {dropProvided.placeholder}
      </div>
        )}
      </Droppable>

      {readOnly ? null : adding ? (
        <div className="add-check-form">
          <textarea
            autoFocus
            rows={Math.min(8, Math.max(1, newItemText.split('\n').length))}
            value={newItemText}
            onChange={e => setNewItemText(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleAddItem();
              }
              if (e.key === 'Escape') { setAdding(false); setNewItemText(''); }
            }}
            placeholder="Element hinzufügen… (mehrere Zeilen einfügen = mehrere Elemente)"
          />
          {newLines.length > 1 && (
            <div className="add-check-hint">{newLines.length} Elemente werden angelegt, eins pro Zeile.</div>
          )}
          <div className="add-check-actions">
            <button className="btn-primary" onClick={handleAddItem}>
              {newLines.length > 1 ? `${newLines.length} hinzufügen` : 'Hinzufügen'}
            </button>
            <button className="btn-cancel" onClick={() => { setAdding(false); setNewItemText(''); }}>
              Abbrechen
            </button>
          </div>
        </div>
      ) : (
        <button className="add-checklist-item-btn" onClick={() => setAdding(true)}>
          + Element hinzufügen
        </button>
      )}
    </section>
  );
}
