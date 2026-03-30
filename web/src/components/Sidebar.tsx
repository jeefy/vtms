import { useState } from "react";
import { useRoute } from "../contexts/RouterContext";
import type { Route, ViewName } from "../hooks/useRouter";

interface NavItem {
  view: ViewName;
  icon: string;
  label: string;
  route: Route;
}

const navItems: NavItem[] = [
  { view: "live", icon: "\u25D4", label: "Live", route: { view: "live" } },
  { view: "race", icon: "\u2691", label: "Race", route: { view: "race" } },
  { view: "sessions", icon: "\u23F1", label: "Sessions", route: { view: "sessions" } },
  { view: "events", icon: "\u2630", label: "Events", route: { view: "events" } },
  { view: "settings", icon: "\u2699", label: "Settings", route: { view: "settings" } },
];

export function Sidebar() {
  const { route, navigate } = useRoute();
  const [collapsed, setCollapsed] = useState(false);

  return (
    <nav className={`sidebar ${collapsed ? "sidebar-collapsed" : ""}`}>
      <div className="sidebar-nav">
        {navItems.map((item) => (
          <button
            key={item.view}
            className={`sidebar-nav-item ${route.view === item.view ? "active" : ""}`}
            onClick={() => navigate(item.route)}
            title={item.label}
          >
            <span className="sidebar-nav-icon">{item.icon}</span>
            {!collapsed && <span className="sidebar-nav-label">{item.label}</span>}
          </button>
        ))}
      </div>
      <button
        className="sidebar-collapse-btn"
        onClick={() => setCollapsed((c) => !c)}
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        title={collapsed ? "Expand" : "Collapse"}
      >
        {collapsed ? "\u25B6" : "\u25C0"}
      </button>
    </nav>
  );
}
