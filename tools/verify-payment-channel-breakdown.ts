import {
  classifyPaymentChannelBreakdown,
  PAYMENT_CHANNEL_BREAKDOWN_KEYS,
} from "../server/paymentChannelBreakdown.js";

const cases: [string, string, string][] = [
  ["MASTER", "消費", "master"],
  ["MASTER_CARD", "", "master"],
  ["", "MASTER 刷卡", "master"],
  ["VISA", "", "visa"],
  ["VISA_CARD", "", "visa"],
  ["", "VISA", "visa"],
  ["ALIPAY_CN", "", "alipay_cn"],
  ["wx-CN", "", "wechat_cn"],
  ["ALIPAY_HK", "", "alipay_hk"],
  ["wx-HK", "", "wechat_hk"],
  ["UnionPay", "", "unionpay"],
  ["", "銀聯掃碼", "unionpay"],
  ["AMEX", "", "amex"],
  ["AMEX_CARD", "", "amex"],
  ["", "octopus 八達通", "octopus"],
  ["", "掃碼", "unidentified_scan"],
  ["", "消費 · 扫码", "unidentified_scan"],
  ["", "消費 · 掃碼", "unidentified_scan"],
  ["", "微信 · 扫码", "other"],
  ["UNKNOWN_WALLET", "其他", "other"],
];

let failed = 0;
for (const [wallet, name, expected] of cases) {
  const got = classifyPaymentChannelBreakdown(wallet, name);
  if (got !== expected) {
    console.error(`FAIL wallet=${JSON.stringify(wallet)} name=${JSON.stringify(name)}: expected ${expected}, got ${got}`);
    failed++;
  }
}

if (PAYMENT_CHANNEL_BREAKDOWN_KEYS.length !== 11) {
  console.error(`FAIL expected 11 channel keys, got ${PAYMENT_CHANNEL_BREAKDOWN_KEYS.length}`);
  failed++;
}

if (failed > 0) {
  process.exit(1);
}
console.log(`OK ${cases.length} classification cases`);