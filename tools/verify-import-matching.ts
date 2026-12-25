/**
 * 商户编号唯一匹配 — 自动化断言（无 jest）
 *
 * 用法：npx tsx tools/verify-import-matching.ts
 */

import fs from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const dbPath = path.join(root, "data", "verify-import-matching.db");

for (const ext of ["", "-wal", "-shm"]) {
  const f = dbPath + ext;
  if (fs.existsSync(f)) fs.unlinkSync(f);
}

process.env.DATABASE_PATH = dbPath;

function buildOrgReportXlsx(
  rows: Array<Record<string, string | number>>
): Buffer {
  const headers = [
    "商戶簡稱",
    "商户编号",
    "創建時間",
    "總金額",
    "狀態",
    "業務員",
    "交易訂單號",
  ];
  const matrix = [
    headers,
    ...rows.map((r) =>
      headers.map((h) => {
        const key =
          h === "商戶簡稱"
            ? "merchantName"
            : h === "商户编号"
              ? "merchantCode"
              : h === "創建時間"
                ? "txnTime"
                : h === "總金額"
                  ? "amount"
                  : h === "狀態"
                    ? "status"
                    : h === "業務員"
                      ? "salesName"
                      : "orderNo";
        return r[key] ?? "";
      })
    ),
  ];
  const sheet = XLSX.utils.aoa_to_sheet(matrix);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, "Sheet1");
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

async function main() {
  const { initSchema, db } = await import("../server/db.js");
  const { importTransactionFile } = await import("../server/importService.js");
  const { hashPassword } = await import("../server/auth.js");

  initSchema();
  const hash = await hashPassword("admin123");
  db.prepare(
    `INSERT INTO users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)`
  ).run("admin", hash, "管理员", "admin");
  db.prepare(
    `INSERT INTO users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)`
  ).run("sam202512", hash, "Sam", "sales");

  // 已有商户：同简称不同编号应拆成两家（新编号新建）
  db.prepare(
    `INSERT INTO merchants (name, sales_user_id, sales_name, merchant_code) VALUES (?, ?, ?, ?)`
  ).run("共用簡稱店", 2, "sam202512", "1000000001");
  const mOld = (
    db.prepare(`SELECT id FROM merchants WHERE merchant_code = ?`).get("1000000001") as {
      id: number;
    }
  ).id;

  const buf1 = buildOrgReportXlsx([
    {
      merchantName: "共用簡稱店",
      merchantCode: "1000000002",
      txnTime: "2026-07-08 10:00:00",
      amount: 100,
      status: "成功",
      salesName: "sam202512",
      orderNo: "VERIFY-CODE-001",
    },
    {
      merchantName: "全新編號店",
      merchantCode: "9999999999",
      txnTime: "2026-07-08 11:00:00",
      amount: 200,
      status: "成功",
      salesName: "sam202512",
      orderNo: "VERIFY-CODE-002",
    },
    {
      merchantName: "共用簡稱店",
      merchantCode: "1000000001",
      txnTime: "2026-07-08 12:00:00",
      amount: 50,
      status: "成功",
      salesName: "sam202512",
      orderNo: "VERIFY-CODE-003",
    },
    {
      merchantName: "缺編號行",
      merchantCode: "",
      txnTime: "2026-07-08 13:00:00",
      amount: 10,
      status: "成功",
      salesName: "sam202512",
      orderNo: "VERIFY-CODE-EMPTY",
    },
  ]);

  const r1 = importTransactionFile(buf1, "verify-code-match.xlsx", 1, "append");
  assert(r1.ok, `导入失败: ${r1.errors?.join("; ")}`);
  assert((r1.skippedEmptyMerchantCode ?? 0) === 1, "空编号应跳过 1 笔");

  const txnOnOld = (
    db
      .prepare(
        `SELECT COUNT(*) c FROM transactions WHERE merchant_id = ? AND order_no = ?`
      )
      .get(mOld, "VERIFY-CODE-003") as { c: number }
  ).c;
  assert(txnOnOld === 1, "已有编号应命中原商户");

  const mNew2 = db
    .prepare(
      `SELECT m.id FROM merchants m JOIN transactions t ON t.merchant_id = m.id WHERE t.order_no = ?`
    )
    .get("VERIFY-CODE-001") as { id: number };
  const code2Row = db
    .prepare(`SELECT id, merchant_code FROM merchants WHERE merchant_code = ?`)
    .get("1000000002") as { id: number; merchant_code: string };
  assert(mNew2.id === code2Row.id && mNew2.id !== mOld, "同简称不同编号须新建商户");

  const txnNew = db
    .prepare(
      `SELECT m.merchant_code FROM merchants m JOIN transactions t ON t.merchant_id = m.id WHERE t.order_no = ?`
    )
    .get("VERIFY-CODE-002") as { merchant_code: string };
  assert(txnNew?.merchant_code === "9999999999", "新编号应新建商户");

  const merchantCount = (db.prepare(`SELECT COUNT(*) c FROM merchants`).get() as { c: number }).c;
  assert(merchantCount === 3, `应有 3 家商户，实际 ${merchantCount}`);

  // 重复导入：订单归属不变
  const beforeId = (
    db
      .prepare(`SELECT merchant_id FROM transactions WHERE order_no = ?`)
      .get("VERIFY-CODE-001") as { merchant_id: number }
  ).merchant_id;
  const r2 = importTransactionFile(buf1, "verify-code-match.xlsx", 1, "append");
  assert(r2.ok, "二次导入应成功");
  assert((r2.imported ?? 0) === 0, "二次导入不应新增成功交易");
  const afterId = (
    db
      .prepare(`SELECT merchant_id FROM transactions WHERE order_no = ?`)
      .get("VERIFY-CODE-001") as { merchant_id: number }
  ).merchant_id;
  assert(beforeId === afterId, "重复导入不应改变订单归属");

  // 保留前导 0（文本列）
  const bufLead = buildOrgReportXlsx([
    {
      merchantName: "前导零店",
      merchantCode: "0450222958",
      txnTime: "2026-07-09 10:00:00",
      amount: 1,
      status: "成功",
      salesName: "sam202512",
      orderNo: "VERIFY-LEADING-ZERO",
    },
  ]);
  importTransactionFile(bufLead, "leading-zero.xlsx", 1, "append");
  const leadCode = db
    .prepare(
      `SELECT m.merchant_code FROM merchants m JOIN transactions t ON t.merchant_id = m.id WHERE t.order_no = ?`
    )
    .get("VERIFY-LEADING-ZERO") as { merchant_code: string };
  assert(leadCode.merchant_code === "0450222958", "应保留前导 0");

  console.log("\n✅ 商户编号导入匹配验证通过");
  console.log("  - 仅按商户编号匹配，不按简称+业务员兜底");
  console.log("  - 同简称不同编号 → 不同商户");
  console.log("  - 空编号跳过并计数");
  console.log("  - 重复导入不改已有订单归属");
  console.log(`\n临时库: ${dbPath}`);
}

main().catch((e) => {
  console.error("\n❌", e instanceof Error ? e.message : e);
  process.exit(1);
});