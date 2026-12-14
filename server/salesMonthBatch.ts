import { db } from "./db.js";
import {
  getMtdThroughYesterdayRange,
  inclusiveRangeToHalfOpen,
  monthYmToHalfOpenRange,
} from "./calendarMonth.js";
import { SUMMARY_TABLE } from "./txnDailySummary.js";

export interface SalesMonthAggregate {
  amount: number;
  activeMerchantCount: number;
}

function roundAmount(amount: number): number {
  return Math.round(amount * 100) / 100;
}

/** One scan per month: totals and active merchants per sales_user_id (from daily summary). */
export function batchSalesTotalsForMonthYm(
  salesUserIds: number[],
  ym: string
): Map<number, SalesMonthAggregate> {
  if (salesUserIds.length === 0) return new Map();
  const { start, endExclusive } = monthYmToHalfOpenRange(ym);
  return batchSalesTotalsForHalfOpenDays(salesUserIds, start, endExclusive);
}

function batchSalesTotalsForHalfOpenDays(
  salesUserIds: number[],
  startDay: string,
  endDayExclusive: string
): Map<number, SalesMonthAggregate> {
  const placeholders = salesUserIds.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT m.sales_user_id as salesUserId,
        COALESCE(SUM(s.amount), 0) as amount,
        COUNT(DISTINCT CASE WHEN s.txn_count > 0 THEN m.id END) as activeMerchantCount
       FROM merchants m
       LEFT JOIN ${SUMMARY_TABLE} s ON s.merchant_id = m.id
         AND s.day >= ? AND s.day < ?
       WHERE m.sales_user_id IN (${placeholders})
       GROUP BY m.sales_user_id`
    )
    .all(startDay, endDayExclusive, ...salesUserIds) as Array<{
    salesUserId: number;
    amount: number;
    activeMerchantCount: number;
  }>;

  const map = new Map<number, SalesMonthAggregate>();
  for (const id of salesUserIds) {
    map.set(id, { amount: 0, activeMerchantCount: 0 });
  }
  for (const row of rows) {
    map.set(row.salesUserId, {
      amount: roundAmount(row.amount),
      activeMerchantCount: row.activeMerchantCount,
    });
  }
  return map;
}

export function batchSalesTotalsForDateRange(
  salesUserIds: number[],
  startInclusive: string,
  endInclusive: string
): Map<number, SalesMonthAggregate> {
  if (salesUserIds.length === 0) return new Map();
  const placeholders = salesUserIds.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT m.sales_user_id as salesUserId,
        COALESCE(SUM(s.amount), 0) as amount,
        COUNT(DISTINCT CASE WHEN s.txn_count > 0 THEN m.id END) as activeMerchantCount
       FROM merchants m
       LEFT JOIN ${SUMMARY_TABLE} s ON s.merchant_id = m.id
         AND s.day >= ? AND s.day <= ?
       WHERE m.sales_user_id IN (${placeholders})
       GROUP BY m.sales_user_id`
    )
    .all(startInclusive, endInclusive, ...salesUserIds) as Array<{
    salesUserId: number;
    amount: number;
    activeMerchantCount: number;
  }>;

  const map = new Map<number, SalesMonthAggregate>();
  for (const id of salesUserIds) {
    map.set(id, { amount: 0, activeMerchantCount: 0 });
  }
  for (const row of rows) {
    map.set(row.salesUserId, {
      amount: roundAmount(row.amount),
      activeMerchantCount: row.activeMerchantCount,
    });
  }
  return map;
}

export function batchSalesMtdTotals(salesUserIds: number[]): Map<number, SalesMonthAggregate> {
  const mtd = getMtdThroughYesterdayRange();
  if (mtd.days === 0) {
    const map = new Map<number, SalesMonthAggregate>();
    for (const id of salesUserIds) {
      map.set(id, { amount: 0, activeMerchantCount: 0 });
    }
    return map;
  }
  return batchSalesTotalsForDateRange(salesUserIds, mtd.start, mtd.end);
}

/** Single bounded scan over summary: multiple half-open day ranges per sales_user_id. */
export function batchSalesTotalsForRanges(
  salesUserIds: number[],
  ranges: Array<{ key: string; start: string; endExclusive: string; trackActive?: boolean }>
): Map<number, Record<string, SalesMonthAggregate>> {
  const result = new Map<number, Record<string, SalesMonthAggregate>>();
  if (salesUserIds.length === 0 || ranges.length === 0) return result;

  for (const id of salesUserIds) {
    const row: Record<string, SalesMonthAggregate> = {};
    for (const r of ranges) {
      row[r.key] = { amount: 0, activeMerchantCount: 0 };
    }
    result.set(id, row);
  }

  let globalStart = ranges[0].start.slice(0, 10);
  let globalEnd = ranges[0].endExclusive.slice(0, 10);
  for (const r of ranges) {
    const s = r.start.slice(0, 10);
    const e = r.endExclusive.slice(0, 10);
    if (s < globalStart) globalStart = s;
    if (e > globalEnd) globalEnd = e;
  }

  const amountCases = ranges
    .map(
      (r) =>
        `COALESCE(SUM(CASE WHEN s.day >= '${r.start.slice(0, 10)}' AND s.day < '${r.endExclusive.slice(0, 10)}' THEN s.amount ELSE 0 END), 0) as amt_${r.key}`
    )
    .join(",\n        ");

  const activeCases = ranges
    .filter((r) => r.trackActive !== false)
    .map(
      (r) =>
        `COUNT(DISTINCT CASE WHEN s.day >= '${r.start.slice(0, 10)}' AND s.day < '${r.endExclusive.slice(0, 10)}' AND s.txn_count > 0 THEN m.id END) as act_${r.key}`
    )
    .join(",\n        ");

  const placeholders = salesUserIds.map(() => "?").join(",");
  const sql = `SELECT m.sales_user_id as salesUserId,
        ${amountCases}${activeCases ? `,\n        ${activeCases}` : ""}
       FROM merchants m
       LEFT JOIN ${SUMMARY_TABLE} s ON s.merchant_id = m.id
         AND s.day >= ? AND s.day < ?
       WHERE m.sales_user_id IN (${placeholders})
       GROUP BY m.sales_user_id`;

  const rows = db.prepare(sql).all(globalStart, globalEnd, ...salesUserIds) as Array<
    Record<string, number | null> & { salesUserId: number }
  >;

  for (const row of rows) {
    const bucket = result.get(row.salesUserId);
    if (!bucket) continue;
    for (const r of ranges) {
      const amt = row[`amt_${r.key}`] ?? 0;
      const act = row[`act_${r.key}`] ?? 0;
      bucket[r.key] = {
        amount: roundAmount(Number(amt)),
        activeMerchantCount: Number(act),
      };
    }
  }

  return result;
}