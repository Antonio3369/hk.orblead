import { useEffect, useMemo, useState } from "react";
import { api } from "@/api/client";
import { fetchCrmDueCount } from "@/api/crm";
import { HomeEntryIconSvg } from "@/components/HomeEntryIcon";
import {
  isMonitoringNavKey,
  MONITORING_NAV_GROUP,
  navItemLabel,
  type NavItem,
  type NavKey,
} from "@/config/navigation";
import { BRAND } from "@/config/branding";
import { useAuth } from "@/context/AuthContext";

function NavIcon({ kind }: { kind: NavItem["icon"] }) {
  if (kind === "monitoring") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
        <circle cx="12" cy="12" r="2.5" />
      </svg>
    );
  }
  if (kind === "dashboard") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    );
  }
  if (kind === "admin") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
        <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    );
  }
  if (kind === "application") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6" />
        <path d="M8 13h8M8 17h5" />
      </svg>
    );
  }
  if (kind === "crm") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M19 8v6M16 11h6" />
      </svg>
    );
  }
  if (kind === "settings") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
        <circle cx="12" cy="8" r="4" />
        <path d="M6 20v-1a6 6 0 0 1 12 0v1" />
      </svg>
    );
  }
  return <HomeEntryIconSvg kind={kind} />;
}

interface SidebarNavProps {
  items: NavItem[];
  activeNav: NavKey | null;
  onNavigate: (key: NavKey) => void;
  onLogout: () => void;
  onClose?: () => void;
}

export function SidebarNav({ items, activeNav, onNavigate, onLogout, onClose }: SidebarNavProps) {
  const { user } = useAuth();
  const [dueCount, setDueCount] = useState(0);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const mainItems = items.filter((i) => i.section === "main");
  const footerItems = items.filter((i) => i.section === "footer");

  const { standaloneMainItems, monitoringItems } = useMemo(() => {
    const standalone: NavItem[] = [];
    const monitoring: NavItem[] = [];
    for (const item of mainItems) {
      if (item.group === MONITORING_NAV_GROUP) monitoring.push(item);
      else standalone.push(item);
    }
    return { standaloneMainItems: standalone, monitoringItems: monitoring };
  }, [mainItems]);

  const monitoringActive = activeNav != null && isMonitoringNavKey(activeNav);
  const [monitoringOpen, setMonitoringOpen] = useState(monitoringActive);

  useEffect(() => {
    if (monitoringActive) setMonitoringOpen(true);
  }, [monitoringActive]);

  useEffect(() => {
    if (!user) return;
    let stop = false;
    const loadCrm = () => {
      fetchCrmDueCount()
        .then((count) => {
          if (!stop) setDueCount(count);
        })
        .catch(() => {
          if (!stop) setDueCount(0);
        });
    };
    loadCrm();
    window.addEventListener("crm-due-changed", loadCrm);
    return () => {
      stop = true;
      window.removeEventListener("crm-due-changed", loadCrm);
    };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let stop = false;
    const loadAlerts = () => {
      api<{ alerts: Array<{ acknowledged: number }> }>("/alerts")
        .then((data) => {
          if (!stop) {
            setUnreadAlerts(data.alerts.filter((a) => !a.acknowledged).length);
          }
        })
        .catch(() => {
          if (!stop) setUnreadAlerts(0);
        });
    };
    loadAlerts();
    const onFocus = () => loadAlerts();
    window.addEventListener("focus", onFocus);
    return () => {
      stop = true;
      window.removeEventListener("focus", onFocus);
    };
  }, [user]);

  const renderItem = (item: NavItem, nested = false) => (
    <button
      key={item.key}
      type="button"
      className={`sidebar-nav-item ${activeNav === item.key ? "sidebar-nav-item--active" : ""}${
        nested ? " sidebar-nav-item--nested" : ""
      }`}
      onClick={() => {
        onNavigate(item.key);
        onClose?.();
      }}
    >
      <span className="sidebar-nav-icon">
        <NavIcon kind={item.icon} />
      </span>
      <span className="sidebar-nav-label">{user ? navItemLabel(item, user.role) : item.label}</span>
      {item.key === "crm" && dueCount > 0 ? (
        <span className="sidebar-nav-badge">{dueCount > 99 ? "99+" : dueCount}</span>
      ) : null}
      {item.key === "alerts" && unreadAlerts > 0 ? (
        <span className="sidebar-nav-badge">{unreadAlerts > 99 ? "99+" : unreadAlerts}</span>
      ) : null}
    </button>
  );

  return (
    <nav className="sidebar-nav" aria-label="主導航">
      <div className="sidebar-brand">
        <div className="sidebar-brand-text">
          <span className="sidebar-brand-title">{BRAND.companyName}</span>
          <span className="sidebar-brand-sub">商戶交易看板</span>
        </div>
      </div>

      <div className="sidebar-nav-main">
        {standaloneMainItems.map((item) => renderItem(item))}
        {monitoringItems.length > 0 ? (
          <div className="sidebar-nav-group">
            <button
              type="button"
              className={`sidebar-nav-item sidebar-nav-group-toggle${
                monitoringActive ? " sidebar-nav-group-toggle--active" : ""
              }`}
              aria-expanded={monitoringOpen}
              onClick={() => setMonitoringOpen((v) => !v)}
            >
              <span className="sidebar-nav-icon">
                <NavIcon kind="monitoring" />
              </span>
              <span className="sidebar-nav-label">監控</span>
              {unreadAlerts > 0 ? (
                <span className="sidebar-nav-badge">{unreadAlerts > 99 ? "99+" : unreadAlerts}</span>
              ) : null}
              <span className="sidebar-nav-chevron" aria-hidden>
                {monitoringOpen ? "▾" : "▸"}
              </span>
            </button>
            {monitoringOpen ? (
              <div className="sidebar-nav-group-items">
                {monitoringItems.map((item) => renderItem(item, true))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="sidebar-nav-footer">
        {footerItems.map((item) => renderItem(item))}
        <div className="sidebar-user">
          <span className="sidebar-user-avatar">{user?.displayName?.charAt(0) ?? "?"}</span>
          <div className="sidebar-user-info">
            <span className="sidebar-user-name">{user?.displayName}</span>
            <span className="sidebar-user-role">
              {user?.role === "admin"
                ? "管理員"
                : user?.role === "manager"
                  ? "經理"
                  : user?.role === "leader"
                    ? "主管"
                    : "銷售"}
            </span>
          </div>
        </div>
        <button
          type="button"
          className="sidebar-logout-btn"
          onClick={() => {
            onLogout();
            onClose?.();
          }}
        >
          登出
        </button>
      </div>
    </nav>
  );
}