import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Menu, Mail, Pencil, Phone, Plus, Trash2, UserRound } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import {
  createContactTrust,
  deleteContactTrust,
  fetchContactTrust,
  updateContactTrust
} from "../../services/contactTrustService";
import { peekCachedQuery, primeCachedQuery } from "../../utils/responseCache";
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
    <PageShell
      title="Contact Us"
      headerContent={({ openMobileSidebar }) => (
        <div className="contact-header module-page-header">
          <button
            type="button"
            className="contact-back-btn module-page-back"
            aria-label="Go back"
            onClick={() => {
              if (isFormRoute) {
                closeForm();
                return;
              }
              goBack(navigate, "/setting");
            }}
          >
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Contact Us</h2>
            <p>Manage records from ContactTrust table</p>
          </div>
          <button type="button" className="contact-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
          {!isFormRoute ? (
            <button type="button" className="contact-create-btn" onClick={openCreateForm} disabled={saving || !trustId || !permissions.can_add} title={!permissions.can_add ? "You do not have add access for contact us" : ""}>
              <Plus size={16} />
              Create Contact
            </button>
          ) : null}
        </div>
      )}
    >
      <section className="contact-page">
        {error ? <p className="contact-state error">{error}</p> : null}

        {isFormRoute ? (
          <form className="contact-form-card" onSubmit={handleSubmit}>
            <h3>{editingContact ? "Edit Contact" : "Create Contact"}</h3>
            <section className="contact-form-section">
              <h4>Basic Info</h4>
              <div className="contact-form-grid">
                <label>
                  <span>Facility Name *</span>
                  <input
                    type="text"
                    placeholder="Enter facility name"
                    value={formState.facilityName}
                    onChange={(event) => setFormState((prev) => ({ ...prev, facilityName: event.target.value }))}
                  />
                </label>
                <label>
                  <span>Contact Person</span>
                  <input
                    type="text"
                    placeholder="Enter contact person"
                    value={formState.contactPerson}
                    onChange={(event) => setFormState((prev) => ({ ...prev, contactPerson: event.target.value }))}
                  />
                </label>
                <label>
                  <span>Contact Number</span>
                  <input
                    type="tel"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={CONTACT_NUMBER_LENGTH}
                    placeholder="Enter contact number"
                    value={formState.contactNumber}
                    aria-invalid={contactNumberError ? "true" : "false"}
                    onChange={(event) => handleContactNumberChange(event.target.value)}
                  />
                  {contactNumberError ? <small className="contact-field-warning">{contactNumberError}</small> : null}
                </label>
                <label>
                  <span>Email ID</span>
                  <input
                    type="email"
                    placeholder="Enter email address"
                    value={formState.emailId}
                    onChange={(event) => setFormState((prev) => ({ ...prev, emailId: event.target.value }))}
                  />
                </label>
              </div>
            </section>
            <div className="contact-form-actions">
              <button type="button" className="contact-soft-btn" onClick={closeForm}>
                Cancel
              </button>
              <button type="submit" className="contact-submit-btn" disabled={saving || (!editingContact ? !permissions.can_add : !permissions.can_edit)}>
                {saving ? "Saving..." : editingContact ? "Update Contact" : "Save Contact"}
              </button>
            </div>
          </form>
        ) : null}

        {!isFormRoute ? (
          <>
            <div className="contact-toolbar">
              <div className="contact-toolbar-heading">
                <strong>Total Contacts: {contacts.length}</strong>
                <button
                  type="button"
                  className="contact-create-btn contact-toolbar-create-btn"
                  onClick={openCreateForm}
                  disabled={saving || !trustId || !permissions.can_add}
                  title={!permissions.can_add ? "You do not have add access for contact us" : ""}
                >
                  <Plus size={16} />
                  Create Contact
                </button>
              </div>
              <input
                type="search"
                placeholder="Search by facility, person, number..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>

            {loading ? <p className="contact-state">Loading contact details...</p> : null}

            {!loading && filteredContacts.length === 0 ? (
              <article className="contact-empty-card empty-state-card">
                <h3>No Data</h3>
                <p>No contact details available for this trust.</p>
              </article>
            ) : null}

            {filteredContacts.length > 0 ? (
              <div className="contact-list">
                {filteredContacts.map((item) => (
                  <article key={item.id} className="contact-card">
                    <div className="contact-card-top">
                      <div className="contact-card-title-col">
                        <h3
                          className={
                            (item.facility_name || "").length > 23
                              ? "contact-card-title marquee"
                              : "contact-card-title"
                          }
                        >
                          <span className="contact-card-title-track">
                            <span>{item.facility_name}</span>
                            {(item.facility_name || "").length > 23 ? (
                              <span aria-hidden="true">{item.facility_name}</span>
                            ) : null}
                          </span>
                        </h3>
                        <time>{formatDate(item.created_at)}</time>
                      </div>
                      <div className="contact-card-actions">
                        <button type="button" onClick={() => openEditForm(item)} disabled={saving || !permissions.can_edit} aria-label="Edit contact">
                          <Pencil size={17} />
                        </button>
                        <button type="button" onClick={() => handleDelete(item)} disabled={saving || !permissions.can_delete} aria-label="Delete contact">
                          <Trash2 size={17} />
                        </button>
                      </div>
                    </div>
                    <div className="contact-details">
                      <span>
                        <UserRound size={16} />
                        {item.contact_person || "-"}
                      </span>
                      <span>
                        <Phone size={16} />
                        {item.contact_number || "-"}
                      </span>
                      <span>
                        <Mail size={16} />
                        {item.email_id || "-"}
                      </span>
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
