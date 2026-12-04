import { useEffect, useRef, useState } from 'react';
import { useAppState } from './hooks/useAppState';
import { Header } from './components/Header';
import { BoardList } from './components/BoardList';
import { MyTodos } from './components/MyTodos';
import { BoardView } from './components/BoardView';
import { ReportPage } from './components/ReportPage';
import { initChurchTools, type CtUser } from './utils/ct';
import { boardBackgroundStyle } from './utils/background';
import { isModuleMissing, subscribeSaveError } from './utils/kvStore';
import { useFitToViewport } from './utils/useFitToViewport';
import { useHideFutureDue, isFutureDue } from './utils/useCardFilter';
import { useDisableZoom } from './utils/useDisableZoom';
import { useLockPageScroll } from './utils/useLockPageScroll';
import { useSystemFontScale } from './utils/useSystemFontScale';
import { useDocumentTitle } from './utils/useDocumentTitle';
import { cardLink, getNotifyByMail, sendAssignmentMail, sendMentionMail } from './utils/assignMail';
import type { Assignee } from './types';
import './App.css';
// Zuletzt laden, damit die mobilen Regeln gleich spezifische Desktop-Regeln überschreiben.
import './mobile.css';

function App() {
  const [user, setUser] = useState<CtUser | null>(null);
  const [ctError, setCtError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => subscribeSaveError(setSaveError), []);
  useDisableZoom();
  useSystemFontScale();

  useEffect(() => {
    initChurchTools()
      .then(u => setUser(u))
      .catch(err => {
        console.error('[boards] ChurchTools init failed', err);
        setCtError(err?.message ?? 'ChurchTools-Verbindung fehlgeschlagen');
        // continue anyway — local-only mode
        setUser({ id: 0, firstName: 'Lokaler', lastName: 'Modus' });
      });
  }, []);

  const {
    state,
    loaded,
    createBoard,
    updateBoard,
    deleteBoard,
    createList,
    updateList,
    archiveList,
    createCard,
    updateCard,
    archiveCard,
    moveCardToList,
    addCardComment,
    updateCardComment,
    deleteCardComment,
    toggleCardLabel,
    createBoardLabel,
    updateBoardLabel,
    deleteBoardLabel,
    toggleCardAssignee,
    addChecklist,
    updateChecklistTitle,
    deleteChecklist,
    addChecklistItem,
    toggleChecklistItem,
    deleteChecklistItem,
    moveChecklistItem,
    moveChecklist,
    updateChecklistItemText,
    setChecklistItemAssignee,
    moveCard,
    moveList,
    notifications,
    setCurrentUser,
    markNotificationRead,
    markAllNotificationsRead,
    clearAllNotifications,
  } = useAppState();

  // Feed the resolved CT user into the state hook so notifications scope correctly.
  useEffect(() => {
    if (user && user.id) {
      setCurrentUser(user.id, `${user.firstName} ${user.lastName}`.trim(), user.imageUrl);
    }
  }, [user, setCurrentUser]);

  /** When a notification is clicked we may need to programmatically open a card
   *  on a (possibly different) board — BoardView watches this id. */
  // Link auf eine Karte (`#/board/{id}/card/{cardId}`, z. B. aus einer E-Mail)
  const [pendingOpenCardId, setPendingOpenCardId] = useState<string | null>(() => parseCardIdFromHash());

  // Kurze Rückmeldung unten im Bild (z. B. „E-Mail gesendet“)
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const toastTimer = useRef<number | null>(null);
  const showToast = (text: string, error = false) => {
    setToast({ text, error });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), error ? 7000 : 4000);
  };

  const [currentBoardId, setCurrentBoardIdState] = useState<string | null>(
    () => parseBoardIdFromHash()
  );
  const [showReport, setShowReport] = useState(() => parseReportFromHash());

  // Push state changes into the URL hash so reload / back / forward keep the
  // user on the same board (and on the report page).
  const navigate = (id: string | null, report = false) => {
    setCurrentBoardIdState(id);
    setShowReport(!!id && report);
    const next = id ? `#/board/${id}${report ? '/report' : ''}` : '';
    if (window.location.hash !== next) {
      window.history.pushState(null, '', urlWithHash(next));
    }
  };
  const setCurrentBoardId = (id: string | null) => navigate(id);

  // Listen for hash changes (back/forward, manual edits) and sync state.
  useEffect(() => {
    const handler = () => {
      setCurrentBoardIdState(parseBoardIdFromHash());
      setShowReport(parseReportFromHash());
      const cardId = parseCardIdFromHash();
      if (cardId) setPendingOpenCardId(cardId);
    };
    window.addEventListener('hashchange', handler);
    window.addEventListener('popstate', handler);
    return () => {
      window.removeEventListener('hashchange', handler);
      window.removeEventListener('popstate', handler);
    };
  }, []);

  const currentBoard = currentBoardId ? state.boards[currentBoardId] || null : null;
  const [hideFutureDue, setHideFutureDue] = useHideFutureDue(currentBoard?.id ?? null);
  // Anzahl der Karten mit Fälligkeit in der Zukunft (für den Filter-Schalter)
  const futureDueCount = currentBoard
    ? currentBoard.listOrder
        .map(id => state.lists[id])
        .filter(l => l && !l.archived)
        .flatMap(l => l.cardIds.map(id => state.cards[id]))
        .filter(c => c && !c.archived && isFutureDue(c)).length
    : 0;

  // If the URL points to a board that no longer exists, drop it.
  useEffect(() => {
    if (loaded && currentBoardId && !state.boards[currentBoardId]) {
      setCurrentBoardIdState(null);
      window.history.replaceState(null, '', urlWithHash(''));
    }
  }, [loaded, currentBoardId, state.boards]);

  // App genau bis zum Fensterrand, damit die ChurchTools-Seite nicht scrollt
  const appRef = useRef<HTMLDivElement>(null);
  useFitToViewport(appRef, !!user && loaded);
  useLockPageScroll(!!user && loaded);
  useDocumentTitle(currentBoard ? (showReport ? `Bericht ${currentBoard.title}` : currentBoard.title) : null);

  if (!user || !loaded) {
    return (
      <div className="ct-loading">
        <div className="ct-loading-spinner" />
        <p>Verbinde mit ChurchTools…</p>
      </div>
    );
  }

  const actorName = `${user.firstName} ${user.lastName}`.trim();

  /** Nach einer neuen Zuweisung ggf. per E-Mail informieren (nicht an sich selbst). */
  const notifyAssignment = (cardId: string, person: Assignee, itemText?: string) => {
    if (!getNotifyByMail() || person.id === user.id) return;
    const card = state.cards[cardId];
    const board = Object.values(state.boards).find(b =>
      b.listOrder.some(lid => state.lists[lid]?.cardIds.includes(cardId))
    );
    const listId = board?.listOrder.find(lid => state.lists[lid]?.cardIds.includes(cardId));
    if (!card || !board || !listId) return;
    const name = `${person.firstName} ${person.lastName}`.trim();
    sendAssignmentMail({
      person,
      actorName,
      boardTitle: board.title,
      listTitle: state.lists[listId]?.title ?? '',
      cardTitle: card.title,
      dueDate: card.dueDate,
      itemText,
      link: cardLink(board.id, cardId),
    })
      .then(() => showToast(`E-Mail an ${name} gesendet.`))
      .catch(e => {
        console.warn('[boards] Zuweisungs-Mail fehlgeschlagen', e);
        showToast(`E-Mail an ${name} konnte nicht gesendet werden.`, true);
      });
  };

  /** Kommentar speichern; per @ erwähnte Personen (außer mir) bekommen immer eine Mail. */
  const handleAddComment = (cardId: string, body: string, mentions: Assignee[] = []) => {
    addCardComment(cardId, body, mentions);
    const card = state.cards[cardId];
    const board = Object.values(state.boards).find(b =>
      b.listOrder.some(lid => state.lists[lid]?.cardIds.includes(cardId))
    );
    if (!card || !board) return;
    const others = mentions.filter(p => p.id !== user.id);
    if (!others.length) return;
    Promise.allSettled(
      others.map(person =>
        sendMentionMail({
          person,
          actorName,
          boardTitle: board.title,
          cardTitle: card.title,
          comment: body,
          link: cardLink(board.id, cardId),
        })
      )
    ).then(results => {
      const failed = others.filter((_, i) => results[i].status === 'rejected');
      results.forEach(r => r.status === 'rejected' && console.warn('[boards] Erwähnungs-Mail fehlgeschlagen', r.reason));
      const names = (list: Assignee[]) => list.map(p => `${p.firstName} ${p.lastName}`.trim()).join(', ');
      if (failed.length) showToast(`E-Mail an ${names(failed)} konnte nicht gesendet werden.`, true);
      else showToast(`E-Mail an ${names(others)} gesendet.`);
    });
  };

  const handleToggleAssignee = (cardId: string, person: Assignee) => {
    const wasAssigned = !!state.cards[cardId]?.assignees.some(a => a.id === person.id);
    const result = toggleCardAssignee(cardId, person);
    if (result.changed && !wasAssigned) notifyAssignment(cardId, person);
    return result;
  };

  const handleSetChecklistItemAssignee = (
    cardId: string,
    checklistId: string,
    itemId: string,
    person: Assignee | null
  ) => {
    const item = state.cards[cardId]?.checklists
      .find(cl => cl.id === checklistId)
      ?.items.find(i => i.id === itemId);
    setChecklistItemAssignee(cardId, checklistId, itemId, person);
    if (person && item && item.assignee?.id !== person.id) notifyAssignment(cardId, person, item.text);
  };

  return (
    <div ref={appRef} className="app" style={currentBoard ? boardBackgroundStyle(currentBoard) : undefined}>
      {ctError && (
        <div className="ct-error-banner">
          ⚠️ ChurchTools nicht erreichbar — lokaler Modus aktiv. ({ctError})
        </div>
      )}
      {!ctError && saveError && (
        <div className="ct-error-banner">
          ⚠️ Speichern in ChurchTools fehlgeschlagen — Änderungen sind nur in diesem
          Browser gesichert. {saveError}
        </div>
      )}
      {!ctError && isModuleMissing() && (
        <div className="ct-error-banner">
          ⚠️ Custom-Module „boards" ist in ChurchTools noch nicht registriert —
          Daten werden nur lokal gespeichert. Anlegen unter Admin → Apps → Eigene Apps,
          dann Seite neu laden.
        </div>
      )}
      <Header
        currentBoard={currentBoard}
        currentBoardLists={currentBoard ? currentBoard.listOrder.map(id => state.lists[id]).filter(l => l && !l.archived) : []}
        boards={state.boards}
        state={state}
        onSelectBoard={setCurrentBoardId}
        onGoHome={() => setCurrentBoardId(null)}
        onCreateBoard={createBoard}
        onUpdateBoard={updateBoard}
        notifications={notifications}
        onMarkNotificationRead={markNotificationRead}
        onMarkAllNotificationsRead={markAllNotificationsRead}
        onClearNotifications={clearAllNotifications}
        onOpenCardFromNotification={(boardId, cardId) => {
          setCurrentBoardId(boardId);
          setPendingOpenCardId(cardId);
        }}
        hideFutureDue={hideFutureDue}
        futureDueCount={futureDueCount}
        onToggleHideFutureDue={() => setHideFutureDue(!hideFutureDue)}
        onOpenReport={() => {
          if (currentBoard) navigate(currentBoard.id, true);
        }}
      />

      {currentBoard && showReport ? (
        <ReportPage
          key={currentBoard.id}
          board={currentBoard}
          state={state}
          userId={user.id}
          onBack={() => navigate(currentBoard.id)}
        />
      ) : currentBoard ? (
        <BoardView
          board={currentBoard}
          hideFutureDue={hideFutureDue}
          currentUserName={`${user.firstName} ${user.lastName}`.trim()}
          lists={state.lists}
          cards={state.cards}
          onCreateList={createList}
          onUpdateList={updateList}
          onArchiveList={archiveList}
          onCreateCard={createCard}
          onUpdateCard={updateCard}
          onArchiveCard={archiveCard}
          onToggleLabel={toggleCardLabel}
          onCreateBoardLabel={createBoardLabel}
          onUpdateBoardLabel={updateBoardLabel}
          onDeleteBoardLabel={deleteBoardLabel}
          onToggleAssignee={handleToggleAssignee}
          onAddChecklist={addChecklist}
          onUpdateChecklistTitle={updateChecklistTitle}
          onDeleteChecklist={deleteChecklist}
          onAddChecklistItem={addChecklistItem}
          onToggleChecklistItem={toggleChecklistItem}
          onDeleteChecklistItem={deleteChecklistItem}
          onMoveChecklistItem={moveChecklistItem}
          onMoveChecklist={moveChecklist}
          onUpdateChecklistItemText={updateChecklistItemText}
          onSetChecklistItemAssignee={handleSetChecklistItemAssignee}
          onMoveCard={moveCard}
          onMoveCardToList={moveCardToList}
          onMoveList={moveList}
          onAddCardComment={handleAddComment}
          onUpdateCardComment={updateCardComment}
          onDeleteCardComment={deleteCardComment}
          openCardId={pendingOpenCardId}
          onCardOpened={() => {
            setPendingOpenCardId(null);
            // Karten-Link aus der Adresse nehmen, sonst öffnet ein Neuladen die Karte erneut
            if (parseCardIdFromHash()) {
              window.history.replaceState(null, '', urlWithHash(`#/board/${currentBoard.id}`));
            }
          }}
        />
      ) : (
        <BoardList
          boards={state.boards}
          onSelectBoard={setCurrentBoardId}
          onCreateBoard={createBoard}
          onDeleteBoard={deleteBoard}
          aside={
            <MyTodos
              state={state}
              userId={user.id}
              onOpenCard={(boardId, cardId) => {
                setCurrentBoardId(boardId);
                setPendingOpenCardId(cardId);
              }}
              onCompleteCard={cardId => updateCard(cardId, { completed: true })}
              onToggleChecklistItem={toggleChecklistItem}
            />
          }
        />
      )}
      {toast && (
        <div className={`boards-toast ${toast.error ? 'error' : ''}`} role="status">
          {toast.text}
        </div>
      )}
    </div>
  );
}

/**
 * Vollständige URL der aktuellen Seite mit neuem Hash.
 * ChurchTools setzt `<base href="https://…/">`; ein relativer Link wie
 * `#/board/…` würde dagegen aufgelöst und den Pfad `/ccm/boards/` verlieren.
 */
function urlWithHash(hash: string): string {
  const { origin, pathname, search } = window.location;
  return `${origin}${pathname}${search}${hash}`;
}

/** Berichtsseite aktiv? (`#/board/{id}/report`) */
function parseReportFromHash(): boolean {
  return /^#\/board\/[^/?#]+\/report/.test(window.location.hash);
}

/** Karte aus dem Link (`#/board/{id}/card/{cardId}`). */
function parseCardIdFromHash(): string | null {
  const match = window.location.hash.match(/^#\/board\/[^/?#]+\/card\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/** Read the active board id from the URL hash (`#/board/{id}`). */
function parseBoardIdFromHash(): string | null {
  const match = window.location.hash.match(/^#\/board\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export default App;
