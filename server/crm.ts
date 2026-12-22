import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { UserRole } from "./auth.js";
import { db, runTransaction } from "./db.js";
import { uploadDir } from "./followUp.js";
import { getLeaderSalesUserIds } from "./leaderTeam.js";
import { getManagerScopeSalesUserIds } from "./managerTeam.js";
import { normalizeCrmPhoto } from "./crmPhotoProcess.js";

export const CRM_STAGES = ["待首次聯繫", "需求確認中", "待確認", "已成交", "停滯待激活"] as const;
export const CRM_PRODUCTS = ["旺寶 AI", "掃碼點餐", "碼牌", "POS 機", "收銀系統"] as const;
export const CRM_DISTRICTS = [
  "中西區",
  "灣仔區",
  "東區",
  "南區",
  "油尖旺區",
  "深水埗區",
  "九龍城區",
  "黃大仙區",
  "觀塘區",
  "葵青區",
  "荃灣區",
  "屯門區",
  "元朗區",
  "北區",
  "大埔區",
  "沙田區",
  "西貢區",
  "離島區",
] as const;
const CRM_REGION = "香港地區";
const LOG_WAYS = ["首次拜訪", "上門拜訪", "電話"] as const;
const LOG_RESULTS = ["順利", "有進展", "需關注"] as const;

const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
]);

export class CrmError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

export interface CrmActor {
  id: number;
  role: UserRole;
}

export interface CrmLeadRow {
  id: number;
  name: string;
  contact: string;
  phone: string;
  address: string;
  region: string;
  district: string;
  products: string[];
  note: string;
  ownerUserId: number;
  ownerName: string;
  stage: string;
  merchantId: number | null;
  nextOn: string | null;
  overdue: boolean;
  doneOn: string | null;
  canUndo: boolean;
  createdOn: string;
  photoId: number | null;
  photoIds: number[];
  followCount: number;
  recent: { way: string; text: string; activityOn: string }[];
}

export interface CrmActivityRow {
  id: number;
  way: string;
  activityOn: string;
  text: string;
  result: string;
  nextOn: string | null;
  actorName: string;
}

export interface CrmTransferRow {
  id: number;
  leadId: number;
  leadName: string;
  fromName: string;
  toName: string;
  note: string;
  transferredOn: string;
  followCount: number;
}

export interface CrmLeadDetail extends CrmLeadRow {
  activities: CrmActivityRow[];
  transfers: CrmTransferRow[];
}

interface LeadDb {
  id: number;
  name: string;
  contact: string;
  phone: string;
  address: string;
  region: string;
  district: string;
  products: string;
  note: string;
  owner_user_id: number;
  owner_name: string;
  stage: string;
  merchant_id: number | null;
  next_on: string | null;
  overdue: number;
  done_on: string | null;
  undo_json: string | null;
  created_on: string;
}

export function hkToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function advanceStage(stage: string): string {
  if (stage === "待首次聯繫") return "需求確認中";
  if (stage === "需求確認中") return "待確認";
  if (stage === "待確認") return "待確認";
  if (stage === "停滯待激活") return "需求確認中";
  return stage;
}

function visibleOwnerSql(actor: CrmActor): { sql: string; params: number[] } {
  if (actor.role === "admin") return { sql: "1 = 1", params: [] };
  if (actor.role === "leader") {
    const ids = [actor.id, ...getLeaderSalesUserIds(actor.id)];
    const marks = ids.map(() => "?").join(", ");
    return { sql: `l.owner_user_id IN (${marks})`, params: ids };
  }
  if (actor.role === "manager") {
    const ids = getManagerScopeSalesUserIds(actor.id);
    if (ids.length === 0) return { sql: "1 = 0", params: [] };
    const marks = ids.map(() => "?").join(", ");
    return { sql: `l.owner_user_id IN (${marks})`, params: ids };
  }
  return { sql: "l.owner_user_id = ?", params: [actor.id] };
}

function canWrite(actor: CrmActor, ownerUserId: number): boolean {
  if (actor.role === "admin") return true;
  return ownerUserId === actor.id;
}

function expireStaleDone(): void {
  const today = hkToday();
  db.prepare(
    `UPDATE crm_leads SET done_on = NULL, undo_json = NULL
     WHERE done_on IS NOT NULL AND done_on != ?`
  ).run(today);
}

function activityCount(leadId: number): number {
  const row = db.prepare(`SELECT COUNT(*) as c FROM crm_activities WHERE lead_id = ?`).get(leadId) as {
    c: number;
  };
  return row.c;
}

function latestNext(leadId: number): string | null {
  const row = db
    .prepare(
      `SELECT next_on FROM crm_activities
       WHERE lead_id = ? AND next_on IS NOT NULL AND TRIM(next_on) != ''
       ORDER BY id DESC LIMIT 1`
    )
    .get(leadId) as { next_on: string } | undefined;
  return row?.next_on ?? null;
}

function syncNext(leadId: number, overdue?: number): void {
  const next = latestNext(leadId);
  const today = hkToday();
  const flag = overdue ?? (next && next < today ? 1 : 0);
  db.prepare(`UPDATE crm_leads SET next_on = ?, overdue = ? WHERE id = ?`).run(next, flag, leadId);
}

/** 成交只清掉客戶目前的下次跟進。歷史跟進上的日期留著，撤銷成交時才能找回。 */
function clearAllNext(leadId: number): void {
  db.prepare(`UPDATE crm_leads SET next_on = NULL, overdue = 0 WHERE id = ?`).run(leadId);
}

function listPhotoIds(leadId: number): number[] {
  const rows = db
    .prepare(`SELECT id FROM crm_photos WHERE lead_id = ? ORDER BY id ASC`)
    .all(leadId) as { id: number }[];
  return rows.map((r) => r.id);
}

function mapLead(row: LeadDb): CrmLeadRow {
  const photoIds = listPhotoIds(row.id);
  const photo = photoIds.length ? { id: photoIds[photoIds.length - 1] } : undefined;
  const today = hkToday();
  let products: string[] = [];
  try {
    const parsed = JSON.parse(row.products) as unknown;
    if (Array.isArray(parsed)) products = parsed.filter((p) => typeof p === "string");
  } catch {
    products = [];
  }
  return {
    id: row.id,
    name: row.name,
    contact: row.contact,
    phone: row.phone,
    address: row.address ?? "",
    region: row.region,
    district: row.district ?? "",
    products,
    note: row.note,
    ownerUserId: row.owner_user_id,
    ownerName: row.owner_name,
    stage: row.stage,
    merchantId: row.merchant_id,
    nextOn: row.next_on,
    overdue: row.overdue === 1 || (!!row.next_on && row.next_on < today),
    doneOn: row.done_on,
    canUndo: !!row.undo_json && row.done_on === today,
    createdOn: row.created_on,
    photoId: photo?.id ?? null,
    photoIds,
    followCount: activityCount(row.id),
    recent: db
      .prepare(
        `SELECT way, text, activity_on as activityOn
         FROM crm_activities WHERE lead_id = ? ORDER BY id DESC LIMIT 3`
      )
      .all(row.id) as unknown as { way: string; text: string; activityOn: string }[],
  };
}

const LEAD_SELECT = `
  SELECT l.id, l.name, l.contact, l.phone, l.address, l.region, l.district, l.products, l.note,
    l.owner_user_id, u.display_name as owner_name, l.stage, l.merchant_id,
    l.next_on, l.overdue, l.done_on, l.undo_json, l.created_on
  FROM crm_leads l
  JOIN users u ON u.id = l.owner_user_id
`;

function loadLead(id: number, actor: CrmActor): LeadDb {
  const scope = visibleOwnerSql(actor);
  const row = db.prepare(`${LEAD_SELECT} WHERE l.id = ? AND ${scope.sql}`).get(id, ...scope.params) as
    | LeadDb
    | undefined;
  if (!row) throw new CrmError(404, "客戶不存在或無權查看");
  return row;
}

function requireWritable(actor: CrmActor, row: LeadDb): void {
  if (!canWrite(actor, row.owner_user_id)) throw new CrmError(403, "只能跟進自己負責的客戶");
}

export function listAssignees(): { id: number; displayName: string; role: UserRole }[] {
  return db
    .prepare(
      `SELECT id, display_name as displayName, role
       FROM users
       WHERE role IN ('sales', 'leader') AND COALESCE(enabled, 1) = 1
       ORDER BY role, display_name`
    )
    .all() as unknown as { id: number; displayName: string; role: UserRole }[];
}

/** 側欄紅點：今天還沒跟的客戶，已成交和今天已跟的不算。 */
export function countCrmDue(actor: CrmActor): number {
  expireStaleDone();
  const scope = visibleOwnerSql(actor);
  const today = hkToday();
  const row = db
    .prepare(
      `SELECT COUNT(*) as c FROM crm_leads l
       WHERE ${scope.sql}
         AND l.stage != '已成交'
         AND (l.done_on IS NULL OR l.done_on != ?)
         AND (
           (l.next_on IS NOT NULL AND TRIM(l.next_on) != '' AND l.next_on <= ?)
           OR l.overdue = 1
           OR l.stage = '停滯待激活'
           OR (l.stage = '待首次聯繫' AND (l.next_on IS NULL OR TRIM(l.next_on) = ''))
         )`
    )
    .get(...scope.params, today, today) as { c: number };
  return row.c;
}

export function getCrmHome(actor: CrmActor): { leads: CrmLeadRow[]; monthFollows: number; today: string } {
  expireStaleDone();
  const scope = visibleOwnerSql(actor);
  const rows = db
    .prepare(`${LEAD_SELECT} WHERE ${scope.sql} ORDER BY l.id DESC`)
    .all(...scope.params) as unknown as LeadDb[];
  const today = hkToday();
  const month = today.slice(0, 7);
  const follows = db
    .prepare(
      `SELECT COUNT(*) as c
       FROM crm_activities a
       JOIN crm_leads l ON l.id = a.lead_id
       WHERE ${scope.sql}
         AND substr(a.activity_on, 1, 7) = ?
         AND a.way NOT IN ('階段變更', '移交記錄', '錄入')`
    )
    .get(...scope.params, month) as { c: number };
  return { leads: rows.map(mapLead), monthFollows: follows.c, today };
}

function loadActivities(leadId: number): CrmActivityRow[] {
  return db
    .prepare(
      `SELECT a.id, a.way, a.activity_on as activityOn, a.text, a.result, a.next_on as nextOn,
        COALESCE(u.display_name, '系統') as actorName
       FROM crm_activities a
       LEFT JOIN users u ON u.id = a.actor_user_id
       WHERE a.lead_id = ?
       ORDER BY a.id DESC`
    )
    .all(leadId) as unknown as CrmActivityRow[];
}

function loadTransfers(leadId: number): CrmTransferRow[] {
  const rows = db
    .prepare(
      `SELECT t.id, t.lead_id as leadId, l.name as leadName,
        fu.display_name as fromName, tu.display_name as toName,
        t.note, t.transferred_on as transferredOn
       FROM crm_transfers t
       JOIN crm_leads l ON l.id = t.lead_id
       JOIN users fu ON fu.id = t.from_user_id
       JOIN users tu ON tu.id = t.to_user_id
       WHERE t.lead_id = ?
       ORDER BY t.id DESC`
    )
    .all(leadId) as unknown as Omit<CrmTransferRow, "followCount">[];
  const count = activityCount(leadId);
  return rows.map((r) => ({ ...r, followCount: count }));
}

export function getCrmLead(actor: CrmActor, id: number): CrmLeadDetail {
  expireStaleDone();
  const row = loadLead(id, actor);
  return { ...mapLead(row), activities: loadActivities(id), transfers: loadTransfers(id) };
}

function assertProducts(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : [];
  const products = list.filter((p): p is string => typeof p === "string" && (CRM_PRODUCTS as readonly string[]).includes(p));
  if (products.length === 0) throw new CrmError(400, "請選擇意向產品");
  return [...new Set(products)];
}

function assertYmd(value: unknown): string | null {
  if (value == null || value === "" || value === "待定") return null;
  const text = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new CrmError(400, "下次跟進日期不正確");
  return text;
}

function resolveOwner(actor: CrmActor, requested: unknown): number {
  if (actor.role !== "admin") return actor.id;
  const id = Number(requested);
  if (!id) throw new CrmError(400, "請選擇歸屬人");
  const row = db
    .prepare(
      `SELECT id FROM users WHERE id = ? AND role IN ('sales', 'leader') AND COALESCE(enabled, 1) = 1`
    )
    .get(id) as { id: number } | undefined;
  if (!row) throw new CrmError(400, "歸屬人無效");
  return row.id;
}

interface UploadFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

function assertPhotoMime(mimetype: string): void {
  const lower = mimetype.toLowerCase();
  if (!ALLOWED_MIME.has(lower) && !lower.startsWith("image/")) {
    throw new CrmError(400, "現場照片僅支持 JPG / PNG / WebP / HEIC");
  }
}

async function savePhoto(leadId: number, file: UploadFile): Promise<void> {
  if (!file.size) return;
  assertPhotoMime(file.mimetype);
  let normalized;
  try {
    normalized = await normalizeCrmPhoto(file.buffer, file.mimetype);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "無法處理照片";
    throw new CrmError(400, msg);
  }
  const storedName = `crm-${crypto.randomUUID()}${normalized.ext}`;
  fs.writeFileSync(path.join(uploadDir, storedName), normalized.buffer);
  db.prepare(
    `INSERT INTO crm_photos (lead_id, stored_name, original_name, mime_type, file_size)
     VALUES (?, ?, ?, ?, ?)`
  ).run(leadId, storedName, file.originalname || "photo", normalized.mimetype, normalized.buffer.length);
}

function assertDistrict(value: unknown): string {
  const district = String(value ?? "").trim();
  if (!(CRM_DISTRICTS as readonly string[]).includes(district)) {
    throw new CrmError(400, "請選擇區域");
  }
  return district;
}

export async function createCrmLead(
  actor: CrmActor,
  input: {
    name?: unknown;
    phone?: unknown;
    address?: unknown;
    streetAddress?: unknown;
    district?: unknown;
    contact?: unknown;
    products?: unknown;
    note?: unknown;
    stage?: unknown;
    nextOn?: unknown;
    ownerUserId?: unknown;
  },
  photo: UploadFile | undefined
): Promise<CrmLeadDetail> {
  const name = String(input.name ?? "").trim();
  if (!name) throw new CrmError(400, "請填寫商戶名稱");
  const phone = String(input.phone ?? "").trim();
  if (!phone) throw new CrmError(400, "請填寫聯繫電話");
  const products = assertProducts(input.products);

  const region = CRM_REGION;
  const stageRaw = String(input.stage ?? "待首次聯繫");
  const stage = (CRM_STAGES as readonly string[]).includes(stageRaw) ? stageRaw : "待首次聯繫";
  const nextOn = assertYmd(input.nextOn);
  const ownerId = resolveOwner(actor, input.ownerUserId);
  const contact = String(input.contact ?? "").trim();
  if (!contact) throw new CrmError(400, "請填寫聯繫人");
  const district = assertDistrict(input.district);
  const street = String(input.streetAddress ?? input.address ?? "").trim();
  if (!street) throw new CrmError(400, "請填寫街道及之後");
  const note = String(input.note ?? "").trim();
  const today = hkToday();

  let leadId = 0;
  runTransaction(() => {
    const ins = db
      .prepare(
        `INSERT INTO crm_leads
         (name, contact, phone, address, region, district, products, note, owner_user_id, stage, next_on, overdue, created_on)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        name,
        contact,
        phone,
        street,
        region,
        district,
        JSON.stringify(products),
        note,
        ownerId,
        stage,
        nextOn,
        nextOn && nextOn < today ? 1 : 0,
        today
      );
    leadId = Number(ins.lastInsertRowid);
    db.prepare(
      `INSERT INTO crm_activities
       (lead_id, way, activity_on, text, result, next_on, actor_user_id)
       VALUES (?, '錄入', ?, ?, '已錄入', ?, ?)`
    ).run(leadId, today, note || "新客錄入", nextOn, actor.id);
  });
  if (photo?.size) await savePhoto(leadId, photo);
  return getCrmLead(actor.role === "admin" ? actor : { ...actor, id: actor.id }, leadId);
}

export async function addCrmLeadPhoto(actor: CrmActor, leadId: number, file: UploadFile | undefined): Promise<CrmLeadDetail> {
  const row = loadLead(leadId, actor);
  requireWritable(actor, row);
  if (file?.size) await savePhoto(leadId, file);
  return getCrmLead(actor, leadId);
}

export function updateCrmLeadAddress(
  actor: CrmActor,
  leadId: number,
  input: { district?: unknown; streetAddress?: unknown }
): CrmLeadDetail {
  const row = loadLead(leadId, actor);
  requireWritable(actor, row);
  const district = assertDistrict(input.district);
  const street = String(input.streetAddress ?? "").trim();
  if (!street) throw new CrmError(400, "請填寫街道及之後");
  db.prepare(`UPDATE crm_leads SET district = ?, address = ? WHERE id = ?`).run(district, street, leadId);
  return getCrmLead(actor, leadId);
}

function insertActivity(
  leadId: number,
  way: string,
  text: string,
  result: string,
  nextOn: string | null,
  actorId: number
): void {
  db.prepare(
    `INSERT INTO crm_activities
     (lead_id, way, activity_on, text, result, next_on, actor_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(leadId, way, hkToday(), text, result, nextOn, actorId);
}

function insertStageChange(leadId: number, from: string, to: string, actorId: number): void {
  if (from === to) return;
  insertActivity(leadId, "階段變更", `階段由「${from}」改為「${to}」`, "階段更新", null, actorId);
}

export async function quickFollow(
  actor: CrmActor,
  leadId: number,
  input: { text?: unknown; win?: unknown; nextOn?: unknown },
  photo: UploadFile | undefined
): Promise<CrmLeadDetail> {
  const text = String(input.text ?? "").trim();
  if (!text) throw new CrmError(400, "請寫一句跟進說明");
  const win = input.win === true || input.win === "true" || input.win === 1;
  const nextOn = win ? null : assertYmd(input.nextOn);
  const row = loadLead(leadId, actor);
  requireWritable(actor, row);
  if (row.stage === "已成交") throw new CrmError(400, "已成交客戶不用再推進");

  runTransaction(() => {
    const hLen = activityCount(leadId);
    const snapshot = JSON.stringify({ stage: row.stage, overdue: row.overdue, hLen });
    if (win) {
      clearAllNext(leadId);
      insertActivity(leadId, "成交", text, "成交", null, actor.id);
      insertStageChange(leadId, row.stage, "已成交", actor.id);
      db.prepare(
        `UPDATE crm_leads SET stage = '已成交', done_on = ?, undo_json = ?, overdue = 0, next_on = NULL WHERE id = ?`
      ).run(hkToday(), snapshot, leadId);
      return;
    }
    const nextStage = advanceStage(row.stage);
    const way = row.stage === "待首次聯繫" ? "首次拜訪" : "上門拜訪";
    insertActivity(leadId, way, text, "有進展", nextOn, actor.id);
    insertStageChange(leadId, row.stage, nextStage, actor.id);
    db.prepare(`UPDATE crm_leads SET stage = ?, done_on = ?, undo_json = ? WHERE id = ?`).run(
      nextStage,
      hkToday(),
      snapshot,
      leadId
    );
    syncNext(leadId, nextOn && nextOn < hkToday() ? 1 : 0);
  });
  if (photo?.size) await savePhoto(leadId, photo);
  return getCrmLead(actor, leadId);
}

export function undoQuickFollow(actor: CrmActor, leadId: number): CrmLeadDetail {
  const row = loadLead(leadId, actor);
  requireWritable(actor, row);
  if (!row.undo_json || row.done_on !== hkToday()) throw new CrmError(400, "只能撤銷今天的跟進");
  let snap: { stage: string; overdue: number; hLen: number };
  try {
    snap = JSON.parse(row.undo_json) as { stage: string; overdue: number; hLen: number };
  } catch {
    throw new CrmError(400, "撤銷記錄已失效");
  }
  runTransaction(() => {
    db.prepare(
      `DELETE FROM crm_activities WHERE lead_id = ? AND id NOT IN (
         SELECT id FROM crm_activities WHERE lead_id = ? ORDER BY id ASC LIMIT ?
       )`
    ).run(leadId, leadId, snap.hLen);
    const next = latestNext(leadId);
    db.prepare(
      `UPDATE crm_leads SET stage = ?, overdue = ?, next_on = ?, done_on = NULL, undo_json = NULL WHERE id = ?`
    ).run(snap.stage, snap.overdue ? 1 : 0, next, leadId);
  });
  return getCrmLead(actor, leadId);
}

export function setLeadStage(actor: CrmActor, leadId: number, stage: unknown): CrmLeadDetail {
  const next = String(stage ?? "");
  if (!(CRM_STAGES as readonly string[]).includes(next)) throw new CrmError(400, "階段不正確");
  const row = loadLead(leadId, actor);
  requireWritable(actor, row);
  if (row.stage === next) return getCrmLead(actor, leadId);
  runTransaction(() => {
    if (next === "已成交") clearAllNext(leadId);
    insertStageChange(leadId, row.stage, next, actor.id);
    db.prepare(`UPDATE crm_leads SET stage = ?, undo_json = NULL WHERE id = ?`).run(next, leadId);
    if (next !== "已成交") syncNext(leadId);
  });
  return getCrmLead(actor, leadId);
}

export async function logFollow(
  actor: CrmActor,
  leadId: number,
  input: { way?: unknown; text?: unknown; result?: unknown; nextOn?: unknown },
  photo: UploadFile | undefined
): Promise<CrmLeadDetail> {
  const way = String(input.way ?? "");
  if (!(LOG_WAYS as readonly string[]).includes(way)) throw new CrmError(400, "請選擇跟進方式");
  const text = String(input.text ?? "").trim();
  if (!text) throw new CrmError(400, "請填寫跟進內容");
  const result = String(input.result ?? "有進展");
  if (!(LOG_RESULTS as readonly string[]).includes(result)) throw new CrmError(400, "請選擇跟進結果");
  const nextOn = assertYmd(input.nextOn);
  const row = loadLead(leadId, actor);
  requireWritable(actor, row);
  if (row.stage === "已成交") throw new CrmError(400, "已成交客戶不用再推進");
  runTransaction(() => {
    const nextStage = advanceStage(row.stage);
    insertActivity(leadId, way, text, result, nextOn, actor.id);
    insertStageChange(leadId, row.stage, nextStage, actor.id);
    db.prepare(`UPDATE crm_leads SET stage = ?, undo_json = NULL WHERE id = ?`).run(nextStage, leadId);
    syncNext(leadId, nextOn && nextOn < hkToday() ? 1 : 0);
  });
  if (photo?.size) await savePhoto(leadId, photo);
  return getCrmLead(actor, leadId);
}

export function listVisibleTransfers(actor: CrmActor): CrmTransferRow[] {
  const scope = visibleOwnerSql(actor);
  const rows = db
    .prepare(
      `SELECT t.id, t.lead_id as leadId, l.name as leadName,
        fu.display_name as fromName, tu.display_name as toName,
        t.note, t.transferred_on as transferredOn,
        (SELECT COUNT(*) FROM crm_activities a WHERE a.lead_id = l.id) as followCount
       FROM crm_transfers t
       JOIN crm_leads l ON l.id = t.lead_id
       JOIN users fu ON fu.id = t.from_user_id
       JOIN users tu ON tu.id = t.to_user_id
       WHERE ${scope.sql}
          OR t.from_user_id = ?
          OR t.to_user_id = ?
          ${
            actor.role === "leader"
              ? `OR t.from_user_id IN (SELECT sales_user_id FROM leader_team_members WHERE leader_user_id = ?)
                 OR t.to_user_id IN (SELECT sales_user_id FROM leader_team_members WHERE leader_user_id = ?)`
              : ""
          }
       ORDER BY t.id DESC`
    )
    .all(
      ...scope.params,
      actor.id,
      actor.id,
      ...(actor.role === "leader" ? [actor.id, actor.id] : [])
    ) as unknown as CrmTransferRow[];
  return rows;
}

export function transferLeads(
  actor: CrmActor,
  input: { fromUserId?: unknown; toUserId?: unknown; leadIds?: unknown; note?: unknown }
): { count: number } {
  if (actor.role !== "admin") throw new CrmError(403, "只有管理員可以移交客戶");
  const fromUserId = Number(input.fromUserId);
  const toUserId = Number(input.toUserId);
  const leadIds = Array.isArray(input.leadIds) ? input.leadIds.map((id) => Number(id)).filter((id) => id > 0) : [];
  if (!fromUserId || !toUserId) throw new CrmError(400, "請選擇移交人和接手人");
  if (fromUserId === toUserId) throw new CrmError(400, "接手人不能是移交人");
  if (leadIds.length === 0) throw new CrmError(400, "請勾選要移交的客戶");
  const note = String(input.note ?? "").trim() || "客戶移交";
  const to = db
    .prepare(
      `SELECT id, display_name FROM users WHERE id = ? AND role IN ('sales', 'leader') AND COALESCE(enabled, 1) = 1`
    )
    .get(toUserId) as { id: number; display_name: string } | undefined;
  const from = db
    .prepare(`SELECT id, display_name FROM users WHERE id = ? AND COALESCE(enabled, 1) = 1`)
    .get(fromUserId) as { id: number; display_name: string } | undefined;
  if (!to || !from) throw new CrmError(400, "移交人或接手人無效");

  const today = hkToday();
  runTransaction(() => {
    for (const leadId of leadIds) {
      const row = db
        .prepare(`SELECT id, owner_user_id, name FROM crm_leads WHERE id = ?`)
        .get(leadId) as { id: number; owner_user_id: number; name: string } | undefined;
      if (!row || row.owner_user_id !== fromUserId) throw new CrmError(400, "所選客戶與移交人不符");
      db.prepare(
        `UPDATE crm_leads SET owner_user_id = ?, done_on = NULL, undo_json = NULL WHERE id = ?`
      ).run(toUserId, leadId);
      db.prepare(
        `INSERT INTO crm_transfers
         (lead_id, from_user_id, to_user_id, note, transferred_on, actor_user_id)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(leadId, fromUserId, toUserId, note, today, actor.id);
      insertActivity(
        leadId,
        "移交記錄",
        `${from.display_name} 移交予 ${to.display_name}：${note}`,
        "已移交",
        null,
        actor.id
      );
    }
  });
  return { count: leadIds.length };
}

export function getCrmPhotoForUser(
  actor: CrmActor,
  photoId: number
): { storedName: string; mimeType: string; originalName: string } | null {
  const scope = visibleOwnerSql(actor);
  const row = db
    .prepare(
      `SELECT p.stored_name, p.mime_type, p.original_name
       FROM crm_photos p
       JOIN crm_leads l ON l.id = p.lead_id
       WHERE p.id = ? AND ${scope.sql}`
    )
    .get(photoId, ...scope.params) as
    | { stored_name: string; mime_type: string; original_name: string }
    | undefined;
  if (!row) return null;
  return { storedName: row.stored_name, mimeType: row.mime_type, originalName: row.original_name };
}
