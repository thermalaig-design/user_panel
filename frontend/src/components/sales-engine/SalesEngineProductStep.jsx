import { ArrowRight, Search } from "lucide-react";
import SalesEngineCategoryMultiSelect from "./SalesEngineCategoryMultiSelect";
import SalesEngineProductTable from "./SalesEngineProductTable";

function SalesEngineProductStep({
  categories,
  error,
  loading,
  onCategoryClear,
  onCategorySelectAll,
  onCategorySelectionChange,
  onNext,
  onProductSearchChange,
  onProductPreview,
  onSelectAllProducts,
  onToggleProduct,
  productSearch,
  products,
  selectedCategories,
  selectedCategoryIds,
  selectedProductIds,
}) {
  const selectedCategoryCount = selectedCategoryIds.length;
  const categoryName =
    selectedCategoryCount === 1
      ? selectedCategories[0]?.label || selectedCategories[0]?.name || "Products"
      : selectedCategoryCount > 1
        ? `Products in ${selectedCategoryCount} categories`
        : "All Active Products";

  return (
    <section className="sales-engine-create-panel">
      <div className="sales-engine-create-panel-head">
        <h2>Step 1: Select Category & Products</h2>
        <p>Choose a product category and select the products you want to include in this campaign.</p>
      </div>

      <SalesEngineCategoryMultiSelect
        categories={categories}
        disabled={loading}
        onChange={onCategorySelectionChange}
        onClear={onCategoryClear}
        onSelectAll={onCategorySelectAll}
        selectedCategoryIds={selectedCategoryIds}
      />

      <div className="sales-engine-products-head">
        <div>
          <h3>{categoryName} ({products.length})</h3>
          <p>Select one or more products to include in your campaign.</p>
        </div>
        <div className="sales-engine-products-actions">
          <label className="sales-engine-product-search">
            <Search size={18} />
            <input
              type="search"
              value={productSearch}
              onChange={(event) => onProductSearchChange(event.target.value)}
              placeholder="Search products..."
              disabled={loading}
            />
          </label>
        </div>
      </div>

      <SalesEngineProductTable
        products={products}
        selectedProductIds={selectedProductIds}
        onToggleProduct={onToggleProduct}
        onProductPreview={onProductPreview}
        onSelectAllProducts={onSelectAllProducts}
        loading={loading}
        error={error}
      />

      <div className="sales-engine-create-footer">
        <strong>{selectedProductIds.length} products selected</strong>
        <button
          type="button"
          className="sales-engine-next-btn"
          onClick={onNext}
          disabled={selectedProductIds.length === 0}
        >
          <span>Next: Select Members</span>
          <ArrowRight size={18} />
        </button>
      </div>
    </section>
  );
}

export default SalesEngineProductStep;
