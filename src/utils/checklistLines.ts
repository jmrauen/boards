/**
 * Eingefügten Text in einzelne Elemente zerlegen: eine Zeile = ein Element.
 * Aufzählungszeichen („- “, „* “, „• “, „1. “, „[ ] “ …) fallen weg.
 */
export function splitChecklistLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map(line =>
      line
        .trim()
        .replace(/^([-*+•–—]|\d+[.)])\s+/, '')
        .replace(/^\[[ xX]?\]\s*/, '')
        .trim()
    )
    .filter(Boolean);
}
