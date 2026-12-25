/**
 * 2026-12-24 商户编号对齐：按原始机构报表订单号迁回 + 合并 6 组重复编号。
 *
 * 默认 dry-run（只统计，不写库）。显式加 --apply 才写入。
 * 不在部署时自动执行；请对数据库副本操作并先备份。
 *
 * 用法：
 *   DATABASE_PATH=/path/to/copy.db npx tsx tools/migrate-merchant-code-align-1224.ts \
 *     --report-54516685 /path/54516685_....xlsx \
 *     --report-54516643 /path/54516643_....xlsx
 *
 *   ... --apply   # 执行写入
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseTransactionFile } from "../server/importParser.js";
import { dayAfterYmd } from "../server/calendarMonth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TARGET_DAY = "2026-12-24";
const TARGET_DAY_START = `${TARGET_DAY} 00:00:00`;
const TARGET_DAY_END_EXCLUSIVE = `${dayAfterYmd(TARGET_DAY)} 00:00:00`;

const MERGE_PAIRS: Array<{ keep: number; absorb: number; code: string }> = [
  { code: "5739822576", keep: 1156, absorb: 190 },
  { code: "2492609650", keep: 1149, absorb: 460 },
  { code: "5564715061", keep: 1521, absorb: 672 },
  { code: "2418820926", keep: 1506, absorb: 939 },
  { code: "3017359849", keep: 1575, absorb: 1252 },
  { code: "8010388701", keep: 1572, absorb: 1594 },
];

type ReportOrder = {
  orderNo: string;
  merchantCode: string;
  merchantName: string;
  salesName: string;
};

function parseArgs(argv: string[]) {
  let apply = false;
  let report85 = "";
  let report43 = "";
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") apply = true;
    else if (a === "--report-54516685" && argv[i + 1]) report85 = argv[++i];
    else if (a === "--report-54516643" && argv[i + 1]) report43 = argv[++i];
  }
  if (!report85) {
    report85 = path.join(
      __dirname,
      "..",
      "data",
      "fixtures",
      "54516685_機构交易數據報表_2026-12-24.xlsx"
    );
  }
  if (!report43) {
    report43 = path.join(
      __dirname,
      "..",
      "data",
      "fixtures",
      "54516643_機构交易數據報表_2026-12-24.xlsx"
    );
  }
  return { apply, report85, report43 };
}

function loadReportOrders(filePath: string): Map<string, ReportOrder> {
  if (!fs.existsSync(filePath)) {
    throw new Error(`缺少报表文件: ${filePath}`);
  }
  const buf = fs.readFileSync(filePath);
  const { rows, failureRows } = parseTransactionFile(buf, path.basename(filePath));
  const map = new Map<string, ReportOrder>();

  const add = (o: {
    orderNo?: string;
    merchantCode?: string;
    merchantName: string;
    salesName: string;
  }) => {
    const orderNo = (o.orderNo || "").trim();
    const code = (o.merchantCode || "").trim();
    if (!orderNo || !code) return;
    map.set(orderNo, {
      orderNo,
      merchantCode: code,
      merchantName: o.merchantName,
      salesName: o.salesName || "",
    });
  };

  for (const r of rows) add(r);
  for (const r of failureRows) add(r);
  return map;
}

function resolveSalesUserId(
  db: { prepare: (sql: string) => { get: (...args: unknown[]) => unknown } },
  salesName: string
): number | null {
  if (!salesName) return null;
  const user = db
    .prepare(
      `SELECT id FROM users WHERE role IN ('sales', 'leader') AND COALESCE(enabled, 1) = 1
       AND (LOWER(display_name) = LOWER(?) OR LOWER(username) = LOWER(?))
       LIMIT 1`
    )
    .get(salesName, salesName) as { id: number } | undefined;
  return user?.id ?? null;
}

async function main() {
  const { apply, report85, report43 } = parseArgs(process.argv);
  if (apply) {
    console.warn("\n⚠️  --apply：将写入 DATABASE_PATH 指向的数据库\n");
  } else {
    console.log("\n（dry-run，不加 --apply 不会写库）\n");
  }

  const map85 = loadReportOrders(report85);
  const map43 = loadReportOrders(report43);
  const reportOrders = new Map<string, ReportOrder>();
  for (const [k, v] of map85) reportOrders.set(k, v);
  for (const [k, v] of map43) reportOrders.set(k, v);

  console.log(`报表 54516685: ${map85.size} 个订单号（含失败）`);
  console.log(`报表 54516643: ${map43.size} 个订单号（含失败）`);
  console.log(`合并后: ${reportOrders.size} 个唯一订单号\n`);

  const { initSchema, db, tryCreateMerchantCodeUniqueIndex } = await import(
    "../server/db.js"
  );
  const { findMerchantIdByCodeOnly, normalizeMerchantCode } = await import(
    "../server/merchantImportMatch.js"
  );
  const { mergeMerchantRecords } = await import("../server/merchantMerge.js");
  const { recomputeTxnDailySummariesForDays } = await import("../server/txnDailySummary.js");
  const { recomputeCurrentPeriodAlertsForMerchants } = await import("../server/alertsEngine.js");

  initSchema();

  const dayStatsBefore = db
    .prepare(
      `SELECT COUNT(*) cnt, COALESCE(SUM(amount),0) amt FROM transactions
       WHERE txn_time >= ? AND txn_time < ?`
    )
    .get(TARGET_DAY_START, TARGET_DAY_END_EXCLUSIVE) as { cnt: number; amt: number };

  let txnWouldMove = 0;
  let failWouldMove = 0;
  let txnMismatch = 0;
  let failMismatch = 0;
  let merchantsCreated = 0;
  const merchantsToCreate = new Map<string, ReportOrder>();
  const touchedMerchantIds = new Set<number>();

  const ensureMerchantId = (ord: ReportOrder, dryRun: boolean): number | null => {
    const code = normalizeMerchantCode(ord.merchantCode);
    if (!code) return null;
    let id = findMerchantIdByCodeOnly(code);
    if (id != null) return id;
    merchantsToCreate.set(code, ord);
    if (dryRun) {
      return null;
    }
    const salesUserId = resolveSalesUserId(db, ord.salesName);
    const ins = db
      .prepare(
        `INSERT INTO merchants (name, sales_user_id, sales_name, merchant_code) VALUES (?, ?, ?, ?)`
      )
      .run(ord.merchantName, salesUserId, ord.salesName || null, code);
    id = Number(ins.lastInsertRowid);
    merchantsCreated++;
    touchedMerchantIds.add(id);
    return id;
  };

  const txns = db
    .prepare(
      `SELECT t.id, t.order_no, t.merchant_id, m.merchant_code as dbCode
       FROM transactions t
       JOIN merchants m ON m.id = t.merchant_id
       WHERE t.txn_time >= ? AND t.txn_time < ? AND t.order_no IS NOT NULL AND TRIM(t.order_no) != ''`
    )
    .all(TARGET_DAY_START, TARGET_DAY_END_EXCLUSIVE) as {
    id: number;
    order_no: string;
    merchant_id: number;
    dbCode: string | null;
  }[];

  const failures = db
    .prepare(
      `SELECT f.id, f.order_no, f.merchant_id, m.merchant_code as dbCode
       FROM card_failure_events f
       JOIN merchants m ON m.id = f.merchant_id
       WHERE f.txn_time >= ? AND f.txn_time < ? AND f.order_no IS NOT NULL AND TRIM(f.order_no) != ''`
    )
    .all(TARGET_DAY_START, TARGET_DAY_END_EXCLUSIVE) as {
    id: number;
    order_no: string;
    merchant_id: number;
    dbCode: string | null;
  }[];

  for (const t of txns) {
    const orderNo = t.order_no.trim();
    const rep = reportOrders.get(orderNo);
    if (!rep) continue;
    const targetCode = rep.merchantCode.trim();
    const currentCode = (t.dbCode || "").trim();
    if (currentCode === targetCode) continue;
    txnMismatch++;
    txnWouldMove++;
    if (!apply) {
      continue;
    }
    const targetId = ensureMerchantId(rep, false);
    if (targetId == null) continue;
    if (targetId !== t.merchant_id) {
      db.prepare(`UPDATE transactions SET merchant_id = ? WHERE id = ?`).run(targetId, t.id);
      touchedMerchantIds.add(t.merchant_id);
      touchedMerchantIds.add(targetId);
    }
  }

  for (const f of failures) {
    const orderNo = f.order_no.trim();
    const rep = reportOrders.get(orderNo);
    if (!rep) continue;
    const targetCode = rep.merchantCode.trim();
    const currentCode = (f.dbCode || "").trim();
    if (currentCode === targetCode) continue;
    failMismatch++;
    failWouldMove++;
    if (!apply) {
      continue;
    }
    const targetId = ensureMerchantId(rep, false);
    if (targetId == null) continue;
    if (targetId !== f.merchant_id) {
      db.prepare(`UPDATE card_failure_events SET merchant_id = ? WHERE id = ?`).run(targetId, f.id);
      touchedMerchantIds.add(f.merchant_id);
      touchedMerchantIds.add(targetId);
    }
  }

  if (!apply) {
    for (const t of txns) {
      const rep = reportOrders.get(t.order_no.trim());
      if (!rep) continue;
      if ((t.dbCode || "").trim() === rep.merchantCode.trim()) continue;
      if (!findMerchantIdByCodeOnly(rep.merchantCode.trim())) {
        merchantsToCreate.set(rep.merchantCode.trim(), rep);
      }
    }
    for (const f of failures) {
      const rep = reportOrders.get(f.order_no.trim());
      if (!rep) continue;
      if ((f.dbCode || "").trim() === rep.merchantCode.trim()) continue;
      if (!findMerchantIdByCodeOnly(rep.merchantCode.trim())) {
        merchantsToCreate.set(rep.merchantCode.trim(), rep);
      }
    }
  }

  const createMerchantCount = apply ? merchantsCreated : merchantsToCreate.size;

  console.log("--- 订单迁回（仅 2026-12-24 且有订单号且报表有记录）---");
  console.log(`成功交易编号不一致: ${txnMismatch} 笔（将迁 ${apply ? "已迁" : "拟迁"} ${txnWouldMove}）`);
  console.log(`失败记录编号不一致: ${failMismatch} 笔（将迁 ${apply ? "已迁" : "拟迁"} ${failWouldMove}）`);
  console.log(
    `需新建商户（按编号）: ${createMerchantCount}` +
      (apply && merchantsCreated > 0 ? `（已新建 ${merchantsCreated}）` : "")
  );

  if (apply) {
    for (const pair of MERGE_PAIRS) {
      const keepExists = db.prepare(`SELECT id FROM merchants WHERE id = ?`).get(pair.keep);
      const absorbExists = db.prepare(`SELECT id FROM merchants WHERE id = ?`).get(pair.absorb);
      if (!keepExists || !absorbExists) {
        console.warn(
          `跳过合并 ${pair.code}: keep=${pair.keep} absorb=${pair.absorb} 在库中不存在`
        );
        continue;
      }
      mergeMerchantRecords(pair.keep, pair.absorb);
      touchedMerchantIds.add(pair.keep);
      console.log(`已合并编号 ${pair.code}: ${pair.absorb} → ${pair.keep}`);
    }

    recomputeTxnDailySummariesForDays([TARGET_DAY]);
    const ids = [...touchedMerchantIds].filter((id) => id > 0);
    if (ids.length) recomputeCurrentPeriodAlertsForMerchants(ids);

    const uniqueIdx = tryCreateMerchantCodeUniqueIndex();
    if (uniqueIdx.ok) {
      console.log("\n已添加 merchant_code 唯一索引（非空）");
    } else {
      console.log(`\n未添加 merchant_code 唯一索引: ${uniqueIdx.reason}`);
    }
  } else {
    console.log("\n--- 拟合并 6 组重复编号 ---");
    for (const p of MERGE_PAIRS) {
      console.log(`  ${p.code}: absorb id ${p.absorb} → keep id ${p.keep}`);
    }
    const dupLeft = db
      .prepare(
        `SELECT TRIM(merchant_code) code, COUNT(*) c FROM merchants
         WHERE merchant_code IS NOT NULL AND TRIM(merchant_code) != ''
         GROUP BY TRIM(merchant_code) HAVING COUNT(*) > 1`
      )
      .all() as { code: string; c: number }[];
    if (dupLeft.length) {
      console.log(
        `\n当前库仍有 ${dupLeft.length} 个重复编号；合并后 tryCreateMerchantCodeUniqueIndex 才安全`
      );
    }
  }

  const dayStatsAfter = db
    .prepare(
      `SELECT COUNT(*) cnt, COALESCE(SUM(amount),0) amt FROM transactions
       WHERE txn_time >= ? AND txn_time < ?`
    )
    .get(TARGET_DAY_START, TARGET_DAY_END_EXCLUSIVE) as { cnt: number; amt: number };

  console.log("\n--- 当日交易总额（迁回/合并前后应一致）---");
  console.log(
    `  ${TARGET_DAY}: ${dayStatsBefore.cnt} 笔 / ${dayStatsBefore.amt.toFixed(2)} HKD` +
      (apply
        ? ` → ${dayStatsAfter.cnt} 笔 / ${dayStatsAfter.amt.toFixed(2)} HKD`
        : "（dry-run 未改）")
  );
  if (apply && (dayStatsBefore.cnt !== dayStatsAfter.cnt || dayStatsBefore.amt !== dayStatsAfter.amt)) {
    console.error("❌ 当日笔数或总额变化，请检查");
    process.exit(1);
  }

  console.log(apply ? "\n✅ 迁移已应用" : "\n✅ dry-run 完成（使用 --apply 写入）");
}

main().catch((e) => {
  console.error("❌", e instanceof Error ? e.message : e);
  process.exit(1);
});