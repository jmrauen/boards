import type { Board, Card } from '../types';

/*
 * Lesbare Links auf Boards und Karten.
 *
 *   #/gottesdienst-planung-3f9a1c2e                   Board
 *   #/gottesdienst-planung-3f9a1c2e/bericht           Bericht
 *   #/gottesdienst-planung-3f9a1c2e/karte/9c0a5d8e    Karte
 *
 * Maßgeblich ist nur die Kurz-ID am Ende (die ersten 8 Zeichen der UUID).
 * Der Titel davor steht nur zur Lesbarkeit im Link; ein umbenanntes Board
 * bleibt erreichbar. Ältere Links gelten weiter:
 *   #/board/{uuid}[/report | /card/{uuid}]
 *   #/b/{kurzId}[/{titel}][/bericht | /karte/{kurzId}]
 */

const REPORT = 'bericht';
const CARD = 'karte';

export const shortId = (id: string): string => id.replace(/-/g, '').slice(0, 8).toLowerCase();

const UMLAUTS: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };

export function titleSlug(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[äöüß]/g, ch => UMLAUTS[ch])
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return slug;
}

/** Hash für ein Board, optional mit Bericht oder Karte. */
export function boardHash(
  board: Pick<Board, 'id' | 'title'>,
  opts: { report?: boolean; cardId?: string | null } = {}
): string {
  const slug = titleSlug(board.title);
  let hash = `#/${slug ? `${slug}-` : ''}${shortId(board.id)}`;
  if (opts.cardId) hash += `/${CARD}/${shortId(opts.cardId)}`;
  else if (opts.report) hash += `/${REPORT}`;
  return hash;
}

export interface ParsedHash {
  /** Volle Board-ID oder Kurz-ID. */
  boardRef: string | null;
  report: boolean;
  /** Volle Karten-ID oder Kurz-ID. */
  cardRef: string | null;
}

export function parseHash(hash: string): ParsedHash {
  const none: ParsedHash = { boardRef: null, report: false, cardRef: null };
  const parts = hash
    .replace(/^#\/?/, '')
    .split(/[?#]/)[0]
    .split('/')
    .filter(Boolean)
    .map(p => {
      try {
        return decodeURIComponent(p);
      } catch {
        return p;
      }
    });

  // Altes Format: #/board/{id}[/report | /card/{cardId}]
  if (parts[0] === 'board' && parts[1]) {
    return {
      boardRef: parts[1],
      report: parts[2] === 'report',
      cardRef: parts[2] === 'card' && parts[3] ? parts[3] : null,
    };
  }

  // Format aus 0.2.0: #/b/{kurzId}[/{titel}][/bericht | /karte/{kurzId}]
  if (parts[0] === 'b' && parts[1]) {
    const rest = parts.slice(2);
    const cardAt = rest.indexOf(CARD);
    return {
      boardRef: parts[1],
      report: rest[rest.length - 1] === REPORT,
      cardRef: cardAt >= 0 && rest[cardAt + 1] ? rest[cardAt + 1] : null,
    };
  }

  // Aktuelles Format: #/{titel}-{kurzId}[/bericht | /karte/{kurzId}]
  const m = parts[0] ? /(?:^|-)([0-9a-f]{8})$/i.exec(parts[0]) : null;
  if (m) {
    return {
      boardRef: m[1],
      report: parts[1] === REPORT,
      cardRef: parts[1] === CARD && parts[2] ? parts[2] : null,
    };
  }

  return none;
}

function resolve<T extends { id: string }>(ref: string | null, items: Record<string, T>, prefer?: (item: T) => boolean): string | null {
  if (!ref) return null;
  if (items[ref]) return ref;
  const short = ref.replace(/-/g, '').toLowerCase();
  if (short.length < 6) return null;
  const matches = Object.values(items).filter(i => i && i.id.replace(/-/g, '').toLowerCase().startsWith(short));
  if (matches.length === 0) return null;
  return (prefer && matches.find(prefer))?.id ?? matches[0].id;
}

export const resolveBoardId = (ref: string | null, boards: Record<string, Board>): string | null =>
  resolve(ref, boards);

export const resolveCardId = (
  ref: string | null,
  cards: Record<string, Card>,
  cardIdsOfBoard?: Set<string>
): string | null => resolve(ref, cards, cardIdsOfBoard ? c => cardIdsOfBoard.has(c.id) : undefined);

/**
 * Vollständige URL der aktuellen Seite mit neuem Hash.
 * ChurchTools setzt `<base href="https://…/">`; ein relativer Link wie
 * `#/b/…` würde dagegen aufgelöst und den Pfad `/ccm/boards/` verlieren.
 */
export function urlWithHash(hash: string): string {
  const { origin, pathname, search } = window.location;
  return `${origin}${pathname}${search}${hash}`;
}
