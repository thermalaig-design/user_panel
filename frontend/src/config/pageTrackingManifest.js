// Static registry of every real (non-redirect, non-dynamic) route this panel
// serves, used to self-register routes with the page_tracking_rpc backend and
// to resolve the current location to a page_id for activity tracking. Dynamic
// param routes are excluded unless listed here as a pattern (e.g.
// "/products/:productId/variants"); the listener tries an exact pathname match
// first, then falls back to matching these patterns.
//
// Keep in sync with frontend/src/routes/AppRoutes.jsx. Bump MANIFEST_VERSION
// whenever a route is added/removed/renamed so cached clients resync instead
// of trusting a stale route->page_id map forever.

export const PAGE_TRACKING_PLATFORM = "user_panel";
export const MANIFEST_VERSION = "3";

export const PAGE_TRACKING_MANIFEST = [
  { route: "/home", name: "Home", module: "Home" },
  { route: "/dashboard", name: "Dashboard", module: "Dashboard" },
  { route: "/quick-access", name: "Quick Access", module: "Quick Access" },
  { route: "/quick-access/noticeboard", name: "Noticeboard", module: "Noticeboard" },
  { route: "/quick-access/noticeboard/create_notice", name: "Create Notice", module: "Noticeboard" },
  { route: "/quick-access/noticeboard/edit_details", name: "Edit Notice", module: "Noticeboard" },
  { route: "/quick-access/events", name: "Events", module: "Events" },
  { route: "/quick-access/events/create_event", name: "Create Event", module: "Events" },
  { route: "/quick-access/events/edit_details", name: "Edit Event", module: "Events" },
  { route: "/facilities", name: "Facilities", module: "Facilities" },
  { route: "/facilities/create_facility", name: "Create Facility", module: "Facilities" },
  { route: "/facilities/edit_details", name: "Edit Facility", module: "Facilities" },
  { route: "/achievements", name: "Achievements", module: "Achievements" },
  { route: "/achievements/create_achievement", name: "Create Achievement", module: "Achievements" },
  { route: "/achievements/edit_details", name: "Edit Achievement", module: "Achievements" },
  { route: "/donations", name: "Donations", module: "Donations" },
  { route: "/donations/create_donation", name: "Create Donation", module: "Donations" },
  { route: "/donations/edit_details", name: "Edit Donation", module: "Donations" },
  { route: "/notification", name: "Notifications", module: "Notifications" },
  { route: "/menu/notifications", name: "Notifications (Menu)", module: "Notifications" },
  { route: "/contact-us", name: "Contact Us", module: "Contact Us" },
  { route: "/contact-us/create_contact", name: "Create Contact", module: "Contact Us" },
  { route: "/contact-us/edit_details", name: "Edit Contact", module: "Contact Us" },
  { route: "/menu/contact-us", name: "Contact Us (Menu)", module: "Contact Us" },
  { route: "/setting", name: "Setting", module: "Setting" },
  { route: "/setting/theme", name: "Theme", module: "Setting" },
  { route: "/setting/manage-trust", name: "Manage App", module: "Setting" },
  { route: "/setting/features-control", name: "Features Control", module: "Setting" },
  { route: "/setting/terms-and-policies", name: "Terms and Policies", module: "Setting" },
  { route: "/products", name: "Products", module: "Product" },
  { route: "/products/create", name: "Create Product", module: "Product" },
  { route: "/products/category-create", name: "Create Category", module: "Product" },
  { route: "/products/category-hierarchy", name: "Category Hierarchy", module: "Product" },
  { route: "/products/list", name: "Product List", module: "Product" },
  { route: "/products/app-display", name: "App Display", module: "Product" },
  { route: "/products/bulk-upload", name: "Bulk Upload", module: "Product" },
  // Dynamic: the listener matches real paths (e.g. /products/42/variants) against this pattern.
  { route: "/products/:productId/variants", name: "Product Variants", module: "Product" },
  { route: "/products/purchase-details", name: "Purchase Details", module: "Order History" },
  { route: "/collaborators", name: "Collaborators", module: "Collaborators" },
  { route: "/marketing-accounts", name: "Marketing Accounts", module: "Marketing" },
  { route: "/sales-engine", name: "Sales Engine", module: "Sales Engine" },
  { route: "/sales-engine/create", name: "Create Campaign", module: "Sales Engine" },
  { route: "/members", name: "Members", module: "Members" },
  { route: "/member-details", name: "Member Details", module: "Members" },
  { route: "/member-analytics", name: "Member Analytics", module: "Members" },
  { route: "/member-profile", name: "Member Profile", module: "Member Profile" },
  { route: "/member/create_member", name: "Create Member", module: "Member Profile" },
  { route: "/executive-body", name: "Executive Body", module: "Executive Bodies" },
  { route: "/directory-display", name: "Directory Display", module: "Directory Display" },
  { route: "/home/marquee", name: "Marquee", module: "Marquee" },
  { route: "/home/gallery", name: "Gallery", module: "Gallery" },
  { route: "/home/sponsor", name: "Sponsor", module: "Sponsor" },
  { route: "/home/sponsor/create_sponsor", name: "Create Sponsor", module: "Sponsor" },
  { route: "/home/sponsor/edit_details", name: "Edit Sponsor", module: "Sponsor" },
];
