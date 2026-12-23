import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { markdownUrlTransform } from '../utils/links';
import { MarkdownEditor } from './MarkdownEditor';

interface DescriptionEditorProps {
  /** Beschreibung, wie sie gerade auf der Karte steht (ändert sich, wenn andere speichern). */
  current: string;
  /** Wer die Beschreibung zuletzt geändert hat. */
  changedBy?: string;
  /** Holt den neuesten Stand aus ChurchTools. */
  onRefresh: () => Promise<string | undefined>;
  onSave: (description: string) => void;
  onClose: () => void;
}

/** So oft wird beim Bearbeiten nachgesehen, ob jemand anderes gespeichert hat. */
const CHECK_MS = 5000;

const joinBoth = (theirs: string, mine: string) => [theirs, mine].filter(t => t.trim()).join('\n\n---\n\n');

/**
 * Bearbeiten der Kartenbeschreibung. Hat jemand anderes sie inzwischen
 * geändert, wird nicht still überschrieben, sondern gefragt.
 */
export function DescriptionEditor({ current, changedBy, onRefresh, onSave, onClose }: DescriptionEditorProps) {
  const [draft, setDraftState] = useState(current);
  /** Fassung, auf der der Entwurf beruht. */
  const [base, setBase] = useState(current);
  const [saving, setSaving] = useState(false);
  const draftRef = useRef(draft);
  const mounted = useRef(true);
  const conflictRef = useRef<HTMLDivElement>(null);
  /** Fremde Fassung, wegen der das Speichern angehalten wurde. */
  const unresolved = useRef<string | null>(null);
  const saveRef = useRef(onSave);
  useEffect(() => {
    saveRef.current = onSave;
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // „Speichern“ geklickt und die Karte geschlossen, ohne eine Fassung zu
      // wählen: beides behalten statt den Text zu verlieren.
      if (unresolved.current !== null) saveRef.current(joinBoth(unresolved.current, draftRef.current));
    };
  }, []);

  // Beim Öffnen und danach regelmäßig nachsehen; Änderungen kommen über `current` an.
  const refreshRef = useRef(onRefresh);
  useEffect(() => {
    refreshRef.current = onRefresh;
  });
  useEffect(() => {
    let running = false;
    const check = async () => {
      if (running || document.visibilityState !== 'visible') return;
      running = true;
      try {
        await refreshRef.current();
      } finally {
        running = false;
      }
    };
    void check();
    const handle = window.setInterval(check, CHECK_MS);
    return () => window.clearInterval(handle);
  }, []);

  const setDraft = (text: string) => {
    draftRef.current = text;
    setDraftState(text);
  };

  // Noch nichts getippt: die neue Fassung einfach übernehmen.
  if (current !== base && draft === base) {
    setBase(current);
    setDraftState(current);
  }
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  const conflict = current !== base && current !== draft;

  const save = async () => {
    if (saving || conflict) return;
    if (draft === base) {
      onClose();
      return;
    }
    setSaving(true);
    const latest = (await onRefresh()) ?? base;
    const mine = draftRef.current; // während des Wartens kann weitergetippt worden sein
    if (latest !== base && latest !== mine) {
      if (mounted.current) {
        unresolved.current = latest;
        setSaving(false);
        // Der Hinweis steht über dem Editor und kann aus dem Bild gescrollt sein.
        requestAnimationFrame(() => conflictRef.current?.scrollIntoView({ block: 'nearest' }));
      }
      // Karte inzwischen geschlossen: Nachfragen geht nicht mehr.
      else saveRef.current(joinBoth(latest, mine));
      return;
    }
    saveRef.current(mine);
    if (mounted.current) onClose();
  };

  const resolve = (text: string) => {
    unresolved.current = null;
    setDraft(text);
    setBase(current);
  };

  return (
    <div>
      {conflict && (
        <div ref={conflictRef} className="desc-conflict" role="alert">
          <p>
            <strong>{changedBy || 'Jemand'}</strong> hat die Beschreibung inzwischen{' '}
            {current.trim() ? 'geändert:' : 'geleert.'}
          </p>
          {current.trim() && (
            <div className="desc-conflict-text desc-markdown">
              <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={markdownUrlTransform}>
                {current}
              </ReactMarkdown>
            </div>
          )}
          <div className="desc-conflict-actions">
            <button type="button" className="btn-cancel" onClick={() => resolve(draft)}>
              Meine behalten
            </button>
            <button type="button" className="btn-cancel" onClick={() => resolve(current)}>
              Andere übernehmen
            </button>
            {current.trim() && draft.trim() && (
              <button type="button" className="btn-cancel" onClick={() => resolve(joinBoth(current, draft))}>
                Beide zusammenfügen
              </button>
            )}
          </div>
        </div>
      )}
      <MarkdownEditor
        autoFocus
        value={draft}
        onChange={setDraft}
        placeholder="Detailliertere Beschreibung hinzufügen…"
        onSubmit={() => void save()}
      />
      <div className="desc-actions">
        <button
          className="btn-primary"
          disabled={saving || conflict}
          title={conflict ? 'Bitte zuerst oben eine Fassung wählen' : undefined}
          onClick={() => void save()}
        >
          {saving ? 'Speichert…' : 'Speichern'}
        </button>
        <button className="btn-cancel" disabled={saving}
          onClick={() => {
            unresolved.current = null;
            onClose();
          }}
        >
          Abbrechen
        </button>
      </div>
    </div>
  );
}
