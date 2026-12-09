import { churchtoolsClient } from '@churchtools/churchtools-client';

declare const window: Window &
  typeof globalThis & {
    settings?: {
      base_url?: string;
    };
  };

export const KEY = (import.meta.env.VITE_KEY as string) || 'boards';

export interface CtUser {
  id: number;
  firstName: string;
  lastName: string;
  email?: string;
  imageUrl?: string | null;
}

/** Link auf das Personenprofil in ChurchTools. */
export function personProfileUrl(personId: number): string {
  const base = (
    window.settings?.base_url?.trim() ||
    (import.meta.env.DEV
      ? (import.meta.env.VITE_BASE_URL as string | undefined)?.trim()
      : undefined) ||
    window.location.origin
  ).replace(/\/$/, '');
  return `${base}/?q=churchdb#PersonView/searchEntry:%23${personId}/`;
}

let initPromise: Promise<CtUser> | null = null;
let ctReady = false;

/** Whether the ChurchTools client was successfully configured. */
export function isCtReady(): boolean {
  return ctReady;
}

/**
 * Initialise the ChurchTools client.
 *
 * Three modes:
 *   1. Inside ChurchTools (production): `window.settings.base_url` is set,
 *      the user is already authenticated via cookie.
 *   2. Local dev with .env: VITE_BASE_URL points to the instance, the Vite
 *      proxy forwards `/api` so cookies stay first-party.
 *   3. Neither: bail out with an error so the App falls back to local-only mode
 *      — *do not* let the client run discovery against find.church.tools.
 */
/**
 * Dev-only login with the credentials from .env. Everything that reads
 * VITE_BASE_URL/VITE_USERNAME/VITE_PASSWORD lives here and is only called
 * behind `import.meta.env.DEV`, so Vite drops it (and the values) from
 * production builds.
 */
async function devLogin(): Promise<boolean> {
  const devBaseUrl = (import.meta.env.VITE_BASE_URL as string | undefined)?.trim();
  if (!devBaseUrl || devBaseUrl === 'https://xyz.church.tools') return false;
  // Use the Vite proxy so cookies are first-party. The client itself prefixes
  // `/api` to all routes, so the base URL is just the empty origin.
  churchtoolsClient.setBaseUrl('');
  const username = (import.meta.env.VITE_USERNAME as string | undefined)?.trim();
  const password = (import.meta.env.VITE_PASSWORD as string | undefined)?.trim();
  if (username && password) {
    try {
      await churchtoolsClient.post('/login', { username, password });
    } catch {
      // ignore — surface via /whoami below
    }
  }
  return true;
}

export function initChurchTools(): Promise<CtUser> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    // Demo-Modus für Screenshots: nur im Dev-Server, Aufruf mit `?demo`.
    // Legt Beispieldaten in den localStorage und bleibt ohne ChurchTools.
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('demo')) {
      const { buildDemoState, DEMO_USER } = await import('../demo/demoData');
      localStorage.setItem('boards-state', JSON.stringify(buildDemoState()));
      return DEMO_USER;
    }

    const ctBaseFromHost = window.settings?.base_url?.trim();

    if (ctBaseFromHost) {
      // Hosted inside ChurchTools — straight call against the absolute URL.
      churchtoolsClient.setBaseUrl(ctBaseFromHost);
    } else if (import.meta.env.DEV && (await devLogin())) {
      // Dev with .env — logged in via the Vite proxy.
    } else {
      throw new Error(
        'Keine ChurchTools-Konfiguration gefunden (kein window.settings, keine gültige .env).'
      );
    }

    const user = await churchtoolsClient.get<CtUser>('/whoami');
    ctReady = true;
    return user;
  })();

  return initPromise;
}

export { churchtoolsClient };
