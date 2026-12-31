import type { MerchantTxnOutcomeSnapshot } from "@/api/client";

interface MerchantTxnOutcomePanelProps {
  snapshot: MerchantTxnOutcomeSnapshot;
}

function formatPercent(value: number | null): string {
  if (value == null) return "—";
  return `${value.toFixed(1)}%`;
}

export function MerchantTxnOutcomePanel({ snapshot }: MerchantTxnOutcomePanelProps) {
  const { successCount, failureCount, successPercent, failurePercent, mtdLabel } = snapshot;
  const total = successCount + failureCount;

  let successBarPct = 0;
  let failureBarPct = 0;
  if (total > 0) {
    successBarPct = (successCount / total) * 100;
    failureBarPct = (failureCount / total) * 100;
  }

  return (
    <section className="panel merchant-txn-outcome">
      <div className="panel-intro">
        <h2 className="panel-title">交易成敗</h2>
        <p className="panel-desc panel-desc-tight">
          {mtdLabel} · 成功為消費筆數，失敗為卡交易失敗事件
          {total > 0 ? <> · 合計 {total.toLocaleString()} 筆</> : null}
        </p>
      </div>

      <div className="merchant-txn-outcome-body">
        <div className="merchant-txn-outcome-captions">
          <div className="merchant-txn-outcome-caption merchant-txn-outcome-caption--success">
            <span className="merchant-txn-outcome-caption-title">交易成功</span>
            <span className="merchant-txn-outcome-caption-meta">
              <span className="merchant-txn-outcome-caption-count">
                {successCount.toLocaleString()} 筆
              </span>
              <span className="merchant-txn-outcome-caption-pct">{formatPercent(successPercent)}</span>
            </span>
          </div>
          <div className="merchant-txn-outcome-caption merchant-txn-outcome-caption--failure">
            <span className="merchant-txn-outcome-caption-title">交易失敗</span>
            <span className="merchant-txn-outcome-caption-meta">
              <span className="merchant-txn-outcome-caption-count">
                {failureCount.toLocaleString()} 筆
              </span>
              <span className="merchant-txn-outcome-caption-pct">{formatPercent(failurePercent)}</span>
            </span>
          </div>
        </div>

        <div
          className="merchant-txn-outcome-bar-track"
          role="img"
          aria-label={`交易成功 ${successCount} 筆 ${formatPercent(successPercent)}，交易失敗 ${failureCount} 筆 ${formatPercent(failurePercent)}`}
        >
          {total > 0 ? (
            <>
              {successCount > 0 ? (
                <div
                  className="merchant-txn-outcome-bar-segment merchant-txn-outcome-bar-segment--success"
                  style={{ width: `${successBarPct}%` }}
                />
              ) : null}
              {failureCount > 0 ? (
                <div
                  className="merchant-txn-outcome-bar-segment merchant-txn-outcome-bar-segment--failure"
                  style={{ width: `${failureBarPct}%` }}
                />
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}