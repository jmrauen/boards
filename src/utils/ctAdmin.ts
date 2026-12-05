import { churchtoolsClient } from '@churchtools/churchtools-client';
import { KEY } from './ct';

/*
 * Verwaltung beim Anlegen eines Boards: Gruppen suchen, Wiki-Kategorie
 * anlegen und Rechte für eine Gruppe setzen.
 */

export interface CtGroup {
  id: number;
  name: string;
}

function unwrap<T>(raw: unknown): T {
  if (raw && typeof raw === 'object' && 'data' in raw) return (raw as { data: T }).data;
  return raw as T;
}

/** Gruppen, deren Name zur Suche passt (die der User sehen darf). */
export async function searchGroups(query: string): Promise<CtGroup[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const list = unwrap<Array<{ id: number; name: string }>>(
    await churchtoolsClient.get('/groups', { query: q, limit: 15 })
  );
  return (Array.isArray(list) ? list : []).map(g => ({ id: g.id, name: g.name }));
}

/** Neue Wiki-Kategorie; der Ersteller bekommt Sehen- und Bearbeiten-Recht. */
export async function createWikiCategory(name: string): Promise<{ id: number; name: string }> {
  const created = unwrap<{ id: number; name: string }>(
    await churchtoolsClient.post('/wiki/categories', {
      name: name.slice(0, 50),
      sortKey: 100,
      inMenu: true,
      fileAccessWithoutPermission: false,
    })
  );
  if (!created?.id) throw new Error('ChurchTools hat keine Wiki-Kategorie zurückgegeben.');
  return { id: created.id, name: created.name ?? name };
}

interface PermissionDefinition {
  authId: number;
  key: string;
}
interface DefinitionModule {
  key: string;
  permissions: PermissionDefinition[];
}

async function permissionIds(): Promise<Map<string, number>> {
  const res = unwrap<{ modules?: DefinitionModule[] }>(
    await churchtoolsClient.get('/permissions/definitions', { scope: 'global' })
  );
  const ids = new Map<string, number>();
  for (const m of res?.modules ?? []) {
    for (const p of m.permissions ?? []) ids.set(`${m.key}:${p.key}`, p.authId);
  }
  return ids;
}

interface AssignmentTarget {
  domainType: string;
  domainId: number;
  role?: { id: number; name: string };
}

/** Rollen der Gruppe als Rechte-Empfänger (konkrete Gruppenrollen). */
async function groupRoleTargets(groupId: number): Promise<AssignmentTarget[]> {
  const list = unwrap<AssignmentTarget[]>(
    await churchtoolsClient.get('/permissions/assignment-targets', {
      groupId,
      'domainTypes[]': 'group_role',
      limit: 100,
    })
  );
  return (Array.isArray(list) ? list : []).filter(t => t.domainType === 'group_role' && t.domainId);
}

export type AccessLevel = 'edit' | 'view';

/**
 * Gibt allen Rollen der Gruppe Zugriff auf das Board und optional auf seine
 * Wiki-Kategorie. Vorhandene Rechte bleiben erhalten (nur ergänzend).
 * Liefert die Anzahl der Rollen, die Rechte bekommen haben.
 */
export async function grantGroupAccess(opts: {
  groupId: number;
  boardCategoryId: number;
  wikiCategoryId: number | null;
  level: AccessLevel;
  boardTitle: string;
}): Promise<number> {
  const [ids, roles] = await Promise.all([permissionIds(), groupRoleTargets(opts.groupId)]);
  if (!roles.length) throw new Error('Die Gruppe hat keine Rollen, denen Rechte gegeben werden können.');

  const wanted: Array<[string, number[] | null]> = [
    [`${KEY}:view`, null],
    [`${KEY}:view custom category`, [opts.boardCategoryId]],
    [`${KEY}:view custom data`, [opts.boardCategoryId]],
  ];
  if (opts.level === 'edit') {
    wanted.push(
      [`${KEY}:create custom data`, [opts.boardCategoryId]],
      [`${KEY}:edit custom data`, [opts.boardCategoryId]],
      [`${KEY}:delete custom data`, [opts.boardCategoryId]]
    );
  }
  if (opts.wikiCategoryId != null) {
    wanted.push(['churchwiki:view', null], ['churchwiki:view category', [opts.wikiCategoryId]]);
    if (opts.level === 'edit') wanted.push(['churchwiki:edit category', [opts.wikiCategoryId]]);
  }

  const missing = wanted.filter(([key]) => !ids.has(key)).map(([key]) => key);
  if (missing.length) throw new Error(`Unbekannte Rechte in ChurchTools: ${missing.join(', ')}`);

  const reason = `Boards: ${opts.boardTitle}`;
  const changes = roles.flatMap(role =>
    wanted.map(([key, dataId]) => ({
      domainType: 'group_role',
      domainId: role.domainId,
      operation: 'save',
      authId: ids.get(key)!,
      ...(dataId ? { dataId } : {}),
      reason,
    }))
  );
  await churchtoolsClient.post('/permissions/bulk', { changes });
  return roles.length;
}

/** Fehlermeldung aus einer ChurchTools-Antwort lesbar machen. */
export function ctErrorMessage(e: unknown): string {
  const err = e as {
    response?: { status?: number; data?: { translatedMessage?: string; message?: string } };
    message?: string;
  };
  if (err?.response?.status === 403) return 'Dafür fehlt dir in ChurchTools die Berechtigung.';
  return err?.response?.data?.translatedMessage || err?.response?.data?.message || err?.message || 'Unbekannter Fehler.';
}
