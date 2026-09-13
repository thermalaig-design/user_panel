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

function getPrimaryPrice(product) {
  if (product?.price) return product.price;
  if (Array.isArray(product?.prices) && product.prices.length > 0) return product.prices[0];
  return null;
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

function SalesEnginePriceCell({ product }) {
  const price = getPrimaryPrice(product);

  if (!price) return <span className="sales-engine-price-empty">-</span>;

  return (
    <div className="sales-engine-price-cell">
      <span>MRP: <strong>{formatCurrency(price.mrp)}</strong></span>
      <span>Member: <strong>{formatCurrency(price.memberPrice ?? price.member_price)}</strong></span>
      <span>Total: <strong>{formatCurrency(calculateTotalPayable(price))}</strong></span>
    </div>
  );
}

export default SalesEnginePriceCell;
