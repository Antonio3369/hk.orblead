/** 商戶最近 14 日交易（不含今天）：成功/失敗/撤銷/退款合一列表 */

import { db } from "./db.js";

export const RECENT_TXN_WINDOW_DAYS = 14;

export interface RecentMerchantTransaction {
  id: string;
  txnTime: string;
  txnName: string;
  status: string;
  cardRegion: string;
  orderNo: string | null;
  amount: number;
  isFailure: boolean;
}

function formatLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** 不含今天：昨日往前連續 14 個自然日 */
export function getRecent14DayTxnRange(): { start: string; end: string; label: string } {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const startDay = new Date(today);
  startDay.setDate(startDay.getDate() - RECENT_TXN_WINDOW_DAYS);

  const start = formatLocalYmd(startDay);
  const end = formatLocalYmd(yesterday);
  const label = `${start} 至 ${end}`;
  return { start, end, label };
}

export function parseStatusFromDetail(detail: string | null | undefined): string | null {
  if (!detail) return null;
  const simplified = detail.replace(/\s/g, "");
  const m =
    simplified.match(/状态:([^|]+)/) ??
    simplified.match(/狀態:([^|]+)/) ??
    detail.match(/状态:([^|]+)/) ??
    detail.match(/狀態:([^|]+)/);
  return m ? m[1].trim() : null;
}

function parseCardRegionFromDetail(detail: string | null | undefined): string | null {
  if (!detail) return null;
  const m =
    detail.match(/卡归属地:([^|]+)/) ??
    detail.match(/卡歸屬地:([^|]+)/) ??
    detail.match(/卡归属地:([^|]+)/);
  return m ? m[1].trim() : null;
}

export function listMerchantRecent14DayTransactions(merchantId: number): {
  range: { start: string; end: string; label: string };
  transactions: RecentMerchantTransaction[];
} {
  const range = getRecent14DayTxnRange();

  const txnRows = db
    .prepare(
      `SELECT id, txn_name, txn_time, amount, detail, order_no, card_region
       FROM transactions
       WHERE merchant_id = ? AND substr(txn_time, 1, 10) >= ? AND substr(txn_time, 1, 10) <= ?
       ORDER BY txn_time DESC`
    )
    .all(merchantId, range.start, range.end) as Array<{
    id: number;
    txn_name: string;
    txn_time: string;
    amount: number;
    detail: string | null;
    order_no: string | null;
    card_region: string | null;
  }>;

  const failRows = db
    .prepare(
      `SELECT id, txn_name, txn_time, amount, status, card_region, order_no, detail
       FROM card_failure_events
       WHERE merchant_id = ? AND substr(txn_time, 1, 10) >= ? AND substr(txn_time, 1, 10) <= ?
       ORDER BY txn_time DESC`
    )
    .all(merchantId, range.start, range.end) as Array<{
    id: number;
    txn_name: string;
    txn_time: string;
    amount: number;
    status: string;
    card_region: string | null;
    order_no: string | null;
    detail: string | null;
  }>;

  const merged: RecentMerchantTransaction[] = [];

  for (const r of txnRows) {
    const status = parseStatusFromDetail(r.detail) ?? "—";
    merged.push({
      id: `t-${r.id}`,
      txnTime: r.txn_time,
      txnName: r.txn_name,
      status,
      cardRegion: r.card_region?.trim() || parseCardRegionFromDetail(r.detail) || "—",
      orderNo: r.order_no,
      amount: r.amount,
      isFailure: false,
    });
  }

  for (const r of failRows) {
    merged.push({
      id: `f-${r.id}`,
      txnTime: r.txn_time,
      txnName: r.txn_name,
      status: r.status,
      cardRegion: r.card_region?.trim() || parseCardRegionFromDetail(r.detail) || "—",
      orderNo: r.order_no,
      amount: r.amount,
      isFailure: true,
    });
  }

  merged.sort((a, b) => b.txnTime.localeCompare(a.txnTime));

  return { range, transactions: merged };
}