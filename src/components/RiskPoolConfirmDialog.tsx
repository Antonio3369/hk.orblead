import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface RiskPoolConfirmDialogProps {
  open: boolean;
  title: string;
  body: string;
  busy?: boolean;
  confirmLabel: string;
  confirmClassName?: string;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}

export function RiskPoolConfirmDialog({
  open,
  title,
  body,
  busy = false,
  confirmLabel,
  confirmClassName = "btn btn-danger",
  onConfirm,
  onCancel,
  children,
}: RiskPoolConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    document.body.classList.add("modal-scroll-lock");
    return () => document.body.classList.remove("modal-scroll-lock");
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="risk-pool-confirm-backdrop" onClick={onCancel} role="presentation">
      <div
        className="risk-pool-confirm"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="risk-pool-confirm-title"
      >
        <h3 id="risk-pool-confirm-title">{title}</h3>
        <p className="risk-pool-confirm-body">{body}</p>
        {children}
        <div className="risk-pool-confirm-actions">
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            取消
          </button>
          <button type="button" className={confirmClassName} onClick={onConfirm} disabled={busy}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}