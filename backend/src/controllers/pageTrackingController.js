import { supabase } from "../config/supabaseClient.js";

const PAGE_TRACKING_RPC = "page_tracking_rpc";
const ALLOWED_ACTIONS = new Set([
  "route_view",
  "route_add",
  "route_edit",
  "route_delete",
  "activity_add",
  "activity_view"
]);

export async function handlePageTracking(req, res) {
  const action = String(req.body?.action || "").trim();
  const payload = req.body?.payload ?? {};

  if (!ALLOWED_ACTIONS.has(action)) {
    return res.status(400).json({ success: false, message: `Unsupported page tracking action: ${action}`, code: "UNSUPPORTED_ACTION" });
  }

  try {
    const { data, error } = await supabase.rpc(PAGE_TRACKING_RPC, {
      p_action: action,
      p_payload: payload
    });

    if (error) {
      // Supabase/Postgres-level failure (connection, syntax, unexpected
      // exception) — distinct from a deterministic validation failure the RPC
      // itself already diagnosed below, so the frontend knows this one is
      // worth a bounded retry.
      return res.status(500).json({ success: false, message: error.message, code: "RPC_ERROR" });
    }

    if (data?.success === false) {
      // The RPC validated its own input and rejected the whole request
      // (e.g. action-level payload shape) — deterministic, never retry as-is.
      return res.status(422).json({
        success: false,
        message: data.error || data.message || "Page tracking request failed.",
        code: data.code || "VALIDATION_ERROR",
        data
      });
    }

    // Note: for activity_add, a 200 here can still contain per-event
    // rejections inside data.data.errors (partial batch success) — that's
    // intentional so one bad event doesn't block the rest of the batch.
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message, code: "SERVER_ERROR" });
  }
}
