import type { Assignee } from '../types';

export const fullName = (p: Assignee) => `${p.firstName} ${p.lastName}`.trim();

/** Personen, deren „@Name“ tatsächlich im Text steht (ohne Doppelte). */
export function mentionsIn(text: string, mentions: Assignee[]): Assignee[] {
  const seen = new Set<number>();
  return mentions.filter(p => {
    if (seen.has(p.id) || !text.includes(`@${fullName(p)}`)) return false;
    seen.add(p.id);
    return true;
  });
}

const MENTION_HREF = '#boards-person-';
/** Ältere Kommentare (aus der Zeit als „Chello“) enthalten noch dieses Präfix. */
const LEGACY_MENTION_HREF = '#chello-person-';

/** Personen-ID aus einem Erwähnungs-Link (siehe `linkMentions`), sonst null. */
export function mentionIdFromHref(href: string | undefined): number | null {
  const prefix = [MENTION_HREF, LEGACY_MENTION_HREF].find(p => href?.startsWith(p));
  if (!href || !prefix) return null;
  const id = Number(href.slice(prefix.length));
  return Number.isFinite(id) ? id : null;
}

/**
 * Macht aus „@Vorname Nachname“ im Markdown einen Link `#boards-person-<id>`,
 * den die Anzeige als Erwähnung (Tooltip + Profil-Link) darstellt.
 */
export function linkMentions(body: string, mentions: Assignee[] | undefined): string {
  if (!mentions?.length) return body;
  // Längere Namen zuerst, damit „@Anna Maria“ nicht als „@Anna“ greift
  const sorted = [...mentions].sort((a, b) => fullName(b).length - fullName(a).length);
  let out = body;
  for (const p of sorted) {
    const tag = `@${fullName(p)}`;
    const md = `[${tag.replace(/([\\[\]])/g, '\\$1')}](${MENTION_HREF}${p.id})`;
    out = out.split(tag).join(md);
  }
  return out;
}
