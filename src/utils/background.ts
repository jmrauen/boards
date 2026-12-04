import type { CSSProperties } from 'react';
import type { Board } from '../types';

/** Nur echte https-Bild-URLs ohne Zeichen, die aus `url(...)` ausbrechen könnten. */
export function isValidImageUrl(value: string): boolean {
  return /^https:\/\/[^\s"'()<>\\]+$/i.test(value.trim());
}

/** Bildausschnitt im Format "x% y%" (0–100). */
export function isValidPosition(value: string | null | undefined): value is string {
  if (!value) return false;
  const m = /^(\d{1,3})% (\d{1,3})%$/.exec(value);
  return !!m && +m[1] <= 100 && +m[2] <= 100;
}

/** Hintergrund eines Boards: Farbe, optional mit Bild darüber. */
export function boardBackgroundStyle(
  board: Pick<Board, 'background' | 'backgroundImage' | 'backgroundPosition'>
): CSSProperties {
  const style: CSSProperties = { backgroundColor: board.background };
  if (board.backgroundImage && isValidImageUrl(board.backgroundImage)) {
    style.backgroundImage = `url("${board.backgroundImage}")`;
    style.backgroundSize = 'cover';
    style.backgroundPosition = isValidPosition(board.backgroundPosition) ? board.backgroundPosition : 'center';
  }
  return style;
}
