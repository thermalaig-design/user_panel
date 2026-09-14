import { X } from "lucide-react";
import { useEffect, useMemo } from "react";
import SalesEngineProductThumb from "./SalesEngineProductThumb";
import SalesEngineStatusBadge from "./SalesEngineStatusBadge";

function formatCurrency(value) {
  if (value === null || value === undefined || value === "") return "-";
  const amount = Number(value);
  if (Number.isNaN(amount)) return String(value);
  return amount.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  });
}

function formatKey(key) {
  return String(key || "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatValue(value) {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? `${value.length} items` : "-";
  if (typeof value === "object") return Object.keys(value).length ? JSON.stringify(value) : "-";
  return String(value);
}

function calculateTotalPayable(price) {
  const explicitTotal = price?.totalPayable ?? price?.total_payable;
  if (explicitTotal !== null && explicitTotal !== undefined && explicitTotal !== "") return explicitTotal;

  const mrp = Number(price?.mrp) || 0;
  if (!mrp) return "";
  const discount = Number(price?.discount_pct ?? price?.discountPct) || 0;
  const transport = Number(price?.transport_fee ?? price?.transportFee) || 0;
  const gst = Number(price?.gst_pct ?? price?.gstPct) || 0;
  const discountAmount = Math.round(((mrp * discount) / 100) * 100) / 100;
  const afterDiscount = Math.round((mrp - discountAmount) * 100) / 100;
  const gstAmount = Math.round((((afterDiscount + transport) * gst) / 100) * 100) / 100;
  return Math.round((afterDiscount + transport + gstAmount) * 100) / 100;
}

function getImageUrl(image) {
  return image?.image_url ?? image?.imageUrl ?? image?.url ?? "";
}

function normalizeImages(product) {
  const rawProduct = product?.rawProduct || {};
  const images = Array.isArray(product?.images)
    ? product.images
    : Array.isArray(rawProduct.images)
      ? rawProduct.images
      : Array.isArray(rawProduct.product_images)
        ? rawProduct.product_images
        : [];

  const normalized = images
    .map((image, index) => ({
      id: image?.id ?? index,
      url: getImageUrl(image),
      status: image?.status || "",
      sortOrder: image?.sort_order ?? image?.sortOrder ?? index,
      size: image?.size ?? image?.imageSizeKb ?? image?.size_kb ?? "",
    }))
    .filter((image) => image.url);

  if (normalized.length === 0 && product?.imageUrl) {
    return [{ id: "primary", url: product.imageUrl, status: "", sortOrder: 0, size: "" }];
  }

  return normalized;
}

function normalizeSubscriptions(product) {
  const rawProduct = product?.rawProduct || {};
  const directSubscriptions = Array.isArray(rawProduct.subscriptions) ? rawProduct.subscriptions : [];
  const priceSubscriptions = (product?.prices || []).flatMap((price) =>
    Array.isArray(price?.subscriptions) ? price.subscriptions : [],
  );
  return [...directSubscriptions, ...priceSubscriptions];
}

function isSubscriptionProduct(product) {
  const productType = String(product?.productType || product?.rawProduct?.product_type || "").trim().toLowerCase();
  return productType.includes("subscription");
}

function DetailGrid({ items }) {
  return (
    <div className="sales-engine-modal-detail-grid">
      {items.map((item) => (
        <div className="sales-engine-modal-detail" key={item.label}>
          <span>{item.label}</span>
          <strong>{formatValue(item.value)}</strong>
        </div>
      ))}
    </div>
  );
}

function AttributeList({ attributes }) {
  const entries = Object.entries(attributes || {}).filter(([, value]) => value !== null && value !== undefined && value !== "");

  if (entries.length === 0) {
    return <p className="sales-engine-modal-empty">No attributes available.</p>;
  }

  return (
    <div className="sales-engine-modal-detail-grid">
      {entries.map(([key, value]) => (
        <div className="sales-engine-modal-detail" key={key}>
          <span>{formatKey(key)}</span>
          <strong>{formatValue(value)}</strong>
        </div>
      ))}
    </div>
  );
}

function PriceTable({ prices }) {
  if (!Array.isArray(prices) || prices.length === 0) {
    return <p className="sales-engine-modal-empty">No price details available.</p>;
  }

  return (
    <div className="sales-engine-modal-table-wrap">
      <table className="sales-engine-modal-table">
        <thead>
          <tr>
            <th>#</th>
            <th>MRP</th>
            <th>Member Price</th>
            <th>Discount</th>
            <th>GST</th>
            <th>Transport</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {prices.map((price, index) => (
            <tr key={price?.id ?? index}>
              <td>{index + 1}</td>
              <td>{formatCurrency(price?.mrp)}</td>
              <td>{formatCurrency(price?.memberPrice ?? price?.member_price)}</td>
              <td>{formatValue(price?.discount_pct ?? price?.discountPct)}%</td>
              <td>{formatValue(price?.gst_pct ?? price?.gstPct)}%</td>
              <td>{formatCurrency(price?.transport_fee ?? price?.transportFee)}</td>
              <td>{formatCurrency(calculateTotalPayable(price))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SubscriptionList({ subscriptions }) {
  if (!Array.isArray(subscriptions) || subscriptions.length === 0) {
    return <p className="sales-engine-modal-empty">No subscription details available.</p>;
  }

  return (
    <div className="sales-engine-modal-detail-grid">
      {subscriptions.map((subscription, index) => (
        <div className="sales-engine-modal-detail" key={subscription?.id ?? index}>
          <span>{subscription?.name || subscription?.subscription_name || `Subscription ${index + 1}`}</span>
          <strong>
            {formatValue(subscription?.duration || subscription?.duration_months || subscription?.months || subscription?.period)}
          </strong>
        </div>
      ))}
    </div>
  );
}

function AdditionalDetails({ product }) {
  const rawProduct = product?.rawProduct || {};
  const hiddenKeys = new Set([
    "attributes",
    "aliasName",
    "alias_name",
    "category_id",
    "createdAt",
    "created_at",
    "description",
    "id",
    "images",
    "name",
    "prices",
    "productType",
    "product_code",
    "product_images",
    "product_name",
    "product_type",
    "short_description",
    "sortOrder",
    "sort_order",
    "status",
    "subscriptions",
    "updatedAt",
    "updated_at",
  ]);

  const entries = Object.entries(rawProduct).filter(([key, value]) => {
    if (hiddenKeys.has(key)) return false;
    if (value === null || value === undefined || value === "") return false;
    return typeof value !== "object";
  });

  if (entries.length === 0) return null;

  return (
    <section className="sales-engine-modal-section">
      <h3>Additional Details</h3>
      <div className="sales-engine-modal-detail-grid">
        {entries.map(([key, value]) => (
          <div className="sales-engine-modal-detail" key={key}>
            <span>{formatKey(key)}</span>
            <strong>{formatValue(value)}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}

function SalesEngineProductDetailsModal({ onClose, product }) {
  const images = useMemo(() => normalizeImages(product), [product]);
  const subscriptions = useMemo(() => normalizeSubscriptions(product), [product]);
  const showSubscriptions = isSubscriptionProduct(product);

  useEffect(() => {
    if (!product) return undefined;

    function handleKeyDown(event) {
      if (event.key === "Escape") onClose?.();
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, product]);

  if (!product) return null;

  const overviewItems = [
    { label: "Product Name", value: product.name },
    { label: "Product Code", value: product.code },
    { label: "Alias Name", value: product.aliasName },
    { label: "Category", value: product.categoryName },
    { label: "Product Type", value: product.productType },
    { label: "Status", value: product.status },
  ];

  return (
    <div className="sales-engine-modal-backdrop" role="presentation" onClick={onClose}>
      <article
        className="sales-engine-product-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Product details"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="sales-engine-product-modal-head">
          <div>
            <h2>{product.name || "Product Details"}</h2>
            <p>{product.categoryName || "Unassigned category"}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close product details">
            <X size={20} />
          </button>
        </header>

        <div className="sales-engine-product-modal-body">
          <section className="sales-engine-modal-hero">
            <SalesEngineProductThumb imageUrl={product.imageUrl} name={product.name} />
            <div>
              <SalesEngineStatusBadge status={product.status} />
              <p>{product.description || "No description available."}</p>
            </div>
          </section>

          <section className="sales-engine-modal-section">
            <h3>Overview</h3>
            <DetailGrid items={overviewItems} />
          </section>

          <section className="sales-engine-modal-section">
            <h3>Images</h3>
            {images.length > 0 ? (
              <div className="sales-engine-modal-images">
                {images.map((image) => (
                  <figure key={image.id}>
                    <img src={image.url} alt={product.name ? `${product.name} detail` : "Product detail"} />
                    <figcaption>
                      <span>{formatValue(image.status) !== "-" ? formatValue(image.status) : "Image"}</span>
                      {image.size ? <small>{formatValue(image.size)} KB</small> : null}
                    </figcaption>
                  </figure>
                ))}
              </div>
            ) : (
              <p className="sales-engine-modal-empty">No images available.</p>
            )}
          </section>

          <section className="sales-engine-modal-section">
            <h3>Price Details</h3>
            <PriceTable prices={product.prices} />
          </section>

          <section className="sales-engine-modal-section">
            <h3>Attributes</h3>
            <AttributeList attributes={product.attributes} />
          </section>

          {showSubscriptions ? (
            <section className="sales-engine-modal-section">
              <h3>Subscriptions</h3>
              <SubscriptionList subscriptions={subscriptions} />
            </section>
          ) : null}

          <AdditionalDetails product={product} />
        </div>
      </article>
    </div>
  );
}

export default SalesEngineProductDetailsModal;
