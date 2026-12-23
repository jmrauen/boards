import { useEffect, useState } from 'react';
import { loadAdminAbilities } from './permissions';
import { dismissUpdate, findUpdate, type Release } from './updateCheck';

/** Neuere Version der Extension, nur für Admins. Alle anderen fragen GitHub gar nicht erst. */
export function useUpdateCheck(ready: boolean): [Release | null, () => void] {
  const [update, setUpdate] = useState<Release | null>(null);
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    loadAdminAbilities()
      .then(a => (a.canAssignPermissions ? findUpdate(__APP_VERSION__) : null))
      .then(release => {
        if (alive) setUpdate(release);
      });
    return () => {
      alive = false;
    };
  }, [ready]);
  const dismiss = () => {
    if (update) dismissUpdate(update.version);
    setUpdate(null);
  };
  return [update, dismiss];
}
