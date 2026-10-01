import { User, X } from "lucide-react";
import { useEffect, useMemo } from "react";
import SalesEngineStatusBadge from "./SalesEngineStatusBadge";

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

function getInitials(name) {
  const initials = String(name || "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  return initials || "M";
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

function AdditionalDetails({ member }) {
  const rawMember = member?.rawMember || {};
  const hiddenKeys = new Set([
    "aadhaar_id",
    "base_trust_id",
    "blood_group",
    "company_name",
    "date_of_birth",
    "dob",
    "email",
    "emergency_contact_name",
    "emergency_contact_number",
    "emergency_name",
    "emergency_number",
    "facebook",
    "gender",
    "home_address",
    "instagram",
    "is_active",
    "is_editable",
    "is_my",
    "joined_date",
    "linkedin",
    "marital_status",
    "member_id",
    "member_role",
    "member_table_trust_id",
    "member_trust_id",
    "member_type",
    "membership_no",
    "membership_number",
    "mobile",
    "name",
    "nationality",
    "no_of_children",
    "office_address",
    "office_landline",
    "profile_photo_url",
    "reg_id",
    "reg_members_trust_id",
    "resident_landline",
    "spouse_contact",
    "spouse_name",
    "trust_id",
    "twitter",
    "whatsapp",
  ]);

  const entries = Object.entries(rawMember).filter(([key, value]) => {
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

function SalesEngineMemberDetailsModal({ member, onClose }) {
  const status = member?.isActive ? "Active" : "Inactive";
  const overviewItems = useMemo(
    () => [
      { label: "Member Name", value: member?.name },
      { label: "Membership No.", value: member?.membershipNo },
      { label: "Role", value: member?.role },
      { label: "Member Type", value: member?.memberType },
      { label: "Company", value: member?.company },
      { label: "Joined Date", value: member?.joinedDate },
      { label: "Status", value: status },
    ],
    [member, status],
  );

  const contactItems = useMemo(
    () => [
      { label: "Mobile", value: member?.mobile },
      { label: "WhatsApp", value: member?.whatsapp },
      { label: "Email", value: member?.email },
      { label: "Resident Landline", value: member?.residentLandline },
      { label: "Office Landline", value: member?.officeLandline },
    ],
    [member],
  );

  const personalItems = useMemo(
    () => [
      { label: "Gender", value: member?.gender },
      { label: "Date Of Birth", value: member?.dob },
      { label: "Blood Group", value: member?.bloodGroup },
      { label: "Marital Status", value: member?.maritalStatus },
      { label: "Nationality", value: member?.nationality },
      { label: "Aadhaar ID", value: member?.aadhaarId },
    ],
    [member],
  );

  const addressItems = useMemo(
    () => [
      { label: "Home Address", value: member?.homeAddress },
      { label: "Office Address", value: member?.officeAddress },
    ],
    [member],
  );

  const familyItems = useMemo(
    () => [
      { label: "Spouse Name", value: member?.spouseName },
      { label: "Spouse Contact", value: member?.spouseContact },
      { label: "No. Of Children", value: member?.childrenCount },
      { label: "Emergency Contact Name", value: member?.emergencyName },
      { label: "Emergency Contact Number", value: member?.emergencyNumber },
    ],
    [member],
  );

  const socialItems = useMemo(
    () => [
      { label: "Facebook", value: member?.facebook },
      { label: "Twitter", value: member?.twitter },
      { label: "Instagram", value: member?.instagram },
      { label: "LinkedIn", value: member?.linkedin },
    ],
    [member],
  );

  useEffect(() => {
    if (!member) return undefined;

    function handleKeyDown(event) {
      if (event.key === "Escape") onClose?.();
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [member, onClose]);

  if (!member) return null;

  return (
    <div className="sales-engine-modal-backdrop" role="presentation" onClick={onClose}>
      <article
        className="sales-engine-product-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Member details"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="sales-engine-product-modal-head">
          <div>
            <h2>{member.name || "Member Details"}</h2>
            <p>{member.membershipNo || member.role || "Campaign member"}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close member details">
            <X size={20} />
          </button>
        </header>

        <div className="sales-engine-product-modal-body">
          <section className="sales-engine-modal-hero">
            <div className="sales-engine-member-avatar" aria-hidden="true">
              {member.profilePhotoUrl ? (
                <img src={member.profilePhotoUrl} alt="" />
              ) : (
                <>
                  <User size={30} />
                  <span>{getInitials(member.name)}</span>
                </>
              )}
            </div>
            <div>
              <SalesEngineStatusBadge status={status} />
              <p>
                {member.role || "Member"}{member.company ? ` at ${member.company}` : ""}
              </p>
            </div>
          </section>

          <section className="sales-engine-modal-section">
            <h3>Overview</h3>
            <DetailGrid items={overviewItems} />
          </section>

          <section className="sales-engine-modal-section">
            <h3>Contact</h3>
            <DetailGrid items={contactItems} />
          </section>

          <section className="sales-engine-modal-section">
            <h3>Personal Details</h3>
            <DetailGrid items={personalItems} />
          </section>

          <section className="sales-engine-modal-section">
            <h3>Address</h3>
            <DetailGrid items={addressItems} />
          </section>

          <section className="sales-engine-modal-section">
            <h3>Family & Emergency</h3>
            <DetailGrid items={familyItems} />
          </section>

          <section className="sales-engine-modal-section">
            <h3>Social Links</h3>
            <DetailGrid items={socialItems} />
          </section>

          <AdditionalDetails member={member} />
        </div>
      </article>
    </div>
  );
}

export default SalesEngineMemberDetailsModal;
