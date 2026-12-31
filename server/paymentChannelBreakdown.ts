import { db } from "./db.js";
import { getMtdThroughYesterdayLabel, personalDashboardRole } from "./analytics.js";
import { getMtdThroughYesterdayRange } from "./calendarMonth.js";
import { getManagerScopeSalesUserIds } from "./managerTeam.js";
import { SUCCESS_CONSUMPTION_TXN_SQL } from "./paymentChannel.js";

export type PaymentChannelBreakdownKey =
  | "master"
  | "visa"
  | "alipay_cn"
  | "wechat_cn"
  | "alipay_hk"
  | "wechat_hk"
  | "unionpay"
  | "amex"
  | "octopus"
  | "unidentified_scan"
  | "other";

export const PAYMENT_CHANNEL_BREAKDOWN_KEYS: PaymentChannelBreakdownKey[] = [
  "master",
  "visa",
  "alipay_cn",
  "wechat_cn",
  "alipay_hk",
  "wechat_hk",
  "unionpay",
  "amex",
  "octopus",
  "unidentified_scan",
  "other",
];

export const PAYMENT_CHANNEL_BREAKDOWN_LABELS: Record<PaymentChannelBreakdownKey, string> = {
  master: "Master",
  visa: "Visa",
  alipay_cn: "支付寶",
  wechat_cn: "微信",
  alipay_hk: "香港支付寶",
  wechat_hk: "香港微信",
  unionpay: "銀聯",
  amex: "AMEX",
  octopus: "八達通",
  unidentified_scan: "未識別掃碼",
  other: "其他",
};

function trim(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function normalizedTxnText(payWallet: string, txnName: string): string {
  return `${payWallet} ${txnName}`.toLowerCase().replace(/[_\s·]+/g, " ");
}

/** 名稱或錢包已能辨識為微信／支付寶（含 ALIPAY、wx-CN/HK） */
export function hasIdentifiedWechatAlipayProvider(
  payWallet: string | null | undefined,
  txnName: string
): boolean {
  const wallet = trim(payWallet);
  if (wallet === "ALIPAY_CN" || wallet === "ALIPAY_HK" || wallet === "wx-CN" || wallet === "wx-HK") {
    return true;
  }
  const raw = normalizedTxnText(wallet, txnName);
  if (
    /\bwechat\b/.test(raw) ||
    /\bweixin\b/.test(raw) ||
    /\balipay\b/.test(raw) ||
    /\bwx cn\b/.test(raw) ||
    /\bwx hk\b/.test(raw)
  ) {
    return true;
  }
  if (
    txnName.includes("微信") ||
    txnName.includes("支付寶") ||
    txnName.includes("支付宝")
  ) {
    return true;
  }
  return false;
}

/** pay_wallet 為空、名稱含掃碼且無法辨識微信／支付寶 → 未識別掃碼 */
export function isUnidentifiedScanTransaction(
  payWallet: string | null | undefined,
  txnName: string
): boolean {
  if (trim(payWallet)) return false;
  const name = trim(txnName);
  if (!name.includes("扫码") && !name.includes("掃碼")) return false;
  return !hasIdentifiedWechatAlipayProvider("", txnName);
}

/** 與 SQL CASE 保持一致，供單測與導入後校驗 */
export function classifyPaymentChannelBreakdown(
  payWallet: string | null | undefined,
  txnName: string
): PaymentChannelBreakdownKey {
  const wallet = trim(payWallet);
  const name = trim(txnName);
  const walletUpper = wallet.toUpperCase();
  const nameUpper = name.toUpperCase();

  if (walletUpper === "MASTER" || walletUpper === "MASTER_CARD") return "master";
  if (
    !wallet &&
    (nameUpper.includes("MASTER") || name.includes("万事达") || name.includes("萬事達"))
  ) {
    return "master";
  }

  if (walletUpper === "VISA" || walletUpper === "VISA_CARD") return "visa";
  if (!wallet && nameUpper.includes("VISA")) return "visa";

  if (wallet === "ALIPAY_CN") return "alipay_cn";
  if (wallet === "wx-CN") return "wechat_cn";
  if (wallet === "ALIPAY_HK") return "alipay_hk";
  if (wallet === "wx-HK") return "wechat_hk";

  const raw = `${wallet} ${name}`.toLowerCase().replace(/[_\s·]+/g, " ");
  if (walletUpper === "UNIONPAY" || wallet === "UnionPay") return "unionpay";
  if (
    /\bunion\s*pay\b/.test(raw) ||
    /\bunionpay\b/.test(raw) ||
    name.includes("银联") ||
    name.includes("銀聯") ||
    wallet.includes("银联") ||
    wallet.includes("銀聯")
  ) {
    return "unionpay";
  }

  if (walletUpper === "AMEX" || walletUpper === "AMEX_CARD") return "amex";

  if (
    name.toLowerCase().includes("octopus") ||
    name.includes("八達通") ||
    name.includes("八达通")
  ) {
    return "octopus";
  }

  if (isUnidentifiedScanTransaction(payWallet, txnName)) return "unidentified_scan";

  return "other";
}

/** transactions 別名須為 t */
export const PAYMENT_CHANNEL_BREAKDOWN_CASE_SQL = `CASE
  WHEN UPPER(TRIM(COALESCE(t.pay_wallet, ''))) IN ('MASTER', 'MASTER_CARD')
    OR (
      TRIM(COALESCE(t.pay_wallet, '')) = ''
      AND (
        UPPER(t.txn_name) LIKE '%MASTER%'
        OR INSTR(t.txn_name, '万事达') > 0
        OR INSTR(t.txn_name, '萬事達') > 0
      )
    )
  THEN 'master'
  WHEN UPPER(TRIM(COALESCE(t.pay_wallet, ''))) IN ('VISA', 'VISA_CARD')
    OR (TRIM(COALESCE(t.pay_wallet, '')) = '' AND UPPER(t.txn_name) LIKE '%VISA%')
  THEN 'visa'
  WHEN TRIM(COALESCE(t.pay_wallet, '')) = 'ALIPAY_CN' THEN 'alipay_cn'
  WHEN TRIM(COALESCE(t.pay_wallet, '')) = 'wx-CN' THEN 'wechat_cn'
  WHEN TRIM(COALESCE(t.pay_wallet, '')) = 'ALIPAY_HK' THEN 'alipay_hk'
  WHEN TRIM(COALESCE(t.pay_wallet, '')) = 'wx-HK' THEN 'wechat_hk'
  WHEN UPPER(TRIM(COALESCE(t.pay_wallet, ''))) = 'UNIONPAY'
    OR TRIM(COALESCE(t.pay_wallet, '')) = 'UnionPay'
    OR LOWER(COALESCE(t.pay_wallet, '') || ' ' || COALESCE(t.txn_name, '')) LIKE '%union%pay%'
    OR LOWER(COALESCE(t.pay_wallet, '') || ' ' || COALESCE(t.txn_name, '')) LIKE '%unionpay%'
    OR INSTR(COALESCE(t.pay_wallet, '') || COALESCE(t.txn_name, ''), '银联') > 0
    OR INSTR(COALESCE(t.pay_wallet, '') || COALESCE(t.txn_name, ''), '銀聯') > 0
  THEN 'unionpay'
  WHEN UPPER(TRIM(COALESCE(t.pay_wallet, ''))) IN ('AMEX', 'AMEX_CARD') THEN 'amex'
  WHEN LOWER(t.txn_name) LIKE '%octopus%'
    OR INSTR(t.txn_name, '八達通') > 0
    OR INSTR(t.txn_name, '八达通') > 0
  THEN 'octopus'
  WHEN TRIM(COALESCE(t.pay_wallet, '')) = ''
    AND (INSTR(t.txn_name, '扫码') > 0 OR INSTR(t.txn_name, '掃碼') > 0)
    AND NOT (
      INSTR(t.txn_name, '微信') > 0
      OR INSTR(t.txn_name, '支付寶') > 0
      OR INSTR(t.txn_name, '支付宝') > 0
      OR LOWER(t.txn_name) LIKE '%wechat%'
      OR LOWER(t.txn_name) LIKE '%weixin%'
      OR LOWER(t.txn_name) LIKE '%alipay%'
      OR LOWER(t.txn_name) LIKE '%wx-cn%'
      OR LOWER(t.txn_name) LIKE '%wx-hk%'
    )
  THEN 'unidentified_scan'
  ELSE 'other'
END`;

export interface PaymentChannelShareRow {
  key: PaymentChannelBreakdownKey;
  label: string;
  txnCount: number;
  amount: number;
  txnSharePercent: number;
  amountSharePercent: number;
}

export interface PaymentChannelShareSnapshot {
  mtdLabel: string;
  totalTxnCount: number;
  totalAmount: number;
  channels: PaymentChannelShareRow[];
}

function merchantAccessClause(
  role: string,
  userId: number,
  alias = "m"
): { clause: string; params: number[] } {
  if (role === "admin") return { clause: "", params: [] };
  if (role === "sales") return { clause: `AND ${alias}.sales_user_id = ?`, params: [userId] };
  if (role === "manager") {
    const ids = getManagerScopeSalesUserIds(userId);
    if (ids.length === 0) return { clause: "AND 1 = 0", params: [] };
    const placeholders = ids.map(() => "?").join(", ");
    return { clause: `AND ${alias}.sales_user_id IN (${placeholders})`, params: ids };
  }
  return { clause: `AND ${alias}.sales_user_id = ?`, params: [userId] };
}

function percentShare(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

function buildShareSnapshot(
  rows: { key: string; txnCount: number; amount: number }[]
): PaymentChannelShareSnapshot {
  const mtd = getMtdThroughYesterdayRange();
  const byKey = new Map<string, { txnCount: number; amount: number }>();
  for (const row of rows) {
    byKey.set(row.key, {
      txnCount: row.txnCount,
      amount: Math.round(row.amount * 100) / 100,
    });
  }

  for (const [key, bucket] of [...byKey.entries()]) {
    if (!(PAYMENT_CHANNEL_BREAKDOWN_KEYS as string[]).includes(key)) {
      const other = byKey.get("other") ?? { txnCount: 0, amount: 0 };
      byKey.set("other", {
        txnCount: other.txnCount + bucket.txnCount,
        amount: Math.round((other.amount + bucket.amount) * 100) / 100,
      });
      byKey.delete(key);
    }
  }

  let totalTxnCount = 0;
  let totalAmount = 0;
  for (const key of PAYMENT_CHANNEL_BREAKDOWN_KEYS) {
    const bucket = byKey.get(key);
    totalTxnCount += bucket?.txnCount ?? 0;
    totalAmount += bucket?.amount ?? 0;
  }
  totalAmount = Math.round(totalAmount * 100) / 100;

  const channelRows: PaymentChannelShareRow[] = PAYMENT_CHANNEL_BREAKDOWN_KEYS.map((key) => {
    const bucket = byKey.get(key);
    const txnCount = bucket?.txnCount ?? 0;
    const amount = bucket?.amount ?? 0;
    return {
      key,
      label: PAYMENT_CHANNEL_BREAKDOWN_LABELS[key],
      txnCount,
      amount,
      txnSharePercent: percentShare(txnCount, totalTxnCount),
      amountSharePercent: percentShare(amount, totalAmount),
    };
  });

  channelRows.sort((a, b) => {
    if (b.amount !== a.amount) return b.amount - a.amount;
    return b.txnCount - a.txnCount;
  });

  return {
    mtdLabel: getMtdThroughYesterdayLabel(),
    totalTxnCount,
    totalAmount,
    channels: channelRows,
  };
}

function queryPaymentChannelShareMtd(
  userId: number,
  role: string,
  merchantId?: number
): PaymentChannelShareSnapshot {
  const mtd = getMtdThroughYesterdayRange();
  const access = merchantId != null ? { clause: "", params: [] as number[] } : merchantAccessClause(role, userId);

  const sql = `
    SELECT ch as key, COUNT(*) as txnCount, COALESCE(SUM(sub.amount), 0) as amount
    FROM (
      SELECT t.amount,
        ${PAYMENT_CHANNEL_BREAKDOWN_CASE_SQL} as ch
      FROM transactions t
      INNER JOIN merchants m ON m.id = t.merchant_id
      WHERE substr(t.txn_time, 1, 10) >= ?
        AND substr(t.txn_time, 1, 10) <= ?
        AND ${SUCCESS_CONSUMPTION_TXN_SQL}
        ${merchantId != null ? "AND t.merchant_id = ?" : access.clause}
    ) sub
    GROUP BY ch
  `;

  const params: Array<string | number> = [mtd.start, mtd.end];
  if (merchantId != null) params.push(merchantId);
  else params.push(...access.params);

  const rows = db.prepare(sql).all(...params) as {
    key: string;
    txnCount: number;
    amount: number;
  }[];

  return buildShareSnapshot(rows);
}

/** 工作台：與本月累計交易額相同商戶範圍（Leader 為本人） */
export function getPaymentChannelShareForDashboard(
  userId: number,
  role: string
): PaymentChannelShareSnapshot {
  return queryPaymentChannelShareMtd(userId, personalDashboardRole(role));
}

export function getPaymentChannelShareForMerchant(merchantId: number): PaymentChannelShareSnapshot {
  return queryPaymentChannelShareMtd(0, "admin", merchantId);
}