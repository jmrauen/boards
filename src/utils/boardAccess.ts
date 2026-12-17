import { createContext, useContext } from 'react';
import { churchtoolsClient, KEY, isCtReady } from './ct';
import type { Assignee } from '../types';

/*
 * Wer hat Zugriff auf ein Board? Jedes Board ist eine CustomDataCategory; wer
 * das Recht „view custom data“ für diese Kategorie (oder für alle, -1) hat,
 * sieht das Board. ChurchTools liefert die Personen zu einem Recht nur an
 * User mit „Personen administrieren“. Für alle anderen bleibt die zuletzt
 * gespeicherte Liste am Board (`board.accessPersons`).
 */

function unwrap<T>(raw: unknown): T {
  if (raw && typeof raw === 'object' && 'data' in raw) return (raw as { data: T }).data;
  return raw as T;
}

let viewAuthId: Promise<number | null> | null = null;

/** authId des Rechts „boards: view custom data“; null ohne Leserecht auf die Definitionen. */
function loadViewAuthId(): Promise<number | null> {
  viewAuthId ??= churchtoolsClient
    .get<unknown>('/permissions/definitions', { scope: 'global' })
    .then(raw => {
      const res = unwrap<{ modules?: { key: string; permissions?: { authId: number; key: string }[] }[] }>(raw);
      const mod = res?.modules?.find(m => m.key === KEY);
      return mod?.permissions?.find(p => p.key === 'view custom data')?.authId ?? null;
    })
    .catch(() => null);
  return viewAuthId;
}

async function personIdsWith(authId: number, dataId: number): Promise<number[]> {
  const raw = await churchtoolsClient.get<unknown>(`/permissions/global/auths/${authId}/persons`, {
    data_id: dataId,
  });
  const res = unwrap<{ selections?: { personIds?: number[] }[] }>(raw);
  return (res?.selections ?? []).flatMap(s => s.personIds ?? []);
}

interface CtPerson {
  id: number;
  firstName?: string;
  lastName?: string;
  imageUrl?: string | null;
}

/** Personen zu IDs, in Blöcken zu 100 (Seitengröße der API). */
async function personsByIds(ids: number[]): Promise<Assignee[]> {
  const out: Assignee[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const query = chunk.map(id => `ids[]=${id}`).join('&');
    const list = unwrap<CtPerson[]>(
      await churchtoolsClient.get<unknown>(`/persons?${query}&limit=100`)
    );
    for (const p of Array.isArray(list) ? list : []) {
      out.push({
        id: p.id,
        firstName: p.firstName ?? '',
        lastName: p.lastName ?? '',
        imageUrl: p.imageUrl ?? null,
      });
    }
  }
  return out;
}

/**
 * Alle Personen, die das Board sehen dürfen, nach Namen sortiert.
 * null, wenn sich das nicht ermitteln lässt (fehlende Rechte, Fehler).
 */
export async function loadBoardAccessPersons(categoryId: number): Promise<Assignee[] | null> {
  if (!isCtReady()) return null;
  const authId = await loadViewAuthId();
  if (authId == null) return null;
  try {
    const [direct, all] = await Promise.all([
      personIdsWith(authId, categoryId),
      personIdsWith(authId, -1),
    ]);
    const ids = [...new Set([...direct, ...all])];
    const persons = await personsByIds(ids);
    return persons.sort((a, b) =>
      `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'de')
    );
  } catch (e) {
    console.warn('[boards] Zugriff auf das Board konnte nicht ermittelt werden', e);
    return null;
  }
}

/** Gleiche Personen (nach ID, Name und Bild)? Vermeidet unnötiges Speichern. */
export function samePersons(a: Assignee[] | null | undefined, b: Assignee[] | null | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.length !== b.length) return false;
  const key = (p: Assignee) => `${p.id}|${p.firstName}|${p.lastName}|${p.imageUrl ?? ''}`;
  const set = new Set(a.map(key));
  return b.every(p => set.has(key(p)));
}

/** Personen mit Zugriff auf das aktuelle Board; null = unbekannt (keine Einschränkung). */
export const BoardAccessContext = createContext<Assignee[] | null>(null);

export function useBoardAccess(): Assignee[] | null {
  return useContext(BoardAccessContext);
}
