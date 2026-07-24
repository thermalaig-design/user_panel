import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChevronDown, ChevronRight, CreditCard, Receipt, RefreshCw, Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { api } from "../../lib/apiClient";
import "./ProductsPage.css";
import "./PurchaseDetailsPage.css";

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

function formatSubscriptionDuration(sub) {
  if (!sub) return "-";
  const unit = String(sub.duration_unit || "").toLowerCase();
  if (unit === "lifetime") return "Lifetime";
  if (unit === "custom" && sub.custom_duration_days) return `${sub.custom_duration_days} day(s)`;
  if (sub.duration && unit) return `${sub.duration} ${unit.replace(/_/g, " ")}`;
  return "-";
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

  const [expandedIds, setExpandedIds] = useState(() => new Set());

  useEffect(() => {
    const syncTrust = () => setSelectedTrust(readSelectedTrust());
    syncTrust();
    window.addEventListener("storage", syncTrust);
    return () => window.removeEventListener("storage", syncTrust);
  }, []);

  const handleSearch = async () => {
    if (!mobileInput.trim() || !trustId) return;
    setSearching(true);
    setSearchError("");
    setMember(null);
    setPurchases([]);
    setSearchedOnce(true);
    try {
      const result = await api.searchMemberByMobile(mobileInput.trim(), trustId);
      if (!result?.ok) throw new Error(result?.message || "Search failed.");
      if (!result.member) {
        setMember(null);
      } else {
        setMember(result.member);
        setPurchasesLoading(true);
        setPurchasesError("");
        try {
          const purchaseResult = await api.getMemberPurchases(result.member.id, trustId);
          if (!purchaseResult?.ok) throw new Error(purchaseResult?.message || "Failed to load purchases.");
          setPurchases(purchaseResult.purchases || []);
        } catch (e) {
          setPurchasesError(e.message || "Failed to load purchases.");
        } finally {
          setPurchasesLoading(false);
        }
      }
    } catch (e) {
      setSearchError(e.message || "Search failed.");
    } finally {
      setSearching(false);
    }
  };

  const toggleExpand = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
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
            onChange={(e) => setMobileInput(e.target.value)}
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
        ) : null}

        {member ? (
          <>
            <div className="purchase-member-card">
              <div>
                <strong>{member.name || "Unnamed member"}</strong>
                <p>
                  {member.mobile}
                  {member.email ? ` • ${member.email}` : ""}
                </p>
              </div>
            </div>

            {purchasesLoading ? <div className="products-empty">Loading purchases...</div> : null}
            {purchasesError ? <div className="products-error">{purchasesError}</div> : null}

            {!purchasesLoading && !purchasesError && purchases.length === 0 ? (
              <div className="products-empty">No purchases found for this member.</div>
            ) : null}

            <div className="purchase-list">
              {purchases.map((purchase) => {
                const isOpen = expandedIds.has(purchase.id);
                return (
                  <div key={purchase.id} className="purchase-card">
                    <button type="button" className="purchase-card-head" onClick={() => toggleExpand(purchase.id)}>
                      {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      <div className="purchase-card-title">
                        <strong>{purchase.product_name || `Purchase #${purchase.id}`}</strong>
                        <span>
                          {purchase.type} • Qty {purchase.quantity} • Rs {purchase.amount ?? purchase.unit_price ?? "-"}
                        </span>
                      </div>
                      <span className="products-status-pill is-active">{purchase.status || "-"}</span>
                    </button>

                    {isOpen ? (
                      <div className="purchase-card-body">
                        <div className="purchase-detail-row">
                          <span>Start Date</span>
                          <strong>{formatDate(purchase.start_date)}</strong>
                        </div>
                        <div className="purchase-detail-row">
                          <span>End Date</span>
                          <strong>{formatDate(purchase.end_date)}</strong>
                        </div>

                        {purchase.subscription_plan ? (
                          <div className="purchase-subsection">
                            <h4>
                              <RefreshCw size={13} /> Subscription Plan
                            </h4>
                            <div className="purchase-detail-row">
                              <span>Duration</span>
                              <strong>{formatSubscriptionDuration(purchase.subscription_plan)}</strong>
                            </div>
                            <div className="purchase-detail-row">
                              <span>Auto Renewal</span>
                              <strong>{purchase.subscription_plan.auto_renewal ? "Yes" : "No"}</strong>
                            </div>
                          </div>
                        ) : null}

                        {purchase.invoice ? (
                          <div className="purchase-subsection">
                            <h4>
                              <Receipt size={13} /> Invoice
                            </h4>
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
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </>
        ) : null}
      </section>
    </PageShell>
  );
}

export default PurchaseDetailsPage;
