import type { AppState, Board, Card, CardActivityKind, Label } from '../types';
import {
  DEFAULT_LIST_SETTING,
  type ReportListDetail,
  type ReportListSetting,
  type ReportListShow,
} from './userPrefs';

/*
 * Änderungsbericht eines Boards ab einem Zeitpunkt.
 *
 * Quelle sind das Aktivitätslog und die Kommentare der Karten. Pro Stapel wird
 * eingestellt, welche Karten erscheinen (keine / nur neue / alle) und wie
 * ausführlich (Überschrift / mit Text / gesamt inkl. Änderungsprotokoll). Der Bericht ist druckfertiges HTML; die Berichtsseite zeigt
 * es als Vorschau und druckt es von dort („Als PDF sichern“).
 */

interface ReportEvent {
  at: string;
  actor: string;
  kind: CardActivityKind | 'comment' | 'comment-edited';
  text: string;
  /** Kommentartext (nur bei Kommentaren). */
  body?: string;
}

interface CardSection {
  card: Card;
  events: ReportEvent[];
}

interface ListSection {
  title: string;
  show: Exclude<ReportListShow, 'none'>;
  detail: ReportListDetail;
  cards: CardSection[];
}

export interface BoardReport {
  board: Board;
  since: Date;
  until: Date;
  lists: ListSection[];
  stats: { cards: number; created: number; completed: number; comments: number; moved: number };
}

function cardEvents(card: Card, since: number): ReportEvent[] {
  const events: ReportEvent[] = [];
  const activity = card.activity ?? [];

  for (const a of activity) {
    if (Date.parse(a.createdAt) < since) continue;
    events.push({ at: a.createdAt, actor: a.actorName, kind: a.kind, text: a.message });
  }
  // Ältere Karten ohne Log: Anlage aus createdAt ableiten.
  if (!activity.some(a => a.kind === 'created') && Date.parse(card.createdAt) >= since) {
    events.push({ at: card.createdAt, actor: '', kind: 'created', text: 'Karte angelegt' });
  }

  for (const c of card.comments ?? []) {
    if (Date.parse(c.createdAt) >= since) {
      events.push({ at: c.createdAt, actor: c.authorName, kind: 'comment', text: 'hat kommentiert', body: c.body });
    } else if (c.editedAt && Date.parse(c.editedAt) >= since) {
      events.push({
        at: c.editedAt,
        actor: c.authorName,
        kind: 'comment-edited',
        text: 'hat einen Kommentar bearbeitet',
        body: c.body,
      });
    }
  }

  return events.sort((a, b) => a.at.localeCompare(b.at));
}

export function buildBoardReport(
  state: AppState,
  boardId: string,
  since: Date,
  listSettings: Record<string, ReportListSetting> = {},
  until: Date = new Date()
): BoardReport | null {
  const board = state.boards[boardId];
  if (!board) return null;
  const sinceMs = since.getTime();
  const stats = { cards: 0, created: 0, completed: 0, comments: 0, moved: 0 };
  const lists: ListSection[] = [];

  for (const listId of board.listOrder) {
    const list = state.lists[listId];
    if (!list || list.archived) continue;
    const { show, detail } = listSettings[listId] ?? DEFAULT_LIST_SETTING;
    if (show === 'none') continue;
    const cards: CardSection[] = [];
    for (const cardId of list.cardIds) {
      const card = state.cards[cardId];
      if (!card || card.archived) continue;
      const events = cardEvents(card, sinceMs);
      const isNew = events.some(e => e.kind === 'created');
      if (show === 'new' && !isNew) continue;
      if (show === 'changed' && events.length === 0) continue;
      cards.push({ card, events });
      if (events.length) stats.cards++;
      for (const e of events) {
        if (e.kind === 'created') stats.created++;
        else if (e.kind === 'comment') stats.comments++;
        else if (e.kind === 'moved') stats.moved++;
        else if (e.kind === 'completed' && e.text.includes('erledigt abgehakt')) stats.completed++;
      }
    }
    // „Nur neue“ / „Mit Änderung“ ohne passende Karten → Stapel ganz weglassen
    if (cards.length || show === 'all') lists.push({ title: list.title, show, detail, cards });
  }

  return { board, since, until, lists, stats };
}

// ─── HTML ──────────────────────────────────────────────────────────────────

const esc = (s: string) =>
  s.replace(/[&<>"']/g, ch =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!
  );

const fmtDate = (d: Date) => d.toLocaleDateString('de-DE');
const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/** Kleiner Markdown-Ersatz für Beschreibungen/Kommentare: Absätze, Listen, fett, kursiv. */
function miniMarkdown(src: string): string {
  const inline = (t: string) =>
    esc(t)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, '$1<em>$2</em>')
      .replace(/~~(.+?)~~/g, '<s>$1</s>');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (const raw of src.split('\n')) {
    const line = raw.trimEnd();
    const ul = line.match(/^\s*[-*+]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const h = line.match(/^#{1,6}\s+(.*)$/);
    if (ul || ol) {
      const kind = ul ? 'ul' : 'ol';
      if (list !== kind) {
        closeList();
        out.push(`<${kind}>`);
        list = kind;
      }
      out.push(`<li>${inline((ul ?? ol)![1])}</li>`);
    } else {
      closeList();
      if (h) out.push(`<p><strong>${inline(h[1])}</strong></p>`);
      else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
    }
  }
  closeList();
  return out.join('');
}

/** Dunkle Schrift auf hellen Labelfarben (gelb, lime …), sonst weiß. */
function labelTextColor(hex: string): string {
  const m = hex.replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return '#fff';
  const [r, g, b] = m.slice(1).map(x => parseInt(x, 16) / 255);
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.62 ? '#172b4d' : '#fff';
}

/** Labels der Karte als farbige Chips (Labels ohne Namen als schmaler Farbbalken). */
function labelChips(card: Card, labels: Label[]): string {
  return card.labelIds
    .map(id => labels.find(l => l.id === id))
    .filter((l): l is Label => !!l)
    .map(l =>
      l.name.trim()
        ? `<span class="lbl" style="background:${esc(l.color)};color:${labelTextColor(l.color)}">${esc(l.name)}</span>`
        : `<span class="lbl lbl-empty" style="background:${esc(l.color)}"></span>`
    )
    .join('');
}

/** Erledigt, Fälligkeit, Zuständige (Labels stehen direkt hinter der Überschrift). */
function cardMeta(card: Card): string {
  const parts: string[] = [];
  if (card.completed) parts.push('✓ erledigt');
  if (card.dueDate) parts.push(`fällig ${fmtDate(new Date(card.dueDate))}`);
  if (card.assignees.length) {
    parts.push(card.assignees.map(a => `${a.firstName} ${a.lastName}`.trim()).join(', '));
  }
  if (!parts.length) return '';
  return `<div class="meta">${esc(parts.join(' · '))}</div>`;
}

function cardDetails(card: Card): string {
  const desc = card.description?.trim()
    ? `<div class="desc">${miniMarkdown(card.description)}</div>`
    : '';
  const checklists = card.checklists
    .filter(cl => cl.items.length)
    .map(cl => {
      const done = cl.items.filter(i => i.completed).length;
      return `
        <div class="checklist">
          <div class="cl-title">${esc(cl.title)} <span>${done}/${cl.items.length}</span></div>
          <ul>${cl.items
            .map(
              i =>
                `<li class="${i.completed ? 'done' : ''}"><span class="box">${i.completed ? '☑' : '☐'}</span>${esc(i.text)}${
                  i.assignee ? ` <span class="who">(${esc(`${i.assignee.firstName} ${i.assignee.lastName}`.trim())})</span>` : ''
                }</li>`
            )
            .join('')}</ul>
        </div>`;
    })
    .join('');
  return desc + checklists;
}

/** Aus „hat diese Karte nach X verschoben“ wird „nach X verschoben“. */
function shortText(e: ReportEvent): string {
  if (e.kind === 'created') return 'Karte angelegt';
  return e.text
    .replace(/^hat\s+/, '')
    .replace(/^(diese|die) Karte\s+/, '')
    .replace(/^(die|das)\s+(?=Beschreibung|Fälligkeitsdatum|Zuweisung)/, '');
}

/**
 * Schlüssel für das Zusammenfassen: bei Verschieben, Abhaken, Fälligkeit,
 * Titel und Beschreibung zählt nur der letzte Stand; bei Checklistenpunkten
 * der letzte Stand je Punkt.
 */
function summaryKey(e: ReportEvent): string {
  if (['moved', 'completed', 'due', 'title', 'description'].includes(e.kind)) return e.kind;
  if (e.kind === 'checklist') {
    const item = e.text.match(/„(.+?)“/)?.[1];
    if (item && !e.text.includes('hinzugefügt')) return `checklist:${item}`;
  }
  return `${e.kind}:${e.text}`;
}

/** Fasst die Änderungen einer Karte zusammen: eine Zeile pro Person, ohne Uhrzeiten. */
function renderSummary(events: ReportEvent[]): string {
  const changes = events.filter(e => e.kind !== 'comment' && e.kind !== 'comment-edited');
  const comments = events.filter(e => e.kind === 'comment' || e.kind === 'comment-edited');

  // Letzter Stand je Schlüssel, in der Reihenfolge des letzten Auftretens.
  const latest = new Map<string, ReportEvent>();
  for (const e of changes) {
    const key = summaryKey(e);
    latest.delete(key);
    latest.set(key, e);
  }
  const byActor = new Map<string, string[]>();
  for (const e of latest.values()) {
    const who = e.actor || 'Unbekannt';
    const items = byActor.get(who) ?? [];
    const t = shortText(e);
    if (!items.includes(t)) items.push(t);
    byActor.set(who, items);
  }

  const changeList = byActor.size
    ? `<ul class="summary">${[...byActor]
        .map(([who, items]) => `<li><strong>${esc(who)}:</strong> ${items.map(esc).join(' · ')}</li>`)
        .join('')}</ul>`
    : '';
  const commentList = comments
    .map(
      c => `<blockquote><div class="c-head">${esc(c.actor)}, ${esc(fmtDate(new Date(c.at)))}${
        c.kind === 'comment-edited' ? ' (bearbeitet)' : ''
      }</div>${miniMarkdown(c.body ?? '')}</blockquote>`
    )
    .join('');
  return changeList + commentList;
}

function descHtml(card: Card): string {
  return card.description?.trim() ? `<div class="desc">${miniMarkdown(card.description)}</div>` : '';
}

/** Hinweis „neu“/„geändert“ — bei „Nur neue“ überflüssig. */
function changeNote(c: CardSection, show: ListSection['show']): string {
  if (show === 'new') return '';
  if (c.events.some(e => e.kind === 'created')) return 'neu';
  return c.events.length ? 'geändert' : '';
}

/** Überschrift: kompakte Liste mit Labels, Fälligkeit und Hinweis. */
function renderTitles(l: ListSection, labels: Label[]): string {
  return `<ul class="titles">${l.cards
    .map(c => {
      const note = changeNote(c, l.show);
      const chips = labelChips(c.card, labels);
      const due = c.card.dueDate ? `fällig ${fmtDate(new Date(c.card.dueDate))}` : '';
      return `<li>${c.card.completed ? '✓ ' : ''}${esc(c.card.title)}${chips ? ` ${chips}` : ''}${
        due ? ` <span class="due">${esc(due)}</span>` : ''
      }${note ? ` <span class="note">${note}</span>` : ''}</li>`;
    })
    .join('')}</ul>`;
}

/** Überschrift und Text bzw. gesamt (Checklisten und Änderungsprotokoll). */
function renderCard(c: CardSection, l: ListSection, labels: Label[]): string {
  const full = l.detail === 'full';
  const note = changeNote(c, l.show);
  const body = full ? cardDetails(c.card) : descHtml(c.card);
  const chips = labelChips(c.card, labels);
  const log = full && c.events.length ? `<div class="changes">${renderSummary(c.events)}</div>` : '';
  return `
    <article class="${full ? 'full' : ''}">
      <h3>${esc(c.card.title)}${chips ? ` ${chips}` : ''}${note ? ` <span class="badge">${note}</span>` : ''}</h3>
      ${cardMeta(c.card)}
      ${body}
      ${log}
    </article>`;
}

const SHOW_NOTES: Record<ListSection['show'], string> = {
  new: 'neue Karten',
  changed: 'Karten mit Änderung',
  all: 'alle Karten',
};

export function reportTitle(r: BoardReport): string {
  return `${r.board.title} – Bericht ${fmtDate(r.until)}`;
}

export function renderBoardReportHtml(r: BoardReport): string {
  const s = r.stats;

  const body = r.lists.length
    ? r.lists
        .map(
          l => `
      <section>
        <h2>${esc(l.title)} <span class="h2-note">${SHOW_NOTES[l.show]}</span></h2>
        ${
          !l.cards.length
            ? '<p class="empty">Keine Karten.</p>'
            : l.detail === 'title'
              ? renderTitles(l, r.board.labels ?? [])
              : l.cards.map(c => renderCard(c, l, r.board.labels ?? [])).join('')
        }
      </section>`
        )
        .join('')
    : '<p class="empty">Keine Stapel für den Bericht ausgewählt oder keine neuen Karten.</p>';

  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<title>${esc(reportTitle(r))}</title>
<style>
  @page { size: A4; margin: 16mm 14mm; }
  * { box-sizing: border-box; }
  html { background: #fff; }
  html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font: 10.5pt/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; color: #172b4d; margin: 0; padding: 0; }
  @media screen { body { padding: 14mm 12mm; } }
  header { border-bottom: 2px solid ${esc(r.board.background)}; padding-bottom: 8px; margin-bottom: 14px; }
  h1 { font-size: 17pt; margin: 0 0 2px; }
  .period { color: #5e6c84; }
  .stats { display: flex; gap: 18px; margin: 10px 0 0; padding: 0; list-style: none; }
  .stats b { font-size: 13pt; display: block; color: #172b4d; }
  .stats li { color: #5e6c84; font-size: 9pt; }
  h2 { font-size: 12.5pt; margin: 18px 0 6px; padding: 3px 8px; background: #f1f2f4; border-radius: 4px; break-after: avoid; }
  .h2-note { font-size: 8.5pt; font-weight: normal; color: #5e6c84; margin-left: 6px; }
  article { margin: 0 0 12px; padding-left: 8px; break-inside: avoid; }
  article.full { border-left: 2px solid #dfe1e6; padding-left: 10px; }
  h3 { font-size: 11pt; margin: 8px 0 1px; }
  .badge { font-size: 8pt; font-weight: 600; color: #8a5a00; background: #fff3d6; border-radius: 3px; padding: 0 4px; vertical-align: middle; }
  .meta { color: #5e6c84; font-size: 9pt; margin-bottom: 3px; }
  .desc p { margin: 2px 0; }
  .desc ul, .desc ol, blockquote ul, blockquote ol { margin: 2px 0; padding-left: 18px; }
  .checklist { margin: 5px 0 3px; }
  .cl-title { font-weight: 600; font-size: 9.5pt; }
  .cl-title span { color: #5e6c84; font-weight: normal; }
  .checklist ul { list-style: none; margin: 1px 0 0; padding: 0; }
  .checklist li { padding-left: 16px; text-indent: -16px; }
  .checklist li.done { color: #5e6c84; text-decoration: line-through; }
  .box { display: inline-block; width: 16px; text-indent: 0; text-decoration: none; }
  .who { color: #5e6c84; font-size: 9pt; }
  .changes { margin-top: 4px; }
  ul.summary { margin: 2px 0 4px; padding-left: 18px; }
  ul.summary li { margin: 1px 0; }
  .c-head { font-size: 9pt; color: #5e6c84; margin-bottom: 1px; }
  blockquote { margin: 3px 0 4px; padding: 4px 8px; border-left: 3px solid #dfe1e6; color: #3d4b63; background: #fafbfc; }
  blockquote p { margin: 2px 0; }
  .empty { color: #5e6c84; font-style: italic; }
  ul.titles { margin: 4px 0 10px; padding-left: 26px; }
  ul.titles li { margin: 1px 0; }
  ul.titles .note { color: #5e6c84; font-size: 9pt; }
  ul.titles .due { color: #44546f; font-size: 9pt; }
  .lbl { display: inline-block; font-size: 8pt; font-weight: 600; line-height: 1.5; padding: 0 5px; border-radius: 3px; margin-right: 3px; vertical-align: 1px; }
  .lbl-empty { width: 18px; height: 7px; padding: 0; vertical-align: 1px; }
  footer { margin-top: 20px; color: #8590a2; font-size: 8pt; border-top: 1px solid #dfe1e6; padding-top: 6px; }
</style>
</head>
<body>
  <header>
    <h1>${esc(r.board.title)}</h1>
    <div class="period">Änderungen vom ${esc(fmtDateTime(r.since.toISOString()))} bis ${esc(fmtDateTime(r.until.toISOString()))}</div>
    <ul class="stats">
      <li><b>${s.cards}</b>Karten geändert</li>
      <li><b>${s.created}</b>neu angelegt</li>
      <li><b>${s.moved}</b>verschoben</li>
      <li><b>${s.completed}</b>erledigt</li>
      <li><b>${s.comments}</b>Kommentare</li>
    </ul>
  </header>
  ${body}
  <footer>Erstellt mit Boards am ${esc(fmtDateTime(r.until.toISOString()))}. Grundlage sind Aktivitätsverlauf und Kommentare der Karten; Label-Änderungen werden nicht erfasst.</footer>
</body>
</html>`;
}

/**
 * Druckt das Dokument eines (Vorschau-)iframes. Der Dateiname im PDF-Dialog
 * kommt vom Titel des Top-Dokuments, daher wird er kurz umgesetzt.
 */
export function printWindow(win: Window, title: string): void {
  const prevTitle = document.title;
  document.title = title;
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    document.title = prevTitle;
  };
  win.addEventListener('afterprint', restore, { once: true });
  // Safari feuert afterprint nicht immer zuverlässig.
  window.setTimeout(restore, 60_000);
  win.focus();
  win.print();
}
