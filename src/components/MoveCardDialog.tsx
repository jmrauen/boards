import { useState } from 'react';
import './ConfirmDialog.css';
import { useEscape } from '../utils/useEscape';
import { Portal } from './Portal';

export interface MoveTarget {
  id: string;
  title: string;
  lists: Array<{ id: string; title: string }>;
}

interface MoveCardDialogProps {
  cardTitle: string;
  /** Boards, in die verschoben werden darf (ohne das aktuelle). */
  targets: MoveTarget[];
  onMove: (boardId: string, listId: string) => void;
  onCancel: () => void;
}

/** Ziel-Board und -Liste für eine Karte wählen. */
export function MoveCardDialog({ cardTitle, targets, onMove, onCancel }: MoveCardDialogProps) {
  useEscape(onCancel);
  const [boardId, setBoardId] = useState(targets[0]?.id ?? '');
  const board = targets.find(t => t.id === boardId);
  const [listId, setListId] = useState(targets[0]?.lists[0]?.id ?? '');
  const validList = board?.lists.some(l => l.id === listId) ? listId : board?.lists[0]?.id ?? '';

  return (
    <Portal>
      <div className="confirm-overlay" onClick={onCancel}>
        <div
          className="confirm-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="move-card-title"
          onClick={e => e.stopPropagation()}
        >
          <h3 className="confirm-title" id="move-card-title">In anderes Board verschieben</h3>
          <div className="confirm-message">
            <p className="move-card-name">„{cardTitle}“</p>
            <label className="move-card-field">
              <span>Board</span>
              <select
                autoFocus
                value={boardId}
                onChange={e => {
                  setBoardId(e.target.value);
                  setListId(targets.find(t => t.id === e.target.value)?.lists[0]?.id ?? '');
                }}
              >
                {targets.map(t => (
                  <option key={t.id} value={t.id}>{t.title}</option>
                ))}
              </select>
            </label>
            <label className="move-card-field">
              <span>Liste</span>
              <select value={validList} onChange={e => setListId(e.target.value)}>
                {board?.lists.map(l => (
                  <option key={l.id} value={l.id}>{l.title}</option>
                ))}
              </select>
            </label>
            <p className="move-card-hint">
              Die Karte wird oben in die Liste einsortiert. Labels werden ins Ziel-Board übernommen.
            </p>
          </div>
          <div className="confirm-actions">
            <button className="confirm-cancel-btn" onClick={onCancel}>Abbrechen</button>
            <button
              className="confirm-primary-btn"
              disabled={!boardId || !validList}
              onClick={() => onMove(boardId, validList)}
            >
              Verschieben
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}
