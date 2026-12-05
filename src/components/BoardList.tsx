import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Board } from '../types';
import { BOARD_BACKGROUNDS } from '../types';
import './BoardList.css';
import { Portal } from './Portal';
import { boardBackgroundStyle } from '../utils/background';

interface BoardListProps {
  boards: Record<string, Board>;
  onSelectBoard: (id: string) => void;
  onCreateBoard: (title: string, bg: string) => string;
  /** Darf der User Boards anlegen? */
  canCreateBoard?: boolean;
  onDeleteBoard: (id: string) => void;
  /** Boards, die der User nur ansehen darf (kein Löschen). */
  readOnlyBoardIds?: Set<string>;
  /** Seitenleiste rechts neben den Boards (z. B. „Meine Aufgaben“). */
  aside?: ReactNode;
}

export function BoardList({ boards, onSelectBoard, onCreateBoard, canCreateBoard = true, onDeleteBoard, readOnlyBoardIds, aside }: BoardListProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [bg, setBg] = useState(BOARD_BACKGROUNDS[0]);
  const [boardPendingDelete, setBoardPendingDelete] = useState<Board | null>(null);

  // Markierte Boards zuerst, sonst in der bisherigen Reihenfolge
  const boardArray = Object.values(boards);
  const sorted = [...boardArray.filter(b => b.starred), ...boardArray.filter(b => !b.starred)];

  const titleTrimmed = title.trim();
  const isDuplicateTitle = Object.values(boards).some(
    b => b.title.toLowerCase() === titleTrimmed.toLowerCase()
  );

  const handleCreate = () => {
    if (!titleTrimmed || isDuplicateTitle) return;
    const id = onCreateBoard(titleTrimmed, bg);
    setTitle('');
    setShowCreate(false);
    if (id) onSelectBoard(id);
  };

  return (
    <div className="board-list-page">
      <div className="board-list-main">
      <div className="board-list-inner">
        <section className="board-section">
          <h2>Boards</h2>
          <div className="board-grid">
            {sorted.map(b => (
              <BoardTile
                key={b.id}
                board={b}
                onClick={() => onSelectBoard(b.id)}
                readOnly={!!readOnlyBoardIds?.has(b.id)}
                onDelete={() => setBoardPendingDelete(b)}
              />
            ))}
            {!canCreateBoard && sorted.length === 0 && (
              <p className="board-list-empty">Für dich sind noch keine Boards freigegeben.</p>
            )}
            {canCreateBoard && (
              <button className="board-tile create-tile" onClick={() => setShowCreate(true)}>
                <span>Neues Board erstellen</span>
              </button>
            )}
          </div>
        </section>

        {showCreate && canCreateBoard && (
          <Portal>
            <div className="modal-overlay" onClick={() => setShowCreate(false)}>
              <div className="modal" onClick={e => e.stopPropagation()}>
                <div className="modal-header">
                  <h3>Board erstellen</h3>
                  <button className="close-btn" onClick={() => setShowCreate(false)}>✕</button>
                </div>
                <div className="board-preview" style={{ backgroundColor: bg }}>
                  <span>{title || 'Board-Titel'}</span>
                </div>
                <div className="form-group">
                  <label>Hintergrund</label>
                  <div className="bg-picker">
                    {BOARD_BACKGROUNDS.map(c => (
                      <button
                        key={c}
                        className={`bg-option ${c === bg ? 'selected' : ''}`}
                        style={{ backgroundColor: c }}
                        onClick={() => setBg(c)}
                      />
                    ))}
                  </div>
                </div>
                <div className="form-group">
                  <label>Board-Titel *</label>
                  <input
                    autoFocus
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleCreate()}
                    placeholder="Board-Titel eingeben"
                    className={isDuplicateTitle ? 'input-error' : ''}
                  />
                  {isDuplicateTitle && (
                    <p className="input-error-msg">
                      Ein Board mit diesem Namen existiert bereits.
                    </p>
                  )}
                </div>
                <button
                  className="btn-primary"
                  disabled={!titleTrimmed || isDuplicateTitle}
                  onClick={handleCreate}
                >
                  Erstellen
                </button>
              </div>
            </div>
          </Portal>
        )}

        {boardPendingDelete && (
          <DeleteBoardModal
            board={boardPendingDelete}
            onConfirm={() => {
              onDeleteBoard(boardPendingDelete.id);
              setBoardPendingDelete(null);
            }}
            onCancel={() => setBoardPendingDelete(null)}
          />
        )}
      </div>
      </div>
      {aside && <aside className="board-list-aside">{aside}</aside>}
    </div>
  );
}

function DeleteBoardModal({
  board,
  onConfirm,
  onCancel,
}: {
  board: Board;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [typed, setTyped] = useState('');
  const matches = typed.trim() === board.title;

  return (
    <Portal>
      <div className="modal-overlay" onClick={onCancel}>
        <div className="modal delete-board-modal" onClick={e => e.stopPropagation()}>
          <div className="modal-header">
            <h3>Board löschen</h3>
            <button className="close-btn" onClick={onCancel}>✕</button>
          </div>
          <p className="delete-warning">
            Diese Aktion kann nicht rückgängig gemacht werden. Alle Listen und Karten
            dieses Boards werden dauerhaft entfernt.
          </p>
          <div className="form-group">
            <label>
              Zum Bestätigen den Board-Titel <strong>{board.title}</strong> eintippen:
            </label>
            <input
              autoFocus
              value={typed}
              onChange={e => setTyped(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && matches) onConfirm();
                if (e.key === 'Escape') onCancel();
              }}
              placeholder={board.title}
            />
          </div>
          <div className="delete-actions">
            <button className="btn-danger" disabled={!matches} onClick={onConfirm}>
              Endgültig löschen
            </button>
            <button className="btn-cancel" onClick={onCancel}>
              Abbrechen
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}

function BoardTile({
  board,
  onClick,
  onDelete,
  readOnly,
}: {
  board: Board;
  readOnly: boolean;
  onClick: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className={`board-tile${board.backgroundImage ? ' has-image' : ''}`}
      style={boardBackgroundStyle(board)}
      onClick={onClick}
    >
      <span className="board-tile-title">{board.title}</span>
      {board.starred && <span className="board-tile-star">★</span>}
      {readOnly ? (
        <span className="board-tile-readonly" title="Nur Leserechte">Nur lesen</span>
      ) : (
      <button
        className="board-tile-delete"
        onClick={e => {
          e.stopPropagation();
          onDelete();
        }}
      >
        ✕
      </button>
      )}
    </div>
  );
}
