import { useEffect, useRef, useState } from 'react';
import type { AppState, Board } from '../types';
import { buildBoardReport, printWindow, renderBoardReportHtml, reportTitle } from '../utils/boardReport';
import {
  DEFAULT_LIST_SETTING,
  DEFAULT_REPORT_PREFS,
  loadReportPrefs,
  saveReportPrefs,
  type ReportListDetail,
  type ReportListSetting,
  type ReportListShow,
  type ReportPrefs,
} from '../utils/userPrefs';
import './ReportPage.css';

interface ReportPageProps {
  board: Board;
  state: AppState;
  userId: number;
  onBack: () => void;
}

/** Datum/Zeit als Wert für <input type="datetime-local"> (lokale Zeit). */
function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function daysAgo(days: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(0, 0, 0, 0);
  return d;
}

const SHOW_OPTIONS: { value: ReportListShow; label: string }[] = [
  { value: 'none', label: 'Keine' },
  { value: 'new', label: 'Nur neue' },
  { value: 'changed', label: 'Mit Änderung' },
  { value: 'all', label: 'Alle' },
];

const DETAIL_OPTIONS: { value: ReportListDetail; label: string }[] = [
  { value: 'title', label: 'Überschrift' },
  { value: 'text', label: 'Überschrift und Text' },
  { value: 'full', label: 'Gesamt (inkl. Änderungsprotokoll)' },
];

const PRESETS = [
  { label: '7 Tage', days: 7 },
  { label: '14 Tage', days: 14 },
  { label: '30 Tage', days: 30 },
];

export function ReportPage({ board, state, userId, onBack }: ReportPageProps) {
  const [prefs, setPrefs] = useState<ReportPrefs | null>(null);
  const [since, setSince] = useState(() => toLocalInput(daysAgo(7)));
  const [until, setUntil] = useState(() => new Date());
  const frameRef = useRef<HTMLIFrameElement>(null);

  // Einstellungen dieses Users für dieses Board laden.
  useEffect(() => {
    let cancelled = false;
    loadReportPrefs(userId, board.id).then(p => {
      if (cancelled) return;
      setPrefs(p);
      // Zuletzt gewähltes Datum, sonst Zeitpunkt des letzten Berichts
      const saved = p.since ?? p.lastReportAt;
      if (saved && !Number.isNaN(Date.parse(saved))) setSince(toLocalInput(new Date(saved)));
    });
    return () => {
      cancelled = true;
    };
  }, [userId, board.id]);

  const activeLists = board.listOrder
    .map(id => state.lists[id])
    .filter(l => l && !l.archived);

  const current = prefs ?? DEFAULT_REPORT_PREFS;
  const settingOf = (listId: string): ReportListSetting => current.lists[listId] ?? DEFAULT_LIST_SETTING;

  // Günstig genug, um bei jedem Rendern neu gebaut zu werden. Das iframe lädt
  // nur neu, wenn sich das HTML tatsächlich ändert.
  const sinceDate = new Date(since);
  const report = Number.isNaN(sinceDate.getTime())
    ? null
    : buildBoardReport(state, board.id, sinceDate, current.lists, until);
  const html = report ? renderBoardReportHtml(report) : '';

  const updatePrefs = (next: ReportPrefs) => {
    setPrefs(next);
    void saveReportPrefs(userId, board.id, next);
  };

  /** „Änderungen ab“ setzen und für das nächste Mal merken. */
  const changeSince = (value: string) => {
    setSince(value);
    const d = new Date(value);
    if (prefs && !Number.isNaN(d.getTime())) updatePrefs({ ...current, since: d.toISOString() });
  };

  const setListSetting = (listId: string, patch: Partial<ReportListSetting>) => {
    // Nur aktive Listen und nur Abweichungen vom Standard speichern.
    const lists: Record<string, ReportListSetting> = {};
    for (const l of activeLists) {
      const v = l.id === listId ? { ...settingOf(l.id), ...patch } : settingOf(l.id);
      if (v.show !== DEFAULT_LIST_SETTING.show || v.detail !== DEFAULT_LIST_SETTING.detail) lists[l.id] = v;
    }
    updatePrefs({ ...current, lists });
  };

  const print = () => {
    const win = frameRef.current?.contentWindow;
    if (!win || !report) return;
    printWindow(win, reportTitle(report));
    updatePrefs({ ...current, lastReportAt: report.until.toISOString() });
  };

  const lastReport = current.lastReportAt ? new Date(current.lastReportAt) : null;

  return (
    <div className="report-page">
      <aside className="report-settings">
        <button className="report-back" onClick={onBack}>
          ← Zurück zum Board
        </button>
        <h2>Änderungsbericht</h2>
        <p className="report-hint">
          Zeigt alle Änderungen ab dem gewählten Zeitpunkt. Im Druckdialog „Als PDF sichern“ wählen.
        </p>

        <label className="report-label" htmlFor="report-since">Änderungen ab</label>
        <input
          id="report-since"
          type="datetime-local"
          className="report-input"
          value={since}
          onChange={e => changeSince(e.target.value)}
        />
        <div className="report-presets">
          {lastReport && (
            <button
              type="button"
              className="report-preset wide"
              onClick={() => changeSince(toLocalInput(lastReport))}
              title={lastReport.toLocaleString('de-DE')}
            >
              Seit letztem Bericht ({lastReport.toLocaleDateString('de-DE')})
            </button>
          )}
          {PRESETS.map(p => (
            <button
              key={p.days}
              type="button"
              className="report-preset"
              onClick={() => changeSince(toLocalInput(daysAgo(p.days)))}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="report-label">Darstellung pro Stapel</div>
        <p className="report-hint">
          Welche Karten (keine, nur neue, mit Änderung, alle) und wie ausführlich. „Gesamt“ enthält
          Beschreibung, Checklisten, Änderungen und Kommentare. Alle Einstellungen werden
          für dieses Board in diesem Browser gespeichert.
        </p>
        <div className="report-lists">
          {activeLists.map(l => {
            const v = settingOf(l.id);
            return (
              <div key={l.id} className="report-list-row">
                <span className="report-list-title" title={l.title}>{l.title}</span>
                <div className="report-list-selects">
                  <select
                    className="report-mode report-show"
                    value={v.show}
                    disabled={!prefs}
                    onChange={e => setListSetting(l.id, { show: e.target.value as ReportListShow })}
                    aria-label={`Karten aus ${l.title}`}
                  >
                    {SHOW_OPTIONS.map(o => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                  <select
                    className="report-mode report-detail"
                    value={v.detail}
                    disabled={!prefs || v.show === 'none'}
                    onChange={e => setListSetting(l.id, { detail: e.target.value as ReportListDetail })}
                    aria-label={`Umfang für ${l.title}`}
                  >
                    {DETAIL_OPTIONS.map(o => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })}
        </div>

        <div className="report-actions">
          <button className="btn-primary" disabled={!report} onClick={print}>
            PDF erstellen
          </button>
          <button className="report-refresh" onClick={() => setUntil(new Date())} title="Vorschau auf den aktuellen Stand bringen">
            ↻ Aktualisieren
          </button>
        </div>
      </aside>

      <div className="report-preview">
        {report ? (
          <iframe ref={frameRef} title="Vorschau Änderungsbericht" srcDoc={html} />
        ) : (
          <div className="report-empty">Bitte einen gültigen Zeitpunkt wählen.</div>
        )}
      </div>
    </div>
  );
}
