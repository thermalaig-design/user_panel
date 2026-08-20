import { supabase } from "../config/supabaseClient.js";
import { ensureModuleEnabledForTrust, getUserFeaturePermissions } from "../services/permissionService.js";
import { getOrSetServerCache, invalidateServerCache } from "../utils/serverResponseCache.js";
import {
  prepareDonationAttachments,
  serializeStoredDonationAttachment
} from "../utils/donationsAttachmentStorage.js";

const DONATIONS_TABLE = process.env.DONATIONS_TABLE || "Donations";
const MONEY_RE = /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/;
const DONATIONS_CACHE_TTL_MS = 60 * 1000;

function normalizeAttachments(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item) return null;
      if (typeof item === "string") {
        const clean = item.trim();
        if (!clean) return null;
        if (clean.startsWith("{") && clean.endsWith("}")) {
          try {
            const parsed = JSON.parse(clean);
            return parsed && typeof parsed === "object" ? parsed : null;
          } catch {
            return { url: clean, value: clean };
          }
        }
        return { url: clean, value: clean };
      }
      if (typeof item === "object") return item;
      return null;
    })
    .filter(Boolean);
}

function normalizeAmount(rawAmount) {
  if (rawAmount === "" || rawAmount === null || rawAmount === undefined) return null;
  const normalized = String(rawAmount).trim();
  if (!MONEY_RE.test(normalized)) {
    throw new Error("Amount must be a valid number with up to 2 decimal places.");
  }
  return Number(normalized);
}

function normalizeDonation(row = {}) {
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    name: row.name || "",
    description: row.description || "",
    attachments: normalizeAttachments(row.attachments),
    amount: row.amount ?? null,
    amount_type: row.amount_type || "",
    status: row.status || "active",
    type: row.type || "",
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
    size: Number.isFinite(Number(row.size)) ? Number(row.size) : null
  };
}

async function ensurePermissions(userId, action = "view") {
  const permissions = await getUserFeaturePermissions(userId, "Donation");
  if (action === "add") return permissions.can_add;
  if (action === "edit") return permissions.can_edit;
  if (action === "delete") return permissions.can_delete;
  return permissions.can_view;
}

export async function fetchDonations(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();
    const userId = String(req.query?.userId || "").trim();
    const search = String(req.query?.search || "").trim();
    const status = String(req.query?.status || "all").trim().toLowerCase();
    const sortBy = String(req.query?.sortBy || "date_latest").trim().toLowerCase();

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!(await ensureModuleEnabledForTrust(req, res, trustId, "donations", "Donations"))) return;

    const permissions = userId
      ? await getUserFeaturePermissions(userId, "Donation")
      : { can_view: true, can_add: true, can_edit: true, can_delete: true };

    if (userId) {
      if (!permissions.can_view) {
        return res.status(403).json({ success: false, message: "You do not have view access for donations" });
      }
    }

    let query = supabase.from(DONATIONS_TABLE).select("*").eq("trust_id", trustId);
    if (status === "active" || status === "inactive") query = query.eq("status", status);

    if (search) {
      const escaped = search.replaceAll(",", " ");
      query = query.or(`name.ilike.%${escaped}%,description.ilike.%${escaped}%,type.ilike.%${escaped}%,amount_type.ilike.%${escaped}%`);
    }

    if (sortBy === "name") {
      query = query.order("name", { ascending: true });
    } else if (sortBy === "date_oldest") {
      query = query.order("created_at", { ascending: true, nullsFirst: false });
    } else {
      query = query.order("created_at", { ascending: false, nullsFirst: false });
    }

    const data = await getOrSetServerCache(
      `donations:list:${trustId}:${search}:${status}:${sortBy}`,
      async () => {
        const { data, error } = await query;
        if (error) throw new Error(error.message);
        return data || [];
      },
      DONATIONS_CACHE_TTL_MS
    );

    return res.status(200).json({ success: true, data: data.map(normalizeDonation), permissions });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function fetchDonationById(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();
    const userId = String(req.query?.userId || "").trim();
    const donationId = String(req.params?.id || "").trim();

    if (!trustId || !donationId) {
      return res.status(400).json({ success: false, message: "trustId and id are required" });
    }

    if (userId) {
      const canView = await ensurePermissions(userId, "view");
      if (!canView) {
        return res.status(403).json({ success: false, message: "You do not have view access for donations" });
      }
    }

    const data = await getOrSetServerCache(
      `donations:item:${trustId}:${donationId}`,
      async () => {
        const { data, error } = await supabase
          .from(DONATIONS_TABLE)
          .select("*")
          .eq("trust_id", trustId)
          .eq("id", donationId)
          .maybeSingle();

        if (error) throw new Error(error.message);
        return data ? normalizeDonation(data) : null;
      },
      DONATIONS_CACHE_TTL_MS
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createDonation(req, res) {
  try {
    const trustId = String(req.body?.trustId || req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const name = String(req.body?.name || "").trim();
    const attachments = normalizeAttachments(req.body?.attachments);

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!name) {
      return res.status(400).json({ success: false, message: "name is required" });
    }

    if (userId) {
      const canAdd = await ensurePermissions(userId, "add");
      if (!canAdd) {
        return res.status(403).json({ success: false, message: "You do not have add access for donations" });
      }
    }

    const { data: created, error: createError } = await supabase
      .from(DONATIONS_TABLE)
      .insert([
        {
          trust_id: trustId,
          name,
          description: String(req.body?.description || "").trim() || null,
          attachments: [],
          amount: normalizeAmount(req.body?.amount),
          amount_type: String(req.body?.amount_type || "").trim() || null,
          status: String(req.body?.status || "active").trim() || "active",
          type: String(req.body?.type || "").trim() || null,
          size: null
        }
      ])
      .select("*")
      .single();

    if (createError) throw new Error(createError.message);

    const uploadedAttachments = await prepareDonationAttachments({ attachments, trustId, donationId: created.id });
    const serializedAttachments = uploadedAttachments.map(serializeStoredDonationAttachment);
    const totalSizeKb = uploadedAttachments.reduce((sum, item) => sum + (Number(item.sizeKb) || 0), 0);

    const { data, error } = await supabase
      .from(DONATIONS_TABLE)
      .update({
        attachments: serializedAttachments,
        size: uploadedAttachments.length ? Number(totalSizeKb.toFixed(2)) : null
      })
      .eq("id", created.id)
      .eq("trust_id", trustId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    invalidateServerCache(`donations:list:${trustId}:`);
    invalidateServerCache(`donations:item:${trustId}:`);
    return res.status(201).json({ success: true, data: normalizeDonation(data) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateDonation(req, res) {
  try {
    const donationId = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const name = String(req.body?.name || "").trim();
    const attachments = normalizeAttachments(req.body?.attachments);

    if (!trustId || !donationId) {
      return res.status(400).json({ success: false, message: "trustId and id are required" });
    }
    if (!name) {
      return res.status(400).json({ success: false, message: "name is required" });
    }

    if (userId) {
      const canEdit = await ensurePermissions(userId, "edit");
      if (!canEdit) {
        return res.status(403).json({ success: false, message: "You do not have edit access for donations" });
      }
    }

    const uploadedAttachments = await prepareDonationAttachments({ attachments, trustId, donationId });
    const serializedAttachments = uploadedAttachments.map(serializeStoredDonationAttachment);
    const totalSizeKb = uploadedAttachments.reduce((sum, item) => sum + (Number(item.sizeKb) || 0), 0);

    const { data, error } = await supabase
      .from(DONATIONS_TABLE)
      .update({
        name,
        description: String(req.body?.description || "").trim() || null,
        attachments: serializedAttachments,
        amount: normalizeAmount(req.body?.amount),
        amount_type: String(req.body?.amount_type || "").trim() || null,
        status: String(req.body?.status || "active").trim() || "active",
        type: String(req.body?.type || "").trim() || null,
        size: uploadedAttachments.length ? Number(totalSizeKb.toFixed(2)) : null,
        updated_at: new Date().toISOString()
      })
      .eq("trust_id", trustId)
      .eq("id", donationId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    invalidateServerCache(`donations:list:${trustId}:`);
    invalidateServerCache(`donations:item:${trustId}:`);
    return res.status(200).json({ success: true, data: normalizeDonation(data) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function deleteDonation(req, res) {
  try {
    const donationId = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || req.query?.trustId || "").trim();
    const userId = String(req.body?.userId || req.query?.userId || "").trim();

    if (!trustId || !donationId) {
      return res.status(400).json({ success: false, message: "trustId and id are required" });
    }

    if (userId) {
      const canDelete = await ensurePermissions(userId, "delete");
      if (!canDelete) {
        return res.status(403).json({ success: false, message: "You do not have delete access for donations" });
      }
    }

    const { error } = await supabase.from(DONATIONS_TABLE).delete().eq("trust_id", trustId).eq("id", donationId);
    if (error) throw new Error(error.message);
    invalidateServerCache(`donations:list:${trustId}:`);
    invalidateServerCache(`donations:item:${trustId}:`);
    return res.status(200).json({ success: true, message: "Donation deleted" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
