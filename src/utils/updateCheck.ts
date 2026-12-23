/*
 * Prüft bei GitHub, ob es eine neuere Version der Extension gibt. Läuft nur für
 * Admins (siehe useUpdateCheck.ts) und höchstens einmal am Tag je Browser.
 * Ist GitHub nicht erreichbar, erscheint einfach kein Hinweis.
 */

const REPO = 'jmrauen/boards';
const LATEST_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
const REPO_URL = `https://github.com/${REPO}/`;
const CACHE_KEY = 'boards-update-check';
const DISMISSED_KEY = 'boards-update-dismissed';
const DAY = 24 * 60 * 60 * 1000;
const TIMEOUT = 10_000;

export interface Release {
  /** Ohne „v“, z. B. `0.12.0` */
  version: string;
  /** Release-Seite mit den Neuerungen */
  url: string;
  /** Direkter Download des ZIPs; null, wenn am Release keins hängt */
  zipUrl: string | null;
}

interface Cache {
  checkedAt: number;
  release: Release | null;
}

function parseVersion(version: string): number[] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  return m ? m.slice(1).map(Number) : null;
}

/** Ist `candidate` neuer als `current`? Unlesbare Versionen gelten nie als neuer. */
export function isNewer(candidate: string, current: string): boolean {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a || !b) return false;
  const i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && a[i] > b[i];
}

const repoLink = (url: unknown): string | null =>
  typeof url === 'string' && url.startsWith(REPO_URL) ? url : null;

/** Antwort der GitHub-API lesen; null, wenn sie nicht wie erwartet aussieht. */
export function parseRelease(raw: unknown): Release | null {
  if (!raw || typeof raw !== 'object') return null;
  const { tag_name, html_url, assets } = raw as Record<string, unknown>;
  const url = repoLink(html_url);
  if (typeof tag_name !== 'string' || !parseVersion(tag_name) || !url) return null;
  const zip = Array.isArray(assets)
    ? (assets as { name?: unknown; browser_download_url?: unknown }[]).find(
        a => typeof a?.name === 'string' && a.name.endsWith('.zip')
      )
    : undefined;
  return { version: tag_name.trim().replace(/^v/, ''), url, zipUrl: repoLink(zip?.browser_download_url) };
}

function readCache(): Cache | null {
  try {
    const cache = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as Cache | null;
    return cache && typeof cache.checkedAt === 'number' ? cache : null;
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* privater Modus */
  }
}

async function latestRelease(): Promise<Release | null> {
  const cache = readCache();
  const age = cache ? Date.now() - cache.checkedAt : Infinity;
  if (cache && age >= 0 && age < DAY) return cache.release;
  let release = cache?.release ?? null;
  try {
    const res = await fetch(LATEST_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (res.ok) release = parseRelease(await res.json()) ?? release;
  } catch {
    /* offline oder blockiert: morgen wieder versuchen */
  }
  write(CACHE_KEY, JSON.stringify({ checkedAt: Date.now(), release } satisfies Cache));
  return release;
}

/** Neuere Version als `current`, sofern es eine gibt und sie nicht ausgeblendet wurde. */
export async function findUpdate(current: string): Promise<Release | null> {
  const release = await latestRelease();
  if (!release || !isNewer(release.version, current)) return null;
  try {
    if (localStorage.getItem(DISMISSED_KEY) === release.version) return null;
  } catch {
    /* privater Modus */
  }
  return release;
}

/** Hinweis auf diese Version nicht mehr zeigen; die nächste meldet sich wieder. */
export function dismissUpdate(version: string): void {
  write(DISMISSED_KEY, version);
}
