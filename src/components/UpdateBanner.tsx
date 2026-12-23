import { faXmark } from '@fortawesome/free-solid-svg-icons';
import type { Release } from '../utils/updateCheck';
import { Icon } from './Icon';
import './UpdateBanner.css';

/** Hinweis für Admins auf eine neuere Version der Extension. */
export function UpdateBanner({ release, onDismiss }: { release: Release; onDismiss: () => void }) {
  return (
    <div className="update-banner" role="status">
      <span className="update-banner-text">
        Boards {release.version} ist verfügbar (installiert: {__APP_VERSION__}).{' '}
        {release.zipUrl && (
          <>
            <a href={release.zipUrl} target="_blank" rel="noopener noreferrer">
              ZIP herunterladen
            </a>
            {' · '}
          </>
        )}
        <a href={release.url} target="_blank" rel="noopener noreferrer">
          Was ist neu?
        </a>
      </span>
      <button onClick={onDismiss} title="Für diese Version ausblenden" aria-label="Für diese Version ausblenden">
        <Icon icon={faXmark} />
      </button>
    </div>
  );
}
