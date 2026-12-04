import { churchtoolsClient } from '@churchtools/churchtools-client';
import type { Assignee } from '../types';
import { formatDueLong } from './dates';
import { isCtReady } from './ct';

/*
 * E-Mail an Personen, die einer Karte oder einem Checklistenpunkt zugewiesen
 * werden. Versand über ChurchTools (alte churchdb-API, dieselbe Funktion wie
 * „E-Mail senden“ in der Personenliste) — Absender ist der angemeldete User.
 *
 * Ob gemailt wird, ist eine persönliche Einstellung im Browser; der Schalter
 * sitzt in der Personenauswahl.
 */

const PREF_KEY = 'boards-assign-mail';

export function getNotifyByMail(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export function setNotifyByMail(v: boolean): void {
  try {
    if (v) localStorage.setItem(PREF_KEY, '1');
    else localStorage.removeItem(PREF_KEY);
  } catch {
    /* privater Modus */
  }
}

/** Absoluter Link, der Boards mit geöffneter Karte startet. */
export function cardLink(boardId: string, cardId: string): string {
  const { origin, pathname, search } = window.location;
  return `${origin}${pathname}${search}#/board/${encodeURIComponent(boardId)}/card/${encodeURIComponent(cardId)}`;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

export interface AssignmentMail {
  person: Assignee;
  actorName: string;
  boardTitle: string;
  listTitle: string;
  cardTitle: string;
  dueDate: string | null;
  /** Gesetzt, wenn ein Checklistenpunkt statt der Karte zugewiesen wurde. */
  itemText?: string;
  link: string;
}

export interface MentionMail {
  person: Assignee;
  actorName: string;
  boardTitle: string;
  cardTitle: string;
  comment: string;
  link: string;
}

/** Mail an eine per @ erwähnte Person, mit dem Kommentartext. */
export async function sendMentionMail(m: MentionMail): Promise<void> {
  if (!isCtReady()) throw new Error('ChurchTools ist nicht verbunden.');
  const quoted = esc(m.comment.trim()).replace(/\n/g, '<br>');
  const body = [
    `<p>Hallo ${esc(m.person.firstName)},</p>`,
    `<p>${esc(m.actorName)} hat dich in Boards in einem Kommentar zur Karte <b>„${esc(m.cardTitle)}“</b> (Board: ${esc(m.boardTitle)}) erwähnt:</p>`,
    `<blockquote style="margin:0 0 12px;padding:8px 12px;border-left:3px solid #dfe1e6;color:#44546f">${quoted}</blockquote>`,
    `<p><a href="${esc(m.link)}">Karte in Boards öffnen</a></p>`,
  ].join('');
  await churchtoolsClient.oldApi('churchdb/ajax', 'sendEMailToPersonIds', {
    ids: String(m.person.id),
    betreff: `Boards: ${m.actorName} hat dich in „${m.cardTitle}“ erwähnt`,
    inhalt: body,
  });
}

export async function sendAssignmentMail(m: AssignmentMail): Promise<void> {
  if (!isCtReady()) throw new Error('ChurchTools ist nicht verbunden.');

  const what = m.itemText
    ? `den Checklistenpunkt <b>„${esc(m.itemText)}“</b> auf der Karte <b>„${esc(m.cardTitle)}“</b>`
    : `die Karte <b>„${esc(m.cardTitle)}“</b>`;
  const subject = m.itemText
    ? `Boards: Neue Aufgabe „${m.itemText}“`
    : `Boards: Dir wurde „${m.cardTitle}“ zugewiesen`;

  const body = [
    `<p>Hallo ${esc(m.person.firstName)},</p>`,
    `<p>${esc(m.actorName)} hat dir in Boards ${what} zugewiesen.</p>`,
    `<p>Board: ${esc(m.boardTitle)}<br>Stapel: ${esc(m.listTitle)}${
      m.dueDate ? `<br>Fällig: ${esc(formatDueLong(m.dueDate))}` : ''
    }</p>`,
    `<p><a href="${esc(m.link)}">Karte in Boards öffnen</a></p>`,
  ].join('');

  await churchtoolsClient.oldApi('churchdb/ajax', 'sendEMailToPersonIds', {
    ids: String(m.person.id),
    betreff: subject,
    inhalt: body,
  });
}
