import { churchtoolsClient } from '@churchtools/churchtools-client';
import { KEY, isCtReady } from './ct';

/*
 * Rechte der Extension in ChurchTools (`/permissions/global` → Extension-Key).
 * Jedes Board ist eine CustomDataCategory; die Rechte stehen als Listen von
 * Kategorie-IDs darin, z. B. `"edit custom data": [12, 15]`.
 */

export interface BoardsPermissions {
  'create custom category'?: boolean;
  'view custom data'?: number[];
  'create custom data'?: number[];
  'edit custom data'?: number[];
  'delete custom data'?: number[];
  'delete custom category'?: number[];
}

/** Rechte des angemeldeten Users; null, wenn sie sich nicht lesen lassen. */
export async function loadBoardsPermissions(): Promise<BoardsPermissions | null> {
  if (!isCtReady()) return null;
  try {
    const raw = await churchtoolsClient.get<unknown>('/permissions/global');
    const data =
      raw && typeof raw === 'object' && 'data' in raw && !(KEY in raw)
        ? (raw as { data: unknown }).data
        : raw;
    const perms = (data as Record<string, unknown> | null)?.[KEY];
    return perms && typeof perms === 'object' ? (perms as BoardsPermissions) : null;
  } catch (e) {
    console.warn('[boards] Rechte konnten nicht gelesen werden', e);
    return null;
  }
}

/** Kategorie in der Liste? `-1` steht in ChurchTools für „alle“. */
function includes(list: unknown, categoryId: number): boolean {
  return Array.isArray(list) && list.some(v => Number(v) === categoryId || Number(v) === -1);
}

/** Darf der User Inhalte dieses Boards ändern? */
export function canEditBoardData(perms: BoardsPermissions, categoryId: number): boolean {
  return includes(perms['edit custom data'], categoryId) || includes(perms['create custom data'], categoryId);
}
