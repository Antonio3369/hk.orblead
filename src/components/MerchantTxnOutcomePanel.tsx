import type { MerchantTxnOutcomeSnapshot } from "@/api/client";

interface MerchantTxnOutcomePanelProps {
  snapshot: MerchantTxnOutcomeSnapshot;
}

function formatPercent(value: number | null): string {
  if (value == null) return "—";
  return `${value.toFixed(1)}%`;
}

function OutcomeRow({
  label,
  count,
  percent,
  tone,
}: {
  label: string;
  count: number;
  percent: number | null;
  tone: "success" | "failure";
}) {
  const width = percent != null && percent > 0 ? Math.max(3, percent) : 0;
  return (
    <li className={`payment-channel-share-row merchant-txn-outcome-row merchant-txn-outcome-row--${tone}`}>
      <span className="payment-channel-share-name">{label}</span>
      <div className="payment-channel-share-metrics merchant-txn-outcome-metrics">
        <div className={`payment-channel-share-metric payment-channel-share-metric--count merchant-txn-outcome-metric--${tone}`}>
          <span className="payment-channel-share-metric-label">筆數</span>
          <div className="payment-channel-share-bar-track" aria-hidden>
            <div className="payment-channel-share-bar" style={{ width: `${width}%` }} />
          </div>
          <span className="payment-channel-share-metric-value">
            <span className="payment-channel-share-metric-raw">{count.toLocaleString()}</span>
            <span className="payment-channel-share-metric-pct">{formatPercent(percent)}</span>
          </span>
        </div>
      </div>
    </li>
  );
}

export function MerchantTxnOutcomePanel({ snapshot }: MerchantTxnOutcomePanelProps) {
  const total = snapshot.successCount + snapshot.failureCount;
  return (
    <section className="panel payment-channel-share merchant-txn-outcome">
      <div className="panel-intro">
        <h2 className="panel-title">交易成敗</h2>
        <p className="panel-desc panel-desc-tight">
          {snapshot.mtdLabel} · 成功為消費筆數，失敗為卡交易失敗事件
          {total > 0 ? <> · 合計 {total.toLocaleString()} 筆</> : null}
        </p>
      </div>
      <ul className="payment-channel-share-list merchant-txn-outcome-list">
        <OutcomeRow
          label="交易成功"
          count={snapshot.successCount}
          percent={snapshot.successPercent}
          tone="success"
        />
        <OutcomeRow
          label="交易失敗"
          count={snapshot.failureCount}
          percent={snapshot.failurePercent}
          tone="failure"
        />
      </ul>
    </section>
  );
}