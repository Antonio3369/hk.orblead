/**
 * 驗證經理管轄規則（獨立臨時庫，非生產）
 * 用法：npx tsx tools/verify-manager-scope.ts
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, "..", "data", "verify-manager-scope.db");

for (const ext of ["", "-wal", "-shm"]) {
  const f = dbPath + ext;
  if (fs.existsSync(f)) fs.unlinkSync(f);
}

process.env.DATABASE_PATH = dbPath;

const { initSchema, db } = await import("../server/db.js");
const { hashPassword } = await import("../server/auth.js");
const { setLeaderTeamMembers } = await import("../server/leaderTeam.js");
const {
  getManagerScopeSalesUserIds,
  managerCanAccessSales,
  releaseManagerAssignments,
  setManagerScope,
} = await import("../server/managerTeam.js");

initSchema();
const hash = await hashPassword("test123");

function insUser(username: string, displayName: string, role: string) {
  const r = db
    .prepare(
      `INSERT INTO users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)`
    )
    .run(username, hash, displayName, role);
  return Number(r.lastInsertRowid);
}

const mgr = insUser("mgr1", "M1", "manager");
const leader = insUser("lead1", "L1", "leader");
const s1 = insUser("s1", "S1", "sales");
const s2 = insUser("s2", "S2", "sales");
const s3 = insUser("s3", "S3", "sales");

setManagerScope(mgr, [leader], [s2]);
let scope = getManagerScopeSalesUserIds(mgr).sort((a, b) => a - b);
if (JSON.stringify(scope) !== JSON.stringify([leader, s2].sort((a, b) => a - b))) {
  throw new Error(`scope after manager assign failed: ${scope}`);
}

setLeaderTeamMembers(leader, [s1]);
scope = getManagerScopeSalesUserIds(mgr).sort((a, b) => a - b);
const directAfter = (
  db.prepare(`SELECT sales_user_id FROM manager_direct_sales WHERE manager_user_id = ?`).all(mgr) as {
    sales_user_id: number;
  }[]
).map((r) => r.sales_user_id);
if (directAfter.includes(s1)) throw new Error("sales under leader should be removed from direct");
if (!scope.includes(s1) || !scope.includes(leader))
  throw new Error("scope should include leader team sales");

if (managerCanAccessSales(mgr, s3)) throw new Error("out of scope sales should deny");

releaseManagerAssignments(mgr);
if (getManagerScopeSalesUserIds(mgr).length !== 0) throw new Error("release should clear");

console.log("verify-manager-scope: OK");