import { useCallback, useState } from 'react';
import type { Card } from '../types';
import { today } from './dates';

/*
 * Persönlicher Ansichtsfilter pro Board: Karten mit Fälligkeit in der Zukunft
 * (nach heute) ausblenden. Liegt nur im Browser (localStorage), weil normale
 * Nutzer in ChurchTools keine eigenen Einstellungen anlegen dürfen. Die
 * Board-Daten bleiben unberührt.
 */

const key = (boardId: string) => `boards-hide-future-${boardId}`;

function read(boardId: string | null): boolean {
  if (!boardId) return false;
  try {
    return localStorage.getItem(key(boardId)) === '1';
  } catch {
    return false;
  }
}

export function useHideFutureDue(boardId: string | null): [boolean, (v: boolean) => void] {
  // Wert pro Board merken; beim Board-Wechsel neu aus dem Speicher lesen
  const [state, setState] = useState(() => ({ boardId, value: read(boardId) }));
  const current = state.boardId === boardId ? state.value : read(boardId);
  if (state.boardId !== boardId) setState({ boardId, value: current });

  const set = useCallback(
    (v: boolean) => {
      if (!boardId) return;
      try {
        if (v) localStorage.setItem(key(boardId), '1');
        else localStorage.removeItem(key(boardId));
      } catch {
        /* quota / privater Modus */
      }
      setState({ boardId, value: v });
    },
    [boardId]
  );

  return [current, set];
}

/** Fälligkeit liegt nach dem heutigen Tag. */
export function isFutureDue(card: Card, todayStr = today()): boolean {
  return !!card.dueDate && card.dueDate > todayStr;
}
