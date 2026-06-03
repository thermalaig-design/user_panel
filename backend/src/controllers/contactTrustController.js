import { supabase } from "../config/supabaseClient.js";

const CONTACT_TRUST_TABLE = process.env.CONTACT_TRUST_TABLE || "ContactTrust";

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

function cleanText(value) {
  return String(value || "").trim();
}

function nullableText(value) {
  const cleanValue = cleanText(value);
  return cleanValue || null;
}

export async function fetchContactTrust(req, res) {
  try {
    const trustId = cleanText(req.query?.trustId || req.query?.trust_id);

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }

    const { data, error } = await supabase
      .from(CONTACT_TRUST_TABLE)
      .select("id, trust_id, facility_name, contact_number, email_id, contact_person, created_at, updated_at")
      .eq("trust_id", trustId)
      .order("created_at", { ascending: false, nullsFirst: false })
      .limit(100);

    if (error) throw new Error(error.message);

    return res.status(200).json({
      success: true,
      data: (data || []).map(normalizeContact)
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createContactTrust(req, res) {
  try {
    const trustId = cleanText(req.body?.trustId || req.body?.trust_id);
    const facilityName = cleanText(req.body?.facilityName || req.body?.facility_name);

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!facilityName) {
      return res.status(400).json({ success: false, message: "facility_name is required" });
    }

    const row = {
      trust_id: trustId,
      facility_name: facilityName,
      contact_number: nullableText(req.body?.contactNumber || req.body?.contact_number),
      email_id: nullableText(req.body?.emailId || req.body?.email_id),
      contact_person: nullableText(req.body?.contactPerson || req.body?.contact_person)
    };

    const { data, error } = await supabase
      .from(CONTACT_TRUST_TABLE)
      .insert([row])
      .select("id, trust_id, facility_name, contact_number, email_id, contact_person, created_at, updated_at")
      .single();

    if (error) throw new Error(error.message);

    return res.status(201).json({
      success: true,
      data: normalizeContact(data)
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateContactTrust(req, res) {
  try {
    const contactId = cleanText(req.params?.id);
    const trustId = cleanText(req.body?.trustId || req.body?.trust_id);
    const facilityName = cleanText(req.body?.facilityName || req.body?.facility_name);

    if (!contactId) {
      return res.status(400).json({ success: false, message: "contact id is required" });
    }
    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!facilityName) {
      return res.status(400).json({ success: false, message: "facility_name is required" });
    }

    const updates = {
      facility_name: facilityName,
      contact_number: nullableText(req.body?.contactNumber || req.body?.contact_number),
      email_id: nullableText(req.body?.emailId || req.body?.email_id),
      contact_person: nullableText(req.body?.contactPerson || req.body?.contact_person),
      updated_at: new Date().toISOString()
    };

    const { data, error } = await supabase
      .from(CONTACT_TRUST_TABLE)
      .update(updates)
      .eq("id", contactId)
      .eq("trust_id", trustId)
      .select("id, trust_id, facility_name, contact_number, email_id, contact_person, created_at, updated_at")
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) {
      return res.status(404).json({ success: false, message: "Contact not found for this trust" });
    }

    return res.status(200).json({
      success: true,
      data: normalizeContact(data)
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function deleteContactTrust(req, res) {
  try {
    const contactId = cleanText(req.params?.id);
    const trustId = cleanText(req.query?.trustId || req.query?.trust_id);

    if (!contactId) {
      return res.status(400).json({ success: false, message: "contact id is required" });
    }
    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }

    const { error } = await supabase
      .from(CONTACT_TRUST_TABLE)
      .delete()
      .eq("id", contactId)
      .eq("trust_id", trustId);

    if (error) throw new Error(error.message);

    return res.status(200).json({ success: true });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
