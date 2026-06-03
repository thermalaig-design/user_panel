const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

function normalizeContact(row = {}) {
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    facility_name: row.facility_name || "",
    contact_number: row.contact_number || "",
    email_id: row.email_id || "",
    contact_person: row.contact_person || "",
    created_at: row.created_at || null,
    updated_at: row.updated_at || null
  };
}

async function readPayload(res, fallbackMessage) {
  const payload = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(payload.message || fallbackMessage);
  }

  return payload;
}

export async function fetchContactTrust(trustId) {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  const query = params.toString() ? `?${params.toString()}` : "";

  const res = await fetch(`${API_BASE_URL}/contact-trust${query}`);
  const payload = await readPayload(res, "Failed to fetch contact details");

  return (payload.data || []).map(normalizeContact);
}

export async function createContactTrust({ trustId, facilityName, contactNumber, emailId, contactPerson }) {
  const res = await fetch(`${API_BASE_URL}/contact-trust`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      trustId,
      facilityName,
      contactNumber,
      emailId,
      contactPerson
    })
  });
  const payload = await readPayload(res, "Failed to create contact");

  return normalizeContact(payload.data);
}

export async function updateContactTrust(id, { trustId, facilityName, contactNumber, emailId, contactPerson }) {
  const res = await fetch(`${API_BASE_URL}/contact-trust/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      trustId,
      facilityName,
      contactNumber,
      emailId,
      contactPerson
    })
  });
  const payload = await readPayload(res, "Failed to update contact");

  return normalizeContact(payload.data);
}

export async function deleteContactTrust(id, trustId) {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  const query = params.toString() ? `?${params.toString()}` : "";

  const res = await fetch(`${API_BASE_URL}/contact-trust/${id}${query}`, {
    method: "DELETE"
  });
  await readPayload(res, "Failed to delete contact");
}
