import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeftRight,
  Menu as MenuIcon,
  X,
  House,
  LayoutGrid,
  LogOut,
  Menu,
  Package,
  Receipt,
  Users,
  Zap,
  Settings2
} from "lucide-react";
import { useEffect, useState } from "react";
import { fetchTrusts } from "../../services/trustService";
import { logoutSession } from "../../services/authService";
import { hasVisibleMenuModules } from "../../services/menuActionsService";
import { hasVisibleHomeModules } from "../../services/homeActionsService";
import { hasVisibleQuickActionsModules } from "../../services/quickActionsService";
import { hasVisibleProductsTab } from "../../services/productsActionsService";
import { canViewModule, usePermissions } from "../../context/PermissionsContext";
import { isModuleEnabled, useModuleFlags } from "../../context/ModuleFlagsContext";
import "./PageShell.css";

const navItems = [
  { to: "/dashboard", label: "Dashboard", icon: "grid" },
  { to: "/menu", label: "Menu", icon: "menu" },
  { to: "/home", label: "Home", icon: "home" },
  { to: "/quick-access", label: "Quick Actions", icon: "bolt" },
  { to: "/members", label: "Add Members", icon: "users" },
  { to: "/setting", label: "Setting", icon: "setting" }
];

const productNavItems = [
  { to: "/products", label: "Products", icon: "product" }
];

const salesEngineNavItems = [
  { to: "/sales-engine", label: "Sales Engine", icon: "receipt" }
];

function Icon({ type }) {
  if (type === "grid") return <LayoutGrid className="nav-icon-svg" />;
  if (type === "menu") return <Menu className="nav-icon-svg" />;
  if (type === "home") return <House className="nav-icon-svg" />;
  if (type === "bolt") return <Zap className="nav-icon-svg" />;
  if (type === "setting") return <Settings2 className="nav-icon-svg" />;
  if (type === "product") return <Package className="nav-icon-svg" />;
  if (type === "receipt") return <Receipt className="nav-icon-svg" />;
  return <Users className="nav-icon-svg" />;
}

function getSelectedTrustDetails() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return { name: "Main Menu", iconUrl: "" };
    const trust = JSON.parse(raw);
    return {
      name: trust?.name || "Main Menu",
      iconUrl: trust?.icon_url || trust?.iconUrl || ""
    };
  } catch {
    return { name: "Main Menu", iconUrl: "" };
  }
}

function getSelectedTrustId() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return "";
    const trust = JSON.parse(raw);
    return String(trust?.id || "").trim();
  } catch {
    return "";
  }
}

function clearAuthSession() {
  const keys = [
    "sessionToken",
    "selectedTrust",
    "trustId",
    "userId",
    "userEmail",
    "loginIdentifier",
    "userTrusts",
    "isDeveloperLogin"
  ];

  for (const key of keys) {
    localStorage.removeItem(key);
  }
}

function PageShell({ title, headerContent, children, hideMobileMenu = false }) {
  const navigate = useNavigate();
  const location = useLocation();
  const selectedTrust = getSelectedTrustDetails();
  const { permissions, loading: permissionsLoading } = usePermissions();
  const { flags, loading: flagsLoading } = useModuleFlags();
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [switchingTrust, setSwitchingTrust] = useState(false);
  const [menuTabVisible, setMenuTabVisible] = useState(true);
  const [homeTabVisible, setHomeTabVisible] = useState(true);
  const [quickActionsTabVisible, setQuickActionsTabVisible] = useState(true);
  const [productsTabVisible, setProductsTabVisible] = useState(true);
  const [canSwitchTrust, setCanSwitchTrust] = useState(false);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth > 900) setIsMobileSidebarOpen(false);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [location.pathname]);

  useEffect(() => {
    let cancelled = false;
    const trustId = getSelectedTrustId();
    if (!trustId) {
      setMenuTabVisible(true);
      setHomeTabVisible(true);
      setQuickActionsTabVisible(true);
      setProductsTabVisible(true);
      return undefined;
    }

    Promise.all([
      hasVisibleMenuModules(trustId),
      hasVisibleHomeModules(trustId),
      hasVisibleQuickActionsModules(trustId),
      hasVisibleProductsTab(trustId)
    ]).then(([menuVisible, homeVisible, quickActionsVisible, productsVisible]) => {
      if (cancelled) return;
      setMenuTabVisible(menuVisible);
      setHomeTabVisible(homeVisible);
      setQuickActionsTabVisible(quickActionsVisible);
      setProductsTabVisible(productsVisible);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadAvailableTrusts() {
      const userId = String(localStorage.getItem("userId") || "").trim();
      const loginIdentifier = String(localStorage.getItem("loginIdentifier") || "").trim();

      if (!userId && !loginIdentifier) {
        setCanSwitchTrust(false);
        return;
      }

      try {
        const trusts = await fetchTrusts("", "", userId, loginIdentifier);
        if (!cancelled) {
          setCanSwitchTrust(Array.isArray(trusts) && trusts.length > 1);
        }
      } catch {
        if (!cancelled) setCanSwitchTrust(false);
      }
    }

    loadAvailableTrusts();
    return () => {
      cancelled = true;
    };
  }, []);

  const visibleNavItems = navItems.filter((item) => {
    if (item.to === "/menu") return menuTabVisible;
    if (item.to === "/home") return homeTabVisible;
    if (item.to === "/quick-access") return quickActionsTabVisible;
    return true;
  });

  const visibleProductNavItems = productNavItems.filter((item) => item.to !== "/products" || productsTabVisible);
  const salesEngineVisible =
    (flagsLoading || isModuleEnabled(flags, "sales-engine")) &&
    (permissionsLoading || canViewModule(permissions, "sales-engine"));
  const visibleSalesEngineNavItems = salesEngineNavItems.filter(() => salesEngineVisible);

  return (
    <div className="page-shell">
      <aside className={isMobileSidebarOpen ? "sidebar mobile-open" : "sidebar"}>
        <div className="brand-block">
          <div className={selectedTrust.iconUrl ? "brand-icon has-image" : "brand-icon"}>
            {selectedTrust.iconUrl ? <img src={selectedTrust.iconUrl} alt="" /> : <span>{selectedTrust.name.charAt(0).toUpperCase()}</span>}
          </div>
          <div>
            <h2>{selectedTrust.name}</h2>
            <p>User Panel</p>
          </div>
        </div>

        <p className="menu-label">MAIN MENU</p>

        <nav className="sidebar-nav">
          {visibleNavItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setIsMobileSidebarOpen(false)}
              className={({ isActive }) =>
                isActive ? "sidebar-link active" : "sidebar-link"
              }
            >
              <span className="nav-icon">
                <Icon type={item.icon} />
              </span>
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        {visibleProductNavItems.length > 0 ? (
          <>
            <p className="menu-label sidebar-section-label">PRODUCTS</p>

            <nav className="sidebar-nav">
              {visibleProductNavItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setIsMobileSidebarOpen(false)}
                  className={({ isActive }) =>
                    isActive ? "sidebar-link active" : "sidebar-link"
                  }
                >
                  <span className="nav-icon">
                    <Icon type={item.icon} />
                  </span>
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </nav>
          </>
        ) : null}

        {visibleSalesEngineNavItems.length > 0 ? (
          <>
            <p className="menu-label sidebar-section-label">SALES ENGINE</p>

            <nav className="sidebar-nav">
              {visibleSalesEngineNavItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setIsMobileSidebarOpen(false)}
                  className={({ isActive }) =>
                    isActive ? "sidebar-link active" : "sidebar-link"
                  }
                >
                  <span className="nav-icon">
                    <Icon type={item.icon} />
                  </span>
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </nav>
          </>
        ) : null}

        <div className="sidebar-actions">
          {canSwitchTrust ? (
            <button
              type="button"
              className="action-btn switch-trust-btn"
              disabled={switchingTrust}
              onClick={async () => {
                setIsMobileSidebarOpen(false);
                setSwitchingTrust(true);
                try {
                  const userId = String(localStorage.getItem("userId") || "").trim();
                  const loginIdentifier = String(localStorage.getItem("loginIdentifier") || "").trim();
                  await fetchTrusts("", "", userId, loginIdentifier);
                  navigate("/auth/select-trust");
                } catch {
                  navigate("/auth/select-trust");
                } finally {
                  setSwitchingTrust(false);
                }
              }}
            >
              <ArrowLeftRight className="action-icon-svg" />
              <span>{switchingTrust ? "Loading..." : "Switch Trust"}</span>
            </button>
          ) : null}

          <button
            type="button"
            className="action-btn logout-btn"
            onClick={async () => {
              setIsMobileSidebarOpen(false);
              try {
                await logoutSession();
              } catch (error) {
                console.error("[auth] logout logging failed:", error?.message || error);
              } finally {
                clearAuthSession();
                navigate("/auth/login");
              }
            }}
          >
            <LogOut className="action-icon-svg" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      <section className="content-area">
        <header className="page-shell-header">
          {!hideMobileMenu ? (
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setIsMobileSidebarOpen((s) => !s)}
            >
              {isMobileSidebarOpen ? <X size={18} /> : <MenuIcon size={18} />}
            </button>
          ) : null}
          {headerContent ? headerContent : <h1>{title}</h1>}
        </header>
        <main className="page-shell-main">{children}</main>
      </section>
      {isMobileSidebarOpen ? (
        <button
          type="button"
          className="sidebar-overlay"
          aria-label="Close sidebar"
          onClick={() => setIsMobileSidebarOpen(false)}
        />
      ) : null}
    </div>
  );
}

export default PageShell;
