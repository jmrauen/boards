import { useState } from 'react';
import type { ChecklistTemplate } from '../types';
import { useEscape } from '../utils/useEscape';
import { splitChecklistLines } from '../utils/checklistLines';
import { Portal } from './Portal';
import './ConfirmDialog.css';
import './ChecklistTemplatesDialog.css';

interface Draft {
  id: string;
  title: string;
  /** Ein Element pro Zeile. */
  text: string;
}

interface ChecklistTemplatesDialogProps {
  templates: ChecklistTemplate[];
  onSave: (templates: ChecklistTemplate[]) => void;
  onClose: () => void;
}


/**
 * Checklisten-Vorlagen eines Boards bearbeiten: Titel und Elemente (eine
 * Zeile je Element). Änderungen gelten erst mit „Speichern“.
 */
export function ChecklistTemplatesDialog({ templates, onSave, onClose }: ChecklistTemplatesDialogProps) {
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    templates.map(t => ({ id: t.id, title: t.title, text: t.items.join('\n') }))
  );
  useEscape(onClose);

  const update = (id: string, changes: Partial<Draft>) =>
    setDrafts(ds => ds.map(d => (d.id === id ? { ...d, ...changes } : d)));

  const save = () => {
    onSave(
      drafts
        .map(d => ({ id: d.id, title: d.title.trim(), items: splitChecklistLines(d.text) }))
        .filter(t => t.title || t.items.length)
        .map(t => ({ ...t, title: t.title || 'Checkliste' }))
    );
    onClose();
  };

  return (
    <Portal>
      {/* Klicks nicht durchreichen: über den React-Baum würde sonst die Karte dahinter schließen */}
      <div
        className="confirm-overlay"
        onClick={e => {
          e.stopPropagation();
          onClose();
        }}
      >
        <div
          className="confirm-dialog cl-templates-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cl-templates-title"
          onClick={e => e.stopPropagation()}
        >
          <h3 className="confirm-title" id="cl-templates-title">Checklisten-Vorlagen</h3>
          <p className="cl-templates-hint">
            Vorlagen gelten für alle Karten dieses Boards. Beim Anlegen einer Checkliste lässt sich eine
            Vorlage auswählen. Ein Element pro Zeile.
          </p>

          <div className="cl-templates-list">
            {drafts.length === 0 && <p className="cl-templates-empty">Noch keine Vorlagen.</p>}
            {drafts.map(d => (
              <div key={d.id} className="cl-template">
                <div className="cl-template-head">
                  <input
                    className="cl-template-title"
                    value={d.title}
                    onChange={e => update(d.id, { title: e.target.value })}
                    placeholder="Titel der Vorlage"
                    aria-label="Titel der Vorlage"
                  />
                  <button
                    type="button"
                    className="checklist-delete-btn"
                    onClick={() => setDrafts(ds => ds.filter(x => x.id !== d.id))}
                  >
                    Löschen
                  </button>
                </div>
                <textarea
                  className="cl-template-items"
                  value={d.text}
                  onChange={e => update(d.id, { text: e.target.value })}
                  placeholder={'Erstes Element\nZweites Element\n…'}
                  aria-label="Elemente, eines pro Zeile"
                  rows={Math.min(10, Math.max(3, d.text.split('\n').length + 1))}
                />
              </div>
            ))}
          </div>

          <button
            type="button"
            className="cl-templates-add"
            onClick={() => setDrafts(ds => [...ds, { id: crypto.randomUUID(), title: '', text: '' }])}
          >
            + Neue Vorlage
          </button>

          <div className="confirm-actions">
            <button className="confirm-cancel-btn" onClick={onClose}>
              Abbrechen
            </button>
            <button className="confirm-primary-btn" onClick={save}>
              Speichern
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}
