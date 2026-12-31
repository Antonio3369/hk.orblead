import type { UserRole } from "@/api/client";
import type { HomeEntryIconKind } from "@/components/HomeEntryIcon";

export type NavKey =
  | "dashboard"
  | "alerts"
  | "merchants"
  | "cardFailures"
  | "riskMerchantPool"
  | "mastercardRank"
  | "overseasCards"
  | "tigerTeam"
  | "leaderTeam"
  | "managerScope"
  | "admin"
  | "userCenter"
  | "merchantApplications"
  | "crm";

export const MONITORING_NAV_GROUP = "monitoring" as const;
export type NavGroupId = typeof MONITORING_NAV_GROUP;

export interface NavItem {
  key: NavKey;
  label: string;
  icon: HomeEntryIconKind | "dashboard" | "admin" | "settings" | "application" | "crm" | "monitoring";
  section: "main" | "footer";
  roles?: UserRole[];
  group?: NavGroupId;
}

export const NAV_ITEMS: NavItem[] = [
  { key: "dashboard", label: "工作台", icon: "dashboard", section: "main" },
  { key: "tigerTeam", label: "飛虎隊", icon: "tiger", section: "main", roles: ["admin"] },
  { key: "leaderTeam", label: "我的團隊", icon: "team", section: "main", roles: ["leader"] },
  { key: "managerScope", label: "管轄範圍", icon: "team", section: "main", roles: ["manager"] },
  { key: "merchants", label: "商戶列表", icon: "merchants", section: "main" },
  { key: "merchantApplications", label: "商戶申請表", icon: "application", section: "main" },
  { key: "crm", label: "客戶跟進", icon: "crm", section: "main" },
  { key: "alerts", label: "交易預警", icon: "alerts", section: "main", group: MONITORING_NAV_GROUP },
  { key: "cardFailures", label: "交易失敗", icon: "failures", section: "main", group: MONITORING_NAV_GROUP },
  { key: "riskMerchantPool", label: "風險商戶池", icon: "riskPool", section: "main", group: MONITORING_NAV_GROUP },
  { key: "overseasCards", label: "境外卡交易", icon: "overseasCard", section: "main", group: MONITORING_NAV_GROUP },
  { key: "mastercardRank", label: "萬事達排名", icon: "mastercard", section: "main", group: MONITORING_NAV_GROUP },
  { key: "admin", label: "後臺管理", icon: "admin", section: "footer", roles: ["admin"] },
  { key: "userCenter", label: "用戶中心", icon: "settings", section: "footer" },
];

export function navItemsForRole(role: UserRole): NavItem[] {
  return NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(role));
}

export const MONITORING_NAV_KEYS: NavKey[] = [
  "alerts",
  "cardFailures",
  "riskMerchantPool",
  "overseasCards",
  "mastercardRank",
];

export function isMonitoringNavKey(key: NavKey): boolean {
  return MONITORING_NAV_KEYS.includes(key);
}

export function merchantsNavLabel(role: UserRole): string {
  if (role === "admin") return "全部商戶";
  if (role === "leader") return "我的與團隊商戶";
  if (role === "manager") return "管轄範圍商戶";
  return "我的商戶";
}

/** 侧栏项展示文案（商户项按角色差异化） */
export function navItemLabel(item: NavItem, role: UserRole): string {
  if (item.key === "merchants") return merchantsNavLabel(role);
  return item.label;
}

/** Leader 工作台：个人 scope 说明（用于 title / 提示） */
export const LEADER_PERSONAL_SCOPE_HINT = "僅統計本人歸屬商戶；團隊合計見「我的團隊」";

