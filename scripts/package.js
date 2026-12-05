#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const distDir = resolve(root, 'dist');
const releasesDir = resolve(root, 'releases');

if (!existsSync(distDir)) {
  console.error("dist directory not found. Run 'npm run build' first.");
  process.exit(1);
}

const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const name = pkg.name;
const version = pkg.version;

let hash = '';
try {
  hash = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim();
} catch {
  hash = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

if (!existsSync(releasesDir)) mkdirSync(releasesDir);

const zipName = `${name}-v${version}-${hash}.zip`;
const zipPath = resolve(releasesDir, zipName);
// zip ergänzt ein vorhandenes Archiv, statt es zu ersetzen: vorher löschen.
rmSync(zipPath, { force: true });

// Use system zip — exclude .map and .DS_Store, store contents of dist directly.
execSync(
  `cd "${distDir}" && zip -r "${zipPath}" . -x "*.map" "*.DS_Store"`,
  { stdio: 'inherit' }
);

const size = (statSync(zipPath).size / 1024).toFixed(1);

console.log('');
console.log(`✅ Package erstellt: releases/${zipName} (${size} KB)`);
console.log('');
console.log('Nächste Schritte:');
console.log('  1. ChurchTools öffnen → Admin → Apps → Eigene Apps');
console.log(`  2. ZIP hochladen und mit dem Schlüssel "${process.env.VITE_KEY ?? 'boards'}" registrieren`);
console.log('');
