import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Label } from '../types';
import { LABEL_COLORS } from '../types';
import './LabelPicker.css';
import { useEscape } from '../utils/useEscape';
import { labelStyle } from '../utils/color';
import { useFloatingPosition } from '../utils/useFloatingPosition';
import { Portal } from './Portal';

interface LabelPickerProps {
  boardLabels: Label[];
  selectedIds: string[];
  onToggle: (labelId: string) => void;
  onCreate: (name: string, color: string) => string;
  onUpdate: (labelId: string, updates: Partial<Label>) => void;
  onDelete: (labelId: string) => void;
  onClose: () => void;
  /** Auslöser: Popover liegt dann in <body> und wird vom Dialog nicht abgeschnitten. */
  anchorRef?: RefObject<HTMLElement | null>;
}

/**
 * Label picker with full CRUD: toggle assignment on the card, plus create
 * / rename / recolour / delete labels on the underlying board.
 */
export function LabelPicker({
  boardLabels,
  selectedIds,
  onToggle,
  onCreate,
  onUpdate,
  onDelete,
  onClose,
  anchorRef,
}: LabelPickerProps) {
  /** null = list view, 'new' = creating, '<labelId>' = editing that label */
  const [editingId, setEditingId] = useState<string | 'new' | null>(null);
  /** Label, dessen Löschen gerade bestätigt werden soll */
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const floatStyle = useFloatingPosition(anchorRef, rootRef);
  useEscape(() => {
    if (deletingId) setDeletingId(null);
    else if (editingId) setEditingId(null);
    else onClose();
  });

  // Close when clicking outside the picker.
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as Element;
      // Klick auf den Auslöser übernimmt dieser (Umschalten)
      if (anchorRef?.current?.contains(target)) return;
      if (target.closest?.('[data-picker-trigger]')) return;
      if (rootRef.current && !rootRef.current.contains(target)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose, anchorRef]);

  const editingLabel =
    editingId && editingId !== 'new'
      ? boardLabels.find(l => l.id === editingId)
      : null;
  const deletingLabel = deletingId ? boardLabels.find(l => l.id === deletingId) : null;

  const picker = (
    <div className={`label-picker ${anchorRef ? 'floating' : ''}`} ref={rootRef} style={floatStyle}>
      {deletingLabel && (
        <div className="label-delete-confirm">
          <div className="label-picker-header">
            <button className="label-picker-back" onClick={() => setDeletingId(null)} title="Zurück">
              ‹
            </button>
            <span>Label löschen?</span>
            <span style={{ width: 24 }} />
          </div>
          <div className="label-preview" style={labelStyle(deletingLabel.color)}>
            {deletingLabel.name}
          </div>
          <p className="label-delete-text">
            Das Label wird aus dem Board und von allen Karten entfernt. Das lässt sich nicht
            rückgängig machen.
          </p>
          <div className="label-editor-actions">
            <button
              className="btn-danger"
              autoFocus
              onClick={() => {
                onDelete(deletingLabel.id);
                setDeletingId(null);
              }}
            >
              Löschen
            </button>
            <button className="btn-cancel" onClick={() => setDeletingId(null)}>
              Abbrechen
            </button>
          </div>
        </div>
      )}

      {editingId === null && !deletingLabel && (
        <>
          <div className="label-picker-header">
            <span>Labels</span>
            <button className="label-picker-close" onClick={onClose}>✕</button>
          </div>

          <div className="label-picker-list">
            {boardLabels.map(label => {
              const selected = selectedIds.includes(label.id);
              return (
                <div key={label.id} className="label-row">
                  <button
                    className={`label-option ${selected ? 'selected' : ''}`}
                    onClick={() => onToggle(label.id)}
                  >
                    <span
                      className="label-swatch"
                      style={{ backgroundColor: label.color }}
                    />
                    <span className="label-name">{label.name || <em>(ohne Name)</em>}</span>
                    {selected && <span className="check">✓</span>}
                  </button>
                  <button
                    className="label-edit-btn"
                    title="Label bearbeiten"
                    onClick={() => setEditingId(label.id)}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zm17.71-10.21a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/>
                    </svg>
                  </button>
                  <button
                    className="label-edit-btn label-delete-btn"
                    title="Label löschen"
                    aria-label={`Label „${label.name}“ löschen`}
                    onClick={() => setDeletingId(label.id)}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                    </svg>
                  </button>
                </div>
              );
            })}
            {boardLabels.length === 0 && (
              <div className="label-picker-empty">
                Noch keine Labels auf diesem Board.
              </div>
            )}
          </div>

          <button
            className="label-picker-new-btn"
            onClick={() => setEditingId('new')}
          >
            + Neues Label erstellen
          </button>
        </>
      )}

      {editingId === 'new' && (
        <LabelEditor
          mode="create"
          onSave={(name, color) => {
            onCreate(name, color);
            setEditingId(null);
          }}
          onCancel={() => setEditingId(null)}
        />
      )}

      {editingLabel && (
        <LabelEditor
          mode="edit"
          initialName={editingLabel.name}
          initialColor={editingLabel.color}
          onSave={(name, color) => {
            onUpdate(editingLabel.id, { name, color });
            setEditingId(null);
          }}
          onDelete={() => {
            setEditingId(null);
            setDeletingId(editingLabel.id);
          }}
          onCancel={() => setEditingId(null)}
        />
      )}
    </div>
  );
  return anchorRef ? <Portal>{picker}</Portal> : picker;
}

// ─── Inline editor for one label ───────────────────────────────────────────

interface LabelEditorProps {
  mode: 'create' | 'edit';
  initialName?: string;
  initialColor?: string;
  onSave: (name: string, color: string) => void;
  onDelete?: () => void;
  onCancel: () => void;
}

function LabelEditor({
  mode,
  initialName = '',
  initialColor = LABEL_COLORS[0],
  onSave,
  onDelete,
  onCancel,
}: LabelEditorProps) {
  const [name, setName] = useState(initialName);
  const [color, setColor] = useState(initialColor);

  const save = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onSave(trimmed, color);
  };

  return (
    <div className="label-editor">
      <div className="label-picker-header">
        <button
          className="label-picker-back"
          onClick={onCancel}
          title="Zurück"
        >
          ‹
        </button>
        <span>{mode === 'create' ? 'Neues Label' : 'Label bearbeiten'}</span>
        <span style={{ width: 24 }} />
      </div>

      <div className="label-preview" style={labelStyle(color)}>
        {name.trim() || (mode === 'create' ? 'Neues Label' : '')}
      </div>

      <label className="label-editor-field-label">Titel</label>
      <input
        className="label-editor-input"
        autoFocus
        value={name}
        onChange={e => setName(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') save();
          if (e.key === 'Escape') onCancel();
        }}
        placeholder="Label-Name eingeben"
      />

      <label className="label-editor-field-label">Farbe</label>
      <div className="label-color-grid">
        {LABEL_COLORS.map(c => (
          <button
            key={c}
            className={`label-color-swatch ${c === color ? 'selected' : ''}`}
            style={{ backgroundColor: c }}
            onClick={() => setColor(c)}
            title={c}
          />
        ))}
      </div>

      <div className="label-editor-actions">
        <button
          className="btn-primary"
          disabled={!name.trim()}
          onClick={save}
        >
          {mode === 'create' ? 'Erstellen' : 'Speichern'}
        </button>
        {mode === 'edit' && onDelete && (
          <button className="btn-danger" onClick={onDelete}>
            Löschen
          </button>
        )}
      </div>
    </div>
  );
}
