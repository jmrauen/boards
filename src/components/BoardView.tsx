import { useEffect, useRef, useState, lazy, Suspense } from 'react';
import { DragDropContext, Droppable, type BeforeCapture, type DropResult } from '@hello-pangea/dnd';
import type { Board, Card, ChecklistTemplate, Label, Assignee, ChecklistItem } from '../types';
// Note: `boardLabels` is derived from `board.labels` and passed to children
// so they don't need to know about the parent Board shape.
import type { List as ListType } from '../types';
import { ListColumn } from './ListColumn';
// Karten-Dialog samt Markdown-Renderer (~150 KB) erst bei Bedarf laden.
// Das CSS bleibt im Haupt-Bundle, weil Picker/Avatare es auch außerhalb nutzen.
import './CardModal.css';
const loadCardModal = () => import('./CardModal');
const CardModal = lazy(() => loadCardModal().then(m => ({ default: m.CardModal })));
import { QuickEditCard } from './QuickEditCard';
import type { MoveTarget } from './MoveCardDialog';
import { isFutureDue } from '../utils/useCardFilter';
import { cardMatches, normalize } from '../utils/search';
import { today } from '../utils/dates';
import { boardAssignees } from '../utils/persons';
import './BoardView.css';

interface BoardViewProps {
  board: Board;
  /** Nur ansehen: keine Bearbeitung, kein Ziehen. */
  readOnly?: boolean;
  /** Karten mit Fälligkeit in der Zukunft ausblenden. */
  hideFutureDue?: boolean;
  /** Suchbegriff: nur passende Karten zeigen. */
  searchQuery?: string;
  /** Name des angemeldeten Users. */
  currentUserName?: string;
  lists: Record<string, ListType>;
  cards: Record<string, Card>;
  onCreateList: (boardId: string, title: string) => string;
  onUpdateList: (id: string, updates: Partial<ListType>) => void;
  onArchiveList: (boardId: string, listId: string) => void;
  onCreateCard: (listId: string, title: string, beforeCardId?: string) => string;
  onUpdateCard: (id: string, updates: Partial<Card>) => void;
  onRefreshCard: (id: string) => Promise<Card | undefined>;
  onArchiveCard: (listId: string, cardId: string) => void;
  onToggleLabel: (cardId: string, labelId: string) => void;
  onCreateBoardLabel: (boardId: string, name: string, color: string) => string;
  onUpdateBoardLabel: (boardId: string, labelId: string, updates: Partial<Label>) => void;
  onDeleteBoardLabel: (boardId: string, labelId: string) => void;
  onToggleAssignee: (
    cardId: string,
    person: Assignee
  ) => { changed: boolean; blockedBy: ChecklistItem[] };
  onAddChecklist: (cardId: string, title: string, items?: string[]) => string;
  /** Checklisten-Vorlagen des Boards speichern. */
  onUpdateChecklistTemplates?: (boardId: string, templates: ChecklistTemplate[]) => void;
  onUpdateChecklistTitle: (cardId: string, checklistId: string, title: string) => void;
  onDeleteChecklist: (cardId: string, checklistId: string) => void;
  onAddChecklistItem: (cardId: string, checklistId: string, text: string | string[]) => void;
  onToggleChecklistItem: (cardId: string, checklistId: string, itemId: string) => void;
  onDeleteChecklistItem: (cardId: string, checklistId: string, itemId: string) => void;
  onMoveChecklistItem: (cardId: string, srcClId: string, destClId: string, srcIdx: number, destIdx: number) => void;
  onMoveChecklist: (cardId: string, srcIdx: number, destIdx: number) => void;
  onUpdateChecklistItemText: (cardId: string, checklistId: string, itemId: string, text: string) => void;
  onSetChecklistItemAssignee: (
    cardId: string,
    checklistId: string,
    itemId: string,
    person: Assignee | null
  ) => void;
  onMoveCard: (srcList: string, destList: string, srcIdx: number, destIdx: number) => void;
  onMoveCardToList: (srcListId: string, destListId: string, cardId: string) => void;
  /** Andere Boards als Ziel für „In anderes Board …“. */
  moveTargets?: MoveTarget[];
  onMoveCardToBoard?: (cardId: string, boardId: string, listId: string) => void;
  onMoveList: (boardId: string, srcIdx: number, destIdx: number) => void;
  onAddCardComment: (cardId: string, body: string, mentions?: Assignee[]) => void;
  onUpdateCardComment: (cardId: string, commentId: string, body: string) => void;
  onDeleteCardComment: (cardId: string, commentId: string) => void;
  /** Optional: open this card's modal automatically (used by notification clicks). */
  openCardId?: string | null;
  /** Called once the auto-open has been applied so the parent can clear its trigger. */
  onCardOpened?: () => void;
  /** Eine Karte wurde geöffnet (z. B. um ihre Benachrichtigungen als gelesen zu merken). */
  onCardViewed?: (cardId: string) => void;
}

export function BoardView({
  board,
  readOnly = false,
  hideFutureDue = false,
  searchQuery = '',
  currentUserName,
  lists,
  cards,
  onCreateList,
  onUpdateList,
  onArchiveList,
  onCreateCard,
  onUpdateCard,
  onRefreshCard,
  onArchiveCard,
  onToggleLabel,
  onCreateBoardLabel,
  onUpdateBoardLabel,
  onDeleteBoardLabel,
  onToggleAssignee,
  onAddChecklist,
  onUpdateChecklistTemplates,
  onUpdateChecklistTitle,
  onDeleteChecklist,
  onAddChecklistItem,
  onToggleChecklistItem,
  onDeleteChecklistItem,
  onMoveChecklistItem,
  onMoveChecklist,
  onUpdateChecklistItemText,
  onSetChecklistItemAssignee,
  onMoveCard,
  onMoveCardToList,
  moveTargets = [],
  onMoveCardToBoard,
  onMoveList,
  onAddCardComment,
  onUpdateCardComment,
  onDeleteCardComment,
  openCardId,
  onCardOpened,
  onCardViewed,
}: BoardViewProps) {
  const [addingList, setAddingList] = useState(false);
  // Während des Ziehens das Einrasten der Listen (Mobil) abschalten, sonst kämpft es mit dem Auto-Scroll.
  const [dragging, setDragging] = useState(false);
  const [newListTitle, setNewListTitle] = useState('');
  const [selectedCardInfo, setSelectedCardInfo] = useState<{ cardId: string; listId: string } | null>(null);

  const selectedCard = selectedCardInfo ? cards[selectedCardInfo.cardId] : null;
  // Die Liste einer geöffneten Karte immer aus dem Zustand ableiten — sie kann
  // sich ändern, z. B. durch „Abgehakte Karten verschieben nach …“.
  const listOfCard = (cardId: string, fallback: string) =>
    board.listOrder.find(lid => lists[lid]?.cardIds.includes(cardId)) ?? fallback;
  const selectedListId = selectedCardInfo ? listOfCard(selectedCardInfo.cardId, selectedCardInfo.listId) : '';
  const [quickEdit, setQuickEdit] = useState<{ cardId: string; listId: string; rect: DOMRect } | null>(null);
  const quickEditCard = quickEdit ? cards[quickEdit.cardId] : null;
  const quickEditListId = quickEdit ? listOfCard(quickEdit.cardId, quickEdit.listId) : '';

  // Dialog im Leerlauf vorladen, damit das erste Öffnen einer Karte sofort geht.
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1500));
    idle(() => void loadCardModal());
  }, []);

  // Beim Öffnen einer Karte ihre Benachrichtigungen als gelesen merken.
  const viewedCardId = selectedCardInfo?.cardId;
  useEffect(() => {
    if (viewedCardId) onCardViewed?.(viewedCardId);
  }, [viewedCardId, onCardViewed]);

  // React to externally-requested card opens (e.g. notification click): find
  // the list containing the card on this board and open its modal.
  useEffect(() => {
    if (!openCardId) return;
    const listId = board.listOrder.find(lid =>
      lists[lid]?.cardIds.includes(openCardId)
    );
    if (listId) {
      setSelectedCardInfo({ cardId: openCardId, listId });
      onCardOpened?.();
    }
  }, [openCardId, board.listOrder, lists, onCardOpened]);

  // ── Seitliches Scrollen beim Ziehen ───────────────────────────────
  // Jeder Stapel scrollt senkrecht für sich. Die DnD-Bibliothek kennt aber
  // nur einen Scrollbereich pro Ablageziel: Wäre das der Stapel, würde sie
  // das Board beim Ziehen nie seitlich scrollen. Deshalb schalten die Stapel
  // für die Dauer des Ziehens auf overflow: hidden (data-card-drag, siehe
  // BoardView.css). Die Scrollposition bleibt dabei erhalten, und die
  // Bibliothek nimmt das Board als Scrollbereich und scrollt es am Rand mit.
  const boardRef = useRef<HTMLDivElement>(null);

  const handleBeforeCapture = (before: BeforeCapture) => {
    const boardEl = boardRef.current;
    // Nur Karten (Listen haben ihre eigene Liste als draggableId).
    if (!boardEl || lists[before.draggableId]) return;
    // Direkt am DOM setzen: muss vor dem Erfassen der Maße wirken.
    boardEl.dataset.cardDrag = '';
  };

  // Sichtbare Karten eines Stapels: ohne archivierte und ohne ausgefilterte
  const todayStr = today();
  const q = normalize(searchQuery.trim());
  /** Karte wäre durch den Fälligkeitsfilter ausgeblendet. */
  const isFilteredOut = (card: Card) => hideFutureDue && isFutureDue(card, todayStr);
  // Bei aktiver Suche auch ausgeblendete Karten finden (werden markiert dargestellt)
  const isVisible = (card: Card | undefined): card is Card =>
    !!card &&
    !card.archived &&
    (q ? cardMatches(card, q, board.labels ?? []) : !isFilteredOut(card));
  const visibleCardIds = (listId: string) =>
    (lists[listId]?.cardIds ?? []).filter(id => isVisible(cards[id]));

  /**
   * Die DnD-Bibliothek liefert Positionen unter den *sichtbaren* Karten.
   * Gespeichert wird aber die vollständige Reihenfolge (inkl. archivierter und
   * ausgeblendeter Karten) — daher hier auf echte Indizes umrechnen.
   */
  const toRealIndices = (srcListId: string, destListId: string, cardId: string, visibleDest: number) => {
    const srcIds = lists[srcListId].cardIds;
    const srcIdx = srcIds.indexOf(cardId);
    // Zielreihenfolge so, wie moveCard sie nach dem Herausnehmen sieht
    const destIds = (srcListId === destListId ? srcIds : lists[destListId].cardIds).filter(id => id !== cardId);
    const visible = destIds.filter(id => isVisible(cards[id]));
    let destIdx: number;
    if (visibleDest < visible.length) {
      destIdx = destIds.indexOf(visible[visibleDest]);
    } else if (visible.length > 0) {
      destIdx = destIds.indexOf(visible[visible.length - 1]) + 1;
    } else {
      destIdx = destIds.length;
    }
    return { srcIdx, destIdx };
  };

  const handleDragEnd = (result: DropResult) => {
    if (boardRef.current) delete boardRef.current.dataset.cardDrag;
    const { source, destination, type, draggableId } = result;
    if (!destination) return;

    if (source.droppableId === destination.droppableId && source.index === destination.index) return;

    if (type === 'list') {
      moveVisibleList(source.index, destination.index);
    } else {
      const { srcIdx, destIdx } = toRealIndices(
        source.droppableId,
        destination.droppableId,
        draggableId,
        destination.index
      );
      if (srcIdx < 0) return;
      onMoveCard(source.droppableId, destination.droppableId, srcIdx, destIdx);
    }
  };

  const handleAddList = () => {
    if (!newListTitle.trim()) return;
    onCreateList(board.id, newListTitle.trim());
    setNewListTitle('');
  };

  // Vorschläge „Zuletzt zugewiesen“: nur Personen aus diesem Board
  const boardPeople = boardAssignees(board, lists, cards);

  const activeLists = board.listOrder
    .map(id => lists[id])
    .filter(l => l && !l.archived);

  /**
   * Verschiebt eine sichtbare Liste an eine sichtbare Position. Die Indizes
   * zählen nur nicht archivierte Listen, `listOrder` enthält aber auch die
   * archivierten — deshalb hier auf die echten Positionen umrechnen.
   */
  function moveVisibleList(fromVisible: number, toVisible: number) {
    const moved = activeLists[fromVisible];
    if (!moved || fromVisible === toVisible) return;
    const srcIdx = board.listOrder.indexOf(moved.id);
    const rest = board.listOrder.filter(id => id !== moved.id);
    const visibleRest = activeLists.filter(l => l.id !== moved.id);
    const destIdx =
      toVisible < visibleRest.length
        ? rest.indexOf(visibleRest[toVisible].id)
        : rest.indexOf(visibleRest[visibleRest.length - 1].id) + 1;
    if (srcIdx < 0 || destIdx < 0) return;
    onMoveList(board.id, srcIdx, destIdx);
  }

  return (
    <DragDropContext
      onBeforeCapture={handleBeforeCapture}
      onDragStart={() => setDragging(true)}
      onDragEnd={result => {
        setDragging(false);
        handleDragEnd(result);
      }}
    >
    <div
      ref={boardRef}
      // Kein eigener Hintergrund: der liegt auf .app (App.tsx), damit er auch hinter der Glas-Kopfzeile liegt
      className={`board-view ${dragging ? 'dnd-active' : ''}`}
    >
        <Droppable droppableId="board" direction="horizontal" type="list">
          {(provided) => (
            <div className="lists-container" ref={provided.innerRef} {...provided.droppableProps}>
              {activeLists.map((list, index) => (
                <ListColumn
                  key={list.id}
                  list={list}
                  index={index}
                  cards={visibleCardIds(list.id).map(id => cards[id])}
                  isCardFilteredOut={isFilteredOut}
                  boardLabels={board.labels ?? []}
                  showCardCovers={board.showCardCovers !== false}
                  readOnly={readOnly}
                  onUpdateTitle={(title) => onUpdateList(list.id, { title })}
                  onUpdateHelpText={(helpText) => onUpdateList(list.id, { helpText })}
                  onArchive={() => onArchiveList(board.id, list.id)}
                  listTitles={activeLists.map(l => l.title)}
                  onMoveTo={position => moveVisibleList(index, position)}
                  onCreateCard={(title, beforeCardId) => onCreateCard(list.id, title, beforeCardId)}
                  onQuickEditCard={(card, rect) => setQuickEdit({ cardId: card.id, listId: list.id, rect })}
                  onToggleCardComplete={(card) => onUpdateCard(card.id, { completed: !card.completed })}
                  onCardClick={(card) => setSelectedCardInfo({ cardId: card.id, listId: list.id })}
                />
              ))}
              {provided.placeholder}
              {!readOnly && (
              <div className="add-list-wrapper">
                {addingList ? (
                  <div className="add-list-form">
                    <input
                      autoFocus
                      value={newListTitle}
                      onChange={e => setNewListTitle(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') handleAddList();
                        if (e.key === 'Escape') { setAddingList(false); setNewListTitle(''); }
                      }}
                      placeholder="Listentitel eingeben…"
                    />
                    <div className="add-list-actions">
                      <button className="btn-primary" onClick={handleAddList}>Liste hinzufügen</button>
                      <button className="btn-cancel" onClick={() => { setAddingList(false); setNewListTitle(''); }}>✕</button>
                    </div>
                  </div>
                ) : (
                  <button className="add-list-btn" onClick={() => setAddingList(true)}>
                    + Weitere Liste hinzufügen
                  </button>
                )}
              </div>
              )}
            </div>
          )}
        </Droppable>

      {quickEdit && quickEditCard && !readOnly && (
        <QuickEditCard
          card={quickEditCard}
          boardPeople={boardPeople}
          rect={quickEdit.rect}
          listId={quickEditListId}
          lists={activeLists}
          boardLabels={board.labels ?? []}
          onClose={() => setQuickEdit(null)}
          onOpen={() => {
            setSelectedCardInfo({ cardId: quickEdit.cardId, listId: quickEditListId });
            setQuickEdit(null);
          }}
          onUpdate={(updates) => onUpdateCard(quickEdit.cardId, updates)}
          onToggleLabel={(labelId) => onToggleLabel(quickEdit.cardId, labelId)}
          onCreateLabel={(name, color) => onCreateBoardLabel(board.id, name, color)}
          onUpdateLabel={(labelId, updates) => onUpdateBoardLabel(board.id, labelId, updates)}
          onDeleteLabel={(labelId) => onDeleteBoardLabel(board.id, labelId)}
          onToggleAssignee={(person) => onToggleAssignee(quickEdit.cardId, person)}
          onMoveToList={(destListId) => {
            if (destListId !== quickEditListId) {
              onMoveCardToList(quickEditListId, destListId, quickEdit.cardId);
            }
          }}
          onArchive={() => onArchiveCard(quickEditListId, quickEdit.cardId)}
        />
      )}

      {selectedCard && selectedCardInfo && (
        <Suspense fallback={null}>
        <CardModal
          card={selectedCard}
          readOnly={readOnly}
          listId={selectedListId}
          listTitle={lists[selectedListId]?.title || ''}
          availableLists={activeLists.map(l => ({ id: l.id, title: l.title }))}
          onMoveToList={(destListId) => {
            const srcListId = selectedListId;
            if (srcListId === destListId) return;
            onMoveCardToList(srcListId, destListId, selectedCard.id);
            setSelectedCardInfo({ cardId: selectedCard.id, listId: destListId });
          }}
          moveTargets={moveTargets}
          onMoveToBoard={
            onMoveCardToBoard
              ? (boardId, destListId) => {
                  setSelectedCardInfo(null);
                  onMoveCardToBoard(selectedCard.id, boardId, destListId);
                }
              : undefined
          }
          boardLabels={board.labels ?? []}
          wikiCategoryId={board.wikiCategoryId ?? null}
          boardPeople={boardPeople}
          currentUserName={currentUserName}
          onClose={() => setSelectedCardInfo(null)}
          onUpdate={(updates) => onUpdateCard(selectedCard.id, updates)}
          onRefresh={() => onRefreshCard(selectedCard.id)}
          onAddComment={(body, mentions) => onAddCardComment(selectedCard.id, body, mentions)}
          onUpdateComment={(commentId, body) =>
            onUpdateCardComment(selectedCard.id, commentId, body)
          }
          onDeleteComment={(commentId) =>
            onDeleteCardComment(selectedCard.id, commentId)
          }
          onArchive={() => {
            onArchiveCard(selectedListId, selectedCard.id);
            setSelectedCardInfo(null);
          }}
          onToggleLabel={(labelId) => onToggleLabel(selectedCard.id, labelId)}
          onCreateBoardLabel={(name, color) => onCreateBoardLabel(board.id, name, color)}
          onUpdateBoardLabel={(labelId, updates) => onUpdateBoardLabel(board.id, labelId, updates)}
          onDeleteBoardLabel={(labelId) => onDeleteBoardLabel(board.id, labelId)}
          onToggleAssignee={(person) => onToggleAssignee(selectedCard.id, person)}
          onAddChecklist={(title, items) => onAddChecklist(selectedCard.id, title, items)}
          checklistTemplates={board.checklistTemplates ?? []}
          onUpdateChecklistTemplates={
            onUpdateChecklistTemplates && !readOnly
              ? templates => onUpdateChecklistTemplates(board.id, templates)
              : undefined
          }
          onUpdateChecklistTitle={(clId, title) => onUpdateChecklistTitle(selectedCard.id, clId, title)}
          onDeleteChecklist={(clId) => onDeleteChecklist(selectedCard.id, clId)}
          onAddChecklistItem={(clId, text) => onAddChecklistItem(selectedCard.id, clId, text)}
          onToggleChecklistItem={(clId, itemId) => onToggleChecklistItem(selectedCard.id, clId, itemId)}
          onDeleteChecklistItem={(clId, itemId) => onDeleteChecklistItem(selectedCard.id, clId, itemId)}
          onMoveChecklistItem={(srcClId, destClId, srcIdx, destIdx) =>
            onMoveChecklistItem(selectedCard.id, srcClId, destClId, srcIdx, destIdx)
          }
          onMoveChecklist={(srcIdx, destIdx) => onMoveChecklist(selectedCard.id, srcIdx, destIdx)}
          onUpdateChecklistItemText={(clId, itemId, text) => onUpdateChecklistItemText(selectedCard.id, clId, itemId, text)}
          onSetChecklistItemAssignee={(clId, itemId, person) =>
            onSetChecklistItemAssignee(selectedCard.id, clId, itemId, person)
          }
        />
        </Suspense>
      )}
    </div>

    </DragDropContext>
  );
}
