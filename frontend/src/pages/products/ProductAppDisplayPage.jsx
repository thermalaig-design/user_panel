import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Plus, ScreenShare, Trash2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import PageShell from "../../components/layout/PageShell";
import { api } from "../../lib/apiClient";
import "./ProductsPage.css";

function readSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function getTrustId(trust) {
  if (!trust) return "";
  return String(trust.id ?? trust.trust_id ?? trust.trustId ?? "").trim();
}

function getCategoryPath(categories, categoryId) {
  const byId = new Map((categories || []).map((cat) => [String(cat.id), cat]));
  const cache = new Map();

  const build = (id, visited = new Set()) => {
    const key = String(id);
    if (cache.has(key)) return cache.get(key);
    const node = byId.get(key);
    if (!node) return "";
    if (visited.has(key)) return node.name || "";
    visited.add(key);
    const parentPath = node.parent_id ? build(node.parent_id, visited) : "";
    const path = parentPath ? `${parentPath} > ${node.name}` : node.name;
    cache.set(key, path);
    return path;
  };

  return build(categoryId);
}

function ProductAppDisplayPage() {
  const navigate = useNavigate();
  const [selectedTrust, setSelectedTrust] = useState(() => readSelectedTrust());
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeDisplayType, setActiveDisplayType] = useState("slider");
  const [busyId, setBusyId] = useState("");
  const [editingRowId, setEditingRowId] = useState("");
  const [newRow, setNewRow] = useState({
    category_id: "",
    order: "",
    display_name: "",
  });
  const [draftOrders, setDraftOrders] = useState({});
  const [draftNames, setDraftNames] = useState({});
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteToastId, setDeleteToastId] = useState("");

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
      if (!trustId) {
        if (active) {
          setLoading(false);
          setError("No trust selected.");
        }
        return;
      }

      setLoading(true);
      try {
        const [displayRows, categoryRows] = await Promise.all([api.getAppDisplayOrder(trustId), api.getCategories(trustId)]);
        if (!active) return;
        setItems(displayRows || []);
        setCategories(categoryRows || []);
        setError("");
      } catch (e) {
        if (!active) return;
        setError(e.message || "Failed to load app display order.");
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [trustId]);

  const categoryOptions = useMemo(
    () =>
      (categories || [])
        // Slider picker offers only root categories (no parent); Cards picker
        // offers only subcategories (has a parent).
        .filter((cat) => (activeDisplayType === "slider" ? cat.parent_id == null : cat.parent_id != null))
        .map((cat) => ({
          id: cat.id,
          label: getCategoryPath(categories, cat.id) || cat.name,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [categories, activeDisplayType],
  );

  const filteredItems = useMemo(
    () =>
      (items || [])
        .filter((item) => String(item.display_type).toLowerCase() === activeDisplayType)
        .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0)),
    [items, activeDisplayType],
  );

  useEffect(() => {
    setNewRow({ category_id: "", order: "", display_name: "" });
    setDraftOrders({});
    setDraftNames({});
  }, [activeDisplayType]);

  useEffect(() => {
    const nextDrafts = {};
    const nextNames = {};
    for (const item of filteredItems) {
      nextDrafts[item.id] = String(item.order ?? "");
      nextNames[item.id] = item.display_name || "";
    }
    setDraftOrders(nextDrafts);
    setDraftNames(nextNames);
  }, [filteredItems]);

  const handleAdd = async () => {
    if (!newRow.category_id || newRow.order === "") {
      setError("Category and order are required.");
      return;
    }

    setBusyId("new");
    setError("");
    try {
      const result = await api.createAppDisplayItem({
        category_id: newRow.category_id,
        display_type: activeDisplayType,
        order: newRow.order,
        display_name: newRow.display_name,
      });
      const created = result?.item;
      if (created) {
        setItems((prev) => [...prev, created]);
      }
      setNewRow({ category_id: "", order: "", display_name: "" });
    } catch (e) {
      setError(e.message || "Failed to save app display row.");
    } finally {
      setBusyId("");
    }
  };

  const handleUpdate = async (item) => {
    const nextOrder = draftOrders[item.id];
    if (nextOrder === "" || nextOrder == null) {
      setError("Order is required.");
      return;
    }

    setBusyId(String(item.id));
    setError("");
    try {
      const result = await api.updateAppDisplayItem(item.id, {
        order: nextOrder,
        display_name: draftNames[item.id] ?? "",
      });
      const updated = result?.item;
      if (updated) {
        setItems((prev) => prev.map((row) => (String(row.id) === String(item.id) ? updated : row)));
      }
      setEditingRowId("");
      toast.success("Update successfully.", { autoClose: 3000 });
    } catch (e) {
      setError(e.message || "Failed to update row.");
    } finally {
      setBusyId("");
    }
  };

  const handleDelete = async (item) => {
    setDeleteTarget(item);
    if (deleteToastId) {
      toast.dismiss(deleteToastId);
    }
    const id = toast(
      ({ closeToast }) => (
        <div className="products-confirm-toast">
          <strong>Remove from app display?</strong>
          <p>This category won't show in the app anymore.</p>
          <div className="products-confirm-toast-actions">
            <button
              type="button"
              className="products-mini-btn danger"
              onClick={async () => {
                closeToast?.();
                setBusyId(String(item.id));
                setError("");
                try {
                  await api.deleteAppDisplayItem(item.id);
                  setItems((prev) => prev.filter((row) => String(row.id) !== String(item.id)));
                  toast.success("Removed successfully.", { autoClose: 3000 });
                } catch (e) {
                  setError(e.message || "Failed to delete row.");
                  toast.error(e.message || "Failed to delete row.", { autoClose: 3000 });
                } finally {
                  setBusyId("");
                  setDeleteTarget(null);
                }
              }}
            >
              Yes
            </button>
            <button
              type="button"
              className="products-mini-btn"
              onClick={() => {
                closeToast?.();
                setDeleteTarget(null);
              }}
            >
              No
            </button>
          </div>
        </div>
      ),
      {
        autoClose: false,
        closeOnClick: false,
        draggable: false,
        closeButton: false,
        position: "top-center",
      },
    );
    setDeleteToastId(id);
  };

  const displayLabel = activeDisplayType === "slider" ? "Slider" : "Cards";

  return (
    <PageShell
      title="Products"
      hideMobileMenu
      headerContent={
        <div className="module-page-header">
          <button
            type="button"
            className="module-page-back products-back-btn"
            aria-label="Back to products"
            onClick={() => navigate("/products")}
          >
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>
          <div className="module-page-copy">
            <h2>App Display</h2>
            <p>Set slider & cards display order shown in the app.</p>
          </div>
        </div>
      }
    >
      <section className="products-shell">
        <ToastContainer position="top-center" />
        <div className="products-display-section products-display-section--compact">
          <div className="products-display-tabs-row">
            <div className="products-app-display-tabs">
              <button
                type="button"
                className={activeDisplayType === "slider" ? "products-display-tab active" : "products-display-tab"}
                onClick={() => setActiveDisplayType("slider")}
              >
                Slider
              </button>
              <button
                type="button"
                className={activeDisplayType === "cards" ? "products-display-tab active" : "products-display-tab"}
                onClick={() => setActiveDisplayType("cards")}
              >
                Cards
              </button>
            </div>
          </div>

          {loading ? <div className="products-empty">Loading display order...</div> : null}
          {!loading && error ? <div className="products-error">{error}</div> : null}

          {!loading && !error ? (
            <>
              {filteredItems.length > 0 ? (
                <div className="products-display-list">
                  {filteredItems.map((item) => (
                    <article key={item.id} className="products-display-row">
                      <div className="products-display-row-main">
                        <div className="products-display-icon">
                          <ScreenShare size={16} />
                        </div>
                        <div>
                          <h3>{categoryOptions.find((cat) => String(cat.id) === String(item.category_id))?.label || item.display_name || item.display_type}</h3>
                        </div>
                      </div>
                      <div className="products-display-row-actions">
                        <input
                          className="setu-input products-display-name-input"
                          type="text"
                          placeholder="Display name (optional)"
                          value={draftNames[item.id] ?? ""}
                          onChange={(e) => {
                            setEditingRowId(String(item.id));
                            setDraftNames((prev) => ({ ...prev, [item.id]: e.target.value }));
                          }}
                        />
                        <input
                          className="setu-input products-display-order-input"
                          type="number"
                          min="0"
                          value={draftOrders[item.id] ?? ""}
                          onChange={(e) => {
                            setEditingRowId(String(item.id));
                            setDraftOrders((prev) => ({ ...prev, [item.id]: e.target.value }));
                          }}
                        />
                        {editingRowId === String(item.id) ? (
                          <>
                            <button
                              type="button"
                              className="products-mini-btn success"
                              onClick={() => handleUpdate(item)}
                              disabled={busyId === String(item.id)}
                            >
                              {busyId === String(item.id) ? "Saving..." : "Save"}
                            </button>
                            <button
                              type="button"
                              className="products-mini-btn"
                              onClick={() => {
                                setEditingRowId("");
                                setDraftOrders((prev) => ({ ...prev, [item.id]: String(item.order ?? "") }));
                                setDraftNames((prev) => ({ ...prev, [item.id]: item.display_name || "" }));
                              }}
                              disabled={busyId === String(item.id)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="products-mini-btn success"
                            onClick={() => setEditingRowId(String(item.id))}
                            disabled={busyId === String(item.id)}
                          >
                            Edit
                          </button>
                        )}
                        <button
                          type="button"
                          className="products-mini-btn danger"
                          onClick={() => handleDelete(item)}
                          disabled={busyId === String(item.id)}
                        >
                          <Trash2 size={14} />
                          {busyId === String(item.id) ? "Deleting..." : "Remove"}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="products-empty">No {activeDisplayType} display rows yet.</div>
              )}

              <div className="products-display-add-row">
                <select
                  className="setu-input"
                  value={newRow.category_id}
                  onChange={(e) => setNewRow((prev) => ({ ...prev, category_id: e.target.value }))}
                >
                  <option value="">-- Select category to add --</option>
                  {categoryOptions.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </select>
                <input
                  className="setu-input products-display-name-input"
                  type="text"
                  value={newRow.display_name}
                  onChange={(e) => setNewRow((prev) => ({ ...prev, display_name: e.target.value }))}
                  placeholder="Display name (optional)"
                />
                <input
                  className="setu-input products-display-order-input"
                  type="number"
                  min="0"
                  value={newRow.order}
                  onChange={(e) => setNewRow((prev) => ({ ...prev, order: e.target.value }))}
                  placeholder="Order"
                />
                <button type="button" className="products-action-btn small" onClick={handleAdd} disabled={busyId === "new"}>
                  <Plus size={16} />
                  {busyId === "new" ? "Adding..." : `Add to ${displayLabel}`}
                </button>
              </div>
            </>
          ) : null}
        </div>
      </section>
    </PageShell>
  );
}

export default ProductAppDisplayPage;
