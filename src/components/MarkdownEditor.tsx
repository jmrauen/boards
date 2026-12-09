import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useEditor, useEditorState, EditorContent, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import { isSafeUrl } from '../utils/links';
import './MarkdownEditor.css';

interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  rows?: number;
  /** Strg/Cmd+Enter */
  onSubmit?: () => void;
  /** Esc */
  onCancel?: () => void;
}

/**
 * Einfacher WYSIWYG-Editor (Tiptap). Gespeichert wird weiterhin Markdown,
 * damit Anzeige, Bericht und ältere Beschreibungen unverändert funktionieren.
 * Über „Markdown“ lässt sich der Quelltext direkt bearbeiten.
 */
export function MarkdownEditor({
  value,
  onChange,
  placeholder,
  autoFocus,
  rows = 8,
  onSubmit,
  onCancel,
}: MarkdownEditorProps) {
  const [mode, setMode] = useState<'visual' | 'source'>('visual');
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  // Letzter Stand, den der Editor selbst gemeldet hat — verhindert Rückkopplung
  const lastEmitted = useRef(value);
  // Callbacks per Ref, damit die Tastatur-Handler des Editors immer die aktuellen sehen
  const cb = useRef({ onChange, onSubmit, onCancel });
  useEffect(() => {
    cb.current = { onChange, onSubmit, onCancel };
  });

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        underline: false, // kein Markdown-Äquivalent
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: false,
          autolink: true,
          defaultProtocol: 'https',
          // Auch App-Links (z. B. minimail:) zulassen, gefährliche Protokolle nicht
          isAllowedUri: url => isSafeUrl(url),
        },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder: placeholder ?? '' }),
      Markdown,
    ],
    content: value,
    contentType: 'markdown',
    autofocus: autoFocus ? 'end' : false,
    editorProps: {
      attributes: { class: 'md-wysiwyg desc-markdown' },
      handleKeyDown: (_view, e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && cb.current.onSubmit) {
          e.preventDefault();
          cb.current.onSubmit();
          return true;
        }
        if (e.key === 'Escape' && cb.current.onCancel) {
          e.preventDefault();
          e.stopPropagation();
          cb.current.onCancel();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => {
      const md = editor.isEmpty ? '' : editor.getMarkdown();
      lastEmitted.current = md;
      cb.current.onChange(md);
    },
  });

  // Wert von außen geändert (oder aus dem Markdown-Modus zurück) → Editor nachziehen
  useEffect(() => {
    if (!editor || mode !== 'visual' || value === lastEmitted.current) return;
    lastEmitted.current = value;
    editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false });
  }, [editor, value, mode]);

  const active = useEditorState({
    editor,
    selector: ({ editor: ed }) =>
      ed
        ? {
            bold: ed.isActive('bold'),
            italic: ed.isActive('italic'),
            strike: ed.isActive('strike'),
            heading: ed.isActive('heading'),
            bullets: ed.isActive('bulletList'),
            numbers: ed.isActive('orderedList'),
            tasks: ed.isActive('taskList'),
            quote: ed.isActive('blockquote'),
            code: ed.isActive('code'),
            link: ed.isActive('link'),
          }
        : null,
  });

  const openLink = () => {
    if (!editor) return;
    setLinkUrl(editor.getAttributes('link').href ?? '');
    setLinkOpen(true);
  };

  const applyLink = () => {
    if (!editor) return;
    const url = linkUrl.trim();
    const chain = editor.chain().focus().extendMarkRange('link');
    if (!url) {
      chain.unsetLink().run();
    } else {
      const href = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
      if (editor.state.selection.empty && !editor.isActive('link')) {
        // Ohne Auswahl: URL als Linktext einfügen
        chain.insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href } }] }).run();
      } else {
        chain.setLink({ href }).run();
      }
    }
    setLinkOpen(false);
  };

  const runTool = (ed: Editor, id: ToolId) => {
    const c = ed.chain().focus();
    switch (id) {
      case 'bold': return c.toggleBold().run();
      case 'italic': return c.toggleItalic().run();
      case 'strike': return c.toggleStrike().run();
      case 'heading': return c.toggleHeading({ level: 3 }).run();
      case 'bullets': return c.toggleBulletList().run();
      case 'numbers': return c.toggleOrderedList().run();
      case 'tasks': return c.toggleTaskList().run();
      case 'quote': return c.toggleBlockquote().run();
      case 'code': return c.toggleCode().run();
      case 'link': return openLink();
    }
  };

  const switchMode = (next: 'visual' | 'source') => {
    if (next === mode) return;
    setLinkOpen(false);
    setMode(next);
    if (next === 'visual') requestAnimationFrame(() => editor?.commands.focus('end'));
  };

  return (
    <div className="md-editor">
      <div className="md-toolbar">
        {mode === 'visual' ? (
          <div className="md-tools">
            {TOOLS.map(t => (
              <span key={t.id} className="md-tool-group">
                {t.sep && <span className="md-sep" aria-hidden="true" />}
                <button
                  type="button"
                  className={`md-tool ${active?.[t.id] ? 'active' : ''}`}
                  title={t.title}
                  aria-label={t.title}
                  aria-pressed={!!active?.[t.id]}
                  // mousedown statt click: Fokus und Auswahl im Editor bleiben erhalten
                  onMouseDown={ev => {
                    ev.preventDefault();
                    if (editor) runTool(editor, t.id);
                  }}
                >
                  {t.icon}
                </button>
              </span>
            ))}
          </div>
        ) : (
          <span className="md-source-hint">Markdown-Quelltext</span>
        )}
        <button
          type="button"
          className={`md-tab ${mode === 'source' ? 'active' : ''}`}
          title={mode === 'visual' ? 'Markdown-Quelltext bearbeiten' : 'Zurück zum Editor'}
          aria-pressed={mode === 'source'}
          onClick={() => switchMode(mode === 'visual' ? 'source' : 'visual')}
        >
          Markdown
        </button>
      </div>

      {linkOpen && mode === 'visual' && (
        <div className="md-linkbar">
          <input
            autoFocus
            type="url"
            className="md-link-input"
            placeholder="https://…"
            value={linkUrl}
            onChange={e => setLinkUrl(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); applyLink(); }
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setLinkOpen(false);
                editor?.commands.focus();
              }
            }}
          />
          <button type="button" className="md-link-btn primary" onClick={applyLink}>
            Übernehmen
          </button>
          {active?.link && (
            <button
              type="button"
              className="md-link-btn"
              onClick={() => {
                editor?.chain().focus().extendMarkRange('link').unsetLink().run();
                setLinkOpen(false);
              }}
            >
              Entfernen
            </button>
          )}
        </div>
      )}

      {mode === 'visual' ? (
        <EditorContent editor={editor} className="md-content" />
      ) : (
        <textarea
          autoFocus
          className="md-textarea"
          value={value}
          onChange={e => onChange(e.target.value)}
          onKeyDown={e => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && onSubmit) {
              e.preventDefault();
              onSubmit();
            } else if (e.key === 'Escape' && onCancel) {
              e.preventDefault();
              e.stopPropagation();
              onCancel();
            }
          }}
          placeholder={placeholder}
          rows={rows}
        />
      )}
    </div>
  );
}

type ToolId =
  | 'bold' | 'italic' | 'strike' | 'heading'
  | 'bullets' | 'numbers' | 'tasks' | 'quote' | 'code' | 'link';

const TOOLS: { id: ToolId; title: string; icon: ReactNode; sep?: boolean }[] = [
  { id: 'bold', title: 'Fett (Strg+B)', icon: <b>B</b> },
  { id: 'italic', title: 'Kursiv (Strg+I)', icon: <i>I</i> },
  { id: 'strike', title: 'Durchgestrichen', icon: <s>S</s> },
  { id: 'heading', title: 'Überschrift', icon: <span className="md-tool-h">H</span>, sep: true },
  { id: 'bullets', title: 'Aufzählung', icon: <IconBullets />, sep: true },
  { id: 'numbers', title: 'Nummerierte Liste', icon: <IconNumbers /> },
  { id: 'tasks', title: 'Aufgabenliste', icon: <IconTasks /> },
  { id: 'quote', title: 'Zitat', icon: <IconQuote />, sep: true },
  { id: 'code', title: 'Code', icon: <IconCode /> },
  { id: 'link', title: 'Link', icon: <IconLink /> },
];

const svgProps = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

function IconBullets() {
  return (
    <svg {...svgProps}>
      <path d="M9 6h11M9 12h11M9 18h11" />
      <circle cx="4.5" cy="6" r="1" fill="currentColor" />
      <circle cx="4.5" cy="12" r="1" fill="currentColor" />
      <circle cx="4.5" cy="18" r="1" fill="currentColor" />
    </svg>
  );
}

function IconNumbers() {
  return (
    <svg {...svgProps}>
      <path d="M10 6h10M10 12h10M10 18h10" />
      <path d="M4 4.5h1.5V9M4 9h3" strokeWidth="1.5" />
      <path d="M4 14.5a1.5 1.5 0 0 1 3 .3c0 1-3 2.2-3 4.2h3" strokeWidth="1.5" />
    </svg>
  );
}

function IconTasks() {
  return (
    <svg {...svgProps}>
      <rect x="3" y="4" width="6" height="6" rx="1" />
      <path d="M4.5 7l1.2 1.2L8 5.8" strokeWidth="1.5" />
      <rect x="3" y="14" width="6" height="6" rx="1" />
      <path d="M13 7h8M13 17h8" />
    </svg>
  );
}

function IconQuote() {
  return (
    <svg {...svgProps}>
      <path d="M4 5v14" />
      <path d="M9 8h11M9 12h11M9 16h7" />
    </svg>
  );
}

function IconCode() {
  return (
    <svg {...svgProps}>
      <path d="M8 7l-5 5 5 5M16 7l5 5-5 5" />
    </svg>
  );
}

function IconLink() {
  return (
    <svg {...svgProps}>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </svg>
  );
}
