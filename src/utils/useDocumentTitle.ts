import { useEffect, useRef } from 'react';

/**
 * Setzt den Tab-Titel. ChurchTools schreibt für Extensions nur
 * „<Gemeindename> - “ ohne Modulnamen; wir ergänzen den Teil hinter dem
 * Bindestrich (z. B. „Elim Harburg - Todo JMR · Boards“).
 * Beim Verlassen von Boards wird der ursprüngliche Titel wiederhergestellt.
 */
export function useDocumentTitle(page: string | null) {
  const original = useRef<string | null>(null);

  useEffect(() => {
    if (original.current === null) original.current = document.title;
    // Gemeindename = alles vor dem letzten „ - “ (bzw. dem leeren Rest)
    const base = original.current.replace(/\s+-\s*[^-]*$/, '').trim() || original.current.trim();
    const suffix = page ? `${page} · Boards` : 'Boards';
    const wanted = base ? `${base} - ${suffix}` : suffix;
    document.title = wanted;

    // Falls ChurchTools den Titel nachträglich wieder überschreibt
    const titleEl = document.querySelector('title');
    if (!titleEl) return;
    const mo = new MutationObserver(() => {
      if (document.title !== wanted) document.title = wanted;
    });
    mo.observe(titleEl, { childList: true, characterData: true, subtree: true });
    return () => mo.disconnect();
  }, [page]);

  // Ursprünglichen Titel beim Verlassen zurücksetzen
  useEffect(
    () => () => {
      if (original.current !== null) document.title = original.current;
    },
    []
  );
}
