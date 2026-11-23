import { useEffect, useMemo, useState } from "react";
import { Building2, ChevronLeft, Menu, Mail, Pencil, Phone, Plus, Search, Trash2, UserRound } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import {
  createContactTrust,
  deleteContactTrust,
  fetchContactTrust,
  updateContactTrust
} from "../../services/contactTrustService";
import { peekCachedQuery, primeCachedQuery } from "../../utils/responseCache";
import { readableTextOn } from "../../utils/loaderTheme";
import { useLoaderColor } from "../../utils/useLoaderColor";
import "./ContactUsPage.css";
import { goBack } from "../../utils/navigation";

const initialForm = {
  facilityName: "",
  contactNumber: "",
  emailId: "",
  contactPerson: ""
};
const CONTACT_NUMBER_LENGTH = 10;
const DEFAULT_PERMISSIONS = { can_view: true, can_add: true, can_edit: true, can_delete: true };
const CONTACT_TRUST_CACHE_TTL_MS = 15 * 60 * 1000;

function getSelectedTrustId() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return "";
    return JSON.parse(raw)?.id || "";
  } catch {
    return "";
  }
}

function formatDate(rawDate) {
  if (!rawDate) return "-";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  }).format(new Date(rawDate));
}

function onlyDigits(value) {
  return String(value || "").replace(/\D+/g, "");
}

function isValidContactNumber(value) {
  return new RegExp(`^\\d{${CONTACT_NUMBER_LENGTH}}$`).test(String(value || "").trim());
}

function ContactUsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const trustId = useMemo(() => getSelectedTrustId(), []);
  const userId = useMemo(() => String(localStorage.getItem("userId") || "").trim(), []);
  const isCreateRoute = location.pathname === "/contact-us/create_contact";
  const isEditRoute = location.pathname === "/contact-us/edit_details";
  const isFormRoute = isCreateRoute || isEditRoute;
  const editId = new URLSearchParams(location.search).get("id") || "";
  const cachedPayload = useMemo(() => peekCachedQuery(`contact-trust:list:${trustId}:${userId}`), [trustId, userId]);
  const [contacts, setContacts] = useState(() => cachedPayload?.data || []);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(() => !cachedPayload);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [contactNumberError, setContactNumberError] = useState("");
  const [editingContact, setEditingContact] = useState(null);
  const [formState, setFormState] = useState(initialForm);
  const [permissions, setPermissions] = useState(() => cachedPayload?.permissions || DEFAULT_PERMISSIONS);
  const themeColor = useLoaderColor();

  // Save stays disabled until the required facility name is in (and any number typed is valid).
  const hasFacilityName = Boolean(formState.facilityName.trim());
  const numberOk = !formState.contactNumber || isValidContactNumber(formState.contactNumber);
  const canEditOrAdd = editingContact ? permissions.can_edit : permissions.can_add;
  const canSave = hasFacilityName && numberOk && !saving && canEditOrAdd;
  const saveHint = !hasFacilityName
    ? "Add the facility name to continue"
    : !numberOk
      ? "Contact number must be 10 digits"
      : "Ready to save";
  const createBtnStyle = themeColor ? { background: themeColor, color: readableTextOn(themeColor) } : undefined;
  const saveStyle = themeColor && canSave ? { background: themeColor, color: readableTextOn(themeColor) } : undefined;

  const loadContacts = async () => {
    console.info("[contact][load] start", {
      trustId,
      userId,
      cached: Boolean(cachedPayload)
    });
    if (!trustId) {
      setContacts([]);
      setLoading(false);
      setError("Trust select nahi hua hai. Pehle trust select karo.");
      console.warn("[contact][load] blocked because trustId is empty", { userId });
      return;
    }

    try {
      if (!cachedPayload) {
        setLoading(true);
      }
      setError("");
      const payload = await fetchContactTrust(trustId, userId);
      console.info("[contact][load] response", {
        trustId,
        userId,
        count: Array.isArray(payload.data) ? payload.data.length : 0,
        permissions: payload.permissions || null
      });
      setContacts(payload.data || []);
      setPermissions(payload.permissions || DEFAULT_PERMISSIONS);
      primeCachedQuery(
        `contact-trust:list:${trustId}:${userId}`,
        {
          data: payload.data || [],
          permissions: payload.permissions || DEFAULT_PERMISSIONS
        },
        CONTACT_TRUST_CACHE_TTL_MS
      );
    } catch (err) {
      setError(err.message || "Failed to load contact details");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadContacts();
  }, [trustId, userId]);

  const filteredContacts = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return contacts;

    return contacts.filter((item) =>
      [item.facility_name, item.contact_person, item.contact_number, item.email_id]
        .map((value) => String(value || "").toLowerCase())
        .some((value) => value.includes(query))
    );
  }, [contacts, search]);

  const openCreateForm = () => {
    if (!permissions.can_add) return;
    setEditingContact(null);
    setFormState(initialForm);
    setContactNumberError("");
    setError("");
    navigate("/contact-us/create_contact");
  };

  const openEditForm = (contact) => {
    if (!permissions.can_edit) return;
    navigate(`/contact-us/edit_details?id=${contact.id}`);
  };

  const closeForm = () => {
    if (saving) return;
    setEditingContact(null);
    setFormState(initialForm);
    setContactNumberError("");
    setError("");
    goBack(navigate, "/contact-us");
  };

  useEffect(() => {
    if (!isCreateRoute || permissions.can_add) return;
    navigate("/contact-us", { replace: true });
  }, [isCreateRoute, navigate, permissions.can_add]);

  useEffect(() => {
    if (!isEditRoute || permissions.can_edit) return;
    navigate("/contact-us", { replace: true });
  }, [isEditRoute, navigate, permissions.can_edit]);

  useEffect(() => {
    if (!isFormRoute) return;
    if (isCreateRoute && !permissions.can_add) {
      navigate("/contact-us", { replace: true });
      return;
    }
    if (isEditRoute && !permissions.can_edit) {
      navigate("/contact-us", { replace: true });
    }
  }, [isCreateRoute, isEditRoute, isFormRoute, navigate, permissions.can_add, permissions.can_edit]);

  useEffect(() => {
    if (!isFormRoute) {
      setEditingContact(null);
      setFormState(initialForm);
      setContactNumberError("");
      return;
    }

    if (isCreateRoute) {
      setEditingContact(null);
      setFormState(initialForm);
      setContactNumberError("");
      return;
    }

    if (!isEditRoute || !editId || loading) return;
    const contact = contacts.find((item) => String(item.id) === String(editId));
    if (!contact) return;

    setEditingContact(contact);
    setFormState({
      facilityName: contact.facility_name || "",
      contactNumber: contact.contact_number || "",
      emailId: contact.email_id || "",
      contactPerson: contact.contact_person || ""
    });
    setContactNumberError("");
    setError("");
  }, [contacts, editId, isCreateRoute, isEditRoute, isFormRoute, loading]);

  const handleContactNumberChange = (value) => {
    const digitsOnly = onlyDigits(value).slice(0, CONTACT_NUMBER_LENGTH);
    setFormState((prev) => ({ ...prev, contactNumber: digitsOnly }));

    if (!digitsOnly) {
      setContactNumberError("");
      return;
    }

    setContactNumberError(
      isValidContactNumber(digitsOnly) ? "" : `Contact number must be exactly ${CONTACT_NUMBER_LENGTH} digits.`
    );
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if ((!editingContact && !permissions.can_add) || (editingContact && !permissions.can_edit)) {
      navigate("/contact-us", { replace: true });
      setError("");
      return;
    }
    const facilityName = formState.facilityName.trim();

    if (!facilityName) {
      setError("Facility name is required");
      return;
    }

    const contactNumber = onlyDigits(formState.contactNumber);
    if (contactNumber && !isValidContactNumber(contactNumber)) {
      setContactNumberError(`Contact number must be exactly ${CONTACT_NUMBER_LENGTH} digits.`);
      setError("Please fix contact number before saving.");
      return;
    }

    try {
      setSaving(true);
      setError("");
      const payload = {
        trustId,
        userId,
        facilityName,
        contactNumber,
        emailId: formState.emailId.trim(),
        contactPerson: formState.contactPerson.trim()
      };

      if (editingContact?.id) {
        await updateContactTrust(editingContact.id, payload);
      } else {
        await createContactTrust(payload);
      }

      await loadContacts();
      navigate("/contact-us");
      setEditingContact(null);
      setFormState(initialForm);
      setContactNumberError("");
    } catch (err) {
      setError(err.message || "Failed to save contact");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (contact) => {
    const shouldDelete = window.confirm(`Delete contact for "${contact.facility_name || "this facility"}"?`);
    if (!shouldDelete) return;

    try {
      setSaving(true);
      setError("");
      await deleteContactTrust(contact.id, trustId, userId);
      setContacts((prev) => {
        const nextContacts = prev.filter((item) => item.id !== contact.id);
        primeCachedQuery(
          `contact-trust:list:${trustId}:${userId}`,
          {
            data: nextContacts,
            permissions
          },
          CONTACT_TRUST_CACHE_TTL_MS
        );
        return nextContacts;
      });
    } catch (err) {
      setError(err.message || "Failed to delete contact");
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageShell showAppSwitcher
      title="Contact Us"
      headerContent={({ openMobileSidebar }) => (
        <div className="contact-header module-page-header ct3-header">
          <button
            type="button"
            className="contact-back-btn module-page-back ct3-back"
            aria-label="Go back"
            onClick={() => {
              if (isFormRoute) {
                closeForm();
                return;
              }
              goBack(navigate, "/setting");
            }}
          >
            <ChevronLeft size={18} />
          </button>
          <div className="module-page-copy ct3-title">
            <h2>Contact us</h2>
          </div>
          {!isFormRoute ? (
            <button
              type="button"
              className="ct3-create"
              style={createBtnStyle}
              onClick={openCreateForm}
              disabled={saving || !trustId || !permissions.can_add}
              title={!permissions.can_add ? "You do not have add access for contact us" : ""}
            >
              <Plus size={14} />
              <span>Create contact</span>
            </button>
          ) : null}
          <button type="button" className="contact-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="contact-page">
        {error ? <p className="contact-state error">{error}</p> : null}

        {isFormRoute ? (
          <form className="ct2-card" onSubmit={handleSubmit}>
            <div className="ct2-body">
              <div className="ct2-head">
                <span className="ct2-head-icon" aria-hidden="true">
                  <Building2 size={18} />
                </span>
                <div>
                  <h3>{editingContact ? "Edit contact" : "Add a contact"}</h3>
                  <p>
                    Members will see this <em>on your Contact us page.</em>
                  </p>
                </div>
              </div>

              <label className="ct2-field">
                <span>
                  Facility name <b>*</b>
                </span>
                <input
                  type="text"
                  placeholder="e.g. Head office"
                  value={formState.facilityName}
                  onChange={(event) => setFormState((prev) => ({ ...prev, facilityName: event.target.value }))}
                />
              </label>

              <div className="ct2-row">
                <label className="ct2-field">
                  <span>
                    Contact person <i>(optional)</i>
                  </span>
                  <div className="ct2-input">
                    <UserRound size={14} />
                    <input
                      type="text"
                      placeholder="Who should members ask for?"
                      value={formState.contactPerson}
                      onChange={(event) => setFormState((prev) => ({ ...prev, contactPerson: event.target.value }))}
                    />
                  </div>
                </label>
                <label className="ct2-field">
                  <span>
                    Contact number <i>(optional)</i>
                  </span>
                  <div className={contactNumberError ? "ct2-input invalid" : "ct2-input"}>
                    <b className="ct2-prefix">+91</b>
                    <input
                      type="tel"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={CONTACT_NUMBER_LENGTH}
                      placeholder="10-digit number"
                      value={formState.contactNumber}
                      aria-invalid={contactNumberError ? "true" : "false"}
                      onChange={(event) => handleContactNumberChange(event.target.value)}
                    />
                  </div>
                  {contactNumberError ? <small className="ct2-warn">{contactNumberError}</small> : null}
                </label>
              </div>

              <div className="ct2-row">
                <label className="ct2-field">
                  <span>
                    Email ID <i>(optional)</i>
                  </span>
                  <div className="ct2-input">
                    <Mail size={14} />
                    <input
                      type="email"
                      placeholder="name@example.com"
                      value={formState.emailId}
                      onChange={(event) => setFormState((prev) => ({ ...prev, emailId: event.target.value }))}
                    />
                  </div>
                </label>
              </div>
            </div>

            <div className="ct2-foot">
              <span className={canSave ? "ct2-hint ready" : "ct2-hint"}>{saveHint}</span>
              <div className="ct2-foot-actions">
                <button type="button" className="ct2-cancel" onClick={closeForm} disabled={saving}>
                  Cancel
                </button>
                <button type="submit" className="ct2-save" style={saveStyle} disabled={!canSave}>
                  {saving ? "Saving..." : editingContact ? "Save changes" : "Save contact"}
                </button>
              </div>
            </div>
          </form>
        ) : null}

        {!isFormRoute ? (
          <>
            <div className="ct3-toolbar">
              <div className="ct3-stat">
                <strong>{contacts.length}</strong>
                <span>Total contacts</span>
              </div>
              <label className="ct3-search">
                <Search size={14} />
                <input
                  type="search"
                  placeholder="Search facility, person or number"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
            </div>

            {loading ? <p className="contact-state">Loading contact details...</p> : null}

            {!loading && filteredContacts.length === 0 ? (
              <article className="contact-empty-card empty-state-card">
                <h3>No Data</h3>
                <p>No contact details available for this trust.</p>
              </article>
            ) : null}

            {filteredContacts.length > 0 ? (
              <div className="ct3-grid">
                {filteredContacts.map((item, index) => (
                  <article key={item.id} className="ct3-card">
                    <div className="ct3-card-head">
                      <span className={index % 2 === 0 ? "ct3-icon teal" : "ct3-icon blue"} aria-hidden="true">
                        <Building2 size={18} />
                      </span>
                      <div className="ct3-card-title">
                        <h3>{item.facility_name}</h3>
                        <small>Added {formatDate(item.created_at)}</small>
                      </div>
                    </div>
                    <div className="ct3-rows">
                      <div className="ct3-row">
                        <UserRound size={13} />
                        <span>Contact person</span>
                        <strong className={item.contact_person ? "" : "empty"}>{item.contact_person || "Not added"}</strong>
                      </div>
                      <div className="ct3-row">
                        <Phone size={13} />
                        <span>Number</span>
                        <strong className={item.contact_number ? "" : "empty"}>{item.contact_number ? `+91 ${item.contact_number}` : "Not added"}</strong>
                      </div>
                      <div className="ct3-row">
                        <Mail size={13} />
                        <span>Email</span>
                        <strong className={item.email_id ? "" : "empty"}>{item.email_id || "Not added"}</strong>
                      </div>
                    </div>
                    <div className="ct3-card-foot">
                      {item.contact_number ? (
                        <a className="ct3-call" href={`tel:${item.contact_number}`}>
                          <Phone size={12} />
                          Call
                        </a>
                      ) : (
                        <span />
                      )}
                      <div className="ct3-actions">
                        <button type="button" className="ct3-edit" onClick={() => openEditForm(item)} disabled={saving || !permissions.can_edit} aria-label="Edit contact">
                          <Pencil size={12} />
                          Edit
                        </button>
                        <button type="button" className="ct3-delete" onClick={() => handleDelete(item)} disabled={saving || !permissions.can_delete} aria-label="Delete contact">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </section>
    </PageShell>
  );
}

export default ContactUsPage;
