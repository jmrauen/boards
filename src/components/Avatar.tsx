import { useState } from 'react';
import type { Assignee } from '../types';

export function Avatar({ person }: { person: Assignee }) {
  const initials = (
    (person.firstName?.[0] ?? '') + (person.lastName?.[0] ?? '')
  ).toUpperCase() || '?';
  const [imgFailed, setImgFailed] = useState(false);
  if (person.imageUrl && !imgFailed) {
    return (
      <img
        className="avatar"
        src={person.imageUrl}
        alt={`${person.firstName} ${person.lastName}`}
        onError={() => setImgFailed(true)}
      />
    );
  }
  return <span className="avatar avatar-initials">{initials}</span>;
}
