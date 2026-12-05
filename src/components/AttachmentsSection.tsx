import { useEffect, useRef, useState } from 'react';
import type { CardAttachment } from '../types';
import { ConfirmDialog } from './ConfirmDialog';
import {
  deleteWikiFile,
  formatFileSize,
  uploadErrorMessage,
  uploadToWiki,
} from '../utils/wikiFiles';
import './AttachmentsSection.css';

interface AttachmentsSectionProps {
  attachments: CardAttachment[];
  /** Wiki-Kategorie des Boards; ohne sie ist kein Upload möglich. */
  wikiCategoryId: number | null;
  /** Nur ansehen: nichts hinzufügen oder löschen. */
  readOnly?: boolean;
  authorName?: string;
  onChange: (attachments: CardAttachment[]) => void;
}

/**
 * Dateien und Bilder einer Karte. Hochgeladen wird in die Wiki-Seite
 * „Dateiablage“ der Board-Kategorie; an der Karte stehen nur die Links.
 */
export function AttachmentsSection({ attachments, wikiCategoryId, readOnly = false, authorName, onChange }: AttachmentsSectionProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<CardAttachment | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkName, setLinkName] = useState('');

  // Aktuellen Stand merken: Uploads dauern, die Karte kann sich inzwischen ändern
  const latest = useRef(attachments);
  useEffect(() => {
    latest.current = attachments;
  }, [attachments]);

  const canUpload = !readOnly && wikiCategoryId != null;

  const upload = async (files: File[]) => {
    if (!files.length || wikiCategoryId == null) return;
    setError(null);
    setUploading(n => n + files.length);
    try {
      const added = await uploadToWiki(wikiCategoryId, files, authorName);
      onChange([...latest.current, ...added]);
    } catch (e) {
      setError(uploadErrorMessage(e));
    } finally {
      setUploading(n => n - files.length);
    }
  };

  const normalizedUrl = (() => {
    const t = linkUrl.trim();
    if (!t) return null;
    const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
    try {
      const u = new URL(withScheme);
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
    } catch {
      return null;
    }
  })();

  const closeLinkForm = () => {
    setLinkOpen(false);
    setLinkUrl('');
    setLinkName('');
  };

  const addLink = () => {
    if (!normalizedUrl) return;
    const name = linkName.trim() || normalizedUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
    onChange([
      ...latest.current,
      {
        id: crypto.randomUUID(),
        fileId: null,
        name,
        url: normalizedUrl,
        isImage: false,
        isLink: true,
        createdAt: new Date().toISOString(),
        authorName,
      },
    ]);
    closeLinkForm();
  };

  const copyLink = async (a: CardAttachment) => {
    try {
      await navigator.clipboard.writeText(a.url);
      setCopiedId(a.id);
      window.setTimeout(() => setCopiedId(id => (id === a.id ? null : id)), 1500);
    } catch {
      setError('Link konnte nicht kopiert werden.');
    }
  };

  const images = attachments.filter(a => a.isImage);
  const files = attachments.filter(a => !a.isImage && !a.isLink);
  const links = attachments.filter(a => a.isLink);

  if (readOnly && attachments.length === 0) return null;

  return (
    <section
      className={`cm-section att-section ${dragOver ? 'drag-over' : ''}`}
      onDragOver={e => {
        if (!canUpload || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={e => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={e => {
        if (!canUpload) return;
        e.preventDefault();
        setDragOver(false);
        void upload(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="cm-section-header">
        <h4 className="cm-section-title">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
          </svg>{' '}
          Anhänge
        </h4>
        {!readOnly && (
        <span className="att-header-actions">
          <button className="cm-section-action" onClick={() => setLinkOpen(o => !o)}>
            Link
          </button>
          {canUpload && (
            <button
              className="cm-section-action"
              disabled={uploading > 0}
              onClick={() => fileRef.current?.click()}
            >
              {uploading > 0 ? 'Lädt hoch …' : 'Datei'}
            </button>
          )}
        </span>
        )}
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          onChange={e => {
            void upload(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
      </div>

      {linkOpen && (
        <div className="att-link-form">
          <input
            autoFocus
            type="url"
            inputMode="url"
            placeholder="https://…"
            value={linkUrl}
            onChange={e => setLinkUrl(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); addLink(); }
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeLinkForm(); }
            }}
            aria-label="Link-Adresse"
            aria-invalid={!!linkUrl.trim() && !normalizedUrl}
          />
          <input
            type="text"
            placeholder="Anzeigename (optional)"
            value={linkName}
            onChange={e => setLinkName(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); addLink(); }
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeLinkForm(); }
            }}
            aria-label="Anzeigename"
          />
          {!!linkUrl.trim() && !normalizedUrl && (
            <span className="att-error">Bitte eine gültige http(s)-Adresse eingeben.</span>
          )}
          <div className="att-link-buttons">
            <button className="btn-primary" disabled={!normalizedUrl} onClick={addLink}>
              Hinzufügen
            </button>
            <button className="btn-cancel" onClick={closeLinkForm}>Abbrechen</button>
          </div>
        </div>
      )}

      {links.length > 0 && (
        <ul className="att-files">
          {links.map(a => (
            <li key={a.id} className="att-file">
              <span className="att-ext att-ext-link" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
                  <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
                </svg>
              </span>
              <a className="att-file-link" href={a.url} target="_blank" rel="noopener noreferrer" title={a.url}>
                <span className="att-name">{a.name}</span>
                <span className="att-meta">{hostOf(a.url)}</span>
              </a>
              <span className="att-actions">
                <button onClick={() => void copyLink(a)}>{copiedId === a.id ? 'Kopiert' : 'Kopieren'}</button>
                {!readOnly && <button onClick={() => setPendingDelete(a)}>Entfernen</button>}
              </span>
            </li>
          ))}
        </ul>
      )}

      {images.length > 0 && (
        <div className="att-images">
          {images.map(a => (
            <figure key={a.id} className="att-image">
              <a href={a.url} target="_blank" rel="noopener noreferrer" title={a.name}>
                <img src={a.imageUrl || a.url} alt={a.name} loading="lazy" />
              </a>
              <figcaption>
                <span className="att-name" title={a.name}>{a.name}</span>
                <span className="att-actions">
                  <button onClick={() => void copyLink(a)}>{copiedId === a.id ? 'Kopiert' : 'Link'}</button>
                  {!readOnly && <button onClick={() => setPendingDelete(a)}>Löschen</button>}
                </span>
              </figcaption>
            </figure>
          ))}
        </div>
      )}

      {files.length > 0 && (
        <ul className="att-files">
          {files.map(a => (
            <li key={a.id} className="att-file">
              <span className="att-ext" aria-hidden="true">{extOf(a.name)}</span>
              <a className="att-file-link" href={a.url} target="_blank" rel="noopener noreferrer">
                <span className="att-name">{a.name}</span>
                <span className="att-meta">
                  {[formatFileSize(a.size), a.authorName, new Date(a.createdAt).toLocaleDateString('de-DE')]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </a>
              <span className="att-actions">
                <button onClick={() => void copyLink(a)}>{copiedId === a.id ? 'Kopiert' : 'Link'}</button>
                {!readOnly && <button onClick={() => setPendingDelete(a)}>Löschen</button>}
              </span>
            </li>
          ))}
        </ul>
      )}

      {canUpload && attachments.length === 0 && !linkOpen && (
        <button className="att-drop" onClick={() => fileRef.current?.click()} disabled={uploading > 0}>
          {uploading > 0 ? 'Lädt hoch …' : 'Dateien oder Bilder hierher ziehen oder klicken'}
        </button>
      )}
      {!readOnly && !canUpload && attachments.length === 0 && !linkOpen && (
        <p className="att-hint">
          Links kannst du jederzeit hinzufügen. Für Dateien und Bilder in den Board-Einstellungen eine Dateiablage wählen.
        </p>
      )}
      {error && <p className="att-error">{error}</p>}

      {pendingDelete && (
        <ConfirmDialog
          title={pendingDelete.isLink ? 'Link entfernen?' : 'Anhang löschen?'}
          message={
            pendingDelete.isLink
              ? `„${pendingDelete.name}“ wird von der Karte entfernt.`
              : `„${pendingDelete.name}“ wird von der Karte entfernt und aus der Wiki-Dateiablage gelöscht.`
          }
          confirmLabel={pendingDelete.isLink ? 'Entfernen' : 'Löschen'}
          danger
          onConfirm={() => {
            const target = pendingDelete;
            setPendingDelete(null);
            onChange(latest.current.filter(a => a.id !== target.id));
            void deleteWikiFile(target.fileId);
          }}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </section>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function extOf(name: string): string {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name);
  return m ? m[1].toUpperCase() : 'DATEI';
}
