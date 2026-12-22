import { useLayoutEffect, useRef } from 'react';
import { Draggable, type DraggableProvidedDraggableProps } from '@hello-pangea/dnd';
import { landCardFlight } from '../utils/cardFlight';
import type { Card, Label } from '../types';
import { Avatar } from './Avatar';
import { labelStyle } from '../utils/color';
import './CardItem.css';

/** Geräte ohne Hover (Touch) oder schmale Bildschirme: keine Schnellbearbeitung. */
const TOUCH_OR_NARROW = '(hover: none), (max-width: 640px)';
import { dueStatus, dueTone, DUE_LABEL, formatDueShort } from '../utils/dates';
import { describeRecurrence } from '../utils/recurrence';
import { RepeatIcon } from './RepeatIcon';

interface CardItemProps {
  card: Card;
  index: number;
  /** Lookup table for label IDs → label objects. */
  boardLabels: Label[];
  /** Erstes Bild unter den Anhängen als Vorschau zeigen. */
  showCover?: boolean;
  /** Nur ansehen: kein Ziehen, Abhaken oder Schnellbearbeiten. */
  readOnly?: boolean;
  /** Eigentlich ausgeblendet (Fälligkeitsfilter), nur durch die Suche sichtbar. */
  filteredOut?: boolean;
  onClick: () => void;
  /** Öffnet die Schnellbearbeitung; rect = Position der Karte. */
  onQuickEdit: (rect: DOMRect) => void;
  onToggleComplete: () => void;
  /** Neue Karte direkt über dieser Karte anlegen (Klick in den Spalt darüber). */
  onInsertBefore?: () => void;
}

export function CardItem({ card, index, boardLabels, showCover = true, readOnly = false, filteredOut = false, onClick, onQuickEdit, onToggleComplete, onInsertBefore }: CardItemProps) {
  const openQuickEdit = (el: Element) => {
    // Auf dem Handy/Touch keine Schnellbearbeitung — dort öffnet ein Tipp die Karte direkt.
    if (readOnly) return;
    if (window.matchMedia(TOUCH_OR_NARROW).matches) return;
    const cardEl = el.closest('.card-item');
    if (cardEl) onQuickEdit(cardEl.getBoundingClientRect());
  };
  const allItems = card.checklists.flatMap(cl => cl.items);
  const completedChecklist = allItems.filter(i => i.completed).length;
  const totalChecklist = allItems.length;
  const attachmentCount = card.attachments?.length ?? 0;
  const cover = showCover ? card.attachments?.find(a => a.isImage && !a.isLink) : undefined;
  const hasBadges = !!card.description || totalChecklist > 0 || !!card.dueDate || attachmentCount > 0;

  // Nach automatischem Verschieben (Abhaken) von der alten Position hereinfliegen
  const cardElRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (cardElRef.current) landCardFlight(card.id, cardElRef.current);
    // Nur beim Einhängen: die verschobene Karte wird in der Zielliste neu angelegt
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Draggable draggableId={card.id} index={index} isDragDisabled={readOnly}>
      {(provided, snapshot) => (
        <div
          className={`card-item ${snapshot.isDragging ? 'dragging' : ''} ${card.completed ? 'completed' : ''} ${filteredOut ? 'filtered-out' : ''}`}
          ref={el => {
            provided.innerRef(el);
            cardElRef.current = el;
          }}
          {...provided.draggableProps}
          style={withTilt(provided.draggableProps.style, snapshot.isDragging && !snapshot.isDropAnimating)}
          {...provided.dragHandleProps}
          onClick={onClick}
          onContextMenu={e => {
            // Langes Drücken auf Touch startet das Ziehen bzw. ist das System-Menü — nicht abfangen.
            if (readOnly || window.matchMedia(TOUCH_OR_NARROW).matches) return;
            e.preventDefault();
            openQuickEdit(e.currentTarget);
          }}
        >
          {onInsertBefore && !snapshot.isDragging && (
            <button
              type="button"
              className="card-insert"
              title="Hier eine Karte einfügen"
              aria-label="Hier eine Karte einfügen"
              // Weder Ziehen noch Öffnen der Karte auslösen
              onMouseDown={e => e.stopPropagation()}
              onPointerDown={e => e.stopPropagation()}
              onTouchStart={e => e.stopPropagation()}
              onClick={e => {
                e.stopPropagation();
                onInsertBefore();
              }}
            >
              <span className="card-insert-plus" aria-hidden="true">+</span>
            </button>
          )}
          {filteredOut && (
            <div className="card-filtered-hint" title="Diese Karte ist durch den Filter „Zukünftige ausblenden“ ausgeblendet und erscheint nur in der Suche.">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 5h18l-7 8v6l-4-2v-4L3 5z" />
              </svg>
              Ausgeblendet
            </div>
          )}
          {cover && (
            <div className="card-cover">
              <img src={cover.imageUrl || cover.url} alt="" loading="lazy" draggable={false} />
            </div>
          )}
          {card.labelIds.length > 0 && (
            <div className="card-labels">
              {card.labelIds.map(id => {
                const label = boardLabels.find(l => l.id === id);
                if (!label) return null;
                return (
                  <span
                    key={label.id}
                    className="card-label"
                    style={labelStyle(label.color)}
                    title={label.name}
                  >
                    {label.name}
                  </span>
                );
              })}
            </div>
          )}
          <div className="card-title-row">
            <button
              type="button"
              className="card-complete-btn"
              role="checkbox"
              aria-checked={!!card.completed}
              aria-disabled={readOnly || undefined}
              disabled={readOnly}
              aria-label={card.completed ? 'Als nicht erledigt markieren' : 'Als erledigt markieren'}
              title={card.completed ? 'Als nicht erledigt markieren' : 'Als erledigt markieren'}
              onClick={e => {
                e.stopPropagation();
                onToggleComplete();
              }}
            >
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            </button>
            <span className="card-title">{card.title}</span>
          </div>
          {(hasBadges || card.assignees.length > 0) && (
            <div className="card-footer">
              <div className="card-badges">
                {card.description && (
                  <span className="badge" title="Beschreibung vorhanden">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M4 5h16v2H4V5zm0 4h16v2H4V9zm0 4h10v2H4v-2z"/>
                    </svg>
                  </span>
                )}
                {attachmentCount > 0 && (
                  <span className="badge" title={`${attachmentCount} ${attachmentCount === 1 ? 'Anhang' : 'Anhänge'}`}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                    </svg>
                    {attachmentCount}
                  </span>
                )}
                {totalChecklist > 0 && (
                  <span className={`badge checklist-badge ${completedChecklist === totalChecklist ? 'complete' : ''}`}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z"/>
                    </svg>
                    {completedChecklist}/{totalChecklist}
                  </span>
                )}
                {card.dueDate && (
                  <span
                    className={`badge due-badge due-${dueTone(dueStatus(card.dueDate, card.completed))}`}
                    title={[
                      DUE_LABEL[dueStatus(card.dueDate, card.completed)] ?? 'Fällig',
                      card.recurrence ? `Wiederholung: ${describeRecurrence(card.recurrence)}` : '',
                    ].filter(Boolean).join(' · ')}
                  >
                    🕐 {formatDueShort(card.dueDate)}
                    {card.recurrence && (
                      <span className="due-repeat" aria-label="wiederkehrend">
                        <RepeatIcon />
                      </span>
                    )}
                  </span>
                )}
              </div>
              {card.assignees.length > 0 && (
                <div className="card-avatars">
                  {card.assignees.slice(0, 4).map(a => (
                    <span key={a.id} className="card-avatar-wrap" title={`${a.firstName} ${a.lastName}`}>
                      <Avatar person={a} />
                    </span>
                  ))}
                  {card.assignees.length > 4 && (
                    <span className="avatar avatar-initials avatar-overflow">
                      +{card.assignees.length - 4}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
          {!readOnly && (
          <button
            type="button"
            className="card-edit-btn"
            onClick={e => {
              e.stopPropagation();
              openQuickEdit(e.currentTarget);
            }}
            title="Karte bearbeiten"
            aria-label="Karte bearbeiten"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
            </svg>
          </button>
          )}
        </div>
      )}
    </Draggable>
  );
}

/**
 * Schräglage beim Ziehen (wie Trello), kombiniert mit dem transform der
 * DnD-Bibliothek. Beim Ablegen fällt die Drehung weg; die Bibliothek setzt
 * dann selbst eine Transition auf transform, dadurch dreht sich die Karte
 * weich zurück statt zu springen.
 */
function withTilt(
  style: DraggableProvidedDraggableProps['style'],
  tilt: boolean
): DraggableProvidedDraggableProps['style'] {
  if (!tilt || !style?.transform) return style;
  return { ...style, transform: `${style.transform} rotate(3deg)` };
}
