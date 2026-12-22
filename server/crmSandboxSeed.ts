import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { db } from "./db.js";
import { uploadDir } from "./followUp.js";
import { addDaysYmd, hkToday } from "./crm.js";

function crc32(buf: Buffer): number {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return ~c >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** 沙箱用的店面示意，避免 10×10 佔位圖在檔案裡看起來是空白。 */
function shopPhoto(wall: [number, number, number]): Buffer {
  const w = 480;
  const h = 300;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      let r = 214;
      let g = 224;
      let b = 214;
      if (y > 214) {
        r = 92;
        g = 98;
        b = 94;
      }
      if (x > 150 && x < 330 && y > 64 && y < 220) {
        r = wall[0];
        g = wall[1];
        b = wall[2];
      }
      if (x > 160 && x < 320 && y > 72 && y < 98) {
        r = 255;
        g = 246;
        b = 230;
      }
      if (((x > 175 && x < 215) || (x > 265 && x < 305)) && y > 112 && y < 158) {
        r = 176;
        g = 208;
        b = 214;
      }
      if (x > 214 && x < 266 && y > 158 && y < 220) {
        r = 42;
        g = 48;
        b = 46;
      }
      const i = y * (w * 4 + 1) + 1 + x * 4;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
      raw[i + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function userId(username: string): number {
  const row = db.prepare(`SELECT id FROM users WHERE username = ?`).get(username) as { id: number } | undefined;
  if (!row) throw new Error(`缺少用戶 ${username}`);
  return row.id;
}

function photo(leadId: number, name: string, wall: [number, number, number]) {
  const png = shopPhoto(wall);
  const stored = `crm-seed-${leadId}.png`;
  fs.writeFileSync(path.join(uploadDir, stored), png);
  db.prepare(
    `INSERT INTO crm_photos (lead_id, stored_name, original_name, mime_type, file_size) VALUES (?, ?, ?, 'image/png', ?)`
  ).run(leadId, stored, name, png.length);
}

function lead(input: {
  name: string;
  phone: string;
  region: string;
  district?: string;
  address?: string;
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
       (name, contact, phone, address, region, district, products, note, owner_user_id, stage, next_on, overdue, created_on)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.name,
      input.contact ?? "—",
      input.phone,
      input.address ?? "",
      input.region,
      input.district ?? "",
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
    district: "灣仔",
    address: "軒尼詩道200號寫字樓21樓",
    products: ["碼牌"],
    note: "午市客人多，想先看碼牌",
    ownerId: sam,
    stage: "待首次聯繫",
    nextOn: today,
    overdue: 0,
    createdOn: yesterday,
    contact: "陳生",
  });
  photo(a, "灣仔茶餐廳.jpg", [196, 92, 74]);
  act(a, "錄入", yesterday, "門口拍過，約今天再通電", "已錄入", today, sam);

  const b = lead({
    name: "銅鑼灣藥房",
    phone: "6988 2210",
    region: "香港地區",
    district: "銅鑼灣",
    address: "告士打道280號世貿中心8樓",
    products: ["掃碼點餐", "旺寶 AI"],
    note: "想同時上點餐和會員",
    ownerId: sam,
    stage: "需求確認中",
    nextOn: yesterday,
    overdue: 1,
    createdOn: lastWeek,
    contact: "李姑娘",
  });
  photo(b, "銅鑼灣藥房.jpg", [70, 122, 168]);
  act(b, "錄入", lastWeek, "店內已看過收銀位", "已錄入", null, sam);
  act(b, "上門拜訪", addDaysYmd(today, -3), "確認要點餐加會員，約昨天回覆", "有進展", yesterday, sam);

  const c = lead({
    name: "尖沙咀精品店",
    phone: "5110 8832",
    region: "香港地區",
    district: "尖沙咀",
    address: "彌敦道100號 The ONE 寫字樓15樓",
    products: ["POS 機"],
    note: "等老闆拍板機型",
    ownerId: sam,
    stage: "待確認",
    nextOn: plus3,
    overdue: 0,
    createdOn: addDaysYmd(today, -12),
    contact: "周太",
  });
  photo(c, "尖沙咀精品店.jpg", [120, 86, 150]);
  act(c, "錄入", addDaysYmd(today, -12), "新客錄入", "已錄入", null, sam);
  act(c, "電話", addDaysYmd(today, -2), "方案已講清，三天後等確認", "順利", plus3, sam);
  act(c, "階段變更", addDaysYmd(today, -2), "階段由「需求確認中」改為「待確認」", "階段更新", null, sam);

  const d = lead({
    name: "中環咖啡",
    phone: "9330 1766",
    region: "香港地區",
    district: "中環",
    address: "皇后大道中99號中環中心28樓",
    products: ["收銀系統"],
    note: "上月已裝機",
    ownerId: sam,
    stage: "已成交",
    nextOn: null,
    overdue: 0,
    createdOn: addDaysYmd(today, -20),
    contact: "Amy",
  });
  photo(d, "中環咖啡.jpg", [92, 64, 48]);
  act(d, "錄入", addDaysYmd(today, -20), "新客錄入", "已錄入", null, winnie);
  act(d, "移交記錄", addDaysYmd(today, -15), "Winnie 移交予 Sam：區域調整", "已移交", null, admin);
  act(d, "成交", addDaysYmd(today, -10), "老闆當面說裝", "成交", null, sam);
  db.prepare(
    `INSERT INTO crm_transfers (lead_id, from_user_id, to_user_id, note, transferred_on, actor_user_id)
     VALUES (?, ?, ?, '區域調整', ?, ?)`
  ).run(d, winnie, sam, addDaysYmd(today, -15), admin);

  const e = lead({
    name: "旺角奶茶",
    phone: "6123 8800",
    region: "香港地區",
    address: "旺角彌敦道688號頂好商業大廈12樓（舊資料未拆區域）",
    products: ["碼牌", "掃碼點餐"],
    note: "暫停，等裝修完",
    ownerId: winnie,
    stage: "停滯待激活",
    nextOn: addDaysYmd(today, -4),
    overdue: 1,
    createdOn: addDaysYmd(today, -30),
    contact: "王店長",
  });
  photo(e, "旺角奶茶.jpg", [214, 122, 58]);
  act(e, "錄入", addDaysYmd(today, -30), "新客錄入", "已錄入", null, winnie);
  act(e, "電話", addDaysYmd(today, -4), "裝修未完，先停", "需關注", addDaysYmd(today, -4), winnie);

  const f = lead({
    name: "觀塘工廈食堂",
    phone: "6766 0908",
    region: "香港地區",
    district: "長沙灣",
    address: "長沙灣道909號瑞峰商業中心6樓",
    products: ["掃碼點餐"],
    note: "下週約見老闆",
    ownerId: winnie,
    stage: "待首次聯繫",
    nextOn: plus3,
    overdue: 0,
    createdOn: addDaysYmd(today, -1),
    contact: "林生",
  });
  photo(f, "觀塘工廈食堂.jpg", [64, 122, 96]);
  act(f, "錄入", addDaysYmd(today, -1), "只留了電話，約三天後上門", "已錄入", plus3, winnie);

  console.log("  CRM 沙箱：6 條跟進客戶（Sam 4 / Winnie 2）");
}
