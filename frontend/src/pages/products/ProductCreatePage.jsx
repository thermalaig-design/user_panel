import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Menu } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import { getLoaderColor } from "../../utils/loaderTheme";
import PageLoader from "../../components/common/PageLoader";
import PageShell from "../../components/layout/PageShell";
import ProductCreateWizard from "../../components/products/ProductCreateWizard";
import { api } from "../../lib/apiClient";
import { invalidateSnapshotCache } from "../../lib/catalogSnapshotCache";
import "react-toastify/dist/ReactToastify.css";
import "./ProductsPage.css";
import { goBack } from "../../utils/navigation";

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

function ProductCreatePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [selectedTrust, setSelectedTrust] = useState(() => readSelectedTrust());
  const [categories, setCategories] = useState([]);
  const [categoriesError, setCategoriesError] = useState("");
  const initialCategoryId = location.state?.initialCategoryId ?? null;
  const editProductId = location.state?.editProductId ?? null;
  const returnTo = location.state?.returnTo ?? "/products/category-hierarchy";
  // Lets another page (e.g. Product variants) send the user back to a specific wizard step.
  const [wizardStep, setWizardStep] = useState(location.state?.initialStep ?? null);
  // Keep the current step in the history entry so a refresh reopens the same step. The seeded
  // product is dropped from it: after saving it is stale, so a refresh refetches the product.
  const rememberWizardState = (patch) => {
    const { initialProduct: _stale, ...rest } = location.state || {};
    navigate(location.pathname, { replace: true, state: { ...rest, ...patch } });
  };
  const handleStepChange = (nextStep) => {
    setWizardStep(nextStep);
    if (editProductId) rememberWizardState({ initialStep: nextStep });
  };
  const handleFinalReviewChange = (value) => {
    if (editProductId) rememberWizardState({ initialFinalReview: value });
  };
  // Edit launched from the detail page already holds the full product, so reuse it
  // instead of refetching behind a loader.
  const seededProduct = location.state?.initialProduct ?? null;
  const [initialProduct, setInitialProduct] = useState(seededProduct);
  // In edit mode there is no navigation-state productMode (the Edit link never sets
  // one), so creationMode must come from the loaded product's own product_type
  // instead — otherwise a Subscription product silently loses its Subscription
  // Settings panel (and its existing duration/auto-renewal data) while editing.
  const creationMode = useMemo(() => {
    if (editProductId) {
      return initialProduct?.product_type === "Subscription" ? "subscription" : "product";
    }
    return location.state?.productMode === "subscription" ? "subscription" : "product";
  }, [editProductId, initialProduct, location.state?.productMode]);
  const [productError, setProductError] = useState("");
  const [productLoading, setProductLoading] = useState(Boolean(editProductId) && !seededProduct);

  const trustId = useMemo(() => getTrustId(selectedTrust), [selectedTrust]);

  useEffect(() => {
    const syncTrust = () => setSelectedTrust(readSelectedTrust());
    syncTrust();
    window.addEventListener("storage", syncTrust);
    return () => window.removeEventListener("storage", syncTrust);
  }, []);

  useEffect(() => {
    let active = true;

    async function loadCategories() {
      if (!trustId) {
        if (active) {
          setCategories([]);
          setCategoriesError("No trust selected.");
        }
        return;
      }

      try {
        const snapshot = await api.getCatalogSnapshot(trustId);
        const rows = snapshot?.categories || [];
        if (!active) return;
        setCategories(rows || []);
        setCategoriesError("");
      } catch (error) {
        if (!active) return;
        setCategories([]);
        setCategoriesError(error.message || "Failed to load categories.");
      }
    }

    loadCategories();

    return () => {
      active = false;
    };
  }, [trustId]);

  useEffect(() => {
    let active = true;

    async function loadProduct() {
      if (!editProductId) {
        setInitialProduct(null);
        setProductLoading(false);
        setProductError("");
        return;
      }
      if (seededProduct && String(seededProduct.id) === String(editProductId)) return;

      setProductLoading(true);
      setProductError("");
      try {
        const result = await api.getProduct(editProductId);
        if (!active) return;
        setInitialProduct(result?.product || null);
      } catch (error) {
        if (!active) return;
        setInitialProduct(null);
        setProductError(error.message || "Failed to load product.");
      } finally {
        if (active) setProductLoading(false);
      }
    }

    loadProduct();

    return () => {
      active = false;
    };
  }, [editProductId]);

  const wizardHandlers = {
    onSaveDraft: (basic, draftId) => (draftId ? api.updateDraftProduct(draftId, basic) : api.createDraftProduct(basic)),
    onSaveSpecs: (id, specs, removedSpecIds) => api.saveProductSpecs(id, specs, removedSpecIds),
    onUploadImages: (id, imageFiles, removedImageIds) => api.uploadProductImages(id, imageFiles, removedImageIds),
    onSavePricing: (id, pricing) => api.saveProductPricing(id, pricing),
    onProductCreated: async (draftId) => {
      if (!draftId) {
        return { ok: false, message: "Product draft was not created." };
      }
      const result = await api.finalizeProduct(draftId);
      if (result?.ok) invalidateSnapshotCache(trustId);
      return result;
    },
    onProductUpdated: async (draftId) => {
      if (!draftId) {
        return { ok: false, message: "Product draft was not created." };
      }
      const result = await api.finalizeProduct(draftId);
      if (result?.ok) invalidateSnapshotCache(trustId);
      return result;
    },
    onAddCategory: async ({ name, parentId, imageFile }) => {
      const result = await api.createCategory({ name, parentId, trustId, imageFile });
      if (result?.ok) invalidateSnapshotCache(trustId);

      // A root category gets its slider + cards display entries, same as the
      // Create Category page.
      if (result?.ok && !parentId) {
        try {
          for (const type of ["slider", "cards"]) {
            const displayResult = await api.createAppDisplayItem({
              category_id: result.id,
              display_type: type,
              order: 1,
              display_name: name,
            });
            if (!displayResult?.ok && !displayResult?.item) {
              throw new Error(displayResult?.message || "Display setting failed to save.");
            }
          }
        } catch (displayError) {
          toast.warn(displayError.message || "Category created, but display setting failed to save.", {
            position: "top-center",
            autoClose: 3000,
            theme: "light",
          });
        }
      }
      return result;
    },
  };

  return (
    <PageShell
      title="Products"
      hideMobileMenu
      headerContent={({ openMobileSidebar }) => (
        <div className="module-page-header pw2-header">
          <button
            type="button"
            className="module-page-back products-back-btn"
            aria-label="Go back"
            onClick={() => goBack(navigate, returnTo)}
          >
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>
          <div className="module-page-copy">
            <span className="pw2-kicker">Products</span>
            <h2>{editProductId ? "Edit product" : "New product"}</h2>
          </div>
          <button type="button" className="module-page-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="products-shell">
        {productLoading ? (
          <PageLoader overlay />
        ) : productError ? (
          <div className="products-error">{productError}</div>
        ) : (
          <ProductCreateWizard
            trustId={trustId}
            initialCategories={categories}
            categoriesError={categoriesError}
            initialCategoryId={initialCategoryId}
            initialProduct={initialProduct}
            mode={editProductId ? "edit" : "create"}
            creationMode={creationMode}
            onCloseEditor={() => navigate(returnTo, { replace: true })}
            onGoToProductList={() => navigate("/products/list", { replace: true })}
            currentStep={wizardStep}
            onStepChange={handleStepChange}
            initialFinalReview={Boolean(location.state?.initialFinalReview)}
            onFinalReviewChange={handleFinalReviewChange}
            onAddVariant={(productId) => navigate(`/products/${encodeURIComponent(productId)}/variants`, { state: { productId, returnTo: "/products/list" } })}
            {...wizardHandlers}
          />
        )}
      </section>
      <ToastContainer
        position="top-center"
        autoClose={3000}
        icon={false}
        closeButton={false}
        newestOnTop
        limit={2}
        className="pw2-toast-container"
        toastClassName="pw2-toast-shell"
        style={getLoaderColor() ? { "--toast-accent": getLoaderColor() } : undefined}
      />
    </PageShell>
  );
}

export default ProductCreatePage;
