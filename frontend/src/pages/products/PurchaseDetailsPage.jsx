import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  Heart,
  Menu,
  Package,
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
import { usePermissions } from "../../context/PermissionsContext";
import "./ProductsPage.css";
import "./PurchaseDetailsPage.css";
import { goBack } from "../../utils/navigation";
import FilterSelect from "../../components/common/FilterSelect";
import { readableTextOn } from "../../utils/loaderTheme";
import { useLoaderColor } from "../../utils/useLoaderColor";

const DEFAULT_PERMISSIONS = { can_view: true, can_add: true, can_edit: true, can_delete: true };

// Kept in lockstep with the DB's product_purchase_status enum — a value here that
// the enum doesn't have (or vice versa) fails silently in the UI vs loudly in the DB,
// so this list must exactly mirror the enum's members.
const STATUS_CONFIG = {
  wishlist: { label: "Wishlist", icon: Heart, className: "status-wishlist" },
  add_to_cart: { label: "Add to Cart", icon: ShoppingCart, className: "status-cart" },
  order_payment_pending: { label: "Payment Pending", icon: Clock, className: "status-pending" },
  order_payment_done: { label: "Payment Done", icon: CheckCircle2, className: "status-done" },
  cancelled: { label: "Cancelled", icon: XCircle, className: "status-cancelled" },
};
const STATUS_ORDER = Object.keys(STATUS_CONFIG);
const STATUS_SELECT_OPTIONS = STATUS_ORDER.map((key) => ({ value: key, label: STATUS_CONFIG[key].label }));
const SORT_OPTIONS = [
  { value: "updated_desc", label: "Newest first" },
  { value: "updated_asc", label: "Oldest first" },
  { value: "name_asc", label: "Member Name A-Z" },
  { value: "name_desc", label: "Member Name Z-A" },
];
// Hidden from Order History (not offered as filter/option, rows not listed).
const HIDDEN_STATUSES = new Set(["remove_from_cart", "remove_from_wishlist"]);

// Confirmed against the manage_purchase_by_member RPC's actual check constraints
// (product_invoices_status_check, product_payments_mode_check, product_payments_status_check) —
// values outside these lists are rejected by the database, not just the UI.
const INVOICE_STATUS_OPTIONS = ["unpaid", "paid", "cancelled"];
const PAYMENT_MODE_OPTIONS = ["upi", "cash", "card", "netbanking", "cheque"];
const PAYMENT_STATUS_OPTIONS = ["pending", "success", "failed", "refunded"];
const RENEWAL_STATUS_OPTIONS = ["pending", "completed", "failed", "cancelled"];
const toSelectOptions = (list) => list.map((opt) => ({ value: opt, label: opt.charAt(0).toUpperCase() + opt.slice(1) }));
const INVOICE_STATUS_SELECT = toSelectOptions(INVOICE_STATUS_OPTIONS);
const PAYMENT_MODE_SELECT = toSelectOptions(PAYMENT_MODE_OPTIONS);
const PAYMENT_STATUS_SELECT = toSelectOptions(PAYMENT_STATUS_OPTIONS);
const RENEWAL_STATUS_SELECT = toSelectOptions(RENEWAL_STATUS_OPTIONS);

// Add Order member search: how many characters before we auto-search, and how long to
// wait after the last keystroke — keeps typing from firing an RPC call per character.
const ADD_ORDER_SEARCH_MIN_LENGTH = 3;
const ADD_ORDER_SEARCH_DEBOUNCE_MS = 400;
const ADD_ORDER_PAGE_SIZE = 5;

const PURCHASES_PAGE_SIZE = 10;
const PRODUCT_PICKER_MATCH_LIMIT = 100;
const PRODUCT_TYPE_PRODUCT = "Product";
const PRODUCT_TYPE_SUBSCRIPTION = "Subscription";

function normalizeProductType(value) {
  return String(value || PRODUCT_TYPE_PRODUCT).trim().toLowerCase() === "subscription"
    ? PRODUCT_TYPE_SUBSCRIPTION
    : PRODUCT_TYPE_PRODUCT;
}

function isSubscriptionProduct(item) {
  return (
    normalizeProductType(item?.product_type ?? item?.productType) === PRODUCT_TYPE_SUBSCRIPTION ||
    Boolean(item?.subscription_plan ?? item?.subscription)
  );
}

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

function capitalizeFirstLetter(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

function formatBillingCycle(value) {
  return capitalizeFirstLetter(String(value || "")
    .replace(/_/g, " ")
    .trim());
}

function formatPriceOptionLabel(option) {
  if (!option) return "";
  return [capitalizeFirstLetter(option.productName), option.productCode].filter(Boolean).join(" • ");
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function calculateSubscriptionEndDate(startDate, subscription) {
  if (!startDate || !subscription) return "";
  const start = new Date(`${startDate}T00:00:00`);
  if (Number.isNaN(start.getTime())) return "";

  const unit = String(subscription.duration_unit || "").toLowerCase();
  if (unit === "lifetime") return "";

  let end = new Date(start);
  if (unit === "custom") {
    const days = Number(subscription.custom_duration_days) || 0;
    if (!days) return "";
    end = addDays(start, days);
  } else {
    const duration = Number(subscription.duration) || 0;
    if (!duration) return "";
    if (unit.includes("day")) end = addDays(start, duration);
    else if (unit.includes("week")) end = addDays(start, duration * 7);
    else if (unit.includes("month")) end.setMonth(end.getMonth() + duration);
    else if (unit.includes("year")) end.setFullYear(end.getFullYear() + duration);
    else return "";
  }

  return end.toISOString().slice(0, 10);
}

function formatSelectedAttributes(attrs) {
  if (!attrs || typeof attrs !== "object") return "";
  const entries = Object.entries(attrs).filter(([, value]) => String(value ?? "").trim());
  if (entries.length === 0) return "";
  return entries
    .map(([key, value]) => `${key.charAt(0).toUpperCase()}${key.slice(1)}: ${value}`)
    .join(", ");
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
          productCode: product.product_code ?? product.productCode ?? "",
          productType: normalizeProductType(
            product.product_type ?? product.productType ?? (price.subscriptions?.[0] ? PRODUCT_TYPE_SUBSCRIPTION : PRODUCT_TYPE_PRODUCT),
          ),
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
  status: "order_payment_pending",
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
    payment_date: new Date().toISOString().slice(0, 10),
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

function PurchaseDetailsPanel({ purchase }) {
  const [billingOpen, setBillingOpen] = useState(false);
  const isSubscription = isSubscriptionProduct(purchase);
  const orderTotal = purchase.amount ?? (purchase.unit_price != null ? Number(purchase.unit_price) * (Number(purchase.quantity) || 1) : null);
  const payments = purchase.invoice?.payments || [];
  const invoiceLabel = purchase.invoice ? purchase.invoice.invoice_number || "Added" : "Not added";
  const paymentLabel = payments.length > 0 ? payments[0].status || "Added" : "Not added";
  return (
    <div className="purchase-inline-details">
      <div className="purchase-detail-grid">
        <div><span>Type</span><strong>{isSubscription ? "Subscription" : "Product"}</strong></div>
        <div><span>Quantity</span><strong>{purchase.quantity ?? "-"}</strong></div>
        <div><span>Unit price</span><strong>Rs {purchase.unit_price ?? "-"}</strong></div>
        <div><span>Order total</span><strong>Rs {orderTotal ?? "-"}</strong></div>
        <div><span>Invoice</span><strong>{invoiceLabel}</strong></div>
        <div><span>Payment</span><strong>{paymentLabel}</strong></div>
        {isSubscription ? (
          <>
            <div><span>Start date</span><strong>{formatDate(purchase.start_date)}</strong></div>
            <div><span>End date</span><strong>{formatDate(purchase.end_date)}</strong></div>
          </>
        ) : null}
      </div>
      {formatSelectedAttributes(purchase.selected_attributes) ? (
        <div className="purchase-detail-row">
          <span>Attributes</span>
          <strong>{formatSelectedAttributes(purchase.selected_attributes)}</strong>
        </div>
      ) : null}

      {isSubscriptionProduct(purchase) ? (
        <div className="purchase-subsection">
          <h4>
            <RefreshCw size={13} /> Subscription Plan
          </h4>
          {purchase.subscription_plan ? (
            <>
              <div className="purchase-detail-row">
                <span>Duration</span>
                <strong>{formatSubscriptionDuration(purchase.subscription_plan)}</strong>
              </div>
              <div className="purchase-detail-row">
                <span>Auto Renewal</span>
                <strong>{purchase.subscription_plan.auto_renewal ? "Yes" : "No"}</strong>
              </div>
            </>
          ) : (
            <div className="product-empty-line">No subscription plan details found.</div>
          )}
        </div>
      ) : null}

      {purchase.invoice ? (
        <div className="purchase-subsection purchase-collapsible">
          <button
            type="button"
            className="purchase-collapsible-head"
            aria-expanded={billingOpen}
            onClick={() => setBillingOpen((open) => !open)}
          >
            <h4>
              <Receipt size={13} /> Invoice &amp; payment details
            </h4>
            <ChevronDown size={16} className={`purchase-collapsible-chevron ${billingOpen ? "is-open" : ""}`} />
          </button>
          {billingOpen ? (
          <>
            <div className="purchase-detail-row">
              <span>Invoice #</span>
              <strong>{purchase.invoice.invoice_number || "-"}</strong>
            </div>
            <div className="purchase-detail-row">
              <span>Total Amount</span>
              <strong>Rs {purchase.invoice.total_amount ?? "-"}</strong>
            </div>
            <div className="purchase-detail-row">
              <span>Status</span>
              <strong>{purchase.invoice.status || "-"}</strong>
            </div>
            <div className="purchase-detail-row">
              <span>Due Date</span>
              <strong>{formatDate(purchase.invoice.due_date)}</strong>
            </div>

            <h4>
              <CreditCard size={13} /> Payments
            </h4>
            {(purchase.invoice.payments || []).length === 0 ? (
              <div className="product-empty-line">No payments yet.</div>
            ) : (
              purchase.invoice.payments.map((payment) => (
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
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function PurchaseDetailsPage() {
  const navigate = useNavigate();
  const { permissions: allPermissions } = usePermissions();
  const permissions = allPermissions?.["order-history"] || DEFAULT_PERMISSIONS;
  // Selected app theme colour (falls back to the global --primary).
  const themeColor = useLoaderColor();
  const themeVars = themeColor ? { "--primary": themeColor, "--ta": themeColor, "--on-primary": readableTextOn(themeColor) } : undefined;
  const [selectedTrust, setSelectedTrust] = useState(() => readSelectedTrust());
  const trustId = useMemo(() => getTrustId(selectedTrust), [selectedTrust]);

  const [searchQuery, setSearchQuery] = useState("");

  const [addOrderOpen, setAddOrderOpen] = useState(false);
  const [addOrderMobile, setAddOrderMobile] = useState("");
  const [addOrderSearching, setAddOrderSearching] = useState(false);
  const [addOrderSearchButtonLoading, setAddOrderSearchButtonLoading] = useState(false);
  const [addOrderError, setAddOrderError] = useState("");
  const [addOrderMembers, setAddOrderMembers] = useState([]);
  const [addOrderNotFound, setAddOrderNotFound] = useState(false);
  const [addOrderSearchedEmpty, setAddOrderSearchedEmpty] = useState(false);
  const [addOrderPage, setAddOrderPage] = useState(1);
  const [addOrderTotalPages, setAddOrderTotalPages] = useState(1);
  const [addOrderTotal, setAddOrderTotal] = useState(0);
  // Guards against out-of-order responses: only the response matching the latest
  // fired request is applied, so a slow earlier keystroke's result can't overwrite
  // a faster later one's. Debounce timer is tracked the same way so a manual
  // Search click can cancel a pending auto-search instead of racing it.
  const addOrderRequestIdRef = useRef(0);
  const addOrderDebounceRef = useRef(null);

  const [purchases, setPurchases] = useState([]);
  const [purchasesLoading, setPurchasesLoading] = useState(false);
  const [purchasesError, setPurchasesError] = useState("");

  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("updated_desc");

  const [priceOptions, setPriceOptions] = useState([]);

  const [detailsPurchase, setDetailsPurchase] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState("add");
  const [formMemberName, setFormMemberName] = useState("");
  const [formMemberMobile, setFormMemberMobile] = useState("");
  const [editingPurchase, setEditingPurchase] = useState(null);
  const [formData, setFormData] = useState(emptyForm);
  const [purchaseProductType, setPurchaseProductType] = useState(PRODUCT_TYPE_PRODUCT);
  const [productSearch, setProductSearch] = useState("");
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [includeInvoice, setIncludeInvoice] = useState(false);
  const [invoiceData, setInvoiceData] = useState(emptyInvoiceFormData(null));
  const [includePayment, setIncludePayment] = useState(false);
  const [paymentData, setPaymentData] = useState(emptyPaymentFormData(null));
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [confirmDialog, setConfirmDialog] = useState(null);
  // Snapshot of formData/invoiceData/paymentData (+ their include-checkboxes) taken the
  // moment the Add/Edit Purchase form opens, so closeForm can tell a real edit apart
  // from an untouched form instead of silently discarding changes either way.
  const formInitialSnapshotRef = useRef(null);
  const productPickerRef = useRef(null);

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

  // "Add Order" flow: member lookup goes through the search_reg_members_by_purchase_details
  // RPC (via /purchases/search), which does a partial member match scoped to this trust and
  // returns every matching member — both "My" (home trust) and "Others" (registered here but
  // their Members.trust_id points elsewhere), flagged via isHomeTrust.
  //
  // Search fires two ways — typing (debounced, auto) and the Search button/Enter (manual,
  // immediate) — both funnel through this one function so there's never two independent
  // request paths to race. `manual` only changes what a zero-result outcome does: a partial
  // search that briefly matches nothing shouldn't pop the "add member?" confirmation
  // mid-keystroke, since the user may still be typing — that just gets an inline
  // "no match yet" hint. A full 10-digit numeric search is treated as conclusive.
  const runAddOrderSearch = async (searchText, manual, page = 1) => {
    const trimmed = searchText.trim();
    if (!trustId) return;
    const requestId = ++addOrderRequestIdRef.current;
    setAddOrderSearching(true);
    if (manual) setAddOrderSearchButtonLoading(true);
    else setAddOrderSearchButtonLoading(false);
    setAddOrderError("");
    try {
      const result = await api.searchMemberForPurchase(trimmed, trustId, { page, limit: ADD_ORDER_PAGE_SIZE });
      if (requestId !== addOrderRequestIdRef.current) return; // a newer search superseded this one
      if (!result?.ok) throw new Error(result?.message || "Search failed.");
      const members = result.members || [];
      setAddOrderMembers(members);
      setAddOrderPage(result.page || page);
      setAddOrderTotalPages(result.totalPages || 1);
      setAddOrderTotal(result.total || members.length);
      if (members.length === 0) {
        setAddOrderSearchedEmpty(true);
        if (manual || /^\d{10}$/.test(trimmed)) setAddOrderNotFound(true);
      } else {
        setAddOrderSearchedEmpty(false);
        setAddOrderNotFound(false);
      }
    } catch (e) {
      if (requestId !== addOrderRequestIdRef.current) return;
      setAddOrderError(e.message || "Search failed.");
    } finally {
      if (requestId === addOrderRequestIdRef.current) {
        setAddOrderSearching(false);
        if (manual) setAddOrderSearchButtonLoading(false);
      }
    }
  };

  const handleAddOrderSearch = () => {
    if (addOrderDebounceRef.current) {
      clearTimeout(addOrderDebounceRef.current);
      addOrderDebounceRef.current = null;
    }
    setAddOrderPage(1);
    runAddOrderSearch(addOrderMobile, true, 1);
  };

  const handleAddOrderInputChange = (value) => {
    const wasActiveSearch = addOrderMobile.trim().length >= ADD_ORDER_SEARCH_MIN_LENGTH;
    const isActiveSearch = value.trim().length >= ADD_ORDER_SEARCH_MIN_LENGTH;
    setAddOrderPage(1);
    setAddOrderMobile(value);

    if (wasActiveSearch && !isActiveSearch) {
      addOrderRequestIdRef.current += 1;
      setAddOrderMembers([]);
      setAddOrderTotal(0);
      setAddOrderTotalPages(1);
      setAddOrderSearchedEmpty(false);
      setAddOrderNotFound(false);
      setAddOrderError("");
      setAddOrderSearching(true);
      setAddOrderSearchButtonLoading(false);
    }
  };

  // Debounced auto-search as the user types, once enough digits are in — same
  // runAddOrderSearch as the manual button, just triggered on a timer instead of a click.
  useEffect(() => {
    if (!addOrderOpen) return undefined;
    if (addOrderDebounceRef.current) {
      clearTimeout(addOrderDebounceRef.current);
      addOrderDebounceRef.current = null;
    }
    const trimmed = addOrderMobile.trim();
    const effectiveSearch = trimmed.length >= ADD_ORDER_SEARCH_MIN_LENGTH ? trimmed : "";
    addOrderDebounceRef.current = setTimeout(() => {
      runAddOrderSearch(effectiveSearch, false, addOrderPage);
    }, ADD_ORDER_SEARCH_DEBOUNCE_MS);
    return () => {
      if (addOrderDebounceRef.current) clearTimeout(addOrderDebounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addOrderMobile, addOrderOpen, trustId, addOrderPage]);

  const selectAddOrderMember = (member) => {
    const memberId = member.id;
    closeAddOrderModal();
    openAddForm(memberId);
    setFormMemberName(member.name || "");
    setFormMemberMobile(member.mobile || "");
  };

  const closeAddOrderModal = () => {
    if (addOrderDebounceRef.current) {
      clearTimeout(addOrderDebounceRef.current);
      addOrderDebounceRef.current = null;
    }
    addOrderRequestIdRef.current += 1; // invalidate any in-flight request
    setAddOrderOpen(false);
    setAddOrderMobile("");
    setAddOrderSearching(false);
    setAddOrderSearchButtonLoading(false);
    setAddOrderError("");
    setAddOrderMembers([]);
    setAddOrderNotFound(false);
    setAddOrderSearchedEmpty(false);
    setAddOrderPage(1);
    setAddOrderTotalPages(1);
    setAddOrderTotal(0);
  };

  const filteredPurchases = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const searched = query
      ? purchases.filter((p) => {
          const name = String(p.member_name || "").toLowerCase();
          const mobile = String(p.member_mobile || "").toLowerCase();
          return name.includes(query) || mobile.includes(query);
        })
      : purchases;
    const visible = searched.filter((p) => !HIDDEN_STATUSES.has(p.status));
    const base = statusFilter === "all" ? visible : visible.filter((p) => p.status === statusFilter);
    const sorted = [...base];
    sorted.sort((a, b) => {
      if (sortBy === "updated_asc") return new Date(a.updated_at || 0) - new Date(b.updated_at || 0);
      if (sortBy === "name_asc") return (a.member_name || "").localeCompare(b.member_name || "");
      if (sortBy === "name_desc") return (b.member_name || "").localeCompare(a.member_name || "");
      return new Date(b.updated_at || 0) - new Date(a.updated_at || 0); // updated_desc (default)
    });
    return sorted;
  }, [purchases, statusFilter, sortBy, searchQuery]);

  const statusCounts = useMemo(() => {
    const counts = {};
    for (const p of purchases) {
      if (HIDDEN_STATUSES.has(p.status)) continue;
      counts[p.status] = (counts[p.status] || 0) + 1;
    }
    return counts;
  }, [purchases]);

  const [currentPage, setCurrentPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(filteredPurchases.length / PURCHASES_PAGE_SIZE));

  // Whenever the filter/sort/search inputs change the underlying list, page 1 is the
  // only page guaranteed to still make sense — jumping back avoids landing on a now
  // out-of-range page (e.g. page 4 of a 45-item list that a new search shrinks to 3 items).
  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, sortBy, searchQuery]);

  useEffect(() => {
    setCurrentPage((prev) => Math.min(prev, totalPages));
  }, [totalPages]);

  const paginatedPurchases = useMemo(() => {
    const start = (currentPage - 1) * PURCHASES_PAGE_SIZE;
    return filteredPurchases.slice(start, start + PURCHASES_PAGE_SIZE);
  }, [filteredPurchases, currentPage]);

  const filteredPriceOptions = useMemo(
    () => priceOptions.filter((option) => normalizeProductType(option.productType) === purchaseProductType),
    [priceOptions, purchaseProductType],
  );
  const searchedPriceOptions = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    if (!query) return filteredPriceOptions;
    return filteredPriceOptions.filter((option) => {
      const name = String(option.productName || "").toLowerCase();
      const code = String(option.productCode || "").toLowerCase();
      return name.includes(query) || code.includes(query);
    });
  }, [filteredPriceOptions, productSearch]);
  const selectedPriceOption = useMemo(
    () => priceOptions.find((option) => String(option.priceId) === String(formData.product_price_id)) || null,
    [priceOptions, formData.product_price_id],
  );

  const getSubscriptionInvoiceDefaults = (currentInvoice = invoiceData) => {
    const amount = selectedPriceOption?.totalPayable;
    const invoiceAmount = amount === undefined || amount === null || amount === "" ? "" : String(amount);
    const today = new Date().toISOString().slice(0, 10);
    return {
      ...currentInvoice,
      subtotal: invoiceAmount,
      total_amount: invoiceAmount,
      tax_amount: currentInvoice.tax_amount === "" ? "0" : currentInvoice.tax_amount,
      transport_fee: currentInvoice.transport_fee === "" ? "0" : currentInvoice.transport_fee,
      discount_amount: currentInvoice.discount_amount === "" ? "0" : currentInvoice.discount_amount,
      invoice_date: currentInvoice.invoice_date || today,
      due_date: currentInvoice.due_date || formData.start_date || today,
      status: currentInvoice.status || "unpaid",
    };
  };

  const openAddForm = (memberId) => {
    setFormMode("add");
    setFormError("");
    setEditingPurchase(null);

    const initialFormData = { ...emptyForm, memberId: memberId ?? null };
    const initialProductType = PRODUCT_TYPE_PRODUCT;
    const initialProductSearch = "";
    const initialIncludeInvoice = false;
    const initialInvoiceData = emptyInvoiceFormData(null);
    const initialIncludePayment = false;
    const initialPaymentData = emptyPaymentFormData(null);

    setFormData(initialFormData);
    setPurchaseProductType(initialProductType);
    setProductSearch(initialProductSearch);
    setProductPickerOpen(false);
    setIncludeInvoice(initialIncludeInvoice);
    setInvoiceData(initialInvoiceData);
    setIncludePayment(initialIncludePayment);
    setPaymentData(initialPaymentData);
    formInitialSnapshotRef.current = JSON.stringify({
      formData: initialFormData,
      purchaseProductType: initialProductType,
      productSearch: initialProductSearch,
      includeInvoice: initialIncludeInvoice,
      invoiceData: initialInvoiceData,
      includePayment: initialIncludePayment,
      paymentData: initialPaymentData,
    });
    setFormOpen(true);
  };

  const openEditForm = (purchase) => {
    setFormMode("edit");
    setFormError("");
    setEditingPurchase(purchase);
    setFormMemberName(purchase.member_name || "");
    setFormMemberMobile(purchase.member_mobile || "");

    const initialFormData = {
      id: purchase.id,
      memberId: purchase.member_id ?? null,
      product_price_id: purchase.product_price_id ?? "",
      quantity: purchase.quantity ?? 1,
      unit_price: purchase.unit_price ?? "",
      status: purchase.status ?? "wishlist",
      start_date: toDateInputValue(purchase.start_date),
      end_date: toDateInputValue(purchase.end_date),
    };
    const initialProductType = isSubscriptionProduct(purchase) ? PRODUCT_TYPE_SUBSCRIPTION : PRODUCT_TYPE_PRODUCT;
    const initialProductSearch = [capitalizeFirstLetter(purchase.product_name), purchase.product_code].filter(Boolean).join(" • ");
    setFormData(initialFormData);
    setPurchaseProductType(initialProductType);
    setProductSearch(initialProductSearch);
    setProductPickerOpen(false);

    const inv = purchase.invoice;
    const initialIncludeInvoice = Boolean(inv);
    const initialInvoiceData = inv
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
      : emptyInvoiceFormData(purchase.id);
    setIncludeInvoice(initialIncludeInvoice);
    setInvoiceData(initialInvoiceData);

    const firstPayment = inv?.payments?.[0] || null;
    const initialIncludePayment = Boolean(firstPayment);
    const initialPaymentData = firstPayment
      ? {
          id: firstPayment.id,
          invoice_id: inv.id,
          payment_mode: firstPayment.payment_mode ?? "upi",
          amount: firstPayment.amount ?? "",
          payment_date: toDateInputValue(firstPayment.payment_date) || new Date().toISOString().slice(0, 10),
          status: firstPayment.status ?? "success",
          transaction_id: firstPayment.transaction_id ?? "",
        }
      : emptyPaymentFormData(inv?.id ?? null);
    setIncludePayment(initialIncludePayment);
    setPaymentData(initialPaymentData);

    formInitialSnapshotRef.current = JSON.stringify({
      formData: initialFormData,
      purchaseProductType: initialProductType,
      productSearch: initialProductSearch,
      includeInvoice: initialIncludeInvoice,
      invoiceData: initialInvoiceData,
      includePayment: initialIncludePayment,
      paymentData: initialPaymentData,
    });
    setFormOpen(true);
  };

  const closeForm = () => {
    if (formSaving) return;
    const currentSnapshot = JSON.stringify({
      formData,
      purchaseProductType,
      productSearch,
      includeInvoice,
      invoiceData,
      includePayment,
      paymentData,
    });
    if (currentSnapshot !== formInitialSnapshotRef.current) {
      setConfirmDialog({
        message: "Discard unsaved changes to this purchase?",
        confirmLabel: "Discard",
        onConfirm: () => setFormOpen(false),
      });
      return;
    }
    setFormOpen(false);
  };

  const handlePriceChange = (priceId) => {
    const option = priceOptions.find((o) => String(o.priceId) === String(priceId));
    setFormData((prev) => ({
      ...prev,
      product_price_id: priceId,
      unit_price: option ? option.totalPayable : prev.unit_price,
      end_date:
        purchaseProductType === PRODUCT_TYPE_SUBSCRIPTION
          ? calculateSubscriptionEndDate(prev.start_date, option?.subscription)
          : "",
    }));
    setProductSearch(formatPriceOptionLabel(option));
    setProductPickerOpen(false);
  };

  const handleProductSearchChange = (value) => {
    setProductSearch(value);
    setProductPickerOpen(true);
    setFormData((prev) => ({ ...prev, product_price_id: "", unit_price: "" }));
  };

  const handlePurchaseProductTypeChange = (type) => {
    const normalizedType = normalizeProductType(type);
    setPurchaseProductType(normalizedType);
    setProductSearch("");
    setProductPickerOpen(false);
    setFormData((prev) => ({
      ...prev,
      product_price_id: "",
      unit_price: "",
      start_date: normalizedType === PRODUCT_TYPE_SUBSCRIPTION ? prev.start_date : "",
      end_date: "",
    }));
  };

  const handlePurchaseFormClick = (e) => {
    e.stopPropagation();
    if (productPickerRef.current && !productPickerRef.current.contains(e.target)) {
      setProductPickerOpen(false);
    }
  };

  const handleSubscriptionStartDateChange = (startDate) => {
    setFormData((prev) => ({
      ...prev,
      start_date: startDate,
      end_date: calculateSubscriptionEndDate(startDate, selectedPriceOption?.subscription),
    }));
  };

  useEffect(() => {
    if (!formOpen || purchaseProductType !== PRODUCT_TYPE_SUBSCRIPTION || !formData.start_date) return;
    const calculatedEndDate = calculateSubscriptionEndDate(formData.start_date, selectedPriceOption?.subscription);
    if (calculatedEndDate !== formData.end_date) {
      setFormData((prev) => ({ ...prev, end_date: calculatedEndDate }));
    }
  }, [formOpen, purchaseProductType, formData.start_date, formData.end_date, selectedPriceOption?.subscription]);

  useEffect(() => {
    if (!formOpen || !includeInvoice || purchaseProductType !== PRODUCT_TYPE_SUBSCRIPTION || !selectedPriceOption) return;
    setInvoiceData((prev) => getSubscriptionInvoiceDefaults(prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formOpen, includeInvoice, purchaseProductType, selectedPriceOption?.priceId, selectedPriceOption?.totalPayable]);

  useEffect(() => {
    if (!formOpen || !includeInvoice || purchaseProductType !== PRODUCT_TYPE_SUBSCRIPTION || !formData.start_date) return;
    setInvoiceData((prev) => ({
      ...prev,
      due_date: prev.due_date || formData.start_date,
    }));
  }, [formOpen, includeInvoice, purchaseProductType, formData.start_date]);

  useEffect(() => {
    if (!formOpen || !includePayment || !includeInvoice || purchaseProductType !== PRODUCT_TYPE_SUBSCRIPTION) return;
    setPaymentData((prev) => ({
      ...prev,
      amount: prev.amount || invoiceData.total_amount,
    }));
  }, [formOpen, includePayment, includeInvoice, purchaseProductType, invoiceData.total_amount]);

  // Saves Purchase, and (optionally) Invoice and Payment, as one action: create/update
  // the purchase first so its id exists for the invoice, then the invoice so its id
  // exists for the payment. Renewal is intentionally not part of this — it always
  // extends an existing payment, so it only makes sense once one has been saved.
  const submitForm = async (e) => {
    e.preventDefault();
    const targetMemberId = formData.memberId;
    if (!targetMemberId || !trustId) return;
    if (!formData.product_price_id) {
      setFormError(`Please select a ${purchaseProductType.toLowerCase()}.`);
      return;
    }
    if (purchaseProductType === PRODUCT_TYPE_SUBSCRIPTION && !formData.start_date) {
      setFormError("Please select a subscription start date.");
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
        type: editingPurchase?.type || "order",
        product_price_id: String(formData.product_price_id),
        quantity: purchaseProductType === PRODUCT_TYPE_SUBSCRIPTION ? 1 : Number(formData.quantity) || 1,
        unit_price: formData.unit_price === "" ? null : Number(formData.unit_price),
        status: formData.status,
        start_date:
          purchaseProductType === PRODUCT_TYPE_SUBSCRIPTION && formData.start_date
            ? new Date(formData.start_date).toISOString()
            : null,
        end_date:
          purchaseProductType === PRODUCT_TYPE_SUBSCRIPTION && formData.end_date
            ? new Date(formData.end_date).toISOString()
            : null,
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
          payment_date: paymentData.payment_date || null,
          status: paymentData.status,
          transaction_id: paymentData.transaction_id || null,
        };
        const paymentResult = await api.upsertPurchasePayment(targetMemberId, trustId, paymentPayload);
        if (!paymentResult?.ok) throw new Error(paymentResult?.message || "Failed to save payment.");
      }

      setFormOpen(false);
      await loadAllPurchases();
    } catch (err) {
      setFormError(err.message || "Save failed.");
    } finally {
      setFormSaving(false);
    }
  };

  const handleStatusChange = async (purchase, newStatus) => {
    const targetMemberId = purchase.member_id;
    if (!targetMemberId || !trustId || newStatus === purchase.status) return;
    try {
      const result = await api.upsertPurchase(targetMemberId, trustId, { id: purchase.id, status: newStatus });
      if (!result?.ok) throw new Error(result?.message || "Status update failed.");
      await loadAllPurchases();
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
    const data = emptyRenewalFormData(purchase.product_id, payment.id);
    setSubForm({
      mode: "add",
      memberId: purchase.member_id,
      data,
      initialData: data,
      saving: false,
      error: "",
    });
  };

  const openEditRenewalForm = (purchase, payment, renewal) => {
    const data = {
      id: renewal.id,
      product_id: purchase.product_id,
      payment_id: payment.id,
      old_expiry: toDateInputValue(renewal.old_expiry),
      new_expiry: toDateInputValue(renewal.new_expiry),
      amount: renewal.amount ?? "",
      payment_mode: renewal.payment_mode ?? "upi",
      status: renewal.status ?? "completed",
      remarks: renewal.remarks ?? "",
    };
    setSubForm({
      mode: "edit",
      memberId: purchase.member_id,
      data,
      initialData: data,
      saving: false,
      error: "",
    });
  };

  // Closing (X, overlay click, or Cancel) silently dropped in-progress edits before —
  // a user could tweak a renewal, close without noticing nothing was saved, and then
  // hit "Add Renewal" thinking they still needed to record it, creating a duplicate.
  // Comparing against the snapshot taken when the form opened catches real edits
  // without nagging on an untouched form.
  const closeSubForm = () => {
    if (subForm?.saving) return;
    const isDirty = subForm && JSON.stringify(subForm.data) !== JSON.stringify(subForm.initialData);
    if (isDirty) {
      setConfirmDialog({
        message: "Discard unsaved changes to this renewal?",
        confirmLabel: "Discard",
        onConfirm: () => setSubForm(null),
      });
      return;
    }
    setSubForm(null);
  };

  const closeConfirmDialog = () => {
    setConfirmDialog(null);
  };

  const confirmDialogAction = () => {
    const action = confirmDialog?.onConfirm;
    setConfirmDialog(null);
    action?.();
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
      await loadAllPurchases();
    } catch (err) {
      setSubForm((prev) => ({ ...prev, saving: false, error: err.message || "Save failed." }));
    }
  };

  return (
    <PageShell
      title="Products"
      hideMobileMenu
      headerContent={({ openMobileSidebar }) => (
        <div className="module-page-header" style={themeVars}>
          <button
            type="button"
            className="module-page-back products-back-btn"
            aria-label="Back to products"
            onClick={() => goBack(navigate, "/products")}
          >
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>
          <div className="module-page-copy">
            <p className="purchase-header-eyebrow">Purchases, invoices and payments</p>
            <h2>Purchase Details</h2>
          </div>
          <button
            type="button"
            className="purchase-add-order-btn purchase-add-order-header"
            onClick={() => setAddOrderOpen(true)}
            disabled={!permissions.can_add}
            title={!permissions.can_add ? "You do not have add access for purchases" : ""}
          >
            <Plus size={14} />
            Add order
          </button>
          <button type="button" className="products-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="products-shell purchase-details-shell" style={themeVars}>
        <div className="purchase-filter-bar">
          <button
            type="button"
            className={`purchase-filter-chip ${statusFilter === "all" ? "is-active" : ""}`}
            onClick={() => setStatusFilter("all")}
          >
            All ({Object.values(statusCounts).reduce((a, b) => a + b, 0)})
          </button>
          {STATUS_ORDER.map((key) => {
            const config = STATUS_CONFIG[key];
            return (
              <button
                key={key}
                type="button"
                className={`purchase-filter-chip ${config.className} ${statusFilter === key ? "is-active" : ""}`}
                onClick={() => setStatusFilter(key)}
              >
                {config.label} ({statusCounts[key] || 0})
              </button>
            );
          })}
        </div>

        <div className="purchase-search-sort-row">
          <div className="purchase-search-bar">
            <Search size={15} className="purchase-search-icon" />
            <input
              className="purchase-search-input"
              type="text"
              placeholder="Search by member name, mobile or product"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <label className="purchase-sort-bar">
            <FilterSelect className="purchase-sort-select" value={sortBy} options={SORT_OPTIONS} onChange={setSortBy} ariaLabel="Sort by" />
          </label>

          <button
            type="button"
            className="purchase-add-order-btn purchase-add-order-inline"
            onClick={() => setAddOrderOpen(true)}
            disabled={!permissions.can_add}
          >
            <Plus size={14} />
            Add order
          </button>
        </div>

        {purchasesLoading ? <div className="products-empty">Loading purchases...</div> : null}
        {purchasesError ? <div className="products-error">{purchasesError}</div> : null}

        {!purchasesLoading && !purchasesError && filteredPurchases.length === 0 ? (
          <div className="products-empty">No purchases found for this filter.</div>
        ) : null}

        <div className="purchase-card-grid">
          {paginatedPurchases.map((purchase) => {
            const attrs = formatSelectedAttributes(purchase.selected_attributes);
            const statusClass = STATUS_CONFIG[purchase.status]?.className || "";
            const isOpen = detailsPurchase?.id === purchase.id;
            return (
              <div key={purchase.id} className="purchase-grid-card">
                <div className="purchase-grid-card-row">
                <div className={`purchase-card-icon ${statusClass}`}>
                  <Package size={18} />
                </div>

                <div className="purchase-grid-card-main">
                  <div className="purchase-grid-card-top">
                    {purchase.product_id ? (
                      <button
                        type="button"
                        className="purchase-product-link"
                        title="Open product details"
                        onClick={() => navigate(`/products/detail/${purchase.product_id}`, { state: { returnTo: "/products/purchase-details" } })}
                      >
                        {capitalizeFirstLetter(purchase.product_name) || `Purchase #${purchase.id}`}
                      </button>
                    ) : (
                      <strong>{capitalizeFirstLetter(purchase.product_name) || `Purchase #${purchase.id}`}</strong>
                    )}
                    <StatusBadge status={purchase.status} />
                  </div>
                  <div className="purchase-grid-card-member">
                    <strong>{purchase.member_name || "Unnamed member"}</strong>
                    {purchase.member_mobile ? <span> · {purchase.member_mobile}</span> : null}
                  </div>
                  <div className="purchase-grid-card-meta">
                    Qty {purchase.quantity} · Rs {purchase.amount ?? purchase.unit_price ?? "-"}
                    {attrs ? ` · ${attrs}` : ""}
                  </div>
                </div>

                <div className="purchase-grid-card-side">
                  <div className="purchase-grid-card-status-select">
                    <label>Change status</label>
                    <FilterSelect
                      className="purchase-status-select"
                      value={purchase.status || ""}
                      options={STATUS_SELECT_OPTIONS}
                      onChange={(value) => handleStatusChange(purchase, value)}
                      disabled={!permissions.can_add}
                      ariaLabel="Change status"
                    />
                  </div>

                  <div className="purchase-card-actions">
                    <button
                      type="button"
                      className={`purchase-card-btn ${isOpen ? "is-open" : ""}`}
                      onClick={() => setDetailsPurchase(isOpen ? null : purchase)}
                    >
                      {isOpen ? "Hide" : "Details"}
                    </button>
                    <button
                      type="button"
                      className="purchase-card-btn is-primary"
                      onClick={() => openEditForm(purchase)}
                      disabled={!permissions.can_edit}
                      title={!permissions.can_edit ? "You do not have edit access for purchases" : ""}
                    >
                      Edit
                    </button>
                  </div>
                </div>
                </div>
                {isOpen ? <PurchaseDetailsPanel purchase={purchase} /> : null}
              </div>
            );
          })}
        </div>

        {filteredPurchases.length > 0 ? (
          <div className="purchase-pagination-bar">
            <button
              type="button"
              className="purchase-page-btn"
              onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
              disabled={currentPage === 1}
            >
              ‹ Prev
            </button>
            <span>
              Page {currentPage} of {totalPages}
            </span>
            <button
              type="button"
              className="purchase-page-btn"
              onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
              disabled={currentPage === totalPages}
            >
              Next ›
            </button>
          </div>
        ) : null}
      </section>

      {formOpen ? (
        <div className="purchase-modal-overlay" style={themeVars} onClick={closeForm}>
          <form className="purchase-modal-card" onClick={handlePurchaseFormClick} onSubmit={submitForm}>
            <div className="purchase-modal-head">
              <div className="purchase-modal-title">
                <h3>{formMode === "add" ? "Add purchase" : "Edit purchase"}</h3>
              </div>
              <button type="button" className="purchase-modal-close" onClick={closeForm}>
                <X size={18} />
              </button>
            </div>

            {formError ? <div className="products-error">{formError}</div> : null}

            <label className="purchase-form-field">
              <span>Customer</span>
              <input
                type="text"
                readOnly
                tabIndex={-1}
                className="purchase-readonly-field"
                value={[formMemberName || "Unnamed member", formMemberMobile].filter(Boolean).join(" · ")}
              />
            </label>

            <div className="purchase-type-toggle" role="group" aria-label="Purchase product type">
              {[PRODUCT_TYPE_PRODUCT, PRODUCT_TYPE_SUBSCRIPTION].map((type) => (
                <button
                  key={type}
                  type="button"
                  className={`purchase-type-toggle-btn ${purchaseProductType === type ? "is-active" : ""}`}
                  onClick={() => handlePurchaseProductTypeChange(type)}
                >
                  {type}
                </button>
              ))}
            </div>

            <label className="purchase-form-field">
              <span>{purchaseProductType}</span>
              <div className="purchase-product-picker" ref={productPickerRef}>
                <input
                  type="search"
                  value={productSearch}
                  placeholder={`Search ${purchaseProductType.toLowerCase()} by name or code`}
                  onChange={(e) => handleProductSearchChange(e.target.value)}
                  onFocus={() => setProductPickerOpen(true)}
                  required
                />
                {productPickerOpen ? (
                  <div className="purchase-product-picker-menu">
                    {searchedPriceOptions.length === 0 ? (
                      <div className="purchase-product-picker-empty">
                        No {purchaseProductType.toLowerCase()} found{productSearch.trim() ? ` for "${productSearch.trim()}"` : ""}.
                      </div>
                    ) : (
                      searchedPriceOptions.slice(0, PRODUCT_PICKER_MATCH_LIMIT).map((option) => (
                        <button
                          key={option.priceId}
                          type="button"
                          className={`purchase-product-picker-option ${
                            String(formData.product_price_id) === String(option.priceId) ? "is-selected" : ""
                          }`}
                          onClick={() => handlePriceChange(option.priceId)}
                        >
                          <strong>{capitalizeFirstLetter(option.productName)}</strong>
                          <span>
                            {option.productCode ? `Code: ${option.productCode} • ` : ""}
                            Rs {option.totalPayable}
                            {normalizeProductType(option.productType) === PRODUCT_TYPE_SUBSCRIPTION && option.billingType
                              ? ` • ${formatBillingCycle(option.billingType)}`
                              : ""}
                            {option.subscription ? ` • ${formatSubscriptionDuration(option.subscription)}` : ""}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                ) : null}
              </div>
              {filteredPriceOptions.length === 0 ? (
                <small>No {purchaseProductType.toLowerCase()}s found for this trust.</small>
              ) : productPickerOpen && searchedPriceOptions.length > PRODUCT_PICKER_MATCH_LIMIT ? (
                <small>Showing first {PRODUCT_PICKER_MATCH_LIMIT} matches. Type more to narrow the list.</small>
              ) : null}
            </label>

            {purchaseProductType === PRODUCT_TYPE_PRODUCT ? (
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
            ) : null}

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
              <FilterSelect value={formData.status} options={STATUS_SELECT_OPTIONS} onChange={(value) => setFormData((prev) => ({ ...prev, status: value }))} ariaLabel="Status" />
            </label>

            {purchaseProductType === PRODUCT_TYPE_SUBSCRIPTION ? (
              <div className="purchase-form-row">
                <label className="purchase-form-field">
                  <span>Start Date</span>
                  <input
                    type="date"
                    value={formData.start_date}
                    onChange={(e) => handleSubscriptionStartDateChange(e.target.value)}
                    onClick={(e) => e.currentTarget.showPicker?.()}
                    required
                  />
                </label>
                <label className="purchase-form-field">
                  <span>End Date</span>
                  <input
                    type="date"
                    value={formData.end_date}
                    readOnly
                    title="Calculated from the selected subscription duration"
                  />
                  <small>
                    {selectedPriceOption?.subscription
                      ? `Calculated from ${formatSubscriptionDuration(selectedPriceOption.subscription)}`
                      : "Select a subscription to calculate this."}
                  </small>
                </label>
              </div>
            ) : null}

            <div className="purchase-subsection">
              <label className="purchase-toggle-row">
                <input
                  type="checkbox"
                  className="purchase-switch"
                  checked={includeInvoice}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIncludeInvoice(checked);
                    if (checked && purchaseProductType === PRODUCT_TYPE_SUBSCRIPTION && selectedPriceOption) {
                      setInvoiceData((prev) => getSubscriptionInvoiceDefaults(prev));
                    }
                    if (!checked) setIncludePayment(false);
                  }}
                />
                <span className="purchase-toggle-icon is-invoice"><Receipt size={14} /></span>
                <span className="purchase-toggle-copy">
                  <strong>Add invoice</strong>
                  <small>Optional</small>
                </span>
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
                        onClick={(e) => e.currentTarget.showPicker?.()}
                        required
                      />
                    </label>
                    <label className="purchase-form-field">
                      <span>Due Date</span>
                      <input
                        type="date"
                        value={invoiceData.due_date}
                        onChange={(e) => setInvoiceData((prev) => ({ ...prev, due_date: e.target.value }))}
                        onClick={(e) => e.currentTarget.showPicker?.()}
                        required
                      />
                    </label>
                  </div>
                  <label className="purchase-form-field">
                    <span>Status</span>
                    <FilterSelect value={invoiceData.status} options={INVOICE_STATUS_SELECT} onChange={(value) => setInvoiceData((prev) => ({ ...prev, status: value }))} ariaLabel="Invoice status" />
                  </label>
                </>
              ) : null}
            </div>

            <div className="purchase-subsection">
              <label className={`purchase-toggle-row ${!includeInvoice ? "is-disabled" : ""}`}>
                <input
                  type="checkbox"
                  className="purchase-switch"
                  checked={includePayment}
                  disabled={!includeInvoice}
                  onChange={(e) => setIncludePayment(e.target.checked)}
                />
                <span className="purchase-toggle-icon is-payment"><CreditCard size={14} /></span>
                <span className="purchase-toggle-copy">
                  <strong>Add payment</strong>
                  <small>{includeInvoice ? "Optional" : "Add invoice details first"}</small>
                </span>
              </label>

              {includePayment ? (
                <>
                  <label className="purchase-form-field">
                    <span>Payment Mode</span>
                    <FilterSelect value={paymentData.payment_mode} options={PAYMENT_MODE_SELECT} onChange={(value) => setPaymentData((prev) => ({ ...prev, payment_mode: value }))} ariaLabel="Payment mode" />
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
                    <span>Payment Date</span>
                    <input
                      type="date"
                      value={paymentData.payment_date}
                      onChange={(e) => setPaymentData((prev) => ({ ...prev, payment_date: e.target.value }))}
                      onClick={(e) => e.currentTarget.showPicker?.()}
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
                    <FilterSelect value={paymentData.status} options={PAYMENT_STATUS_SELECT} onChange={(value) => setPaymentData((prev) => ({ ...prev, status: value }))} ariaLabel="Payment status" />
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
                          disabled={!permissions.can_add}
                          title={!permissions.can_add ? "You do not have add access for purchases" : ""}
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

            <div className="purchase-modal-footer">
              <span className={`purchase-modal-hint ${formData.product_price_id ? "is-ready" : ""}`}>
                {formData.product_price_id
                  ? "Ready to save"
                  : purchaseProductType === PRODUCT_TYPE_SUBSCRIPTION
                    ? "Select a subscription"
                    : "Add the product name"}
              </span>
              <button type="button" className="purchase-card-btn" onClick={closeForm}>
                Cancel
              </button>
              <button
                type="submit"
                className="purchase-card-btn is-primary purchase-save-btn"
                disabled={formSaving || !formData.product_price_id || (formMode === "add" ? !permissions.can_add : !permissions.can_edit)}
                title={
                  (formMode === "add" ? !permissions.can_add : !permissions.can_edit)
                    ? `You do not have ${formMode === "add" ? "add" : "edit"} access for purchases`
                    : ""
                }
              >
                {formSaving ? "Saving..." : formMode === "add" ? "Add purchase" : "Save changes"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {subForm ? (
        <div className="purchase-modal-overlay" style={themeVars} onClick={closeSubForm}>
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
                  onClick={(e) => e.currentTarget.showPicker?.()}
                />
              </label>
              <label className="purchase-form-field">
                <span>New Expiry</span>
                <input
                  type="date"
                  value={subForm.data.new_expiry}
                  onChange={(e) => updateSubFormField("new_expiry", e.target.value)}
                  onClick={(e) => e.currentTarget.showPicker?.()}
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
              <FilterSelect value={subForm.data.payment_mode} options={PAYMENT_MODE_SELECT} onChange={(value) => updateSubFormField("payment_mode", value)} ariaLabel="Payment mode" />
            </label>
            <label className="purchase-form-field">
              <span>Status</span>
              <FilterSelect value={subForm.data.status} options={RENEWAL_STATUS_SELECT} onChange={(value) => updateSubFormField("status", value)} ariaLabel="Status" />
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
              <button
                type="submit"
                className="products-action-btn"
                disabled={subForm.saving || !permissions.can_add}
                title={!permissions.can_add ? "You do not have add access for purchases" : ""}
              >
                {subForm.saving ? "Saving..." : subForm.mode === "add" ? "Add" : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {addOrderOpen ? (
        <div className="purchase-modal-overlay" style={themeVars} onClick={closeAddOrderModal}>
          <div className="purchase-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="purchase-modal-head">
              <div className="purchase-modal-title">
                <h3>Add order</h3>
                <p>Step 1 of 2 · Choose a member</p>
              </div>
              <button type="button" className="purchase-modal-close" onClick={closeAddOrderModal}>
                <X size={18} />
              </button>
            </div>

            <div className="purchase-addorder-search-row">
              <div className="purchase-search-bar">
                <Search size={15} className="purchase-search-icon" />
                <input
                  className="purchase-search-input"
                  type="search"
                  placeholder="Member name or mobile number"
                  value={addOrderMobile}
                  onChange={(e) => handleAddOrderInputChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleAddOrderSearch();
                  }}
                  autoFocus
                />
              </div>
            </div>

            <div className={`purchase-addorder-results ${addOrderMobile.trim().length >= ADD_ORDER_SEARCH_MIN_LENGTH ? "is-searching-list" : ""}`}>
                <div className="purchase-addorder-results-head">
                  <span>
                    {addOrderSearching && addOrderMembers.length === 0
                      ? "Loading members..."
                      : addOrderError
                        ? "Unable to load members"
                        : `${addOrderTotal} member${addOrderTotal === 1 ? "" : "s"} found`}
                  </span>
                  <span>
                    {addOrderSearching && addOrderMembers.length === 0
                      ? "Page - of -"
                      : `Page ${addOrderPage} of ${addOrderTotalPages}`}
                  </span>
                </div>
                <div className="purchase-list purchase-addorder-list">
                  {addOrderSearching && addOrderMembers.length === 0 ? (
                    Array.from({ length: ADD_ORDER_PAGE_SIZE }).map((_, index) => (
                      <div key={`add-order-skeleton-${index}`} className="purchase-member-card purchase-member-card-skeleton">
                        <div>
                          <span className="purchase-skeleton-line purchase-skeleton-name" />
                          <span className="purchase-skeleton-line purchase-skeleton-meta" />
                        </div>
                        <span className="purchase-skeleton-button" />
                      </div>
                    ))
                  ) : addOrderError ? (
                    <div className="products-error">{addOrderError}</div>
                  ) : addOrderMembers.length > 0 ? (
                    addOrderMembers.map((member) => (
                  <div key={member.id} className="purchase-member-card">
                    <span className="purchase-member-avatar">{(member.name || "?").trim().charAt(0).toUpperCase()}</span>
                    <div className="purchase-member-info">
                      <strong>{member.name || "Unnamed member"}</strong>
                      <p>
                        {member.mobile}
                        {member.isHomeTrust ? " · My Member" : " · Other Trust"}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="purchase-card-btn is-primary"
                      onClick={() => selectAddOrderMember(member)}
                      disabled={!permissions.can_add}
                      title={!permissions.can_add ? "You do not have add access for purchases" : ""}
                    >
                      Create order
                    </button>
                  </div>
                    ))
                  ) : addOrderSearchedEmpty ? (
                    <div className="product-empty-line">No member found for this search yet.</div>
                  ) : null}
                </div>
                <div className="purchase-addorder-pagination">
                  <button
                    type="button"
                    className="purchase-page-btn"
                    disabled={addOrderSearching || addOrderPage <= 1}
                    onClick={() => setAddOrderPage((page) => Math.max(1, page - 1))}
                  >
                    Previous
                  </button>
                  <span>
                    {addOrderSearching && addOrderMembers.length === 0 ? "- / -" : `${addOrderPage} / ${addOrderTotalPages}`}
                  </span>
                  <button
                    type="button"
                    className="purchase-page-btn"
                    disabled={addOrderSearching || addOrderPage >= addOrderTotalPages}
                    onClick={() => setAddOrderPage((page) => Math.min(addOrderTotalPages, page + 1))}
                  >
                    Next
                  </button>
                </div>
            </div>
          </div>
        </div>
      ) : null}

      {addOrderNotFound ? (
        <div className="purchase-modal-overlay" style={themeVars} onClick={() => setAddOrderNotFound(false)}>
          <div className="purchase-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="purchase-modal-head">
              <h3>No Member Found</h3>
            </div>
            <p className="purchase-not-registered-text">
              No member matches this search for this trust. Please add them as a member first.
            </p>
            <div className="purchase-card-actions">
              <button type="button" className="products-mini-btn" onClick={() => setAddOrderNotFound(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="products-action-btn"
                onClick={() => {
                  closeAddOrderModal();
                  navigate("/member-details");
                }}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {confirmDialog ? (
        <div className="purchase-confirm-overlay" onClick={closeConfirmDialog}>
          <div className="purchase-confirm-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h3>Unsaved changes</h3>
            <p>{confirmDialog.message}</p>
            <div className="purchase-confirm-actions">
              <button type="button" className="products-action-btn purchase-action-secondary" onClick={closeConfirmDialog}>
                Cancel
              </button>
              <button type="button" className="products-action-btn" onClick={confirmDialogAction}>
                {confirmDialog.confirmLabel || "Confirm"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </PageShell>
  );
}

export default PurchaseDetailsPage;
