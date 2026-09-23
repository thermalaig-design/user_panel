import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, ChevronDown, Eye, Palette } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { fetchTrustDetails } from "../../services/trustService";
import { assignTemplateToTrust, fetchTemplates } from "../../services/themeService";
import "./ThemePage.css";

const STORAGE_THEME_KEY = "selectedThemeTemplateId";
const SETU_TRUST_ID = "7dfd3e03-7ff9-4543-9485-e169a4586738";

function formatTemplateCount(count) {
  return `${count} ${count === 1 ? "template" : "templates"}`;
}

function getStoredTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function resolveTrustId(locationState) {
  return (
    locationState?.trustId ||
    locationState?.trust?.id ||
    localStorage.getItem("trustId") ||
    getStoredTrust()?.id ||
    ""
  );
}

function resolveTrustName(trust) {
  return trust?.name || "Selected Trust";
}

function normalizeThemeList(items, trustId) {
  return (items || []).map((item) => ({
    ...item,
    is_system_theme: Boolean(item?.is_system_theme) || !item?.trust_id,
    is_active: item?.is_active !== false,
    trust_id: item?.trust_id ?? "",
    theme_config: item?.theme_config && typeof item.theme_config === "object" ? item.theme_config : {},
    is_my: String(item?.trust_id || "").trim() === String(trustId || "").trim(),
    is_setu: Boolean(item?.is_setu) || String(item?.trust_id || "").trim() !== String(trustId || "").trim()
  }));
}

function getPreviewPalette(theme) {
  const config = theme?.theme_config || {};
  const sidebar = config.sidebar || {};
  const navbar = config.navbar || {};
  const pageBg = config.page_bg || {};
  const footer = config.footer || {};
  const card = config.card || {};
  const heading = config.heading || {};
  const subheading = config.subheading || {};
  const quickActions = config.quick_actions || {};
  const quickActionText = config.quick_actions_text || {};
  const appButtons = config.app_buttons || {};
  const buttons = config.buttons || {};
  const accent = config.accent || {};

  return {
    sidebar: sidebar.bg_color_1 || sidebar.background || accent.bg_color_1 || "#a4ccea",
    navbar: navbar.bg_color_1 || navbar.background || accent.bg_color_2 || "#1f296f",
    pageBg: pageBg.bg_color_1 || card.bg_color_1 || card.background || "#f6f8fc",
    footer: footer.bg_color_1 || footer.background || navbar.bg_color_2 || "#1f296f",
    heading: heading.color || heading.text_color || config.heading_color || "#20160f",
    subheading: subheading.color || subheading.text_color || config.subheading_color || "#5f6677",
    quickActions: quickActions.bg_color_1 || quickActions.background || "#ffffff",
    quickActionText: quickActionText.color || quickActionText.text_color || appButtons.text_color || heading.color || "#20160f",
    button: appButtons.bg_color_1 || buttons.bg_color_1 || accent.bg_color_1 || "#4a42e8",
    buttonText: appButtons.text_color || buttons.text_color || accent.text_color || "#ffffff",
    buttonAlt: appButtons.bg_color_2 || buttons.bg_color_2 || accent.bg_color_2 || "#ff7a1a",
    buttonAltText: appButtons.text_color_2 || buttons.text_color_2 || accent.text_color_2 || "#ffffff",
    homeFooterText: footer.text_color || footer.color || appButtons.text_color || heading.color || "#20160f",
    text: config.text_color || "#1f2937"
  };
}

function ThemeCard({ theme, active, trustName, onView, onApply }) {
  const palette = getPreviewPalette(theme);
  const cardTitle = theme.name || "Unnamed Theme";
  const orgName = trustName || "Org Name";

  return (
    <article className={active ? "theme-card active" : "theme-card"}>
      <button type="button" className="theme-card-preview" onClick={onView} aria-label={`View ${cardTitle}`}>
        <div
          className="theme-card-preview-shell"
          style={{
            background: `linear-gradient(135deg, ${palette.sidebar} 0%, ${palette.navbar} 100%)`
          }}
        >
          <div className="theme-card-preview-app" style={{ background: palette.pageBg }}>
            <div className="theme-card-preview-minihead">
              <span style={{ color: palette.heading }}>{orgName}</span>
              <span style={{ color: palette.heading }}>Menu</span>
            </div>
            <div className="theme-card-preview-minirow dark" style={{ background: palette.quickActions, color: palette.quickActionText }}>
              Sample quick action
            </div>
            <div className="theme-card-preview-minirow gold" style={{ background: palette.button, color: palette.buttonText }}>
              Donate Now
            </div>
            <div className="theme-card-preview-minirow dark gradient" style={{ background: `linear-gradient(90deg, ${palette.footer} 0%, ${palette.buttonAlt} 100%)`, color: palette.buttonAltText }}>
              Emergency update running...
            </div>
            <div className="theme-card-preview-minifooter" style={{ background: palette.footer, color: palette.homeFooterText }}>
              Home | Profile
            </div>
          </div>
        </div>
      </button>

      <div className="theme-card-body">
        <div className="theme-card-top">
          <div>
            <h3 style={{ color: palette.heading }}>{cardTitle}</h3>
          </div>
          <div className="theme-card-badges">
            <span className={theme.is_my ? "theme-badge my" : "theme-badge setu"}>{theme.is_my ? "MY" : "SETU"}</span>
          </div>
        </div>

        <div className="theme-card-actions">
          <button type="button" className={active ? "theme-action applied" : "theme-action apply"} onClick={onApply}>
            {active ? <Check size={16} /> : null}
            {active ? "Applied" : "Apply"}
          </button>
          <button type="button" className="theme-action ghost" onClick={onView}>
            <Eye size={16} />
            View Theme
          </button>
        </div>
      </div>
    </article>
  );
}

function ThemePickRow({ theme, active, showBadge, onView, onApply }) {
  const palette = getPreviewPalette(theme);
  return (
    <div className={active ? "theme-pick-row active" : "theme-pick-row"}>
      <div className="theme-pick-mini" style={{ background: `linear-gradient(135deg, ${palette.sidebar} 0%, ${palette.navbar} 100%)` }}>
        <span />
      </div>
      <div className="theme-pick-info">
        <div className="theme-pick-title">
          <strong style={{ color: palette.heading }}>{theme.name || "Unnamed Theme"}</strong>
          {showBadge ? (
            <span className={theme.is_my ? "theme-badge my" : "theme-badge setu"}>{theme.is_my ? "MY" : "SETU"}</span>
          ) : null}
        </div>
      </div>
      <div className="theme-pick-actions">
        <button type="button" className="theme-action ghost" onClick={() => onView(theme)}>
          <Eye size={16} />
          View
        </button>
        <button type="button" className={active ? "theme-action applied" : "theme-action apply"} onClick={() => onApply(theme)}>
          {active ? <Check size={16} /> : null}
          {active ? "Applied" : "Apply"}
        </button>
      </div>
    </div>
  );
}

function ThemeSelectSection({ title, tone, themes, emptyLabel, activeTemplateId, onView, onApply, showBadge }) {
  const [expanded, setExpanded] = useState(true);
  return (
    <section className="theme-select-section">
      <button
        type="button"
        className="theme-select-section-head"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
      >
        <h4 className={tone ? `theme-select-heading ${tone}` : "theme-select-heading"}>{title}</h4>
        <ChevronDown size={18} className={expanded ? "theme-select-chevron open" : "theme-select-chevron"} />
      </button>
      {expanded ? (
        <div className="theme-select-list">
          {themes.length > 0 ? themes.map((theme) => (
            <ThemePickRow
              key={theme.id}
              theme={theme}
              active={String(activeTemplateId || "") === String(theme.id || "")}
              showBadge={showBadge}
              onView={onView}
              onApply={onApply}
            />
          )) : <div className="theme-empty-inline">{emptyLabel}</div>}
        </div>
      ) : null}
    </section>
  );
}

function ThemeSelectModal({ myThemes, otherThemes, activeTemplateId, onClose, onView, onApply }) {
  return (
    <div className="theme-modal-overlay" role="presentation" onClick={onClose}>
      <div className="theme-modal theme-modal-select" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <div className="theme-modal-head">
          <div>
            <h3>Select Theme</h3>
            <p>Choose a theme from My Themes or Setu Themes.</p>
          </div>
          <button type="button" className="theme-modal-close" onClick={onClose} aria-label="Close">x</button>
        </div>

        <div className="theme-select-groups">
          <ThemeSelectSection
            title="My Themes"
            tone="mine"
            themes={myThemes}
            emptyLabel="No themes are available for your trust yet."
            activeTemplateId={activeTemplateId}
            onView={onView}
            onApply={onApply}
            showBadge={false}
          />
          <ThemeSelectSection
            title="Setu Themes"
            tone="setu"
            themes={otherThemes}
            emptyLabel="No Setu themes are available yet."
            activeTemplateId={activeTemplateId}
            onView={onView}
            onApply={onApply}
            showBadge={false}
          />
        </div>

        <div className="theme-detail-actions" />
      </div>
    </div>
  );
}

export default function ThemePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const locationTrustId = resolveTrustId(location.state);
  const [trustId, setTrustId] = useState(locationTrustId);
  const [trust, setTrust] = useState(location.state?.trust || getStoredTrust());
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState(() => localStorage.getItem(STORAGE_THEME_KEY) || "");
  const [showSelectModal, setShowSelectModal] = useState(false);
  const [detailTheme, setDetailTheme] = useState(null);
  const [applyingId, setApplyingId] = useState("");
  const [themeFilter, setThemeFilter] = useState("all");

  useEffect(() => {
    if (!locationTrustId) {
      navigate("/dashboard", { replace: true });
      return;
    }
    setTrustId(locationTrustId);
  }, [locationTrustId, navigate]);

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (!locationTrustId) return;
      setLoading(true);
      setError("");

      try {
        const [templateData, trustData] = await Promise.all([
          fetchTemplates(),
          fetchTrustDetails(locationTrustId)
        ]);

        if (!active) return;

        setTemplates(normalizeThemeList(templateData, locationTrustId));
        setTrust(trustData);
        setSelectedTemplateId(trustData?.template_id || localStorage.getItem(STORAGE_THEME_KEY) || "");
      } catch (err) {
        if (active) setError(err.message || "Unable to load themes.");
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [locationTrustId]);

  const activeTemplateId = trust?.template_id || selectedTemplateId || "";

  const myThemes = useMemo(() => templates.filter((item) => item.is_my), [templates]);
  const otherThemes = useMemo(
    () =>
      templates.filter((item) => {
        const itemTrustId = String(item.trust_id || "").trim();
        const currentTrustIdNormalized = String(trustId || "").trim();
        return (
          itemTrustId !== currentTrustIdNormalized &&
          itemTrustId === SETU_TRUST_ID &&
          !item.is_my &&
          item.is_setu
        );
      }),
    [templates, trustId]
  );
  const visibleTemplateCount = myThemes.length + otherThemes.length;
  const visibleThemes = useMemo(() => {
    if (themeFilter === "setu") return otherThemes;
    if (themeFilter === "all") return [...myThemes, ...otherThemes];
    return myThemes;
  }, [myThemes, otherThemes, themeFilter]);

  const handleViewTheme = (theme) => {
    setDetailTheme(theme);
  };

  const handleAssign = async (theme) => {
    if (!trustId || !theme?.id) return;
    const normalizedThemeTrustId = String(theme?.trust_id || "").trim();
    const normalizedCurrentTrustId = String(trustId || "").trim();
    if (!(normalizedThemeTrustId === normalizedCurrentTrustId || normalizedThemeTrustId === SETU_TRUST_ID)) return;

    setApplyingId(theme.id);
    try {
      const payload = await assignTemplateToTrust(trustId, theme.id);
      const updatedTrust = payload?.data || { ...(trust || {}), template_id: theme.id };
      setTrust(updatedTrust);
      setSelectedTemplateId(theme.id);
      localStorage.setItem(STORAGE_THEME_KEY, theme.id);
      setTemplates((current) =>
        current.map((item) => ({
          ...item,
          template_id: item.id,
          is_applied: item.id === theme.id
        }))
      );
      setDetailTheme((current) => (current?.id === theme.id ? { ...current } : current));
    } catch (err) {
      setError(err.message || "Unable to apply theme.");
    } finally {
      setApplyingId("");
    }
  };

  return (
    <PageShell
      title="Theme"
      hideMobileMenu
      headerContent={
        <div className="theme-page-header module-page-header">
          <button type="button" className="theme-back-btn module-page-back" onClick={() => navigate("/setting")} aria-label="Back to settings">
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Theme</h2>
            <p>Manage themes for {resolveTrustName(trust)}</p>
          </div>
          <div className="theme-page-header-actions">
            <button
              type="button"
              className="theme-select-btn"
              onClick={() => {
                setShowSelectModal(true);
              }}
            >
              Select Theme
            </button>
          </div>
        </div>
      }
    >
      <section className="theme-root-panel">
        {error ? <div className="theme-error">{error}</div> : null}

        {loading ? <div className="theme-loading">Loading themes...</div> : null}

        {!loading && templates.length === 0 ? (
          <div className="theme-empty">
            <Palette size={24} />
            <h3>No themes found</h3>
            <p>No theme templates available.</p>
          </div>
        ) : null}

        <div className="theme-filter-bar" role="tablist" aria-label="Theme filters">
          <button
            type="button"
            className={themeFilter === "all" ? "theme-filter-btn active" : "theme-filter-btn"}
            onClick={() => setThemeFilter("all")}
          >
            All <span>{visibleTemplateCount}</span>
          </button>
          <button
            type="button"
            className={themeFilter === "my" ? "theme-filter-btn active" : "theme-filter-btn"}
            onClick={() => setThemeFilter("my")}
          >
            My <span>{myThemes.length}</span>
          </button>
          <button
            type="button"
            className={themeFilter === "setu" ? "theme-filter-btn active" : "theme-filter-btn"}
            onClick={() => setThemeFilter("setu")}
          >
            Setu <span>{otherThemes.length}</span>
          </button>
        </div>

        <div className="theme-group">
          <div className="theme-group-head">
            <h2>{themeFilter === "all" ? "All Themes" : themeFilter === "setu" ? "Setu Themes" : "My Themes"}</h2>
            <span>{formatTemplateCount(visibleThemes.length)}</span>
          </div>
          <div className="theme-grid">
            {!loading
              ? visibleThemes.map((theme) => (
                  <ThemeCard
                    key={theme.id}
                    theme={theme}
                    trustName={resolveTrustName(trust)}
                    active={String(activeTemplateId || "") === String(theme.id || "")}
                    onView={() => handleViewTheme(theme)}
                    onApply={() => handleAssign(theme)}
                  />
                ))
              : null}
          </div>
          {!loading && visibleThemes.length === 0 ? (
            <div className="theme-empty-inline">
              {themeFilter === "all"
                ? "No themes are available yet."
                : themeFilter === "setu"
                  ? "No Setu themes are available yet."
                  : "No themes are available for your trust yet."}
            </div>
          ) : null}
        </div>

      </section>

      {showSelectModal ? (
        <ThemeSelectModal
          myThemes={myThemes}
          otherThemes={otherThemes}
          activeTemplateId={activeTemplateId}
          onClose={() => setShowSelectModal(false)}
          onView={(theme) => {
            setShowSelectModal(false);
            setDetailTheme(theme);
          }}
          onApply={handleAssign}
        />
      ) : null}

      {detailTheme ? (
        <div
          className="theme-modal-overlay"
          role="presentation"
          onClick={() => {
            setDetailTheme(null);
            setShowSelectModal(true);
          }}
        >
          <div className="theme-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <div className="theme-modal-head">
              <div>
                <h3>{detailTheme.name}</h3>
                <p>{detailTheme.description || "Manage and customize your app theme"}</p>
              </div>
              <button
                type="button"
                className="theme-modal-close"
                onClick={() => {
                  setDetailTheme(null);
                  setShowSelectModal(true);
                }}
                aria-label="Close"
              >
                x
              </button>
            </div>

            <div className="theme-preview-frame">
              <div className="theme-preview-sidebar" style={{ background: getPreviewPalette(detailTheme).sidebar }}>
                <div className="theme-preview-brand">UP</div>
                <div className="theme-preview-navs">
                  <span>Dashboard</span>
                  <span>Menu</span>
                  <span>Home</span>
                  <span>Settings</span>
                </div>
              </div>

              <div className="theme-preview-phone" style={{ background: getPreviewPalette(detailTheme).pageBg }}>
                <div className="theme-preview-phone-top" style={{ background: getPreviewPalette(detailTheme).navbar }} />
                <div className="theme-preview-phone-body">
                  <div className="theme-preview-chip" style={{ background: getPreviewPalette(detailTheme).quickActions }} />
                  <div className="theme-preview-chip short" style={{ background: getPreviewPalette(detailTheme).button }} />
                  <div className="theme-preview-chip narrow" style={{ background: getPreviewPalette(detailTheme).footer }} />
                </div>
                <div className="theme-preview-phone-footer" style={{ background: getPreviewPalette(detailTheme).footer }} />
              </div>
            </div>

            <div className="theme-detail-actions">
              <button type="button" className={String(activeTemplateId || "") === String(detailTheme.id || "") ? "theme-action applied" : "theme-action apply"} onClick={() => handleAssign(detailTheme)}>
                {String(activeTemplateId || "") === String(detailTheme.id || "") ? <Check size={16} /> : null}
                {String(activeTemplateId || "") === String(detailTheme.id || "") ? "Applied" : "Apply"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {applyingId ? <div className="theme-float-toast">Applying theme...</div> : null}
    </PageShell>
  );
}
