import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppState } from './hooks/useAppState';
import { Header } from './components/Header';
import { BoardList } from './components/BoardList';
import { MyTodos } from './components/MyTodos';
import { BoardView } from './components/BoardView';
import { ReportPage } from './components/ReportPage';
import { UpdateBanner } from './components/UpdateBanner';
import { initChurchTools, type CtUser } from './utils/ct';
import { boardBackgroundStyle } from './utils/background';
import {
  boardCategoryId,
  ensureBoardCategory,
  isCategoryCreatedHere,
  isModuleMissing,
  setReadOnlyBoards,
  subscribeSaveError,
} from './utils/kvStore';
import { canEditBoardData, loadBoardsPermissions, type BoardsPermissions } from './utils/permissions';
import { createWikiCategory, ctErrorMessage, grantGroupAccess } from './utils/ctAdmin';
import { forgetWikiCategories } from './utils/wikiFiles';
import type { NewBoardOptions } from './components/CreateBoardDialog';
import { useFitToViewport } from './utils/useFitToViewport';
import { useHideFutureDue, isFutureDue } from './utils/useCardFilter';
import { cardMatches, normalize } from './utils/search';
import { useDisableZoom } from './utils/useDisableZoom';
import { useLockPageScroll } from './utils/useLockPageScroll';
import { useSystemFontScale } from './utils/useSystemFontScale';
import { useDocumentTitle } from './utils/useDocumentTitle';
import { useUpdateCheck } from './utils/useUpdateCheck';
import { getNotifyByMail, sendAssignmentMail, sendMentionMail } from './utils/assignMail';
import type { Assignee } from './types';
import { collectPersonImages, PersonImagesContext } from './utils/personImages';
import { BoardAccessContext, loadBoardAccessPersons, samePersons } from './utils/boardAccess';
import { boardHash, parseHash, resolveBoardId, resolveCardId, urlWithHash } from './utils/boardLinks';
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
    refreshCard,
    archiveCard,
    moveCardToList,
    moveCardToBoard,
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
    markCardNotificationsRead,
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
  // Link auf eine Karte (z. B. aus einer E-Mail); volle ID oder Kurz-ID
  const [pendingCardRef, setPendingOpenCardId] = useState<string | null>(() => parseHash(window.location.hash).cardRef);

  // Kurze Rückmeldung unten im Bild (z. B. „E-Mail gesendet“)
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const toastTimer = useRef<number | null>(null);
  const showToast = (text: string, error = false) => {
    setToast({ text, error });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), error ? 7000 : 4000);
  };

  // Board aus dem Link: volle ID oder Kurz-ID, aufgelöst sobald die Boards geladen sind
  const [boardRef, setCurrentBoardIdState] = useState<string | null>(() => parseHash(window.location.hash).boardRef);
  const [showReport, setShowReport] = useState(() => parseHash(window.location.hash).report);
  const currentBoardId = resolveBoardId(boardRef, state.boards);

  // Push state changes into the URL hash so reload / back / forward keep the
  // user on the same board (and on the report page).
  const navigate = (id: string | null, report = false) => {
    setCurrentBoardIdState(id);
    setShowReport(!!id && report);
    const board = id ? state.boards[id] : null;
    const next = board ? boardHash(board, { report }) : '';
    if (window.location.hash !== next) {
      window.history.pushState(null, '', urlWithHash(next));
    }
  };
  const setCurrentBoardId = (id: string | null) => navigate(id);

  // Listen for hash changes (back/forward, manual edits) and sync state.
  useEffect(() => {
    const handler = () => {
      const parsed = parseHash(window.location.hash);
      setCurrentBoardIdState(parsed.boardRef);
      setShowReport(parsed.report);
      if (parsed.cardRef) setPendingOpenCardId(parsed.cardRef);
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
  // Kartensuche im Board; gilt nur für das Board, in dem gesucht wurde
  const [cardSearch, setCardSearch] = useState<{ boardId: string | null; query: string }>({
    boardId: null,
    query: '',
  });
  const cardQuery = cardSearch.boardId === currentBoardId ? cardSearch.query : '';

  // ── Leserechte ──────────────────────────────────────────────────────
  // Rechte neu lesen, sobald Boards (Kategorien) dazukommen oder wegfallen.
  const [permissions, setPermissions] = useState<BoardsPermissions | null>(null);
  const categoryKey = loaded
    ? Object.keys(state.boards).map(id => boardCategoryId(id) ?? '').sort().join(',')
    : '';
  useEffect(() => {
    if (!loaded) return;
    let alive = true;
    loadBoardsPermissions().then(p => {
      if (alive) setPermissions(p);
    });
    return () => {
      alive = false;
    };
  }, [loaded, categoryKey]);

  /** Boards, die der User nur ansehen darf. Ohne lesbare Rechte: keine Einschränkung. */
  const readOnlyBoardIds = useMemo(() => {
    const ids = new Set<string>();
    if (!permissions) return ids;
    for (const id of Object.keys(state.boards)) {
      const cat = boardCategoryId(id);
      // Neue, noch nicht gespeicherte oder selbst angelegte Boards sind eigene Boards.
      if (cat == null || isCategoryCreatedHere(cat)) continue;
      if (!canEditBoardData(permissions, cat)) ids.add(id);
    }
    return ids;
    // categoryKey: Kategorie-IDs stehen im kvStore, nicht im State
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permissions, state.boards, categoryKey]);
  useEffect(() => setReadOnlyBoards(readOnlyBoardIds), [readOnlyBoardIds]);
  const currentReadOnly = !!currentBoard && readOnlyBoardIds.has(currentBoard.id);

  // ── Zugriff ─────────────────────────────────────────────────────────
  // Wer das Board sehen darf, lässt sich nur mit „Personen administrieren“
  // lesen. Dann die Liste am Board speichern, damit sie auch alle anderen haben.
  const [liveAccess, setLiveAccess] = useState<{ boardId: string; persons: Assignee[] } | null>(null);
  const currentBoardKey = currentBoard?.id ?? null;
  const currentCategory = currentBoardKey ? boardCategoryId(currentBoardKey) : null;
  useEffect(() => {
    if (!loaded || !currentBoardKey || currentCategory == null) return;
    let alive = true;
    loadBoardAccessPersons(currentCategory).then(persons => {
      if (!alive || !persons) return;
      setLiveAccess({ boardId: currentBoardKey, persons });
    });
    return () => {
      alive = false;
    };
  }, [loaded, currentBoardKey, currentCategory]);
  const storedAccess = currentBoard?.accessPersons ?? null;
  useEffect(() => {
    if (!liveAccess || currentReadOnly || liveAccess.boardId !== currentBoardKey) return;
    if (!samePersons(liveAccess.persons, storedAccess)) {
      updateBoard(liveAccess.boardId, { accessPersons: liveAccess.persons });
    }
  }, [liveAccess, storedAccess, currentBoardKey, currentReadOnly, updateBoard]);
  const boardAccess =
    liveAccess && liveAccess.boardId === currentBoardKey ? liveAccess.persons : storedAccess;
  /** Boards anlegen = Kategorie anlegen. Ohne lesbare Rechte: erlaubt wie bisher. */
  const canCreateBoard = !permissions || permissions['create custom category'] === true;
  const guardedCreateBoard = (options: NewBoardOptions): string => {
    if (!canCreateBoard) {
      showToast('Du hast keine Berechtigung, Boards anzulegen.', true);
      return '';
    }
    const id = createBoard(options.title, options.background);
    updateBoard(id, {
      groupId: options.group?.id ?? null,
      groupName: options.group?.name ?? null,
      wikiCategoryId: options.wiki.mode === 'existing' ? options.wiki.id : null,
    });
    if (options.wiki.mode === 'new' || options.groupAccess) void setUpBoardInChurchTools(id, options);
    return id;
  };

  /** Neue Wiki-Kategorie anlegen und Rechte der Gruppe setzen (läuft im Hintergrund). */
  const setUpBoardInChurchTools = async (boardId: string, options: NewBoardOptions) => {
    const done: string[] = [];
    let wikiCategoryId = options.wiki.mode === 'existing' ? options.wiki.id : null;
    if (options.wiki.mode === 'new') {
      try {
        const wiki = await createWikiCategory(options.wiki.name);
        wikiCategoryId = wiki.id;
        forgetWikiCategories();
        updateBoard(boardId, { wikiCategoryId: wiki.id });
        done.push(`Wiki-Kategorie „${wiki.name}“ angelegt`);
      } catch (e) {
        showToast(`Wiki-Kategorie konnte nicht angelegt werden: ${ctErrorMessage(e)}`, true);
        return;
      }
    }
    if (options.groupAccess && options.group) {
      try {
        const boardCategory = await ensureBoardCategory({ id: boardId, title: options.title });
        const roles = await grantGroupAccess({
          groupId: options.group.id,
          boardCategoryId: boardCategory,
          wikiCategoryId,
          level: options.groupAccess,
          boardTitle: options.title,
        });
        done.push(
          `Rechte für „${options.group.name}“ gesetzt (${roles} ${roles === 1 ? 'Rolle' : 'Rollen'}, ` +
            `${options.groupAccess === 'edit' ? 'bearbeiten' : 'nur ansehen'})`
        );
      } catch (e) {
        const before = done.length ? `${done.join(', ')}. ` : '';
        showToast(`${before}Rechte konnten nicht gesetzt werden: ${ctErrorMessage(e)}`, true);
        return;
      }
    }
    if (done.length) showToast(`${done.join(', ')}.`);
  };

  /** Änderung an einem Nur-Lese-Board abfangen (z. B. aus „Meine Aufgaben“). */
  const blockReadOnly = (boardId: string | undefined | null): boolean => {
    if (!boardId || !readOnlyBoardIds.has(boardId)) return false;
    showToast('Dieses Board kannst du nur ansehen, nicht ändern.', true);
    return true;
  };
  /** Boards, in die Karten des aktuellen Boards verschoben werden dürfen. */
  const moveTargets = Object.values(state.boards)
    .filter(b => b.id !== currentBoard?.id && !readOnlyBoardIds.has(b.id))
    .map(b => ({
      id: b.id,
      title: b.title,
      lists: b.listOrder
        .map(lid => state.lists[lid])
        .filter(l => l && !l.archived)
        .map(l => ({ id: l.id, title: l.title })),
    }))
    .filter(b => b.lists.length > 0)
    .sort((a, b) => a.title.localeCompare(b.title, 'de'));
  const boardOfCard = (cardId: string) =>
    Object.values(state.boards).find(b =>
      b.listOrder.some(lid => state.lists[lid]?.cardIds.includes(cardId))
    )?.id;
  // Aktive Karten des aktuellen Boards
  const activeBoardCards = currentBoard
    ? currentBoard.listOrder
        .map(id => state.lists[id])
        .filter(l => l && !l.archived)
        .flatMap(l => l.cardIds.map(id => state.cards[id]))
        .filter(c => c && !c.archived)
    : [];
  // Anzahl der Karten mit Fälligkeit in der Zukunft (für den Filter-Schalter)
  const futureDueCount = activeBoardCards.filter(c => isFutureDue(c)).length;
  // Treffer der Kartensuche (findet auch durch den Filter ausgeblendete Karten)
  const normalizedCardQuery = normalize(cardQuery.trim());
  const cardSearchMatches = normalizedCardQuery
    ? activeBoardCards.filter(c => cardMatches(c, normalizedCardQuery, currentBoard?.labels ?? [])).length
    : 0;

  // If the URL points to a board that no longer exists, drop it.
  useEffect(() => {
    if (loaded && boardRef && !currentBoardId) {
      setCurrentBoardIdState(null);
      window.history.replaceState(null, '', urlWithHash(''));
    }
  }, [loaded, boardRef, currentBoardId]);

  const currentBoardCardIds = currentBoard
    ? new Set(currentBoard.listOrder.flatMap(lid => state.lists[lid]?.cardIds ?? []))
    : undefined;
  const pendingOpenCardId = pendingCardRef ? resolveCardId(pendingCardRef, state.cards, currentBoardCardIds) : null;

  // Karte aus dem Link gibt es nicht (mehr): nicht darauf warten
  const cardPending = !!pendingCardRef && (!loaded || !!pendingOpenCardId);

  // Adresse auf die lesbare Form bringen (alte Links, umbenannte Boards).
  // Solange eine Karte aus dem Link noch geöffnet werden soll, bleibt sie stehen.
  const canonicalHash = currentBoard && !cardPending ? boardHash(currentBoard, { report: showReport }) : null;
  useEffect(() => {
    if (canonicalHash && window.location.hash !== canonicalHash) {
      window.history.replaceState(null, '', urlWithHash(canonicalHash));
    }
  }, [canonicalHash]);

  // App genau bis zum Fensterrand, damit die ChurchTools-Seite nicht scrollt
  const appRef = useRef<HTMLDivElement>(null);
  useFitToViewport(appRef, !!user && loaded);
  useLockPageScroll(!!user && loaded);
  useDocumentTitle(currentBoard ? (showReport ? `Bericht ${currentBoard.title}` : currentBoard.title) : null);

  const [update, dismissUpdate] = useUpdateCheck(!!user && loaded);

  // Bekannte Profilbilder je Person, falls eine gespeicherte Kopie keins hat
  const personImages = useMemo(
    () => collectPersonImages(state, user ? [user] : []),
    [state, user]
  );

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
      link: urlWithHash(boardHash(board, { cardId })),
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
          link: urlWithHash(boardHash(board, { cardId })),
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
    <PersonImagesContext.Provider value={personImages}>
    <BoardAccessContext.Provider value={boardAccess}>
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
      {currentReadOnly && (
        <div className="readonly-banner" role="status">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          Nur Leserechte: Du kannst dieses Board ansehen, aber nichts ändern.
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
        onCreateBoard={guardedCreateBoard}
        canCreateBoard={canCreateBoard}
        onUpdateBoard={(id, updates) => {
          if (!blockReadOnly(id)) updateBoard(id, updates);
        }}
        readOnly={currentReadOnly}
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
        cardSearch={cardQuery}
        cardSearchMatches={cardSearchMatches}
        onCardSearchChange={query => setCardSearch({ boardId: currentBoardId, query })}
        onOpenReport={() => {
          if (currentBoard) navigate(currentBoard.id, true);
        }}
      />

      {/* Nur auf der Startseite, damit im Board kein Platz verloren geht */}
      {!currentBoard && update && <UpdateBanner release={update} onDismiss={dismissUpdate} />}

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
          readOnly={currentReadOnly}
          hideFutureDue={hideFutureDue}
          searchQuery={cardQuery}
          currentUserName={`${user.firstName} ${user.lastName}`.trim()}
          lists={state.lists}
          cards={state.cards}
          onCreateList={createList}
          onUpdateList={updateList}
          onArchiveList={archiveList}
          onCreateCard={createCard}
          onUpdateCard={updateCard}
          onRefreshCard={refreshCard}
          onArchiveCard={archiveCard}
          onToggleLabel={toggleCardLabel}
          onCreateBoardLabel={createBoardLabel}
          onUpdateBoardLabel={updateBoardLabel}
          onDeleteBoardLabel={deleteBoardLabel}
          onToggleAssignee={handleToggleAssignee}
          onAddChecklist={addChecklist}
          onUpdateChecklistTemplates={(boardId, checklistTemplates) => {
            if (!blockReadOnly(boardId)) updateBoard(boardId, { checklistTemplates });
          }}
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
          moveTargets={currentReadOnly ? [] : moveTargets}
          onMoveCardToBoard={(cardId, boardId, listId) => {
            if (currentReadOnly || blockReadOnly(boardId)) return;
            moveCardToBoard(cardId, boardId, listId);
            const target = state.boards[boardId];
            if (target) showToast(`Karte nach „${target.title}“ verschoben.`);
          }}
          onMoveList={moveList}
          onAddCardComment={handleAddComment}
          onUpdateCardComment={updateCardComment}
          onDeleteCardComment={deleteCardComment}
          openCardId={pendingOpenCardId}
          onCardViewed={markCardNotificationsRead}
          onCardOpened={() => {
            setPendingOpenCardId(null);
            // Karten-Link aus der Adresse nehmen, sonst öffnet ein Neuladen die Karte erneut
            if (parseHash(window.location.hash).cardRef) {
              window.history.replaceState(null, '', urlWithHash(boardHash(currentBoard)));
            }
          }}
        />
      ) : (
        <BoardList
          boards={state.boards}
          onSelectBoard={setCurrentBoardId}
          onCreateBoard={guardedCreateBoard}
          canCreateBoard={canCreateBoard}
          onDeleteBoard={id => {
            if (!blockReadOnly(id)) deleteBoard(id);
          }}
          readOnlyBoardIds={readOnlyBoardIds}
          userId={user.id}
          aside={
            <MyTodos
              state={state}
              userId={user.id}
              onOpenCard={(boardId, cardId) => {
                setCurrentBoardId(boardId);
                setPendingOpenCardId(cardId);
              }}
              onCompleteCard={cardId => {
                if (!blockReadOnly(boardOfCard(cardId))) updateCard(cardId, { completed: true });
              }}
              onToggleChecklistItem={(cardId, clId, itemId) => {
                if (!blockReadOnly(boardOfCard(cardId))) toggleChecklistItem(cardId, clId, itemId);
              }}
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
    </BoardAccessContext.Provider>
    </PersonImagesContext.Provider>
  );
}

export default App;
