import type { AppState, Assignee, Board, Card, CardActivity, CardComment, Checklist, Label, List } from '../types';
import type { CtUser } from '../utils/ct';

/*
 * Beispieldaten für den Demo-Modus (nur Dev-Server, Aufruf mit `?demo`).
 * Damit entstehen die Screenshots im README. Alle Personen sind erfunden.
 * Fälligkeiten liegen relativ zu heute, damit die Farben stimmen.
 */

const person = (id: number, firstName: string, lastName: string): Assignee => ({
  id,
  firstName,
  lastName,
  imageUrl: null,
});

const ANNA = person(1, 'Anna', 'Becker');
const JONAS = person(2, 'Jonas', 'Weber');
const MIRIAM = person(3, 'Miriam', 'Schulz');
const DAVID = person(4, 'David', 'Klein');
const LEA = person(5, 'Lea', 'Hoffmann');
const TOBIAS = person(6, 'Tobias', 'Wagner');

export const DEMO_USER: CtUser = { id: ANNA.id, firstName: ANNA.firstName, lastName: ANNA.lastName };

const name = (p: Assignee) => `${p.firstName} ${p.lastName}`;

/** Feste UUIDs, damit Links (#/…/karte/c0000003) stabil bleiben. */
const uid = (kind: string, n: number) => `${kind}${String(n).padStart(7, '0')}-0000-4000-8000-000000000000`;

function day(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const pad = (v: number) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function at(offsetDays: number, hour: number, minute = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

let counter = 0;
const next = (kind: string) => uid(kind, ++counter);

interface CardSpec {
  title: string;
  description?: string;
  labels?: string[];
  due?: number;
  assignees?: Assignee[];
  checklists?: { title: string; items: [string, boolean, Assignee?][] }[];
  comments?: { author: Assignee; body: string; daysAgo: number; mentions?: Assignee[] }[];
  completed?: boolean;
  createdDaysAgo?: number;
}

interface ListSpec {
  title: string;
  helpText?: string;
  cards: CardSpec[];
}

interface BoardSpec {
  title: string;
  background: string;
  starred?: boolean;
  groupName?: string;
  backgroundImage?: string;
  backgroundPosition?: string;
  labels: Label[];
  lists: ListSpec[];
  /** Index der Liste, in die abgehakte Karten wandern. */
  completedList?: number;
}

function buildCard(spec: CardSpec, labels: Label[]): Card {
  const id = next('c');
  const created = spec.createdDaysAgo ?? 14;
  const checklists: Checklist[] = (spec.checklists ?? []).map(cl => ({
    id: next('d'),
    title: cl.title,
    items: cl.items.map(([text, completed, assignee]) => ({
      id: next('e'),
      text,
      completed,
      assignee: assignee ?? null,
    })),
  }));
  const comments: CardComment[] = (spec.comments ?? []).map(c => ({
    id: next('f'),
    authorName: name(c.author),
    authorId: c.author.id,
    authorImageUrl: null,
    body: c.body,
    createdAt: at(-c.daysAgo, 9 + (c.daysAgo % 8), 15),
    mentions: c.mentions ?? [],
  }));
  const activity: CardActivity[] = [
    {
      id: next('9'),
      kind: 'created',
      actorName: name(ANNA),
      actorId: ANNA.id,
      actorImageUrl: null,
      message: 'hat die Karte erstellt',
      createdAt: at(-created, 10),
    },
  ];
  return {
    id,
    title: spec.title,
    description: spec.description ?? '',
    labelIds: (spec.labels ?? []).map(n => labels.find(l => l.name === n)!.id),
    checklists,
    dueDate: spec.due === undefined ? null : day(spec.due),
    assignees: spec.assignees ?? [],
    archived: false,
    completed: spec.completed ?? false,
    createdAt: at(-created, 10),
    comments,
    activity,
    attachments: [],
  };
}

function addBoard(state: AppState, spec: BoardSpec, createdDaysAgo: number): void {
  const boardId = next('b');
  const listOrder: string[] = [];
  for (const ls of spec.lists) {
    const list: List = { id: next('a'), title: ls.title, cardIds: [], archived: false, helpText: ls.helpText };
    for (const cs of ls.cards) {
      const card = buildCard(cs, spec.labels);
      state.cards[card.id] = card;
      list.cardIds.push(card.id);
    }
    state.lists[list.id] = list;
    listOrder.push(list.id);
  }
  const board: Board = {
    id: boardId,
    title: spec.title,
    background: spec.background,
    listOrder,
    starred: spec.starred ?? false,
    createdAt: at(-createdDaysAgo, 9),
    labels: spec.labels,
    backgroundImage: spec.backgroundImage ?? null,
    backgroundPosition: spec.backgroundPosition ?? null,
    completedListId: spec.completedList === undefined ? null : listOrder[spec.completedList],
    wikiCategoryId: null,
    groupId: spec.groupName ? 100 + counter : null,
    groupName: spec.groupName ?? null,
    showCardCovers: true,
    checklistTemplates: [],
  };
  state.boards[boardId] = board;
}

const label = (id: string, labelName: string, color: string): Label => ({ id, name: labelName, color });

export function buildDemoState(): AppState {
  counter = 0;
  const state: AppState = { boards: {}, lists: {}, cards: {} };

  addBoard(
    state,
    {
      title: 'Gottesdienst-Planung',
      background: '#0079bf',
      starred: true,
      groupName: 'Gottesdienst-Team',
      labels: [
        label('gd1', 'Musik', '#61bd4f'),
        label('gd2', 'Technik', '#0079bf'),
        label('gd3', 'Kinder', '#ff9f1a'),
        label('gd4', 'Moderation', '#c377e0'),
        label('gd5', 'Dringend', '#eb5a46'),
      ],
      completedList: 3,
      lists: [
        {
          title: 'Ideen',
          helpText: 'Alles, was irgendwann mal dran sein könnte',
          cards: [
            { title: 'Lobpreisabend im Frühjahr', labels: ['Musik'], createdDaysAgo: 30 },
            { title: 'Familiengottesdienst zu Erntedank', labels: ['Kinder'] },
            { title: 'Interview-Reihe „Wie ich zum Glauben kam“', labels: ['Moderation'] },
          ],
        },
        {
          title: 'In Vorbereitung',
          cards: [
            {
              title: 'Weihnachtsgottesdienst',
              description:
                'Gottesdienst an **Heiligabend um 16 Uhr** mit Krippenspiel der Kinderkirche.\n\n' +
                'Ablauf steht im Wiki, Liedblatt kommt von Jonas. Bitte alle Absprachen hier in den Kommentaren festhalten.',
              labels: ['Musik', 'Kinder', 'Dringend'],
              due: 6,
              assignees: [ANNA, JONAS, MIRIAM],
              checklists: [
                {
                  title: 'Vorbereitung',
                  items: [
                    ['Ablauf mit Pastor abstimmen', true, ANNA],
                    ['Liedauswahl festlegen', true, JONAS],
                    ['Krippenspiel proben', false, MIRIAM],
                    ['Liedblatt drucken (150 Stück)', false, ANNA],
                    ['Kerzen und Deko besorgen', false, LEA],
                  ],
                },
                {
                  title: 'Technik',
                  items: [
                    ['Funkmikros für das Krippenspiel', false, DAVID],
                    ['Folien vorbereiten', false],
                  ],
                },
              ],
              comments: [
                {
                  author: JONAS,
                  body: 'Liedauswahl ist fertig: „O du fröhliche“, „Stille Nacht“ und zwei neue Lieder vom Chor.',
                  daysAgo: 2,
                },
                {
                  author: MIRIAM,
                  body: '@Anna Becker die Kinder proben am Samstag um 10 Uhr. Kannst du die Schlüssel organisieren?',
                  daysAgo: 1,
                  mentions: [ANNA],
                },
              ],
            },
            {
              title: 'Predigtreihe Januar: Psalmen',
              labels: ['Moderation'],
              due: 21,
              assignees: [TOBIAS],
              checklists: [
                {
                  title: 'Themen',
                  items: [
                    ['Psalm 23', true],
                    ['Psalm 46', false],
                    ['Psalm 103', false],
                    ['Psalm 139', false],
                  ],
                },
              ],
            },
            { title: 'Neue Mitarbeiter für die Technik einarbeiten', labels: ['Technik'], assignees: [DAVID], due: 14 },
          ],
        },
        {
          title: 'Diese Woche',
          helpText: 'Gottesdienst am kommenden Sonntag',
          cards: [
            {
              title: 'Moderation Sonntag',
              labels: ['Moderation'],
              due: 4,
              assignees: [ANNA],
              checklists: [{ title: 'Ansagen', items: [['Termine sammeln', true], ['Ansagen-Folie', false, ANNA]] }],
            },
            { title: 'Beamer im Saal flackert', labels: ['Technik', 'Dringend'], due: 0, assignees: [DAVID] },
            { title: 'Bandprobe Freitag', labels: ['Musik'], due: 1, assignees: [JONAS, LEA] },
            {
              title: 'Kinderkirche: Material für Bastelaktion',
              labels: ['Kinder'],
              due: 3,
              assignees: [MIRIAM],
              comments: [{ author: MIRIAM, body: 'Bastelbögen sind bestellt.', daysAgo: 3 }],
            },
          ],
        },
        {
          title: 'Erledigt',
          cards: [
            { title: 'Erntedank-Gottesdienst', labels: ['Kinder'], completed: true, assignees: [MIRIAM] },
            { title: 'Neue Lautsprecher installiert', labels: ['Technik'], completed: true, assignees: [DAVID] },
          ],
        },
      ],
    },
    60
  );

  addBoard(
    state,
    {
      title: 'Sommerfest 2027',
      background: '#519839',
      starred: true,
      groupName: 'Festausschuss',
      labels: [
        label('sf1', 'Essen', '#ff9f1a'),
        label('sf2', 'Programm', '#00c2e0'),
        label('sf3', 'Einkauf', '#f2d600'),
        label('sf4', 'Offen', '#b3bac5'),
      ],
      lists: [
        {
          title: 'Aufgaben',
          cards: [
            { title: 'Hüpfburg reservieren', labels: ['Programm'], due: 40, assignees: [ANNA] },
            { title: 'Grillmeister finden', labels: ['Essen', 'Offen'] },
            {
              title: 'Einkaufsliste',
              labels: ['Einkauf'],
              assignees: [LEA],
              checklists: [
                {
                  title: 'Einkauf',
                  items: [
                    ['Würstchen', false],
                    ['Brötchen', false],
                    ['Getränke', false, ANNA],
                    ['Pappteller', true],
                  ],
                },
              ],
            },
          ],
        },
        {
          title: 'In Arbeit',
          cards: [{ title: 'Plakat gestalten', labels: ['Programm'], due: 25, assignees: [TOBIAS] }],
        },
        { title: 'Fertig', cards: [{ title: 'Termin festlegen', completed: true }] },
      ],
    },
    20
  );

  addBoard(
    state,
    {
      title: 'Gemeindeausflug Hamburg',
      background: '#1d4f91',
      starred: true,
      // Speicherstadt mit Wasserschloss, Foto: Claudio Testa, CC0 (Wikimedia Commons)
      backgroundImage:
        'https://upload.wikimedia.org/wikipedia/commons/thumb/9/92/Hafen_City_%28Unsplash%29.jpg/1920px-Hafen_City_%28Unsplash%29.jpg',
      backgroundPosition: '50% 60%',
      labels: [
        label('hh1', 'Programm', '#00c2e0'),
        label('hh2', 'Anreise', '#0079bf'),
        label('hh3', 'Essen', '#ff9f1a'),
        label('hh4', 'Kosten', '#61bd4f'),
      ],
      completedList: 3,
      lists: [
        {
          title: 'Ideen',
          cards: [
            { title: 'Hafenrundfahrt ab Landungsbrücken', labels: ['Programm'] },
            { title: 'Führung durch die Speicherstadt', labels: ['Programm'], assignees: [TOBIAS] },
            { title: 'Plaza der Elbphilharmonie', labels: ['Programm'] },
          ],
        },
        {
          title: 'Organisation',
          cards: [
            {
              title: 'Gruppenticket HVV',
              labels: ['Anreise', 'Kosten'],
              due: 12,
              assignees: [ANNA],
              checklists: [
                {
                  title: 'Anmeldungen',
                  items: [
                    ['Liste im Gottesdienst auslegen', true, ANNA],
                    ['Teilnehmerzahl melden', false, ANNA],
                    ['Tickets kaufen', false, DAVID],
                  ],
                },
              ],
            },
            { title: 'Mittagessen im Portugiesenviertel reservieren', labels: ['Essen'], due: 9, assignees: [LEA] },
          ],
        },
        {
          title: 'Am Tag selbst',
          cards: [
            { title: 'Treffpunkt: Bahnhof Harburg, 9:30 Uhr', labels: ['Anreise'], due: 19 },
            { title: 'Andacht am Michel', labels: ['Programm'], due: 19, assignees: [JONAS] },
          ],
        },
        { title: 'Erledigt', cards: [{ title: 'Termin abstimmen', completed: true, assignees: [ANNA] }] },
      ],
    },
    5
  );

  addBoard(
    state,
    {
      title: 'Renovierung Gemeindehaus',
      background: '#d29034',
      groupName: 'Hausmeister-Team',
      labels: [label('rn1', 'Handwerker', '#eb5a46'), label('rn2', 'Eigenleistung', '#61bd4f')],
      lists: [
        {
          title: 'Anstehend',
          cards: [
            { title: 'Angebote Malerarbeiten einholen', labels: ['Handwerker'], due: -2, assignees: [ANNA] },
            { title: 'Arbeitseinsatz Jugendraum', labels: ['Eigenleistung'], due: 10, assignees: [DAVID, JONAS] },
          ],
        },
        { title: 'Läuft', cards: [{ title: 'Neue Küchenzeile', labels: ['Handwerker'], assignees: [TOBIAS] }] },
        { title: 'Abgeschlossen', cards: [] },
      ],
    },
    45
  );

  addBoard(
    state,
    {
      title: 'Jugendfreizeit',
      background: '#89609e',
      labels: [label('jf1', 'Anmeldung', '#0079bf'), label('jf2', 'Programm', '#ff78cb')],
      lists: [
        { title: 'To do', cards: [{ title: 'Unterkunft buchen', labels: ['Anmeldung'], due: 30, assignees: [LEA] }] },
        { title: 'Erledigt', cards: [] },
      ],
    },
    10
  );

  addBoard(
    state,
    {
      title: 'Kinderkirche',
      background: '#cd5a91',
      groupName: 'Kinderkirche',
      labels: [label('kk1', 'Material', '#f2d600')],
      lists: [{ title: 'Themen', cards: [{ title: 'Adventsbasteln', labels: ['Material'], assignees: [MIRIAM] }] }],
    },
    90
  );

  return state;
}
