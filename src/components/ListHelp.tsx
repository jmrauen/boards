import { Fragment, useState } from 'react';
import { MAX_HELP_LENGTH } from '../utils/listHelp';

const URL_RE = /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/g;

/** Text mit Zeilenumbrüchen; Web-Adressen werden zu Links. */
function HelpText({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer">
            {part}
          </a>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        )
      )}
    </>
  );
}

export function ListHelpPanel({
  text,
  editing,
  onSave,
  onCancel,
}: {
  text: string;
  editing: boolean;
  onSave: (text: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(text);

  if (!editing) {
    return (
      <div className="list-help">
        <HelpText text={text} />
      </div>
    );
  }

  const save = () => onSave(draft.trim().slice(0, MAX_HELP_LENGTH));
  return (
    <div className="list-help editing">
      <textarea
        autoFocus
        value={draft}
        maxLength={MAX_HELP_LENGTH}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            save();
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
        placeholder="Was gehört in diese Liste? Was ist hier zu tun?"
        rows={4}
        aria-label="Hilfetext der Liste"
      />
      <div className="list-help-footer">
        <span className="list-help-count">
          {draft.length}/{MAX_HELP_LENGTH}
        </span>
        <span className="list-help-actions">
          {text && (
            <button className="btn-cancel list-help-remove" onClick={() => onSave('')}>
              Entfernen
            </button>
          )}
          <button className="btn-cancel" onClick={onCancel}>Abbrechen</button>
          <button className="btn-primary" onClick={save}>Speichern</button>
        </span>
      </div>
    </div>
  );
}
