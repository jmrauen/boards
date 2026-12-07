import { useState } from 'react';

/** Längster Hilfetext: die Listen eines Boards teilen sich ein Feld in ChurchTools. */
export const MAX_HELP_LENGTH = 500;

const COLLAPSED_KEY = 'boards-list-help-collapsed';

function readCollapsed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

/** Ob der Hilfetext einer Liste eingeklappt ist (pro Browser gemerkt). */
export function useHelpCollapsed(listId: string): [boolean, (v: boolean) => void] {
  const [collapsed, setCollapsed] = useState(() => readCollapsed().has(listId));
  const set = (v: boolean) => {
    setCollapsed(v);
    const all = readCollapsed();
    if (v) all.add(listId);
    else all.delete(listId);
    try {
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...all]));
    } catch {
      /* privater Modus */
    }
  };
  return [collapsed, set];
}
