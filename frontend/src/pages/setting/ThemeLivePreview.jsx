import {
  ArrowLeft,
  ArrowUpDown,
  Bell,
  Building2,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Crown,
  FolderOpen,
  Heart,
  ShoppingCart,
  Sparkles,
  House,
  Image,
  LayoutGrid,
  Lock,
  LogOut,
  Mail,
  Menu,
  Package,
  Plus,
  Rocket,
  Search,
  Share2,
  Phone,
  Star,
  GripVertical,
  Trophy,
  User,
  Users
} from "lucide-react";

const SPONSOR_ROLES = ["General Secretary", "Treasurer", "President"];
const GALLERY_ALBUMS = ["Album 1", "Album 2"];
const PRODUCT_CATEGORIES = ["Women", "Men", "Accessories"];
const PRODUCT_GROUPS = [
  { title: "Formal-wear", items: ["Shirt", "Trousers"] },
  { title: "Casual-wear", items: ["T-Shirt", "Jeans"] }
];
const DIRECTORY_FILTERS = ["All", "Business", "Doctor", "Member"];
const DIRECTORY_MEMBERS = [
  { name: "Member Name", badge: "A+", company: "Company name", email: "member@email.com" },
  { name: "Member Name", badge: "A-27", company: "", email: "member@email.com" }
];
import { useState } from "react";
import { FaFacebookF, FaInstagram, FaLinkedinIn, FaWhatsapp, FaYoutube } from "react-icons/fa";
import "./ThemeLivePreview.css";

// Builds a CSS background from a theme color group (bg_color_1/bg_color_2 +
// gradient_type), falling back to a flat color when only one is set.
function groupBackground(group, fallback, angle = 135) {
  const c1 = group?.bg_color_1 || fallback;
  const c2 = group?.bg_color_2 || c1;
  if (c1 === c2) return c1;
  if (group?.gradient_type === "radial") return `radial-gradient(circle at top left, ${c1}, ${c2})`;
  return `linear-gradient(${angle}deg, ${c1}, ${c2})`;
}

function animClass(animations, target) {
  const name = animations?.[target];
  return name ? `tlp-anim-${name}` : "";
}

const APP_TILES = [
  { label: "Members", Icon: Users },
  { label: "Events", Icon: CalendarDays },
  { label: "Gallery", Icon: Image },
  { label: "More", Icon: LayoutGrid }
];

const TILE_ICONS = {
  achievements: Trophy,
  directory: FolderOpen,
  events: CalendarDays,
  facilities: Building2,
  "notice board": ClipboardList,
  "executive body": Users,
  "contact us": Phone,
  product: Package,
  products: Package
};

function tileIcon(key) {
  return TILE_ICONS[String(key || "").toLowerCase()] || LayoutGrid;
}

// Sections that have their own box-mode design normally, but should join the
// shared quick-action tile grid (like Achievements/Directory/Events...)
// instead of getting their own single-item row when set to box.
const BOX_MODE_QUICK_ACTION_SECTIONS = ["App Gallery", "Product", "Directory"];

// The tile grid (Achievements, Directory, Events...) is the "Quick Action"
// section: one block that sits where this layout key sits.
const QUICK_ACTION_KEY = "Quick Action";

// These sections stay in the layout editor but are not drawn in the live preview.
const PREVIEW_HIDDEN_SECTIONS = [];

// Notifications is the bell in the preview navbar, not a home tile.
function isNotificationKey(key, optionByKey) {
  const text = (value) => String(value || "").toLowerCase();
  return text(key).includes("notification") || text(optionByKey.get(key)?.label).includes("notification");
}

function isHiddenInPreview(key, optionByKey) {
  const normalize = (value) => String(value || "").trim().toLowerCase();
  if (isNotificationKey(key, optionByKey)) return true;
  return PREVIEW_HIDDEN_SECTIONS.includes(normalize(key)) || PREVIEW_HIDDEN_SECTIONS.includes(normalize(optionByKey.get(key)?.label));
}

// Splits the layout into render blocks, merging consecutive tile-type
// features (Achievements, Events...) into one 2-column grid like the app.
// Deduped defensively: a saved layout with the same key twice would
// otherwise render that section's tile twice.
function groupLayout(homeLayout, optionByKey, homeLayoutModes) {
  const blocks = [];
  const keys = [...new Set(homeLayout || [])].filter((key) => !isHiddenInPreview(key, optionByKey));
  const isTileKey = (key) =>
    key !== QUICK_ACTION_KEY &&
    // Trust list is always the avatar strip, never a tile.
    key !== "trustList" &&
    (optionByKey.get(key)?.kind === "tile" ||
      (BOX_MODE_QUICK_ACTION_SECTIONS.includes(key) && homeLayoutModes?.[key] === "box"));
  // With a Quick Action entry in the layout, every tile gathers into one grid at its position.
  const hasQuickAction = keys.includes(QUICK_ACTION_KEY);
  const tileKeys = keys.filter(isTileKey);
  for (const key of keys) {
    if (key === QUICK_ACTION_KEY) {
      if (tileKeys.length) blocks.push({ type: "tiles", keys: tileKeys, quickAction: true });
      continue;
    }
    const isTile = isTileKey(key);
    if (isTile && hasQuickAction) continue;
    const last = blocks[blocks.length - 1];
    if (isTile && last?.type === "tiles" && !last.quickAction) last.keys.push(key);
    else blocks.push(isTile ? { type: "tiles", keys: [key] } : { type: "section", key });
  }
  return blocks;
}

function hexToRgba(hex, alpha) {
  let value = String(hex || "").replace("#", "").trim();
  if (value.length === 3) value = value.split("").map((ch) => ch + ch).join("");
  if (!/^[0-9a-f]{6}$/i.test(value)) return hex;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export default function ThemeLivePreview({ themeConfig, homeLayout, layoutOptions, homeLayoutModes, animations, trustName, memberBannerEnabled = true, compact = false, initialView = "home", lockView = false, socials = null, productPreview = null, interactive = null, sponsorPreview = null }) {
  const optionByKey = new Map((layoutOptions || []).map((opt) => [opt.key, opt]));
  const config = themeConfig || {};
  const navbar = config.navbar || {};
  const sidebar = config.sidebar || {};
  const footer = config.footer || {};
  const marquee = config.marquee || {};
  const pageBg = config.page_bg || {};
  const appButtons = config.app_buttons || {};
  const quickActions = config.quick_actions || {};
  const advertisement = config.advertisement || {};
  const primary = config.primary_color || "#2563eb";
  const secondary = config.secondary_color || "#06b6d4";
  const accent = config.accent_color || primary;
  const accentBg = config.accent_bg || "#dbeafe";
  const name = trustName || "Org Name";
  // The bell follows the Notifications entry in the layout: eye off = no bell.
  // Fails open when the trust has no such entry at all.
  const notificationKeys = (layoutOptions || []).map((opt) => opt.key).filter((k) => isNotificationKey(k, optionByKey));
  const bellVisible = notificationKeys.length === 0 || notificationKeys.some((k) => (homeLayout || []).includes(k));
  const bellKey = notificationKeys[0];
  // lockView pins the preview to initialView (no Home/Sidebar toggle, drawer can't be dismissed).
  const [view, setViewState] = useState(initialView);
  const setView = (next) => {
    if (!lockView) setViewState(next);
  };
  // "directory" shows the Directory page (own navbar + content) instead of the home layout.
  const [page, setPage] = useState(null);
  const openDirectory = compact ? undefined : () => setPage("directory");
  const sidebarText = sidebar.text_color || "#ffffff";
  const sidebarButton = sidebar.button_color || primary;
  const sidebarButtonText = sidebar.button_text_color || "#ffffff";

  const socialIcons = socials
    ? [
        { key: "instagram", link: socials.instagramLink, Icon: FaInstagram, brand: "#E4405F" },
        { key: "facebook", link: socials.facebookLink, Icon: FaFacebookF, brand: "#1877F2" },
        { key: "whatsapp", link: socials.whatsappLink, Icon: FaWhatsapp, brand: "#25D366" },
        { key: "linkedin", link: socials.linkedinLink, Icon: FaLinkedinIn, brand: "#0A66C2" },
        { key: "youtube", link: socials.youtubeUrl, Icon: FaYoutube, brand: "#FF0000" }
      ].filter((item) => String(item.link || "").trim())
    : [];

  // Interactive mode (mobile editor): "colors" selects the colour group a block uses,
  // "layout" selects the section itself and lets its handle drag it to a new place.
  const [dragKey, setDragKey] = useState(null);
  const [overKey, setOverKey] = useState(null);
  const colorTarget = (key) => {
    const box = homeLayoutModes?.[key] === "box";
    if (key === "marquee") return "marquee";
    if (key === "sponsors") return "advertisement";
    if (key === "Launch App") return "app_buttons";
    if (key === "App Gallery") return box ? "quick_actions" : "app_buttons";
    if (optionByKey.get(key)?.kind === "tile" || (BOX_MODE_QUICK_ACTION_SECTIONS.includes(key) && box)) return "quick_actions";
    return "page_bg";
  };
  const labelFor = (key) => optionByKey.get(key)?.label || key;
  const pick = (key) => {
    if (!interactive) return;
    if (interactive.mode === "layout") interactive.onSelect(key, labelFor(key));
    else interactive.onSelect(colorTarget(key), labelFor(key));
  };
  const isPicked = (key) =>
    interactive ? (interactive.mode === "layout" ? interactive.selected === key : interactive.selected === colorTarget(key)) : false;
  const handleProps = (key) => ({
    onPointerDown: (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDragKey(key);
    },
    onPointerMove: (e) => {
      if (dragKey !== key) return;
      // The Quick Action block only ever drops onto sections, never onto its own tiles.
      const hit = document
        .elementsFromPoint(e.clientX, e.clientY)
        .find((el) => el.dataset?.tlpKey && el.dataset.tlpKey !== key && !(key === QUICK_ACTION_KEY && el.classList.contains("tlp-qa-card")));
      setOverKey(hit ? hit.dataset.tlpKey : null);
    },
    onPointerUp: () => {
      if (dragKey === key && overKey && overKey !== key) interactive.onReorder(key, overKey);
      setDragKey(null);
      setOverKey(null);
    },
    onPointerCancel: () => {
      setDragKey(null);
      setOverKey(null);
    },
    onClick: (e) => e.stopPropagation()
  });
  const handle = (key) =>
    interactive?.mode === "layout" ? (
      <span className="tlp-handle" aria-label={`Drag ${labelFor(key)}`} {...handleProps(key)}>
        <GripVertical size={12} />
      </span>
    ) : null;
  const hitClass = (key) =>
    `tlp-hit${isPicked(key) ? " selected" : ""}${dragKey === key ? " dragging" : ""}${overKey === key ? " over" : ""}`;
  const wrapHit = (key, node) =>
    interactive ? (
      <div className={hitClass(key)} data-tlp-key={key} key={`hit-${key}`} onClick={() => pick(key)}>
        {node}
        {handle(key)}
      </div>
    ) : (
      node
    );
  const regionProps = (group, label) =>
    interactive?.mode === "colors"
      ? {
          onClick: (e) => {
            e.stopPropagation();
            interactive.onSelect(group, label);
          },
          "data-region": group,
          style: undefined
        }
      : {};
  const regionClass = (group) => (interactive?.mode === "colors" && interactive.selected === group ? " tlp-region selected" : interactive?.mode === "colors" ? " tlp-region" : "");

  const boxClass = (key) => (homeLayoutModes?.[key] === "box" ? "tlp-section tlp-box" : "tlp-section");

  const renderDirectoryContent = () => (
    <>
            <div className="tlp-directory-search" style={{ borderColor: primary }}>
              <Search size={12} />
              <span className="tlp-directory-search-text">Search by name, company...</span>
              <span className="tlp-directory-sort" style={{ background: primary }}>
                <ArrowUpDown size={11} />
              </span>
            </div>
            <div className="tlp-directory-filters">
              {DIRECTORY_FILTERS.map((label, index) => (
                <span
                  key={label}
                  className="tlp-directory-chip"
                  style={
                    index === 0
                      ? { background: primary, borderColor: primary, color: "#ffffff" }
                      : { borderColor: primary, color: primary }
                  }
                >
                  {label}
                </span>
              ))}
            </div>
            <div className={`tlp-directory-list ${animClass(animations, "cards")}`} key={`directory-list-${animations?.cards || ""}`}>
              {DIRECTORY_MEMBERS.map((member) => (
                <div className="tlp-directory-card" key={member.name} style={{ borderColor: primary }}>
                  <span className="tlp-directory-avatar" style={{ background: accentBg, color: primary }}>
                    <User size={16} />
                  </span>
                  <div className="tlp-directory-info">
                    <strong style={{ color: primary }}>{member.name}</strong>
                    <span className="tlp-directory-badge" style={{ borderColor: primary, color: primary }}>{member.badge}</span>
                    {member.company ? (
                      <span className="tlp-directory-line">
                        <Building2 size={10} />
                        {member.company}
                      </span>
                    ) : null}
                    <span className="tlp-directory-line">
                      <Mail size={10} />
                      {member.email}
                    </span>
                  </div>
                  <span className="tlp-directory-private" style={{ borderColor: primary, color: primary }}>Private</span>
                </div>
              ))}
            </div>
    </>
  );

  const renderSection = (key) => {
    switch (key) {
      case "sponsors": {
        if (homeLayoutModes?.[key] === "box") {
          return (
            <div className={`${boxClass(key)}${sponsorPreview ? " tlp-focus-target tlp-clickable" : ""}`} key={key} onClick={sponsorPreview ? () => setPage("sponsors") : undefined} role={sponsorPreview ? "button" : undefined}>
              <div
                className={`tlp-hero ${animClass(animations, "cards")}`}
                key={`hero-${animations?.cards || ""}`}
                style={{
                  background: advertisement.card_bg_color || accentBg,
                  ...(advertisement.card_shadow_color ? { boxShadow: `0 6px 16px ${hexToRgba(advertisement.card_shadow_color, 0.18)}` } : {})
                }}
              >
                <div className="tlp-hero-photo" style={{ borderColor: advertisement.card_border_color || primary }}>
                  {sponsorPreview?.photo_url ? (
                    <img src={sponsorPreview.photo_url} alt="" style={{ width: "100%", height: "100%", objectFit: "contain", borderRadius: "inherit" }} />
                  ) : (
                    <>
                      <User size={22} />
                      <span>Upload Photo</span>
                    </>
                  )}
                </div>
                <div className="tlp-hero-info">
                  <span
                    className="tlp-hero-pill"
                    style={{ color: advertisement.badge_text_color || primary, ...(advertisement.badge_bg_color ? { background: advertisement.badge_bg_color } : {}) }}
                  >
                    <i style={{ background: advertisement.badge_dot_color || accent }} />
                    {sponsorPreview?.badge_label || "General Secretary"}
                  </span>
                  <strong style={{ color: advertisement.title_color || primary }}>{sponsorPreview?.company_name || "General Secretary"}</strong>
                  <em style={{ color: advertisement.subtitle_color || secondary }}>{sponsorPreview?.name || "Enter the name"}</em>
                  <p style={advertisement.description_color ? { color: advertisement.description_color } : undefined}>{sponsorPreview?.about || "Supporting our community with care and commitment."}</p>
                </div>
              </div>
              <div className="tlp-dots">
                <span style={{ background: advertisement.badge_dot_color || accent }} />
                <span />
                <span />
              </div>
            </div>
          );
        }
        return (
          <div className={`tlp-section tlp-sponsor-list ${animClass(animations, "cards")}`} key={`sponsor-list-${animations?.cards || ""}`}>
            {SPONSOR_ROLES.map((role) => (
              <div className="tlp-sponsor-card" key={role}>
                <div className="tlp-sponsor-photo">
                  <User size={18} />
                  <span>Upload Photo</span>
                </div>
                <div className="tlp-sponsor-info">
                  <strong>{role}</strong>
                  <span>
                    <Building2 size={11} />
                    Enter the name
                  </span>
                </div>
                <span className="tlp-sponsor-chevron" style={{ background: `linear-gradient(135deg, ${primary}, ${secondary})` }}>
                  <ChevronRight size={14} />
                </span>
              </div>
            ))}
          </div>
        );
      }
      case "marquee":
        return (
          <div className="tlp-marquee" key={key} style={{ background: groupBackground(marquee, primary, 90), color: marquee.text_color || "#ffffff" }}>
            <div className="tlp-marquee-track">
              {[0, 1, 2, 3].map((i) => (
                <span key={i}>
                  <Star size={10} fill="currentColor" /> Welcome to {name}
                </span>
              ))}
            </div>
          </div>
        );
      case "gallery": {
        if (homeLayoutModes?.[key] === "box") {
          return (
            <div className={boxClass(key)} key={key}>
              <div className={`tlp-gallery ${animClass(animations, "gallery")}`} key={`gallery-${animations?.gallery || ""}`}>
                <span className="tlp-tag" style={{ background: groupBackground(appButtons, primary), color: appButtons.text_color || "#fff" }}>Gallery</span>
                <div className="tlp-gallery-icon" style={{ background: groupBackground(appButtons, primary), color: appButtons.icon_color || "#fff" }}>
                  <Image size={20} />
                </div>
                <strong style={{ color: primary }}>{name} Gallery</strong>
                <span>Tap to open gallery</span>
              </div>
            </div>
          );
        }
        return (
          <div className="tlp-section" key={key}>
            <div className="tlp-album-head">
              <strong style={{ color: primary }}>Albums</strong>
              <span>{GALLERY_ALBUMS.length} albums</span>
            </div>
            <div className={`tlp-album-grid ${animClass(animations, "gallery")}`} key={`gallery-grid-${animations?.gallery || ""}`}>
              {GALLERY_ALBUMS.map((label) => (
                <div className="tlp-album-card" key={label}>
                  <div className="tlp-album-thumb" style={{ background: groupBackground(appButtons, primary, 145) }}>
                    <Image size={20} color={appButtons.icon_color || "#fff"} />
                    <span className="tlp-album-count" style={{ background: accent }}>1 photo</span>
                  </div>
                  <strong>{label}</strong>
                </div>
              ))}
            </div>
          </div>
        );
      }
      case "trustList":
        return (
          <div className={`tlp-section tlp-trusts ${animClass(animations, "cards")}`} key={`${key}-${animations?.cards || ""}`}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <span
                className={`tlp-trust-avatar${i === 0 ? " active" : ""}`}
                key={i}
                style={i === 0 ? { borderColor: primary, background: accentBg, color: primary } : { color: primary }}
              >
                {i === 0 ? String(name).charAt(0).toUpperCase() : <Building2 size={14} />}
              </span>
            ))}
          </div>
        );
      case "App Gallery":
        return (
          <div className="tlp-section tlp-apps" key={key}>
            {APP_TILES.map(({ label, Icon }) => (
              <div className="tlp-app" key={label}>
                <span style={{ background: groupBackground(appButtons, primary), color: appButtons.icon_color || "#fff" }}>
                  <Icon size={14} />
                </span>
                <em>{label}</em>
              </div>
            ))}
          </div>
        );
      case "Product":
        return (
          <div className="tlp-section" key={key}>
            <div className={`tlp-product-cats ${animClass(animations, "cards")}`} key={`product-cats-${animations?.cards || ""}`}>
              {PRODUCT_CATEGORIES.map((label) => (
                <div className="tlp-product-cat" key={label}>
                  <span className="tlp-product-cat-avatar" style={{ background: accentBg, color: primary }}>
                    <User size={18} />
                  </span>
                  <em style={{ color: primary }}>{label}</em>
                </div>
              ))}
            </div>
            {PRODUCT_GROUPS.map((group) => (
              <div className="tlp-product-group" key={group.title}>
                <strong style={{ color: primary }}>{group.title}</strong>
                <div className="tlp-products">
                  {group.items.map((label) => (
                    <div className={`tlp-product ${animClass(animations, "cards")}`} key={`${label}-${animations?.cards || ""}`}>
                      <div className="tlp-product-img" style={{ background: accentBg, color: primary }}>
                        <Package size={26} />
                      </div>
                      <span style={{ color: primary }}>{label}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        );
      case "Directory":
        return (
          <div
            className="tlp-section"
            key={key}
            onClick={openDirectory}
            style={compact ? undefined : { cursor: "pointer" }}
            role={compact ? undefined : "button"}
            aria-label={compact ? undefined : "Open directory page"}
          >
            <div className="tlp-directory-search" style={{ borderColor: primary }}>
              <Search size={12} />
              <span className="tlp-directory-search-text">Search by name, company...</span>
              <span className="tlp-directory-sort" style={{ background: primary }}>
                <ArrowUpDown size={11} />
              </span>
            </div>
            <div className="tlp-directory-filters">
              {DIRECTORY_FILTERS.map((label, index) => (
                <span
                  key={label}
                  className="tlp-directory-chip"
                  style={
                    index === 0
                      ? { background: primary, borderColor: primary, color: "#ffffff" }
                      : { borderColor: primary, color: primary }
                  }
                >
                  {label}
                </span>
              ))}
            </div>
            <div className={`tlp-directory-list ${animClass(animations, "cards")}`} key={`directory-list-${animations?.cards || ""}`}>
              {DIRECTORY_MEMBERS.map((member) => (
                <div className="tlp-directory-card" key={member.name} style={{ borderColor: primary }}>
                  <span className="tlp-directory-avatar" style={{ background: accentBg, color: primary }}>
                    <User size={16} />
                  </span>
                  <div className="tlp-directory-info">
                    <strong style={{ color: primary }}>{member.name}</strong>
                    <span className="tlp-directory-badge" style={{ borderColor: primary, color: primary }}>{member.badge}</span>
                    {member.company ? (
                      <span className="tlp-directory-line">
                        <Building2 size={10} />
                        {member.company}
                      </span>
                    ) : null}
                    <span className="tlp-directory-line">
                      <Mail size={10} />
                      {member.email}
                    </span>
                  </div>
                  <span className="tlp-directory-private" style={{ borderColor: primary, color: primary }}>Private</span>
                </div>
              ))}
            </div>
          </div>
        );
      case "Launch App":
        return (
          <div className={boxClass(key)} key={key}>
            <div className="tlp-launch" style={{ background: groupBackground(appButtons, primary, 90), color: appButtons.text_color || "#fff" }}>
              <Rocket size={14} />
              Launch App
            </div>
          </div>
        );
      default:
        // A feature section with no dedicated preview design (e.g. Member banner).
        return (
          <div className={boxClass(key)} key={key}>
            <div className={`tlp-placeholder ${animClass(animations, "cards")}`} key={`ph-${animations?.cards || ""}`} style={{ borderColor: primary, color: primary }}>
              <LayoutGrid size={16} />
              <strong>{optionByKey.get(key)?.label || key}</strong>
            </div>
          </div>
        );
    }
  };

  // A product shown the way the app's product detail screen draws it, in the theme colors.
  const renderProduct = () => {
    const { name: productName, images = [], category, price } = productPreview;
    const cover = images[0];
    const buttonBg = groupBackground(appButtons, primary, 90);
    return (
      <div className={`tlp-pd ${animClass(animations, "cards")}`}>
        <span className="tlp-pd-category">{category || "All"}</span>
        <div className="tlp-pd-hero" style={{ background: accentBg, color: primary }}>
          {cover ? <img src={cover} alt={productName || "Product"} /> : <Package size={34} />}
          <span className="tlp-pd-fav" style={{ color: primary }}>
            <Heart size={13} />
          </span>
        </div>
        <div className="tlp-pd-info">
          <strong className="tlp-pd-name">{productName || "Untitled product"}</strong>
          {price != null ? <strong className="tlp-pd-price" style={{ color: primary }}>₹{Number(price).toLocaleString("en-IN", { maximumFractionDigits: 2 })}</strong> : null}
          <div className="tlp-pd-actions">
            <span className="tlp-pd-buy" style={{ background: buttonBg, color: appButtons.text_color || "#fff" }}>
              <Sparkles size={11} />
              Buy Now
            </span>
            <span className="tlp-pd-cart" style={{ color: secondary, borderColor: hexToRgba(primary, 0.25) }}>
              <ShoppingCart size={11} />
              Add to Cart
            </span>
          </div>
        </div>
      </div>
    );
  };

  const renderTiles = (keys, isQuickAction = false) => {
    const layoutMode = interactive?.mode === "layout";
    const grid = (
    <div className="tlp-section tlp-qa-grid" key={`tiles-${keys.join("|")}`}>
      {keys.map((key) => {
        const Icon = tileIcon(key);
        return (
          <div
            // In colour mode the whole grid is the one selectable block, so tiles don't get their own highlight.
            className={`tlp-qa-card ${animClass(animations, "cards")}${layoutMode ? ` ${hitClass(key)}` : ""}`}
            key={`${key}-${animations?.cards || ""}`}
            data-tlp-key={layoutMode ? key : undefined}
            onClick={
              interactive
                ? (e) => {
                    // Tile clicks select the tile in layout mode; the grid wrapper handles the rest.
                    if (layoutMode) e.stopPropagation();
                    pick(key);
                  }
                : String(key).toLowerCase() === "directory"
                  ? openDirectory
                  : undefined
            }
            style={{ ...(String(key).toLowerCase() === "directory" && !compact ? { cursor: "pointer" } : {}), background: groupBackground(quickActions, "#ffffff", 180), color: quickActions.text_color || "#1e3a8a", borderTopColor: quickActions.text_color || "#1e3a8a" }}
          >
            <span className="tlp-qa-icon" style={{ background: quickActions.icon_bg_color || primary, color: quickActions.icon_color || "#ffffff" }}>
              <Icon size={13} />
            </span>
            <div className="tlp-qa-label">
              <span>{optionByKey.get(key)?.label || key}</span>
              <ChevronRight size={12} />
            </div>
            {handle(key)}
          </div>
        );
      })}
    </div>
    );
    if (!interactive || !isQuickAction) return grid;
    // The whole grid is the "Quick Action" section: one selectable / draggable block.
    return (
      <div className={`${hitClass(QUICK_ACTION_KEY)} tlp-qa-block`} data-tlp-key={QUICK_ACTION_KEY} key="quick-action-block" onClick={() => pick(QUICK_ACTION_KEY)}>
        {layoutMode ? <div className="tlp-qa-head">{handle(QUICK_ACTION_KEY)}</div> : null}
        {grid}
      </div>
    );
  };

  return (
    <div className={`${compact ? "tlp-wrap tlp-compact" : "tlp-wrap"}${interactive?.mode === "layout" ? " tlp-layout-mode" : ""}`}>
      {!compact && !lockView ? (
        <div className="tlp-view-toggle">
          {["home", "sidebar"].map((v) => (
            <button type="button" key={v} className={view === v ? "active" : ""} onClick={() => setView(v)}>
              {v === "home" ? "Home" : "Sidebar"}
            </button>
          ))}
        </div>
      ) : null}
    <div className="tlp-phone">
      <div className={sponsorPreview ? "tlp-screen tlp-focus" : "tlp-screen"} style={{ background: groupBackground(pageBg, "#f8fafc", 180) }}>
        <header
          className={`tlp-header ${animClass(animations, "navbar")}${regionClass("navbar")}${page === "sponsors" ? " tlp-header-page" : ""}`}
          key={`nav-${animations?.navbar || ""}`}
          {...regionProps("navbar", "Navbar")}
          style={{ background: groupBackground(navbar, config.navbar_bg || "#0f172a"), color: navbar.text_color || "#ffffff" }}
        >
          {productPreview ? (
            <div className="tlp-header-row">
              <span className="tlp-icon-btn" aria-hidden="true">
                <ArrowLeft size={16} />
              </span>
              <strong>Product</strong>
              <div className="tlp-header-actions">
                <span className="tlp-pd-heart">
                  <Heart size={15} />
                  <i>1</i>
                </span>
                <ShoppingCart size={15} />
              </div>
            </div>
          ) : page === "sponsors" ? (
            <div className="tlp-header-row tlp-sponsors-head">
              <button type="button" className="tlp-icon-btn tlp-back-btn" onClick={() => setPage(null)} aria-label="Back to home">
                <ArrowLeft size={16} />
              </button>
              <div className="tlp-sponsors-head-copy">
                <strong>Sponsors</strong>
                <small>{name} · 3 sponsors</small>
              </div>
            </div>
          ) : page === "directory" ? (
            <div className="tlp-header-row">
              <button type="button" className="tlp-icon-btn" onClick={() => setView("sidebar")} aria-label="Open sidebar preview">
                <Menu size={16} />
              </button>
              <strong>Directory</strong>
              <button type="button" className="tlp-icon-btn" onClick={() => setPage(null)} aria-label="Back to home">
                <House size={16} />
              </button>
            </div>
          ) : (
          <div className="tlp-header-row">
            <button
              type="button"
              className="tlp-icon-btn"
              onClick={compact ? undefined : () => setView("sidebar")}
              aria-hidden={compact || undefined}
              tabIndex={compact ? -1 : 0}
              aria-label="Open sidebar preview"
            >
              <Menu size={16} />
            </button>
            <strong>{name}</strong>
            <div className="tlp-header-actions">
              <Plus size={16} />
              {bellVisible ? (
                <span
                  className={interactive?.mode === "layout" && bellKey ? `tlp-bell-hit${interactive.selected === bellKey ? " selected" : ""}` : undefined}
                  onClick={interactive?.mode === "layout" && bellKey ? () => interactive.onSelect(bellKey, labelFor(bellKey)) : undefined}
                  style={{ display: "inline-flex" }}
                >
                  <Bell size={15} />
                </span>
              ) : null}
            </div>
          </div>
          )}
          {memberBannerEnabled && page !== "directory" && page !== "sponsors" && !productPreview ? (
            <div className="tlp-member" style={{ "--navbar-text": navbar.text_color || "#ffffff" }}>
              <span
                className="tlp-member-avatar"
                style={{ background: groupBackground(appButtons, primary), color: appButtons.text_color || "#ffffff" }}
              >
                <User size={14} />
              </span>
              <div className="tlp-member-info">
                <strong>Member Name</strong>
                <span>OWNER</span>
              </div>
              <span className="tlp-member-badge">
                <Crown size={10} /> A++
              </span>
            </div>
          ) : null}
        </header>

        <div
          className={`tlp-body${regionClass("page_bg")}`}
          onClick={interactive?.mode === "colors" ? (e) => e.target === e.currentTarget && interactive.onSelect("page_bg", "Page background") : undefined}
        >
          {productPreview ? (
            renderProduct()
          ) : page === "sponsors" ? (
            <div className="tlp-section tlp-sponsor-list tlp-sponsors-page">
              {[
                { title: sponsorPreview?.company_name || "General Secretary", who: sponsorPreview?.name || "Enter the name", photo: sponsorPreview?.photo_url },
                { title: "Treasurer", who: "Enter the name" },
                { title: "President", who: "Enter the name" }
              ].map((item, index) => (
                <div className="tlp-sponsor-card" key={`${item.title}-${index}`}>
                  <div className="tlp-sponsor-photo">
                    {item.photo ? (
                      <img src={item.photo} alt="" style={{ width: "100%", height: "100%", objectFit: "contain", borderRadius: "inherit" }} />
                    ) : (
                      <>
                        <User size={18} />
                        <span>Upload Photo</span>
                      </>
                    )}
                  </div>
                  <div className="tlp-sponsor-info">
                    <strong>{item.title}</strong>
                    <span>
                      <Building2 size={11} />
                      {item.who}
                    </span>
                  </div>
                  <span className="tlp-sponsor-chevron" style={{ background: `linear-gradient(135deg, ${primary}, ${secondary})` }}>
                    <ChevronRight size={14} />
                  </span>
                </div>
              ))}
            </div>
          ) : page === "directory" ? (
            <div className="tlp-section">{renderDirectoryContent()}</div>
          ) : (
            groupLayout(homeLayout, optionByKey, homeLayoutModes).map((block) => (
              block.type === "tiles" ? renderTiles(block.keys, block.quickAction) : wrapHit(block.key, renderSection(block.key))
            ))
          )}
        </div>

        <footer className={`tlp-footer${regionClass("footer")}`} {...regionProps("footer", "Footer")} style={{ background: groupBackground(footer, "#0f172a", 90), color: footer.text_color || "#ffffff" }}>
          <span><House size={14} />Home</span>
          <span><LayoutGrid size={14} />Apps</span>
          <span><User size={14} />Profile</span>
        </footer>

        {!compact && !productPreview && view === "sidebar" ? (
          <div className="tlp-drawer-overlay" onClick={() => setView("home")}>
            <aside
              className={`tlp-drawer${regionClass("sidebar")}`}
              style={{ background: groupBackground(sidebar, "#0f172a", 180), color: sidebarText }}
              onClick={(e) => {
                e.stopPropagation();
                if (interactive?.mode === "colors") interactive.onSelect("sidebar", "Sidebar");
              }}
            >
              <div className="tlp-drawer-profile">
                <span className="tlp-drawer-avatar" style={{ borderColor: sidebarButton }}>
                  <User size={20} />
                </span>
                <div className="tlp-drawer-profile-info">
                  <strong>Member Name</strong>
                  <div className="tlp-drawer-chips">
                    <span style={{ background: sidebarButton, color: sidebarButtonText }}>Owner</span>
                    <span style={{ background: sidebarButton, color: sidebarButtonText }}>A++</span>
                  </div>
                  <em style={{ color: sidebarButton }}>View &amp; Edit Profile</em>
                </div>
                <ChevronRight size={14} />
              </div>

              <div className="tlp-drawer-progress">
                <div>
                  <span>Profile Completion</span>
                  <strong style={{ color: sidebarButton }}>57%</strong>
                </div>
                <div className="tlp-drawer-bar">
                  <i style={{ background: sidebarButton }} />
                </div>
              </div>

              <div className="tlp-drawer-menu">
                <div className="tlp-drawer-item">
                  <Lock size={15} />
                  <span>Privacy Mode</span>
                  <span className="tlp-drawer-switch" style={{ background: sidebarButton }}>
                    <i />
                  </span>
                </div>
                <div className="tlp-drawer-item">
                  <Share2 size={15} />
                  <span>Share App</span>
                </div>
              </div>

              <div className="tlp-drawer-foot">
                {socialIcons.length > 0 ? (
                  <div className="tlp-drawer-socials">
                    {socialIcons.map(({ key, Icon, brand }) => (
                      <span key={key} className={key} style={{ borderColor: sidebarButton, color: brand }}>
                        <Icon aria-hidden="true" />
                      </span>
                    ))}
                  </div>
                ) : null}
                <div className="tlp-drawer-version">
                  <span>VERSION 1.2</span>
                  <span>{name}</span>
                </div>
                <div className="tlp-drawer-item">
                  <LogOut size={15} />
                  <span>Logout</span>
                  <ChevronRight size={13} />
                </div>
              </div>
            </aside>
          </div>
        ) : null}
      </div>
    </div>
    </div>
  );
}
