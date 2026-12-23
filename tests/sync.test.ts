import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { beforeEach, test } from 'node:test';
import type { AppState, Board, Card, List } from '../src/types/index.ts';
import { server } from './fakeChurchTools.ts';

// Quellcode importiert ohne Dateiendung; ct.ts wird durch die Attrappe ersetzt.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === './ct') return next(new URL('./fakeChurchTools.ts', import.meta.url).href, context);
    if (specifier === '../types') return next('../types/index.ts', context);
    if (/^\.\.?\/[^.]+$/.test(specifier)) return next(`${specifier}.ts`, context);
    return next(specifier, context);
  },
});
const stored = new Map<string, string>();
globalThis.localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
} as Storage;

type KvStore = typeof import('../src/utils/kvStore.ts');
let clientCount = 0;

/** Ein Browser-Tab: eigene kvStore-Instanz, State wie in useAppState. */
async function openTab() {
  const kv = (await import(`../src/utils/kvStore.ts?tab=${++clientCount}`)) as KvStore;
  let state = (await kv.loadRemote())!;
  const tab = {
    get state() {
      return state;
    },
    kv,
    /** Ändern, ohne zu speichern. */
    edit(change: (s: AppState) => void) {
      state = structuredClone(state);
      change(state);
    },
    async save() {
      // Wie der Effekt im Hook: jedes Update löst erneut eine Speicherung aus.
      for (let i = 0; i < 5; i++) {
        const update = await kv.saveRemote(state);
        if (!update) return;
        state = update(state);
      }
      assert.fail('Speichern kommt nicht zur Ruhe');
    },
    async change(change: (s: AppState) => void) {
      tab.edit(change);
      await tab.save();
    },
    async poll() {
      const update = await kv.pollRemote();
      if (update) state = update(state);
      await tab.save();
    },
  };
  return tab;
}

const card = (id: string, over: Partial<Card> = {}): Card => ({
  id, title: id, description: '', labelIds: [], checklists: [], dueDate: null, assignees: [],
  archived: false, createdAt: '2026-01-01T00:00:00Z', comments: [], activity: [], ...over,
});
const list = (id: string, cardIds: string[]): List => ({ id, title: id, cardIds, archived: false });
const board = (id: string, listOrder: string[]): Board => ({
  id, title: id, background: '#000', listOrder, starred: false, createdAt: '2026-01-01T00:00:00Z',
  labels: [{ id: `${id}-l1`, name: 'Eins', color: 'red' }, { id: `${id}-l2`, name: 'Zwei', color: 'blue' }],
});
const comment = (id: string, createdAt: string) => ({ id, authorName: 'X', body: id, createdAt });

/** Zwei Tabs mit demselben Ausgangsstand. */
async function twoTabs() {
  const setup = await openTab();
  await setup.change(s => {
    s.boards = { b1: board('b1', ['todo', 'done']), b2: board('b2', ['other']) };
    s.lists = { todo: list('todo', ['c1', 'c2', 'c3']), done: list('done', []), other: list('other', []) };
    s.cards = {
      c1: card('c1', { checklists: [{ id: 'cl1', title: 'A', items: [{ id: 'i1', text: '1', completed: false }, { id: 'i2', text: '2', completed: false }] }, { id: 'cl2', title: 'B', items: [] }] }),
      c2: card('c2'),
      c3: card('c3'),
    };
  });
  const tabs = [await openTab(), await openTab()] as const;
  server.writes = [];
  return tabs;
}

/** Beide Tabs und ein frisch geladener müssen am Ende dasselbe zeigen. */
async function settled(a: Awaited<ReturnType<typeof openTab>>, b: typeof a): Promise<AppState> {
  for (const tab of [a, b, a, b]) await tab.poll();
  server.writes = [];
  for (const tab of [a, b]) await tab.poll();
  assert.deepEqual(server.writes, [], 'im Ruhezustand wird nichts geschrieben');
  const fresh = await openTab();
  const { snapshot } = await import('../src/utils/normalize.ts');
  assert.deepEqual(snapshot(a.state), snapshot(fresh.state));
  assert.deepEqual(snapshot(b.state), snapshot(fresh.state));
  return snapshot(fresh.state);
}

beforeEach(() => server.reset());

test('Laden allein schreibt nichts', async () => {
  const [a] = await twoTabs();
  await a.save();
  assert.deepEqual(server.writes, []);
});

test('verschiedene Felder derselben Karte bleiben beide erhalten', async () => {
  const [a, b] = await twoTabs();
  await a.change(s => void (s.cards.c1.dueDate = '2026-12-24'));
  await b.change(s => void (s.cards.c1.title = 'Neu'));
  assert.equal(b.state.cards.c1.dueDate, '2026-12-24', 'fremde Änderung ist sofort sichtbar');
  const s = await settled(a, b);
  assert.equal(s.cards.c1.title, 'Neu');
  assert.equal(s.cards.c1.dueDate, '2026-12-24');
});

test('gleiches Feld: der zuletzt Speichernde gewinnt', async () => {
  const [a, b] = await twoTabs();
  await a.change(s => void (s.cards.c1.title = 'A'));
  await b.change(s => void (s.cards.c1.title = 'B'));
  assert.equal((await settled(a, b)).cards.c1.title, 'B');
});

test('Kommentare, Labels und Personen beider bleiben, Kommentare nach Zeit sortiert', async () => {
  const [a, b] = await twoTabs();
  const person = (id: number) => ({ id, firstName: 'P', lastName: String(id), imageUrl: null });
  await a.change(s => {
    s.cards.c1.comments = [comment('spät', '2026-01-02T12:00:00Z')];
    s.cards.c1.labelIds = ['b1-l1'];
    s.cards.c1.assignees = [person(1)];
  });
  await b.change(s => {
    s.cards.c1.comments = [comment('früh', '2026-01-02T11:00:00Z')];
    s.cards.c1.labelIds = ['b1-l2'];
    s.cards.c1.assignees = [person(2)];
  });
  const { c1 } = (await settled(a, b)).cards;
  assert.deepEqual(c1.comments!.map(c => c.id), ['früh', 'spät']);
  assert.deepEqual([...c1.labelIds].sort(), ['b1-l1', 'b1-l2']);
  assert.deepEqual(c1.assignees.map(p => p.id).sort(), [1, 2]);
});

test('Checklisten: abhaken und in andere Checkliste verschieben verdoppelt nichts', async () => {
  const [a, b] = await twoTabs();
  await a.change(s => void (s.cards.c1.checklists[0].items[0].completed = true));
  await b.change(s => {
    const [cl1, cl2] = s.cards.c1.checklists;
    cl2.items.push(cl1.items.shift()!);
  });
  const { checklists } = (await settled(a, b)).cards.c1;
  assert.deepEqual(checklists.map(cl => cl.items.map(i => [i.id, i.completed])), [[['i2', false]], [['i1', true]]]);
});

test('gleichzeitig angelegte und verschobene Karten bleiben, jede genau einmal', async () => {
  const [a, b] = await twoTabs();
  await a.change(s => {
    s.lists.todo.cardIds = ['c2', 'c3', 'neuA'];
    s.lists.done.cardIds = ['c1'];
    s.cards.neuA = card('neuA');
  });
  await b.change(s => {
    s.lists.todo.cardIds = ['c1', 'c3', 'c2', 'neuB'];
    s.cards.neuB = card('neuB');
  });
  const s = await settled(a, b);
  assert.deepEqual(s.lists.done.cardIds, ['c1']);
  assert.deepEqual([...s.lists.todo.cardIds].sort(), ['c2', 'c3', 'neuA', 'neuB']);
  assert.ok(s.lists.todo.cardIds.indexOf('c3') < s.lists.todo.cardIds.indexOf('c2'));
});

test('Löschen: unberührte Karte verschwindet, bearbeitete bleibt', async () => {
  const [a, b] = await twoTabs();
  await a.change(s => void (s.lists.todo.cardIds = []));
  await b.change(s => void (s.cards.c2.description = 'wichtig'));
  const s = await settled(a, b);
  assert.deepEqual(s.lists.todo.cardIds, ['c2']);
  assert.equal(s.cards.c2.description, 'wichtig');
  assert.equal(server.categories.flatMap(c => c.values).length, 3, 'zwei Boards, eine Karte');
});

test('gelöschte Liste bleibt, wenn darin gerade eine Karte angelegt wurde', async () => {
  const [a, b] = await twoTabs();
  await a.change(s => void (s.boards.b1.listOrder = ['todo']));
  await b.change(s => {
    s.lists.done.cardIds = ['neu'];
    s.cards.neu = card('neu');
  });
  const s = await settled(a, b);
  assert.deepEqual(s.boards.b1.listOrder, ['todo', 'done']);
  assert.deepEqual(s.lists.done.cardIds, ['neu']);
});

for (const moverFirst of [true, false]) {
  test(`in anderes Board verschoben und bearbeitet (${moverFirst ? 'Verschieben' : 'Bearbeiten'} zuerst)`, async () => {
    const [a, b] = await twoTabs();
    const move = () => a.change(s => {
      s.lists.todo.cardIds = ['c2', 'c3'];
      s.lists.other.cardIds = ['c1'];
      s.cards.c1.labelIds = ['b2-l1'];
    });
    const edit = () => b.change(s => void (s.cards.c1.title = 'Neu'));
    if (moverFirst) { await move(); await edit(); } else { await edit(); await move(); }
    const s = await settled(a, b);
    assert.deepEqual(s.lists.todo.cardIds, ['c2', 'c3']);
    assert.deepEqual(s.lists.other.cardIds, ['c1']);
    assert.equal(s.cards.c1.title, 'Neu');
    assert.deepEqual(s.cards.c1.labelIds, ['b2-l1']);
  });
}

test('was während des Speicherns getippt wird, bleibt erhalten', async () => {
  const [a, b] = await twoTabs();
  await a.change(s => void (s.cards.c1.dueDate = '2026-12-24'));
  b.edit(s => void (s.cards.c1.title = 'Neu'));
  const running = b.kv.saveRemote(b.state);
  b.edit(s => void (s.cards.c1.description = 'getippt'));
  const queued = b.kv.saveRemote(b.state);
  const update = (await running) ?? (await queued);
  await queued;
  if (update) {
    const before = b.state;
    b.edit(s => void Object.assign(s, update(before)));
  }
  await b.save();
  const { c1 } = (await settled(a, b)).cards;
  assert.deepEqual([c1.title, c1.description, c1.dueDate], ['Neu', 'getippt', '2026-12-24']);
});

test('ein State ohne die letzte fremde Änderung wird nicht gespeichert', async () => {
  const [a, b] = await twoTabs();
  await a.change(s => void (s.cards.c1.title = 'A'));
  const update = await b.kv.pollRemote();
  assert.equal(await b.kv.saveRemote(b.state), null);
  assert.equal((await openTab()).state.cards.c1.title, 'A');
  b.edit(s => void Object.assign(s, update!(b.state)));
  assert.equal((await settled(a, b)).cards.c1.title, 'A');
});

test('fehlgeschlagenes Speichern wird nachgeholt und geht nicht verloren', async () => {
  const [a, b] = await twoTabs();
  server.beforeWrite = () => { throw new Error('offline'); };
  await a.change(s => void (s.cards.c1.title = 'A'));
  server.beforeWrite = null;
  await b.change(s => void (s.cards.c1.dueDate = '2026-12-24'));
  const { c1 } = (await settled(a, b)).cards;
  assert.deepEqual([c1.title, c1.dueDate], ['A', '2026-12-24']);
});

test('scheitert das Ziel-Board, verschwindet die verschobene Karte nicht', async () => {
  const [a, b] = await twoTabs();
  const target = server.categories.find(c => c.name.includes('b2'))!.id;
  server.beforeWrite = (_m, url) => { if (url.includes(`/${target}/`)) throw new Error('500'); };
  await a.change(s => {
    s.lists.todo.cardIds = ['c2', 'c3'];
    s.lists.other.cardIds = ['c1'];
  });
  assert.ok(server.categories.flatMap(c => c.values).some(v => v.value.includes('"id":"c1"')));
  server.beforeWrite = null;
  const s = await settled(a, b);
  assert.deepEqual(s.lists.other.cardIds, ['c1']);
  assert.deepEqual(s.lists.todo.cardIds, ['c2', 'c3']);
});

test('gelöschtes Board bleibt gelöscht', async () => {
  const [a, b] = await twoTabs();
  await a.change(s => {
    delete s.boards.b2;
    delete s.lists.other;
  });
  await b.change(s => void (s.cards.c1.title = 'B'));
  const s = await settled(a, b);
  assert.deepEqual(Object.keys(s.boards), ['b1']);
});

test('Abgleich nur eines Boards: Änderung kommt an, andere Boards bleiben', async () => {
  const [a, b] = await twoTabs();
  await a.change(s => void (s.cards.c1.description = 'neu'));
  const update = await b.kv.pollRemote('b1');
  b.edit(s => void Object.assign(s, update!(b.state)));
  assert.equal(b.state.cards.c1.description, 'neu');
  assert.deepEqual(Object.keys(b.state.boards).sort(), ['b1', 'b2']);
  await settled(a, b);
});

test('Abgleich nur eines Boards: verschobene Karte wird im anderen gefunden', async () => {
  const [a, b] = await twoTabs();
  await a.change(s => {
    s.lists.todo.cardIds = ['c2', 'c3'];
    s.lists.other.cardIds = ['c1'];
  });
  b.edit(s => void (s.cards.c1.title = 'Neu'));
  const update = await b.kv.pollRemote('b1');
  b.edit(s => void Object.assign(s, update!(b.state)));
  assert.deepEqual(b.state.lists.other.cardIds, ['c1']);
  await b.save();
  const s = await settled(a, b);
  assert.equal(s.cards.c1.title, 'Neu');
  assert.deepEqual([s.lists.todo.cardIds, s.lists.other.cardIds], [['c2', 'c3'], ['c1']]);
});

test('zufällige gleichzeitige Änderungen: alle Tabs einigen sich, nichts geht verloren', async () => {
  let seed = 1;
  const random = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  for (let round = 0; round < 60; round++) {
    server.reset();
    const tabs = await twoTabs();
    const added: string[] = [];
    for (let step = 0; step < 12; step++) {
      const tab = tabs[random(2)];
      const id = `r${round}s${step}`;
      tab.edit(s => {
        const lists = Object.values(s.boards).flatMap(b => b.listOrder).map(l => s.lists[l]);
        const from = lists.filter(l => l.cardIds.length);
        const source = from[random(from.length)];
        const cardId = source.cardIds[random(source.cardIds.length)];
        const action = random(4);
        if (action === 0) {
          s.cards[id] = card(id);
          lists[random(lists.length)].cardIds.push(id);
          added.push(id);
        } else if (action === 1) {
          source.cardIds = source.cardIds.filter(c => c !== cardId);
          const target = lists[random(lists.length)];
          target.cardIds.splice(random(target.cardIds.length + 1), 0, cardId);
        } else {
          s.cards[cardId].comments!.push(comment(id, `2026-01-02T12:00:${10 + step}Z`));
          added.push(id);
        }
      });
      if (random(3)) await tab.save();
      if (!random(4)) await tabs[random(2)].poll();
    }
    for (const tab of tabs) await tab.save();
    const s = await settled(...tabs);
    const placed = Object.values(s.lists).flatMap(l => l.cardIds);
    assert.equal(new Set(placed).size, placed.length, 'keine Karte doppelt');
    const present = new Set([...placed, ...placed.flatMap(c => s.cards[c].comments!.map(k => k.id))]);
    assert.deepEqual(added.filter(id => !present.has(id)), [], `Runde ${round}`);
    assert.deepEqual(['c1', 'c2', 'c3'].filter(id => !present.has(id)), []);
  }
});
