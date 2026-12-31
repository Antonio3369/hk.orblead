import { useMemo, useState } from "react";
import { formatHkd, type PaymentChannelShareSnapshot } from "@/api/client";

interface PaymentChannelSharePanelProps {
  snapshot: PaymentChannelShareSnapshot;
  /** 商戶詳情可省略總計副標 */
  compactTitle?: boolean;
  /** 工作台等場景只先展示前 N 名，其餘可展開 */
  topChannelCount?: number;
  /** 統計範圍說明（不改口徑，僅標籤） */
  scopeNote?: string;
}

function ShareBar({
  label,
  value,
  percent,
  tone,
}: {
  label: string;
  value: string;
  percent: number;
  tone: "count" | "amount";
}) {
  const width = percent > 0 ? Math.max(3, percent) : 0;
  return (
    <div className={`payment-channel-share-metric payment-channel-share-metric--${tone}`}>
      <span className="payment-channel-share-metric-label">{label}</span>
      <div className="payment-channel-share-bar-track" aria-hidden>
        <div className="payment-channel-share-bar" style={{ width: `${width}%` }} />
      </div>
      <span className="payment-channel-share-metric-value">
        <span className="payment-channel-share-metric-raw">{value}</span>
        <span className="payment-channel-share-metric-pct">{percent.toFixed(1)}%</span>
      </span>
    </div>
  );
}

export function PaymentChannelSharePanel({
  snapshot,
  compactTitle,
  topChannelCount,
  scopeNote,
}: PaymentChannelSharePanelProps) {
  const [showAllChannels, setShowAllChannels] = useState(false);

  const ranked = useMemo(() => {
    return [...snapshot.channels].sort((a, b) => b.amount - a.amount || b.txnCount - a.txnCount);
  }, [snapshot.channels]);

  const limit = topChannelCount && topChannelCount > 0 ? topChannelCount : ranked.length;
  const hasMore = limit < ranked.length;
  const visible = showAllChannels || !hasMore ? ranked : ranked.slice(0, limit);
  const hiddenCount = hasMore && !showAllChannels ? ranked.length - limit : 0;

  return (
    <section className="panel payment-channel-share">
      <div className="panel-intro">
        <h2 className="panel-title">渠道占比</h2>
        <p className="panel-desc panel-desc-tight">
          {scopeNote ? <span className="payment-channel-scope">{scopeNote} · </span> : null}
          {snapshot.mtdLabel} · 成功消費，不含退款和撤銷
          {!compactTitle ? (
            <>
              {" "}
              · 合計 {snapshot.totalTxnCount.toLocaleString()} 筆 · {formatHkd(snapshot.totalAmount)}
            </>
          ) : null}
        </p>
      </div>
      <div className="payment-channel-share-head" aria-hidden>
        <span className="payment-channel-share-head-name">渠道</span>
        <span className="payment-channel-share-head-metrics">
          <span>筆數占比</span>
          <span>金額占比</span>
        </span>
      </div>
      <ul className="payment-channel-share-list">
        {visible.map((row) => {
          const isZero = row.txnCount === 0 && row.amount === 0;
          return (
            <li
              key={row.key}
              className={`payment-channel-share-row${isZero ? " payment-channel-share-row--zero" : ""}`}
            >
              <span className="payment-channel-share-name">{row.label}</span>
              <div className="payment-channel-share-metrics">
                <ShareBar
                  label="筆數"
                  value={row.txnCount.toLocaleString()}
                  percent={row.txnSharePercent}
                  tone="count"
                />
                <ShareBar
                  label="金額"
                  value={formatHkd(row.amount)}
                  percent={row.amountSharePercent}
                  tone="amount"
                />
              </div>
            </li>
          );
        })}
      </ul>
      {hasMore ? (
        <div className="payment-channel-share-more">
          <button
            type="button"
            className="link-btn"
            onClick={() => setShowAllChannels((v) => !v)}
          >
            {showAllChannels
              ? "收起渠道列表"
              : `展開其餘 ${hiddenCount} 個渠道（共 ${ranked.length} 個）`}
          </button>
        </div>
      ) : null}
    </section>
  );
}