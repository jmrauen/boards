import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Declaration, Plugin as PostcssPlugin, Rule } from 'postcss';

// Die Extension läuft innerhalb der ChurchTools-Seite. Damit unser CSS
// (Reset, generische Klassen wie .header/.modal/.dropdown-menu) nicht das
// ChurchTools-Design zerschießt, wird jeder Selektor auf .boards-app begrenzt.
const SCOPE = '.boards-app';
const scopeCss = (): PostcssPlugin => ({
  postcssPlugin: 'boards-scope',
  Rule(rule: Rule) {
    // Keyframe-Schritte (from/to/50%) nicht anfassen
    const parent = rule.parent;
    if (parent?.type === 'atrule' && /keyframes$/i.test((parent as { name: string }).name)) return;
    if ((rule as Rule & { _scoped?: boolean })._scoped) return;
    (rule as Rule & { _scoped?: boolean })._scoped = true;
    rule.selectors = rule.selectors.map((sel) => {
      const s = sel.trim();
      if (s.startsWith(SCOPE)) return s;
      // html/body/:root/#root beziehen sich jetzt auf den Wrapper selbst
      if (/^(html|body|:root|#root)$/.test(s)) return SCOPE;
      const rest = s.replace(/^(html|body|:root|#root)\s+/, '');
      return `${SCOPE} ${rest}`;
    });
  },
});

// Systemschriftgröße des Handys (iOS „Textgröße“) berücksichtigen: Jede
// Schriftgröße/Zeilenhöhe in px wird mit --boards-font-scale multipliziert.
// iOS: Faktor setzt src/utils/useSystemFontScale.ts (gemessen an -apple-system-body).
// Android (Chrome/WebView): env(preferred-text-scale) liefert die System-
// Schriftgröße direkt; Desktop und ältere Browser: 1.
// So wächst nur die Schrift, das übrige Layout (Abstände, Icons) bleibt.
const scaleFonts = (): PostcssPlugin => ({
  postcssPlugin: 'boards-font-scale',
  Declaration(decl: Declaration) {
    if (decl.prop !== 'font-size' && decl.prop !== 'line-height') return;
    const m = /^(\d+(?:\.\d+)?)px$/.exec(decl.value.trim());
    if (!m) return;
    decl.value = `calc(${m[1]}px * var(--boards-font-scale, env(preferred-text-scale, 1)))`;
  },
});

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

// https://vite.dev/config/
export default ({ mode }: { mode: string }) => {
  process.env = { ...process.env, ...loadEnv(mode, process.cwd()) };

  const baseUrl = process.env.VITE_BASE_URL ?? '';
  const key = process.env.VITE_KEY ?? 'boards';

  // Only enable the proxy when a real instance is configured, not the
  // boilerplate placeholder.
  const proxyEnabled =
    !!baseUrl && baseUrl !== 'https://xyz.church.tools';

  return defineConfig({
    plugins: [react()],
    define: { __APP_VERSION__: JSON.stringify(version) },
    resolve: {
      alias: {
        // Logging-Hilfe des ChurchTools-Clients wird nie genutzt → leerer Ersatz.
        'axios-logger': fileURLToPath(new URL('./src/stubs/axios-logger.ts', import.meta.url)),
      },
    },
    css: {
      postcss: { plugins: [scopeCss(), scaleFonts()] },
    },
    base: mode === 'production' ? `/ccm/${key}/` : '/',
    server: {
      proxy: proxyEnabled
        ? {
            // The churchtools-client prefixes routes with `/api`, so we
            // forward the prefix as-is — no rewrite.
            '/api': {
              target: baseUrl,
              changeOrigin: true,
              secure: false,
            },
          }
        : undefined,
    },
  });
};
