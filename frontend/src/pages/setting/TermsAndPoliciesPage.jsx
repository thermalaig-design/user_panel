import { ArrowLeft, Loader2, Menu, Pencil, Save, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import {
  fetchTrustPanelDetails,
  updateTrustPrivacyPolicy,
  updateTrustTermsAndConditions
} from "../../services/trustService";
import { getCachedPageData, setCachedPageData } from "../../lib/trustPageDataCache";
import "./TermsAndPoliciesPage.css";
import { goBack } from "../../utils/navigation";

const TERMS_PAGE_CACHE_NS = "terms-and-policies-page";

function getSelectedTrustId() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    return String(JSON.parse(raw || "null")?.id || "").trim();
  } catch {
    return "";
  }
}

function PolicyDocumentCard({ title, trustId, value, onSave, addLabel, placeholder, emptyLabel }) {
  const [draft, setDraft] = useState(value);
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isEditing) setDraft(value);
  }, [value, isEditing]);

  const startEdit = () => {
    setDraft(value);
    setError("");
    setIsEditing(true);
  };

  const cancelEdit = () => {
    setDraft(value);
    setError("");
    setIsEditing(false);
  };

  const canSave = draft.trim() !== value.trim();

  const handleSave = async () => {
    if (!trustId || saving || !canSave) return;
    setSaving(true);
    setError("");
    try {
      await onSave(draft.trim());
      setIsEditing(false);
    } catch (err) {
      setError(err.message || `Unable to save ${title.toLowerCase()}.`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="terms-policies-card">
      <div className="terms-policies-card-head">
        <h3>{title}</h3>
        {!isEditing ? (
          <button type="button" className="terms-policies-edit-btn" onClick={startEdit} disabled={!trustId}>
            <Pencil size={15} />
            {value ? "Edit" : addLabel}
          </button>
        ) : (
          <div className="terms-policies-edit-actions">
            <button type="button" className="terms-policies-cancel-btn" onClick={cancelEdit} disabled={saving}>
              <X size={15} />
              Cancel
            </button>
            <button type="button" className="terms-policies-save-btn" onClick={handleSave} disabled={!canSave || saving}>
              {saving ? <Loader2 className="terms-policies-spin" size={15} /> : <Save size={15} />}
              {saving ? "Saving..." : "Save"}
            </button>
          </div>
        )}
      </div>

      {error ? <div className="terms-policies-alert">{error}</div> : null}

      {isEditing ? (
        <textarea
          className="terms-policies-textarea"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={placeholder}
          rows={14}
          autoFocus
        />
      ) : value ? (
        <div className="terms-policies-text">{value}</div>
      ) : (
        <div className="terms-policies-empty">{emptyLabel}</div>
      )}
    </div>
  );
}

function TermsAndPoliciesPage() {
  const navigate = useNavigate();
  const trustId = getSelectedTrustId();
  const [terms, setTerms] = useState("");
  const [privacyPolicy, setPrivacyPolicy] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (!trustId) {
      setLoading(false);
      return undefined;
    }

    const cached = getCachedPageData(TERMS_PAGE_CACHE_NS, trustId);
    if (cached) {
      setTerms(cached.terms_and_conditions || "");
      setPrivacyPolicy(cached.privacy_policy || "");
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    fetchTrustPanelDetails(trustId)
      .then((trust) => {
        if (cancelled) return;
        setTerms(trust.terms_and_conditions || "");
        setPrivacyPolicy(trust.privacy_policy || "");
        setCachedPageData(TERMS_PAGE_CACHE_NS, trustId, trust);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err.message || "Unable to load terms and policies.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [trustId]);

  const handleSaveTerms = async (nextValue) => {
    const trust = await updateTrustTermsAndConditions(trustId, nextValue);
    setTerms(trust.terms_and_conditions || "");
    setCachedPageData(TERMS_PAGE_CACHE_NS, trustId, { terms_and_conditions: trust.terms_and_conditions, privacy_policy: privacyPolicy });
  };

  const handleSavePrivacyPolicy = async (nextValue) => {
    const trust = await updateTrustPrivacyPolicy(trustId, nextValue);
    setPrivacyPolicy(trust.privacy_policy || "");
    setCachedPageData(TERMS_PAGE_CACHE_NS, trustId, { terms_and_conditions: terms, privacy_policy: trust.privacy_policy });
  };

  return (
    <PageShell
      title="Terms and Policies"
      headerContent={({ openMobileSidebar }) => (
        <div className="terms-policies-header module-page-header">
          <button type="button" className="module-page-back" onClick={() => goBack(navigate, "/setting")} aria-label="Back to settings">
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Terms and Policies</h2>
            <p>Review and update the terms and privacy policy for this app</p>
          </div>
          <button type="button" className="terms-policies-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="terms-policies-shell">
        {loadError ? <div className="terms-policies-alert">{loadError}</div> : null}

        {loading ? (
          <div className="terms-policies-loader">
            <Loader2 className="terms-policies-spin" size={28} />
            <span>Loading terms and policies...</span>
          </div>
        ) : (
          <>
            <PolicyDocumentCard
              title="Terms and Conditions"
              trustId={trustId}
              value={terms}
              onSave={handleSaveTerms}
              addLabel="Add Terms"
              placeholder="Enter the terms and conditions for this app..."
              emptyLabel="Terms and conditions content has not been added yet."
            />
            <PolicyDocumentCard
              title="Privacy Policy"
              trustId={trustId}
              value={privacyPolicy}
              onSave={handleSavePrivacyPolicy}
              addLabel="Add Privacy Policy"
              placeholder="Enter the privacy policy for this app..."
              emptyLabel="Privacy policy content has not been added yet."
            />
          </>
        )}
      </section>
    </PageShell>
  );
}

export default TermsAndPoliciesPage;
