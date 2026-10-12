import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { createPortal } from "react-dom";
import {
  ArrowLeftRight,
  ChevronDown,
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
import { createContext, useContext, useEffect, useState } from "react";
import { fetchTrustPanelDetails, updateTrustAppVisibility } from "../../services/trustService";
import { fetchTrustOptions, logoutSession } from "../../services/authService";
import { hasVisibleQuickActionsModules } from "../../services/quickActionsService";
import { canViewModule, usePermissions } from "../../context/PermissionsContext";
import { isModuleEnabled, useModuleFlags } from "../../context/ModuleFlagsContext";
import { clearAuthSession } from "../../utils/authStorage";
import "./PageShell.css";

const navItems = [
  { to: "/dashboard", label: "Dashboard", icon: "grid" },
  { to: "/members", label: "Add Members", icon: "users" },
  {
    to: "/home",
    label: "Home",
    icon: "home",
    children: [
      { to: "/home/sponsor", label: "Sponsor", moduleId: "sponsor" },
      { to: "/home/gallery", label: "Gallery", moduleId: "gallery" },
      { to: "/notification", label: "Notifications", moduleId: "notifications" }
    ]
  },
  {
    to: "/quick-access",
    label: "Quick Actions",
    icon: "bolt",
    children: [
      { to: "/quick-access/noticeboard", label: "Noticeboard", moduleId: "noticeboard" },
      { to: "/quick-access/events", label: "Events", moduleId: "events" },
      { to: "/facilities", label: "Facilities", moduleId: "facilities" },
      { to: "/achievements", label: "Achievements", moduleId: "achievements" },
      { to: "/donations", label: "Donations", moduleId: "donations" },
      { to: "/executive-body", label: "Executive Bodies", moduleId: "executive-bodies" },
      { to: "/directory-display", label: "Directory Display", moduleId: "directory-display" }
    ]
  },
  {
    to: "/setting",
    label: "Setting",
    icon: "setting",
    children: [
      { to: "/setting/theme", label: "Theme" },
      { to: "/setting/features-control", label: "Features control" },
      { to: "/setting/manage-trust", label: "Manage App" },
      { to: "/setting/terms-and-policies", label: "Terms and Policies" },
      { to: "/home/marquee", label: "Marquee", moduleId: "marquee" },
      { to: "/contact-us", label: "Contact Us", moduleId: "contact-us" }
    ]
  }
];

const productNavItems = [
  {
    to: "/products",
    // Clicking the tab itself opens App Display; the submenu has the rest.
    href: "/products/app-display",
    label: "Products",
    icon: "product",
    children: [
      { to: "/products/category-hierarchy", label: "Manage Categories", moduleId: "products" },
      { to: "/products/list", label: "Product List", moduleId: "products" },
      { to: "/products/app-display", label: "App Display", moduleId: "products" },
      { to: "/products/purchase-details", label: "Purchase Details", moduleId: "order-history" }
    ]
  },
  { to: "/sales-engine", label: "Sales Engine", icon: "receipt" }
];

const homeSectionModuleIds = ["sponsor", "gallery", "notifications"];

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

// Seeds the Private/Public toggle from the last-known value cached in
// localStorage (updateStoredSelectedTrust in trustService.js keeps this in
// sync after every fetch/update) so the toggle paints correctly on first
// render instead of always flashing "Public" until the network call resolves.
function getCachedAppIsPublic() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return true;
    const trust = JSON.parse(raw);
    return String(trust?.app_visibility || "public").toLowerCase() !== "private";
  } catch {
    return true;
  }
}

// Shared between PageShellLayout (which owns the sidebar/header chrome and is
// mounted once as a layout route) and PageShell (which pages still render
// per-route) so the chrome doesn't unmount/remount on every navigation - that
// used to make the active nav item flash on each page change.
const PageShellControlsContext = createContext(null);

function PageShellLayout() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const selectedTrust = getSelectedTrustDetails();
  const { permissions, loading: permissionsLoading } = usePermissions();
  const { flags, loading: flagsLoading } = useModuleFlags();
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [switchingTrust, setSwitchingTrust] = useState(false);
  const [quickActionsTabVisible, setQuickActionsTabVisible] = useState(true);
  const [canSwitchTrust, setCanSwitchTrust] = useState(false);
  const [isAppPublic, setIsAppPublic] = useState(getCachedAppIsPublic);
  const [appPrivacyLoaded, setAppPrivacyLoaded] = useState(false);
  const [appPrivacySaving, setAppPrivacySaving] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() => typeof window !== "undefined" && window.innerWidth <= 900);
  const [expandedNavSections, setExpandedNavSections] = useState({});
  // Set via ref callback once the header DOM node mounts (this layout only
  // mounts once), so PageShell can portal each page's header into it.
  const [headerNode, setHeaderNode] = useState(null);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth > 900) setIsMobileSidebarOpen(false);
      setIsMobileViewport(window.innerWidth <= 900);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const trustId = getSelectedTrustId();
    if (!trustId) {
      setQuickActionsTabVisible(true);
      return undefined;
    }

    hasVisibleQuickActionsModules(trustId).then((quickActionsVisible) => {
      if (cancelled) return;
      setQuickActionsTabVisible(quickActionsVisible);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadAvailableTrusts() {
      try {
        const { trusts } = await fetchTrustOptions();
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

  useEffect(() => {
    let cancelled = false;
    const trustId = getSelectedTrustId();
    setAppPrivacyLoaded(false);
    if (!trustId) return undefined;

    fetchTrustPanelDetails(trustId)
      .then((trust) => {
        if (cancelled) return;
        setIsAppPublic(String(trust?.app_visibility || "public").toLowerCase() !== "private");
        setAppPrivacyLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setAppPrivacyLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedTrust.name, selectedTrust.iconUrl]);

  useEffect(() => {
    const onChange = (event) => setIsAppPublic(Boolean(event.detail?.isPublic));
    window.addEventListener("app-visibility-changed", onChange);
    return () => window.removeEventListener("app-visibility-changed", onChange);
  }, []);

  const handleTogglePrivacy = async () => {
    const trustId = getSelectedTrustId();
    if (!trustId || appPrivacySaving || !appPrivacyLoaded) return;

    const nextIsPublic = !isAppPublic;
    setIsAppPublic(nextIsPublic);
    setAppPrivacySaving(true);

    try {
      await updateTrustAppVisibility(trustId, nextIsPublic ? "public" : "private");
    } catch (error) {
      setIsAppPublic(!nextIsPublic);
      console.error("[trust] failed to update app privacy:", error?.message || error);
    } finally {
      setAppPrivacySaving(false);
    }
  };

  const homeTabVisible = homeSectionModuleIds.some((moduleId) => (
    (flagsLoading || isModuleEnabled(flags, moduleId)) &&
    (permissionsLoading || canViewModule(permissions, moduleId))
  ));

  const isChildVisible = (child) => {
    if (!child.moduleId) return true;
    return (
      (flagsLoading || isModuleEnabled(flags, child.moduleId)) &&
      (permissionsLoading || canViewModule(permissions, child.moduleId))
    );
  };

  const visibleNavItems = navItems
    .filter((item) => {
      if (item.to === "/home") return homeTabVisible;
      if (item.to === "/quick-access") return quickActionsTabVisible;
      return true;
    })
    .map((item) => (
      item.children ? { ...item, children: item.children.filter(isChildVisible) } : item
    ));

  const productCatalogVisible =
    (flagsLoading || isModuleEnabled(flags, "products")) &&
    (permissionsLoading || canViewModule(permissions, "products"));
  const orderHistoryVisible =
    (flagsLoading || isModuleEnabled(flags, "order-history")) &&
    (permissionsLoading || canViewModule(permissions, "order-history"));
  const productsVisible = productCatalogVisible || orderHistoryVisible;
  const salesEngineVisible =
    (flagsLoading || isModuleEnabled(flags, "sales-engine")) &&
    (permissionsLoading || canViewModule(permissions, "sales-engine"));
  const visibleProductsSectionItems = productNavItems
    .filter((item) => {
      if (item.to === "/products") return productsVisible;
      if (item.to === "/sales-engine") return salesEngineVisible;
      return true;
    })
    .map((item) => (
      item.children ? { ...item, children: item.children.filter(isChildVisible) } : item
    ));

  const controls = {
    isMobileSidebarOpen,
    openMobileSidebar: () => setIsMobileSidebarOpen(true),
    closeMobileSidebar: () => setIsMobileSidebarOpen(false),
    toggleMobileSidebar: () => setIsMobileSidebarOpen((s) => !s),
    headerNode
  };

  return (
    <div className="page-shell">
      <aside className={isMobileSidebarOpen ? "sidebar mobile-open" : "sidebar"}>
        <div className="brand-block">
          <div className={selectedTrust.iconUrl ? "brand-icon has-image" : "brand-icon"}>
            {selectedTrust.iconUrl ? <img src={selectedTrust.iconUrl} alt="" /> : <span>{selectedTrust.name.charAt(0).toUpperCase()}</span>}
          </div>
          <div className="brand-text">
            <h2>{selectedTrust.name}</h2>
            <p>User Panel</p>
          </div>
        </div>

        <div className="brand-privacy-row">
          <div className="brand-privacy-toggle-group">
            <span className={isAppPublic ? "brand-privacy-word" : "brand-privacy-word active"}>Private</span>
            <button
              type="button"
              className={`brand-privacy-toggle ${isAppPublic ? "on" : ""}`}
              aria-label={isAppPublic ? "Switch app to private" : "Switch app to public"}
              aria-pressed={isAppPublic}
              disabled={!appPrivacyLoaded || appPrivacySaving}
              onClick={handleTogglePrivacy}
            >
              <span className="brand-privacy-toggle-knob" />
            </button>
            <span className={isAppPublic ? "brand-privacy-word active" : "brand-privacy-word"}>Public</span>
          </div>
        </div>

        <div className="sidebar-scroll">
        <p className="menu-label">Main Menu</p>

        <nav className="sidebar-nav">
          {visibleNavItems.map((item) => {
            const hasChildren = isMobileViewport && item.children && item.children.length > 0;
            const isExpanded = Boolean(expandedNavSections[item.to]);

            return (
              <div key={item.to} className="sidebar-nav-item">
                <div className={hasChildren ? "sidebar-link-row has-children" : "sidebar-link-row"}>
                  <NavLink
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
                  {hasChildren ? (
                    <button
                      type="button"
                      className={isExpanded ? "sidebar-expand-btn open" : "sidebar-expand-btn"}
                      aria-label={isExpanded ? `Collapse ${item.label}` : `Expand ${item.label}`}
                      aria-expanded={isExpanded}
                      onClick={() =>
                        setExpandedNavSections((prev) => ({ ...prev, [item.to]: !prev[item.to] }))
                      }
                    >
                      <ChevronDown size={16} />
                    </button>
                  ) : null}
                </div>

                {hasChildren && isExpanded ? (
                  <div className="sidebar-submenu">
                    {item.children.map((child) => (
                      <NavLink
                        key={child.to}
                        to={child.to}
                        onClick={() => setIsMobileSidebarOpen(false)}
                        className={({ isActive }) =>
                          isActive ? "sidebar-sublink active" : "sidebar-sublink"
                        }
                      >
                        {child.label}
                      </NavLink>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </nav>

        {visibleProductsSectionItems.length > 0 ? (
          <>
            <p className="menu-label sidebar-section-label">Products</p>

            <nav className="sidebar-nav">
              {visibleProductsSectionItems.map((item) => {
                const hasChildren = isMobileViewport && item.children && item.children.length > 0;
                const isExpanded = Boolean(expandedNavSections[item.to]);

                return (
                  <div key={item.to} className="sidebar-nav-item">
                    <div className={hasChildren ? "sidebar-link-row has-children" : "sidebar-link-row"}>
                      <NavLink
                        to={item.href || item.to}
                        onClick={() => setIsMobileSidebarOpen(false)}
                        className={({ isActive }) =>
                          isActive || (item.href && pathname.startsWith(`${item.to}/`)) ? "sidebar-link active" : "sidebar-link"
                        }
                      >
                        <span className="nav-icon">
                          <Icon type={item.icon} />
                        </span>
                        <span>{item.label}</span>
                      </NavLink>
                      {hasChildren ? (
                        <button
                          type="button"
                          className={isExpanded ? "sidebar-expand-btn open" : "sidebar-expand-btn"}
                          aria-label={isExpanded ? `Collapse ${item.label}` : `Expand ${item.label}`}
                          aria-expanded={isExpanded}
                          onClick={() =>
                            setExpandedNavSections((prev) => ({ ...prev, [item.to]: !prev[item.to] }))
                          }
                        >
                          <ChevronDown size={16} />
                        </button>
                      ) : null}
                    </div>

                    {hasChildren && isExpanded ? (
                      <div className="sidebar-submenu">
                        {item.children.map((child) => (
                          <NavLink
                            key={child.to}
                            to={child.to}
                            onClick={() => setIsMobileSidebarOpen(false)}
                            className={({ isActive }) =>
                              isActive ? "sidebar-sublink active" : "sidebar-sublink"
                            }
                          >
                            {child.label}
                          </NavLink>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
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
                  // Fetched on click so the 5-minute selection challenge is fresh.
                  const options = await fetchTrustOptions({ fresh: true });
                  navigate("/auth/select-trust", {
                    state: {
                      mode: "switch",
                      trusts: options.trusts,
                      currentTrustId: options.currentTrustId
                    }
                  });
                } catch (error) {
                  console.error("[trust] failed to load trusts for switching:", error?.message || error);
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
                navigate("/auth/login", { replace: true });
              }
            }}
          >
            <LogOut className="action-icon-svg" />
            <span>Logout</span>
          </button>
        </div>
        </div>
      </aside>

      <section className="content-area">
        <header className="page-shell-header" ref={setHeaderNode} />
        <main className="page-shell-main">
          <PageShellControlsContext.Provider value={controls}>
            <Outlet />
          </PageShellControlsContext.Provider>
        </main>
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

function PageShell({ title, headerContent, children, hideMobileMenu = false }) {
  const controls = useContext(PageShellControlsContext);
  const navigate = useNavigate();

  if (!controls) {
    // Not rendered under PageShellLayout (shouldn't normally happen) - render
    // the content plainly rather than crash.
    return children;
  }

  const { headerNode, isMobileSidebarOpen, closeMobileSidebar, toggleMobileSidebar } = controls;

  // The menu button in a page's own header takes the user to the Dashboard
  // instead of opening the sidebar.
  const openMobileSidebar = () => navigate("/dashboard");

  const renderedHeaderContent =
    typeof headerContent === "function"
      ? headerContent({ isMobileSidebarOpen, openMobileSidebar, closeMobileSidebar, toggleMobileSidebar })
      : headerContent;

  return (
    <>
      {headerNode
        ? createPortal(
            <>
              {!hideMobileMenu ? (
                <button
                  type="button"
                  className="mobile-menu-btn"
                  onClick={toggleMobileSidebar}
                >
                  {isMobileSidebarOpen ? <X size={18} /> : <MenuIcon size={18} />}
                </button>
              ) : null}
              {renderedHeaderContent ? renderedHeaderContent : <h1>{title}</h1>}
            </>,
            headerNode
          )
        : null}
      {children}
    </>
  );
}

export default PageShell;
export { PageShellLayout };
