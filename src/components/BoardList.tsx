import { useEffect, useRef, useState } from 'react';
import type { DragEvent, ReactNode, RefObject } from 'react';
import type { Board } from '../types';
import { CreateBoardDialog, type NewBoardOptions } from './CreateBoardDialog';
import './BoardList.css';
import { Portal } from './Portal';
import { boardBackgroundStyle } from '../utils/background';
import { loadBoardGroups, saveBoardGroups, type BoardGroup } from '../utils/userPrefs';
import { useEscape } from '../utils/useEscape';
import { ConfirmDialog } from './ConfirmDialog';
import { Icon } from './Icon';
import {
  faArrowDown,
  faArrowUp,
  faCheck,
  faChevronDown,
  faChevronRight,
  faFolder,
  faPen,
  faPlus,
  faStar,
  faTrashCan,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';
import { useFloatingPosition } from '../utils/useFloatingPosition';

interface BoardListProps {
  boards: Record<string, Board>;
  onSelectBoard: (id: string) => void;
  onCreateBoard: (options: NewBoardOptions) => string;
  /** Darf der User Boards anlegen? */
  canCreateBoard?: boolean;
  onDeleteBoard: (id: string) => void;
  /** Boards, die der User nur ansehen darf (kein Löschen). */
  readOnlyBoardIds?: Set<string>;
  /** Seitenleiste rechts neben den Boards (z. B. „Meine Aufgaben“). */
  aside?: ReactNode;
  /** Für die persönliche Gruppierung (liegt pro User im Browser). */
  userId: number;
}

/** Für die Suche: Groß-/Kleinschreibung und Akzente ignorieren. */
const normalize = (s: string) =>
  s.toLocaleLowerCase('de').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Markierte Boards zuerst, sonst in der bisherigen Reihenfolge. */
const starredFirst = (list: Board[]) => [...list.filter(b => b.starred), ...list.filter(b => !b.starred)];

export function BoardList({ boards, onSelectBoard, onCreateBoard, canCreateBoard = true, onDeleteBoard, readOnlyBoardIds, aside, userId }: BoardListProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [boardPendingDelete, setBoardPendingDelete] = useState<Board | null>(null);
  const [query, setQuery] = useState('');
  const [groups, setGroupsState] = useState<BoardGroup[]>(() => loadBoardGroups(userId));
  /** Board, dessen Gruppen-Menü offen ist, samt Auslöser */
  const [groupMenu, setGroupMenu] = useState<{ boardId: string; anchor: RefObject<HTMLElement | null> } | null>(null);
  /** Gruppe, deren Name gerade bearbeitet wird ('new' = neue Gruppe anlegen) */
  const [editingGroupId, setEditingGroupId] = useState<string | 'new' | null>(null);
  /** Board, das gerade gezogen wird */
  const [dragId, setDragId] = useState<string | null>(null);
  /** Aktuelles Ablageziel: Gruppe (null = ohne Gruppe, 'new' = neue Gruppe) und ggf. Board, vor dem eingefügt wird */
  const [drop, setDrop] = useState<{ groupId: string | null | 'new'; beforeId?: string | null } | null>(null);
  /** Board, das in die gerade anzulegende Gruppe kommt (per Ablegen auf „+ Gruppe“) */
  const [newGroupBoardId, setNewGroupBoardId] = useState<string | null>(null);
  /** Gruppe, deren Auflösen bestätigt werden soll */
  const [groupPendingDelete, setGroupPendingDelete] = useState<BoardGroup | null>(null);

  const setGroups = (next: BoardGroup[]) => {
    setGroupsState(next);
    saveBoardGroups(userId, next);
  };

  const createGroup = (name: string, boardId?: string): BoardGroup => {
    const group: BoardGroup = { id: crypto.randomUUID(), name, boardIds: [] };
    const withBoard = boardId ? assignBoard(groups, boardId, group.id, null, group) : [...groups, group];
    setGroups(withBoard);
    return group;
  };

  const boardArray = Object.values(boards);
  const q = normalize(query.trim());
  const matches = (b: Board) => !q || normalize(b.title).includes(q);

  // Boards den Gruppen zuordnen; Einträge zu gelöschten Boards fallen weg.
  const grouped = new Set<string>();
  const sections = groups.map(g => {
    const ids = new Set(g.boardIds.filter(id => boards[id] && !grouped.has(id)));
    ids.forEach(id => grouped.add(id));
    // In der Gruppe gilt die selbst gewählte Reihenfolge (per Ziehen änderbar)
    return { group: g, boards: [...ids].map(id => boards[id]) };
  });
  const ungrouped = starredFirst(boardArray.filter(b => !grouped.has(b.id)));

  const endDrag = () => {
    setDragId(null);
    setDrop(null);
  };

  const dropBoard = (groupId: string | null, beforeId?: string | null) => {
    if (!dragId) return;
    setGroups(assignBoard(groups, dragId, groupId, beforeId ?? null));
    endDrag();
  };

  /** Ablegen auf einem Bereich (Gruppe oder „ohne Gruppe“) */
  const dropZoneProps = (groupId: string | null) => ({
    onDragOver: (e: DragEvent) => {
      if (!dragId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      // Über einer Kachel in einer Gruppe bestimmt die Kachel die Einfügestelle
      const overTile = e.target instanceof Element && e.target.closest('.board-tile');
      if (overTile && groupId) return;
      if (drop?.groupId !== groupId || drop.beforeId !== undefined) setDrop({ groupId });
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      dropBoard(groupId, drop?.groupId === groupId ? drop.beforeId : null);
    },
  });

  const renderTiles = (list: Board[], groupId: string | null) =>
    list.filter(matches).map((b, i, visible) => (
      <BoardTile
        key={b.id}
        board={b}
        dragging={dragId === b.id}
        dropBefore={!!groupId && drop?.groupId === groupId && drop.beforeId === b.id && dragId !== b.id}
        dropAfter={
          !!groupId && drop?.groupId === groupId && drop.beforeId === null && i === visible.length - 1 && dragId !== b.id
        }
        onDragStart={() => {
          setGroupMenu(null);
          setDragId(b.id);
        }}
        onDragEnd={endDrag}
        onDragOverTile={after => {
          // Ohne Gruppe gibt es keine eigene Reihenfolge — nur die Gruppe zählt
          if (!dragId || !groupId) return;
          if (b.id === dragId) {
            // Über sich selbst: Stelle beibehalten
            if (drop?.groupId !== groupId) setDrop({ groupId, beforeId: dragId });
            return;
          }
          const beforeId = after ? (visible[i + 1]?.id ?? null) : b.id;
          if (drop?.groupId !== groupId || drop.beforeId !== beforeId) setDrop({ groupId, beforeId });
        }}
        onClick={() => onSelectBoard(b.id)}
        readOnly={!!readOnlyBoardIds?.has(b.id)}
        onDelete={() => setBoardPendingDelete(b)}
        groupMenuOpen={groupMenu?.boardId === b.id}
        onOpenGroupMenu={anchor =>
          setGroupMenu(m => (m?.boardId === b.id ? null : { boardId: b.id, anchor }))
        }
      />
    ));

  const visibleUngrouped = ungrouped.filter(matches);
  const totalMatches = visibleUngrouped.length + sections.reduce((n, s) => n + s.boards.filter(matches).length, 0);
  const hasGroups = groups.length > 0;
  const favorites = boardArray.filter(b => b.starred);
  const menuBoard = groupMenu ? boards[groupMenu.boardId] : null;

  return (
    <div className="board-list-page">
      <div className="board-list-main">
      <div className="board-list-inner">
        <div className="board-list-toolbar">
          <h2>Boards</h2>
          <div className="board-search">
            <input
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation();
                  setQuery('');
                }
              }}
              placeholder="Board suchen …"
              aria-label="Board suchen"
            />
          </div>
          <button
            className={`board-group-add${dragId && drop?.groupId === 'new' ? ' drop-target' : ''}`}
            onClick={() => {
              setNewGroupBoardId(null);
              setEditingGroupId('new');
            }}
            onDragOver={e => {
              if (!dragId) return;
              e.preventDefault();
              e.stopPropagation();
              if (drop?.groupId !== 'new') setDrop({ groupId: 'new' });
            }}
            onDrop={e => {
              e.preventDefault();
              setNewGroupBoardId(dragId);
              setEditingGroupId('new');
              endDrag();
            }}
            title="Neue Gruppe anlegen (auch per Ablegen eines Boards)"
          >
            <Icon icon={faPlus} />
            {dragId ? 'Neue Gruppe mit diesem Board' : 'Gruppe'}
          </button>
          {canCreateBoard && hasGroups && (
            <button className="board-create-btn" onClick={() => setShowCreate(true)}>
              <Icon icon={faPlus} />
              Neues Board
            </button>
          )}
        </div>

        {editingGroupId === 'new' && (
          <GroupNameForm
            initial=""
            hint={newGroupBoardId && boards[newGroupBoardId] ? `mit „${boards[newGroupBoardId].title}“` : undefined}
            onSave={name => {
              createGroup(name, newGroupBoardId && boards[newGroupBoardId] ? newGroupBoardId : undefined);
              setNewGroupBoardId(null);
              setEditingGroupId(null);
            }}
            onCancel={() => {
              setNewGroupBoardId(null);
              setEditingGroupId(null);
            }}
          />
        )}

        {q && totalMatches === 0 && (
          <p className="board-list-empty">Kein Board gefunden für „{query.trim()}“.</p>
        )}

        {/* Favoriten zusätzlich oben — nur mit Gruppen (sonst stehen sie ohnehin vorn) und nicht bei der Suche */}
        {hasGroups && !q && favorites.length > 0 && (
          <section className="board-section board-favorites">
            <div className="board-group-header">
              <h3 className="board-favorites-title">
                <Icon icon={faStar} className="board-favorites-star" />
                Favoriten
              </h3>
            </div>
            <div className="board-grid">{renderTiles(favorites, null)}</div>
          </section>
        )}

        {sections.map(({ group, boards: groupBoards }, index) => {
          const visible = groupBoards.filter(matches);
          // Bei aktiver Suche nur Gruppen mit Treffern, und die aufgeklappt
          if (q && visible.length === 0) return null;
          const collapsed = !q && !!group.collapsed;
          return (
            <section
              className={`board-section board-group${dragId && drop?.groupId === group.id ? ' drop-target' : ''}`}
              key={group.id}
              {...dropZoneProps(group.id)}
            >
              {editingGroupId === group.id ? (
                <GroupNameForm
                  initial={group.name}
                  onSave={name => {
                    setGroups(groups.map(g => (g.id === group.id ? { ...g, name } : g)));
                    setEditingGroupId(null);
                  }}
                  onCancel={() => setEditingGroupId(null)}
                />
              ) : (
                <div className="board-group-header">
                  <button
                    className="board-group-toggle"
                    onClick={() =>
                      setGroups(groups.map(g => (g.id === group.id ? { ...g, collapsed: !g.collapsed } : g)))
                    }
                    aria-expanded={!collapsed}
                    disabled={!!q}
                  >
                    <span className="board-group-chevron"><Icon icon={collapsed ? faChevronRight : faChevronDown} /></span>
                    <h3>{group.name}</h3>
                    <span className="board-group-count">{q ? `${visible.length}/${groupBoards.length}` : groupBoards.length}</span>
                  </button>
                  <div className="board-group-actions">
                    <button
                      title="Nach oben"
                      disabled={index === 0}
                      onClick={() => setGroups(moveItem(groups, index, index - 1))}
                    >
                      <Icon icon={faArrowUp} />
                    </button>
                    <button
                      title="Nach unten"
                      disabled={index === groups.length - 1}
                      onClick={() => setGroups(moveItem(groups, index, index + 1))}
                    >
                      <Icon icon={faArrowDown} />
                    </button>
                    <button title="Umbenennen" onClick={() => setEditingGroupId(group.id)}>
                      <Icon icon={faPen} />
                    </button>
                    <button
                      title="Gruppe auflösen (Boards bleiben erhalten)"
                      onClick={() => setGroupPendingDelete(group)}
                    >
                      <Icon icon={faTrashCan} />
                    </button>
                  </div>
                </div>
              )}
              {!collapsed && (
                <div className="board-grid">
                  {renderTiles(groupBoards, group.id)}
                  {groupBoards.length === 0 && (
                    <p className="board-list-empty board-group-empty">
                      Noch leer. Zieh Boards hierher oder nutze das Ordner-Symbol auf einer Kachel.
                    </p>
                  )}
                </div>
              )}
            </section>
          );
        })}

        {/* Mit Gruppen: „Ohne Gruppe“ nur, wenn dort Boards liegen oder gerade gezogen wird */}
        {(hasGroups ? visibleUngrouped.length > 0 || (!!dragId && !q) : !q || visibleUngrouped.length > 0) && (
          <section
            className={`board-section${dragId && hasGroups && drop?.groupId === null ? ' drop-target' : ''}`}
            {...dropZoneProps(null)}
          >
            {hasGroups && (
              <div className="board-group-header">
                <h3 className="board-group-plain">Ohne Gruppe</h3>
              </div>
            )}
            <div className="board-grid">
              {renderTiles(ungrouped, null)}
              {hasGroups && visibleUngrouped.length === 0 && (
                <div className="board-drop-placeholder">Hier ablegen, um das Board aus der Gruppe zu nehmen</div>
              )}
              {!canCreateBoard && boardArray.length === 0 && (
                <p className="board-list-empty">Für dich sind noch keine Boards freigegeben.</p>
              )}
              {canCreateBoard && !q && !hasGroups && (
                <button className="board-tile create-tile" onClick={() => setShowCreate(true)}>
                  <span>Neues Board erstellen</span>
                </button>
              )}
            </div>
          </section>
        )}

        {groupMenu && menuBoard && (
          <GroupMenu
            board={menuBoard}
            groups={groups}
            anchorRef={groupMenu.anchor}
            onAssign={groupId => {
              setGroups(assignBoard(groups, menuBoard.id, groupId, null));
              setGroupMenu(null);
            }}
            onCreate={name => {
              createGroup(name, menuBoard.id);
              setGroupMenu(null);
            }}
            onClose={() => setGroupMenu(null)}
          />
        )}

        {groupPendingDelete && (
          <ConfirmDialog
            title="Gruppe auflösen?"
            message={
              <>
                Die Gruppe <strong>{groupPendingDelete.name}</strong> wird entfernt. Die Boards darin
                bleiben erhalten und stehen danach unter „Ohne Gruppe“.
              </>
            }
            confirmLabel="Gruppe auflösen"
            danger
            onConfirm={() => {
              setGroups(groups.filter(g => g.id !== groupPendingDelete.id));
              setGroupPendingDelete(null);
            }}
            onCancel={() => setGroupPendingDelete(null)}
          />
        )}

        {showCreate && canCreateBoard && (
          <CreateBoardDialog
            boards={boards}
            onClose={() => setShowCreate(false)}
            onCreate={options => {
              const id = onCreateBoard(options);
              setShowCreate(false);
              if (id) onSelectBoard(id);
            }}
          />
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

/**
 * Board in genau eine Gruppe legen (groupId null = aus allen Gruppen nehmen),
 * vor `beforeId` oder ans Ende.
 */
function assignBoard(
  groups: BoardGroup[],
  boardId: string,
  groupId: string | null,
  beforeId: string | null,
  newGroup?: BoardGroup
): BoardGroup[] {
  const all = newGroup ? [...groups, newGroup] : groups;
  return all.map(g => {
    // Vor sich selbst einfügen = Stelle beibehalten
    if (g.id === groupId && beforeId === boardId && g.boardIds.includes(boardId)) return g;
    const without = g.boardIds.filter(id => id !== boardId);
    if (g.id !== groupId) return { ...g, boardIds: without };
    const at = beforeId ? without.indexOf(beforeId) : -1;
    const boardIds = at >= 0 ? [...without.slice(0, at), boardId, ...without.slice(at)] : [...without, boardId];
    return { ...g, boardIds };
  });
}

function moveItem<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function GroupNameForm({
  initial,
  hint,
  onSave,
  onCancel,
}: {
  initial: string;
  hint?: string;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial);
  const save = () => {
    const trimmed = name.trim();
    if (trimmed) onSave(trimmed);
    else onCancel();
  };
  return (
    <form
      className="board-group-form"
      onSubmit={e => {
        e.preventDefault();
        save();
      }}
    >
      <input
        autoFocus
        value={name}
        onChange={e => setName(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onCancel();
          }
        }}
        placeholder="Name der Gruppe"
        maxLength={60}
      />
      {hint && <span className="board-group-form-hint">{hint}</span>}
      <button type="submit" className="btn-primary" disabled={!name.trim()}>
        Speichern
      </button>
      <button type="button" className="btn-cancel" onClick={onCancel}>
        Abbrechen
      </button>
    </form>
  );
}

function GroupMenu({
  board,
  groups,
  anchorRef,
  onAssign,
  onCreate,
  onClose,
}: {
  board: Board;
  groups: BoardGroup[];
  anchorRef: RefObject<HTMLElement | null>;
  onAssign: (groupId: string | null) => void;
  onCreate: (name: string) => void;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const floatStyle = useFloatingPosition(anchorRef, rootRef);
  const [newName, setNewName] = useState('');
  const current = groups.find(g => g.boardIds.includes(board.id))?.id ?? null;
  useEscape(onClose);

  useEffect(() => {
    const handler = (e: PointerEvent) => {
      const target = e.target as Node;
      if (anchorRef.current?.contains(target)) return; // Auslöser schaltet selbst um
      if (rootRef.current && !rootRef.current.contains(target)) onClose();
    };
    document.addEventListener('pointerdown', handler);
    return () => document.removeEventListener('pointerdown', handler);
  }, [anchorRef, onClose]);

  return (
    <Portal>
      <div className="board-group-menu" ref={rootRef} style={floatStyle} role="menu">
        <div className="board-group-menu-title">„{board.title}“ in Gruppe</div>
        {[{ id: null as string | null, name: 'Keine Gruppe' }, ...groups].map(g => (
          <button
            key={g.id ?? 'none'}
            role="menuitemradio"
            aria-checked={current === g.id}
            className={current === g.id ? 'active' : ''}
            onClick={() => onAssign(g.id)}
          >
            <span className="board-group-menu-check">{current === g.id && <Icon icon={faCheck} />}</span>
            {g.name}
          </button>
        ))}
        <form
          className="board-group-menu-new"
          onSubmit={e => {
            e.preventDefault();
            if (newName.trim()) onCreate(newName.trim());
          }}
        >
          <input
            value={newName}
            onChange={e => setNewName(e.target.value)}
            placeholder="Neue Gruppe …"
            maxLength={60}
          />
          <button type="submit" disabled={!newName.trim()}>
            Anlegen
          </button>
        </form>
      </div>
    </Portal>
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
            <button className="close-btn" onClick={onCancel} aria-label="Schließen"><Icon icon={faXmark} /></button>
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
  groupMenuOpen,
  onOpenGroupMenu,
  dragging,
  dropBefore,
  dropAfter,
  onDragStart,
  onDragEnd,
  onDragOverTile,
}: {
  board: Board;
  readOnly: boolean;
  onClick: () => void;
  onDelete: () => void;
  groupMenuOpen: boolean;
  onOpenGroupMenu: (anchor: RefObject<HTMLElement | null>) => void;
  dragging: boolean;
  dropBefore: boolean;
  dropAfter: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  /** after = Zeiger in der rechten Hälfte der Kachel */
  onDragOverTile: (after: boolean) => void;
}) {
  const groupBtnRef = useRef<HTMLButtonElement>(null);
  return (
    <div
      className={`board-tile${board.backgroundImage ? ' has-image' : ''}${groupMenuOpen ? ' menu-open' : ''}${dragging ? ' dragging' : ''}${dropBefore ? ' drop-before' : ''}${dropAfter ? ' drop-after' : ''}`}
      style={boardBackgroundStyle(board)}
      onClick={onClick}
      draggable
      onDragStart={e => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', board.title);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onDragOver={e => {
        const r = e.currentTarget.getBoundingClientRect();
        onDragOverTile(e.clientX > r.left + r.width / 2);
      }}
    >
      <span className="board-tile-title">{board.title}</span>
      {board.starred && <span className="board-tile-star" title="Markiert"><Icon icon={faStar} /></span>}
      {readOnly ? (
        <span className="board-tile-readonly" title="Nur Leserechte">Nur lesen</span>
      ) : (
      <button
        className="board-tile-delete"
        title="Board löschen"
        aria-label="Board löschen"
        onClick={e => {
          e.stopPropagation();
          onDelete();
        }}
      >
        <Icon icon={faTrashCan} />
      </button>
      )}
      <button
        ref={groupBtnRef}
        className="board-tile-group"
        title="Gruppe wählen"
        aria-label="Gruppe wählen"
        aria-expanded={groupMenuOpen}
        onClick={e => {
          e.stopPropagation();
          onOpenGroupMenu(groupBtnRef);
        }}
      >
        <Icon icon={faFolder} />
      </button>
    </div>
  );
}
