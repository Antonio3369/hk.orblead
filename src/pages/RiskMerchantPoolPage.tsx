import { Fragment, useEffect, useState } from "react";
import { api } from "@/api/client";
import { AppShell } from "@/components/AppShell";
import { PageLoader } from "@/components/PageLoader";
import {
  MerchantRecent14DayTxnsTable,
  type Recent14DayTxnRow,
} from "@/components/MerchantRecent14DayTxnsTable";
import { useAuth } from "@/context/AuthContext";

interface PoolEntry {
  id: number;
  merchantId: number;
  merchantName: string;
  merchantCode: string | null;
  salesUserId: number | null;
  salesName: string;
  addedAt: string;
  addNote: string | null;
  canRemove: boolean;
}

function formatPoolAddNote(note: string | null | undefined): string {
  const text = note?.trim();
  return text ? text : "—";
}

interface RiskMerchantPoolPageProps {
  onOpenMerchant: (id: number) => void;
}

export function RiskMerchantPoolPage({ onOpenMerchant }: RiskMerchantPoolPageProps) {
  const { user } = useAuth();
  const [entries, setEntries] = useState<PoolEntry[]>([]);
  const [rangeLabel, setRangeLabel] = useState("");
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [txnCache, setTxnCache] = useState<Record<number, Recent14DayTxnRow[]>>({});
  const [txnLoading, setTxnLoading] = useState<Record<number, boolean>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  const loadList = () => {
    setLoading(true);
    api<{ entries: PoolEntry[]; rangeLabel: string }>("/risk-merchant-pool")
      .then((data) => {
        setEntries(data.entries);
        setRangeLabel(data.rangeLabel);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadList();
  }, []);

  const showSalesColumn = user?.role === "admin" || user?.role === "leader" || user?.role === "manager";

  const toggleDetails = async (merchantId: number) => {
    const next = !expanded[merchantId];
    setExpanded((prev) => ({ ...prev, [merchantId]: next }));
    if (next && !txnCache[merchantId] && !txnLoading[merchantId]) {
      setTxnLoading((prev) => ({ ...prev, [merchantId]: true }));
      try {
        const data = await api<{ transactions: Recent14DayTxnRow[] }>(
          `/risk-merchant-pool/${merchantId}/transactions`
        );
        setTxnCache((prev) => ({ ...prev, [merchantId]: data.transactions }));
      } catch {
        setTxnCache((prev) => ({ ...prev, [merchantId]: [] }));
      } finally {
        setTxnLoading((prev) => ({ ...prev, [merchantId]: false }));
      }
    }
  };

  const removeEntry = async (entry: PoolEntry) => {
    if (!entry.canRemove) return;
    if (!window.confirm(`確定移出「${entry.merchantName}」？`)) return;
    setActionError(null);
    try {
      await api(`/risk-merchant-pool/${entry.id}`, { method: "DELETE" });
      setExpanded((prev) => {
        const n = { ...prev };
        delete n[entry.merchantId];
        return n;
      });
      setTxnCache((prev) => {
        const n = { ...prev };
        delete n[entry.merchantId];
        return n;
      });
      loadList();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "移出失敗，請稍後重試");
    }
  };

  const colSpan = showSalesColumn ? 6 : 5;

  return (
    <AppShell
      title="風險商戶池"
      subtitle={`人為監控 · 交易明細為近 14 日（不含今天）${rangeLabel ? ` · ${rangeLabel}` : ""}`}
    >
      <section className="panel">
        {actionError ? <p className="form-error">{actionError}</p> : null}
        <p className="panel-desc">
          由銷售、主管、經理或管理員手動加入；僅<strong>加入者本人</strong>可移出。
          可見範圍按「誰加的」劃分：銷售僅見自己加的；主管另見團隊銷售所加（主管自己加的不對隊員展示）；
          經理見管轄範圍內所加；管理員見全部。經理或管理員加入的記錄，下級在<strong>已有商戶查看權</strong>時可見條目本身。
        </p>

        {loading ? (
          <PageLoader block />
        ) : entries.length === 0 ? (
          <div className="empty-state">
            <p>風險商戶池暫無商戶</p>
            <p className="muted" style={{ marginTop: 8, fontSize: "0.85rem" }}>
              在商戶詳情頁點擊「加入風險商戶池」即可加入
            </p>
          </div>
        ) : (
          <div className="table-wrap table-wrap--stack">
            <table className="data-table">
              <thead>
                <tr>
                  <th>商戶編號</th>
                  <th>商戶名稱</th>
                  {showSalesColumn ? <th>歸屬銷售</th> : null}
                  <th>移入原因</th>
                  <th>加入時間</th>
                  <th className="data-table-actions" aria-label="操作" />
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <Fragment key={e.id}>
                    <tr className="txn-fail-row">
                      <td className="merchant-code-cell" data-label="商戶編號">
                        {e.merchantCode || "—"}
                      </td>
                      <td data-label="商戶名稱">
                        <strong>{e.merchantName}</strong>
                      </td>
                      {showSalesColumn ? <td data-label="歸屬銷售">{e.salesName}</td> : null}
                      <td data-label="移入原因" className="risk-pool-reason-cell">
                        {formatPoolAddNote(e.addNote)}
                      </td>
                      <td
                        data-label="加入時間"
                        style={{ color: "var(--text-secondary)", whiteSpace: "nowrap" }}
                      >
                        {new Date(e.addedAt).toLocaleString("zh-HK")}
                      </td>
                      <td className="txn-fail-actions data-table-actions" data-label="操作">
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => void toggleDetails(e.merchantId)}
                        >
                          {expanded[e.merchantId] ? "收起 ▾" : "交易明細 ▸"}
                        </button>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => onOpenMerchant(e.merchantId)}
                        >
                          商戶 →
                        </button>
                        {e.canRemove ? (
                          <button
                            type="button"
                            className="link-btn"
                            style={{ color: "var(--danger)" }}
                            onClick={() => void removeEntry(e)}
                          >
                            移出
                          </button>
                        ) : null}
                      </td>
                    </tr>
                    {expanded[e.merchantId] ? (
                      <tr className="txn-fail-detail-row">
                        <td colSpan={colSpan}>
                          {txnLoading[e.merchantId] ? (
                            <PageLoader block />
                          ) : (
                            <MerchantRecent14DayTxnsTable rows={txnCache[e.merchantId] ?? []} />
                          )}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppShell>
  );
}