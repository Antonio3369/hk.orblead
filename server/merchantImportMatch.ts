import { db } from "./db.js";

/** 合并完成后应保留的商户 id（见 docs / spec 第 6 节） */
export const DUPLICATE_CODE_KEEP_MERCHANT_ID: Record<string, number> = {
  "5739822576": 1156,
  "2492609650": 1149,
  "5564715061": 1521,
  "2418820926": 1506,
  "3017359849": 1575,
  "8010388701": 1572,
};

export type MerchantLookupRow = {
  id: number;
  name: string;
  sales_name: string | null;
  merchant_code: string | null;
};

export function normalizeMerchantCode(code?: string | null): string | null {
  if (code == null) return null;
  const trimmed = String(code).trim();
  return trimmed ? trimmed : null;
}

export function listMerchantsByCode(merchantCode: string): MerchantLookupRow[] {
  return db
    .prepare(
      `SELECT id, name, sales_name, merchant_code FROM merchants
       WHERE merchant_code IS NOT NULL AND TRIM(merchant_code) = ?`
    )
    .all(merchantCode) as MerchantLookupRow[];
}

/** 同一编号多条商户时，选保留条（导入与迁移共用规则） */
export function pickMerchantAmongDuplicateCode(
  merchantCode: string,
  rows: MerchantLookupRow[]
): MerchantLookupRow {
  if (rows.length === 1) return rows[0];

  const keepId = DUPLICATE_CODE_KEEP_MERCHANT_ID[merchantCode];
  if (keepId != null) {
    const kept = rows.find((r) => r.id === keepId);
    if (kept) return kept;
  }

  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => "?").join(", ");
  const lastTxn = db
    .prepare(
      `SELECT merchant_id as merchantId, MAX(txn_time) as lastTime
       FROM transactions
       WHERE merchant_id IN (${placeholders})
       GROUP BY merchant_id`
    )
    .all(...ids) as { merchantId: number; lastTime: string | null }[];

  let best = rows[0];
  let bestTime = "";
  for (const row of rows) {
    const hit = lastTxn.find((t) => t.merchantId === row.id);
    const t = hit?.lastTime ?? "";
    if (t > bestTime || (t === bestTime && row.id > best.id)) {
      best = row;
      bestTime = t;
    }
  }
  return best;
}

export function findMerchantIdByCodeOnly(merchantCode: string): number | undefined {
  const rows = listMerchantsByCode(merchantCode);
  if (rows.length === 0) return undefined;
  return pickMerchantAmongDuplicateCode(merchantCode, rows).id;
}