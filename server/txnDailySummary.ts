import { db, runTransaction } from "./db.js";
import { dayAfterYmd } from "./calendarMonth.js";

export const SUMMARY_TABLE = "merchant_txn_daily_summary";

export type MerchantDayKey = { merchantId: number; day: string };

function roundAmount(amount: number): number {
  return Math.round(amount * 100) / 100;
}

export function txnTimeToDay(txnTime: string): string {
  return txnTime.slice(0, 10);
}

export function initTxnDailySummarySchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${SUMMARY_TABLE} (
      merchant_id INTEGER NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
      day TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      txn_count INTEGER NOT NULL DEFAULT 0,
      card_amount REAL NOT NULL DEFAULT 0,
      scan_amount REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (merchant_id, day)
    );
    CREATE INDEX IF NOT EXISTS idx_merchant_txn_daily_day ON ${SUMMARY_TABLE}(day);
    CREATE INDEX IF NOT EXISTS idx_transactions_txn_time ON transactions(txn_time);
    CREATE TABLE IF NOT EXISTS txn_daily_summary_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
}

function aggregateInsertSql(whereClause: string): string {
  return `
    INSERT INTO ${SUMMARY_TABLE} (merchant_id, day, amount, txn_count, card_amount, scan_amount)
    SELECT merchant_id,
      substr(txn_time, 1, 10) as day,
      COALESCE(SUM(amount), 0) as amount,
      COUNT(*) as txn_count,
      COALESCE(SUM(CASE WHEN payment_channel = 'card' THEN amount ELSE 0 END), 0) as card_amount,
      COALESCE(SUM(CASE WHEN payment_channel = 'scan' THEN amount ELSE 0 END), 0) as scan_amount
    FROM transactions
    WHERE ${whereClause}
    GROUP BY merchant_id, day`;
}

/** Full rebuild from transactions (replace import or empty summary on existing DB). */
export function rebuildAllTxnDailySummaries(): void {
  db.exec(`DELETE FROM ${SUMMARY_TABLE}`);
  db.exec(aggregateInsertSql("1=1"));
  setMeta("rebuilt_at", new Date().toISOString());
}

/** Recompute summary rows for calendar days touched by new/changed transactions. */
export function recomputeTxnDailySummariesForDays(days: string[]): void {
  const unique = [...new Set(days.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))];
  if (unique.length === 0) return;

  for (const day of unique) {
    const start = day;
    const endExclusive = dayAfterYmd(day);
    db.prepare(`DELETE FROM ${SUMMARY_TABLE} WHERE day = ?`).run(day);
    db.prepare(
      aggregateInsertSql(`txn_time >= ? AND txn_time < ?`)
    ).run(start, endExclusive);
  }
}

export function recomputeTxnDailySummariesAfterImport(
  mode: "replace" | "append",
  affectedDays: string[]
): void {
  if (mode === "replace") {
    rebuildAllTxnDailySummaries();
    return;
  }
  recomputeTxnDailySummariesForDays(affectedDays);
}

/** If transactions exist but summary is empty, build once (existing deployments). */
export function ensureTxnDailySummaryBackfill(): void {
  const txnCount = (db.prepare(`SELECT COUNT(*) as c FROM transactions`).get() as { c: number }).c;
  if (txnCount === 0) return;
  const summaryCount = (
    db.prepare(`SELECT COUNT(*) as c FROM ${SUMMARY_TABLE}`).get() as { c: number }
  ).c;
  if (summaryCount > 0) return;
  console.log(`[txnDailySummary] Empty summary on DB with ${txnCount} transactions — full rebuild…`);
  const t0 = Date.now();
  rebuildAllTxnDailySummaries();
  console.log(`[txnDailySummary] Rebuild done in ${Math.round(Date.now() - t0)}ms`);
}

function setMeta(key: string, value: string): void {
  db.prepare(
    `INSERT INTO txn_daily_summary_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value);
}

export function summaryRowCount(): number {
  return (db.prepare(`SELECT COUNT(*) as c FROM ${SUMMARY_TABLE}`).get() as { c: number }).c;
}

/** Company / scoped aggregates from summary (no transactions scan). */
export function querySummaryTotalsForDayRange(
  startDayInclusive: string,
  endDayInclusive: string,
  merchantAccessSql: string,
  accessParams: number[]
): { totalAmount: number; txnCount: number; merchantCount: number } {
  const sql = `SELECT COALESCE(SUM(s.amount), 0) as totalAmount,
      COALESCE(SUM(s.txn_count), 0) as txnCount,
      COUNT(DISTINCT CASE WHEN s.txn_count > 0 THEN m.id END) as merchantCount
    FROM ${SUMMARY_TABLE} s
    JOIN merchants m ON m.id = s.merchant_id
    WHERE s.day >= ? AND s.day <= ? ${merchantAccessSql}`;
  const row = db.prepare(sql).get(startDayInclusive, endDayInclusive, ...accessParams) as {
    totalAmount: number;
    txnCount: number;
    merchantCount: number;
  };
  return {
    totalAmount: roundAmount(row.totalAmount),
    txnCount: row.txnCount,
    merchantCount: row.merchantCount,
  };
}

/** Half-open [startDay, endDayExclusive) on calendar days. */
export function querySummaryTotalsForHalfOpenDays(
  startDayInclusive: string,
  endDayExclusive: string,
  merchantAccessSql: string,
  accessParams: number[]
): { totalAmount: number; txnCount: number; merchantCount: number } {
  const sql = `SELECT COALESCE(SUM(s.amount), 0) as totalAmount,
      COALESCE(SUM(s.txn_count), 0) as txnCount,
      COUNT(DISTINCT CASE WHEN s.txn_count > 0 THEN m.id END) as merchantCount
    FROM ${SUMMARY_TABLE} s
    JOIN merchants m ON m.id = s.merchant_id
    WHERE s.day >= ? AND s.day < ? ${merchantAccessSql}`;
  const row = db.prepare(sql).get(startDayInclusive, endDayExclusive, ...accessParams) as {
    totalAmount: number;
    txnCount: number;
    merchantCount: number;
  };
  return {
    totalAmount: roundAmount(row.totalAmount),
    txnCount: row.txnCount,
    merchantCount: row.merchantCount,
  };
}

export function querySummaryDailyMap(
  startDayInclusive: string,
  endDayInclusive: string,
  merchantAccessSql: string,
  accessParams: number[]
): Map<string, { totalAmount: number; txnCount: number }> {
  const sql = `SELECT s.day as day,
      COALESCE(SUM(s.amount), 0) as totalAmount,
      COALESCE(SUM(s.txn_count), 0) as txnCount
    FROM ${SUMMARY_TABLE} s
    JOIN merchants m ON m.id = s.merchant_id
    WHERE s.day >= ? AND s.day <= ? ${merchantAccessSql}
    GROUP BY s.day`;
  const rows = db.prepare(sql).all(startDayInclusive, endDayInclusive, ...accessParams) as Array<{
    day: string;
    totalAmount: number;
    txnCount: number;
  }>;
  const map = new Map<string, { totalAmount: number; txnCount: number }>();
  for (const row of rows) {
    map.set(row.day, {
      totalAmount: roundAmount(row.totalAmount),
      txnCount: row.txnCount,
    });
  }
  return map;
}

/** Direct from transactions — for parity tests only. */
export function queryTransactionTotalsForHalfOpen(
  startInclusive: string,
  endExclusive: string,
  merchantAccessSql: string,
  accessParams: number[]
): { totalAmount: number; txnCount: number; merchantCount: number } {
  const sql = `SELECT COALESCE(SUM(t.amount), 0) as totalAmount,
      COUNT(t.id) as txnCount,
      COUNT(DISTINCT m.id) as merchantCount
    FROM transactions t
    JOIN merchants m ON m.id = t.merchant_id
    WHERE t.txn_time >= ? AND t.txn_time < ? ${merchantAccessSql}`;
  const row = db.prepare(sql).get(startInclusive, endExclusive, ...accessParams) as {
    totalAmount: number;
    txnCount: number;
    merchantCount: number;
  };
  return {
    totalAmount: roundAmount(row.totalAmount),
    txnCount: row.txnCount,
    merchantCount: row.merchantCount,
  };
}

export function runSummaryMaintenanceInTransaction(
  mode: "replace" | "append",
  affectedDays: string[],
  fn: () => void
): void {
  runTransaction(() => {
    fn();
    recomputeTxnDailySummariesAfterImport(mode, affectedDays);
  });
}