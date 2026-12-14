import { useState } from 'react';
import type { Assignee } from '../types';
import { usePersonImages } from '../utils/personImages';

/** Probiert die Bild-Links der Reihe nach; lädt keiner, erscheinen die Initialen. */
export function PersonAvatar({
  urls,
  alt,
  initials,
}: {
  urls: string[];
  alt: string;
  initials: string;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const url = urls.find(u => !failed.includes(u));
  if (url) {
    return (
      <img
        key={url}
        className="avatar"
        src={url}
        alt={alt}
        onError={() => setFailed(f => (f.includes(url) ? f : [...f, url]))}
      />
    );
  }
  return <span className="avatar avatar-initials">{initials}</span>;
}

export function Avatar({ person }: { person: Assignee }) {
  const initials = (
    (person.firstName?.[0] ?? '') + (person.lastName?.[0] ?? '')
  ).toUpperCase() || '?';
  const urls = usePersonImages(person);
  return (
    <PersonAvatar urls={urls} alt={`${person.firstName} ${person.lastName}`} initials={initials} />
  );
}
