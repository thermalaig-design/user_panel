import { memo, useMemo } from "react";
import SalesEnginePriceCell from "./SalesEnginePriceCell";
import SalesEngineProductThumb from "./SalesEngineProductThumb";
import SalesEngineStatusBadge from "./SalesEngineStatusBadge";

const SalesEngineProductRow = memo(function SalesEngineProductRow({
  index,
  onProductPreview,
  onToggleProduct,
  product,
  selected,
}) {
  return (
    <tr
      className="sales-engine-clickable-row"
      tabIndex={0}
      onClick={() => onProductPreview?.(product)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onProductPreview?.(product);
        }
      }}
    >
      <td
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleProduct(product.id)}
          onClick={(event) => event.stopPropagation()}
          aria-label={`Select ${product.name || "product"}`}
        />
      </td>
      <td>{index + 1}</td>
      <td>
        <SalesEngineProductThumb imageUrl={product.imageUrl ?? product.image_url} name={product.name} />
      </td>
      <td>{product.name || "-"}</td>
      <td>{product.code || product.productCode || product.product_code || "-"}</td>
      <td className="sales-engine-description-cell">{product.description || "-"}</td>
      <td>{product.categoryName || product.category_name || "-"}</td>
      <td>
        <SalesEnginePriceCell product={product} />
      </td>
      <td>
        <SalesEngineStatusBadge status={product.status} />
      </td>
    </tr>
  );
});

function SalesEngineProductTable({
  error,
  loading,
  onProductPreview,
  onSelectAllProducts,
  products,
  selectedProductIds,
  onToggleProduct,
}) {
  const selectedProductIdSet = useMemo(
    () => new Set(selectedProductIds.map(String)),
    [selectedProductIds]
  );
  const selectedCount = products.reduce(
    (count, product) => count + (selectedProductIdSet.has(String(product.id)) ? 1 : 0),
    0
  );
  const allVisibleSelected = products.length > 0 && selectedCount === products.length;

  return (
    <div className="sales-engine-create-table-wrap">
      <table className="sales-engine-table sales-engine-product-table">
        <thead>
          <tr>
            <th>
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={onSelectAllProducts}
                disabled={loading || products.length === 0}
                aria-label="Select all visible products"
              />
            </th>
            <th>#</th>
            <th>Image</th>
            <th>Product Name</th>
            <th>Product Code</th>
            <th>Description</th>
            <th>Category</th>
            <th>Price Details</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan="9" className="sales-engine-empty-cell">
                Loading products...
              </td>
            </tr>
          ) : error ? (
            <tr>
              <td colSpan="9" className="sales-engine-empty-cell sales-engine-error-cell">
                {error}
              </td>
            </tr>
          ) : products.length > 0 ? (
            products.map((product, index) => (
              <SalesEngineProductRow
                key={product.id}
                index={index}
                onProductPreview={onProductPreview}
                onToggleProduct={onToggleProduct}
                product={product}
                selected={selectedProductIdSet.has(String(product.id))}
              />
            ))
          ) : (
            <tr>
              <td colSpan="9" className="sales-engine-empty-cell">
                No products found.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default SalesEngineProductTable;
