/** 商戶詳情：本月截至昨日交易成功／失敗筆數與占比（與渠道占比時間窗一致） */

import { db } from "./db.js";
import { getMtdThroughYesterdayLabel } from "./analytics.js";
import { getMtdThroughYesterdayRange } from "./calendarMonth.js";

/** transactions 表成功消費筆：名稱含「消費／消费」，且金額為正（排除退款等） */
export const CONSUMPTION_TXN_NAME_SQL = `(INSTR(t.txn_name, '消費') > 0 OR INSTR(t.txn_name, '消费') > 0)`;

/**
 * card_failure_events 中計入「交易失敗」的狀態。
 * 排除：退款失败、退款预处理失败、撤销失败、撤销预处理失败及簡繁「撤銷」類失敗。
 */
export function isMerchantMtdTransactionFailureStatus(status: string): boolean {
  const s = status.trim();
  if (!s) return false;
  if (s.includes("退款")) return false;
  if (s.includes("撤销") || s.includes("撤銷")) return false;
  return s === "交易失败" || s === "交易失敗" || s === "失败" || s === "失敗";
}

export const CARD_TXN_FAILURE_STATUS_SQL = `(
  TRIM(f.status) IN ('交易失败', '交易失敗', '失败', '失敗')
)`;

export interface MerchantTxnOutcomeSnapshot {
  mtdLabel: string;
  successCount: number;
  failureCount: number;
  successPercent: number | null;
  failurePercent: number | null;
}

function outcomePercents(success: number, failure: number): {
  successPercent: number | null;
  failurePercent: number | null;
} {
  const total = success + failure;
  if (total <= 0) {
    return { successPercent: null, failurePercent: null };
  }
  const successPercent = Math.round((success / total) * 1000) / 10;
  const failurePercent = Math.round((failure / total) * 1000) / 10;
  return { successPercent, failurePercent };
}

export function getMerchantTxnOutcomeMtd(merchantId: number): MerchantTxnOutcomeSnapshot {
  const mtd = getMtdThroughYesterdayRange();

  const successRow = db
    .prepare(
      `SELECT COUNT(*) as c
       FROM transactions t
       WHERE t.merchant_id = ?
         AND substr(t.txn_time, 1, 10) >= ?
         AND substr(t.txn_time, 1, 10) <= ?
         AND t.amount > 0
         AND ${CONSUMPTION_TXN_NAME_SQL}`
    )
    .get(merchantId, mtd.start, mtd.end) as { c: number };

  const failureRow = db
    .prepare(
      `SELECT COUNT(*) as c
       FROM card_failure_events f
       WHERE f.merchant_id = ?
         AND substr(f.txn_time, 1, 10) >= ?
         AND substr(f.txn_time, 1, 10) <= ?
         AND ${CARD_TXN_FAILURE_STATUS_SQL}`
    )
    .get(merchantId, mtd.start, mtd.end) as { c: number };

  const successCount = successRow?.c ?? 0;
  const failureCount = failureRow?.c ?? 0;
  const { successPercent, failurePercent } = outcomePercents(successCount, failureCount);

  return {
    mtdLabel: getMtdThroughYesterdayLabel(),
    successCount,
    failureCount,
    successPercent,
    failurePercent,
  };
}