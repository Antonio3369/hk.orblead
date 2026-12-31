import type { TooltipProps } from "recharts";
import {
  Pie,
  PieChart,
  ResponsiveContainer,
  Cell,
} from "recharts";
import {
  formatChangePercent,
  formatHkd,
  type AdminMerchantInsightBucket,
  type AdminSalesIncrementRanking,
} from "@/api/client";

export const CHART_TOOLTIP_STYLE = {
  background: "#fff",
  border: "1px solid #e2e8f0",
  borderRadius: 10,
  boxShadow: "0 4px 16px rgba(15,23,42,0.08)",
  fontSize: 13,
  whiteSpace: "normal" as const,
  maxWidth: "min(calc(100vw - 32px), 280px)",
};

/** 工作台多图同屏，关闭动画减轻卡顿 */
export const CHART_STATIC_PROPS = { isAnimationActive: false } as const;

/** 日交易双线：上月朱红、本月墨绿 */
export const DAILY_CROSS_LAST_MONTH_COLOR = "#c83c23";
export const DAILY_CROSS_CURRENT_MONTH_COLOR = "#1e5631";

export interface DailyCrossChartRow {
  label: string;
  current: number | null;
  last: number;
  currentTxnCount?: number | null;
  lastTxnCount: number;
}

export function DailyCrossChartTooltip({
  active,
  payload,
  label,
  currentMonthLabel,
  lastMonthLabel,
}: TooltipProps<number, string> & {
  currentMonthLabel: string;
  lastMonthLabel: string;
}) {
  if (!active || !payload?.length) return null;

  const row = payload[0].payload as DailyCrossChartRow;
  const diff =
    row.current == null ? null : row.current - row.last;
  const diffLabel =
    diff == null
      ? null
      : diff === 0
        ? "持平"
        : `${diff > 0 ? "+" : ""}${formatHkd(diff)}`;

  return (
    <div className="daily-cross-tooltip" style={CHART_TOOLTIP_STYLE}>
      <p className="daily-cross-tooltip__day">{label ?? row.label}</p>
      <div className="daily-cross-tooltip__row">
        <span
          className="daily-cross-tooltip__dot"
          style={{ background: DAILY_CROSS_LAST_MONTH_COLOR }}
          aria-hidden
        />
        <div className="daily-cross-tooltip__body">
          <strong>{lastMonthLabel}</strong>
          <span>{formatHkd(row.last)}</span>
          <span className="daily-cross-tooltip__meta">{row.lastTxnCount.toLocaleString()} 筆</span>
        </div>
      </div>
      <div className="daily-cross-tooltip__row">
        <span
          className="daily-cross-tooltip__dot"
          style={{ background: DAILY_CROSS_CURRENT_MONTH_COLOR }}
          aria-hidden
        />
        <div className="daily-cross-tooltip__body">
          <strong>{currentMonthLabel}</strong>
          {row.current == null ? (
            <span>—</span>
          ) : (
            <>
              <span>{formatHkd(row.current)}</span>
              <span className="daily-cross-tooltip__meta">
                {row.currentTxnCount?.toLocaleString() ?? 0} 筆
                {diffLabel ? ` · 差額 ${diffLabel}` : null}
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export const DAILY_CROSS_CHART_MARGIN = { top: 12, right: 12, left: 4, bottom: 4 } as const;

export const DAILY_CROSS_TOOLTIP_PROPS = {
  offset: 8,
  reverseDirection: { x: true, y: false },
  wrapperStyle: { zIndex: 20, outline: "none" },
} as const;

const INSIGHT_COLORS: Record<string, string> = {
  rising: "#16a34a",
  declining: "#d97706",
  newSilent: "#e11d48",
  flat: "#64748b",
};

export const INSIGHT_BUCKET_ORDER: Array<{ key: AdminMerchantInsightBucket["key"]; label: string }> = [
  { key: "rising", label: "上漲" },
  { key: "declining", label: "下跌中" },
  { key: "newSilent", label: "新沉默" },
  { key: "flat", label: "平穩" },
];

export function ChangePill({ value, title }: { value: number | null; title: string }) {
  if (value === null) {
    return <span className="change-pill muted">環比 —</span>;
  }
  const up = value >= 0;
  return (
    <span className={`change-pill ${up ? "up" : "down"}`} title={title}>
      {up ? "↑" : "↓"} {value > 0 ? "+" : ""}
      {formatChangePercent(value)}%
    </span>
  );
}

function SignedIncrementAmount({ value }: { value: number }) {
  if (value === 0) {
    return <span className="admin-increment-zero">{formatHkd(0)}</span>;
  }
  const up = value > 0;
  return (
    <span className={`change-pill ${up ? "up" : "down"}`} title="交易額增量">
      {up ? "+" : ""}
      {formatHkd(value)}
    </span>
  );
}

export function SalesIncrementRankTable({
  ranking,
  onRowClick,
}: {
  ranking: AdminSalesIncrementRanking;
  onRowClick?: (salesUserId: number) => void;
}) {
  return (
    <section className="panel admin-chart-panel admin-increment-rank-panel">
      <div className="panel-intro">
        <h2 className="panel-title">{ranking.titleLabel} 交易額增量排名</h2>
        <p className="panel-desc panel-desc-tight">
          按 {ranking.lastMonthLabel} 減 {ranking.twoMonthsAgoLabel} 增量排序 · 完整自然月
        </p>
      </div>
      <div className="table-wrap table-wrap--stack">
        <table className="data-table data-table-compact admin-increment-rank-table">
          <thead>
            <tr>
              <th>排名</th>
              <th>銷售</th>
              <th className="num">{ranking.twoMonthsAgoLabel}</th>
              <th className="num">{ranking.lastMonthLabel}</th>
              <th className="num">增量</th>
              <th className="num">環比</th>
              <th className="num">有交易商戶</th>
            </tr>
          </thead>
          <tbody>
            {ranking.sales.map((row) => (
              <tr key={row.id}>
                <td data-label="排名">{row.rank}</td>
                <td data-label="銷售">
                  {onRowClick ? (
                    <button type="button" className="link-btn" onClick={() => onRowClick(row.id)}>
                      {row.displayName}
                    </button>
                  ) : (
                    row.displayName
                  )}
                  {row.noTxnTwoMonthsAgo ? (
                    <span className="admin-increment-flag muted">上上月無交易</span>
                  ) : null}
                </td>
                <td className="num" data-label={ranking.twoMonthsAgoLabel}>
                  {formatHkd(row.twoMonthsAgoAmount)}
                </td>
                <td className="num" data-label={ranking.lastMonthLabel}>
                  {formatHkd(row.lastMonthAmount)}
                </td>
                <td className="num" data-label="增量">
                  <SignedIncrementAmount value={row.increment} />
                </td>
                <td className="num" data-label="環比">
                  {row.growthRatePercent === null ? (
                    <span className="muted">—</span>
                  ) : (
                    <ChangePill value={row.growthRatePercent} title="環比增幅" />
                  )}
                </td>
                <td className="num" data-label="有交易商戶">
                  {row.activeMerchantCount} / {row.assignedMerchantCount}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function InsightMiniDonut({
  title,
  bucket,
}: {
  title: string;
  bucket: AdminMerchantInsightBucket | undefined;
}) {
  const percent = bucket?.percent ?? 0;
  const ringData = [
    { key: "share", value: percent },
    { key: "rest", value: Math.max(0, 100 - percent) },
  ];

  return (
    <div className="admin-insight-mini-donut">
      <h3 className="admin-insight-mini-donut-title">{title}</h3>
      <div className="admin-insight-mini-donut__ring">
        <ResponsiveContainer width="100%" height={108}>
          <PieChart>
            <Pie
              data={ringData}
              dataKey="value"
              cx="50%"
              cy="50%"
              innerRadius={30}
              outerRadius={44}
              startAngle={90}
              endAngle={-270}
              paddingAngle={0}
              stroke="none"
              isAnimationActive={false}
            >
              <Cell fill={bucket ? INSIGHT_COLORS[bucket.key] : "#cbd5e1"} />
              <Cell fill="#e8edf3" />
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="admin-insight-mini-donut-center" aria-hidden="true">
          <strong>{percent.toFixed(1)}%</strong>
        </div>
      </div>
      {bucket ? <p className="admin-insight-mini-donut-meta">{bucket.count} 家</p> : null}
    </div>
  );
}
