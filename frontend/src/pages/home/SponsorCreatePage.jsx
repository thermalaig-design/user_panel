import { Building2, ChevronLeft, Eye, ImagePlus, Menu, Phone, Share2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import SponsorLivePreview, { prefetchSponsorPreview } from "./SponsorLivePreview";
import PageShell from "../../components/layout/PageShell";
import { getLoaderColor, readableTextOn } from "../../utils/loaderTheme";
import { createSponsor, updateSponsor, uploadSponsorImage } from "../../services/sponsorService";
import "./SponsorPage.css";
import { goBack } from "../../utils/navigation";

function getSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return { id: "", name: "" };
    const trust = JSON.parse(raw);
    return { id: trust?.id || "", name: trust?.name || "" };
  } catch {
    return { id: "", name: "" };
  }
}

function getUserId() {
  return String(localStorage.getItem("userId") || "").trim();
}

const initialForm = {
  name: "",
  company_name: "",
  position: "",
  position2: "",
  co_partner: "",
  about: "",
  badge_label: "OFFICIAL SPONSOR",
  website_url: "",
  catalog_url: "",
  photo_url: "",
  image_size_kb: "",
  contactnumber1: "",
  email_id1: "",
  address1: "",
  city: "",
  state: "",
  whatsapp_no: "",
  instagram: "",
  linkedin: "",
  facebook: "",
  x: ""
};

const MAX_DYNAMIC_FIELDS = 3;
const MAX_IMAGE_BYTES = 25 * 1024;

function normalizeSponsorForm(sponsor) {
  if (!sponsor) return initialForm;
  return {
    ...initialForm,
    name: sponsor.name || "",
    company_name: sponsor.company_name || "",
    position: sponsor.position || "",
    position2: sponsor.position2 || "",
    co_partner: sponsor.co_partner || sponsor.coPartner || sponsor.copartner || "",
    about: sponsor.about || "",
    badge_label: sponsor.badge_label || "OFFICIAL SPONSOR",
    website_url: sponsor.website_url || "",
    catalog_url: sponsor.catalog_url || "",
    photo_url: sponsor.photo_url || "",
    image_size_kb: sponsor.image_size_kb || sponsor.size || "",
    contactnumber1: sponsor.contactnumber1 || sponsor.ContactNumber1 ? String(sponsor.contactnumber1 || sponsor.ContactNumber1) : "",
    contactnumber2: sponsor.contactnumber2 || sponsor.contactNumber2 ? String(sponsor.contactnumber2 || sponsor.contactNumber2) : "",
    contactnumber3: sponsor.contactnumber3 || sponsor.contactNumber3 ? String(sponsor.contactnumber3 || sponsor.contactNumber3) : "",
    email_id1: sponsor.email_id1 || "",
    email_id2: sponsor.email_id2 || sponsor.emailId2 || sponsor.emailid2 || "",
    email_id3: sponsor.email_id3 || sponsor.emailId3 || sponsor.emailid3 || "",
    address1: sponsor.address1 || sponsor.address || "",
    address2: sponsor.address2 || "",
    address3: sponsor.address3 || "",
    city: sponsor.city || "",
    state: sponsor.state || "",
    whatsapp_no: sponsor.whatsapp_no || (sponsor.whatsapp_number ? String(sponsor.whatsapp_number) : ""),
    instagram: sponsor.instagram || "",
    linkedin: sponsor.linkedin || "",
    facebook: sponsor.facebook || "",
    x: sponsor.x || sponsor.X || ""
  };
}

function getVisibleFieldIndexes(form, keyPrefix) {
  const indexes = [1];
  for (let index = 2; index <= MAX_DYNAMIC_FIELDS; index += 1) {
    if (form[`${keyPrefix}${index}`]) indexes.push(index);
  }
  return indexes;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read image file."));
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Failed to load image."));
    image.src = src;
  });
}

function canvasToBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Failed to process image."));
        return;
      }
      resolve(blob);
    }, "image/jpeg", quality);
  });
}

async function compressImageToMaxSize(file, maxBytes) {
  const source = URL.createObjectURL(file);
  const image = await loadImage(source);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");

  URL.revokeObjectURL(source);

  if (!context) {
    throw new Error("Image compression is not supported in this browser.");
  }

  let width = image.naturalWidth || image.width;
  let height = image.naturalHeight || image.height;
  let scale = Math.min(1, Math.sqrt(maxBytes / file.size) * 1.5);
  let bestBlob = null;

  for (let pass = 0; pass < 6; pass += 1) {
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    let lowQuality = 0.35;
    let highQuality = 0.9;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const quality = (lowQuality + highQuality) / 2;
      const blob = await canvasToBlob(canvas, quality);
      if (blob.size <= maxBytes) {
        bestBlob = blob;
        lowQuality = quality;
      } else {
        highQuality = quality;
      }
    }

    if (bestBlob) {
      return {
        dataUrl: await readFileAsDataUrl(bestBlob),
        sizeKb: Number((bestBlob.size / 1024).toFixed(2))
      };
    }

    scale *= 0.75;
  }

  if (!bestBlob || bestBlob.size > maxBytes) {
    throw new Error("Image could not be compressed below 25 KB.");
  }

  return {
    dataUrl: await readFileAsDataUrl(bestBlob),
    sizeKb: Number((bestBlob.size / 1024).toFixed(2))
  };
}

function SponsorCreatePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const trust = useMemo(() => getSelectedTrust(), []);
  const userId = useMemo(() => getUserId(), []);
  const editSponsor = location.state?.sponsor || null;
  const editSponsorId = editSponsor?.id || "";
  const isEditMode = Boolean(editSponsorId);
  const initialSponsorForm = useMemo(() => normalizeSponsorForm(editSponsor), [editSponsor]);
  const fileInputRef = useRef(null);
  const savingRef = useRef(false);
  const [form, setForm] = useState(initialSponsorForm);
  const [contactFields, setContactFields] = useState(() => getVisibleFieldIndexes(initialSponsorForm, "contactnumber"));
  const [emailFields, setEmailFields] = useState(() => getVisibleFieldIndexes(initialSponsorForm, "email_id"));
  const [addressFields, setAddressFields] = useState(() => getVisibleFieldIndexes(initialSponsorForm, "address"));
  const [saving, setSaving] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  useEffect(() => {
    prefetchSponsorPreview(trust.id);
  }, [trust.id]);
  const [error, setError] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [photoName, setPhotoName] = useState("");
  const [photoLoading, setPhotoLoading] = useState(false);
  const [whatsAppError, setWhatsAppError] = useState("");
  const [contactErrors, setContactErrors] = useState({});

  const preview = {
    ...form,
    name: form.name || "Sponsor Name",
    co_partner: form.co_partner || "",
    company_name: form.company_name || "Company Name",
    position: form.position || "Role",
    position2: form.position2 || "",
    about: form.about || "Sponsor description will appear here.",
    badge_label: form.badge_label || "OFFICIAL SPONSOR",
    photo_url: form.photo_url || "https://placehold.co/96x96?text=SN"
  };

  const onFieldChange = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const addField = (setter) => {
    setter((prev) => {
      if (prev.length >= MAX_DYNAMIC_FIELDS) return prev;
      return [...prev, prev.length + 1];
    });
  };

  const removeField = (setter, keyPrefix, index) => {
    setter((prev) => prev.filter((item) => item !== index));
    setForm((prev) => {
      const next = { ...prev };
      delete next[`${keyPrefix}${index}`];
      return next;
    });
  };

  const handlePhotoFile = (file) => {
    return (async () => {
      if (!file) return;
      if (!file.type.startsWith("image/")) {
        setError("Please upload an image file.");
        return;
      }

      try {
        setPhotoLoading(true);
        let processedDataUrl = "";
        let sizeKb = Number((file.size / 1024).toFixed(2));

        if (file.size > MAX_IMAGE_BYTES) {
          const compressed = await compressImageToMaxSize(file, MAX_IMAGE_BYTES);
          processedDataUrl = compressed.dataUrl;
          sizeKb = compressed.sizeKb;
        } else {
          processedDataUrl = await readFileAsDataUrl(file);
        }

        const uploaded = await uploadSponsorImage(processedDataUrl, {
          trustId: trust.id,
          userId,
          name: file.name
        });

        setForm((prev) => ({
          ...prev,
          photo_url: uploaded?.url || processedDataUrl,
          image_size_kb: String(uploaded?.sizeKb ?? sizeKb)
        }));
        setPhotoName(file.name);
        setError("");
      } catch (uploadError) {
        setError(uploadError.message || "Failed to upload image.");
      } finally {
        setPhotoLoading(false);
      }
    })();
  };

  const validateTenDigitNumber = (value) => /^\d{10}$/.test(String(value || "").trim());

  const handleFileInputChange = (event) => {
    const file = event.target.files?.[0];
    void handlePhotoFile(file);
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    void handlePhotoFile(file);
  };

  const handleRemovePhoto = () => {
    setForm((prev) => ({ ...prev, photo_url: "", image_size_kb: "" }));
    setPhotoName("");
    setError("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const resetCreateForm = () => {
    setForm(initialForm);
    setContactFields([1]);
    setEmailFields([1]);
    setAddressFields([1]);
    setPhotoName("");
    setPhotoLoading(false);
    setDragActive(false);
    setError("");
    setWhatsAppError("");
    setContactErrors({});
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handlePhoneFieldChange = (key, value) => {
    const digitsOnly = value.replace(/\D/g, "").slice(0, 10);
    onFieldChange(key, digitsOnly);

    setContactErrors((prev) => {
      const next = { ...prev };
      if (digitsOnly && !validateTenDigitNumber(digitsOnly)) {
        next[key] = "Must be exactly 10 digits.";
      } else {
        delete next[key];
      }
      return next;
    });
  };

  const handleSaveSponsor = async () => {
    if (savingRef.current || !trust.id) return;
    if (!form.name.trim() || !form.company_name.trim()) {
      setError("Name and Company Name are required.");
      return;
    }
    const phoneKeys = ["contactnumber1", "contactnumber2", "contactnumber3", "whatsapp_no"];
    const invalidPhoneField = phoneKeys.find((key) => form[key]?.trim() && !validateTenDigitNumber(form[key]));

    if (invalidPhoneField) {
      if (invalidPhoneField === "whatsapp_no") {
        setWhatsAppError("WhatsApp number must be exactly 10 digits.");
      } else {
        setContactErrors((prev) => ({ ...prev, [invalidPhoneField]: "Must be exactly 10 digits." }));
      }
      return;
    }

    if (form.whatsapp_no.trim() && !validateTenDigitNumber(form.whatsapp_no)) {
      setWhatsAppError("WhatsApp number must be exactly 10 digits.");
      return;
    }

    try {
      savingRef.current = true;
      setSaving(true);
      setError("");
      setWhatsAppError("");
      const savePayload = {
        trustId: trust.id,
        userId,
        ...form,
        image_size_kb: form.image_size_kb ? Number(form.image_size_kb) : null
      };
      const savedSponsor = isEditMode
        ? await updateSponsor(editSponsorId, savePayload)
        : await createSponsor(savePayload);
      try {
        sessionStorage.setItem("lastCreatedSponsor", JSON.stringify(savedSponsor));
      } catch {
        // Ignore cache issues and continue navigation.
      }
      resetCreateForm();
      navigate("/home/sponsor", {
        replace: true,
        state: { createdSponsorId: savedSponsor?.id || "", createdSponsor: savedSponsor }
      });
    } catch (err) {
      setError(err.message || "Failed to save sponsor");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const themeColor = getLoaderColor();
  const themeStyle = themeColor ? { "--sc-accent": themeColor, "--sc-accent-text": readableTextOn(themeColor) } : undefined;

  return (
    <PageShell showAppSwitcher
      title="Sponsors"
      headerContent={({ openMobileSidebar }) => (
        <div className="sponsor-topbar module-page-header sp-header">
          <button type="button" className="sponsor-back-btn module-page-back sp-back" aria-label="Go back" onClick={() => goBack(navigate, "/home/sponsor")}>
            <ChevronLeft size={18} />
          </button>
          <div className="module-page-copy sp-title">
            <h2>Sponsors</h2>
          </div>
          <button type="button" className="sponsor-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="sponsor-create-layout sc2" style={themeStyle}>
        {previewOpen ? <button type="button" className="sponsor-preview-backdrop" aria-label="Close preview" onClick={() => setPreviewOpen(false)} /> : null}
        <section className={previewOpen ? "panel sponsor-preview-panel preview-open" : "panel sponsor-preview-panel"}>
          <div className="sponsor-preview-modal-head">
            <h3>Live preview</h3>
            <button type="button" className="sponsor-preview-close" aria-label="Close" onClick={() => setPreviewOpen(false)}>x</button>
          </div>
          <h3>Public Facing Card Preview</h3>
          <p className="muted">Only public-facing card preview</p>
          <div className="sponsor-live-preview">
              <SponsorLivePreview
                trustId={trust.id}
                trustName={trust.name}
                sponsor={{
                  badge_label: preview.badge_label,
                  company_name: preview.company_name,
                  name: preview.co_partner ? `${preview.name} • ${preview.co_partner}` : preview.name,
                  about: preview.about,
                  photo_url: form.photo_url
                }}
              />
          </div>
          <article className="preview-card sponsor-create-preview">
            <p className="preview-badge">{preview.badge_label}</p>
            <div className="preview-main">
              <img src={preview.photo_url} alt={preview.name} />
              <div>
                <h4>{preview.company_name}</h4>
                <h5>{preview.co_partner ? `${preview.name} • ${preview.co_partner}` : preview.name}</h5>
                <p>{preview.position2 ? `${preview.position} | ${preview.position2}` : preview.position}</p>
                <p>{preview.about}</p>
              </div>
            </div>
            <div className="preview-tags">
              {preview.contactnumber1 ? <span>{preview.contactnumber1}</span> : null}
              {preview.whatsapp_no ? <span>WhatsApp</span> : null}
            </div>
          </article>
        </section>

        <div className="sc2-form">
          <div className="sc2-title">
            <h3>{isEditMode ? "Edit sponsor" : "Add sponsor"}</h3>
            <p>Fill in the details members will see on the sponsor card.</p>
            <button type="button" className="sponsor-preview-btn" onClick={() => setPreviewOpen(true)}>
              <Eye size={14} /> Live preview
            </button>
          </div>
          {error ? <p className="form-error">{error}</p> : null}

          <section className="sc2-card">
            <div className="sc2-card-head">
              <span className="sc2-card-icon" aria-hidden="true"><Building2 size={18} /></span>
              <div>
                <h4>Sponsor card</h4>
                <p className="sc2-hint">Public facing</p>
              </div>
            </div>
          <div className="sponsor-form-grid">
            <label>
              Name *
              <input value={form.name} onChange={(e) => onFieldChange("name", e.target.value)} />
            </label>
            <label>
              Company Name *
              <input value={form.company_name} onChange={(e) => onFieldChange("company_name", e.target.value)} />
            </label>
            <label>
              Position
              <input value={form.position} onChange={(e) => onFieldChange("position", e.target.value)} />
            </label>
            <label>
              Position 2
              <input value={form.position2} onChange={(e) => onFieldChange("position2", e.target.value)} />
            </label>
            <label>
              Co Partner
              <input value={form.co_partner} onChange={(e) => onFieldChange("co_partner", e.target.value)} />
            </label>
            <label>
              Badge Label
              <input value={form.badge_label} onChange={(e) => onFieldChange("badge_label", e.target.value)} />
            </label>
            <label>
              Website URL
              <input value={form.website_url} onChange={(e) => onFieldChange("website_url", e.target.value)} />
            </label>
            <label>
              Catalog URL
              <input value={form.catalog_url} onChange={(e) => onFieldChange("catalog_url", e.target.value)} />
            </label>
            <label className="full-row">
              About
              <textarea rows={4} value={form.about} onChange={(e) => onFieldChange("about", e.target.value)} />
            </label>
          </div>
          </section>

          <section className="sc2-card">
            <div className="sc2-card-head">
              <span className="sc2-card-icon" aria-hidden="true"><ImagePlus size={18} /></span>
              <div>
                <h4>Photo</h4>
                <p className="sc2-hint">Max file size: 25 KB</p>
              </div>
            </div>
            <div className="sponsor-upload">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="file-input-hidden"
                onChange={handleFileInputChange}
              />
              <button
                type="button"
                className={dragActive ? "upload-dropzone drag-active" : "upload-dropzone"}
                disabled={photoLoading}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
              >
                <span>{photoLoading ? "Image loading..." : "Drag & drop image here"}</span>
                <small>{photoLoading ? "Please wait while image is processing" : "or click to upload"}</small>
                {photoName && !photoLoading ? <strong>{photoName}</strong> : null}
              </button>
              {form.photo_url ? (
                <div className="upload-preview-row">
                  <img className="upload-preview-thumb" src={form.photo_url} alt={photoName || "Uploaded sponsor"} />
                  <div className="upload-preview-meta">
                    <strong>{photoName}</strong>
                    <button type="button" className="upload-remove-btn" onClick={handleRemovePhoto}>
                      Remove
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </section>

          <section className="sc2-card">
            <div className="sc2-card-head">
              <span className="sc2-card-icon" aria-hidden="true"><Phone size={18} /></span>
              <div>
                <h4>Contact details</h4>
                <p className="sc2-hint">Company details card</p>
              </div>
            </div>
          <div className="sponsor-form-grid">
            <div className="stacked-field-group">
              {contactFields.map((index, itemIndex) => (
                <label key={`contact-${index}`}>
                  {`Contact Number ${index}`}
                  <div className="field-with-button">
                    <input
                      value={form[`contactnumber${index}`] || ""}
                      inputMode="numeric"
                      maxLength={10}
                      onChange={(e) => handlePhoneFieldChange(`contactnumber${index}`, e.target.value)}
                    />
                    <div className="field-actions">
                      {itemIndex === contactFields.length - 1 ? (
                        contactFields.length < MAX_DYNAMIC_FIELDS ? (
                        <button
                          type="button"
                          className="mini-add-btn"
                          aria-label="Add contact"
                          onClick={() => addField(setContactFields)}
                        >
                          +
                        </button>
                        ) : null
                      ) : null}
                      {index > 1 ? (
                        <button
                          type="button"
                          className="mini-remove-btn"
                          aria-label={`Remove contact ${index}`}
                          onClick={() => removeField(setContactFields, "contactnumber", index)}
                        >
                          -
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {contactErrors[`contactnumber${index}`] ? (
                    <small className="field-error">{contactErrors[`contactnumber${index}`]}</small>
                  ) : null}
                </label>
              ))}
            </div>
            <div className="stacked-field-group">
              {emailFields.map((index, itemIndex) => (
                <label key={`email-${index}`}>
                  {`Email ID ${index}`}
                  <div className="field-with-button">
                    <input
                      value={form[`email_id${index}`] || ""}
                      onChange={(e) => onFieldChange(`email_id${index}`, e.target.value)}
                    />
                    <div className="field-actions">
                      {itemIndex === emailFields.length - 1 ? (
                        emailFields.length < MAX_DYNAMIC_FIELDS ? (
                        <button
                          type="button"
                          className="mini-add-btn"
                          aria-label="Add email"
                          onClick={() => addField(setEmailFields)}
                        >
                          +
                        </button>
                        ) : null
                      ) : null}
                      {index > 1 ? (
                        <button
                          type="button"
                          className="mini-remove-btn"
                          aria-label={`Remove email ${index}`}
                          onClick={() => removeField(setEmailFields, "email_id", index)}
                        >
                          -
                        </button>
                      ) : null}
                    </div>
                  </div>
                </label>
              ))}
            </div>
            <div className="full-row stacked-field-group">
              {addressFields.map((index, itemIndex) => (
                <label key={`address-${index}`}>
                  {`Address ${index}`}
                  <div className="field-with-button">
                    <input
                      value={form[`address${index}`] || ""}
                      onChange={(e) => onFieldChange(`address${index}`, e.target.value)}
                    />
                    <div className="field-actions">
                      {itemIndex === addressFields.length - 1 ? (
                        addressFields.length < MAX_DYNAMIC_FIELDS ? (
                        <button
                          type="button"
                          className="mini-add-btn"
                          aria-label="Add address"
                          onClick={() => addField(setAddressFields)}
                        >
                          +
                        </button>
                        ) : null
                      ) : null}
                      {index > 1 ? (
                        <button
                          type="button"
                          className="mini-remove-btn"
                          aria-label={`Remove address ${index}`}
                          onClick={() => removeField(setAddressFields, "address", index)}
                        >
                          -
                        </button>
                      ) : null}
                    </div>
                  </div>
                </label>
              ))}
            </div>
            <label>
              City
              <input value={form.city} onChange={(e) => onFieldChange("city", e.target.value)} />
            </label>
            <label>
              State
              <input value={form.state} onChange={(e) => onFieldChange("state", e.target.value)} />
            </label>
          </div>
          </section>

          <section className="sc2-card">
            <div className="sc2-card-head">
              <span className="sc2-card-icon" aria-hidden="true"><Share2 size={18} /></span>
              <div>
                <h4>WhatsApp & social links</h4>
                <p className="sc2-hint">Optional</p>
              </div>
            </div>
          <div className="sponsor-form-grid">
            <label>
              WhatsApp No
              <input
                placeholder="WhatsApp number"
                value={form.whatsapp_no}
                inputMode="numeric"
                maxLength={10}
                onChange={(e) => {
                  const digitsOnly = e.target.value.replace(/\D/g, "").slice(0, 10);
                  onFieldChange("whatsapp_no", digitsOnly);
                  if (digitsOnly && !validateTenDigitNumber(digitsOnly)) {
                    setWhatsAppError("WhatsApp number must be exactly 10 digits.");
                  } else {
                    setWhatsAppError("");
                  }
                }}
              />
              {whatsAppError ? <small className="field-error">{whatsAppError}</small> : null}
            </label>
            <label>
              Facebook
              <input value={form.facebook} onChange={(e) => onFieldChange("facebook", e.target.value)} />
            </label>
            <label>
              Instagram
              <input value={form.instagram} onChange={(e) => onFieldChange("instagram", e.target.value)} />
            </label>
            <label>
              X
              <input value={form.x} onChange={(e) => onFieldChange("x", e.target.value)} />
            </label>
            <label className="full-row">
              Linkedin
              <input value={form.linkedin} onChange={(e) => onFieldChange("linkedin", e.target.value)} />
            </label>
          </div>
          </section>

          <div className="sc2-actions">
            <button type="button" className="soft-btn" onClick={() => goBack(navigate, "/home/sponsor")}>
              Close
            </button>
            <button type="button" className="edit-btn" onClick={handleSaveSponsor} disabled={saving}>
              {saving ? "Saving..." : isEditMode ? "Update Sponsor" : "Save Sponsor"}
            </button>
          </div>
        </div>
      </section>
    </PageShell>
  );
}

export default SponsorCreatePage;
