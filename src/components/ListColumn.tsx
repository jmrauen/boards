import { Fragment, useRef, useState } from 'react';
import { Draggable, Droppable } from '@hello-pangea/dnd';
import type { List, Card, Label } from '../types';
import { CardItem } from './CardItem';
import { useClickOutside } from '../utils/useClickOutside';
import { useEscape } from '../utils/useEscape';
import { ListHelpPanel } from './ListHelp';
import { useHelpCollapsed } from '../utils/listHelp';
import './ListColumn.css';

interface ListColumnProps {
  list: List;
  index: number;
  cards: Card[];
  /** Karte ist eigentlich durch den Filter ausgeblendet (nur bei Suche sichtbar). */
  isCardFilteredOut?: (card: Card) => boolean;
  boardLabels: Label[];
  /** Bildvorschau auf den Karten zeigen. */
  showCardCovers: boolean;
  /** Nur ansehen: keine Bearbeitung, kein Ziehen. */
  readOnly?: boolean;
  onUpdateTitle: (title: string) => void;
  /** Leerer Text entfernt den Hilfetext. */
  onUpdateHelpText: (text: string) => void;
  onArchive: () => void;
  /** Titel aller sichtbaren Listen des Boards (für „Verschieben“). */
  listTitles?: string[];
  /** Liste an diese sichtbare Position verschieben. */
  onMoveTo?: (position: number) => void;
  /** Ohne `beforeCardId` ans Ende des Stapels. */
  onCreateCard: (title: string, beforeCardId?: string) => string;
  onQuickEditCard: (card: Card, rect: DOMRect) => void;
  onToggleCardComplete: (card: Card) => void;
  onCardClick: (card: Card) => void;
}

export function ListColumn({
  list,
  index,
  cards,
  isCardFilteredOut,
  boardLabels,
  showCardCovers,
  readOnly = false,
  onUpdateTitle,
  onUpdateHelpText,
  onArchive,
  listTitles = [],
  onMoveTo,
  onCreateCard,
  onQuickEditCard,
  onToggleCardComplete,
  onCardClick,
}: ListColumnProps) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(list.title);
  const [showMenu, setShowMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useClickOutside(menuRef, () => setShowMenu(false), showMenu);
  useEscape(() => setShowMenu(false), showMenu);
  const helpText = list.helpText?.trim() ?? '';
  const [editingHelp, setEditingHelp] = useState(false);
  const [helpCollapsed, setHelpCollapsed] = useHelpCollapsed(list.id);
  const [addingCard, setAddingCard] = useState(false);
  const [newCardTitle, setNewCardTitle] = useState('');
  // Karte zwischen zwei Karten einfügen: ID der Karte, vor der eingefügt wird
  const [insertBeforeId, setInsertBeforeId] = useState<string | null>(null);
  const [insertTitle, setInsertTitle] = useState('');

  const closeInsert = () => {
    setInsertBeforeId(null);
    setInsertTitle('');
  };

  const handleInsertCard = () => {
    if (!insertBeforeId || !insertTitle.trim()) return;
    // Form bleibt offen: weitere Karten landen jeweils dahinter, vor derselben Karte
    onCreateCard(insertTitle.trim(), insertBeforeId);
    setInsertTitle('');
  };

  const handleTitleSave = () => {
    if (title.trim() && title.trim() !== list.title) {
      onUpdateTitle(title.trim());
    } else {
      setTitle(list.title);
    }
    setEditing(false);
  };

  const handleAddCard = () => {
    if (!newCardTitle.trim()) return;
    onCreateCard(newCardTitle.trim());
    setNewCardTitle('');
  };

  // Schwebender Scrollbalken: liegt über den Karten (kein reservierter Platz)
  // und ist nur während des Scrollens sichtbar. Direkt am DOM gesetzt → kein Re-Render.
  const scrollTimer = useRef<number | null>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const handleCardsScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const thumb = thumbRef.current;
    if (!thumb) return;
    const { scrollTop, scrollHeight, clientHeight, offsetTop } = el;
    if (scrollHeight <= clientHeight) return;
    const inset = 4;
    const track = clientHeight - inset * 2;
    const height = Math.max(24, (clientHeight / scrollHeight) * track);
    const top = offsetTop + inset + (scrollTop / (scrollHeight - clientHeight)) * (track - height);
    thumb.style.height = `${height}px`;
    thumb.style.transform = `translateY(${top}px)`;
    thumb.classList.add('visible');
    if (scrollTimer.current) window.clearTimeout(scrollTimer.current);
    scrollTimer.current = window.setTimeout(() => thumb.classList.remove('visible'), 900);
  };

  return (
    <Draggable draggableId={list.id} index={index} isDragDisabled={readOnly}>
      {(provided) => (
        <div
          className="list-column"
          data-list-id={list.id}
          ref={provided.innerRef}
          {...provided.draggableProps}
        >
          <div className="list-header" {...provided.dragHandleProps}>
            {editing ? (
              <input
                className="list-title-input"
                autoFocus
                value={title}
                onChange={e => setTitle(e.target.value)}
                onBlur={handleTitleSave}
                onKeyDown={e => { if (e.key === 'Enter') handleTitleSave(); }}
              />
            ) : (
              <h3 className={`list-title${readOnly ? ' readonly' : ''}`} onClick={() => !readOnly && setEditing(true)}>
                {list.title}
              </h3>
            )}
            <span
              className="list-count"
              title={`${cards.length} ${cards.length === 1 ? 'Karte' : 'Karten'}`}
            >
              {cards.length}
            </span>
            {helpText && !editingHelp && (
              <button
                className={`list-help-btn${helpCollapsed ? '' : ' active'}`}
                onClick={() => setHelpCollapsed(!helpCollapsed)}
                aria-expanded={!helpCollapsed}
                title={helpCollapsed ? 'Hilfetext anzeigen' : 'Hilfetext ausblenden'}
                aria-label={helpCollapsed ? 'Hilfetext anzeigen' : 'Hilfetext ausblenden'}
              >
                ?
              </button>
            )}
            {!readOnly && (
            <div className="list-menu-wrapper" ref={menuRef}>
              <button className="list-menu-btn" onClick={() => setShowMenu(!showMenu)}>⋯</button>
              {showMenu && (
                <div className="dropdown-menu list-dropdown">
                  <div className="dropdown-header">Listenaktionen</div>
                  <button className="dropdown-item" onClick={() => { setAddingCard(true); setShowMenu(false); }}>
                    Karte hinzufügen…
                  </button>
                  <button
                    className="dropdown-item"
                    onClick={() => { setEditingHelp(true); setHelpCollapsed(false); setShowMenu(false); }}
                  >
                    {helpText ? 'Hilfetext bearbeiten…' : 'Hilfetext hinzufügen…'}
                  </button>
                  {onMoveTo && listTitles.length > 1 && (
                    <label className="list-move-row">
                      <span>Verschieben an</span>
                      <select
                        value={index}
                        onChange={e => {
                          onMoveTo(Number(e.target.value));
                          setShowMenu(false);
                        }}
                      >
                        {listTitles.map((t, i) => (
                          <option key={i} value={i}>
                            {i + 1}{i === index ? ' (aktuell)' : ` · ${i < index ? 'vor' : 'nach'} „${t}“`}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <button className="dropdown-item" onClick={() => { onArchive(); setShowMenu(false); }}>
                    Liste archivieren
                  </button>
                </div>
              )}
            </div>
            )}
          </div>

          {(editingHelp || (helpText && !helpCollapsed)) && (
            <ListHelpPanel
              key={editingHelp ? 'edit' : 'view'}
              text={helpText}
              editing={editingHelp}
              onCancel={() => setEditingHelp(false)}
              onSave={text => {
                if (text !== helpText) onUpdateHelpText(text);
                setEditingHelp(false);
              }}
            />
          )}

          <Droppable droppableId={list.id} type="card">
            {(dropProvided, snapshot) => (
              <div
                className={`list-cards ${snapshot.isDraggingOver ? 'dragging-over' : ''}`}
                ref={dropProvided.innerRef}
                onScroll={handleCardsScroll}
                {...dropProvided.droppableProps}
              >
                {cards.map((card, cardIndex) => (
                  <Fragment key={card.id}>
                    {insertBeforeId === card.id && (
                      <div className="add-card-form insert-card-form">
                        <textarea
                          autoFocus
                          value={insertTitle}
                          onChange={e => setInsertTitle(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleInsertCard(); }
                            if (e.key === 'Escape') { e.preventDefault(); closeInsert(); }
                          }}
                          onBlur={() => { if (!insertTitle.trim()) closeInsert(); }}
                          placeholder="Titel für die neue Karte eingeben…"
                          rows={2}
                        />
                        <div className="add-card-actions">
                          <button className="btn-primary" onMouseDown={e => e.preventDefault()} onClick={handleInsertCard}>
                            Karte einfügen
                          </button>
                          <button className="btn-cancel" onMouseDown={e => e.preventDefault()} onClick={closeInsert}>✕</button>
                        </div>
                      </div>
                    )}
                    <CardItem
                      card={card}
                      index={cardIndex}
                      boardLabels={boardLabels}
                      showCover={showCardCovers}
                      readOnly={readOnly}
                      filteredOut={isCardFilteredOut?.(card) ?? false}
                      onClick={() => onCardClick(card)}
                      onQuickEdit={rect => onQuickEditCard(card, rect)}
                      onToggleComplete={() => onToggleCardComplete(card)}
                      onInsertBefore={
                        // Oberste Karte: Einfügen über ihr = an den Anfang
                        readOnly || insertBeforeId === card.id ? undefined : () => {
                          setInsertBeforeId(card.id);
                          setInsertTitle('');
                          setAddingCard(false);
                        }
                      }
                    />
                  </Fragment>
                ))}
                {dropProvided.placeholder}
              </div>
            )}
          </Droppable>

          <div className="list-scroll-thumb" ref={thumbRef} aria-hidden="true" />
          {!readOnly && (
          <div className="list-footer">
            {addingCard ? (
              <div className="add-card-form">
                <textarea
                  autoFocus
                  value={newCardTitle}
                  onChange={e => setNewCardTitle(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleAddCard(); }
                    if (e.key === 'Escape') { setAddingCard(false); setNewCardTitle(''); }
                  }}
                  placeholder="Titel für diese Karte eingeben…"
                  rows={3}
                />
                <div className="add-card-actions">
                  <button className="btn-primary" onClick={handleAddCard}>Karte hinzufügen</button>
                  <button className="btn-cancel" onClick={() => { setAddingCard(false); setNewCardTitle(''); }}>✕</button>
                </div>
              </div>
            ) : (
              <button className="add-card-btn" onClick={() => setAddingCard(true)}>
                + Karte hinzufügen
              </button>
            )}
          </div>
          )}
        </div>
      )}
    </Draggable>
  );
}
