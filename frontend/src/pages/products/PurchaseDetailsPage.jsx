import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  CalendarX,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  Heart,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  ShoppingCart,
  X,
  XCircle,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { api } from "../../lib/apiClient";
import "./ProductsPage.css";
import "./PurchaseDetailsPage.css";

const STATUS_CONFIG = {
  wishlist: { label: "Wishlist", icon: Heart, className: "status-wishlist" },
  add_to_cart: { label: "Add to Cart", icon: ShoppingCart, className: "status-cart" },
  order_payment_pending: { label: "Payment Pending", icon: Clock, className: "status-pending" },
  order_payment_done: { label: "Payment Done", icon: CheckCircle2, className: "status-done" },
  expired: { label: "Expired", icon: CalendarX, className: "status-expired" },
  cancelled: { label: "Cancelled", icon: XCircle, className: "status-cancelled" },
};
const STATUS_ORDER = Object.keys(STATUS_CONFIG);

// Confirmed against the manage_purchase_by_member RPC's actual check constraints
// (product_invoices_status_check, product_payments_mode_check, product_payments_status_check) —
// values outside these lists are rejected by the database, not just the UI.
const INVOICE_STATUS_OPTIONS = ["unpaid", "paid", "cancelled"];
const PAYMENT_MODE_OPTIONS = ["upi", "cash", "card", "netbanking", "cheque"];
const PAYMENT_STATUS_OPTIONS = ["pending", "success", "failed", "refunded"];
const RENEWAL_STATUS_OPTIONS = ["pending", "completed", "failed", "cancelled"];

function StatusBadge({ status }) {
  const config = STATUS_CONFIG[status];
  const Icon = config?.icon || Clock;
  return (
    <span className={`purchase-status-pill ${config?.className || ""}`}>
      <Icon size={13} />
      {config?.label || status || "-"}
    </span>
  );
}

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

function formatDate(value) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString();
}

function toDateInputValue(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

function formatSubscriptionDuration(sub) {
  if (!sub) return "-";
  const unit = String(sub.duration_unit || "").toLowerCase();
  if (unit === "lifetime") return "Lifetime";
  if (unit === "custom" && sub.custom_duration_days) return `${sub.custom_duration_days} day(s)`;
  if (sub.duration && unit) return `${sub.duration} ${unit.replace(/_/g, " ")}`;
  return "-";
}

function flattenPriceOptions(categories) {
  const options = [];
  for (const category of categories || []) {
    for (const product of category.products || []) {
      for (const price of product.prices || []) {
        options.push({
          priceId: price.id,
          productId: product.id,
          productName: product.product_name,
          billingType: price.billing_type,
          totalPayable: price.total_payable ?? price.member_price ?? price.mrp ?? 0,
          subscription: price.subscriptions?.[0] || null,
        });
      }
    }
  }
  return options;
}

const emptyForm = {
  id: null,
  memberId: null,
  product_price_id: "",
  quantity: 1,
  unit_price: "",
  status: "wishlist",
  start_date: "",
  end_date: "",
};

function emptyInvoiceFormData(purchaseId) {
  return {
    id: null,
    purchase_id: purchaseId,
    invoice_number: "",
    subtotal: "",
    tax_amount: "0",
    transport_fee: "0",
    discount_amount: "0",
    total_amount: "",
    invoice_date: new Date().toISOString().slice(0, 10),
    due_date: "",
    status: "unpaid",
  };
}

function emptyPaymentFormData(invoiceId) {
  return {
    id: null,
    invoice_id: invoiceId,
    payment_mode: "upi",
    amount: "",
    status: "success",
    transaction_id: "",
  };
}

function emptyRenewalFormData(productId, paymentId) {
  return {
    id: null,
    product_id: productId,
    payment_id: paymentId ?? null,
    old_expiry: "",
    new_expiry: "",
    amount: "",
    payment_mode: "upi",
    status: "completed",
    remarks: "",
  };
}

function PurchaseDetailsPage() {
  const navigate = useNavigate();
  const [selectedTrust, setSelectedTrust] = useState(() => readSelectedTrust());
  const trustId = useMemo(() => getTrustId(selectedTrust), [selectedTrust]);

  const [mobileInput, setMobileInput] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [member, setMember] = useState(null);
  const [searchedOnce, setSearchedOnce] = useState(false);

  const [purchases, setPurchases] = useState([]);
  const [purchasesLoading, setPurchasesLoading] = useState(false);
  const [purchasesError, setPurchasesError] = useState("");

  const [statusFilter, setStatusFilter] = useState("all");

  const [priceOptions, setPriceOptions] = useState([]);

  const [detailsPurchase, setDetailsPurchase] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState("add");
  const [editingPurchase, setEditingPurchase] = useState(null);
  const [formData, setFormData] = useState(emptyForm);
  const [includeInvoice, setIncludeInvoice] = useState(false);
  const [invoiceData, setInvoiceData] = useState(emptyInvoiceFormData(null));
  const [includePayment, setIncludePayment] = useState(false);
  const [paymentData, setPaymentData] = useState(emptyPaymentFormData(null));
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState("");

  // Renewal add/edit always targets an already-saved payment (and a purchase can carry
  // several renewals over time), so it stays a separate step from the single combined
  // Purchase+Invoice+Payment save below: { mode: "add"|"edit", memberId, data, saving, error }
  const [subForm, setSubForm] = useState(null);

  useEffect(() => {
    const syncTrust = () => setSelectedTrust(readSelectedTrust());
    syncTrust();
    window.addEventListener("storage", syncTrust);
    return () => window.removeEventListener("storage", syncTrust);
  }, []);

  useEffect(() => {
    if (!trustId) {
      setPriceOptions([]);
      return;
    }
    api
      .getPurchaseCatalog(trustId)
      .then((result) => setPriceOptions(flattenPriceOptions(result?.categories)))
      .catch(() => setPriceOptions([]));
  }, [trustId]);

  const loadPurchases = async (memberId) => {
    setPurchasesLoading(true);
    setPurchasesError("");
    try {
      const purchaseResult = await api.getMemberPurchases(memberId, trustId);
      if (!purchaseResult?.ok) throw new Error(purchaseResult?.message || "Failed to load purchases.");
      setPurchases(purchaseResult.purchases || []);
    } catch (e) {
      setPurchasesError(e.message || "Failed to load purchases.");
    } finally {
      setPurchasesLoading(false);
    }
  };

  const loadAllPurchases = async () => {
    setPurchasesLoading(true);
    setPurchasesError("");
    try {
      const result = await api.getAllPurchases(trustId);
      if (!result?.ok) throw new Error(result?.message || "Failed to load purchases.");
      setPurchases(result.purchases || []);
    } catch (e) {
      setPurchasesError(e.message || "Failed to load purchases.");
    } finally {
      setPurchasesLoading(false);
    }
  };

  useEffect(() => {
    if (!trustId) {
      setPurchases([]);
      return;
    }
    loadAllPurchases();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trustId]);

  const handleSearch = async () => {
    if (!mobileInput.trim() || !trustId) return;
    setSearching(true);
    setSearchError("");
    setMember(null);
    setPurchases([]);
    setStatusFilter("all");
    setSearchedOnce(true);
    try {
      const result = await api.searchMemberByMobile(mobileInput.trim(), trustId);
      if (!result?.ok) throw new Error(result?.message || "Search failed.");
      if (!result.member) {
        setMember(null);
      } else {
        setMember(result.member);
        await loadPurchases(result.member.id);
      }
    } catch (e) {
      setSearchError(e.message || "Search failed.");
    } finally {
      setSearching(false);
    }
  };

  const clearMemberSearch = () => {
    setMember(null);
    setMobileInput("");
    setSearchedOnce(false);
    setSearchError("");
    setStatusFilter("all");
    loadAllPurchases();
  };

  const filteredPurchases = useMemo(() => {
    if (statusFilter === "all") return purchases;
    return purchases.filter((p) => p.status === statusFilter);
  }, [purchases, statusFilter]);

  const statusCounts = useMemo(() => {
    const counts = {};
    for (const p of purchases) counts[p.status] = (counts[p.status] || 0) + 1;
    return counts;
  }, [purchases]);

  const openAddForm = () => {
    setFormMode("add");
    setFormError("");
    setEditingPurchase(null);
    setFormData({ ...emptyForm, memberId: member?.id ?? null });
    setIncludeInvoice(false);
    setInvoiceData(emptyInvoiceFormData(null));
    setIncludePayment(false);
    setPaymentData(emptyPaymentFormData(null));
    setFormOpen(true);
  };

  const openEditForm = (purchase) => {
    setFormMode("edit");
    setFormError("");
    setEditingPurchase(purchase);
    setFormData({
      id: purchase.id,
      memberId: purchase.member_id ?? member?.id ?? null,
      product_price_id: purchase.product_price_id ?? "",
      quantity: purchase.quantity ?? 1,
      unit_price: purchase.unit_price ?? "",
      status: purchase.status ?? "wishlist",
      start_date: toDateInputValue(purchase.start_date),
      end_date: toDateInputValue(purchase.end_date),
    });

    const inv = purchase.invoice;
    setIncludeInvoice(Boolean(inv));
    setInvoiceData(
      inv
        ? {
            id: inv.id,
            purchase_id: purchase.id,
            invoice_number: inv.invoice_number ?? "",
            subtotal: inv.subtotal ?? "",
            tax_amount: inv.tax_amount ?? "",
            transport_fee: inv.transport_fee ?? "",
            discount_amount: inv.discount_amount ?? "",
            total_amount: inv.total_amount ?? "",
            invoice_date: toDateInputValue(inv.invoice_date),
            due_date: toDateInputValue(inv.due_date),
            status: inv.status ?? "unpaid",
          }
        : emptyInvoiceFormData(purchase.id)
    );

    const firstPayment = inv?.payments?.[0] || null;
    setIncludePayment(Boolean(firstPayment));
    setPaymentData(
      firstPayment
        ? {
            id: firstPayment.id,
            invoice_id: inv.id,
            payment_mode: firstPayment.payment_mode ?? "upi",
            amount: firstPayment.amount ?? "",
            status: firstPayment.status ?? "success",
            transaction_id: firstPayment.transaction_id ?? "",
          }
        : emptyPaymentFormData(inv?.id ?? null)
    );

    setFormOpen(true);
  };

  const closeForm = () => {
    if (formSaving) return;
    setFormOpen(false);
  };

  const handlePriceChange = (priceId) => {
    const option = priceOptions.find((o) => String(o.priceId) === String(priceId));
    setFormData((prev) => ({
      ...prev,
      product_price_id: priceId,
      unit_price: option ? option.totalPayable : prev.unit_price,
    }));
  };

  // Saves Purchase, and (optionally) Invoice and Payment, as one action: create/update
  // the purchase first so its id exists for the invoice, then the invoice so its id
  // exists for the payment. Renewal is intentionally not part of this — it always
  // extends an existing payment, so it only makes sense once one has been saved.
  const submitForm = async (e) => {
    e.preventDefault();
    const targetMemberId = formData.memberId ?? member?.id;
    if (!targetMemberId || !trustId) return;
    if (!formData.product_price_id) {
      setFormError("Please select a product.");
      return;
    }
    if (includePayment && !includeInvoice) {
      setFormError("Add invoice details before recording a payment.");
      return;
    }
    setFormSaving(true);
    setFormError("");
    try {
      const purchasePayload = {
        ...(formData.id ? { id: formData.id } : {}),
        product_price_id: Number(formData.product_price_id),
        quantity: Number(formData.quantity) || 1,
        unit_price: formData.unit_price === "" ? null : Number(formData.unit_price),
        status: formData.status,
        start_date: formData.start_date ? new Date(formData.start_date).toISOString() : null,
        end_date: formData.end_date ? new Date(formData.end_date).toISOString() : null,
      };
      const purchaseResult = await api.upsertPurchase(targetMemberId, trustId, purchasePayload);
      if (!purchaseResult?.ok) throw new Error(purchaseResult?.message || "Failed to save purchase.");
      const purchaseId = formData.id ?? purchaseResult.id;

      let invoiceId = invoiceData.id;
      if (includeInvoice) {
        const invoicePayload = {
          ...(invoiceData.id ? { id: invoiceData.id } : {}),
          purchase_id: purchaseId,
          invoice_number: invoiceData.invoice_number,
          subtotal: Number(invoiceData.subtotal) || 0,
          tax_amount: Number(invoiceData.tax_amount) || 0,
          transport_fee: Number(invoiceData.transport_fee) || 0,
          discount_amount: Number(invoiceData.discount_amount) || 0,
          total_amount: Number(invoiceData.total_amount) || 0,
          invoice_date: invoiceData.invoice_date || null,
          due_date: invoiceData.due_date || null,
          status: invoiceData.status,
        };
        const invoiceResult = await api.upsertPurchaseInvoice(targetMemberId, trustId, invoicePayload);
        if (!invoiceResult?.ok) throw new Error(invoiceResult?.message || "Failed to save invoice.");
        invoiceId = invoiceData.id ?? invoiceResult.id;
      }

      if (includePayment) {
        if (!invoiceId) throw new Error("Invoice is required before recording a payment.");
        const paymentPayload = {
          ...(paymentData.id ? { id: paymentData.id } : {}),
          invoice_id: invoiceId,
          payment_mode: paymentData.payment_mode,
          amount: Number(paymentData.amount) || 0,
          status: paymentData.status,
          transaction_id: paymentData.transaction_id || null,
        };
        const paymentResult = await api.upsertPurchasePayment(targetMemberId, trustId, paymentPayload);
        if (!paymentResult?.ok) throw new Error(paymentResult?.message || "Failed to save payment.");
      }

      setFormOpen(false);
      if (member) await loadPurchases(member.id);
      else await loadAllPurchases();
    } catch (err) {
      setFormError(err.message || "Save failed.");
    } finally {
      setFormSaving(false);
    }
  };

  const handleStatusChange = async (purchase, newStatus) => {
    const targetMemberId = member?.id ?? purchase.member_id;
    if (!targetMemberId || !trustId || newStatus === purchase.status) return;
    try {
      const result = await api.upsertPurchase(targetMemberId, trustId, { id: purchase.id, status: newStatus });
      if (!result?.ok) throw new Error(result?.message || "Status update failed.");
      if (member) await loadPurchases(member.id);
      else await loadAllPurchases();
    } catch (e) {
      setPurchasesError(e.message || "Status update failed.");
    }
  };

  // Keeps the open Details modal, and the renewal history shown inside the Edit form,
  // fresh after a renewal sub-form save reloads `purchases` — without forcing the user
  // to close and reopen either one.
  useEffect(() => {
    if (detailsPurchase) {
      const updated = purchases.find((p) => p.id === detailsPurchase.id);
      if (updated) setDetailsPurchase(updated);
    }
    if (editingPurchase) {
      const updated = purchases.find((p) => p.id === editingPurchase.id);
      if (updated) setEditingPurchase(updated);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [purchases]);

  const openAddRenewalForm = (purchase, payment) => {
    setSubForm({
      mode: "add",
      memberId: purchase.member_id ?? member?.id,
      data: emptyRenewalFormData(purchase.product_id, payment.id),
      saving: false,
      error: "",
    });
  };

  const openEditRenewalForm = (purchase, payment, renewal) => {
    setSubForm({
      mode: "edit",
      memberId: purchase.member_id ?? member?.id,
      data: {
        id: renewal.id,
        product_id: purchase.product_id,
        payment_id: payment.id,
        old_expiry: toDateInputValue(renewal.old_expiry),
        new_expiry: toDateInputValue(renewal.new_expiry),
        amount: renewal.amount ?? "",
        payment_mode: renewal.payment_mode ?? "upi",
        status: renewal.status ?? "completed",
        remarks: renewal.remarks ?? "",
      },
      saving: false,
      error: "",
    });
  };

  const closeSubForm = () => {
    if (subForm?.saving) return;
    setSubForm(null);
  };

  const updateSubFormField = (field, value) => {
    setSubForm((prev) => (prev ? { ...prev, data: { ...prev.data, [field]: value } } : prev));
  };

  const submitSubForm = async (e) => {
    e.preventDefault();
    if (!subForm || !trustId || !subForm.memberId) return;
    const { data, memberId } = subForm;

    setSubForm((prev) => ({ ...prev, saving: true, error: "" }));
    try {
      const payload = {
        ...(data.id ? { id: data.id } : {}),
        product_id: data.product_id,
        payment_id: data.payment_id,
        old_expiry: data.old_expiry || null,
        new_expiry: data.new_expiry || null,
        amount: data.amount === "" ? null : Number(data.amount),
        payment_mode: data.payment_mode,
        status: data.status,
        remarks: data.remarks || null,
      };
      const result = await api.upsertPurchaseRenewal(memberId, trustId, payload);
      if (!result?.ok) throw new Error(result?.message || "Save failed.");
      setSubForm(null);
      if (member) await loadPurchases(member.id);
      else await loadAllPurchases();
    } catch (err) {
      setSubForm((prev) => ({ ...prev, saving: false, error: err.message || "Save failed." }));
    }
  };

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
            <h2>Purchase Details</h2>
            <p>Search a member's purchases, invoices, payments and subscriptions.</p>
          </div>
        </div>
      }
    >
      <section className="products-shell purchase-details-shell">
        <div className="purchase-search-bar">
          <input
            className="setu-input"
            type="tel"
            placeholder="Search by phone number"
            value={mobileInput}
            onChange={(e) => {
              const value = e.target.value;
              setMobileInput(value);
              if (!value.trim() && (searchedOnce || member)) {
                clearMemberSearch();
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSearch();
            }}
          />
          <button
            type="button"
            className="products-action-btn"
            onClick={handleSearch}
            disabled={searching || !mobileInput.trim()}
          >
            <Search size={16} />
            {searching ? "Searching..." : "Search"}
          </button>
        </div>

        {searchError ? <div className="products-error">{searchError}</div> : null}

        {searchedOnce && !searching && !searchError && !member ? (
          <div className="products-empty">No member found with this phone number in the selected trust.</div>
        ) : (
          <>
            {member ? (
              <div className="purchase-member-card">
                <div>
                  <strong>{member.name || "Unnamed member"}</strong>
                  <p>
                    {member.mobile}
                    {member.email ? ` • ${member.email}` : ""}
                  </p>
                </div>
                <div className="purchase-card-actions">
                  <button type="button" className="products-action-btn" onClick={openAddForm}>
                    <Plus size={16} />
                    Add Purchase
                  </button>
                </div>
              </div>
            ) : null}

            <div className="purchase-filter-bar">
              <button
                type="button"
                className={`purchase-filter-chip ${statusFilter === "all" ? "is-active" : ""}`}
                onClick={() => setStatusFilter("all")}
              >
                All ({purchases.length})
              </button>
              {STATUS_ORDER.map((key) => {
                const config = STATUS_CONFIG[key];
                const Icon = config.icon;
                return (
                  <button
                    key={key}
                    type="button"
                    className={`purchase-filter-chip ${config.className} ${statusFilter === key ? "is-active" : ""}`}
                    onClick={() => setStatusFilter(key)}
                  >
                    <Icon size={13} />
                    {config.label} ({statusCounts[key] || 0})
                  </button>
                );
              })}
            </div>

            {purchasesLoading ? <div className="products-empty">Loading purchases...</div> : null}
            {purchasesError ? <div className="products-error">{purchasesError}</div> : null}

            {!purchasesLoading && !purchasesError && filteredPurchases.length === 0 ? (
              <div className="products-empty">No purchases found for this filter.</div>
            ) : null}

            <div className="purchase-card-grid">
              {filteredPurchases.map((purchase) => (
                <div key={purchase.id} className="purchase-grid-card">
                  <div className="purchase-grid-card-main">
                    <div className="purchase-grid-card-top">
                      <strong>{purchase.product_name || `Purchase #${purchase.id}`}</strong>
                      <StatusBadge status={purchase.status} />
                    </div>
                    {!member ? (
                      <div className="purchase-grid-card-meta">
                        <span>{purchase.member_name || "Unnamed member"}</span>
                        <span>{purchase.member_mobile}</span>
                      </div>
                    ) : null}
                    <div className="purchase-grid-card-meta">
                      <span>Qty {purchase.quantity}</span>
                      <span>Rs {purchase.amount ?? purchase.unit_price ?? "-"}</span>
                    </div>
                    <div className="purchase-grid-card-meta">
                      <span>{formatDate(purchase.start_date)}</span>
                      <span>→ {formatDate(purchase.end_date)}</span>
                    </div>
                  </div>

                  <div className="purchase-grid-card-side">
                  <div className="purchase-grid-card-status-select">
                    <label>Change status</label>
                    <select
                      value={purchase.status || ""}
                      onChange={(e) => handleStatusChange(purchase, e.target.value)}
                    >
                      {STATUS_ORDER.map((key) => (
                        <option key={key} value={key}>
                          {STATUS_CONFIG[key].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="purchase-card-actions">
                    <button type="button" className="products-action-btn purchase-action-secondary" onClick={() => setDetailsPurchase(purchase)}>
                      <Eye size={14} />
                      Details
                    </button>
                    <button type="button" className="products-action-btn purchase-action-secondary" onClick={() => openEditForm(purchase)}>
                      <Pencil size={14} />
                      Edit
                    </button>
                  </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {detailsPurchase ? (
        <div className="purchase-modal-overlay" onClick={() => setDetailsPurchase(null)}>
          <div className="purchase-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="purchase-modal-head">
              <h3>{detailsPurchase.product_name || `Purchase #${detailsPurchase.id}`}</h3>
              <button type="button" className="purchase-modal-close" onClick={() => setDetailsPurchase(null)}>
                <X size={18} />
              </button>
            </div>

            <StatusBadge status={detailsPurchase.status} />

            <div className="purchase-detail-row">
              <span>Start Date</span>
              <strong>{formatDate(detailsPurchase.start_date)}</strong>
            </div>
            <div className="purchase-detail-row">
              <span>End Date</span>
              <strong>{formatDate(detailsPurchase.end_date)}</strong>
            </div>
            <div className="purchase-detail-row">
              <span>Quantity</span>
              <strong>{detailsPurchase.quantity}</strong>
            </div>
            <div className="purchase-detail-row">
              <span>Amount</span>
              <strong>Rs {detailsPurchase.amount ?? detailsPurchase.unit_price ?? "-"}</strong>
            </div>

            {detailsPurchase.subscription_plan ? (
              <div className="purchase-subsection">
                <h4>
                  <RefreshCw size={13} /> Subscription Plan
                </h4>
                <div className="purchase-detail-row">
                  <span>Duration</span>
                  <strong>{formatSubscriptionDuration(detailsPurchase.subscription_plan)}</strong>
                </div>
                <div className="purchase-detail-row">
                  <span>Auto Renewal</span>
                  <strong>{detailsPurchase.subscription_plan.auto_renewal ? "Yes" : "No"}</strong>
                </div>
              </div>
            ) : null}

            <div className="purchase-subsection">
              <h4>
                <Receipt size={13} /> Invoice
              </h4>

              {detailsPurchase.invoice ? (
                <>
                  <div className="purchase-detail-row">
                    <span>Invoice #</span>
                    <strong>{detailsPurchase.invoice.invoice_number || "-"}</strong>
                  </div>
                  <div className="purchase-detail-row">
                    <span>Total Amount</span>
                    <strong>Rs {detailsPurchase.invoice.total_amount ?? "-"}</strong>
                  </div>
                  <div className="purchase-detail-row">
                    <span>Status</span>
                    <strong>{detailsPurchase.invoice.status || "-"}</strong>
                  </div>
                  <div className="purchase-detail-row">
                    <span>Due Date</span>
                    <strong>{formatDate(detailsPurchase.invoice.due_date)}</strong>
                  </div>

                  <h4>
                    <CreditCard size={13} /> Payments
                  </h4>
                  {(detailsPurchase.invoice.payments || []).length === 0 ? (
                    <div className="product-empty-line">No payments yet.</div>
                  ) : (
                    detailsPurchase.invoice.payments.map((payment) => (
                      <div key={payment.id} className="purchase-nested-card">
                        <div className="purchase-detail-row">
                          <span>Mode</span>
                          <strong>{payment.payment_mode || "-"}</strong>
                        </div>
                        <div className="purchase-detail-row">
                          <span>Amount</span>
                          <strong>Rs {payment.amount ?? "-"}</strong>
                        </div>
                        <div className="purchase-detail-row">
                          <span>Status</span>
                          <strong>{payment.status || "-"}</strong>
                        </div>
                        {(payment.renewal_history || []).length > 0 ? (
                          <div className="purchase-renewal-list">
                            <h4>
                              <RefreshCw size={13} /> Renewal History
                            </h4>
                            {payment.renewal_history.map((renewal) => (
                              <div key={renewal.id} className="purchase-nested-card">
                                <div className="purchase-detail-row">
                                  <span>New Expiry</span>
                                  <strong>{formatDate(renewal.new_expiry)}</strong>
                                </div>
                                <div className="purchase-detail-row">
                                  <span>Amount</span>
                                  <strong>Rs {renewal.amount ?? "-"}</strong>
                                </div>
                                <div className="purchase-detail-row">
                                  <span>Status</span>
                                  <strong>{renewal.status || "-"}</strong>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ))
                  )}
                </>
              ) : (
                <div className="product-empty-line">No invoice yet.</div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {formOpen ? (
        <div className="purchase-modal-overlay" onClick={closeForm}>
          <form className="purchase-modal-card" onClick={(e) => e.stopPropagation()} onSubmit={submitForm}>
            <div className="purchase-modal-head">
              <h3>{formMode === "add" ? "Add Purchase" : "Edit Purchase"}</h3>
              <button type="button" className="purchase-modal-close" onClick={closeForm}>
                <X size={18} />
              </button>
            </div>

            {formError ? <div className="products-error">{formError}</div> : null}

            <label className="purchase-form-field">
              <span>Product</span>
              <select
                value={formData.product_price_id}
                onChange={(e) => handlePriceChange(e.target.value)}
                required
              >
                <option value="" disabled>
                  Select a product
                </option>
                {priceOptions.map((option) => (
                  <option key={option.priceId} value={option.priceId}>
                    {option.productName} • Rs {option.totalPayable}
                    {option.billingType ? ` • ${option.billingType}` : ""}
                  </option>
                ))}
              </select>
            </label>

            <label className="purchase-form-field">
              <span>Quantity</span>
              <input
                type="number"
                min="1"
                value={formData.quantity}
                onChange={(e) => setFormData((prev) => ({ ...prev, quantity: e.target.value }))}
                required
              />
            </label>

            <label className="purchase-form-field">
              <span>Unit Price (Rs)</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={formData.unit_price}
                onChange={(e) => setFormData((prev) => ({ ...prev, unit_price: e.target.value }))}
              />
            </label>

            <label className="purchase-form-field">
              <span>Status</span>
              <select
                value={formData.status}
                onChange={(e) => setFormData((prev) => ({ ...prev, status: e.target.value }))}
              >
                {STATUS_ORDER.map((key) => (
                  <option key={key} value={key}>
                    {STATUS_CONFIG[key].label}
                  </option>
                ))}
              </select>
            </label>

            <div className="purchase-form-row">
              <label className="purchase-form-field">
                <span>Start Date</span>
                <input
                  type="date"
                  value={formData.start_date}
                  onChange={(e) => setFormData((prev) => ({ ...prev, start_date: e.target.value }))}
                />
              </label>
              <label className="purchase-form-field">
                <span>End Date</span>
                <input
                  type="date"
                  value={formData.end_date}
                  onChange={(e) => setFormData((prev) => ({ ...prev, end_date: e.target.value }))}
                />
              </label>
            </div>

            <div className="purchase-subsection">
              <label className="purchase-checkbox-field">
                <input
                  type="checkbox"
                  checked={includeInvoice}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIncludeInvoice(checked);
                    if (!checked) setIncludePayment(false);
                  }}
                />
                <h4>
                  <Receipt size={13} /> Invoice
                </h4>
              </label>

              {includeInvoice ? (
                <>
                  <label className="purchase-form-field">
                    <span>Invoice Number</span>
                    <input
                      type="text"
                      value={invoiceData.invoice_number}
                      onChange={(e) => setInvoiceData((prev) => ({ ...prev, invoice_number: e.target.value }))}
                      required
                    />
                  </label>
                  <div className="purchase-form-row">
                    <label className="purchase-form-field">
                      <span>Subtotal (Rs)</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={invoiceData.subtotal}
                        onChange={(e) => setInvoiceData((prev) => ({ ...prev, subtotal: e.target.value }))}
                        required
                      />
                    </label>
                    <label className="purchase-form-field">
                      <span>Total Amount (Rs)</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={invoiceData.total_amount}
                        onChange={(e) => setInvoiceData((prev) => ({ ...prev, total_amount: e.target.value }))}
                        required
                      />
                    </label>
                  </div>
                  <div className="purchase-form-row">
                    <label className="purchase-form-field">
                      <span>Tax Amount (Rs)</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={invoiceData.tax_amount}
                        onChange={(e) => setInvoiceData((prev) => ({ ...prev, tax_amount: e.target.value }))}
                      />
                    </label>
                    <label className="purchase-form-field">
                      <span>Transport Fee (Rs)</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={invoiceData.transport_fee}
                        onChange={(e) => setInvoiceData((prev) => ({ ...prev, transport_fee: e.target.value }))}
                      />
                    </label>
                  </div>
                  <label className="purchase-form-field">
                    <span>Discount Amount (Rs)</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={invoiceData.discount_amount}
                      onChange={(e) => setInvoiceData((prev) => ({ ...prev, discount_amount: e.target.value }))}
                    />
                  </label>
                  <div className="purchase-form-row">
                    <label className="purchase-form-field">
                      <span>Invoice Date</span>
                      <input
                        type="date"
                        value={invoiceData.invoice_date}
                        onChange={(e) => setInvoiceData((prev) => ({ ...prev, invoice_date: e.target.value }))}
                        required
                      />
                    </label>
                    <label className="purchase-form-field">
                      <span>Due Date</span>
                      <input
                        type="date"
                        value={invoiceData.due_date}
                        onChange={(e) => setInvoiceData((prev) => ({ ...prev, due_date: e.target.value }))}
                        required
                      />
                    </label>
                  </div>
                  <label className="purchase-form-field">
                    <span>Status</span>
                    <select value={invoiceData.status} onChange={(e) => setInvoiceData((prev) => ({ ...prev, status: e.target.value }))}>
                      {INVOICE_STATUS_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              ) : null}
            </div>

            <div className="purchase-subsection">
              <label className="purchase-checkbox-field">
                <input
                  type="checkbox"
                  checked={includePayment}
                  disabled={!includeInvoice}
                  onChange={(e) => setIncludePayment(e.target.checked)}
                />
                <h4>
                  <CreditCard size={13} /> Payment
                </h4>
              </label>
              {!includeInvoice ? <div className="product-empty-line">Add invoice details above first.</div> : null}

              {includePayment ? (
                <>
                  <label className="purchase-form-field">
                    <span>Payment Mode</span>
                    <select
                      value={paymentData.payment_mode}
                      onChange={(e) => setPaymentData((prev) => ({ ...prev, payment_mode: e.target.value }))}
                    >
                      {PAYMENT_MODE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="purchase-form-field">
                    <span>Amount (Rs)</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={paymentData.amount}
                      onChange={(e) => setPaymentData((prev) => ({ ...prev, amount: e.target.value }))}
                      required
                    />
                  </label>
                  <label className="purchase-form-field">
                    <span>Transaction ID (optional)</span>
                    <input
                      type="text"
                      value={paymentData.transaction_id}
                      onChange={(e) => setPaymentData((prev) => ({ ...prev, transaction_id: e.target.value }))}
                    />
                  </label>
                  <label className="purchase-form-field">
                    <span>Status</span>
                    <select value={paymentData.status} onChange={(e) => setPaymentData((prev) => ({ ...prev, status: e.target.value }))}>
                      {PAYMENT_STATUS_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              ) : null}
            </div>

            {formMode === "edit" && paymentData.id ? (
              <div className="purchase-subsection">
                <h4>
                  <RefreshCw size={13} /> Renewals
                </h4>
                {(() => {
                  const savedPayment = editingPurchase?.invoice?.payments?.find((p) => p.id === paymentData.id) || null;
                  const renewals = savedPayment?.renewal_history || [];
                  return (
                    <>
                      {renewals.length === 0 ? (
                        <div className="product-empty-line">No renewals yet.</div>
                      ) : (
                        renewals.map((renewal) => (
                          <div key={renewal.id} className="purchase-nested-card">
                            <div className="purchase-subsection-head">
                              <span />
                              <button
                                type="button"
                                className="purchase-modal-close"
                                onClick={() => openEditRenewalForm(editingPurchase, savedPayment, renewal)}
                              >
                                <Pencil size={12} />
                              </button>
                            </div>
                            <div className="purchase-detail-row">
                              <span>New Expiry</span>
                              <strong>{formatDate(renewal.new_expiry)}</strong>
                            </div>
                            <div className="purchase-detail-row">
                              <span>Amount</span>
                              <strong>Rs {renewal.amount ?? "-"}</strong>
                            </div>
                            <div className="purchase-detail-row">
                              <span>Status</span>
                              <strong>{renewal.status || "-"}</strong>
                            </div>
                          </div>
                        ))
                      )}
                      <div className="purchase-nested-actions">
                        <button
                          type="button"
                          className="products-action-btn purchase-action-secondary"
                          onClick={() => openAddRenewalForm(editingPurchase, savedPayment)}
                        >
                          <Plus size={13} />
                          Add Renewal
                        </button>
                      </div>
                    </>
                  );
                })()}
              </div>
            ) : null}

            <div className="purchase-card-actions">
              <button type="submit" className="products-action-btn" disabled={formSaving}>
                {formSaving ? "Saving..." : formMode === "add" ? "Add Purchase" : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {subForm ? (
        <div className="purchase-modal-overlay" onClick={closeSubForm}>
          <form className="purchase-modal-card" onClick={(e) => e.stopPropagation()} onSubmit={submitSubForm}>
            <div className="purchase-modal-head">
              <h3>{subForm.mode === "add" ? "Add Renewal" : "Edit Renewal"}</h3>
              <button type="button" className="purchase-modal-close" onClick={closeSubForm}>
                <X size={18} />
              </button>
            </div>

            {subForm.error ? <div className="products-error">{subForm.error}</div> : null}

            <div className="purchase-form-row">
              <label className="purchase-form-field">
                <span>Old Expiry</span>
                <input
                  type="date"
                  value={subForm.data.old_expiry}
                  onChange={(e) => updateSubFormField("old_expiry", e.target.value)}
                />
              </label>
              <label className="purchase-form-field">
                <span>New Expiry</span>
                <input
                  type="date"
                  value={subForm.data.new_expiry}
                  onChange={(e) => updateSubFormField("new_expiry", e.target.value)}
                />
              </label>
            </div>
            <label className="purchase-form-field">
              <span>Amount (Rs)</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={subForm.data.amount}
                onChange={(e) => updateSubFormField("amount", e.target.value)}
              />
            </label>
            <label className="purchase-form-field">
              <span>Payment Mode</span>
              <select value={subForm.data.payment_mode} onChange={(e) => updateSubFormField("payment_mode", e.target.value)}>
                {PAYMENT_MODE_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>
            <label className="purchase-form-field">
              <span>Status</span>
              <select value={subForm.data.status} onChange={(e) => updateSubFormField("status", e.target.value)}>
                {RENEWAL_STATUS_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>
            <label className="purchase-form-field">
              <span>Remarks (optional)</span>
              <input
                type="text"
                value={subForm.data.remarks}
                onChange={(e) => updateSubFormField("remarks", e.target.value)}
              />
            </label>

            <div className="purchase-card-actions">
              <button type="submit" className="products-action-btn" disabled={subForm.saving}>
                {subForm.saving ? "Saving..." : subForm.mode === "add" ? "Add" : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </PageShell>
  );
}

export default PurchaseDetailsPage;
