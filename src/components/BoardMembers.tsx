import { useMemo, useRef, useState } from 'react';
import type { AppState } from '../types';
import { getBoardMembers, ROLE_LABEL, type MemberRole } from '../utils/boardMembers';
import { personProfileUrl } from '../utils/ct';
import { useClickOutside } from '../utils/useClickOutside';
import { useEscape } from '../utils/useEscape';
import { Avatar } from './Avatar';
import './BoardMembers.css';

const MAX_VISIBLE = 6;
const ROLE_ORDER: MemberRole[] = ['assigned', 'mentioned', 'creator'];

const roleText = (roles: Set<MemberRole>) =>
  ROLE_ORDER.filter(r => roles.has(r)).map(r => ROLE_LABEL[r]).join(', ');

export function BoardMembers({ state, boardId }: { state: AppState; boardId: string }) {
  const members = useMemo(() => getBoardMembers(state, boardId), [state, boardId]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);
  useEscape(() => setOpen(false), open);

  if (!members.length) return null;
  const visible = members.slice(0, MAX_VISIBLE);
  const rest = members.length - visible.length;

  return (
    <div className="board-members" ref={ref}>
      <button
        className="board-members-btn"
        onClick={() => setOpen(o => !o)}
        title={`${members.length} ${members.length === 1 ? 'aktive Person' : 'aktive Personen'}`}
        aria-expanded={open}
      >
        {visible.map(m => (
          <span key={m.person.id} className="board-members-avatar">
            <Avatar person={m.person} />
          </span>
        ))}
        {rest > 0 && <span className="avatar avatar-initials board-members-more">+{rest}</span>}
      </button>

      {open && (
        <div className="board-members-popover" role="dialog">
          <div className="board-members-head">
            Aktive Personen
            <span className="board-members-hint">zugeordnet, erwähnt oder Karten erstellt</span>
          </div>
          <ul className="board-members-list">
            {members.map(m => (
              <li key={m.person.id}>
                <a
                  href={personProfileUrl(m.person.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="board-members-row"
                >
                  <Avatar person={m.person} />
                  <span className="board-members-text">
                    <span className="board-members-name">
                      {`${m.person.firstName} ${m.person.lastName}`.trim()}
                    </span>
                    <span className="board-members-roles">{roleText(m.roles)}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
