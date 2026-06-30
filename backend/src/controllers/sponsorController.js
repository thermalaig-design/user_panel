import { supabase } from "../config/supabaseClient.js";
import { getUserFeaturePermissions } from "../services/permissionService.js";
import { getOrSetServerCache, invalidateServerCache } from "../utils/serverResponseCache.js";
import { uploadSponsorImageToBucket } from "../utils/sponsorImageStorage.js";

const SPONSORS_TABLE = process.env.SPONSORS_TABLE || "sponsors";
const SPONSOR_FLASH_TABLE = process.env.SPONSOR_FLASH_TABLE || "sponsor_flash";
const TRUSTS_TABLE = process.env.TRUSTS_TABLE || "trusts";
const SETU_TRUST_ID = process.env.SETU_TRUST_ID || "";
const REMOVED_SPONSOR_TRUST_ID = "39d43f73-19f6-4f02-8950-f9f81c7706ce";
const SPONSOR_FEATURE_KEYS = [
  process.env.SPONSOR_FEATURE_KEY,
  "sponsors",
  "sponsor"
].filter(Boolean);
const TRUST_TABLE_CANDIDATES = [...new Set([TRUSTS_TABLE, "Trust", "trusts", "trust", "mst_trusts"].filter(Boolean))];
let cachedSetuTrustId = SETU_TRUST_ID.trim() || null;
let setuTrustLookupPromise = null;
const SPONSORS_CACHE_TTL_MS = 60 * 1000;

function generateSponsorRefNo() {
  return Number(`${Date.now()}${Math.floor(Math.random() * 90 + 10)}`);
}
function getSponsorSelectColumns() {
  return "*";
}

function buildSponsorPayload(body = {}, isUpdate = false) {
  return {
    trust_id: String(body?.trustId || "").trim(),
    name: String(body?.name || "").trim(),
    company_name: String(body?.company_name || "").trim(),
    ref_no: Number.isFinite(Number(body?.ref_no)) ? Number(body?.ref_no) : generateSponsorRefNo(),
    position: String(body?.position || "").trim() || null,
    position2: String(body?.position2 || "").trim() || null,
    about: String(body?.about || "").trim() || null,
    photo_url: String(body?.photo_url || "").trim() || null,
    badge_label: String(body?.badge_label || "").trim() || "OFFICIAL SPONSOR",
    ContactNumber1: String(body?.contactnumber1 || body?.ContactNumber1 || "").trim() || null,
    contactNumber2: String(body?.contactnumber2 || body?.contactNumber2 || "").trim() || null,
    contactNumber3: String(body?.contactnumber3 || body?.contactNumber3 || "").trim() || null,
    email_id1: String(body?.email_id1 || "").trim() || null,
    emailId2: String(body?.email_id2 || body?.emailId2 || "").trim() || null,
    emailId3: String(body?.email_id3 || body?.emailId3 || "").trim() || null,
    address: String(body?.address1 || body?.address || "").trim() || null,
    address2: String(body?.address2 || "").trim() || null,
    address3: String(body?.address3 || "").trim() || null,
    city: String(body?.city || "").trim() || null,
    state: String(body?.state || "").trim() || null,
    whatsapp_number: String(body?.whatsapp_no || body?.whatsapp_number || "").trim() || null,
    website_url: String(body?.website_url || "").trim() || null,
    catalog_url: String(body?.catalog_url || "").trim() || null,
    coPartner: String(body?.co_partner || body?.coPartner || "").trim() || null,
    facebook: String(body?.facebook || "").trim() || null,
    instagram: String(body?.instagram || "").trim() || null,
    X: String(body?.x || body?.X || "").trim() || null,
    linkedin: String(body?.linkedin || "").trim() || null,
    size: Number.isFinite(Number(body?.image_size_kb)) ? Number(body?.image_size_kb) : null,
    ...(isUpdate ? { updated_at: new Date().toISOString() } : {})
  };
}

function getTrustName(row) {
  return String(row?.name || row?.trust_name || row?.title || "").trim();
}

function isSetuTrust(row) {
  const name = getTrustName(row).toLowerCase();
  return /\bsetu\b/.test(name);
}

function normalizeDateValue(value) {
  const normalized = String(value || "").trim();
  if (!normalized) return null;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getEffectiveFlashStatus(flash) {
  const baseStatus = String(flash?.status || "inactive").toLowerCase();
  if (baseStatus !== "active") return "inactive";

  const start = normalizeDateValue(flash?.start_date);
  const end = normalizeDateValue(flash?.end_date);
  if (!start || !end || start > end) return "inactive";

  const now = new Date();
  if (now < start || now > end) return "inactive";

  return "active";
}

async function getSetuTrustId() {
  if (cachedSetuTrustId) return cachedSetuTrustId;
  if (setuTrustLookupPromise) return setuTrustLookupPromise;

  setuTrustLookupPromise = (async () => {
    for (const table of TRUST_TABLE_CANDIDATES) {
      const { data, error } = await supabase.from(table).select("*").limit(200);
      if (error) continue;

      const setuTrust = (data || []).find(isSetuTrust);
      if (setuTrust) {
        cachedSetuTrustId = String(setuTrust.id || setuTrust.trust_id || "").trim() || null;
        return cachedSetuTrustId || "";
      }
    }

    return "";
  })();

  try {
    return await setuTrustLookupPromise;
  } finally {
    setuTrustLookupPromise = null;
  }
}

async function getSponsorPermissions(userId) {
  for (const featureKey of SPONSOR_FEATURE_KEYS) {
    const permissions = await getUserFeaturePermissions(userId, featureKey);
    if (permissions.can_view || permissions.can_add || permissions.can_edit || permissions.can_delete) {
      return permissions;
    }
  }

  return { can_view: false, can_add: false, can_edit: false, can_delete: false };
}

export async function fetchSponsors(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();
    const userId = String(req.query?.userId || "").trim();
    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    const permissions = await getSponsorPermissions(userId);
    if (!permissions.can_view) {
      return res.status(403).json({ success: false, message: "You do not have view access for sponsors" });
    }
    const payload = await getOrSetServerCache(
      `sponsors:${trustId}`,
      async () => {
        const setuTrustId = await getSetuTrustId();
        const sponsorTrustIds = [...new Set([trustId, setuTrustId].filter(Boolean))];

        let sponsorsQuery = supabase
          .from(SPONSORS_TABLE)
          .select(getSponsorSelectColumns())
          .order("name", { ascending: true });

        if (sponsorTrustIds.length > 0) {
          sponsorsQuery = sponsorsQuery.in("trust_id", sponsorTrustIds);
        }

        const { data: sponsors, error: sponsorsError } = await sponsorsQuery;
        if (sponsorsError) throw new Error(sponsorsError.message);

        const { data: flashes, error: flashesError } = await supabase
          .from(SPONSOR_FLASH_TABLE)
          .select("*")
          .eq("trust_id", trustId);
        if (flashesError) {
          const message = String(flashesError.message || "").toLowerCase();
          if (!message.includes("could not find the table") && !(message.includes("relation") && message.includes("does not exist"))) {
            throw new Error(flashesError.message);
          }
        }

        const flashBySponsor = new Map((flashes || []).map((row) => [row.sponsor_id, row]));

        const rows = (sponsors || [])
          .map((sponsor) => {
            const flash = flashBySponsor.get(sponsor.id) || null;
            const effectiveStatus = getEffectiveFlashStatus(flash);
            const sponsorTrustId = String(sponsor.trust_id || "");
            const isMy = sponsorTrustId === trustId;
            const isSetu = Boolean(setuTrustId && sponsorTrustId === setuTrustId);

            return {
              ...sponsor,
              co_partner: sponsor.copartner || "",
              contactnumber2: sponsor.contactnumber2 ? String(sponsor.contactnumber2) : "",
              contactnumber3: sponsor.contactnumber3 ? String(sponsor.contactnumber3) : "",
              email_id2: sponsor.emailid2 || "",
              email_id3: sponsor.emailid3 || "",
              address1: sponsor.address || "",
              whatsapp_no: sponsor.whatsapp_number ? String(sponsor.whatsapp_number) : "",
              image_size_kb: sponsor.size ?? null,
              is_my: isMy,
              is_setu: isSetu,
              flash_id: flash?.id || null,
              flash_status: effectiveStatus,
              flash_priority: flash?.priority ?? null,
              duration_seconds: flash?.duration_seconds ?? 5,
              start_date: flash?.start_date || null,
              end_date: flash?.end_date || null
            };
          })
          .filter(Boolean);

        return {
          data: rows,
          summary: {
            total: rows.length,
            my: rows.filter((r) => r.is_my).length,
            others: rows.filter((r) => !r.is_my).length,
            active: rows.filter((r) => r.flash_status === "active").length,
            inactive: rows.filter((r) => r.flash_status !== "active").length
          }
        };
      },
      SPONSORS_CACHE_TTL_MS
    );

    return res.status(200).json({ success: true, ...payload, permissions });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function uploadSponsorImage(req, res) {
  try {
    const trustId = String(req.body?.trustId || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const value = String(req.body?.value || req.body?.photo_url || "").trim();
    const name = String(req.body?.name || req.body?.fileName || "").trim();

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!value) {
      return res.status(400).json({ success: false, message: "image value is required" });
    }

    const permissions = await getSponsorPermissions(userId);
    if (!permissions.can_add && !permissions.can_edit) {
      return res.status(403).json({ success: false, message: "You do not have access to upload sponsor images" });
    }

    const uploaded = await uploadSponsorImageToBucket({ value, trustId, name });
    return res.status(200).json({ success: true, data: uploaded });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createSponsor(req, res) {
  try {
    const trustId = String(req.body?.trustId || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const name = String(req.body?.name || "").trim();
    const companyName = String(req.body?.company_name || "").trim();

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!name) {
      return res.status(400).json({ success: false, message: "name is required" });
    }
    if (!companyName) {
      return res.status(400).json({ success: false, message: "company_name is required" });
    }
    const permissions = await getSponsorPermissions(userId);
    if (!permissions.can_add) {
      return res.status(403).json({ success: false, message: "You do not have add access for sponsors" });
    }

    const payload = buildSponsorPayload(req.body, false);

    const { data, error } = await supabase
      .from(SPONSORS_TABLE)
      .insert([payload])
      .select(getSponsorSelectColumns())
      .single();

    if (error) throw new Error(error.message);
    invalidateServerCache("sponsors:");
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateSponsor(req, res) {
  try {
    const id = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const name = String(req.body?.name || "").trim();
    const companyName = String(req.body?.company_name || "").trim();

    if (!id) {
      return res.status(400).json({ success: false, message: "sponsor id is required" });
    }
    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!name) {
      return res.status(400).json({ success: false, message: "name is required" });
    }
    if (!companyName) {
      return res.status(400).json({ success: false, message: "company_name is required" });
    }
    const permissions = await getSponsorPermissions(userId);
    if (!permissions.can_edit) {
      return res.status(403).json({ success: false, message: "You do not have edit access for sponsors" });
    }

    const { data: existingSponsor, error: existingError } = await supabase
      .from(SPONSORS_TABLE)
      .select("id, trust_id")
      .eq("id", id)
      .maybeSingle();

    if (existingError) throw new Error(existingError.message);
    if (!existingSponsor) {
      return res.status(404).json({ success: false, message: "Sponsor not found" });
    }
    if (String(existingSponsor.trust_id || "") !== trustId) {
      return res.status(403).json({ success: false, message: "Only your sponsors can be edited" });
    }

    const payload = buildSponsorPayload(req.body, true);

    const { data, error } = await supabase
      .from(SPONSORS_TABLE)
      .update(payload)
      .eq("id", id)
      .eq("trust_id", trustId)
      .select(getSponsorSelectColumns())
      .single();

    if (error) throw new Error(error.message);
    invalidateServerCache("sponsors:");
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateSponsorFlash(req, res) {
  try {
    const sponsorId = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const status = String(req.body?.status || "").trim().toLowerCase();
    const durationSeconds = Number(req.body?.duration_seconds);
    const priorityValue = req.body?.priority;
    const hasStartDate = Object.prototype.hasOwnProperty.call(req.body || {}, "start_date");
    const hasEndDate = Object.prototype.hasOwnProperty.call(req.body || {}, "end_date");

    if (!sponsorId) {
      return res.status(400).json({ success: false, message: "sponsor id is required" });
    }
    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!["active", "inactive"].includes(status)) {
      return res.status(400).json({ success: false, message: "status must be active or inactive" });
    }
    const permissions = await getSponsorPermissions(userId);
    if (!permissions.can_edit) {
      return res.status(403).json({ success: false, message: "You do not have edit access for sponsors" });
    }

    const setuTrustId = await getSetuTrustId();
    const allowedSponsorTrustIds = [...new Set([trustId, setuTrustId].filter(Boolean))];
    const { data: sponsor, error: sponsorError } = await supabase
      .from(SPONSORS_TABLE)
      .select("id, trust_id")
      .eq("id", sponsorId)
      .maybeSingle();

    if (sponsorError) throw new Error(sponsorError.message);
    if (!sponsor) {
      return res.status(404).json({ success: false, message: "Sponsor not found" });
    }
    if (!allowedSponsorTrustIds.includes(String(sponsor.trust_id || ""))) {
      return res.status(403).json({ success: false, message: "Only visible sponsors can be updated in flash" });
    }

    const { data: existingFlash, error: existingFlashError } = await supabase
      .from(SPONSOR_FLASH_TABLE)
      .select("id, priority, duration_seconds, start_date, end_date")
      .eq("trust_id", trustId)
      .eq("sponsor_id", sponsorId)
      .maybeSingle();

    if (existingFlashError) throw new Error(existingFlashError.message);

    const payload = {
      trust_id: trustId,
      sponsor_id: sponsorId,
      priority: Number.isFinite(Number(priorityValue)) ? Number(priorityValue) : existingFlash?.priority ?? null,
      duration_seconds: Number.isFinite(durationSeconds) ? durationSeconds : existingFlash?.duration_seconds ?? 5,
      start_date: hasStartDate ? req.body.start_date || null : existingFlash?.start_date || null,
      end_date: hasEndDate ? req.body.end_date || null : existingFlash?.end_date || null
    };

    const startDate = normalizeDateValue(payload.start_date);
    const endDate = normalizeDateValue(payload.end_date);
    const hasValidDateRange = Boolean(startDate && endDate && startDate <= endDate);

    if (status === "active") {
      if (!hasValidDateRange) {
        return res.status(400).json({
          success: false,
          message: "Please schedule valid start and end dates before activating sponsor"
        });
      }

      const now = new Date();
      if (now < startDate || now > endDate) {
        return res.status(400).json({
          success: false,
          message: "Sponsor can be activated only within the scheduled date range"
        });
      }
    }

    payload.status = status === "active" && hasValidDateRange ? "active" : "inactive";

    let data;
    let error;

    if (existingFlash?.id) {
      ({ data, error } = await supabase
        .from(SPONSOR_FLASH_TABLE)
        .update(payload)
        .eq("id", existingFlash.id)
        .select("id, trust_id, sponsor_id, status, priority, duration_seconds, start_date, end_date")
        .single());
    } else {
      ({ data, error } = await supabase
        .from(SPONSOR_FLASH_TABLE)
        .insert([payload])
        .select("id, trust_id, sponsor_id, status, priority, duration_seconds, start_date, end_date")
        .single());
    }

    if (error) throw new Error(error.message);
    invalidateServerCache("sponsors:");
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function removeSponsorFlash(req, res) {
  try {
    const sponsorId = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || req.query?.trustId || "").trim();
    const userId = String(req.body?.userId || req.query?.userId || "").trim();

    if (!sponsorId) {
      return res.status(400).json({ success: false, message: "sponsor id is required" });
    }
    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    const permissions = await getSponsorPermissions(userId);
    if (!permissions.can_delete) {
      return res.status(403).json({ success: false, message: "You do not have delete access for sponsors" });
    }

    const setuTrustId = await getSetuTrustId();
    const allowedSponsorTrustIds = [...new Set([trustId, setuTrustId].filter(Boolean))];
    const { data: sponsor, error: sponsorError } = await supabase
      .from(SPONSORS_TABLE)
      .select("id, trust_id")
      .eq("id", sponsorId)
      .maybeSingle();

    if (sponsorError) throw new Error(sponsorError.message);
    if (!sponsor) {
      return res.status(404).json({ success: false, message: "Sponsor not found" });
    }
    if (!allowedSponsorTrustIds.includes(String(sponsor.trust_id || ""))) {
      return res.status(403).json({ success: false, message: "Only visible sponsors can be removed from flash" });
    }

    const { data: updatedSponsor, error: sponsorUpdateError } = await supabase
      .from(SPONSORS_TABLE)
      .update({
        trust_id: REMOVED_SPONSOR_TRUST_ID,
        updated_at: new Date().toISOString()
      })
      .eq("id", sponsorId)
      .select(getSponsorSelectColumns())
      .single();

    if (sponsorUpdateError) throw new Error(sponsorUpdateError.message);

    const { error } = await supabase
      .from(SPONSOR_FLASH_TABLE)
      .delete()
      .eq("trust_id", trustId)
      .eq("sponsor_id", sponsorId);

    if (error) throw new Error(error.message);
    invalidateServerCache("sponsors:");
    return res.status(200).json({
      success: true,
      data: {
        sponsor: updatedSponsor || { id: sponsorId, trust_id: trustId },
        sponsor_id: sponsorId,
        removed: true
      }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
