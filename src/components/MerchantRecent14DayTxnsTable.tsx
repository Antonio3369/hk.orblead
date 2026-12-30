import { formatHkd } from "@/api/client";

export interface Recent14DayTxnRow {
  id: string;
  txnTime: string;
  txnName: string;
  status: string;
  cardRegion: string;
  orderNo: string | null;
  amount: number;
  isFailure: boolean;
}

interface MerchantRecent14DayTxnsTableProps {
  rows: Recent14DayTxnRow[];
  emptyHint?: string;
}

export function MerchantRecent14DayTxnsTable({
  rows,
  emptyHint = "此區間暫無交易記錄",
}: MerchantRecent14DayTxnsTableProps) {
  if (rows.length === 0) {
    return <p className="muted" style={{ margin: 0 }}>{emptyHint}</p>;
  }

  return (
    <div className="table-wrap">
      <table className="data-table data-table-compact">
        <thead>
          <tr>
            <th>時間</th>
            <th>交易</th>
            <th>狀態</th>
            <th>卡歸屬地</th>
            <th>訂單號</th>
            <th>金額</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id}>
              <td style={{ whiteSpace: "nowrap", color: "var(--text-secondary)" }}>
                {new Date(o.txnTime).toLocaleString("zh-HK")}
              </td>
              <td>{o.txnName}</td>
              <td>
                {o.isFailure ? (
                  <span className="status-fail">{o.status}</span>
                ) : (
                  <span>{o.status}</span>
                )}
              </td>
              <td>{o.cardRegion}</td>
              <td style={{ fontSize: "0.8rem" }}>{o.orderNo ?? "—"}</td>
              <td className="amount-cell">{o.amount ? formatHkd(o.amount) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}