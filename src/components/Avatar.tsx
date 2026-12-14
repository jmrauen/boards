import { useState } from 'react';
import type { Assignee } from '../types';
import { usePersonImage } from '../utils/personImages';

export function Avatar({ person }: { person: Assignee }) {
  const initials = (
    (person.firstName?.[0] ?? '') + (person.lastName?.[0] ?? '')
  ).toUpperCase() || '?';
  const imageUrl = usePersonImage(person);
  const [imgFailed, setImgFailed] = useState(false);
  if (imageUrl && !imgFailed) {
    return (
      <img
        className="avatar"
        src={imageUrl}
        alt={`${person.firstName} ${person.lastName}`}
        onError={() => setImgFailed(true)}
      />
    );
  }
  return <span className="avatar avatar-initials">{initials}</span>;
}
