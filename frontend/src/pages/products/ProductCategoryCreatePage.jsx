import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronDown, ChevronRight, Image as ImageIcon, Menu } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import PageShell from "../../components/layout/PageShell";
import CategoryPhotoCropModal from "../../components/products/CategoryPhotoCropModal";
import { api } from "../../lib/apiClient";
import { invalidateSnapshotCache } from "../../lib/catalogSnapshotCache";
import { usePermissions } from "../../context/PermissionsContext";
import "react-toastify/dist/ReactToastify.css";

const DEFAULT_PERMISSIONS = { can_view: true, can_add: true, can_edit: true, can_delete: true };
import "../../components/products/ProductCreateWizard.css";
import "./ProductsPage.css";
import { goBack } from "../../utils/navigation";
import { getLoaderColor, readableTextOn } from "../../utils/loaderTheme";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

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
  // Set by App Display's "Add Category": skip the auto display items (the user
  // assigns them in its Add modal) and hand the new category back on return.
  const returnAddModal = location.state?.reopenAddModal ?? null;
  const [selectedTrust, setSelectedTrust] = useState(() => readSelectedTrust());
  const [categories, setCategories] = useState([]);
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState(location.state?.parentId ?? "");
  const [placement, setPlacement] = useState(() => (location.state?.parentId ? "inside" : "root"));
  const [imageFile, setImageFile] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const redirectTimerRef = useRef(null);
  const [cropFile, setCropFile] = useState(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [parentOpen, setParentOpen] = useState(false);
  const parentPickerRef = useRef(null);

  const trustId = useMemo(() => getTrustId(selectedTrust), [selectedTrust]);

  const notifyError = (message) => {
    setError(message);
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 640px)").matches) {
      toast.error(message, {
        position: "top-center",
        autoClose: 3000,
        hideProgressBar: false,
        closeOnClick: true,
        pauseOnHover: true,
        draggable: true,
        theme: "light",
      });
    }
  };

  const confirmCategoryCrop = (croppedFile) => {
    setError("");
    setImageFile(croppedFile);
    setCropFile(null);
  };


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

  useEffect(() => {
    if (!parentOpen) return undefined;
    const onDown = (event) => {
      if (parentPickerRef.current && !parentPickerRef.current.contains(event.target)) setParentOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [parentOpen]);

  const topLevel = categories.filter((cat) => !cat.parent_id);

  const parentOptions = useMemo(
    () => [...categoryOptionGroups.roots, ...categoryOptionGroups.children].sort((a, b) => a.label.localeCompare(b.label)),
    [categoryOptionGroups]
  );

  // "Shop > Parent > Child" trail shown under the form, built from the chosen parent.
  const parentPath = useMemo(() => {
    if (placement !== "inside" || !parentId) return [];
    const match = parentOptions.find((cat) => String(cat.id) === String(parentId));
    return match ? match.label.split(" > ") : [];
  }, [placement, parentId, parentOptions]);

  // Anything the user typed or picked (a pre-filled parent from navigation does not count).
  const hasUnsavedInput = Boolean(name.trim() || imageFile);

  const themeColor = getLoaderColor();
  const themeStyle = themeColor ? { "--cc-accent": themeColor, "--cc-accent-text": readableTextOn(themeColor) } : undefined;

  const handleCreate = async () => {
    if (!name.trim()) {
      notifyError("Category name is required.");
      return;
    }

    if (placement === "inside" && !parentId) {
      notifyError("Choose a parent category, or switch to Main category.");
      return;
    }

    const isRootCategory = !parentId;
    const targetDisplayTypes = isRootCategory && !returnAddModal ? ["slider", "cards"] : [];
    const orderToUse = "1";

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
      invalidateSnapshotCache(trustId);

      let displayWarning = "";
      if (targetDisplayTypes.length > 0) {
        try {
          for (const type of targetDisplayTypes) {
            const displayResult = await api.createAppDisplayItem({
              category_id: result.id,
              display_type: type,
              order: Number(orderToUse),
              display_name: name.trim(),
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
      setPlacement("root");
      setImageFile(null);
      setImagePreviewUrl("");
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

      redirectTimerRef.current = window.setTimeout(
        () => {
          navigate(returnTo, returnAddModal ? { state: { reopenAddModal: returnAddModal, createdCategoryId: result.id } } : undefined);
        },
        returnAddModal ? 1200 : 3000,
      );
    } catch (e) {
      notifyError(e.message || "Failed to create category.");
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
      headerContent={({ openMobileSidebar }) => (
        <div className="module-page-header">
          <button
            type="button"
            className="module-page-back products-back-btn"
            aria-label="Back"
            onClick={() => goBack(navigate, returnTo)}
          >
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>
          <div className="module-page-copy">
            <h2>Create Category</h2>
            <p>Add new categories & build your product tree.</p>
          </div>
          <button type="button" className="module-page-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="cc2" style={themeStyle}>
        <div className="cc2-card">
          <div className="cc2-image-row">
            <label className={imagePreviewUrl ? "cc2-upload has-image" : "cc2-upload"}>
              {imagePreviewUrl ? (
                <img src={imagePreviewUrl} alt={name || "Selected category"} />
              ) : (
                <>
                  <ImageIcon size={24} />
                  <span>Add image</span>
                </>
              )}
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  if (file && !file.type.startsWith("image/")) {
                    notifyError("Only image files are allowed (PNG, JPG). PDF/DOC files cannot be uploaded.");
                    e.target.value = "";
                    setImageFile(null);
                    return;
                  }
                  if (file && file.size > MAX_IMAGE_BYTES) {
                    notifyError("Image size must be under 5MB.");
                    e.target.value = "";
                    setImageFile(null);
                    return;
                  }
                  setError("");
                  if (file) {
                    setCropFile(file);
                  }
                  e.target.value = "";
                }}
              />
            </label>
            <div className="cc2-image-copy">
              <strong>Category image</strong>
              <p>Shown in the shop slider. Square images look best.</p>
              <span className="cc2-chip">
                PNG or JPG · max 5 MB
                {imageFile?.size ? ` · ${formatFileSize(imageFile.size)}` : ""}
              </span>
              {imageFile ? (
                <button
                  type="button"
                  className="cc2-remove-image"
                  onClick={() => {
                    setImageFile(null);
                    setImagePreviewUrl("");
                  }}
                >
                  Remove image
                </button>
              ) : null}
            </div>
          </div>

          <label className="cc2-field">
            <span>
              Name <em>*</em>
            </span>
            <input
              className="cc2-input"
              placeholder="e.g. Mini skirts"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>

          <div className="cc2-field">
            <span>Where should it go?</span>
            <div className="cc2-segment" role="radiogroup" aria-label="Where should it go?">
              <button
                type="button"
                role="radio"
                aria-checked={placement === "root"}
                className={placement === "root" ? "active" : ""}
                onClick={() => {
                  setPlacement("root");
                  setParentId("");
                }}
              >
                Main category
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={placement === "inside"}
                className={placement === "inside" ? "active" : ""}
                onClick={() => setPlacement("inside")}
              >
                Inside another
              </button>
            </div>
          </div>

          {placement === "inside" ? (
            <div className="cc2-field" ref={parentPickerRef}>
              <span className="cc2-small">Parent category</span>
              <div className="cc2-picker">
                <button
                  type="button"
                  className={parentOpen ? "cc2-input cc2-picker-trigger open" : "cc2-input cc2-picker-trigger"}
                  aria-haspopup="listbox"
                  aria-expanded={parentOpen}
                  onClick={() => setParentOpen((open) => !open)}
                >
                  <span className={parentId ? "" : "cc2-placeholder"}>
                    {parentId ? parentPath.join(" › ") : "Select a category"}
                  </span>
                  <ChevronDown size={18} aria-hidden="true" />
                </button>
                {parentOpen ? (
                  <ul className="cc2-picker-list" role="listbox">
                    {parentOptions.length === 0 ? <li className="cc2-picker-empty">No categories yet</li> : null}
                    {parentOptions.map((cat) => {
                      const parts = cat.label.split(" > ");
                      const own = parts[parts.length - 1];
                      const trail = parts.slice(0, -1).join(" › ");
                      const selected = String(cat.id) === String(parentId);
                      return (
                        <li key={cat.id} role="option" aria-selected={selected}>
                          <button
                            type="button"
                            className={selected ? "cc2-picker-option selected" : "cc2-picker-option"}
                            style={{ paddingLeft: `${12 + (parts.length - 1) * 16}px` }}
                            onClick={() => {
                              setParentId(cat.id);
                              setParentOpen(false);
                            }}
                          >
                            <span className={parts.length > 1 ? "cc2-picker-mark branch" : "cc2-picker-mark bullet"} aria-hidden="true" />
                            <span className="cc2-picker-name">{own}</span>
                            {trail ? <span className="cc2-picker-trail">in {trail}</span> : null}
                            {selected ? <Check size={16} aria-hidden="true" /> : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="cc2-find">
            <span>Members will find it here</span>
            <div className="cc2-crumbs">
              {parentPath.map((part, index) => (
                <span key={`${part}-${index}`} className="cc2-crumb-part">
                  {part}
                  <ChevronRight size={14} aria-hidden="true" />
                </span>
              ))}
              <b className="cc2-new-pill">{name.trim() || "New category"}</b>
            </div>
          </div>

          {error ? <div className="products-error">{error}</div> : null}

          <div className="cc2-actions">
            <button
              type="button"
              className="cc2-btn"
              onClick={() => (hasUnsavedInput ? setConfirmDiscard(true) : goBack(navigate, returnTo))}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="button"
              className="cc2-btn primary"
              onClick={handleCreate}
              disabled={busy || !permissions.can_add}
              title={!permissions.can_add ? "You do not have add access for products" : ""}
            >
              {busy ? "Saving..." : "Save category"}
            </button>
          </div>
        </div>
      </section>

      {confirmDiscard ? (
        <div className="crop-confirm-overlay" role="presentation" onClick={() => setConfirmDiscard(false)}>
          <div
            className="crop-confirm"
            style={themeStyle ? { "--ta": themeStyle["--cc-accent"], "--ta-text": themeStyle["--cc-accent-text"] } : undefined}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="discard-category-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 id="discard-category-title">Discard this category?</h4>
            <p>What you entered won't be saved.</p>
            <div className="crop-confirm-actions">
              <button type="button" className="crop-confirm-btn" onClick={() => setConfirmDiscard(false)}>
                Keep editing
              </button>
              <button
                type="button"
                className="crop-confirm-btn danger"
                onClick={() => {
                  setConfirmDiscard(false);
                  goBack(navigate, returnTo);
                }}
              >
                Yes, discard
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {cropFile ? (
        <CategoryPhotoCropModal
          file={cropFile}
          onConfirm={confirmCategoryCrop}
          onCancel={() => setCropFile(null)}
          onError={notifyError}
        />
      ) : null}

      <ToastContainer />
    </PageShell>
  );
}

export default ProductCategoryCreatePage;
