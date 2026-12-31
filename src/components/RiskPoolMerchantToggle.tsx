import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/api/client";

export interface RiskPoolStatus {
  inPoolByViewer: boolean;
  viewerPoolEntryId: number | null;
  inPoolVisibleCount: number;
}

type ConfirmAction = "join" | "remove";

interface RiskPoolMerchantToggleProps {
  merchantId: number;
  merchantName: string;
  initial: RiskPoolStatus;
  onChange?: (next: RiskPoolStatus) => void;
}

export function RiskPoolMerchantToggle({
  merchantId,
  merchantName,
  initial,
  onChange,
}: RiskPoolMerchantToggleProps) {
  const [status, setStatus] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null);
  const [joinNote, setJoinNote] = useState("");

  useEffect(() => {
    if (!confirm) return;
    document.body.classList.add("modal-scroll-lock");
    return () => document.body.classList.remove("modal-scroll-lock");
  }, [confirm]);

  const sync = (next: RiskPoolStatus) => {
    setStatus(next);
    onChange?.(next);
  };

  const joinPool = async () => {
    const note = joinNote.trim();
    const res = await api<{ riskPool: RiskPoolStatus }>("/risk-merchant-pool", {
      method: "POST",
      json: { merchantId, ...(note ? { note } : {}) },
    });
    sync(res.riskPool);
    setJoinNote("");
  };

  const removeFromPool = async () => {
    if (status.viewerPoolEntryId == null) return;
    await api(`/risk-merchant-pool/${status.viewerPoolEntryId}`, { method: "DELETE" });
    sync({
      inPoolByViewer: false,
      viewerPoolEntryId: null,
      inPoolVisibleCount: Math.max(0, status.inPoolVisibleCount - 1),
    });
  };

  const runConfirmed = async () => {
    if (!confirm || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (confirm === "join") await joinPool();
      else await removeFromPool();
      setConfirm(null);
      setJoinNote("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失敗，請稍後重試");
    } finally {
      setBusy(false);
    }
  };

  const closeConfirm = () => {
    if (busy) return;
    setConfirm(null);
    setJoinNote("");
  };

  const openJoinConfirm = () => {
    setJoinNote("");
    setConfirm("join");
  };

  const confirmTitle = confirm === "join" ? "確認加入" : "確認移出";
  const confirmBody =
    confirm === "join"
      ? `確定將「${merchantName}」加入風險商戶池？`
      : `確定將「${merchantName}」移出風險商戶池？`;

  return (
    <>
      <div className="risk-pool-actions">
        {status.inPoolByViewer ? (
          <div className="risk-pool-actions-in-pool">
            <span className="risk-pool-status-badge">已加入風險商戶池</span>
            <button
              type="button"
              className="btn btn-sm btn-danger risk-pool-btn-remove"
              disabled={busy}
              onClick={() => setConfirm("remove")}
            >
              移出
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="btn risk-pool-btn-join"
            disabled={busy}
            onClick={openJoinConfirm}
          >
            加入風險商戶池
          </button>
        )}
        {error ? <p className="form-error risk-pool-actions-error">{error}</p> : null}
      </div>

      {confirm
        ? createPortal(
            <div
              className="risk-pool-confirm-backdrop"
              onClick={closeConfirm}
              role="presentation"
            >
              <div
                className="risk-pool-confirm"
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-labelledby="risk-pool-confirm-title"
              >
                <h3 id="risk-pool-confirm-title">{confirmTitle}</h3>
                <p className="risk-pool-confirm-body">{confirmBody}</p>
                {confirm === "join" ? (
                  <label className="risk-pool-confirm-note">
                    <span>移入原因（選填）</span>
                    <textarea
                      value={joinNote}
                      onChange={(e) => setJoinNote(e.target.value)}
                      placeholder="例如：連續兩週交易大幅下滑，需重點跟進"
                      rows={3}
                      maxLength={500}
                      disabled={busy}
                    />
                  </label>
                ) : null}
                <div className="risk-pool-confirm-actions">
                  <button type="button" className="btn" onClick={closeConfirm} disabled={busy}>
                    取消
                  </button>
                  <button
                    type="button"
                    className={`btn ${confirm === "remove" ? "btn-danger" : "risk-pool-btn-join"}`}
                    onClick={() => void runConfirmed()}
                    disabled={busy}
                  >
                    {confirmTitle}
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}