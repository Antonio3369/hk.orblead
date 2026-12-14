/**
 * Parity + maintenance checks for merchant_txn_daily_summary.
 * Usage: DATABASE_PATH=./data/sandbox-live.db JWT_SECRET=… npx tsx tools/verify-txn-summary-parity.ts
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db, initSchema } from "../server/db.js";
import {
  rebuildAllTxnDailySummaries,
  recomputeTxnDailySummariesForDays,
  querySummaryTotalsForHalfOpenDays,
  queryTransactionTotalsForHalfOpen,
  summaryRowCount,
  SUMMARY_TABLE,
} from "../server/txnDailySummary.js";
import { listMerchantsForUser, getAdminDashboardCharts, getRecentCalendarMonths } from "../server/analytics.js";
import { invalidateStatsCaches } from "../server/statsCache.js";
import { monthYmToHalfOpenRange, defaultListMonthYm } from "../server/calendarMonth.js";
import { importTransactionFile } from "../server/importService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function adminUserId(): number {
  return (db.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).get() as { id: number }).id;
}

function explainMonthlyTrendUsesSummary(): { usesTransactions: boolean; plan: string } {
  const months = getRecentCalendarMonths(2);
  const ym = `${months[1].year}-${String(months[1].month).padStart(2, "0")}`;
  const { start, endExclusive } = monthYmToHalfOpenRange(ym);
  const sql = `EXPLAIN QUERY PLAN
    SELECT COALESCE(SUM(s.amount), 0)
    FROM ${SUMMARY_TABLE} s
    JOIN merchants m ON m.id = s.merchant_id
    WHERE s.day >= ? AND s.day < ?`;
  const plan = (db.prepare(sql).all(start, endExclusive) as Array<{ detail: string }>)
    .map((p) => p.detail)
    .join("\n");
  return { usesTransactions: /\btransactions\b/i.test(plan), plan };
}

function compareRangeParity(start: string, endExclusive: string): boolean {
  const a = querySummaryTotalsForHalfOpenDays(start, endExclusive, "", []);
  const b = queryTransactionTotalsForHalfOpen(start, endExclusive, "", []);
  return (
    Math.abs(a.totalAmount - b.totalAmount) < 0.02 &&
    a.txnCount === b.txnCount &&
    a.merchantCount === b.merchantCount
  );
}

function main() {
  initSchema();
  const adminId = adminUserId();
  const txnCount = (db.prepare(`SELECT COUNT(*) as c FROM transactions`).get() as { c: number }).c;

  if (summaryRowCount() === 0 && txnCount > 0) {
    rebuildAllTxnDailySummaries();
  }

  const ym = defaultListMonthYm();
  const range = monthYmToHalfOpenRange(ym);
  const rangeOk = compareRangeParity(range.start, range.endExclusive);

  const merchants = listMerchantsForUser(adminId, "admin", { viewYm: ym });
  const viewOk = merchants.every((m) => Math.abs(m.viewMonthAmount - m.lastMonthAmount) < 0.02);

  invalidateStatsCaches();
  const t0 = performance.now();
  getAdminDashboardCharts(adminId, "admin");
  const overviewMs = Math.round(performance.now() - t0);

  const trendExplain = explainMonthlyTrendUsesSummary();

  let appendOk: boolean | null = null;
  const samplePath = path.join(__dirname, "..", "public", "samples", "transactions.csv");
  if (fs.existsSync(samplePath)) {
    const buf = fs.readFileSync(samplePath);
    const day = "2099-01-15";
    const patched = buf
      .toString("utf8")
      .replace(/2026-01-15/g, day)
      .replace(/2026-01-16/g, "2099-01-16");
    importTransactionFile(Buffer.from(patched), "parity-append.csv", adminId, "append");
    const txnDirect = queryTransactionTotalsForHalfOpen(`${day}T00:00:00`, "2099-01-16T00:00:00", "", []);
    const after = querySummaryTotalsForHalfOpenDays(day, "2099-01-16", "", []);
    appendOk =
      Math.abs(after.totalAmount - txnDirect.totalAmount) < 0.02 &&
      after.txnCount === txnDirect.txnCount;
    recomputeTxnDailySummariesForDays([day]);
    const afterRebuild = querySummaryTotalsForHalfOpenDays(day, "2099-01-16", "", []);
    appendOk =
      appendOk && Math.abs(afterRebuild.totalAmount - txnDirect.totalAmount) < 0.02;
  }

  console.log(
    JSON.stringify(
      {
        transactionCount: txnCount,
        summaryRowCount: summaryRowCount(),
        rangeParityOk: rangeOk,
        merchantViewParityOk: viewOk,
        adminOverviewMs: overviewMs,
        monthlyTrendScanUsesTransactionsTable: trendExplain.usesTransactions,
        monthlyTrendExplainPlan: trendExplain.plan,
        appendImportParityOk: appendOk,
      },
      null,
      2
    )
  );

  if (!rangeOk || !viewOk || trendExplain.usesTransactions) {
    process.exitCode = 1;
  }
}

main();