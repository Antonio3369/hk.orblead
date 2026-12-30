import { useState } from "react";
import { api } from "@/api/client";

export interface RiskPoolStatus {
  inPoolByViewer: boolean;
  viewerPoolEntryId: number | null;
  inPoolVisibleCount: number;
}

interface RiskPoolMerchantToggleProps {
  merchantId: number;
  initial: RiskPoolStatus;
  onChange?: (next: RiskPoolStatus) => void;
}

export function RiskPoolMerchantToggle({
  merchantId,
  initial,
  onChange,
}: RiskPoolMerchantToggleProps) {
  const [status, setStatus] = useState(initial);
  const [busy, setBusy] = useState(false);

  const sync = (next: RiskPoolStatus) => {
    setStatus(next);
    onChange?.(next);
  };

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (status.inPoolByViewer && status.viewerPoolEntryId != null) {
        await api(`/risk-merchant-pool/${status.viewerPoolEntryId}`, { method: "DELETE" });
        sync({
          inPoolByViewer: false,
          viewerPoolEntryId: null,
          inPoolVisibleCount: Math.max(0, status.inPoolVisibleCount - 1),
        });
      } else {
        const res = await api<{ riskPool: RiskPoolStatus }>("/risk-merchant-pool", {
          method: "POST",
          body: JSON.stringify({ merchantId }),
        });
        sync(res.riskPool);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <label className="risk-pool-toggle">
      <input
        type="checkbox"
        checked={status.inPoolByViewer}
        disabled={busy}
        onChange={() => void toggle()}
      />
      <span>{status.inPoolByViewer ? "已加入風險商戶池" : "加入風險商戶池"}</span>
    </label>
  );
}