# Boards — ChurchTools-Extension

Trello-artiges Board-Tool als ChurchTools-Extension. React + TypeScript + Vite,
gebaut auf der [extension-boilerplate](https://github.com/churchtools/extension-boilerplate)
von ChurchTools.

## Screenshots

![Board mit Hintergrundbild](docs/screenshots/board-hamburg.png)

| Startseite mit „Meine Aufgaben“ | Board |
|---|---|
| ![Startseite](docs/screenshots/startseite.png) | ![Board](docs/screenshots/board.png) |

| Karte | Mobil |
|---|---|
| ![Karte](docs/screenshots/karte.png) | <img src="docs/screenshots/mobil.png" alt="Mobile Ansicht" width="260"> |

Alle Namen und Inhalte sind erfundene Demo-Daten. Hintergrundbild Speicherstadt:
Claudio Testa, [CC0 via Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Hafen_City_(Unsplash).jpg).

## Features

- Mehrere Boards mit eigenem Hintergrund und Board-Mitgliedern
- Listen und Karten mit Drag-&-Drop (`@hello-pangea/dnd`)
- Karten mit Markdown-Beschreibung, Labels, Fälligkeitsdatum und Zuständigen
- Mehrere Checklisten pro Karte mit Fortschrittsanzeige
- Kommentare mit @-Erwähnungen und Benachrichtigungen
- Anhänge und Hintergrundbilder als Dateien im ChurchTools-Wiki (siehe unten)
- E-Mail-Benachrichtigung beim Zuweisen von Karten und Checklistenpunkten
- „Meine Aufgaben“-Übersicht und Board-Report
- Mobile Ansicht
- Persistenz über ChurchTools `customdatavalues` (KV-Store), automatischer
  Fallback auf `localStorage` für Dev/Offline

## Dateiablage über das ChurchTools-Wiki

Anhänge an Karten und eigene Hintergrundbilder speichert Boards im
ChurchTools-Wiki. Dafür in ChurchTools eine Wiki-Kategorie anlegen und sie in
den Board-Einstellungen auswählen. Beim ersten Upload legt Boards in dieser
Kategorie die Seite „Dateiablage“ an und hängt die Dateien dort an.

> **Wichtig:** Wer die Dateien sehen darf, entscheiden die Rechte der
> Wiki-Kategorie, nicht das Board. Die Berechtigung der Wiki-Kategorie sollte
> deshalb genau zu den Personen passen, die auch das Board sehen dürfen.

## E-Mail-Benachrichtigung

Beim Zuweisen einer Karte oder eines Checklistenpunkts kann Boards der Person
eine E-Mail schicken, mit Board, Liste, Karte, Fälligkeitsdatum und direktem
Link zur Karte. Versand über ChurchTools, Absender ist der angemeldete User.
Der Schalter sitzt in der Personenauswahl und gilt pro Browser.

## Setup

```bash
cp .env.example .env
# .env editieren: VITE_BASE_URL, VITE_USERNAME, VITE_PASSWORD anpassen
npm install
npm run dev
```

Die App läuft dann auf http://localhost:5173 und proxyt API-Calls über
`/api → $VITE_BASE_URL` (für Safari-First-Party-Cookies).

> **Wichtig:** In ChurchTools unter **System → Integrationen → API → CORS**
> die URL `http://localhost:5173` freischalten.

### Demo-Modus

`http://localhost:5173/?demo` startet die App ohne ChurchTools mit
Beispieldaten aus `src/demo/demoData.ts`. Damit sind die Screenshots oben
entstanden. Den Demo-Modus gibt es nur im Dev-Server, im Build ist er nicht
enthalten.

## Deployment

```bash
npm run deploy
```

Erzeugt `releases/boards-v<version>-<githash>.zip`. Das ZIP in ChurchTools
unter **Admin → Apps → Eigene Apps** hochladen und mit dem Extension-Key
`boards` registrieren (siehe `VITE_KEY` in `.env`).

### Umzug vom alten Namen „Chello“

Browser-Einstellungen (`chello-*` im localStorage) werden einmalig nach
`boards-*` kopiert.

## Architektur

| Pfad | Zweck |
|------|-------|
| `src/utils/ct.ts` | Bootstrap des `churchtoolsClient`, Login im Dev-Modus, `/whoami` |
| `src/utils/kvStore.ts` | KV-Store über `/custommodules/{id}/customdatacategories/{id}/customdatavalues`, eine Kategorie pro User |
| `src/utils/storage.ts` | `loadState`/`saveState`-Schnittstelle für die App + Migration alter Datenformate |
| `src/hooks/useAppState.ts` | Zentraler State, asynchrones Initialisieren, fire-and-forget Persistenz |
| `src/components/*` | UI-Komponenten (Header, BoardList, BoardView, ListColumn, CardItem, CardModal, ChecklistSection) |

### Persistenz-Modell

Pro User wird genau eine `CustomDataCategory` mit Namen
`boards-user-state-{userId}` angelegt. Darin liegt ein einzelner
`CustomDataValue` mit Key `state` und dem kompletten App-State als JSON-String.

Das ist bewusst einfach gehalten — eine Mehrbenutzer-Kollaboration auf einem
Board braucht später ein granulareres Modell (z. B. eine Kategorie pro Board,
Werte pro Karte).

### Lokaler Fallback

Wenn der ChurchTools-Client beim Init fehlschlägt (keine Verbindung, kein Login,
fehlende CORS-Freigabe etc.), läuft die App weiter im **Lokalen Modus**:
Der State wird ausschließlich in `localStorage` gespeichert. Im UI erscheint
ein Warn-Banner. Sobald die Verbindung wieder steht, wird beim nächsten Save
auch in den KV-Store geschrieben.

## Bekannte Einschränkungen

- KV-Schreibvorgänge sind nicht debounced — bei sehr vielen schnellen Edits
  entsteht Last auf der ChurchTools-API. Für den Anfang ok, später ggf.
  `debounce(saveState, 500)` einbauen.
- Keine Konfliktlösung für gleichzeitige Edits desselben Users in zwei Tabs
  (Last-Write-Wins).

## Lizenz

[MIT](LICENSE)
