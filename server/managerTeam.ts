import { db, runTransaction } from "./db.js";
import {
  clearLeaderTeam,
  getLeaderSalesUserIds,
  getLeaderTeamMemberRows,
  leaderCanAccessSales,
} from "./leaderTeam.js";
import { getAlertsForSalesUser } from "./alertsEngine.js";
import {
  getSalesPeriodComparison,
  getTigerTeamDashboardSummary,
  getTigerTeamSalesUser,
  listTigerTeamSales,
} from "./tigerTeam.js";
import { listMerchantInsightsForSales, summarizeMerchantInsights } from "./merchantInsights.js";

export function getManagerLeaderUserIds(managerId: number): number[] {
  const rows = db
    .prepare(`SELECT leader_user_id FROM manager_leaders WHERE manager_user_id = ?`)
    .all(managerId) as { leader_user_id: number }[];
  return rows.map((r) => r.leader_user_id);
}

export function getManagerDirectSalesUserIds(managerId: number): number[] {
  const rows = db
    .prepare(`SELECT sales_user_id FROM manager_direct_sales WHERE manager_user_id = ?`)
    .all(managerId) as { sales_user_id: number }[];
  return rows.map((r) => r.sales_user_id);
}

/** 經理管轄範圍內所有銷售身份 user id（含主管本人名下商戶） */
export function getManagerScopeSalesUserIds(managerId: number): number[] {
  const ids = new Set<number>();
  for (const leaderId of getManagerLeaderUserIds(managerId)) {
    ids.add(leaderId);
    for (const sid of getLeaderSalesUserIds(leaderId)) ids.add(sid);
  }
  for (const sid of getManagerDirectSalesUserIds(managerId)) ids.add(sid);
  return [...ids];
}

export function managerCanAccessSales(managerId: number, salesUserId: number): boolean {
  if (getManagerScopeSalesUserIds(managerId).includes(salesUserId)) return true;
  return false;
}

export function getLeaderManagerAssignment(leaderUserId: number): {
  managerId: number;
  managerName: string;
} | null {
  const row = db
    .prepare(
      `SELECT m.manager_user_id as managerId, u.display_name as managerName
       FROM manager_leaders m
       JOIN users u ON u.id = m.manager_user_id
       WHERE m.leader_user_id = ?`
    )
    .get(leaderUserId) as { managerId: number; managerName: string } | undefined;
  return row ?? null;
}

export function getDirectSalesManagerAssignment(salesUserId: number): {
  managerId: number;
  managerName: string;
} | null {
  const row = db
    .prepare(
      `SELECT m.manager_user_id as managerId, u.display_name as managerName
       FROM manager_direct_sales m
       JOIN users u ON u.id = m.manager_user_id
       WHERE m.sales_user_id = ?`
    )
    .get(salesUserId) as { managerId: number; managerName: string } | undefined;
  return row ?? null;
}

export function releaseManagerAssignments(managerId: number) {
  db.prepare(`DELETE FROM manager_leaders WHERE manager_user_id = ?`).run(managerId);
  db.prepare(`DELETE FROM manager_direct_sales WHERE manager_user_id = ?`).run(managerId);
}

export function removeLeaderFromManagers(leaderUserId: number) {
  db.prepare(`DELETE FROM manager_leaders WHERE leader_user_id = ?`).run(leaderUserId);
}

export function removeDirectSalesFromManagers(salesUserId: number) {
  db.prepare(`DELETE FROM manager_direct_sales WHERE sales_user_id = ?`).run(salesUserId);
}

export function listLeadersForManagerPicker(currentManagerId: number) {
  return db
    .prepare(
      `SELECT u.id, u.display_name as displayName, u.username,
        ml.manager_user_id as assignedManagerId,
        mgr.display_name as assignedManagerName
       FROM users u
       LEFT JOIN manager_leaders ml ON ml.leader_user_id = u.id
       LEFT JOIN users mgr ON mgr.id = ml.manager_user_id
       WHERE u.role = 'leader' AND COALESCE(u.enabled, 1) = 1
       ORDER BY u.display_name`
    )
    .all() as {
    id: number;
    displayName: string;
    username: string;
    assignedManagerId: number | null;
    assignedManagerName: string | null;
  }[];
}

export function listSalesForManagerDirectPicker(currentManagerId: number) {
  return db
    .prepare(
      `SELECT u.id, u.display_name as displayName, u.username,
        mds.manager_user_id as assignedManagerId,
        mgr.display_name as assignedManagerName
       FROM users u
       LEFT JOIN manager_direct_sales mds ON mds.sales_user_id = u.id
       LEFT JOIN users mgr ON mgr.id = mds.manager_user_id
       LEFT JOIN leader_team_members ltm ON ltm.sales_user_id = u.id
       WHERE u.role = 'sales' AND COALESCE(u.enabled, 1) = 1 AND ltm.sales_user_id IS NULL
       ORDER BY u.display_name`
    )
    .all() as {
    id: number;
    displayName: string;
    username: string;
    assignedManagerId: number | null;
    assignedManagerName: string | null;
  }[];
}

export function setManagerScope(managerId: number, leaderUserIds: number[], directSalesUserIds: number[]) {
  const uniqueLeaders = [...new Set(leaderUserIds)];
  const uniqueDirect = [...new Set(directSalesUserIds)];

  for (const lid of uniqueLeaders) {
    const leader = db
      .prepare(`SELECT id FROM users WHERE id = ? AND role = 'leader' AND COALESCE(enabled, 1) = 1`)
      .get(lid);
    if (!leader) throw new Error(`主管 ID ${lid} 不存在或不可分配`);
    const taken = db
      .prepare(
        `SELECT manager_user_id FROM manager_leaders WHERE leader_user_id = ? AND manager_user_id != ?`
      )
      .get(lid, managerId) as { manager_user_id: number } | undefined;
    if (taken) throw new Error(`主管已被其他經理管轄`);
  }

  for (const sid of uniqueDirect) {
    const sales = db
      .prepare(`SELECT id FROM users WHERE id = ? AND role = 'sales' AND COALESCE(enabled, 1) = 1`)
      .get(sid);
    if (!sales) throw new Error(`銷售 ID ${sid} 不存在或不可分配`);
    const hasLeader = db
      .prepare(`SELECT 1 FROM leader_team_members WHERE sales_user_id = ?`)
      .get(sid);
    if (hasLeader) throw new Error(`銷售 ${sid} 已歸屬主管，請透過主管調整經理歸屬`);
    const taken = db
      .prepare(
        `SELECT manager_user_id FROM manager_direct_sales WHERE sales_user_id = ? AND manager_user_id != ?`
      )
      .get(sid, managerId) as { manager_user_id: number } | undefined;
    if (taken) throw new Error(`銷售已被其他經理直接管轄`);
  }

  runTransaction(() => {
    db.prepare(`DELETE FROM manager_leaders WHERE manager_user_id = ?`).run(managerId);
    db.prepare(`DELETE FROM manager_direct_sales WHERE manager_user_id = ?`).run(managerId);
    const insLeader = db.prepare(
      `INSERT INTO manager_leaders (manager_user_id, leader_user_id) VALUES (?, ?)`
    );
    for (const lid of uniqueLeaders) insLeader.run(managerId, lid);
    const insDirect = db.prepare(
      `INSERT INTO manager_direct_sales (manager_user_id, sales_user_id) VALUES (?, ?)`
    );
    for (const sid of uniqueDirect) insDirect.run(managerId, sid);
  });
}

export function listManagerScopeSales(managerId: number) {
  const ids = getManagerScopeSalesUserIds(managerId);
  if (ids.length === 0) return [];
  return listTigerTeamSales(ids);
}

export function getManagerScopeDashboardSummary(managerId: number) {
  const ids = getManagerScopeSalesUserIds(managerId);
  return getTigerTeamDashboardSummary(ids);
}

export function getManagerScopeSalesDetail(managerId: number, salesUserId: number) {
  if (!managerCanAccessSales(managerId, salesUserId)) return null;
  const sales = getTigerTeamSalesUser(salesUserId);
  if (!sales) return null;
  const merchants = listMerchantInsightsForSales(salesUserId);
  return {
    sales,
    periods: getSalesPeriodComparison(salesUserId),
    alerts: getAlertsForSalesUser(salesUserId),
    insightSummary: summarizeMerchantInsights(merchants),
    merchants,
  };
}

export function getManagerScopeMemberRows(managerId: number) {
  const leaders = getManagerLeaderUserIds(managerId).map((lid) => {
    const u = db
      .prepare(`SELECT id, username, display_name FROM users WHERE id = ?`)
      .get(lid) as { id: number; username: string; display_name: string };
    const team = getLeaderTeamMemberRows(lid);
    return {
      id: u.id,
      username: u.username,
      displayName: u.display_name,
      teamMemberCount: team.length,
    };
  });
  const direct = db
    .prepare(
      `SELECT u.id, u.username, u.display_name as displayName
       FROM manager_direct_sales m
       JOIN users u ON u.id = m.sales_user_id
       WHERE m.manager_user_id = ? AND u.role = 'sales'
       ORDER BY u.display_name`
    )
    .all(managerId) as { id: number; username: string; displayName: string }[];
  return { leaders, directSales: direct };
}

/** 主管降職為銷售時：清團隊並脫離經理 */
export function onLeaderDemotedToSales(leaderId: number) {
  clearLeaderTeam(leaderId);
  removeLeaderFromManagers(leaderId);
}