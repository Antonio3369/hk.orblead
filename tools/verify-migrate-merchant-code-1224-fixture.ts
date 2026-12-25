/**
 * 在临时库上模拟一笔 12-24 错归属，验证迁移脚本 --apply 能按报表编号改回。
 *
 * 用法：JWT_SECRET=test npx tsx tools/verify-migrate-merchant-code-1224-fixture.ts
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const dbPath = path.join(root, "data", "verify-migrate-1224.db");
const report43 = path.join(
  root,
  "data",
  "fixtures",
  "54516643_機构交易數據報表_2026-12-24.xlsx"
);
const report85 = path.join(
  root,
  "data",
  "fixtures",
  "54516685_機构交易數據報表_2026-12-24.xlsx"
);

const SAMPLE_ORDER = "2000000376426358";
const SAMPLE_CODE = "0212957764";

for (const ext of ["", "-wal", "-shm"]) {
  const f = dbPath + ext;
  if (fs.existsSync(f)) fs.unlinkSync(f);
}
process.env.DATABASE_PATH = dbPath;
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";

async function main() {
  if (!fs.existsSync(report43)) {
    console.log("跳过：未找到 fixtures 报表");
    return;
  }

  const { initSchema, db } = await import("../server/db.js");
  const { hashPassword } = await import("../server/auth.js");
  initSchema();
  const hash = await hashPassword("admin123");
  db.prepare(
    `INSERT INTO users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)`
  ).run("admin", hash, "管理员", "admin");
  db.prepare(
    `INSERT INTO users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)`
  ).run("WING123", hash, "Wing", "sales");

  const wrong = db
    .prepare(
      `INSERT INTO merchants (name, sales_user_id, sales_name, merchant_code) VALUES (?, ?, ?, ?)`
    )
    .run("髮再生專業頭皮護理，育髮中心", 2, "WING123", "1191853490");
  const wrongId = Number(wrong.lastInsertRowid);

  db.prepare(
    `INSERT INTO transactions (merchant_id, txn_name, txn_time, amount, order_no) VALUES (?, ?, ?, ?, ?)`
  ).run(wrongId, "交易", "2026-12-24 12:26:02", 486, SAMPLE_ORDER);

  execSync(
    `npx tsx tools/migrate-merchant-code-align-1224.ts --apply --report-54516685 "${report85}" --report-54516643 "${report43}"`,
    { cwd: root, env: process.env, stdio: "inherit" }
  );

  const row = db
    .prepare(
      `SELECT m.merchant_code as code FROM transactions t
       JOIN merchants m ON m.id = t.merchant_id WHERE t.order_no = ?`
    )
    .get(SAMPLE_ORDER) as { code: string } | undefined;
  if (row?.code?.trim() !== SAMPLE_CODE) {
    throw new Error(`迁移后编号应为 ${SAMPLE_CODE}，实际 ${row?.code}`);
  }
  console.log("\n✅ 迁移 fixture 验证通过");
}

main().catch((e) => {
  console.error("❌", e instanceof Error ? e.message : e);
  process.exit(1);
});