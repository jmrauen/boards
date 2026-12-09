import { useEffect, useRef, useState } from 'react';
import type { AppState, Board, List, Notification } from '../types';
import { BoardMembers } from './BoardMembers';
import { isValidImageUrl, isValidPosition } from '../utils/background';
import { NotificationBell } from './NotificationBell';
import { ChecklistTemplatesDialog } from './ChecklistTemplatesDialog';
import './Header.css';
import { CreateBoardDialog, type NewBoardOptions } from './CreateBoardDialog';
import { BOARD_BACKGROUNDS } from '../types';
import { useClickOutside } from '../utils/useClickOutside';
import { useEscape } from '../utils/useEscape';
import {
  listWikiCategories,
  listWikiImages,
  uploadErrorMessage,
  uploadToWiki,
  type WikiCategory,
  type WikiImage,
} from '../utils/wikiFiles';

interface HeaderProps {
  currentBoard: Board | null;
  /** Aktive Listen des aktuellen Boards (für „Abgehakte Karten verschieben nach …“). */
  currentBoardLists: List[];
  boards: Record<string, Board>;
  /** Gesamter Zustand — für die Personen-Avatare des Boards. */
  state: AppState;
  onSelectBoard: (id: string) => void;
  onGoHome: () => void;
  onCreateBoard: (options: NewBoardOptions) => string;
  /** Darf der User Boards anlegen? */
  canCreateBoard?: boolean;
  onUpdateBoard: (id: string, updates: Partial<Board>) => void;
  notifications: Notification[];
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  onClearNotifications: () => void;
  onOpenCardFromNotification: (boardId: string, cardId: string) => void;
  /** Öffnet die Berichtsseite des aktuellen Boards. */
  onOpenReport: () => void;
  /** Filter: Karten mit Fälligkeit in der Zukunft ausblenden. */
  hideFutureDue: boolean;
  /** Anzahl der Karten mit Fälligkeit in der Zukunft. */
  futureDueCount: number;
  onToggleHideFutureDue: () => void;
  /** Suchbegriff der Kartensuche im aktuellen Board. */
  cardSearch: string;
  /** Anzahl der Karten, die zur Suche passen. */
  cardSearchMatches: number;
  onCardSearchChange: (query: string) => void;
  /** Aktuelles Board nur ansehen: kein Umbenennen, keine Einstellungen. */
  readOnly?: boolean;
}

export function Header({
  currentBoard,
  currentBoardLists,
  boards,
  state,
  onSelectBoard,
  onGoHome,
  onCreateBoard,
  canCreateBoard = true,
  onUpdateBoard,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onClearNotifications,
  onOpenCardFromNotification,
  onOpenReport,
  hideFutureDue,
  futureDueCount,
  onToggleHideFutureDue,
  cardSearch,
  cardSearchMatches,
  onCardSearchChange,
  readOnly = false,
}: HeaderProps) {
  const [showBoardMenu, setShowBoardMenu] = useState(false);
  const [showBoardSettings, setShowBoardSettings] = useState(false);
  const boardMenuRef = useRef<HTMLDivElement>(null);
  const boardSettingsRef = useRef<HTMLDivElement>(null);
  useClickOutside(boardMenuRef, () => setShowBoardMenu(false), showBoardMenu);
  useClickOutside(boardSettingsRef, () => setShowBoardSettings(false), showBoardSettings);
  useEscape(() => setShowBoardMenu(false), showBoardMenu);
  useEscape(() => setShowBoardSettings(false), showBoardSettings);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showChecklistTemplates, setShowChecklistTemplates] = useState(false);
  const [editingBoardTitle, setEditingBoardTitle] = useState(false);
  const [boardTitleDraft, setBoardTitleDraft] = useState('');

  /** Title is a duplicate if any *other* board has the same title (case-insensitive). */
  const isRenameDuplicate =
    !!currentBoard &&
    Object.values(boards).some(
      b =>
        b.id !== currentBoard.id &&
        b.title.toLowerCase() === boardTitleDraft.trim().toLowerCase()
    );

  const commitBoardTitle = () => {
    if (!currentBoard) return;
    const t = boardTitleDraft.trim();
    if (!t || isRenameDuplicate || t === currentBoard.title) {
      setEditingBoardTitle(false);
      return;
    }
    onUpdateBoard(currentBoard.id, { title: t });
    setEditingBoardTitle(false);
  };


  return (
    <header className={`header ${currentBoard ? 'header-glass' : ''}`}>
      <div className="header-left">
        <button className="header-btn header-logo" onClick={onGoHome} title="Alle Boards anzeigen">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="white">
            <path d="M3 3h8v10H3V3zm10 0h8v6h-8V3zm0 8h8v10h-8V11zM3 15h8v6H3v-6z"/>
          </svg>
          <span className="header-label">Übersicht</span>
        </button>
        <div className="board-menu-wrapper" ref={boardMenuRef}>
          <button className="header-btn" onClick={() => setShowBoardMenu(!showBoardMenu)}>
            Boards ▾
          </button>
          {showBoardMenu && (
            <div className="dropdown-menu board-dropdown">
              <div className="dropdown-header">Deine Boards</div>
              {Object.values(boards).map(b => (
                <button
                  key={b.id}
                  className="dropdown-item"
                  onClick={() => { onSelectBoard(b.id); setShowBoardMenu(false); }}
                >
                  <span className="board-color-dot" style={{ backgroundColor: b.background }} />
                  {b.title}
                  {b.starred && <span className="star-icon">★</span>}
                </button>
              ))}
              {Object.keys(boards).length === 0 && (
                <div className="dropdown-empty">Noch keine Boards</div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="header-center">
        {currentBoard && (
          <div className="board-title-area">
            {editingBoardTitle ? (
              <div className="board-title-edit-wrapper">
                <input
                  className={`board-title-input ${isRenameDuplicate ? 'input-error' : ''}`}
                  autoFocus
                  value={boardTitleDraft}
                  onChange={e => setBoardTitleDraft(e.target.value)}
                  onBlur={commitBoardTitle}
                  onKeyDown={e => {
                    if (e.key === 'Enter') commitBoardTitle();
                    if (e.key === 'Escape') {
                      setBoardTitleDraft(currentBoard.title);
                      setEditingBoardTitle(false);
                    }
                  }}
                />
                {isRenameDuplicate && (
                  <span className="board-title-error">
                    Ein Board mit diesem Namen existiert bereits.
                  </span>
                )}
              </div>
            ) : (
              <h1
                className={`board-title-header${readOnly ? ' readonly' : ''}`}
                title={readOnly ? undefined : 'Klicken zum Umbenennen'}
                onClick={() => {
                  if (readOnly) return;
                  setBoardTitleDraft(currentBoard.title);
                  setEditingBoardTitle(true);
                }}
              >
                {currentBoard.title}
              </h1>
            )}
            {readOnly ? (
              currentBoard.starred && <span className="star-btn starred readonly" aria-label="Markiert">★</span>
            ) : (
            <button
              className={`star-btn ${currentBoard.starred ? 'starred' : ''}`}
              onClick={() => onUpdateBoard(currentBoard.id, { starred: !currentBoard.starred })}
              title={currentBoard.starred ? 'Markierung entfernen' : 'Board markieren'}
            >
              {currentBoard.starred ? '★' : '☆'}
            </button>
            )}
            <BoardMembers state={state} boardId={currentBoard.id} />
            <div className={`card-search${cardSearch ? ' active' : ''}`}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-4-4" />
              </svg>
              <input
                type="search"
                value={cardSearch}
                onChange={e => onCardSearchChange(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Escape' && cardSearch) {
                    e.stopPropagation();
                    onCardSearchChange('');
                  }
                }}
                placeholder="Karten suchen …"
                aria-label="Karten in diesem Board suchen"
              />
              {cardSearch.trim() && (
                <span className="card-search-count" aria-live="polite">
                  {cardSearchMatches === 0
                    ? 'Keine Treffer'
                    : `${cardSearchMatches} Treffer`}
                </span>
              )}
            </div>
            <button
              className={`board-filter-btn ${hideFutureDue ? 'active' : ''}`}
              onClick={onToggleHideFutureDue}
              aria-pressed={hideFutureDue}
              title={
                hideFutureDue
                  ? `${futureDueCount} ${futureDueCount === 1 ? 'Karte' : 'Karten'} mit späterer Fälligkeit ausgeblendet — klicken zum Einblenden`
                  : 'Karten mit Fälligkeit in der Zukunft ausblenden'
              }
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 5h18l-7 8v6l-4-2v-4L3 5z" />
              </svg>
              {hideFutureDue && (
                <span className="board-filter-label">
                  Zukünftige ausgeblendet{futureDueCount > 0 ? ` (${futureDueCount})` : ''}
                </span>
              )}
            </button>
            {!readOnly && (
            <div className="board-settings-wrapper" ref={boardSettingsRef}>
              <button
                className="board-settings-btn"
                onClick={() => setShowBoardSettings(s => !s)}
                title="Board-Einstellungen"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                  <circle cx="12" cy="5" r="2"/>
                  <circle cx="12" cy="12" r="2"/>
                  <circle cx="12" cy="19" r="2"/>
                </svg>
              </button>
              {showBoardSettings && (
                <div
                  className="board-settings-popover"
                  onClick={e => e.stopPropagation()}
                >
                  <div className="popover-header">
                    <span>Board-Einstellungen</span>
                    <button
                      className="popover-close"
                      onClick={() => setShowBoardSettings(false)}
                    >
                      ✕
                    </button>
                  </div>
                  <label className="popover-label">Hintergrund</label>
                  <div className="bg-picker">
                    {BOARD_BACKGROUNDS.map(bg => (
                      <button
                        key={bg}
                        className={`bg-option ${bg === currentBoard.background && !currentBoard.backgroundImage ? 'selected' : ''}`}
                        style={{ backgroundColor: bg }}
                        onClick={() =>
                          onUpdateBoard(currentBoard.id, { background: bg, backgroundImage: null })
                        }
                        title={bg}
                      />
                    ))}
                  </div>

                  <BackgroundImageField
                    key={currentBoard.id}
                    value={currentBoard.backgroundImage ?? ''}
                    wikiCategoryId={currentBoard.wikiCategoryId ?? null}
                    position={currentBoard.backgroundPosition ?? null}
                    onSave={url => onUpdateBoard(currentBoard.id, { backgroundImage: url })}
                    onPosition={pos => onUpdateBoard(currentBoard.id, { backgroundPosition: pos })}
                  />

                  <label className="popover-label" htmlFor="completed-list">Abgehakte Karten verschieben nach</label>
                  <select
                    id="completed-list"
                    className="settings-select"
                    value={currentBoard.completedListId ?? ''}
                    onChange={e =>
                      onUpdateBoard(currentBoard.id, { completedListId: e.target.value || null })
                    }
                  >
                    <option value="">– nicht verschieben –</option>
                    {currentBoardLists.map(l => (
                      <option key={l.id} value={l.id}>{l.title}</option>
                    ))}
                  </select>

                  <label className="popover-label" htmlFor="wiki-category">Dateiablage (Wiki-Kategorie)</label>
                  <WikiCategorySelect
                    value={currentBoard.wikiCategoryId ?? null}
                    onChange={id => onUpdateBoard(currentBoard.id, { wikiCategoryId: id })}
                  />

                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={currentBoard.showCardCovers !== false}
                      onChange={e =>
                        onUpdateBoard(currentBoard.id, { showCardCovers: e.target.checked })
                      }
                    />
                    Bildvorschau auf Karten anzeigen
                  </label>

                  <button
                    className="settings-secondary-btn"
                    onClick={() => {
                      setShowBoardSettings(false);
                      setShowChecklistTemplates(true);
                    }}
                  >
                    Checklisten-Vorlagen
                    {(currentBoard.checklistTemplates?.length ?? 0) > 0 &&
                      ` (${currentBoard.checklistTemplates!.length})`}{' '}
                    …
                  </button>

                  <button
                    className="btn-primary report-open-btn"
                    onClick={() => {
                      setShowBoardSettings(false);
                      onOpenReport();
                    }}
                  >
                    Änderungsbericht (PDF) …
                  </button>
                </div>
              )}
            </div>
            )}
            {readOnly && (
              <button className="board-settings-btn" onClick={onOpenReport} title="Änderungsbericht (PDF)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
                  <path d="M14 3v6h6M8 13h8M8 17h5" />
                </svg>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="header-right">
        {canCreateBoard && (
          <button
            className="header-btn create-btn"
            onClick={() => setShowCreateModal(true)}
            aria-label="Board erstellen"
          >
            + <span className="header-label">Erstellen</span>
          </button>
        )}
        <NotificationBell
          notifications={notifications}
          onMarkRead={onMarkNotificationRead}
          onMarkAllRead={onMarkAllNotificationsRead}
          onClearAll={onClearNotifications}
          onOpen={onOpenCardFromNotification}
        />
      </div>

      {showCreateModal && canCreateBoard && (
        <CreateBoardDialog
          boards={boards}
          onClose={() => setShowCreateModal(false)}
          onCreate={options => {
            const id = onCreateBoard(options);
            setShowCreateModal(false);
            if (id) onSelectBoard(id);
          }}
        />
      )}
      {showChecklistTemplates && currentBoard && (
        <ChecklistTemplatesDialog
          templates={currentBoard.checklistTemplates ?? []}
          onSave={checklistTemplates => onUpdateBoard(currentBoard.id, { checklistTemplates })}
          onClose={() => setShowChecklistTemplates(false)}
        />
      )}
    </header>
  );
}


/** Eingabe für die Bild-URL mit Prüfung und Vorschau, in der man den Bildausschnitt festlegt. */
/**
 * Auswahl der Wiki-Kategorie, in deren Seite „Dateiablage“ Kartenanhänge und
 * Hintergrundbilder hochgeladen werden.
 */
function WikiCategorySelect({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (id: number | null) => void;
}) {
  const [cats, setCats] = useState<WikiCategory[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listWikiCategories()
      .then(list => { if (!cancelled) setCats(list); })
      .catch(() => { if (!cancelled) setError('Wiki-Kategorien konnten nicht geladen werden.'); });
    return () => { cancelled = true; };
  }, []);

  // Gewählte Kategorie auch anzeigen, wenn der User sie nicht (mehr) sieht
  const known = cats?.some(c => c.id === value);
  return (
    <>
      <select
        id="wiki-category"
        className="settings-select"
        value={value ?? ''}
        disabled={!cats}
        onChange={e => onChange(e.target.value ? Number(e.target.value) : null)}
      >
        <option value="">{cats ? '– keine (keine Uploads) –' : 'Lädt …'}</option>
        {value != null && cats && !known && <option value={value}>Kategorie {value}</option>}
        {cats?.map(c => (
          <option key={c.id} value={c.id} disabled={!c.canEdit && c.id !== value}>
            {c.name}{c.canEdit ? '' : ' (nur lesen)'}
          </option>
        ))}
      </select>
      {error && <span className="bg-image-error">{error}</span>}
      {value != null && !error && (
        <span className="settings-hint">
          Dateien landen auf der Wiki-Seite „Dateiablage“ dieser Kategorie. Sehen kann sie, wer die Kategorie sehen darf.
        </span>
      )}
    </>
  );
}

function BackgroundImageField({
  value,
  wikiCategoryId,
  position,
  onSave,
  onPosition,
}: {
  value: string;
  wikiCategoryId: number | null;
  position: string | null;
  onSave: (url: string | null) => void;
  onPosition: (pos: string | null) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Bilder aus der Dateiablage zur Auswahl (erst beim Aufklappen geladen)
  const [pickerOpen, setPickerOpen] = useState(false);
  const [images, setImages] = useState<WikiImage[] | null>(null);
  const [imagesError, setImagesError] = useState<string | null>(null);
  const openPicker = () => {
    if (pickerOpen) {
      setPickerOpen(false);
      return;
    }
    if (wikiCategoryId == null) return;
    setPickerOpen(true);
    setImages(null);
    setImagesError(null);
    listWikiImages(wikiCategoryId)
      .then(list => setImages(list.filter(img => isValidImageUrl(img.url))))
      .catch(e => setImagesError(uploadErrorMessage(e)));
  };
  const pick = (img: WikiImage) => {
    setDraft(img.url);
    onSave(img.url);
    setPickerOpen(false);
  };

  const upload = async (file: File | undefined) => {
    if (!file || wikiCategoryId == null) return;
    setUploading(true);
    setUploadError(null);
    try {
      const [att] = await uploadToWiki(wikiCategoryId, [file]);
      // `imageUrl` ist bei ChurchTools ein verkleinertes Vorschaubild; als
      // Hintergrund brauchen wir das Original (`url` = fileUrl).
      const url = [att?.url, att?.imageUrl].find(u => !!u && isValidImageUrl(u));
      if (!url) throw new Error('ChurchTools hat keinen gültigen Bild-Link geliefert.');
      setDraft(url);
      onSave(url);
    } catch (e) {
      setUploadError(uploadErrorMessage(e));
    } finally {
      setUploading(false);
    }
  };

  // Während des Ziehens nur lokal anzeigen, gespeichert wird beim Loslassen.
  const [livePos, setLivePos] = useState<string | null>(null);
  const trimmed = draft.trim();
  const valid = trimmed === '' || isValidImageUrl(trimmed);
  const changed = trimmed !== value;
  const shownPos = livePos ?? (isValidPosition(position) ? position : '50% 50%');
  const [px, py] = shownPos.split(' ');
  // Ausschnitt nur für das gespeicherte Bild einstellbar
  const canPosition = !!value && trimmed === value;

  const posFromEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.round(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)));
    const y = Math.round(Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)));
    return `${x}% ${y}%`;
  };

  return (
    <div className="bg-image-field">
      <div className="settings-row">
        <label className="popover-label" htmlFor="bg-image-url">Hintergrundbild (Link)</label>
        <span className="settings-row-actions">
          {canPosition && position && (
            <button className="bg-image-remove" onClick={() => onPosition(null)}>Mitte</button>
          )}
          {value && (
            <button
              className="bg-image-remove"
              onClick={() => {
                setDraft('');
                onSave(null);
              }}
            >
              Entfernen
            </button>
          )}
        </span>
      </div>
      <input
        id="bg-image-url"
        type="url"
        inputMode="url"
        placeholder="https://…/bild.jpg"
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && valid && changed) onSave(trimmed || null);
        }}
        aria-invalid={!valid}
      />
      {!valid && <span className="bg-image-error">Bitte einen https-Link zu einem Bild eingeben.</span>}
      {wikiCategoryId != null && (
        <>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={e => {
              void upload(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <div className="bg-image-sources">
            <button
              type="button"
              className="bg-image-upload"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              {uploading ? 'Lädt hoch …' : 'Bild hochladen …'}
            </button>
            <button
              type="button"
              className={`bg-image-upload ${pickerOpen ? 'active' : ''}`}
              aria-expanded={pickerOpen}
              onClick={openPicker}
            >
              Aus Dateiablage …
            </button>
          </div>
          {pickerOpen && (
            <div className="bg-image-picker">
              {imagesError ? (
                <span className="bg-image-error">{imagesError}</span>
              ) : images === null ? (
                <span className="bg-image-picker-note">Lädt …</span>
              ) : images.length === 0 ? (
                <span className="bg-image-picker-note">In der Dateiablage liegen noch keine Bilder.</span>
              ) : (
                <div className="bg-image-picker-grid">
                  {images.map(img => (
                    <button
                      key={img.id ?? img.url}
                      type="button"
                      className={`bg-image-picker-item ${img.url === value ? 'selected' : ''}`}
                      title={img.name}
                      aria-label={img.name}
                      onClick={() => pick(img)}
                    >
                      <img src={img.thumbUrl} alt="" loading="lazy" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
      {uploadError && <span className="bg-image-error">{uploadError}</span>}
      {trimmed && valid && (
        <div
          className={`bg-image-preview ${canPosition ? 'positionable' : ''}`}
          style={{ backgroundImage: `url("${trimmed}")`, backgroundPosition: canPosition ? shownPos : 'center' }}
          role={canPosition ? 'slider' : undefined}
          aria-label={canPosition ? 'Bildausschnitt festlegen' : undefined}
          title={canPosition ? 'Klicken oder ziehen, um den Ausschnitt festzulegen' : undefined}
          aria-valuetext={canPosition ? `horizontal ${px}, vertikal ${py}` : undefined}
          tabIndex={canPosition ? 0 : undefined}
          onPointerDown={e => {
            if (!canPosition) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setLivePos(posFromEvent(e));
          }}
          onPointerMove={e => {
            if (!canPosition || livePos === null) return;
            setLivePos(posFromEvent(e));
          }}
          onPointerUp={e => {
            if (!canPosition || livePos === null) return;
            onPosition(posFromEvent(e));
            setLivePos(null);
          }}
          onPointerCancel={() => setLivePos(null)}
          onKeyDown={e => {
            // Pfeiltasten verschieben den Ausschnitt in 5er-Schritten
            if (!canPosition) return;
            const step: Record<string, [number, number]> = {
              ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5],
            };
            const d = step[e.key];
            if (!d) return;
            e.preventDefault();
            const x = Math.min(100, Math.max(0, parseInt(px) + d[0]));
            const y = Math.min(100, Math.max(0, parseInt(py) + d[1]));
            onPosition(`${x}% ${y}%`);
          }}
        >
          {canPosition && <span className="bg-image-focus" style={{ left: px, top: py }} aria-hidden="true" />}
        </div>
      )}
      {valid && changed && (
        <button className="btn-primary bg-image-apply" onClick={() => onSave(trimmed || null)}>
          Übernehmen
        </button>
      )}
    </div>
  );
}

