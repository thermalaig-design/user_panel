import { supabase } from "../config/supabaseClient.js";
import { ensureFeatureAccess, ensureModuleEnabledForTrust } from "../services/permissionService.js";

const DASHBOARD_TABLE = process.env.DASHBOARD_TABLE || "dashboard";
const REG_MEMBERS_TABLE = process.env.REG_MEMBERS_TABLE || "reg_members";
const MEMBER_ROLES_TABLE = process.env.MEMBER_ROLES_TABLE || "member_roles";
const EVENTS_TABLE = process.env.EVENTS_TABLE || "events";
const NOTICEBOARD_TABLE = process.env.NOTICEBOARD_TABLE || "noticeboard";
const GALLERY_FOLDERS_TABLE = process.env.GALLERY_FOLDERS_TABLE || "gallery_folders";
const GALLERY_PHOTOS_TABLE = process.env.GALLERY_PHOTOS_TABLE || "gallery_photos";
const USER_TABLE_CANDIDATES = [...new Set([process.env.USERS_TABLE, "users", "Users", "user"].filter(Boolean))];
const QUERY_BATCH_SIZE = 100;
const CATALOG_RPC = "get_products_by_trust_id";
const PURCHASE_RPC = "manage_purchase_by_member";

function cleanText(value) {
  return String(value || "").trim();
}

function toDateValue(value) {
  const text = cleanText(value);
  if (!text) return null;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function isMissingTableError(error) {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("could not find the table") || (message.includes("relation") && message.includes("does not exist"));
}

function normalizeEventStatus(value) {
  return cleanText(value).toLowerCase() === "inactive" ? "paused" : "active";
}

function normalizeNoticeStatus(value) {
  return cleanText(value).toLowerCase() === "inactive" ? "paused" : "active";
}

function chunkArray(values = [], size = QUERY_BATCH_SIZE) {
  const chunks = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

function startOfCurrentMonth() {
  const date = new Date();
  date.setDate(1);
  date.setHours(0, 0, 0, 0);
  return date;
}

function startOfNextMonth() {
  const date = startOfCurrentMonth();
  date.setMonth(date.getMonth() + 1);
  return date;
}

function getPurchaseDate(purchase = {}) {
  const value = purchase.created_at || purchase.createdAt || purchase.purchase_date || purchase.purchaseDate || purchase.order_date || purchase.orderDate || purchase.start_date || purchase.startDate;
  return toDateValue(value);
}

function getPurchaseQuantity(purchase = {}) {
  const quantity = Number(purchase.quantity || purchase.qty || 1);
  return Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
}

function buildProductOverviewPriceLookup(catalogData = {}) {
  const map = new Map();
  let totalProducts = 0;

  for (const category of catalogData?.categories || []) {
    for (const product of category.products || []) {
      totalProducts += 1;
      for (const price of product.prices || []) {
        if (!price?.id) continue;
        map.set(String(price.id), {
          id: product.id || null,
          name: product.product_name || product.name || "Unnamed product",
          code: product.product_code || product.productCode || ""
        });
      }
    }
  }

  return { totalProducts, priceLookup: map };
}

async function fetchCount(table, column = "*", filters = []) {
  const query = supabase.from(table).select(column, { count: "exact", head: true });
  for (const [operator, field, value] of filters) {
    if (operator === "eq") query.eq(field, value);
    if (operator === "in") query.in(field, value);
  }

  const { count, error } = await query;
  if (error) {
    if (isMissingTableError(error)) return 0;
    throw new Error(error.message);
  }
  return Number(count || 0);
}

async function fetchPanelUsersCount(trustId) {
  for (const table of USER_TABLE_CANDIDATES) {
    const { count, error } = await supabase.from(table).select("*", { count: "exact", head: true }).eq("trust_id", trustId);
    if (error) {
      if (isMissingTableError(error)) continue;
      throw new Error(error.message);
    }
    return Number(count || 0);
  }

  return 0;
}

async function fetchRoleCounts(regIds = []) {
  if (!regIds.length) {
    return { elected: 0, committee: 0 };
  }

  const combinedRows = [];

  for (const regIdBatch of chunkArray(regIds)) {
    const { data, error } = await supabase
      .from(MEMBER_ROLES_TABLE)
      .select("role_type, reg_id")
      .in("reg_id", regIdBatch);

    if (error) {
      if (isMissingTableError(error)) {
        return { elected: 0, committee: 0 };
      }
      throw new Error(error.message);
    }

    combinedRows.push(...(data || []));
  }

  return combinedRows.reduce(
    (acc, item) => {
      const type = cleanText(item.role_type).toLowerCase();
      if (type === "elected") acc.elected += 1;
      else acc.committee += 1;
      return acc;
    },
    { elected: 0, committee: 0 }
  );
}

async function fetchRecentNotices(trustId) {
  const { data, error } = await supabase
    .from(NOTICEBOARD_TABLE)
    .select("id, name, description, start_date, end_date, status")
    .eq("trust_id", trustId)
    .order("start_date", { ascending: false, nullsFirst: false })
    .limit(5);

  if (error) {
    if (isMissingTableError(error)) return [];
    throw new Error(error.message);
  }

  return (data || []).map((item) => ({
    id: item.id,
    title: item.name || "Untitled notice",
    description: item.description || "",
    start_date: item.start_date || null,
    end_date: item.end_date || null,
    status: normalizeNoticeStatus(item.status)
  }));
}

async function fetchUpcomingEvents(trustId) {
  const { data, error } = await supabase
    .from(EVENTS_TABLE)
    .select("*")
    .eq("trust_id", trustId)
    .limit(25);

  if (error) {
    if (isMissingTableError(error)) return [];
    throw new Error(error.message);
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return (data || [])
    .map((item) => ({
      id: item.id,
      title: item.title || "Untitled event",
      description: item.description || "",
      location: item.location || "",
      start_date: item.starteventdate || item.startEventDate || item.start_date || item.event_date || item.date || null,
      start_time: item.starttime || item.startTime || item.time || null,
      status: normalizeEventStatus(item.status)
    }))
    .filter((item) => {
      const date = toDateValue(item.start_date);
      return !date || date >= today;
    })
    .sort((left, right) => {
      const leftDate = toDateValue(left.start_date);
      const rightDate = toDateValue(right.start_date);
      const leftTs = leftDate ? leftDate.getTime() : Number.MAX_SAFE_INTEGER;
      const rightTs = rightDate ? rightDate.getTime() : Number.MAX_SAFE_INTEGER;
      return leftTs - rightTs;
    })
    .slice(0, 5);
}

async function syncDashboardRow(trustId, stats) {
  const payload = {
    trust_id: trustId,
    total_members: stats.total_members,
    panel_users: stats.panel_users,
    live_events: stats.live_events,
    elected_members: stats.elected_members,
    committee_members: stats.committee_members,
    gallery_uploads: stats.gallery_uploads,
    announcements_sent: stats.announcements_sent,
    updated_at: new Date().toISOString()
  };

  const { error } = await supabase.from(DASHBOARD_TABLE).upsert(payload, { onConflict: "trust_id" });
  if (error && !isMissingTableError(error)) {
    throw new Error(error.message);
  }
}

export async function fetchDashboard(req, res) {
  try {
    const trustId = cleanText(req.query?.trustId || req.query?.trust_id);
    const userId = cleanText(req.query?.userId || req.query?.user_id);

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }

    const permissions = { can_view: true, can_add: false, can_edit: false, can_delete: false };

    const { data: regMembers, error: regMembersError } = await supabase
      .from(REG_MEMBERS_TABLE)
      .select("id")
      .eq("trust_id", trustId);

    if (regMembersError) {
      if (!isMissingTableError(regMembersError)) {
        throw new Error(regMembersError.message);
      }
    }

    const regIds = (regMembers || []).map((item) => item.id).filter(Boolean);
    const roleCounts = await fetchRoleCounts(regIds);

    const [totalMembers, panelUsers, liveEvents, announcementsSent, recentNotices, upcomingEvents] = await Promise.all([
      fetchCount(REG_MEMBERS_TABLE, "*", [["eq", "trust_id", trustId]]),
      fetchPanelUsersCount(trustId),
      fetchCount(EVENTS_TABLE, "*", [["eq", "trust_id", trustId], ["eq", "status", "active"]]),
      fetchCount(NOTICEBOARD_TABLE, "*", [["eq", "trust_id", trustId]]),
      fetchRecentNotices(trustId),
      fetchUpcomingEvents(trustId)
    ]);

    let galleryUploads = 0;
    if (GALLERY_PHOTOS_TABLE) {
      const { data: folders, error: folderError } = await supabase
        .from(GALLERY_FOLDERS_TABLE)
        .select("id")
        .eq("trust_id", trustId);

      if (folderError) {
        if (!isMissingTableError(folderError)) {
          throw new Error(folderError.message);
        }
      } else {
        const folderIds = (folders || []).map((item) => item.id).filter(Boolean);
        if (folderIds.length > 0) {
          galleryUploads = await fetchCount(GALLERY_PHOTOS_TABLE, "*", [["in", "folder_id", folderIds]]);
        }
      }
    }

    const stats = {
      total_members: totalMembers,
      panel_users: panelUsers,
      live_events: liveEvents,
      elected_members: roleCounts.elected,
      committee_members: roleCounts.committee,
      gallery_uploads: galleryUploads,
      announcements_sent: announcementsSent
    };

    await syncDashboardRow(trustId, stats);

    return res.status(200).json({
      success: true,
      data: {
        trust_id: trustId,
        ...stats,
        recent_notices: recentNotices,
        upcoming_events: upcomingEvents,
        updated_at: new Date().toISOString()
      },
      permissions
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function fetchProductsOverview(req, res) {
  try {
    const trustId = cleanText(req.query?.trustId || req.query?.trust_id);

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }

    if (!(await ensureModuleEnabledForTrust(req, res, trustId, "products", "Products"))) return;
    if (!(await ensureFeatureAccess(req, res, "Products", "view", "products"))) return;

    const { data: catalogData, error: catalogError } = await supabase.rpc(CATALOG_RPC, {
      p_trust_id: trustId,
      p_action: "get"
    });
    if (catalogError) throw new Error(catalogError.message);
    if (catalogData?.success === false) throw new Error(catalogData.error || "Failed to load products.");

    const { totalProducts, priceLookup } = buildProductOverviewPriceLookup(catalogData || {});

    const { data: purchaseData, error: purchaseError } = await supabase.rpc(PURCHASE_RPC, {
      p_member_id: null,
      p_trust_id: trustId,
      p_action: "get_all_by_trust",
      p_payload: null
    });
    if (purchaseError) throw new Error(purchaseError.message);
    if (purchaseData?.success === false) throw new Error(purchaseData.error || "Failed to load purchases.");

    const monthStart = startOfCurrentMonth();
    const monthEnd = startOfNextMonth();
    const monthlyPurchases = (purchaseData?.purchases || []).filter((purchase) => {
      const purchaseDate = getPurchaseDate(purchase);
      return purchaseDate && purchaseDate >= monthStart && purchaseDate < monthEnd;
    });

    const soldByProduct = new Map();
    for (const purchase of monthlyPurchases) {
      const priceId = String(purchase.product_price_id || purchase.productPriceId || "").trim();
      const product = priceLookup.get(priceId) || {
        id: purchase.product_id || null,
        name: purchase.product_name || "Unknown product",
        code: purchase.product_code || ""
      };
      const key = product.id || priceId || product.name;
      const current = soldByProduct.get(key) || {
        id: product.id,
        name: product.name,
        code: product.code,
        quantity: 0,
        orders: 0
      };
      current.quantity += getPurchaseQuantity(purchase);
      current.orders += 1;
      soldByProduct.set(key, current);
    }

    const mostSoldProduct = [...soldByProduct.values()]
      .sort((left, right) => right.quantity - left.quantity || right.orders - left.orders || String(left.name).localeCompare(String(right.name)))[0] || null;

    return res.status(200).json({
      success: true,
      data: {
        total_products: totalProducts,
        orders_this_month: monthlyPurchases.length,
        most_sold_product: mostSoldProduct
          ? {
              id: mostSoldProduct.id,
              name: mostSoldProduct.name,
              code: mostSoldProduct.code,
              quantity: mostSoldProduct.quantity,
              orders: mostSoldProduct.orders
            }
          : null
      }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
