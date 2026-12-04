import { useEffect, useRef, useState } from 'react';
import type { Notification, NotificationType } from '../types';
import { timeAgo } from '../utils/notifications';
import './NotificationBell.css';

interface NotificationBellProps {
  notifications: Notification[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onClearAll: () => void;
  onOpen: (boardId: string, cardId: string) => void;
}

export function NotificationBell({
  notifications,
  onMarkRead,
  onMarkAllRead,
  onClearAll,
  onOpen,
}: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const unread = notifications.filter(n => !n.read).length;

  // Close dropdown when clicking outside.
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const handleClickNotification = (n: Notification) => {
    if (!n.read) onMarkRead(n.id);
    if (n.boardId && n.cardId) onOpen(n.boardId, n.cardId);
    setOpen(false);
  };

  return (
    <div className="notif-wrapper" ref={wrapperRef}>
      <button
        className="notif-bell"
        onClick={() => setOpen(o => !o)}
        title={unread > 0 ? `${unread} ungelesen` : 'Benachrichtigungen'}
        aria-label="Benachrichtigungen"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6V11a6 6 0 0 0-5-5.91V4a1 1 0 1 0-2 0v1.09A6 6 0 0 0 6 11v5l-2 2v1h16v-1z" />
        </svg>
        {unread > 0 && <span className="notif-badge">{unread > 99 ? '99+' : unread}</span>}
      </button>

      {open && (
        <div className="notif-dropdown" role="menu">
          <div className="notif-header">
            <strong>Benachrichtigungen</strong>
            <div className="notif-header-actions">
              {unread > 0 && (
                <button className="notif-text-btn" onClick={onMarkAllRead}>
                  Alle als gelesen
                </button>
              )}
              {notifications.length > 0 && (
                <button className="notif-text-btn" onClick={onClearAll}>
                  Leeren
                </button>
              )}
            </div>
          </div>

          {notifications.length === 0 ? (
            <div className="notif-empty">Keine Benachrichtigungen</div>
          ) : (
            <ul className="notif-list">
              {notifications.map(n => (
                <li
                  key={n.id}
                  className={`notif-item ${n.read ? 'read' : 'unread'}`}
                  onClick={() => handleClickNotification(n)}
                >
                  <span className={`notif-type-icon notif-type-${n.type}`}>
                    {iconFor(n.type)}
                  </span>
                  <div className="notif-body">
                    <div className="notif-message">{n.message}</div>
                    <div className="notif-meta">
                      {n.boardTitle && <span>{n.boardTitle}</span>}
                      <span>·</span>
                      <span>{timeAgo(n.createdAt)}</span>
                    </div>
                  </div>
                  {!n.read && <span className="notif-unread-dot" />}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function iconFor(type: NotificationType): string {
  switch (type) {
    case 'assigned':
      return '👤';
    case 'due':
      return '⏰';
    case 'changed':
      return '✏️';
    case 'mention':
      return '💬';
  }
}
