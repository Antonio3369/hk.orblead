import type { UserRole } from "./auth.js";
import { canReadMerchant } from "./access.js";
import { db } from "./db.js";
import { getLeaderSalesUserIds } from "./leaderTeam.js";
import { getManagerScopeSalesUserIds } from "./managerTeam.js";
import {
  getRecent14DayTxnRange,
  listMerchantRecent14DayTransactions,
  type RecentMerchantTransaction,
} from "./merchantRecentTransactions.js";

export interface RiskPoolRow {
  id: number;
  merchantId: number;
  merchantName: string;
  merchantCode: string | null;
  salesUserId: number | null;
  salesName: string;
  addedByUserId: number;
  addedByName: string;
  addedByRole: UserRole;
  addedAt: string;
  addNote: string | null;
  canRemove: boolean;
  transactions?: RecentMerchantTransaction[];
  rangeLabel?: string;
}

type PoolDbRow = {
  id: number;
  merchant_id: number;
  merchant_name: string;
  merchant_code: string | null;
  sales_user_id: number | null;
  sales_name: string;
  added_by_user_id: number;
  added_by_name: string;
  added_by_role: UserRole;
  added_at: string;
  add_note: string | null;
};

function loadAllPoolRows(): PoolDbRow[] {
  return db
    .prepare(
      `SELECT p.id, p.merchant_id, p.added_by_user_id, p.added_at, p.add_note,
        m.name as merchant_name, m.merchant_code, m.sales_user_id,
        COALESCE(NULLIF(TRIM(m.sales_name), ''), ms.display_name, '待分配') as sales_name,
        u.display_name as added_by_name, u.role as added_by_role
       FROM risk_merchant_pool p
       JOIN merchants m ON m.id = p.merchant_id
       LEFT JOIN users ms ON ms.id = m.sales_user_id
       JOIN users u ON u.id = p.added_by_user_id
       ORDER BY p.added_at DESC`
    )
    .all() as PoolDbRow[];
}

function isSupervisorRole(role: UserRole): boolean {
  return role === "manager" || role === "admin";
}

/** 池條目可見性：按「誰加的」與角色上下級，與商戶歸屬無關（經理/管理員加的可被有商戶查看權的下級看到條目本身） */
export function canSeeRiskPoolEntry(
  viewerId: number,
  viewerRole: UserRole,
  entry: { addedByUserId: number; addedByRole: UserRole; merchantSalesUserId: number | null }
): boolean {
  if (viewerRole === "admin") return true;
  if (entry.addedByUserId === viewerId) return true;

  if (viewerRole === "manager") {
    const scope = new Set([viewerId, ...getManagerScopeSalesUserIds(viewerId)]);
    return scope.has(entry.addedByUserId);
  }

  if (viewerRole === "leader") {
    const teamSales = new Set(getLeaderSalesUserIds(viewerId));
    if (teamSales.has(entry.addedByUserId)) return true;
    if (isSupervisorRole(entry.addedByRole)) {
      return canReadMerchant(viewerRole, viewerId, entry.merchantSalesUserId);
    }
    return false;
  }

  // sales
  if (isSupervisorRole(entry.addedByRole)) {
    return canReadMerchant(viewerRole, viewerId, entry.merchantSalesUserId);
  }
  return false;
}

export function listRiskPoolForUser(
  viewerId: number,
  viewerRole: UserRole,
  options?: { includeTransactions?: boolean }
): RiskPoolRow[] {
  const range = getRecent14DayTxnRange();
  const rows = loadAllPoolRows().filter((r) =>
    canSeeRiskPoolEntry(viewerId, viewerRole, {
      addedByUserId: r.added_by_user_id,
      addedByRole: r.added_by_role,
      merchantSalesUserId: r.sales_user_id,
    })
  );

  return rows.map((r) => {
    const base: RiskPoolRow = {
      id: r.id,
      merchantId: r.merchant_id,
      merchantName: r.merchant_name,
      merchantCode: r.merchant_code,
      salesUserId: r.sales_user_id,
      salesName: r.sales_name,
      addedByUserId: r.added_by_user_id,
      addedByName: r.added_by_name,
      addedByRole: r.added_by_role,
      addedAt: r.added_at,
      addNote: r.add_note?.trim() ? r.add_note.trim() : null,
      canRemove: r.added_by_user_id === viewerId,
    };
    if (options?.includeTransactions) {
      const { transactions } = listMerchantRecent14DayTransactions(r.merchant_id);
      return { ...base, transactions, rangeLabel: range.label };
    }
    return base;
  });
}

export function getRiskPoolStatusForMerchant(
  viewerId: number,
  viewerRole: UserRole,
  merchantId: number
): {
  inPoolByViewer: boolean;
  viewerPoolEntryId: number | null;
  inPoolVisibleCount: number;
} {
  const entries = loadAllPoolRows().filter((r) => r.merchant_id === merchantId);
  const visible = entries.filter((e) =>
    canSeeRiskPoolEntry(viewerId, viewerRole, {
      addedByUserId: e.added_by_user_id,
      addedByRole: e.added_by_role,
      merchantSalesUserId: e.sales_user_id,
    })
  );
  const own = visible.find((e) => e.added_by_user_id === viewerId);
  return {
    inPoolByViewer: !!own,
    viewerPoolEntryId: own?.id ?? null,
    inPoolVisibleCount: visible.length,
  };
}

const MAX_POOL_ADD_NOTE_LEN = 500;

export function normalizeRiskPoolAddNote(raw: unknown): string | null {
  if (raw == null) return null;
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text) return null;
  return text.slice(0, MAX_POOL_ADD_NOTE_LEN);
}

export function addMerchantToRiskPool(
  viewerId: number,
  viewerRole: UserRole,
  merchantId: number,
  addNote?: string | null
): { id: number } {
  const merchant = db
    .prepare(`SELECT id, sales_user_id FROM merchants WHERE id = ?`)
    .get(merchantId) as { id: number; sales_user_id: number | null } | undefined;
  if (!merchant) throw new Error("NOT_FOUND");
  if (!canReadMerchant(viewerRole, viewerId, merchant.sales_user_id)) throw new Error("FORBIDDEN");

  const existing = db
    .prepare(`SELECT id FROM risk_merchant_pool WHERE merchant_id = ? AND added_by_user_id = ?`)
    .get(merchantId, viewerId) as { id: number } | undefined;
  if (existing) return { id: existing.id };

  const note = normalizeRiskPoolAddNote(addNote);
  const info = db
    .prepare(
      `INSERT INTO risk_merchant_pool (merchant_id, added_by_user_id, add_note) VALUES (?, ?, ?)`
    )
    .run(merchantId, viewerId, note);
  return { id: Number(info.lastInsertRowid) };
}

export function removeMerchantFromRiskPool(
  viewerId: number,
  poolEntryId: number
): void {
  const row = db
    .prepare(`SELECT id, added_by_user_id FROM risk_merchant_pool WHERE id = ?`)
    .get(poolEntryId) as { id: number; added_by_user_id: number } | undefined;
  if (!row) throw new Error("NOT_FOUND");
  if (row.added_by_user_id !== viewerId) throw new Error("FORBIDDEN");
  db.prepare(`DELETE FROM risk_merchant_pool WHERE id = ?`).run(poolEntryId);
}