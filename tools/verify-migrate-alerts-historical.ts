/**
 * 迁移/合并应保留历史周期预警（含 acknowledged），仅刷新当前周/月槽位。
 *
 * 用法：JWT_SECRET=test npx tsx tools/verify-migrate-alerts-historical.ts
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const dbPath = path.join(root, "data", "verify-migrate-alerts.db");

for (const ext of ["", "-wal", "-shm"]) {
  const f = dbPath + ext;
  if (fs.existsSync(f)) fs.unlinkSync(f);
}

process.env.DATABASE_PATH = dbPath;
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

async function main() {
  const { initSchema, db } = await import("../server/db.js");
  const { mergeMerchantRecords, transferAlertsOnMerchantMerge } = await import(
    "../server/merchantMerge.js"
  );
  const { recomputeCurrentPeriodAlertsForMerchants } = await import(
    "../server/alertsEngine.js"
  );
  const { hashPassword } = await import("../server/auth.js");

  initSchema();
  const hash = await hashPassword("admin123");
  db.prepare(
    `INSERT INTO users (id, username, password_hash, display_name, role) VALUES (?, ?, ?, ?, ?)`
  ).run(2, "sam202512", hash, "Sam", "sales");

  db.prepare(
    `INSERT INTO merchants (id, name, sales_user_id, sales_name, merchant_code) VALUES (?, ?, ?, ?, ?)`
  ).run(1156, "HOLISTIC CHINESE MEDICINE CLINIC JORDAN", 2, "sam202512", "5739822576");
  db.prepare(
    `INSERT INTO merchants (id, name, sales_user_id, sales_name, merchant_code) VALUES (?, ?, ?, ?, ?)`
  ).run(190, "明哲醫療有限公司", 2, "sam202512", "5739822576");

  db.prepare(
    `INSERT INTO alerts
     (merchant_id, period, current_label, previous_label, current_amount, previous_amount, change_percent, message, acknowledged)
     VALUES (?, 'week', '7/6周', '6/29周', 100, 500, -80, '歷史預警', 1)`
  ).run(190);

  db.prepare(
    `INSERT INTO alerts
     (merchant_id, period, current_label, previous_label, current_amount, previous_amount, change_percent, message, acknowledged)
     VALUES (?, 'month', '10月', '9月', 50, 200, -75, '恆昇歷史月預警', 0)`
  ).run(1156);

  const histId = (
    db
      .prepare(
        `SELECT id FROM alerts WHERE merchant_id = 190 AND period = 'week' AND current_label = '7/6周'`
      )
      .get() as { id: number }
  ).id;

  mergeMerchantRecords(1156, 190);

  const histAfter = db
    .prepare(
      `SELECT id, merchant_id, acknowledged FROM alerts WHERE period = 'week' AND current_label = '7/6周'`
    )
    .get() as { id: number; merchant_id: number; acknowledged: number };

  assert(histAfter.merchant_id === 1156, "历史周预警应迁到保留商户");
  assert(histAfter.acknowledged === 1, "历史 acknowledged 应保持");
  assert(
    (db.prepare(`SELECT id FROM merchants WHERE id = 190`).get() as { id: number } | undefined) ==
      undefined,
    "并入商户应已删除"
  );

  const monthHist = db
    .prepare(`SELECT COUNT(*) c FROM alerts WHERE merchant_id = 1156 AND current_label = '10月'`)
    .get() as { c: number };
  assert(monthHist.c === 1, "保留商户上无关历史月预警应仍在");

  recomputeCurrentPeriodAlertsForMerchants([1156]);

  const histStill = db
    .prepare(`SELECT id, acknowledged FROM alerts WHERE id = ?`)
    .get(histId) as { id: number; acknowledged: number } | undefined;
  assert(histStill?.id === histId, "刷新当前槽位后历史预警 id 不变");
  assert(histStill?.acknowledged === 1, "刷新当前槽位后历史 acknowledged 不变");

  // 同期 label 冲突：任一 acknowledged 则保留 acknowledged
  db.prepare(
    `INSERT INTO merchants (id, name, sales_user_id, sales_name, merchant_code) VALUES (2001, 'A', 2, 'sam', '1111111111')`
  ).run();
  db.prepare(
    `INSERT INTO merchants (id, name, sales_user_id, sales_name, merchant_code) VALUES (2002, 'B', 2, 'sam', '1111111111')`
  ).run();
  db.prepare(
    `INSERT INTO alerts (merchant_id, period, current_label, previous_label, current_amount, previous_amount, change_percent, message, acknowledged)
     VALUES (2001, 'week', '6/1周', '5/25周', 1,2,-50,'k', 0)`
  ).run();
  db.prepare(
    `INSERT INTO alerts (merchant_id, period, current_label, previous_label, current_amount, previous_amount, change_percent, message, acknowledged)
     VALUES (2002, 'week', '6/1周', '5/25周', 1,2,-50,'a', 1)`
  ).run();
  transferAlertsOnMerchantMerge(2001, 2002);
  const mergedAck = db
    .prepare(
      `SELECT acknowledged FROM alerts WHERE merchant_id = 2001 AND current_label = '6/1周'`
    )
    .get() as { acknowledged: number };
  assert(mergedAck.acknowledged === 1, "合并同期预警时 acknowledged 应传递");

  console.log("\n✅ 历史预警保留与合并 acknowledged 验证通过");
}

main().catch((e) => {
  console.error("\n❌", e instanceof Error ? e.message : e);
  process.exit(1);
});