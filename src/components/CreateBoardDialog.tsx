import { useEffect, useRef, useState } from 'react';
import type { Board } from '../types';
import { BOARD_BACKGROUNDS } from '../types';
import { Portal } from './Portal';
import { useEscape } from '../utils/useEscape';
import { isCtReady } from '../utils/ct';
import { listWikiCategories, type WikiCategory } from '../utils/wikiFiles';
import { loadAdminAbilities, type AdminAbilities } from '../utils/permissions';
import { searchGroups, type AccessLevel, type CtGroup } from '../utils/ctAdmin';
import './CreateBoardDialog.css';

export type WikiChoice =
  | { mode: 'none' }
  | { mode: 'existing'; id: number }
  | { mode: 'new'; name: string };

export interface NewBoardOptions {
  title: string;
  background: string;
  group: CtGroup | null;
  wiki: WikiChoice;
  /** Rechte für die Gruppe setzen (null = nicht anfassen). */
  groupAccess: AccessLevel | null;
}

interface CreateBoardDialogProps {
  boards: Record<string, Board>;
  onCreate: (options: NewBoardOptions) => void;
  onClose: () => void;
}

export function CreateBoardDialog({ boards, onCreate, onClose }: CreateBoardDialogProps) {
  useEscape(onClose);
  const [title, setTitle] = useState('');
  const [bg, setBg] = useState(BOARD_BACKGROUNDS[0]);
  const titleTrimmed = title.trim();
  const isDuplicate = Object.values(boards).some(b => b.title.toLowerCase() === titleTrimmed.toLowerCase());

  // Was der User in ChurchTools darf, und welche Wikis es gibt
  const ct = isCtReady();
  const [abilities, setAbilities] = useState<AdminAbilities | null>(null);
  const [wikis, setWikis] = useState<WikiCategory[] | null>(null);
  useEffect(() => {
    if (!ct) return;
    loadAdminAbilities().then(setAbilities);
    listWikiCategories()
      .then(setWikis)
      .catch(() => setWikis([]));
  }, [ct]);

  // Gruppe suchen
  const [group, setGroup] = useState<CtGroup | null>(null);
  const [groupQuery, setGroupQuery] = useState('');
  const [groupResults, setGroupResults] = useState<CtGroup[]>([]);
  const [groupSearching, setGroupSearching] = useState(false);
  const searchSeq = useRef(0);
  useEffect(() => {
    if (!ct || group) return;
    const q = groupQuery.trim();
    const seq = ++searchSeq.current;
    const timer = window.setTimeout(() => {
      if (q.length < 2) {
        setGroupResults([]);
        return;
      }
      setGroupSearching(true);
      searchGroups(q)
        .then(list => seq === searchSeq.current && setGroupResults(list))
        .catch(() => seq === searchSeq.current && setGroupResults([]))
        .finally(() => seq === searchSeq.current && setGroupSearching(false));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [ct, group, groupQuery]);

  // Dateiablage: '' = keine, 'new' = neu anlegen, sonst ID einer vorhandenen Kategorie
  const [wikiValue, setWikiValue] = useState('');
  const [newWikiName, setNewWikiName] = useState('');
  const wikiName = (newWikiName.trim() || titleTrimmed).slice(0, 50);

  const [setRights, setSetRights] = useState(true);
  const [level, setLevel] = useState<AccessLevel>('edit');
  const canAssign = !!abilities?.canAssignPermissions && !!group;

  const wiki: WikiChoice =
    wikiValue === 'new'
      ? { mode: 'new', name: wikiName }
      : wikiValue
        ? { mode: 'existing', id: Number(wikiValue) }
        : { mode: 'none' };
  const valid = !!titleTrimmed && !isDuplicate && (wiki.mode !== 'new' || !!wikiName);

  const submit = () => {
    if (!valid) return;
    onCreate({
      title: titleTrimmed,
      background: bg,
      group,
      wiki,
      groupAccess: canAssign && setRights ? level : null,
    });
  };

  return (
    <Portal>
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal create-board-modal" onClick={e => e.stopPropagation()}>
          <div className="modal-header">
            <h3>Board erstellen</h3>
            <button className="close-btn" onClick={onClose} aria-label="Schließen">✕</button>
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
                  aria-label={`Hintergrund ${c}`}
                />
              ))}
            </div>
          </div>
          <div className="form-group">
            <label htmlFor="cb-title">Board-Titel *</label>
            <input
              id="cb-title"
              autoFocus
              value={title}
              onChange={e => setTitle(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && submit()}
              placeholder="Board-Titel eingeben"
              className={isDuplicate ? 'input-error' : ''}
            />
            {isDuplicate && <p className="input-error-msg">Ein Board mit diesem Namen existiert bereits.</p>}
          </div>

          {ct && (
            <>
              <div className="form-group">
                <label htmlFor="cb-group">Gruppe (optional)</label>
                {group ? (
                  <div className="cb-chip">
                    <span>{group.name}</span>
                    <button onClick={() => { setGroup(null); setGroupQuery(''); }} aria-label="Gruppe entfernen">✕</button>
                  </div>
                ) : (
                  <div className="cb-search">
                    <input
                      id="cb-group"
                      value={groupQuery}
                      onChange={e => setGroupQuery(e.target.value)}
                      placeholder="Gruppe suchen …"
                      autoComplete="off"
                    />
                    {groupQuery.trim().length >= 2 && (
                      <div className="cb-results">
                        {groupSearching && groupResults.length === 0 ? (
                          <span className="cb-note">Suche …</span>
                        ) : groupResults.length === 0 ? (
                          <span className="cb-note">Keine Gruppe gefunden.</span>
                        ) : (
                          groupResults.map(g => (
                            <button key={g.id} className="cb-result" onClick={() => { setGroup(g); setGroupResults([]); }}>
                              {g.name}
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="form-group">
                <label htmlFor="cb-wiki">Dateiablage (Wiki, optional)</label>
                <select id="cb-wiki" className="cb-select" value={wikiValue} onChange={e => setWikiValue(e.target.value)}>
                  <option value="">Keine</option>
                  {abilities?.canCreateWikiCategory && <option value="new">Neue Wiki-Kategorie anlegen …</option>}
                  {wikis && wikis.length > 0 && (
                    <optgroup label="Vorhandene Wiki-Kategorie">
                      {wikis.map(w => (
                        <option key={w.id} value={w.id}>
                          {w.name}{w.canEdit ? '' : ' (nur lesen)'}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                {wikiValue === 'new' && (
                  <input
                    className="cb-subinput"
                    value={newWikiName}
                    onChange={e => setNewWikiName(e.target.value)}
                    placeholder={titleTrimmed ? `Name: ${titleTrimmed.slice(0, 50)}` : 'Name der Wiki-Kategorie'}
                    maxLength={50}
                    aria-label="Name der neuen Wiki-Kategorie"
                  />
                )}
              </div>

              {canAssign && (
                <div className="form-group cb-rights">
                  <label className="cb-check">
                    <input type="checkbox" checked={setRights} onChange={e => setSetRights(e.target.checked)} />
                    Rechte für „{group!.name}“ in ChurchTools setzen
                  </label>
                  {setRights && (
                    <>
                      <div className="cb-levels" role="radiogroup" aria-label="Rechte der Gruppe">
                        <label>
                          <input type="radio" name="cb-level" checked={level === 'edit'} onChange={() => setLevel('edit')} />
                          Mitglieder dürfen bearbeiten
                        </label>
                        <label>
                          <input type="radio" name="cb-level" checked={level === 'view'} onChange={() => setLevel('view')} />
                          Mitglieder dürfen nur ansehen
                        </label>
                      </div>
                      <p className="cb-note">
                        Gilt für alle Rollen der Gruppe, für das Board
                        {wiki.mode !== 'none' ? ' und die Dateiablage' : ''}. Vorhandene Rechte bleiben erhalten.
                      </p>
                    </>
                  )}
                </div>
              )}
            </>
          )}

          <button className="btn-primary" disabled={!valid} onClick={submit}>
            Erstellen
          </button>
        </div>
      </div>
    </Portal>
  );
}
