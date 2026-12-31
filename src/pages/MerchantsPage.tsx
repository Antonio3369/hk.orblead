import { useEffect, useMemo, useState } from "react";
import {
  api,
  formatChangePercent,
  formatHkd,
  type MerchantListSortKey,
  type MerchantsListMeta,
  type MerchantSummary,
  type TigerTeamSalesRow,
} from "@/api/client";
import { dailyAvgBaselineHint } from "@/utils/dailyAvgChange";
import { MerchantStatusTag } from "@/components/MerchantStatusTag";
import { normalizeMerchantSummary, sortMerchantsForView } from "@/utils/merchantInsightView";
import { PageLoader } from "@/components/PageLoader";
import { AppShell } from "@/components/AppShell";
import { MerchantSearchInput } from "@/components/MerchantSearchInput";
import { NeoButton } from "@/components/NeoButton";
import { SalesFilterSelect } from "@/components/SalesFilterSelect";
import { useAuth } from "@/context/AuthContext";
import { merchantsNavLabel } from "@/config/navigation";
import type { SalesFilter } from "@/utils/salesFilter";

interface MerchantsPageProps {
  onOpenMerchant: (id: number) => void;
  initialViewSort?: MerchantListSortKey;
  initialSalesFilter?: SalesFilter;
}

type SortKey =
  | "viewMonthAmount"
  | "viewPrevMonthAmount"
  | "viewMomPercent"
  | "dailyAvgChangePercent"
  | "cardLimitPercent"
  | "scanLimitPercent";

type SortDir = "asc" | "desc";

const INSIGHT_SORT_BUTTONS: MerchantListSortKey[] = [
  "lastMonthAmount",
  "newSilent",
  "declining",
  "rising",
  "unreadAlerts",
];

const INSIGHT_SORT_LABELS: Record<MerchantListSortKey, string> = {
  lastMonthAmount: "所選月交易",
  newSilent: "新沉默",
  declining: "下跌中",
  rising: "上漲",
  unreadAlerts: "預警跟進",
};

const LIMIT_SORT_KEYS = new Set<SortKey>(["cardLimitPercent", "scanLimitPercent"]);

const VIEW_SORT_HINT: Record<MerchantListSortKey, string> = {
  lastMonthAmount: "按所選月交易額從高到低",
  newSilent: "新沉默商戶 · 按上月額排序",
  declining: "下跌中 · 按跌幅從大到小",
  rising: "上漲 · 按漲幅從大到小",
  unreadAlerts: "有未跟進預警 · 跟進明細見「交易預警」",
};

function primaryAmountViewLabel(isCurrentMonth: boolean, monthLabel: string): string {
  if (isCurrentMonth) return "本月交易";
  return monthLabel ? `${monthLabel}交易` : "所選月交易";
}

function primaryAmountViewHint(isCurrentMonth: boolean, monthLabel: string): string {
  if (isCurrentMonth) return "全部商戶 · 按本月交易額（截至昨日）從高到低";
  return monthLabel
    ? `全部商戶 · 按${monthLabel}交易額從高到低`
    : "全部商戶 · 按所選月交易額從高到低";
}

function matchMerchant(query: string, merchant: MerchantSummary): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (String(merchant.id).includes(q)) return true;
  if (merchant.name.toLowerCase().includes(q)) return true;
  if (merchant.merchantCode?.toLowerCase().includes(q)) return true;
  return false;
}

function matchSalesFilter(merchant: MerchantSummary, filter: SalesFilter, leaderUserId?: number): boolean {
  if (filter === "all") return true;
  if (filter === "self") return merchant.salesUserId === leaderUserId;
  if (filter === "unassigned") return merchant.salesUserId == null;
  return merchant.salesUserId === filter;
}

function compareNullableNumber(
  a: number | null,
  b: number | null,
  dir: SortDir
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return dir === "desc" ? b - a : a - b;
}

function sortMerchants(rows: MerchantSummary[], key: SortKey, dir: SortDir): MerchantSummary[] {
  const sorted = [...rows];
  sorted.sort((a, b) => {
    switch (key) {
      case "viewMonthAmount":
        return dir === "desc" ? b.viewMonthAmount - a.viewMonthAmount : a.viewMonthAmount - b.viewMonthAmount;
      case "viewPrevMonthAmount":
        return dir === "desc"
          ? b.viewPrevMonthAmount - a.viewPrevMonthAmount
          : a.viewPrevMonthAmount - b.viewPrevMonthAmount;
      case "viewMomPercent":
        return compareNullableNumber(a.viewMomPercent, b.viewMomPercent, dir);
      case "dailyAvgChangePercent":
        return compareNullableNumber(a.dailyAvgChangePercent, b.dailyAvgChangePercent, dir);
      case "cardLimitPercent":
        return compareNullableNumber(a.cardLimitPercent, b.cardLimitPercent, dir);
      case "scanLimitPercent":
        return compareNullableNumber(a.scanLimitPercent, b.scanLimitPercent, dir);
      default:
        return 0;
    }
  });
  return sorted;
}

function MonthMomChange({ value }: { value: number | null }) {
  if (value === null) {
    return <span className="muted">—</span>;
  }
  const up = value >= 0;
  return (
    <span className={`change-pill ${up ? "up" : "down"}`} title="所選月整月總額 vs 上一月">
      {up ? "↑" : "↓"} {value > 0 ? "+" : ""}
      {formatChangePercent(value)}%
    </span>
  );
}

function DailyAvgChange({ value, lastMonthAmount }: { value: number | null; lastMonthAmount?: number }) {
  if (value === null) {
    return <span className="muted">—</span>;
  }
  const up = value >= 0;
  const baselineHint =
    lastMonthAmount !== undefined ? dailyAvgBaselineHint(lastMonthAmount) : undefined;
  return (
    <span
      className={`change-pill ${up ? "up" : "down"}`}
      title={baselineHint ?? "本月日均 vs 上月日均"}
    >
      {up ? "↑ 上漲" : "↓ 下跌"} {value > 0 ? "+" : ""}
      {formatChangePercent(value)}%
    </span>
  );
}

const LIMIT_WARN_PERCENT = 75;
const LIMIT_DANGER_PERCENT = 90;

function limitPercentLevel(percent: number | null): "none" | "ok" | "warn" | "danger" {
  if (percent === null) return "none";
  if (percent >= LIMIT_DANGER_PERCENT) return "danger";
  if (percent >= LIMIT_WARN_PERCENT) return "warn";
  return "ok";
}

function merchantLimitRowLevel(m: MerchantSummary): "none" | "warn" | "danger" {
  const card = limitPercentLevel(m.cardLimitPercent);
  const scan = limitPercentLevel(m.scanLimitPercent);
  if (card === "danger" || scan === "danger") return "danger";
  if (card === "warn" || scan === "warn") return "warn";
  return "none";
}

function LimitPercent({
  percent,
  used,
  limit,
  label,
}: {
  percent: number | null;
  used: number;
  limit: number | null;
  label: string;
}) {
  if (percent === null) {
    return <span className="muted" title={limit == null ? "尚未導入額度" : "額度為 0"}>—</span>;
  }
  const level = limitPercentLevel(percent);
  const hint =
    level === "danger"
      ? " · 建議盡快申請提額"
      : level === "warn"
        ? " · 建議提前申請提額"
        : "";
  return (
    <span
      className={`limit-pct limit-pct--${level}`}
      title={`${label}：${formatHkd(used)} / ${formatHkd(limit ?? 0)}${hint}`}
    >
      {formatChangePercent(percent)}%
    </span>
  );
}

function SortableTh({
  label,
  sortKey,
  activeKey,
  dir,
  onSort,
  title,
}: {
  label: string;
  sortKey: SortKey;
  activeKey: SortKey;
  dir: SortDir;
  onSort: (key: SortKey) => void;
  title?: string;
}) {
  const active = activeKey === sortKey;
  return (
    <th>
      <button
        type="button"
        className={`th-sort-btn${active ? " th-sort-btn--active" : ""}`}
        onClick={() => onSort(sortKey)}
        title={title ?? (active ? (dir === "desc" ? "由高到低，點擊改為由低到高" : "由低到高，點擊改為由高到低") : "點擊排序")}
        aria-sort={active ? (dir === "desc" ? "descending" : "ascending") : "none"}
      >
        <span>{label}</span>
        <span className="th-sort-icon" aria-hidden>
          {active ? (dir === "desc" ? "↓" : "↑") : "↕"}
        </span>
      </button>
    </th>
  );
}

export function MerchantsPage({
  onOpenMerchant,
  initialViewSort,
  initialSalesFilter,
}: MerchantsPageProps) {
  const { user } = useAuth();
  const [merchants, setMerchants] = useState<MerchantSummary[]>([]);
  const [leaderTeam, setLeaderTeam] = useState<TigerTeamSalesRow[]>([]);
  const [listMeta, setListMeta] = useState<MerchantsListMeta | null>(null);
  /** 僅在用戶切換月份時設置；初次載入走後端預設月 */
  const [monthYm, setMonthYm] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [salesFilter, setSalesFilter] = useState<SalesFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("viewMonthAmount");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [viewSort, setViewSort] = useState<MerchantListSortKey>("lastMonthAmount");

  const isAdmin = user?.role === "admin";
  const isLeader = user?.role === "leader";
  const isManager = user?.role === "manager";
  const isSales = user?.role === "sales";
  const useInsightToolbar = isSales || isLeader || isManager;
  const showSalesFilter = isAdmin || isLeader || isManager;

  useEffect(() => {
    setViewSort(initialViewSort ?? "lastMonthAmount");
  }, [initialViewSort]);

  useEffect(() => {
    setSalesFilter(initialSalesFilter ?? "all");
  }, [initialSalesFilter]);

  useEffect(() => {
    setLoading(true);
    const query = monthYm ? `?month=${encodeURIComponent(monthYm)}` : "";
    api<MerchantsListMeta & { merchants: MerchantSummary[] }>(`/merchants${query}`)
      .then((data) => {
        setMerchants(data.merchants.map(normalizeMerchantSummary));
        setListMeta(data);
      })
      .finally(() => setLoading(false));
  }, [monthYm]);

  useEffect(() => {
    if (isLeader) {
      api<{ sales: TigerTeamSalesRow[] }>("/leader/team")
        .then((data) => setLeaderTeam(data.sales))
        .catch(() => setLeaderTeam([]));
      return;
    }
    if (isManager) {
      api<{ sales: TigerTeamSalesRow[] }>("/manager/scope")
        .then((data) => setLeaderTeam(data.sales))
        .catch(() => setLeaderTeam([]));
      return;
    }
    setLeaderTeam([]);
  }, [isLeader, isManager]);

  useEffect(() => {
    if (!useInsightToolbar) return;
    document.querySelector(".merchants-insight-table")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [viewSort, useInsightToolbar]);

  const adminSalesOptions = useMemo(() => {
    if (!isAdmin) return [];
    const map = new Map<number | "unassigned", string>();
    for (const m of merchants) {
      if (m.salesUserId == null) {
        map.set("unassigned", "待分配");
      } else {
        map.set(m.salesUserId, m.salesName?.trim() || `用戶 #${m.salesUserId}`);
      }
    }
    return [...map.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "zh-HK"));
  }, [isAdmin, merchants]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const filtered = useMemo(
    () =>
      merchants.filter(
        (m) => matchMerchant(search, m) && matchSalesFilter(m, salesFilter, user?.id)
      ),
    [merchants, search, salesFilter, user?.id]
  );

  const insightCounts = useMemo(() => {
    if (!useInsightToolbar) return null;
    return {
      newSilent: filtered.filter((m) => m.status === "newSilent").length,
      declining: filtered.filter((m) => m.status === "declining").length,
      rising: filtered.filter((m) => m.status === "rising").length,
      unreadAlerts: filtered.filter((m) => m.hasUnreadAlert).length,
    };
  }, [filtered, useInsightToolbar]);

  const displayed = useMemo(() => {
    if (useInsightToolbar) {
      let list = sortMerchantsForView(filtered, viewSort);
      if (LIMIT_SORT_KEYS.has(sortKey)) {
        list = sortMerchants(list, sortKey, sortDir);
      }
      return list;
    }
    return sortMerchants(filtered, sortKey, sortDir);
  }, [filtered, useInsightToolbar, viewSort, sortKey, sortDir]);

  const monthLabel = listMeta?.monthLabel ?? "";
  const prevMonthLabel = listMeta?.prevMonthLabel ?? "";
  const isCurrentMonth = listMeta?.isCurrentMonth ?? false;
  const rankMonth = listMeta?.rankMonth ?? "";

  const primaryAmountLabel = primaryAmountViewLabel(isCurrentMonth, monthLabel);
  const insightSortLabel = (key: MerchantListSortKey) =>
    key === "lastMonthAmount" ? primaryAmountLabel : INSIGHT_SORT_LABELS[key];
  const viewSortHint = insightSortLabel(viewSort);
  const viewSortHintText =
    viewSort === "lastMonthAmount"
      ? primaryAmountViewHint(isCurrentMonth, monthLabel)
      : VIEW_SORT_HINT[viewSort];
  const hasInsightView = useInsightToolbar && viewSort !== "lastMonthAmount";

  const emptyMessage = useMemo(() => {
    if (search.trim() || salesFilter !== "all") {
      return "未找到符合篩選條件的商戶";
    }
    if (hasInsightView) {
      return `暫無符合「${viewSortHint}」條件的商戶`;
    }
    if (isAdmin) {
      return "暫無商戶數據，請先在「後臺管理」導入支付後台導出檔案";
    }
    return "尚無歸屬商戶";
  }, [search, salesFilter, hasInsightView, viewSortHint, isAdmin]);

  const pageTitle = isAdmin
    ? merchantsNavLabel("admin")
    : merchantsNavLabel(isManager ? "manager" : isLeader ? "leader" : "sales");

  const selectedMonthColLabel = isCurrentMonth ? `${monthLabel}截至昨日` : `${monthLabel}交易額`;
  const prevMonthColLabel = `${prevMonthLabel}交易額`;

  const mobileSortOptions = useMemo(() => {
    const base: Array<{ key: SortKey; label: string }> = [
      { key: "viewMonthAmount", label: selectedMonthColLabel },
      { key: "viewPrevMonthAmount", label: prevMonthColLabel },
      { key: "viewMomPercent", label: "環比" },
    ];
    if (isCurrentMonth) {
      base.push(
        { key: "dailyAvgChangePercent", label: "日均環比" },
        { key: "cardLimitPercent", label: "刷卡額度%" },
        { key: "scanLimitPercent", label: "掃碼額度%" }
      );
    }
    return base.flatMap(({ key, label }) => [
      { value: `${key}:desc`, label: `${label} 高→低` },
      { value: `${key}:asc`, label: `${label} 低→高` },
    ]);
  }, [selectedMonthColLabel, prevMonthColLabel, isCurrentMonth]);

  const filterHint = useMemo(() => {
    const parts: string[] = [];
    if (search.trim()) parts.push(`搜尋「${search.trim()}」`);
    if (salesFilter === "self") parts.push("直屬商戶");
    else if (salesFilter === "unassigned") parts.push("待分配");
    else if (typeof salesFilter === "number") {
      const name =
        merchants.find((m) => m.salesUserId === salesFilter)?.salesName ??
        leaderTeam.find((s) => s.id === salesFilter)?.displayName;
      if (name) parts.push(`銷售 ${name}`);
    }
    return parts.length ? ` · ${parts.join(" · ")}` : "";
  }, [search, salesFilter, merchants, leaderTeam]);

  const colSpan =
    7 +
    (useInsightToolbar ? 1 : 0) +
    (isCurrentMonth ? 3 : 0) +
    1;

  return (
    <AppShell
      title={pageTitle}
      subtitle={
        rankMonth
          ? `共 ${merchants.length} 家 · 顯示 ${displayed.length} 家${filterHint}`
          : undefined
      }
    >
      <section className="panel">
        <div className="merchant-toolbar">
          <label className="merchant-filter-label merchant-month-filter">
            <span className="merchant-filter-label-text">月份</span>
            <div className="merchant-filter-wrap merchant-filter-wrap--wide">
              <select
                className="merchant-filter-select"
                value={monthYm ?? listMeta?.monthYm ?? ""}
                aria-label="選擇統計月份"
                onChange={(e) => setMonthYm(e.target.value)}
                disabled={!listMeta?.selectableMonths.length}
              >
                {(listMeta?.selectableMonths ?? []).map((m) => (
                  <option key={m.ym} value={m.ym}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </label>
          <MerchantSearchInput value={search} onChange={setSearch} />
          <div className="merchant-sort-mobile">
            <label className="merchant-filter-label">
              <span className="merchant-filter-label-text">排序</span>
              <div className="merchant-filter-wrap merchant-filter-wrap--wide">
                <select
                  className="merchant-filter-select"
                  value={`${sortKey}:${sortDir}`}
                  aria-label="商戶列表排序"
                  onChange={(e) => {
                    const [key, dir] = e.target.value.split(":") as [SortKey, SortDir];
                    setSortKey(key);
                    setSortDir(dir);
                  }}
                >
                  {mobileSortOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <span className="merchant-filter-icon" aria-hidden>
                  ↕
                </span>
              </div>
            </label>
          </div>
          {showSalesFilter ? (
            <SalesFilterSelect
              value={salesFilter}
              onChange={setSalesFilter}
              ariaLabel="按所屬銷售篩選"
              showLeaderOptions={isLeader || isManager}
              showAdminOptions={isAdmin}
              leaderDisplayName={user?.displayName}
              leaderTeam={leaderTeam}
              adminSalesOptions={adminSalesOptions}
            />
          ) : null}
          {search.trim() || salesFilter !== "all" ? (
            <button
              type="button"
              className="btn btn-sm btn-brutalist-clear"
              onClick={() => {
                setSearch("");
                setSalesFilter("all");
              }}
            >
              清除篩選
            </button>
          ) : null}
        </div>

        {monthLabel ? (
          <div className="merchant-list-period">
            <p className="merchant-list-period-title">
              統計區間：<strong>{selectedMonthColLabel}</strong>
              {isCurrentMonth ? (
                <span className="merchant-list-period-note"> · 本月口徑截至昨日</span>
              ) : (
                <span className="merchant-list-period-note"> · 對比 {prevMonthColLabel}</span>
              )}
            </p>
            {isCurrentMonth ? (
              <p className="merchant-list-period-sub muted">
                本月列表另顯示日均環比與額度使用（75% 標黃、90% 標紅）
              </p>
            ) : null}
          </div>
        ) : null}
        {useInsightToolbar && (
          <>
            <div className="detail-tabs sales-rank-tabs merchant-list-view-tabs">
              {INSIGHT_SORT_BUTTONS.map((sortKey) => {
                const count =
                  sortKey === "newSilent"
                    ? insightCounts?.newSilent
                    : sortKey === "declining"
                      ? insightCounts?.declining
                      : sortKey === "rising"
                        ? insightCounts?.rising
                        : sortKey === "unreadAlerts"
                          ? insightCounts?.unreadAlerts
                          : undefined;
                return (
                  <button
                    key={sortKey}
                    type="button"
                    className={`detail-tab ${viewSort === sortKey ? "active" : ""}`}
                    onClick={() => setViewSort(sortKey)}
                  >
                    {insightSortLabel(sortKey)}
                    {count !== undefined ? ` (${count})` : ""}
                  </button>
                );
              })}
            </div>
            <p className="merchant-list-view-hint muted">
              當前視圖：<strong>{viewSortHint}</strong> · {viewSortHintText}
            </p>
          </>
        )}
        {loading ? (
          <PageLoader block />
        ) : (
          <div className="table-wrap table-wrap--stack merchants-insight-table">
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>商戶編號</th>
                  <th>商戶名稱</th>
                  <th>所屬銷售</th>
                  {useInsightToolbar ? (
                    <th className={viewSort === "lastMonthAmount" ? "sort-col-active" : undefined}>
                      {selectedMonthColLabel}
                    </th>
                  ) : (
                    <SortableTh
                      label={selectedMonthColLabel}
                      sortKey="viewMonthAmount"
                      activeKey={sortKey}
                      dir={sortDir}
                      onSort={handleSort}
                    />
                  )}
                  <SortableTh
                    label={prevMonthColLabel}
                    sortKey="viewPrevMonthAmount"
                    activeKey={sortKey}
                    dir={sortDir}
                    onSort={handleSort}
                  />
                  <SortableTh
                    label="環比"
                    sortKey="viewMomPercent"
                    activeKey={sortKey}
                    dir={sortDir}
                    onSort={handleSort}
                    title="所選月總額 vs 上一月"
                  />
                  {isCurrentMonth ? (
                    useInsightToolbar ? (
                      <th
                        className={
                          viewSort === "declining" || viewSort === "rising" ? "sort-col-active" : undefined
                        }
                      >
                        日均環比
                      </th>
                    ) : (
                      <SortableTh
                        label="日均環比"
                        sortKey="dailyAvgChangePercent"
                        activeKey={sortKey}
                        dir={sortDir}
                        onSort={handleSort}
                        title="本月日均 vs 上月日均"
                      />
                    )
                  ) : null}
                  {useInsightToolbar ? <th>狀態</th> : null}
                  {isCurrentMonth ? (
                    <>
                      <SortableTh
                        label="刷卡額度%"
                        sortKey="cardLimitPercent"
                        activeKey={sortKey}
                        dir={sortDir}
                        onSort={handleSort}
                        title="本月刷卡交易額 ÷ 刷卡單月額度"
                      />
                      <SortableTh
                        label="掃碼額度%"
                        sortKey="scanLimitPercent"
                        activeKey={sortKey}
                        dir={sortDir}
                        onSort={handleSort}
                        title="本月掃碼交易額 ÷ 掃碼單月額度"
                      />
                    </>
                  ) : null}
                  <th className="data-table-actions" aria-label="操作" />
                </tr>
              </thead>
              <tbody key={useInsightToolbar ? viewSort : `${sortKey}:${sortDir}`}>
                {displayed.length === 0 ? (
                  <tr>
                    <td colSpan={colSpan} className="data-table-empty muted" style={{ textAlign: "center", padding: 32 }}>
                      {emptyMessage}
                    </td>
                  </tr>
                ) : (
                  displayed.map((m, i) => {
                    const rowLevel = merchantLimitRowLevel(m);
                    const insightHighlight =
                      useInsightToolbar &&
                      (m.status === "newSilent" || m.status === "declining" || m.hasUnreadAlert);
                    return (
                      <tr
                        key={m.id}
                        className={
                          insightHighlight
                            ? "tiger-row--alert"
                            : rowLevel === "danger"
                              ? "merchant-row--limit-danger"
                              : rowLevel === "warn"
                                ? "merchant-row--limit-warn"
                                : undefined
                        }
                      >
                        <td className="rank-cell" data-label="#">
                          {i + 1}
                        </td>
                        <td className="merchant-code-cell" data-label="商戶編號">
                          {m.merchantCode || "—"}
                        </td>
                        <td data-label="商戶名稱">
                          <strong>{m.name}</strong>
                        </td>
                        <td data-label="所屬銷售">{m.salesName ?? "—"}</td>
                        <td className="amount-cell" data-label={selectedMonthColLabel}>
                          {formatHkd(m.viewMonthAmount)}
                        </td>
                        <td className="amount-cell" data-label={prevMonthColLabel}>
                          {formatHkd(m.viewPrevMonthAmount)}
                        </td>
                        <td data-label="環比">
                          <MonthMomChange value={m.viewMomPercent} />
                        </td>
                        {isCurrentMonth ? (
                          <td data-label="日均環比">
                            <DailyAvgChange
                              value={m.dailyAvgChangePercent}
                              lastMonthAmount={m.lastMonthAmount}
                            />
                          </td>
                        ) : null}
                        {useInsightToolbar ? (
                          <td data-label="狀態">
                            <MerchantStatusTag
                              status={m.status}
                              unreadAlertPeriods={m.unreadAlertPeriods}
                            />
                          </td>
                        ) : null}
                        {isCurrentMonth ? (
                          <>
                            <td data-label="刷卡額度%">
                              <LimitPercent
                                percent={m.cardLimitPercent}
                                used={m.mtdCardAmount}
                                limit={m.cardLimit}
                                label="刷卡"
                              />
                            </td>
                            <td data-label="掃碼額度%">
                              <LimitPercent
                                percent={m.scanLimitPercent}
                                used={m.mtdScanAmount}
                                limit={m.scanLimit}
                                label="掃碼"
                              />
                            </td>
                          </>
                        ) : null}
                        <td className="data-table-actions" data-label="操作">
                          <NeoButton
                            size="xs"
                            className="neo-button--solid-blue"
                            onClick={() => onOpenMerchant(m.id)}
                          >
                            詳情 →
                          </NeoButton>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppShell>
  );
}
