import { RotateCcw, X } from 'lucide-react';
import type { UndoToastItem } from '../types';

interface UndoToastProps {
  toast: UndoToastItem | null;
  onDismiss: () => void;
}

export function UndoToast({ toast, onDismiss }: UndoToastProps) {
  if (!toast) return null;

  return (
    <div className="undo-toast-wrap" role="status" aria-live="polite">
      <div className="undo-toast">
        <span className="undo-toast-msg">{toast.message}</span>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            className="undo-toast-action"
            onClick={() => {
              toast.onUndo();
              onDismiss();
            }}
          >
            <RotateCcw size={13} strokeWidth={1.75} />
            <span>Undo</span>
          </button>
          <button
            type="button"
            className="header-icon-btn"
            style={{ width: 26, height: 26 }}
            aria-label="Dismiss notification"
            onClick={onDismiss}
          >
            <X size={14} strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </div>
  );
}
