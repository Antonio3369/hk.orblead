import fs from "node:fs";
import path from "node:path";
import { db } from "./db.js";
import { uploadDir } from "./followUp.js";
import { addDaysYmd, hkToday } from "./crm.js";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSFMAAQAzWAn3S8nK0QAAAABJRU5ErkJggg==",
  "base64"
);

function userId(username: string): number {
  const row = db.prepare(`SELECT id FROM users WHERE username = ?`).get(username) as { id: number } | undefined;
  if (!row) throw new Error(`缺少用戶 ${username}`);
  return row.id;
}

function photo(leadId: number, name: string) {
  const stored = `crm-seed-${leadId}.png`;
  fs.writeFileSync(path.join(uploadDir, stored), PNG);
  db.prepare(
    `INSERT INTO crm_photos (lead_id, stored_name, original_name, mime_type, file_size) VALUES (?, ?, ?, 'image/png', ?)`
  ).run(leadId, stored, name, PNG.length);
}

function lead(input: {
  name: string;
  phone: string;
  region: string;
  products: string[];
  note: string;
  ownerId: number;
  stage: string;
  nextOn: string | null;
  overdue: number;
  createdOn: string;
  contact?: string;
}): number {
  const ins = db
    .prepare(
      `INSERT INTO crm_leads
       (name, contact, phone, region, products, note, owner_user_id, stage, next_on, overdue, created_on)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.name,
      input.contact ?? "—",
      input.phone,
      input.region,
      JSON.stringify(input.products),
      input.note,
      input.ownerId,
      input.stage,
      input.nextOn,
      input.overdue,
      input.createdOn
    );
  return Number(ins.lastInsertRowid);
}

function act(
  leadId: number,
  way: string,
  activityOn: string,
  text: string,
  result: string,
  nextOn: string | null,
  actorId: number
) {
  db.prepare(
    `INSERT INTO crm_activities (lead_id, way, activity_on, text, result, next_on, actor_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(leadId, way, activityOn, text, result, nextOn, actorId);
}

/** 只給沙箱看版用，生產庫不會呼叫。 */
export function seedSandboxCrm(): void {
  const existing = db.prepare(`SELECT COUNT(*) as c FROM crm_leads`).get() as { c: number };
  if (existing.c > 0) return;

  const sam = userId("sam202512");
  const winnie = userId("Winnie202512");
  const admin = userId("admin");
  const today = hkToday();
  const yesterday = addDaysYmd(today, -1);
  const plus3 = addDaysYmd(today, 3);
  const lastWeek = addDaysYmd(today, -7);

  const a = lead({
    name: "灣仔茶餐廳",
    phone: "9123 4401",
    region: "香港地區",
    products: ["碼牌"],
    note: "午市客人多，想先看碼牌",
    ownerId: sam,
    stage: "待首次聯繫",
    nextOn: today,
    overdue: 0,
    createdOn: yesterday,
    contact: "陳生",
  });
  photo(a, "灣仔茶餐廳.jpg");
  act(a, "錄入", yesterday, "門口拍過，約今天再通電", "已錄入", today, sam);

  const b = lead({
    name: "銅鑼灣藥房",
    phone: "6988 2210",
    region: "香港地區",
    products: ["掃碼點餐", "旺寶 AI"],
    note: "想同時上點餐和會員",
    ownerId: sam,
    stage: "需求確認中",
    nextOn: yesterday,
    overdue: 1,
    createdOn: lastWeek,
    contact: "李姑娘",
  });
  photo(b, "銅鑼灣藥房.jpg");
  act(b, "錄入", lastWeek, "店內已看過收銀位", "已錄入", null, sam);
  act(b, "上門拜訪", addDaysYmd(today, -3), "確認要點餐加會員，約昨天回覆", "有進展", yesterday, sam);

  const c = lead({
    name: "尖沙咀精品店",
    phone: "5110 8832",
    region: "香港地區",
    products: ["POS 機"],
    note: "等老闆拍板機型",
    ownerId: sam,
    stage: "待確認",
    nextOn: plus3,
    overdue: 0,
    createdOn: addDaysYmd(today, -12),
    contact: "周太",
  });
  photo(c, "尖沙咀精品店.jpg");
  act(c, "錄入", addDaysYmd(today, -12), "新客錄入", "已錄入", null, sam);
  act(c, "電話", addDaysYmd(today, -2), "方案已講清，三天後等確認", "順利", plus3, sam);
  act(c, "階段變更", addDaysYmd(today, -2), "階段由「需求確認中」改為「待確認」", "階段更新", null, sam);

  const d = lead({
    name: "中環咖啡",
    phone: "9330 1766",
    region: "香港地區",
    products: ["收銀系統"],
    note: "上月已裝機",
    ownerId: sam,
    stage: "已成交",
    nextOn: null,
    overdue: 0,
    createdOn: addDaysYmd(today, -20),
    contact: "Amy",
  });
  photo(d, "中環咖啡.jpg");
  act(d, "錄入", addDaysYmd(today, -20), "新客錄入", "已錄入", null, winnie);
  act(d, "移交記錄", addDaysYmd(today, -15), "Winnie 移交予 Sam：區域調整", "已移交", null, admin);
  act(d, "成交", addDaysYmd(today, -10), "老闆當面說裝", "成交", null, sam);
  db.prepare(
    `INSERT INTO crm_transfers (lead_id, from_user_id, to_user_id, note, transferred_on, actor_user_id)
     VALUES (?, ?, ?, '區域調整', ?, ?)`
  ).run(d, winnie, sam, addDaysYmd(today, -15), admin);

  const e = lead({
    name: "深圳南山奶茶",
    phone: "138 0000 2211",
    region: "大陸地區",
    products: ["碼牌", "掃碼點餐"],
    note: "暫停，等裝修完",
    ownerId: winnie,
    stage: "停滯待激活",
    nextOn: addDaysYmd(today, -4),
    overdue: 1,
    createdOn: addDaysYmd(today, -30),
    contact: "王店長",
  });
  photo(e, "深圳南山奶茶.jpg");
  act(e, "錄入", addDaysYmd(today, -30), "新客錄入", "已錄入", null, winnie);
  act(e, "電話", addDaysYmd(today, -4), "裝修未完，先停", "需關注", addDaysYmd(today, -4), winnie);

  const f = lead({
    name: "觀塘工廈食堂",
    phone: "6766 0908",
    region: "香港地區",
    products: ["掃碼點餐"],
    note: "下週約見老闆",
    ownerId: winnie,
    stage: "待首次聯繫",
    nextOn: plus3,
    overdue: 0,
    createdOn: addDaysYmd(today, -1),
    contact: "林生",
  });
  photo(f, "觀塘工廈食堂.jpg");
  act(f, "錄入", addDaysYmd(today, -1), "只留了電話，約三天後上門", "已錄入", plus3, winnie);

  console.log("  CRM 沙箱：6 條跟進客戶（Sam 4 / Winnie 2）");
}
