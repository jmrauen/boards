import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { dismissUpdate, findUpdate, isNewer, parseRelease } from '../src/utils/updateCheck.ts';

const stored = new Map<string, string>();
globalThis.localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
} as Storage;

const BASE = 'https://github.com/jmrauen/boards/releases';
const github = (version: string) => ({
  tag_name: `v${version}`,
  html_url: `${BASE}/tag/v${version}`,
  assets: [{ name: 'boards.zip', browser_download_url: `${BASE}/download/v${version}/boards.zip` }],
});

let calls = 0;
let respond: () => Response;
globalThis.fetch = async () => {
  calls++;
  return respond();
};

beforeEach(() => {
  stored.clear();
  calls = 0;
  respond = () => Response.json(github('0.12.0'));
});

test('Versionen werden als Zahlen verglichen', () => {
  assert.equal(isNewer('0.10.0', '0.9.9'), true);
  assert.equal(isNewer('v1.0.0', '0.99.0'), true);
  assert.equal(isNewer('0.11.0', '0.11.0'), false);
  assert.equal(isNewer('0.11.9', '0.12.0'), false);
  assert.equal(isNewer('nightly', '0.11.0'), false);
});

test('Links außerhalb des Repos werden verworfen', () => {
  assert.equal(parseRelease({ ...github('0.12.0'), html_url: 'javascript:alert(1)' }), null);
  const foreign = { ...github('0.12.0'), assets: [{ name: 'x.zip', browser_download_url: 'https://example.com/x.zip' }] };
  assert.equal(parseRelease(foreign)?.zipUrl, null);
});

test('neue Version mit ZIP-Link, nur eine Abfrage am Tag', async () => {
  const update = await findUpdate('0.11.0');
  assert.equal(update?.version, '0.12.0');
  assert.equal(update?.zipUrl, `${BASE}/download/v0.12.0/boards.zip`);
  await findUpdate('0.11.0');
  assert.equal(calls, 1);
  // Nach dem Update verschwindet der Hinweis auch ohne neue Abfrage
  assert.equal(await findUpdate('0.12.0'), null);
  assert.equal(calls, 1);
});

test('nach einem Tag wird neu gefragt', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  await findUpdate('0.11.0');
  t.mock.timers.tick(24 * 60 * 60 * 1000);
  await findUpdate('0.11.0');
  assert.equal(calls, 2);
});

test('ausgeblendet gilt nur für diese Version', async () => {
  dismissUpdate('0.12.0');
  assert.equal(await findUpdate('0.11.0'), null);
  stored.delete('boards-update-check');
  respond = () => Response.json(github('0.13.0'));
  assert.equal((await findUpdate('0.11.0'))?.version, '0.13.0');
});

test('GitHub blockiert oder am Limit: kein Hinweis, kein Fehler', async () => {
  respond = () => {
    throw new TypeError('Failed to fetch');
  };
  assert.equal(await findUpdate('0.11.0'), null);
  stored.clear();
  respond = () => new Response('rate limit', { status: 403 });
  assert.equal(await findUpdate('0.11.0'), null);
});
