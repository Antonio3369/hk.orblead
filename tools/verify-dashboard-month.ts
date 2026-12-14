/**
 * Sandbox verification: merchant month query plan + overview timing + amount parity.
 * Usage: DB_PATH=data/sandbox-live.db npx tsx tools/verify-dashboard-month.ts
 */
import { db } from "../server/db.js";
import {
  addMonthsToYm,
  defaultListMonthYm,
  monthYmToHalfOpenRange,
  viewMonthAmountRange,
} from "../server/calendarMonth.js";
import { listMerchantsForUser } from "../server/analytics.js";
import { getAdminDashboardCharts } from "../server/analytics.js";
import { invalidateStatsCaches } from "../server/statsCache.js";

function adminUserId(): number {
  const row = db.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).get() as
    | { id: number }
    | undefined;
  if (!row) throw new Error("no admin user in database");
  return row.id;
}

function txnCount(): number {
  return (db.prepare(`SELECT COUNT(*) as c FROM transactions`).get() as { c: number }).c;
}

function explainMerchantMonthQuery(viewYm: string): string {
  const adminId = adminUserId();
  const access = "";
  const viewRange = viewMonthAmountRange(viewYm);
  const { start: joinStart, endExclusive: joinEnd } = (() => {
    const viewPrev = monthYmToHalfOpenRange(addMonthsToYm(viewYm, -1));
    let s = viewRange.start;
    let e = viewRange.endExclusive;
    if (viewPrev.start < s) s = viewPrev.start;
    if (viewPrev.endExclusive > e) e = viewPrev.endExclusive;
    return { start: s, endExclusive: e };
  })();

  const sql = `EXPLAIN QUERY PLAN
    SELECT m.id
    FROM merchants m
    LEFT JOIN merchant_txn_daily_summary s ON s.merchant_id = m.id
      AND s.day >= ? AND s.day < ?
    ${access}
    GROUP BY m.id`;

  const plans = db.prepare(sql).all(joinStart, joinEnd) as Array<{ detail: string }>;
  return plans.map((p) => p.detail).join("\n");
}

function timeMs(fn: () => void): number {
  const t0 = performance.now();
  fn();
  return Math.round(performance.now() - t0);
}

/** Legacy transaction join (pre-summary shape). */
function legacyMerchantListMs(_adminId: number): number {
  const ym = defaultListMonthYm();
  return timeMs(() => {
    db.prepare(
      `SELECT m.id,
        COALESCE(SUM(CASE WHEN strftime('%Y-%m', t.txn_time) = ? THEN t.amount ELSE 0 END), 0) as amt
       FROM merchants m
       LEFT JOIN transactions t ON t.merchant_id = m.id
       GROUP BY m.id`
    ).all(ym);
  });
}

function main() {
  const adminId = adminUserId();
  const viewYm = defaultListMonthYm();
  const merchants = listMerchantsForUser(adminId, "admin", { viewYm });
  let mismatch = 0;
  for (const m of merchants) {
    if (Math.abs(m.viewMonthAmount - m.lastMonthAmount) > 0.01) {
      mismatch += 1;
    }
  }

  const legacyListMs = legacyMerchantListMs(adminId);

  invalidateStatsCaches();
  const coldMs = timeMs(() => {
    getAdminDashboardCharts(adminId, "admin");
  });
  const warmMs = timeMs(() => {
    getAdminDashboardCharts(adminId, "admin");
  });

  const plan = explainMerchantMonthQuery(viewYm);
  const usesIndex = /idx_merchant_txn_daily/i.test(plan) || /idx_txn_merchant_time/i.test(plan);

  console.log(
    JSON.stringify(
      {
        dbPath: process.env.DB_PATH ?? "(default)",
        transactionCount: txnCount(),
        merchantCount: merchants.length,
        defaultListMonthYm: viewYm,
        viewVsLastMonthMismatches: mismatch,
        timingMs: {
          legacyMerchantListUnbounded: legacyListMs,
          adminOverviewCold: coldMs,
          adminOverviewWarmCached: warmMs,
        },
        explainUsesTxnMerchantTimeIndex: usesIndex,
        explainQueryPlan: plan,
      },
      null,
      2
    )
  );

  if (mismatch > 0) {
    process.exitCode = 1;
  }
  if (!usesIndex) {
    process.exitCode = 1;
  }
}

main();