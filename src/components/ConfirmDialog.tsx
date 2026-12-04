import { useEffect } from 'react';
import './ConfirmDialog.css';
import { useEscape } from '../utils/useEscape';
import { Portal } from './Portal';

interface ConfirmDialogProps {
  title: string;
  /** Plain text or rich content — rendered inside the dialog body. */
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** When true, the confirm button is styled as a destructive action. */
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Small, reusable yes/no confirmation modal. Closes on overlay click, Escape,
 * or either button.
 */
export function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Bestätigen',
  cancelLabel = 'Abbrechen',
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  // Esc cancels (über den Esc-Stapel, damit nicht gleichzeitig die Karte
  // dahinter schließt), Enter confirms — feels native.
  useEscape(onCancel);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Enter') onConfirm();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onCancel, onConfirm]);

  return (
    <Portal>
      <div className="confirm-overlay" onClick={onCancel}>
        <div
          className="confirm-dialog"
          role="dialog"
          aria-modal="true"
          onClick={e => e.stopPropagation()}
        >
          <h3 className="confirm-title">{title}</h3>
          <div className="confirm-message">{message}</div>
          <div className="confirm-actions">
            <button className="confirm-cancel-btn" onClick={onCancel}>
              {cancelLabel}
            </button>
            <button
              className={danger ? 'confirm-danger-btn' : 'confirm-primary-btn'}
              autoFocus
              onClick={onConfirm}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}
