import { churchtoolsClient } from '@churchtools/churchtools-client';
import type { CardAttachment } from '../types';
import { isCtReady } from './ct';

/*
 * Dateiablage im ChurchTools-Wiki.
 *
 * Pro Board kann in den Board-Einstellungen eine Wiki-Kategorie gewählt
 * werden. Uploads (Kartenanhänge, Hintergrundbilder) hängen an der Wiki-Seite
 * „Dateiablage“ dieser Kategorie; die Seite wird beim ersten Upload angelegt.
 * Sehen kann die Dateien, wer die Wiki-Kategorie sehen darf.
 */

export const STORAGE_PAGE_TITLE = 'Dateiablage';

/** Größte Datei, die wir hochladen (ChurchTools-Limit liegt meist darüber). */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export interface WikiCategory {
  id: number;
  name: string;
  canEdit: boolean;
}

interface CtWikiCategory {
  id: number;
  name: string;
  nameTranslated?: string;
  permissions?: { canEdit?: boolean };
}

interface CtFile {
  id: number | null;
  name: string;
  fileUrl: string;
  imageUrl?: string | null;
  size?: number | null;
  type?: string;
}

let categoriesPromise: Promise<WikiCategory[]> | null = null;

/** Nach dem Anlegen einer Kategorie die Liste neu laden lassen. */
export function forgetWikiCategories(): void {
  categoriesPromise = null;
}

/** Alle Wiki-Kategorien, die der aktuelle User sehen darf. */
export function listWikiCategories(): Promise<WikiCategory[]> {
  if (!isCtReady()) return Promise.resolve([]);
  if (!categoriesPromise) {
    categoriesPromise = churchtoolsClient
      .get<CtWikiCategory[]>('/wiki/categories')
      .then(list =>
        (list ?? [])
          .map(c => ({
            id: c.id,
            name: c.nameTranslated || c.name,
            canEdit: !!c.permissions?.canEdit,
          }))
          .sort((a, b) => a.name.localeCompare(b.name, 'de'))
      )
      .catch(e => {
        categoriesPromise = null;
        throw e;
      });
  }
  return categoriesPromise;
}

interface CtWikiPage {
  guid: string;
  title: string;
}

const pageGuids = new Map<number, Promise<string>>();

/**
 * GUID der Seite „Dateiablage“ in der Kategorie; legt die Seite an, falls sie
 * fehlt. Das Wiki ordnet Dateien einer Seite über diese GUID zu — mit dem
 * Seitentitel als Kennung landen sie zwar in der Kategorie, werden aber auf
 * keiner Seite angezeigt.
 */
function storagePageGuid(categoryId: number): Promise<string> {
  let p = pageGuids.get(categoryId);
  if (!p) {
    const pagePath = `/wiki/categories/${categoryId}/pages/${encodeURIComponent(STORAGE_PAGE_TITLE)}`;
    p = churchtoolsClient
      .get<CtWikiPage>(pagePath)
      .catch(async (e: { response?: { status?: number } }) => {
        if (e?.response?.status !== 404) throw e;
        const created = await churchtoolsClient.post<CtWikiPage>(`/wiki/categories/${categoryId}/pages`, {
          title: STORAGE_PAGE_TITLE,
          isMarkdown: true,
          text:
            'Diese Seite sammelt Dateien und Bilder, die in **Boards** an Karten angehängt ' +
            'oder als Board-Hintergrund hochgeladen wurden. Bitte nicht löschen — ' +
            'sonst fehlen die Dateien in den Karten.',
        });
        return created?.guid ? created : churchtoolsClient.get<CtWikiPage>(pagePath);
      })
      .then(page => {
        if (!page?.guid) throw new Error('Wiki-Seite „Dateiablage“ hat keine GUID.');
        return page.guid;
      })
      .catch(e => {
        pageGuids.delete(categoryId);
        throw e;
      });
    pageGuids.set(categoryId, p);
  }
  return p;
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|svg|heic|bmp)$/i;

export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || IMAGE_EXT.test(file.name);
}

/**
 * Lädt Dateien in die Dateiablage der Kategorie hoch und gibt sie als
 * Kartenanhänge zurück (ohne sie einer Karte zuzuordnen).
 */
export async function uploadToWiki(
  categoryId: number,
  files: File[],
  authorName?: string
): Promise<CardAttachment[]> {
  if (!isCtReady()) throw new Error('ChurchTools ist nicht verbunden.');
  const tooBig = files.find(f => f.size > MAX_UPLOAD_BYTES);
  if (tooBig) throw new Error(`„${tooBig.name}“ ist größer als ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`);

  const pageGuid = await storagePageGuid(categoryId);

  const form = new FormData();
  for (const f of files) form.append('files[]', f, f.name);
  const uploaded = await churchtoolsClient.post<CtFile[]>(
    `/files/wiki_${categoryId}/${encodeURIComponent(pageGuid)}`,
    form,
    { timeout: 5 * 60 * 1000 }
  );

  const now = new Date().toISOString();
  return (uploaded ?? []).map((u, i) => {
    const source = files[i];
    const isImage = source ? isImageFile(source) : IMAGE_EXT.test(u.name);
    return {
      id: crypto.randomUUID(),
      fileId: u.id ?? null,
      name: u.name || source?.name || 'Datei',
      url: u.fileUrl,
      imageUrl: isImage ? u.imageUrl || u.fileUrl : null,
      size: u.size ?? source?.size ?? null,
      isImage,
      createdAt: now,
      authorName,
    };
  });
}

export interface WikiImage {
  id: number | null;
  name: string;
  /** Original in voller Größe. */
  url: string;
  /** Verkleinertes Vorschaubild (fällt auf das Original zurück). */
  thumbUrl: string;
}

/**
 * Bilder in der Dateiablage der Kategorie, neueste zuerst. Fehlt die Seite
 * „Dateiablage“ noch, gibt es eine leere Liste (die Seite wird hier nicht angelegt).
 */
export async function listWikiImages(categoryId: number): Promise<WikiImage[]> {
  if (!isCtReady()) return [];
  const pagePath = `/wiki/categories/${categoryId}/pages/${encodeURIComponent(STORAGE_PAGE_TITLE)}`;
  let guid: string;
  try {
    const page = await churchtoolsClient.get<CtWikiPage>(pagePath);
    if (!page?.guid) return [];
    guid = page.guid;
  } catch (e) {
    if ((e as { response?: { status?: number } })?.response?.status === 404) return [];
    throw e;
  }
  const files = await churchtoolsClient.get<CtFile[]>(`/files/wiki_${categoryId}/${encodeURIComponent(guid)}`);
  return (files ?? [])
    .filter(f => f.fileUrl && (IMAGE_EXT.test(f.name) || f.type?.startsWith('image/')))
    .sort((a, b) => (b.id ?? 0) - (a.id ?? 0))
    .map(f => ({ id: f.id, name: f.name, url: f.fileUrl, thumbUrl: f.imageUrl || f.fileUrl }));
}

/** Löscht eine hochgeladene Datei aus dem Wiki. Fehler werden nur geloggt. */
export async function deleteWikiFile(fileId: number | null): Promise<void> {
  if (!fileId || !isCtReady()) return;
  try {
    await churchtoolsClient.deleteApi(`/files/${fileId}`);
  } catch (e) {
    console.warn('[boards] Datei konnte nicht aus dem Wiki gelöscht werden', e);
  }
}

/** Fehlermeldung aus einer ChurchTools-Antwort für den Nutzer aufbereiten. */
export function uploadErrorMessage(e: unknown): string {
  const err = e as { response?: { status?: number; data?: { translatedMessage?: string; message?: string } }; message?: string };
  const status = err?.response?.status;
  if (status === 403) return 'Keine Berechtigung, in dieser Wiki-Kategorie Dateien abzulegen.';
  if (status === 413) return 'Die Datei ist zu groß für ChurchTools.';
  return err?.response?.data?.translatedMessage || err?.response?.data?.message || err?.message || 'Hochladen fehlgeschlagen.';
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}
