import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Box, CloudUpload, Image as ImageIcon, LayoutPanelTop, Sparkles, TreePine } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import PageShell from "../../components/layout/PageShell";
import { api } from "../../lib/apiClient";
import { usePermissions } from "../../context/PermissionsContext";
import "react-toastify/dist/ReactToastify.css";

const DEFAULT_PERMISSIONS = { can_view: true, can_add: true, can_edit: true, can_delete: true };
import "../../components/products/ProductCreateWizard.css";
import "./ProductsPage.css";

const MAX_IMAGE_BYTES = 1024 * 1024;

function readSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function formatFileSize(bytes) {
  const size = Number(bytes);
  if (!Number.isFinite(size) || size <= 0) return "";
  const kb = size / 1024;
  if (kb >= 1024) return `${(kb / 1024).toFixed(2)} MB`;
  return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
}

function getTrustId(trust) {
  if (!trust) return "";
  return String(trust.id ?? trust.trust_id ?? trust.trustId ?? "").trim();
}

function ProductCategoryCreatePage() {
  const navigate = useNavigate();
  const { permissions: allPermissions } = usePermissions();
  const permissions = allPermissions?.products || DEFAULT_PERMISSIONS;
  const location = useLocation();
  const returnTo = location.state?.returnTo ?? "/products/category-hierarchy";
  const [selectedTrust, setSelectedTrust] = useState(() => readSelectedTrust());
  const [categories, setCategories] = useState([]);
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState(location.state?.parentId ?? "");
  const [imageFile, setImageFile] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState("");
  const [displayType, setDisplayType] = useState("");
  const [displayOrder, setDisplayOrder] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const redirectTimerRef = useRef(null);

  const trustId = useMemo(() => getTrustId(selectedTrust), [selectedTrust]);

  useEffect(() => {
    const syncTrust = () => setSelectedTrust(readSelectedTrust());
    syncTrust();
    window.addEventListener("storage", syncTrust);
    return () => window.removeEventListener("storage", syncTrust);
  }, []);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!trustId) return;
      try {
        const rows = await api.getCategories(trustId);
        if (!active) return;
        setCategories(rows || []);
      } catch {
        if (!active) return;
        setCategories([]);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [trustId]);

  useEffect(() => {
    if (!imageFile) {
      setImagePreviewUrl("");
      return undefined;
    }

    const url = URL.createObjectURL(imageFile);
    setImagePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  const categoryOptionGroups = useMemo(() => {
    const byId = new Map(categories.map((cat) => [String(cat.id), cat]));
    const buildPath = (cat) => {
      const parts = [cat?.name].filter(Boolean);
      let current = cat;
      let guard = 0;

      while (current?.parent_id && guard < 25) {
        const parent = byId.get(String(current.parent_id));
        if (!parent) break;
        parts.unshift(parent.name);
        current = parent;
        guard += 1;
      }

      return parts.join(" > ");
    };

    const roots = [];
    const children = [];

    categories.forEach((cat) => {
      const option = {
        id: cat.id,
        label: cat.name,
      };

      if (!cat.parent_id) {
        roots.push(option);
      } else {
        children.push({
          ...option,
          label: buildPath(cat),
        });
      }
    });

    return { roots, children };
  }, [categories]);

  const topLevel = categories.filter((cat) => !cat.parent_id);

  const handleCreate = async () => {
    if (!name.trim()) {
      setError("Category name is required.");
      return;
    }

    const isRootCategory = !parentId;
    const resolvedDisplayType = displayType || (isRootCategory ? "both" : "");
    const targetDisplayTypes =
      resolvedDisplayType === "both"
        ? ["slider", "cards"]
        : resolvedDisplayType
          ? [resolvedDisplayType]
          : [];

    const orderToUse = isRootCategory && !displayType ? "1" : displayOrder;

    if (targetDisplayTypes.length > 0 && orderToUse === "") {
      setError("Display order is required when a display type is selected.");
      return;
    }
    if (targetDisplayTypes.length > 0) {
      const orderNumber = Number(orderToUse);
      if (!Number.isFinite(orderNumber) || orderNumber < 0) {
        setError("Display order must be a valid number greater than or equal to 0.");
        return;
      }
    }

    setBusy(true);
    setError("");

    try {
      const result = await api.createCategory({
        name: name.trim(),
        parentId: parentId || null,
        trustId,
        imageFile,
      });
      if (!result?.ok) throw new Error(result?.message || "Failed to create category.");

      let displayWarning = "";
      if (targetDisplayTypes.length > 0) {
        try {
          for (const type of targetDisplayTypes) {
            const displayResult = await api.createAppDisplayItem({
              category_id: result.id,
              display_type: type,
              order: Number(orderToUse),
              display_name: displayName.trim() || name.trim(),
            });
            if (!displayResult?.ok && !displayResult?.item) {
              throw new Error(displayResult?.message || "Display setting failed to save.");
            }
          }
        } catch (displayError) {
          displayWarning =
            displayError.message ||
            "Category created, but display setting failed to save.";
        }
      }
      setName("");
      setParentId("");
      setImageFile(null);
      setImagePreviewUrl("");
      setDisplayType("");
      setDisplayOrder("");
      setDisplayName("");
      const notify = displayWarning ? toast.warn : toast.success;
      notify(displayWarning || "Category created successfully.", {
        position: "top-center",
        autoClose: 3000,
        hideProgressBar: false,
        closeOnClick: true,
        pauseOnHover: true,
        draggable: true,
        theme: "light",
      });

      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }

      redirectTimerRef.current = window.setTimeout(() => {
        navigate(returnTo);
      }, 3000);
    } catch (e) {
      setError(e.message || "Failed to create category.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  return (
    <PageShell
      title="Products"
      hideMobileMenu
      headerContent={
        <div className="module-page-header">
          <button
            type="button"
            className="module-page-back products-back-btn"
            aria-label="Back"
            onClick={() => navigate(returnTo)}
          >
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>
          <div className="module-page-copy">
            <h2>Create Category</h2>
            <p>Add new categories & build your product tree.</p>
          </div>
        </div>
      }
    >
      <section className="category-create-shell">
        <div className="category-create-main">
          <div className="category-create-card-head">
            <div className="category-create-title-badge">
              <TreePine size={22} />
            </div>
            <div>
              <h2>New Category</h2>
              <p>Build your product tree step by step</p>
            </div>
          </div>

          <div className="category-create-flow">
            <span className="category-flow-pill active">Example Flow</span>
            <span className="category-flow-chip">women</span>
            <span className="category-flow-sep">&gt;</span>
            <span className="category-flow-chip">party wear</span>
            <span className="category-flow-sep">&gt;</span>
            <span className="category-flow-chip">dress</span>
            <span className="category-flow-sep">&gt;</span>
            <span className="category-flow-chip">skirt</span>
            <span className="category-flow-sep">&gt;</span>
            <span className="category-flow-chip">mini skirt</span>
          </div>

          <label className="category-create-field">
            <span>
              <Sparkles size={16} /> Category Name *
            </span>
            <input
              className="setu-input"
              placeholder="e.g. mini skirt"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>

          <label className="category-create-field">
            <span>
              <Box size={16} /> Parent Category
            </span>
            <select className="setu-input" value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">Root / Top Level Category</option>
              {categoryOptionGroups.roots.length > 0 ? (
                <optgroup label="Root Categories">
                  {categoryOptionGroups.roots.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {categoryOptionGroups.children.length > 0 ? (
                <optgroup label="Child Categories">
                  {categoryOptionGroups.children.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>
          </label>

          <div className="category-create-display-block" style={{ display: "flex", gap: "12px" }}>
            <label className="category-create-field" style={{ flex: 1 }}>
              <span>
                <LayoutPanelTop size={16} /> App Display
              </span>
              <select className="setu-input" value={displayType} onChange={(e) => setDisplayType(e.target.value)}>
                <option value="">None</option>
                <option value="slider">Slider</option>
                <option value="cards">Cards</option>
                <option value="both">Both</option>
              </select>
            </label>

            <div className="category-create-display-grid">
              <label className="category-create-field">
                <span>Display Order</span>
                <input
                  className="setu-input"
                  type="number"
                  min="0"
                  placeholder={displayType ? "Required" : "Optional"}
                  value={displayOrder}
                  onChange={(e) => setDisplayOrder(e.target.value)}
                  disabled={!displayType}
                />
              </label>

              <label className="category-create-field">
                <span>Display Name</span>
                <input
                  className="setu-input"
                  type="text"
                  placeholder="Optional"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  disabled={!displayType}
                />
              </label>
            </div>
          </div>

          <label className="category-create-field">
            <span>
              <ImageIcon size={16} /> Category Image
            </span>
            <div className="category-upload-zone">
              {imagePreviewUrl ? (
                <div className="category-upload-selected">
                  <div className="category-upload-selected-left">
                    <img className="category-upload-thumb" src={imagePreviewUrl} alt={name || "Selected category"} />
                    <span className="category-upload-file-name">
                      {imageFile?.name || "Selected image"}
                      {imageFile?.size ? ` — ${formatFileSize(imageFile.size)}` : ""}
                    </span>
                  </div>
                  <span className="category-upload-change">Change</span>
                </div>
              ) : (
                <>
                  <CloudUpload size={30} />
                  <strong>Click to upload image</strong>
                  <span>PNG, JPG — max 1MB</span>
                </>
              )}
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  if (file && !file.type.startsWith("image/")) {
                    setError("Only image files are allowed (PNG, JPG). PDF/DOC files cannot be uploaded.");
                    e.target.value = "";
                    setImageFile(null);
                    return;
                  }
                  if (file && file.size > MAX_IMAGE_BYTES) {
                    setError("Image size must be under 1MB.");
                    e.target.value = "";
                    setImageFile(null);
                    return;
                  }
                  setError("");
                  setImageFile(file);
                }}
              />
            </div>
          </label>

          <div className="category-create-actions">
            <button
              type="button"
              className="products-action-btn"
              onClick={handleCreate}
              disabled={busy || !permissions.can_add}
              title={!permissions.can_add ? "You do not have add access for products" : ""}
            >
              <Sparkles size={16} />
              {busy ? "Saving..." : "Add Category"}
            </button>
            <button type="button" className="products-mini-btn" onClick={() => navigate("/products/category-hierarchy")}>
              Reset
            </button>
          </div>
          {error ? <div className="products-error">{error}</div> : null}
        </div>

        <aside className="category-create-sidebar">
          <div className="category-preview-card">
            <div className="category-preview-header">
              <span>LIVE PREVIEW</span>
              <span className="preview-dot" />
            </div>
            <div className="category-preview-body">
              <div className="preview-icon">
                {imagePreviewUrl ? (
                  <img className="category-preview-image" src={imagePreviewUrl} alt={name || "Preview"} />
                ) : (
                  <ImageIcon size={34} />
                )}
              </div>
              <strong>{name || "Category Name"}</strong>
            </div>
          </div>

          <div className="category-stats-card">
            <div className="category-stat-row">
              <strong>{categories.length}</strong>
              <span>Total Categories</span>
            </div>
            <div className="category-stat-row">
              <strong>{topLevel.length}</strong>
              <span>Root Categories</span>
            </div>
            <div className="category-stat-row">
              <strong>{Math.max(categories.length - topLevel.length, 0)}</strong>
              <span>Sub-Categories</span>
            </div>
          </div>

          <button type="button" className="category-hierarchy-link" onClick={() => navigate("/products/category-hierarchy")}>
            <TreePine size={18} />
            View Full Hierarchy
          </button>
        </aside>
      </section>
      <ToastContainer />
    </PageShell>
  );
}

export default ProductCategoryCreatePage;
