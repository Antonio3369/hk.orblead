import { Fragment, useEffect, useState } from "react";
import { api } from "@/api/client";
import { AppShell } from "@/components/AppShell";
import { PageLoader } from "@/components/PageLoader";
import {
  MerchantRecent14DayTxnsTable,
  type Recent14DayTxnRow,
} from "@/components/MerchantRecent14DayTxnsTable";
import { RiskPoolConfirmDialog } from "@/components/RiskPoolConfirmDialog";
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
  const [removeTarget, setRemoveTarget] = useState<PoolEntry | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);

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
    setActionError(null);
    setRemoveBusy(true);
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
      setRemoveTarget(null);
      loadList();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "移出失敗，請稍後重試");
    } finally {
      setRemoveBusy(false);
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
                            onClick={() => setRemoveTarget(e)}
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

      <RiskPoolConfirmDialog
        open={removeTarget != null}
        title="確認移出"
        body={
          removeTarget
            ? `確定將「${removeTarget.merchantName}」移出風險商戶池？`
            : ""
        }
        busy={removeBusy}
        confirmLabel="確認移出"
        confirmClassName="btn btn-risk-action"
        onCancel={() => {
          if (!removeBusy) setRemoveTarget(null);
        }}
        onConfirm={() => {
          if (removeTarget) void removeEntry(removeTarget);
        }}
      />
    </AppShell>
  );
}