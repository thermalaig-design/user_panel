import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChevronRight, Image as ImageIcon, Menu, Package, Pencil, Plus, Smartphone, Tag, Trash2, X } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import PageShell from "../../components/layout/PageShell";
import CategoryPhotoCropModal from "../../components/products/CategoryPhotoCropModal";
import { api } from "../../lib/apiClient";
import { getCachedSnapshot, setCachedSnapshot, invalidateSnapshotCache } from "../../lib/catalogSnapshotCache";
import { usePermissions } from "../../context/PermissionsContext";
import { goBack } from "../../utils/navigation";
import { getLoaderColor, readableTextOn } from "../../utils/loaderTheme";
import "./ProductsPage.css";

const DEFAULT_PERMISSIONS = { can_view: true, can_add: true, can_edit: true, can_delete: true };
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ATTRIBUTE_TYPES = [
  { value: "display", label: "Display" },
  { value: "select", label: "Select" },
  { value: "multiselect", label: "Multiselect" }
];
const DISPLAY_TYPES = [
  { value: "slider", label: "Slider", hint: "Round shortcuts at the top of the shop" },
  { value: "cards", label: "Cards", hint: "A product row on the shop page" }
];

function getTrustId() {
  try {
    const trust = JSON.parse(localStorage.getItem("selectedTrust") || "null");
    return String(trust?.id ?? trust?.trust_id ?? trust?.trustId ?? "").trim();
  } catch {
    return "";
  }
}

function formatSizeKb(kb) {
  const size = Number(kb);
  if (!Number.isFinite(size) || size <= 0) return "";
  if (size >= 1024) return `${(size / 1024).toFixed(2)} MB`;
  return `${size.toFixed(size >= 100 ? 0 : 1)} KB`;
}

function SheetModal({ title, subtitle, onClose, themeStyle, children }) {
  return (
    <div className="products-modal-overlay" onClick={onClose}>
      <div className="products-modal sd3-modal cd2-sheet" style={themeStyle} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="sd3-head">
          <div className="sd3-head-copy">
            <div className="sd3-title-row">
              <h3>{title}</h3>
            </div>
            {subtitle ? <p className="sd3-path">{subtitle}</p> : null}
          </div>
          <button type="button" className="sd3-close" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function CategoryDetailPage() {
  const navigate = useNavigate();
  const { categoryId } = useParams();
  const { permissions: allPermissions } = usePermissions();
  const permissions = allPermissions?.products || DEFAULT_PERMISSIONS;
  const trustId = useMemo(() => getTrustId(), []);
  const themeColor = getLoaderColor();
  const themeStyle = themeColor ? { "--ta": themeColor, "--ta-text": readableTextOn(themeColor) } : undefined;

  const [snapshot, setSnapshot] = useState(() => {
    const cached = trustId ? getCachedSnapshot(trustId) : null;
    return { categories: cached?.categories || [], attributes: cached?.attributes || [], products: cached?.products || [] };
  });
  const [displayOrders, setDisplayOrders] = useState([]);
  const [loading, setLoading] = useState(() => !(trustId && getCachedSnapshot(trustId)));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [cropFile, setCropFile] = useState(null);
  const [attrName, setAttrName] = useState("");
  const [attrType, setAttrType] = useState("display");
  const [orderDrafts, setOrderDrafts] = useState({ slider: "1", cards: "1" });

  const category = useMemo(
    () => snapshot.categories.find((cat) => String(cat.id) === String(categoryId)) || null,
    [snapshot.categories, categoryId]
  );
  const parent = useMemo(
    () => (category?.parent_id ? snapshot.categories.find((cat) => String(cat.id) === String(category.parent_id)) || null : null),
    [snapshot.categories, category]
  );
  const attributes = useMemo(
    () => snapshot.attributes.filter((attr) => String(attr.category_id) === String(categoryId) && attr.status !== "inactive"),
    [snapshot.attributes, categoryId]
  );
  const products = useMemo(
    () => snapshot.products.filter((product) => String(product.categoryId) === String(categoryId)),
    [snapshot.products, categoryId]
  );
  const entries = useMemo(
    () => displayOrders.filter((row) => String(row.category_id) === String(categoryId)),
    [displayOrders, categoryId]
  );
  const isActive = String(category?.status || "active").toLowerCase() === "active";

  const reload = async () => {
    if (!trustId) return;
    invalidateSnapshotCache(trustId);
    const data = await api.getCatalogSnapshot(trustId);
    setCachedSnapshot(trustId, data);
    setSnapshot({ categories: data?.categories || [], attributes: data?.attributes || [], products: data?.products || [] });
  };

  useEffect(() => {
    if (!trustId) {
      setLoading(false);
      setError("No app selected.");
      return undefined;
    }
    let active = true;
    (async () => {
      try {
        const cached = getCachedSnapshot(trustId);
        const [catalog, rows] = await Promise.all([
          cached ? Promise.resolve(cached) : api.getCatalogSnapshot(trustId),
          api.getAppDisplayOrder(trustId)
        ]);
        if (!active) return;
        if (!cached) setCachedSnapshot(trustId, catalog);
        setSnapshot({ categories: catalog?.categories || [], attributes: catalog?.attributes || [], products: catalog?.products || [] });
        setDisplayOrders(rows || []);
        setError("");
      } catch (e) {
        if (active) setError(e.message || "Unable to load this category.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [trustId]);

  const run = async (task, failMessage) => {
    setBusy(true);
    try {
      await task();
      return true;
    } catch (e) {
      toast.error(e?.message || failMessage, { autoClose: 3000 });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = () =>
    run(async () => {
      const result = await api.updateCategoryStatus(category.id, isActive ? "inactive" : "active");
      if (!result?.ok) throw new Error(result?.message || "Failed to update category status.");
      await reload();
    }, "Failed to update category status.");

  const openNameSheet = () => {
    setNameDraft(category?.name || "");
    setSheet("name");
  };

  const handleSaveName = async () => {
    const next = nameDraft.trim();
    if (!next) {
      toast.error("Category name is required.", { autoClose: 3000 });
      return;
    }
    if (next === String(category.name || "").trim()) {
      setSheet("");
      return;
    }
    const duplicate = snapshot.categories.some(
      (cat) =>
        String(cat.id) !== String(category.id) &&
        String(cat.parent_id ?? "") === String(category.parent_id ?? "") &&
        String(cat.name || "").trim().toLowerCase() === next.toLowerCase()
    );
    if (duplicate) {
      toast.error("This category already exists under the same parent.", { autoClose: 3000 });
      return;
    }
    const ok = await run(async () => {
      const result = await api.updateCategory(category.id, { name: next, parentId: category.parent_id ?? "" });
      if (!result?.ok) throw new Error(result?.message || "Failed to rename category.");
      await reload();
    }, "Failed to rename category.");
    if (ok) {
      toast.success("Category renamed.", { autoClose: 2500 });
      setSheet("");
    }
  };

  const handlePickImage = (event) => {
    const file = event.target.files?.[0] || null;
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Only image files are allowed.", { autoClose: 3000 });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error("Image is too large. Maximum allowed size is 5 MB.", { autoClose: 3000 });
      return;
    }
    setCropFile(file);
  };

  const handleUploadImage = async (file) => {
    setCropFile(null);
    const ok = await run(async () => {
      const result = await api.updateCategoryImage(category.id, file);
      if (!result?.ok) throw new Error(result?.message || "Failed to upload category image.");
      await reload();
    }, "Failed to upload category image.");
    if (ok) toast.success("Category image saved.", { autoClose: 2500 });
  };

  const handleRemoveImage = async () => {
    const ok = await run(async () => {
      const result = await api.removeCategoryImage(category.id);
      if (!result?.ok) throw new Error(result?.message || "Failed to remove image.");
      await reload();
    }, "Failed to remove image.");
    if (ok) toast.success("Category image removed.", { autoClose: 2500 });
  };

  const openDisplaySheet = () => {
    const next = { slider: "1", cards: "1" };
    for (const row of entries) {
      const type = String(row.display_type).toLowerCase();
      if (type in next) next[type] = String(row.order ?? "1");
    }
    setOrderDrafts(next);
    setSheet("display");
  };

  const handleSaveOrder = async (type) => {
    const existing = entries.find((row) => String(row.display_type).toLowerCase() === type);
    const value = orderDrafts[type];
    if (!existing) return;
    if (value === "" || Number(value) < 0 || !Number.isFinite(Number(value))) {
      toast.error("Display order must be 0 or more.", { autoClose: 3000 });
      return;
    }
    const ok = await run(async () => {
      const result = await api.updateAppDisplayItem(existing.id, {
        order: value,
        display_name: existing.display_name ?? category.name
      });
      const updated = result?.item;
      if (updated) {
        setDisplayOrders((prev) => prev.map((row) => (String(row.id) === String(updated.id) ? updated : row)));
      } else {
        setDisplayOrders((prev) => prev.map((row) => (String(row.id) === String(existing.id) ? { ...row, order: value } : row)));
      }
    }, "Failed to update the display order.");
    if (ok) toast.success("Display order updated.", { autoClose: 2500 });
  };

  const handleToggleDisplay = async (type) => {
    const existing = entries.find((row) => String(row.display_type).toLowerCase() === type);
    if (existing) {
      await run(async () => {
        await api.deleteAppDisplayItem(existing.id);
        setDisplayOrders((prev) => prev.filter((row) => String(row.id) !== String(existing.id)));
      }, "Failed to remove from the shop page.");
      return;
    }
    if (!isActive) {
      toast.error("Activate the category first, then add it to the shop page.", { autoClose: 3000 });
      return;
    }
    await run(async () => {
      const result = await api.createAppDisplayItem({
        category_id: category.id,
        display_type: type,
        order: String(orderDrafts[type] === "" || orderDrafts[type] == null ? "1" : orderDrafts[type]),
        display_name: category.name
      });
      const created = result?.item;
      if (!created && !result?.ok) throw new Error(result?.message || "Failed to add to the shop page.");
      if (created) setDisplayOrders((prev) => [...prev, created]);
    }, "Failed to add to the shop page.");
  };

  const handleAddAttribute = async () => {
    const name = attrName.trim();
    if (!name) return;
    const ok = await run(async () => {
      const result = await api.createAttribute(category.id, name, attrType);
      if (!result?.ok) throw new Error(result?.message || "Failed to add attribute.");
      await reload();
    }, "Failed to add attribute.");
    if (ok) {
      setAttrName("");
      setAttrType("display");
    }
  };

  const handleDeleteAttribute = async (attr) => {
    if (!window.confirm(`Remove "${attr.attribute_name}"?`)) return;
    await run(async () => {
      const result = await api.deleteAttribute(attr.id);
      if (!result?.ok) throw new Error(result?.message || "Failed to remove attribute.");
      await reload();
    }, "Failed to remove attribute.");
  };

  const goToAddProduct = () =>
    navigate("/products/create", {
      state: { initialCategoryId: category.id, returnTo: `/products/category/${category.id}`, productMode: "product" }
    });

  const openProduct = (product) =>
    navigate("/products/create", {
      state: { editProductId: product.id, returnTo: `/products/category/${category.id}` }
    });

  const kindLine = parent ? `In ${parent.name}` : "Main category";
  const imageLine = category?.image_url
    ? `${category.name} · ${formatSizeKb(category.imageSizeKb) ? `${formatSizeKb(category.imageSizeKb)} image` : "Image added"}`
    : `${category?.name || ""} · No image yet`;
  const displayLine = entries.length
    ? `On the shop page · ${entries
        .map((row) => (String(row.display_type).toLowerCase() === "slider" ? "Slider" : "Cards"))
        .join(", ")}`
    : "Not on the shop page yet";
  const attributeLine = attributes.length
    ? attributes.map((attr) => attr.attribute_name).join(", ")
    : "None yet · e.g. Size, Colour";

  const rows = [
    { key: "name", title: "Name & image", subtitle: imageLine, icon: Pencil, tone: "orange", onClick: openNameSheet },
    { key: "display", title: "Show in app", subtitle: displayLine, icon: Smartphone, tone: "green", accent: entries.length === 0, onClick: openDisplaySheet },
    { key: "attributes", title: "Attributes", subtitle: attributeLine, icon: Tag, tone: "purple", onClick: () => setSheet("attributes") },
    { key: "products", title: "Products", subtitle: `${products.length} product${products.length === 1 ? "" : "s"}`, icon: Package, tone: "teal", badge: products.length, onClick: () => setSheet("products") }
  ];

  return (
    <PageShell
      title="Products"
      hideMobileMenu
      headerContent={({ openMobileSidebar }) => (
        <div className="module-page-header">
          <button
            type="button"
            className="module-page-back products-back-btn"
            aria-label="Back to categories"
            onClick={() => goBack(navigate, "/products/category-hierarchy")}
          >
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>
          <div className="module-page-copy">
            <span className="cd2-crumb">Products · Categories</span>
            <h2>{category?.name || "Category"}</h2>
            <p className="cd2-header-sub">Manage this category</p>
          </div>
          <button
            type="button"
            className="cd2-header-add" style={themeStyle}
            onClick={goToAddProduct}
            disabled={!permissions.can_add}
            title={!permissions.can_add ? "You do not have add access for products" : ""}
          >
            <Plus size={16} />
            Add product
          </button>
          <button type="button" className="module-page-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="cd2" style={themeStyle}>
        <ToastContainer position="top-center" />

        {loading ? <div className="products-loading-card" style={getLoaderColor() ? { "--loader-color": getLoaderColor() } : undefined}><span>Loading category...</span></div> : null}
        {!loading && error ? <div className="products-error">{error}</div> : null}
        {!loading && !error && !category ? <div className="products-empty">This category no longer exists.</div> : null}

        {!loading && !error && category ? (
          <>
            <article className="cd2-card cd2-summary">
              <div
                className={category.image_url ? "cd2-tile" : "cd2-tile empty"}
                onClick={() => {
                  if (window.matchMedia("(min-width: 901px)").matches) openNameSheet();
                }}
              >
                {category.image_url ? <img src={category.image_url} alt="" /> : <ImageIcon size={32} />}
                {category.image_url ? null : <span className="cd2-tile-label">Add image</span>}
              </div>
              <h2>{category.name}</h2>
              <p>
                {kindLine} · {products.length} product{products.length === 1 ? "" : "s"}
              </p>
              <div className={isActive ? "cd2-status on" : "cd2-status"}>
                <span className="cd2-dot" aria-hidden="true" />
                <div>
                  <strong>{isActive ? "Active" : "Hidden"}</strong>
                  <span>{isActive ? "Members can see this category" : "Members can't see this category"}</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isActive}
                  aria-label="Category status"
                  className={isActive ? "sd3-switch on" : "sd3-switch"}
                  disabled={busy || !permissions.can_edit}
                  title={!permissions.can_edit ? "You do not have edit access for products" : ""}
                  onClick={handleToggleActive}
                >
                  <span />
                </button>
              </div>
            </article>

            <div className="cd2-main">
            <h3 className="cd2-manage-title">Manage this category</h3>
            <article className="cd2-card cd2-rows">
              {rows.map(({ key, title, subtitle, icon: Icon, tone, accent, badge, onClick }) => (
                <button key={key} type="button" className="cd2-row" onClick={onClick}>
                  <span className={`cd2-row-icon tone-${tone}`}>
                    <Icon size={18} />
                  </span>
                  <span className="cd2-row-copy">
                    <strong>{title}</strong>
                    <span className={accent ? "accent" : ""}>{subtitle}</span>
                  </span>
                  {badge ? <span className="cd2-row-badge">{badge}</span> : null}
                  <ChevronRight size={18} className="cd2-chevron" />
                </button>
              ))}
            </article>
            </div>

            <div className="cd2-add-bar">
              <button
                type="button"
                className="cd2-add"
                onClick={goToAddProduct}
                disabled={!permissions.can_add}
                title={!permissions.can_add ? "You do not have add access for products" : ""}
              >
                <Plus size={16} />
                Add product
              </button>
            </div>
          </>
        ) : null}
      </section>

      {category && sheet === "name" ? (
        <SheetModal title="Name & image" subtitle={kindLine} onClose={() => !busy && setSheet("")} themeStyle={themeStyle}>
          <label className="cd2-field">
            <span>Name</span>
            <input
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              disabled={busy || !permissions.can_edit}
              onKeyDown={(e) => e.key === "Enter" && handleSaveName()}
            />
          </label>
          <div className="cd2-field">
            <span>Image</span>
            <div className="cd2-image-line">
              <span className="cd2-image-thumb">
                {category.image_url ? <img src={category.image_url} alt="" /> : <ImageIcon size={20} />}
              </span>
              <label className="cd2-file-btn">
                {category.image_url ? "Change image" : "Add image"}
                <input type="file" accept="image/*" onChange={handlePickImage} disabled={busy || !permissions.can_edit} />
              </label>
              {category.image_url ? (
                <button type="button" className="cd2-link-danger" onClick={handleRemoveImage} disabled={busy || !permissions.can_edit}>
                  Remove
                </button>
              ) : null}
            </div>
          </div>
          <div className="sd3-edit-buttons">
            <button type="button" className="sd3-btn" onClick={() => setSheet("")} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="sd3-btn primary" onClick={handleSaveName} disabled={busy || !permissions.can_edit}>
              {busy ? "Saving..." : "Save"}
            </button>
          </div>
        </SheetModal>
      ) : null}

      {category && sheet === "display" ? (
        <SheetModal title="Show in app" subtitle="Where this category appears on the shop page" onClose={() => setSheet("")} themeStyle={themeStyle}>
          {!isActive ? <p className="cd2-note">This category is hidden. Activate it to add it to the shop page.</p> : null}
          {DISPLAY_TYPES.map((type) => {
            const entry = entries.find((row) => String(row.display_type).toLowerCase() === type.value);
            const on = Boolean(entry);
            const draft = orderDrafts[type.value] ?? "1";
            const changed = on && String(entry.order ?? "") !== String(draft);
            return (
              <div key={type.value} className={on ? "cd2-display on" : "cd2-display"}>
                <div className="cd2-display-top">
                  <div>
                    <strong>{type.label}</strong>
                    <span>{type.hint}</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label={`Show in ${type.label}`}
                    className={on ? "sd3-switch on" : "sd3-switch"}
                    disabled={busy || !permissions.can_edit}
                    onClick={() => handleToggleDisplay(type.value)}
                  >
                    <span />
                  </button>
                </div>
                <div className="cd2-order">
                  <label>
                    <span>Display order</span>
                    <input
                      type="number"
                      min="0"
                      value={draft}
                      onChange={(e) => setOrderDrafts((prev) => ({ ...prev, [type.value]: e.target.value }))}
                      onKeyDown={(e) => e.key === "Enter" && changed && handleSaveOrder(type.value)}
                      disabled={busy || !permissions.can_edit}
                    />
                  </label>
                  {changed ? (
                    <button type="button" className="sd3-btn primary" onClick={() => handleSaveOrder(type.value)} disabled={busy}>
                      Save
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </SheetModal>
      ) : null}

      {category && sheet === "attributes" ? (
        <SheetModal title="Attributes" subtitle="Options shoppers pick, like Size or Colour" onClose={() => setSheet("")} themeStyle={themeStyle}>
          {attributes.length === 0 ? <p className="cd2-note">No attributes yet.</p> : null}
          <div className="cd2-attr-list">
            {attributes.map((attr) => (
              <div key={attr.id} className="cd2-attr">
                <div>
                  <strong>{attr.attribute_name}</strong>
                  <span>{ATTRIBUTE_TYPES.find((type) => type.value === attr.attribute_type)?.label || "Display"}</span>
                </div>
                <button
                  type="button"
                  className="cd2-attr-remove"
                  aria-label={`Remove ${attr.attribute_name}`}
                  onClick={() => handleDeleteAttribute(attr)}
                  disabled={busy || !permissions.can_delete}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
          <div className="cd2-attr-add">
            <input
              type="text"
              placeholder="e.g. Size"
              value={attrName}
              onChange={(e) => setAttrName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAddAttribute()}
              disabled={busy || !permissions.can_add}
            />
            <select value={attrType} onChange={(e) => setAttrType(e.target.value)} disabled={busy || !permissions.can_add}>
              {ATTRIBUTE_TYPES.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
            <button type="button" className="sd3-btn primary" onClick={handleAddAttribute} disabled={busy || !attrName.trim() || !permissions.can_add}>
              Add
            </button>
          </div>
        </SheetModal>
      ) : null}

      {category && sheet === "products" ? (
        <SheetModal title="Products" subtitle={`In ${category.name}`} onClose={() => setSheet("")} themeStyle={themeStyle}>
          {products.length === 0 ? <p className="cd2-note">No products in this category yet.</p> : null}
          <div className="cd2-attr-list">
            {products.map((product) => (
              <button key={product.id} type="button" className="cd2-product" onClick={() => openProduct(product)}>
                <span className="cd2-image-thumb">
                  {product.imageUrl ? <img src={product.imageUrl} alt="" /> : <Package size={18} />}
                </span>
                <strong>{product.name}</strong>
                <ChevronRight size={16} className="cd2-chevron" />
              </button>
            ))}
          </div>
          <button type="button" className="sd3-btn primary" onClick={goToAddProduct} disabled={!permissions.can_add}>
            Add product
          </button>
        </SheetModal>
      ) : null}

      {cropFile ? (
        <CategoryPhotoCropModal
          file={cropFile}
          categoryName={category?.name || ""}
          onConfirm={handleUploadImage}
          onCancel={() => setCropFile(null)}
          onError={(message) => toast.error(message, { autoClose: 3000 })}
        />
      ) : null}
    </PageShell>
  );
}

export default CategoryDetailPage;
