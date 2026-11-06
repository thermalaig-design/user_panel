import { initializeApp, getApps, getApp, cert } from 'firebase-admin/app';
import { getMessaging as getFcmMessaging } from 'firebase-admin/messaging';
import { supabase } from '../config/supabaseClient.js';

const ID_CHUNK = 100;       // keeps request URLs short
const TOKEN_CHUNK = 25;     // FCM tokens are ~160 chars each
const PAGE_SIZE = 1000;     // PostgREST default row cap
const FCM_BATCH = 500;      // sendEachForMulticast max

let messagingInstance = null;
let warnedMissingEnv = false;

// Strip surrounding quotes/whitespace and any stray \r / \n / spaces inside the value.
const cleanB64 = (raw) => {
  let v = String(raw ?? '').trim();
  while (/^["'`]|["'`]$/.test(v)) v = v.replace(/^["'`]+|["'`]+$/g, '').trim();
  return v.replace(/\s+/g, '');
};

export const getMessaging = () => {
  if (messagingInstance) return messagingInstance;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON_BASE64;
  if (!raw) {
    if (!warnedMissingEnv) {
      console.warn('[push] FIREBASE_SERVICE_ACCOUNT_JSON_BASE64 is not set; push is skipped.');
      warnedMissingEnv = true;
    }
    return null;
  }

  // Never log any part of the value, only these diagnostics.
  const diag = {
    set: true,
    rawLength: raw.length,
    cleanLength: 0,
    base64Decoded: false,
    jsonParsed: false,
    typeIsServiceAccount: false,
    hasPrivateKey: false,
    error: null,
  };
  try {
    const b64 = cleanB64(raw);
    diag.cleanLength = b64.length;

    const decoded = Buffer.from(b64, 'base64').toString('utf8');
    diag.base64Decoded = decoded.length > 0;

    const credentials = JSON.parse(decoded);
    diag.jsonParsed = true;
    diag.typeIsServiceAccount = credentials?.type === 'service_account';
    diag.hasPrivateKey = typeof credentials?.private_key === 'string' && credentials.private_key.length > 0;

    // PEM keys often arrive with literal "\n" sequences (or CRLF) after env round-trips.
    if (diag.hasPrivateKey) {
      credentials.private_key = credentials.private_key.replace(/\\n/g, '\n').replace(/\r/g, '');
    }

    const app = getApps().length ? getApp() : initializeApp({ credential: cert(credentials) });
    messagingInstance = getFcmMessaging(app);
    return messagingInstance;
  } catch (err) {
    diag.error = String(err?.message || err);
    console.error(
      `[push] Invalid Firebase service account env; push is skipped. ` +
        `set=${diag.set} rawLength=${diag.rawLength} cleanLength=${diag.cleanLength} ` +
        `base64Decoded=${diag.base64Decoded} jsonParsed=${diag.jsonParsed} ` +
        `type=service_account:${diag.typeIsServiceAccount} privateKeyPresent=${diag.hasPrivateKey} ` +
        `error="${diag.error}"`
    );
    return null;
  }
};

const chunk = (arr, size) => {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

const last10 = (value) => {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
};

// Run a paged query; build(from, to) must return a fresh supabase query with .range(from, to).
const fetchAll = async (build) => {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await build(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
};

const loadRecipientMemberIds = async (notificationId) => {
  const rows = await fetchAll((from, to) =>
    supabase
      .from('notification_recipients')
      .select('member_id')
      .eq('notification_id', notificationId)
      .order('id', { ascending: true })
      .range(from, to)
  );
  return [...new Set(rows.map((r) => r.member_id).filter(Boolean))];
};

// Returns [{ token, rowId, metadata, actionAt }] for devices that are currently logged in.
const resolveDeviceRows = async (memberIds) => {
  const personIds = new Set();
  const mobileByPerson = new Map();

  for (const ids of chunk(memberIds, ID_CHUNK)) {
    const { data, error } = await supabase
      .from('reg_members')
      .select('id, members_id, "Mobile"')
      .in('id', ids);
    if (error) throw error;
    for (const row of data || []) {
      if (!row.members_id) continue;
      const pid = String(row.members_id);
      personIds.add(pid);
      const m = last10(row.Mobile);
      if (m && !mobileByPerson.has(pid)) mobileByPerson.set(pid, m);
    }
  }

  const SELECT = 'id, members_id, mobile, action_at, metadata';
  const byRowId = new Map();
  const personsWithRows = new Set();

  // Main path: person id (members_id), no trust or platform filter.
  for (const ids of chunk([...personIds], ID_CHUNK)) {
    const rows = await fetchAll((from, to) =>
      supabase
        .from('member_session')
        .select(SELECT)
        .in('members_id', ids)
        .eq('action_type', 'login')
        .not('metadata->>fcm_token', 'is', null)
        .order('id', { ascending: true })
        .range(from, to)
    );
    for (const row of rows) {
      byRowId.set(row.id, row);
      personsWithRows.add(String(row.members_id));
    }
  }

  // Fallback: persons with no token row by members_id -> match by mobile (10 digits or 91 + 10).
  const fallbackMobiles = [];
  for (const pid of personIds) {
    if (personsWithRows.has(pid)) continue;
    const m = mobileByPerson.get(pid);
    if (m) fallbackMobiles.push(m, `91${m}`);
  }
  for (const mobiles of chunk([...new Set(fallbackMobiles)], ID_CHUNK)) {
    const rows = await fetchAll((from, to) =>
      supabase
        .from('member_session')
        .select(SELECT)
        .in('mobile', mobiles)
        .eq('action_type', 'login')
        .not('metadata->>fcm_token', 'is', null)
        .order('id', { ascending: true })
        .range(from, to)
    );
    for (const row of rows) byRowId.set(row.id, row);
  }

  const candidates = [...byRowId.values()]
    .map((r) => ({
      token: String(r.metadata?.fcm_token || '').trim(),
      rowId: r.id,
      metadata: r.metadata || {},
      actionAt: r.action_at ? new Date(r.action_at).getTime() : 0,
    }))
    .filter((r) => r.token);

  // Drop tokens that appear in a LATER logout/autologout row (offline-logout safety net).
  const latestLogoutByToken = new Map();
  for (const tokens of chunk([...new Set(candidates.map((c) => c.token))], TOKEN_CHUNK)) {
    const rows = await fetchAll((from, to) =>
      supabase
        .from('member_session')
        .select('action_at, metadata')
        .in('action_type', ['logout', 'autologout'])
        .in('metadata->>fcm_token', tokens)
        .order('id', { ascending: true })
        .range(from, to)
    );
    for (const row of rows) {
      const t = String(row.metadata?.fcm_token || '').trim();
      const at = row.action_at ? new Date(row.action_at).getTime() : 0;
      if (t && at > (latestLogoutByToken.get(t) || 0)) latestLogoutByToken.set(t, at);
    }
  }

  return candidates.filter((c) => !(latestLogoutByToken.get(c.token) > c.actionAt));
};

const removeTokenFromRows = async (deviceRows) => {
  await Promise.all(
    deviceRows.map(async (d) => {
      const { fcm_token: _t, fcm_updated_at: _u, ...rest } = d.metadata || {};
      await supabase.from('member_session').update({ metadata: rest }).eq('id', d.rowId);
    })
  );
};

const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

export const sendPush = async (notification) => {
  if (!notification?.id) return;
  if (notification.expires_at && new Date(notification.expires_at) <= new Date()) return;

  const messaging = getMessaging();
  if (!messaging) return;

  const memberIds = await loadRecipientMemberIds(notification.id);
  if (!memberIds.length) return;

  const deviceRows = await resolveDeviceRows(memberIds);
  if (!deviceRows.length) return;

  const rowsByToken = new Map();
  for (const d of deviceRows) {
    if (!rowsByToken.has(d.token)) rowsByToken.set(d.token, []);
    rowsByToken.get(d.token).push(d);
  }
  const tokens = [...rowsByToken.keys()];

  const body = String(notification.message || '').slice(0, 200);
  const payload = {
    notification: { title: String(notification.title || 'Notification'), body },
    data: {
      notificationId: String(notification.id),
      trust_id: String(notification.trust_id ?? ''),
      click_action: String(notification.click_action ?? ''),
      open: 'notifications',
    },
    android: { priority: 'high' },
    apns: { payload: { aps: { sound: 'default' } } },
  };

  let sent = 0;
  let failed = 0;
  for (const batch of chunk(tokens, FCM_BATCH)) {
    const res = await messaging.sendEachForMulticast({ ...payload, tokens: batch });
    sent += res.successCount;
    failed += res.failureCount;
    const dead = [];
    res.responses.forEach((r, i) => {
      if (!r.success && INVALID_TOKEN_CODES.has(r.error?.code)) dead.push(...(rowsByToken.get(batch[i]) || []));
    });
    if (dead.length) await removeTokenFromRows(dead).catch(() => {});
  }
  console.log(`[push] notification ${notification.id}: devices=${tokens.length} sent=${sent} failed=${failed}`);
};


// import admin from "firebase-admin";
// import { supabase } from "../config/supabaseClient.js";

// const ID_CHUNK = 100; // keeps request URLs short
// const TOKEN_CHUNK = 25; // FCM tokens are ~160 chars each
// const PAGE_SIZE = 1000; // PostgREST default row cap
// const FCM_BATCH = 500; // sendEachForMulticast max

// let messagingInstance = null;
// let warnedMissingEnv = false;

// const getMessaging = () => {
//   if (messagingInstance) return messagingInstance;
//   const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_JSON_BASE64;
//   if (!b64) {
//     if (!warnedMissingEnv) {
//       console.warn("[push] FIREBASE_SERVICE_ACCOUNT_JSON_BASE64 is not set; push is skipped.");
//       warnedMissingEnv = true;
//     }
//     return null;
//   }
//   try {
//     const credentials = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
//     const app = admin.apps.length
//       ? admin.app()
//       : admin.initializeApp({ credential: admin.credential.cert(credentials) });
//     messagingInstance = admin.messaging(app);
//     return messagingInstance;
//   } catch {
//     console.error("[push] Invalid Firebase service account env; push is skipped.");
//     return null;
//   }
// };

// const chunk = (arr, size) => {
//   const out = [];
//   for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
//   return out;
// };

// const last10 = (value) => {
//   const digits = String(value ?? "").replace(/\D/g, "");
//   return digits.length >= 10 ? digits.slice(-10) : "";
// };

// // Run a paged query; build(from, to) must return a fresh supabase query with .range(from, to).
// const fetchAll = async (build) => {
//   const rows = [];
//   for (let from = 0; ; from += PAGE_SIZE) {
//     const { data, error } = await build(from, from + PAGE_SIZE - 1);
//     if (error) throw error;
//     rows.push(...(data || []));
//     if (!data || data.length < PAGE_SIZE) break;
//   }
//   return rows;
// };

// const loadRecipientMemberIds = async (notificationId) => {
//   const rows = await fetchAll((from, to) =>
//     supabase
//       .from("notification_recipients")
//       .select("member_id")
//       .eq("notification_id", notificationId)
//       .order("id", { ascending: true })
//       .range(from, to)
//   );
//   return [...new Set(rows.map((r) => r.member_id).filter(Boolean))];
// };

// // Returns [{ token, rowId, metadata, actionAt }] for devices that are currently logged in.
// const resolveDeviceRows = async (memberIds) => {
//   const personIds = new Set();
//   const mobileByPerson = new Map();

//   for (const ids of chunk(memberIds, ID_CHUNK)) {
//     const { data, error } = await supabase
//       .from("reg_members")
//       .select('id, members_id, "Mobile"')
//       .in("id", ids);
//     if (error) throw error;
//     for (const row of data || []) {
//       if (!row.members_id) continue;
//       const pid = String(row.members_id);
//       personIds.add(pid);
//       const m = last10(row.Mobile);
//       if (m && !mobileByPerson.has(pid)) mobileByPerson.set(pid, m);
//     }
//   }

//   const SELECT = "id, members_id, mobile, action_at, metadata";
//   const byRowId = new Map();
//   const personsWithRows = new Set();

//   // Main path: person id (members_id), no trust or platform filter.
//   for (const ids of chunk([...personIds], ID_CHUNK)) {
//     const rows = await fetchAll((from, to) =>
//       supabase
//         .from("member_session")
//         .select(SELECT)
//         .in("members_id", ids)
//         .eq("action_type", "login")
//         .not("metadata->>fcm_token", "is", null)
//         .order("id", { ascending: true })
//         .range(from, to)
//     );
//     for (const row of rows) {
//       byRowId.set(row.id, row);
//       personsWithRows.add(String(row.members_id));
//     }
//   }

//   // Fallback: persons with no token row by members_id -> match by mobile (10 digits or 91 + 10).
//   const fallbackMobiles = [];
//   for (const pid of personIds) {
//     if (personsWithRows.has(pid)) continue;
//     const m = mobileByPerson.get(pid);
//     if (m) fallbackMobiles.push(m, `91${m}`);
//   }
//   for (const mobiles of chunk([...new Set(fallbackMobiles)], ID_CHUNK)) {
//     const rows = await fetchAll((from, to) =>
//       supabase
//         .from("member_session")
//         .select(SELECT)
//         .in("mobile", mobiles)
//         .eq("action_type", "login")
//         .not("metadata->>fcm_token", "is", null)
//         .order("id", { ascending: true })
//         .range(from, to)
//     );
//     for (const row of rows) byRowId.set(row.id, row);
//   }

//   const candidates = [...byRowId.values()]
//     .map((r) => ({
//       token: String(r.metadata?.fcm_token || "").trim(),
//       rowId: r.id,
//       metadata: r.metadata || {},
//       actionAt: r.action_at ? new Date(r.action_at).getTime() : 0
//     }))
//     .filter((r) => r.token);

//   // Drop tokens that appear in a LATER logout/autologout row (offline-logout safety net).
//   const latestLogoutByToken = new Map();
//   for (const tokens of chunk([...new Set(candidates.map((c) => c.token))], TOKEN_CHUNK)) {
//     const rows = await fetchAll((from, to) =>
//       supabase
//         .from("member_session")
//         .select("action_at, metadata")
//         .in("action_type", ["logout", "autologout"])
//         .in("metadata->>fcm_token", tokens)
//         .order("id", { ascending: true })
//         .range(from, to)
//     );
//     for (const row of rows) {
//       const t = String(row.metadata?.fcm_token || "").trim();
//       const at = row.action_at ? new Date(row.action_at).getTime() : 0;
//       if (t && at > (latestLogoutByToken.get(t) || 0)) latestLogoutByToken.set(t, at);
//     }
//   }

//   return candidates.filter((c) => !(latestLogoutByToken.get(c.token) > c.actionAt));
// };

// const removeTokenFromRows = async (deviceRows) => {
//   await Promise.all(
//     deviceRows.map(async (d) => {
//       const { fcm_token: _t, fcm_updated_at: _u, ...rest } = d.metadata || {};
//       await supabase.from("member_session").update({ metadata: rest }).eq("id", d.rowId);
//     })
//   );
// };

// const INVALID_TOKEN_CODES = new Set([
//   "messaging/registration-token-not-registered",
//   "messaging/invalid-registration-token"
// ]);

// export const sendPush = async (notification) => {
//   if (!notification?.id) return;
//   if (notification.expires_at && new Date(notification.expires_at) <= new Date()) return;

//   const messaging = getMessaging();
//   if (!messaging) return;

//   const memberIds = await loadRecipientMemberIds(notification.id);
//   if (!memberIds.length) return;

//   const deviceRows = await resolveDeviceRows(memberIds);
//   if (!deviceRows.length) return;

//   const rowsByToken = new Map();
//   for (const d of deviceRows) {
//     if (!rowsByToken.has(d.token)) rowsByToken.set(d.token, []);
//     rowsByToken.get(d.token).push(d);
//   }
//   const tokens = [...rowsByToken.keys()];

//   const body = String(notification.message || "").slice(0, 200);
//   const payload = {
//     notification: { title: String(notification.title || "Notification"), body },
//     data: {
//       notificationId: String(notification.id),
//       trust_id: String(notification.trust_id ?? ""),
//       click_action: String(notification.click_action ?? ""),
//       open: "notifications"
//     },
//     android: { priority: "high" },
//     apns: { payload: { aps: { sound: "default" } } }
//   };

//   let sent = 0;
//   let failed = 0;
//   for (const batch of chunk(tokens, FCM_BATCH)) {
//     const res = await messaging.sendEachForMulticast({ ...payload, tokens: batch });
//     sent += res.successCount;
//     failed += res.failureCount;
//     const dead = [];
//     res.responses.forEach((r, i) => {
//       if (!r.success && INVALID_TOKEN_CODES.has(r.error?.code)) dead.push(...(rowsByToken.get(batch[i]) || []));
//     });
//     if (dead.length) await removeTokenFromRows(dead).catch(() => {});
//   }
//   console.log(`[push] notification ${notification.id}: devices=${tokens.length} sent=${sent} failed=${failed}`);
// };
