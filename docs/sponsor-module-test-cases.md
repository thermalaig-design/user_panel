# Sponsors Module — Test Cases

Scope: `SponsorPage.jsx`, `SponsorCreatePage.jsx`, `sponsorService.js` (frontend) and
`sponsorRoutes.js` / `sponsorController.js` (backend), covering Add, Edit, Delete
(Remove-from-flash) and the **My** vs **Others** classification.

Reference logic (as implemented):
- **My** = sponsor's `trust_id` equals the currently selected trust's id.
- **Others** = sponsor's `trust_id` equals the fixed Setu trust id
  (`7dfd3e03-7ff9-4543-9485-e169a4586738`).
- A new sponsor is always created under the **current trust** → always lands in **My**.
- Edit and Remove are only exposed in the UI for **My** sponsors (`is_my` true);
  **Others** sponsors are view-only in the card preview.
- The Active/Inactive dropdown (flash status) is enabled for **both** My and Others
  sponsors when the user has edit permission — a trust can independently switch a
  Setu sponsor's flash on/off for its own display.

---

## A. Add Sponsor (My)

| ID | Title | Steps | Expected Result |
|----|-------|-------|------------------|
| A1 | Create sponsor with all required fields | Go to Sponsors → Create New Sponsor → fill Name + Company Name (+ optional fields) → Save | Sponsor is created, appears in list under **My** tab, `trust_id` = current trust id, toast/redirect to Sponsors list with new sponsor selected |
| A2 | Create sponsor with only mandatory fields | Fill only Name + Company Name, leave rest blank → Save | Save succeeds; optional fields render as `-` / blank in detail view |
| A3 | Missing Name | Leave Name blank, fill Company Name → Save | Inline error "Name and Company Name are required." Form not submitted |
| A4 | Missing Company Name | Fill Name, leave Company Name blank → Save | Same validation error, form not submitted |
| A5 | Invalid phone number (Contact Number 1) | Enter a number that is not exactly 10 digits → Save | Field-level error shown, save blocked |
| A6 | Invalid WhatsApp number | Enter non-10-digit WhatsApp number → Save | WhatsApp field error shown, save blocked |
| A7 | Duplicate/second/third contact numbers & emails | Add contact number 2/3 and email 2/3 via "+ add" fields → Save | All values persisted and shown in sponsor details |
| A8 | Upload sponsor photo | Choose an image ≤ configured size limit → Save | Image uploaded to storage bucket, `photo_url` set, shows in card preview |
| A9 | Oversized image | Upload an image over the size/compression limit | Image is compressed automatically (or rejected if compression still exceeds `MAX_IMAGE_BYTES`) — verify no crash and a clear message if rejected |
| A10 | Create without `can_add` permission | Log in as a user whose role has `can_add = false` → open Create Sponsor | "Create New Sponsor" action is hidden/disabled, or API returns `403 You do not have add access for sponsors` if attempted directly |
| A11 | Create without `trustId` (e.g. no trust selected) | Clear `selectedTrust` in localStorage → attempt create via API | API returns `400 trustId is required` |
| A12 | New sponsor lands in My, not Others | Create a sponsor → go back to list | Sponsor appears under **My** tab (count `my` +1), does **not** appear under **Others** |
| A13 | ref_no auto-generated | Create sponsor without specifying `ref_no` | A numeric `ref_no` is auto-generated (timestamp-based) and stored |

## B. Edit Sponsor (My)

| ID | Title | Steps | Expected Result |
|----|-------|-------|------------------|
| B1 | Edit own sponsor — happy path | Select a **My** sponsor → Edit Details → change Name/Company/etc → Save | Changes persisted, reflected immediately in list and preview card |
| B2 | Edit button visibility | Select a **My** sponsor vs an **Others** sponsor | "Edit Details" button visible only for **My**; absent for **Others** |
| B3 | Edit clears required fields | Open Edit for a My sponsor, clear Name → Save | Same validation error as A3, save blocked |
| B4 | Edit invalid phone/whatsapp | Change Contact Number 1 to a non-10-digit value → Save | Field error shown, save blocked |
| B5 | Edit without `can_edit` permission | User with `can_edit=false` → attempt edit via UI/API | Edit control hidden in UI; direct API call returns `403 You do not have edit access for sponsors` |
| B6 | Edit an **Others** (Setu) sponsor via direct API call | Call `PUT /api/sponsors/:id` with a Setu sponsor's id and the current (non-Setu) `trustId` | API returns `403 Only your sponsors can be edited` — edit is blocked even by bypassing the UI |
| B7 | Edit non-existent sponsor id | Call `PUT /api/sponsors/:id` with a random/deleted id | API returns `404 Sponsor not found` |
| B8 | Edit updates `updated_at` | Edit any field and save | `updated_at` timestamp is refreshed in the DB row |
| B9 | Edit photo replace | Open Edit, replace photo with a new image → Save | Old photo replaced with new `photo_url`; old file cleanup behavior (if any) verified |

## C. Delete / Remove Sponsor (My)

> Note: there is no hard delete — "Remove" un-publishes the sponsor by reassigning its
> `trust_id` to a fixed "removed" trust id and deleting its `sponsor_flash` row for the
> current trust.

| ID | Title | Steps | Expected Result |
|----|-------|-------|------------------|
| C1 | Remove own sponsor — happy path | Select a **My** sponsor → Remove → confirm | Sponsor disappears from the **My** list; `my` count decrements by 1; `total` decrements by 1 |
| C2 | Remove button visibility | Select a **My** sponsor vs an **Others** sponsor | "Remove" button visible only for **My**; absent for **Others** |
| C3 | Remove without `can_delete` permission | User with `can_delete=false` → attempt remove via UI/API | Button disabled in UI; direct API call returns `403 You do not have delete access for sponsors` |
| C4 | Remove non-existent sponsor id | Call `DELETE /api/sponsors/:id/flash` with a random id | API returns `404 Sponsor not found` |
| C5 | Remove an **Others** (Setu) sponsor via direct API call | Call the remove endpoint with a Setu sponsor's id, current trustId | Verify actual behavior against expectation: sponsor's `trust_id` currently *can* be reassigned to the "removed" trust even for a Setu sponsor (backend allows both My and Setu trust ids) — confirm whether this is intended, since UI never exposes this path. **Flag as a review item if unintended.** |
| C6 | Removed sponsor no longer counted | Remove a My sponsor → check header counts | `All Sponsors` total, `My` count, and `Status` (All/Active/Inactive) counts all update consistently |
| C7 | Re-adding a removed sponsor's info | Remove a sponsor, then create a new sponsor with the same name/company | New sponsor is a separate row (new id); old removed row remains reassigned to the "removed" trust and is no longer visible under My or Others |

## D. Others (Setu) Sponsors — restricted actions

| ID | Title | Steps | Expected Result |
|----|-------|-------|------------------|
| D1 | Others tab shows only Setu-trust sponsors | Switch to **Others** tab | Only sponsors with `trust_id = 7dfd3e03-7ff9-4543-9485-e169a4586738` are listed; count matches header badge |
| D2 | Others sponsor detail is read-only | Select an Others sponsor | No "Edit Details" / "Remove" buttons shown; "View Details" still available |
| D3 | Others sponsor Active/Inactive toggle | Select an Others sponsor, change status dropdown Active ↔ Inactive | Allowed (per current design) if user has `can_edit`; creates/updates a `sponsor_flash` row scoped to the **current trust**, not the Setu trust — verify the Setu sponsor's own record is untouched and only the current trust's flash visibility changes |
| D4 | Others sponsor cannot be created directly | Attempt to create a sponsor with `trust_id` = Setu id from the client | `createSponsor` always uses the current trust's id server-side context — verify it's not possible to spoof `trust_id` into the Setu bucket from the create form |

## E. My vs Others classification & counts

| ID | Title | Steps | Expected Result |
|----|-------|-------|------------------|
| E1 | Header counts match tab counts | Open Sponsors page | `All Sponsors` total badge = `My` count + `Others` count (no orphan sponsors with an unrelated `trust_id`) |
| E2 | Switch between My/Others tabs | Click My, then Others, then My again | List filters correctly each time with no stale rows from the other tab |
| E3 | Search within a tab | Type a name in Search while on My tab | Only matching **My** sponsors shown, not Others |
| E4 | Sort order | Change "Sort By" (Name A-Z, Name Z-A, Start Date, End Date) | List re-orders correctly within the currently selected tab/status filter |
| E5 | Newly created sponsor auto-selected | Create a sponsor → redirected to list | New sponsor is pre-selected, My tab active, Status "All" active, search cleared |

## F. Active / Inactive status filter

| ID | Title | Steps | Expected Result |
|----|-------|-------|------------------|
| F1 | Active tab shows only active-flash sponsors | Click Status → Active | Only sponsors whose `sponsor_flash.status = 'active'` are shown |
| F2 | Inactive tab shows only inactive-flash sponsors | Click Status → Inactive | Only sponsors whose `sponsor_flash.status = 'inactive'` (or no flash row) are shown |
| F3 | Toggling status moves sponsor between tabs | On a My sponsor, switch Active → Inactive via dropdown | Sponsor disappears from Active tab list and appears in Inactive tab list; header Active/Inactive counts update |
| F4 | Activating without a valid date range | Set status to Active without Start/End date scheduled | API returns `400 Please schedule valid start and end dates before activating sponsor` |
| F5 | Activating outside the scheduled window | Schedule Start/End dates in the past, then try to set Active | API returns `400 Sponsor can be activated only within the scheduled date range` |
| F6 | Start/End date/duration/priority reflect in preview | Launch a sponsor with specific dates/duration/priority | "Public Facing Card Preview" panel shows the same Start Date / End Date / Duration / Priority values (sourced from `get_active_sponsors`) |

## G. Permission matrix (backend)

| ID | Permission | Add | Edit | Remove | View |
|----|-----------|-----|------|--------|------|
| G1 | `can_view=false` | N/A | N/A | N/A | `403` on `GET /api/sponsors` |
| G2 | `can_add=false` | `403` on `POST /api/sponsors` | — | — | — |
| G3 | `can_edit=false` | — | `403` on `PUT /api/sponsors/:id` and flash status change | — | — |
| G4 | `can_delete=false` | — | — | `403` on remove-flash endpoint | — |
| G5 | All permissions false | Buttons hidden/disabled throughout UI | | | Sponsors page shows "no view access" state |

## H. Data-consistency / edge cases

| ID | Title | Steps | Expected Result |
|----|-------|-------|------------------|
| H1 | Sponsor with `trust_id = null` | (Seed data case, e.g. legacy row) | Row is excluded entirely from the list (`total`, `my`, `others` all exclude it) per the strict trust-match filter |
| H2 | Cache freshness after mutation | Add/Edit/Remove a sponsor, then reload the page within 60s | Updated data shown (server cache is invalidated on every write via `invalidateServerCache("sponsors:")`) |
| H3 | Two browser tabs, same trust | Edit a sponsor in tab A, switch to tab B and refresh | Tab B reflects the change (no stale 60s cache after invalidation) |
| H4 | Switching trust context | Switch `selectedTrust` in localStorage to a different trust, reload | My/Others/Active/Inactive counts recompute against the new `trustId`; previous trust's My sponsors no longer show as My |
