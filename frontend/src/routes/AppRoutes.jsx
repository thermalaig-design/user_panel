import { Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { lazyPage } from "../utils/lazyPage";
import { MODULE_FLAGS } from "../config/moduleFlags";
import { MODULE_LABELS } from "../config/moduleLabels";
import PermissionDeniedModal from "../components/common/PermissionDeniedModal";
import { canViewModule, usePermissions } from "../context/PermissionsContext";
import { isModuleEnabled, useModuleFlags } from "../context/ModuleFlagsContext";
import { PageShellLayout } from "../components/layout/PageShell";
import PageLoader from "../components/common/PageLoader";
import { syncLoaderColor } from "../utils/loaderTheme";

const LoginPage = lazyPage(() => import("../pages/auth/LoginPage"));
const SelectTrustPage = lazyPage(() => import("../pages/auth/SelectTrustPage"));
const VerifyOtpPage = lazyPage(() => import("../pages/auth/VerifyOtpPage"));
const SecretCodePage = lazyPage(() => import("../pages/auth/SecretCodePage"));
const AppSsoPage = lazyPage(() => import("../pages/auth/AppSsoPage"));
const DashboardPage =lazyPage(() => import("../pages/dashboard/DashboardPage"));
const HomePage = lazyPage(() => import("../pages/home/HomePage"));
const MarqueeUpdatesPage = lazyPage(() => import("../pages/home/MarqueeUpdatesPage"));
const GalleryPage = lazyPage(() => import("../pages/home/GalleryPage"));
const GalleryFolderPage = lazyPage(() => import("../pages/home/GalleryFolderPage"));
const SponsorPage = lazyPage(() => import("../pages/home/SponsorPage"));
const SponsorCreatePage = lazyPage(() => import("../pages/home/SponsorCreatePage"));
const QuickAccessPage = lazyPage(() => import("../pages/quick-access/QuickAccessPage"));
const NoticeboardPage = lazyPage(() => import("../pages/quick-access/NoticeboardPage"));
const EventsPage = lazyPage(() => import("../pages/quick-access/EventsPage"));
const FacilitiesPage = lazyPage(() => import("../pages/quick-access/FacilitiesPage"));
const AchievementsPage = lazyPage(() => import("../pages/quick-access/AchievementsPage"));
const DonationsPage = lazyPage(() => import("../pages/quick-access/DonationsPage"));
const NotificationPage = lazyPage(() => import("../pages/home/NotificationPage"));
const NotificationCreatePage = lazyPage(() => import("../pages/home/NotificationCreatePage"));
const ContactUsPage = lazyPage(() => import("../pages/home/ContactUsPage"));
const SettingPage = lazyPage(() => import("../pages/setting/SettingPage"));
const ThemePage = lazyPage(() => import("../pages/setting/ThemePage"));
const ThemeCreatePage = lazyPage(() => import("../pages/setting/ThemeCreatePage"));
const ManageTrustPage = lazyPage(() => import("../pages/setting/ManageTrustPage"));
const FeaturesControlPage = lazyPage(() => import("../pages/setting/FeaturesControlPage"));
const TermsAndPoliciesPage = lazyPage(() => import("../pages/setting/TermsAndPoliciesPage"));
const ProductsPage = lazyPage(() => import("../pages/products/ProductsPage"));
const ProductCreatePage = lazyPage(() => import("../pages/products/ProductCreatePage"));
const ProductCategoryCreatePage = lazyPage(() => import("../pages/products/ProductCategoryCreatePage"));
const ProductCategoryHierarchyPage = lazyPage(() => import("../pages/products/ProductCategoryHierarchyPage"));
const CategoryDetailPage = lazyPage(() => import("../pages/products/CategoryDetailPage"));
const ProductListPage = lazyPage(() => import("../pages/products/ProductListPage"));
const ProductVariantsPage = lazyPage(() => import("../pages/products/ProductVariantsPage"));
const ProductBulkUploadPage = lazyPage(() => import("../pages/products/ProductBulkUploadPage"));
const ProductDetailPage = lazyPage(() => import("../pages/products/ProductDetailPage"));
const ProductAppDisplayPage = lazyPage(() => import("../pages/products/ProductAppDisplayPage"));
const PurchaseDetailsPage = lazyPage(() => import("../pages/products/PurchaseDetailsPage"));
const MarketingAccountsPage = lazyPage(() => import("../pages/marketing/MarketingAccountsPage"));
const SalesEnginePage =lazyPage(() => import("../pages/sales-engine/SalesEnginePage"));
const SalesEngineCreateCampaignPage = lazyPage(() => import("../pages/sales-engine/SalesEngineCreateCampaignPage"));
const MembersPage = lazyPage(() => import("../pages/members/MembersPage"));
const MemberDetailsPage = lazyPage(() => import("../pages/members/MemberDetailsPage"));
const MemberAnalyticsPage = lazyPage(() => import("../pages/members/MemberAnalyticsPage"));
const MemberProfilePage = lazyPage(() => import("../pages/members/MemberProfilePage"));
const ExecutiveBodyPage = lazyPage(() => import("../pages/quick-access/ExecutiveBodyPage"));
const CollaboratorsPage = lazyPage(() => import("../pages/dashboard/collaborators/CollaboratorsPage"));
const DirectoryDisplayPage = lazyPage(() => import("../pages/quick-access/DirectoryDisplayPage"));

function RouteFallback() {
  return <PageLoader overlay />;
}

function withSuspense(PageComponent, fallback = <RouteFallback />) {
  return (
    <Suspense fallback={fallback}>
      <PageComponent />
    </Suspense>
  );
}

function hasAuthSession() {
  if (typeof window === "undefined") return false;
  return Boolean(
    window.localStorage.getItem("sessionToken")
    || window.localStorage.getItem("loginIdentifier")
    || window.localStorage.getItem("userId")
  );
}

// Shown in place of the page when the route's moduleId is either disabled for
// the trust or view-restricted for the current user; closing it sends them
// back to a safe landing page instead of leaving them sitting on a blocked route.
function AccessDeniedGate({ moduleId, reason }) {
  const navigate = useNavigate();
  return (
    <PermissionDeniedModal
      open
      featureLabel={MODULE_LABELS[moduleId] || moduleId}
      reason={reason}
      onClose={() => navigate("/dashboard", { replace: true })}
    />
  );
}

function ProtectedRoute({ children, moduleId, moduleIds }) {
  const { permissions, loading: permissionsLoading } = usePermissions();
  const { flags, loading: flagsLoading } = useModuleFlags();
  const gatedModuleIds = moduleIds || (moduleId ? [moduleId] : []);

  // Resolve the trust theme color early so loaders match it on any page, not just the dashboard.
  useEffect(() => {
    if (hasAuthSession()) syncLoaderColor(window.localStorage.getItem("trustId"));
  }, []);

  if (!hasAuthSession()) return <Navigate to="/auth/login" replace />;
  if (gatedModuleIds.length > 0) {
    // Don't render a gated page until both checks are actually known —
    // failing open here (like the click-time checks do while nothing is
    // rendered yet) would let a blocked user's page mount and fetch data
    // before the check catches up.
    if (permissionsLoading || flagsLoading) return <RouteFallback />;
    // Trust-level disable takes priority: a feature the trust turned off
    // isn't available to anyone, regardless of an individual's permissions.
    const enabledModuleIds = gatedModuleIds.filter((id) => isModuleEnabled(flags, id));
    if (enabledModuleIds.length === 0) return <AccessDeniedGate moduleId={gatedModuleIds[0]} reason="disabled" />;
    if (!enabledModuleIds.some((id) => canViewModule(permissions, id))) {
      return <AccessDeniedGate moduleId={enabledModuleIds[0]} reason="permission" />;
    }
  }
  return children;
}

// Keeps a logged-in user out of the login/OTP screens (e.g. via Back or a
// typed URL) by sending them to the page they landed on after login.
// Not used on /auth/select-trust: "Switch Trust" opens it while logged in.
const GUEST_LANDING_PATHS = ["/dashboard", "/products/list"];

function GuestRoute({ children }) {
  // Read once on mount: the login flow saves the session a moment before it
  // navigates away, and re-checking mid-flow would redirect too early.
  const [hadSessionOnMount] = useState(hasAuthSession);
  if (!hadSessionOnMount) return children;
  const landingPath = window.localStorage.getItem("postLoginLandingPath");
  const target = GUEST_LANDING_PATHS.includes(landingPath) ? landingPath : "/dashboard";
  return <Navigate to={target} replace />;
}

function ProfileModuleRoute({ children }) {
  return MODULE_FLAGS.memberProfile ? children : <Navigate to="/members" replace />;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/auth/login" replace />} />

      <Route path="/auth" element={<Navigate to="/auth/login" replace />} />
      <Route path="/auth/login" element={<GuestRoute>{withSuspense(LoginPage)}</GuestRoute>} />
      <Route path="/auth/verify-otp" element={<GuestRoute>{withSuspense(VerifyOtpPage)}</GuestRoute>} />
      <Route path="/auth/secret-code" element={<GuestRoute>{withSuspense(SecretCodePage)}</GuestRoute>} />
      <Route path="/auth/app-sso" element={withSuspense(AppSsoPage)} />
      <Route path="/auth/select-trust"element={withSuspense(SelectTrustPage)} />

      <Route element={<PageShellLayout />}>
      <Route path="/home" element={<ProtectedRoute>{withSuspense(HomePage)}</ProtectedRoute>} />
      <Route path="/dashboard" element={<ProtectedRoute>{withSuspense(DashboardPage)}</ProtectedRoute>} />
      <Route path="/quick-access" element={<ProtectedRoute>{withSuspense(QuickAccessPage)}</ProtectedRoute>} />
      <Route path="/quick-access/noticeboard" element={<ProtectedRoute moduleId="noticeboard">{withSuspense(NoticeboardPage)}</ProtectedRoute>} />
      <Route path="/quick-access/noticeboard/create_notice" element={<ProtectedRoute moduleId="noticeboard">{withSuspense(NoticeboardPage)}</ProtectedRoute>} />
      <Route path="/quick-access/noticeboard/edit_details" element={<ProtectedRoute moduleId="noticeboard">{withSuspense(NoticeboardPage)}</ProtectedRoute>} />
      <Route path="/quick-access/noticeboard/:noticeId" element={<Navigate to="/quick-access/noticeboard" replace />} />
      <Route path="/quick-access/events" element={<ProtectedRoute moduleId="events">{withSuspense(EventsPage)}</ProtectedRoute>} />
      <Route path="/quick-access/events/create_event" element={<ProtectedRoute moduleId="events">{withSuspense(EventsPage)}</ProtectedRoute>} />
      <Route path="/quick-access/events/edit_details" element={<ProtectedRoute moduleId="events">{withSuspense(EventsPage)}</ProtectedRoute>} />
      <Route path="/quick-access/events/:eventId" element={<ProtectedRoute moduleId="events">{withSuspense(EventsPage)}</ProtectedRoute>} />
      <Route path="/facilities" element={<ProtectedRoute moduleId="facilities">{withSuspense(FacilitiesPage)}</ProtectedRoute>} />
      <Route path="/facilities/create_facility" element={<ProtectedRoute moduleId="facilities">{withSuspense(FacilitiesPage)}</ProtectedRoute>} />
      <Route path="/facilities/edit_details" element={<ProtectedRoute moduleId="facilities">{withSuspense(FacilitiesPage)}</ProtectedRoute>} />
      <Route path="/facilities/:facilityId" element={<Navigate to="/facilities" replace />} />
      <Route path="/achievements" element={<ProtectedRoute moduleId="achievements">{withSuspense(AchievementsPage)}</ProtectedRoute>} />
      <Route path="/achievements/create_achievement" element={<ProtectedRoute moduleId="achievements">{withSuspense(AchievementsPage)}</ProtectedRoute>} />
      <Route path="/achievements/edit_details" element={<ProtectedRoute moduleId="achievements">{withSuspense(AchievementsPage)}</ProtectedRoute>} />
      <Route path="/achievements/:achievementId" element={<Navigate to="/achievements" replace />} />
      <Route path="/donations" element={<ProtectedRoute moduleId="donations">{withSuspense(DonationsPage)}</ProtectedRoute>} />
      <Route path="/donations/create_donation" element={<ProtectedRoute moduleId="donations">{withSuspense(DonationsPage)}</ProtectedRoute>} />
      <Route path="/donations/edit_details" element={<ProtectedRoute moduleId="donations">{withSuspense(DonationsPage)}</ProtectedRoute>} />
      <Route path="/donations/:donationId" element={<Navigate to="/donations" replace />} />
      <Route path="/notification" element={<ProtectedRoute moduleId="notifications">{withSuspense(NotificationPage)}</ProtectedRoute>} />
      <Route path="/menu/notifications/new" element={<ProtectedRoute moduleId="notifications">{withSuspense(NotificationCreatePage)}</ProtectedRoute>} />
      <Route path="/menu/notifications" element={<ProtectedRoute moduleId="notifications">{withSuspense(NotificationPage)}</ProtectedRoute>} />
      <Route path="/contact-us" element={<ProtectedRoute moduleId="contact-us">{withSuspense(ContactUsPage)}</ProtectedRoute>} />
      <Route path="/contact-us/create_contact" element={<ProtectedRoute moduleId="contact-us">{withSuspense(ContactUsPage)}</ProtectedRoute>} />
      <Route path="/contact-us/edit_details" element={<ProtectedRoute moduleId="contact-us">{withSuspense(ContactUsPage)}</ProtectedRoute>} />
      <Route path="/menu/contact-us" element={<ProtectedRoute moduleId="contact-us">{withSuspense(ContactUsPage)}</ProtectedRoute>} />
      <Route path="/setting" element={<ProtectedRoute>{withSuspense(SettingPage)}</ProtectedRoute>} />
      <Route path="/setting/theme" element={<ProtectedRoute>{withSuspense(ThemePage)}</ProtectedRoute>} />
      <Route path="/setting/theme/create" element={<ProtectedRoute>{withSuspense(ThemeCreatePage)}</ProtectedRoute>} />
      <Route path="/setting/manage-trust" element={<ProtectedRoute>{withSuspense(ManageTrustPage)}</ProtectedRoute>} />
      <Route path="/setting/features-control" element={<ProtectedRoute>{withSuspense(FeaturesControlPage)}</ProtectedRoute>} />
      <Route path="/setting/terms-and-policies" element={<ProtectedRoute>{withSuspense(TermsAndPoliciesPage)}</ProtectedRoute>} />
      <Route path="/products" element={<ProtectedRoute moduleIds={["products", "order-history"]}>{withSuspense(ProductsPage)}</ProtectedRoute>} />
      <Route path="/products/create" element={<ProtectedRoute moduleId="products">{withSuspense(ProductCreatePage)}</ProtectedRoute>} />
      <Route path="/products/category-create" element={<ProtectedRoute moduleId="products">{withSuspense(ProductCategoryCreatePage)}</ProtectedRoute>} />
      <Route path="/products/category/:categoryId" element={<ProtectedRoute moduleId="products">{withSuspense(CategoryDetailPage)}</ProtectedRoute>} />
      <Route path="/products/category-hierarchy" element={<ProtectedRoute moduleId="products">{withSuspense(ProductCategoryHierarchyPage)}</ProtectedRoute>} />
      <Route path="/products/list" element={<ProtectedRoute moduleId="products">{withSuspense(ProductListPage)}</ProtectedRoute>} />
      <Route path="/products/bulk-upload" element={<ProtectedRoute moduleId="products">{withSuspense(ProductBulkUploadPage)}</ProtectedRoute>} />
      <Route path="/products/:parentId/variants" element={<ProtectedRoute moduleId="products">{withSuspense(ProductVariantsPage)}</ProtectedRoute>} />
      <Route path="/products/detail/:productId" element={<ProtectedRoute moduleId="products">{withSuspense(ProductDetailPage, null)}</ProtectedRoute>} />
      <Route path="/products/app-display" element={<ProtectedRoute moduleId="products">{withSuspense(ProductAppDisplayPage)}</ProtectedRoute>} />
      <Route path="/products/purchase-details" element={<ProtectedRoute moduleId="order-history">{withSuspense(PurchaseDetailsPage)}</ProtectedRoute>} />
      <Route path="/marketing-accounts" element={<ProtectedRoute>{withSuspense(MarketingAccountsPage)}</ProtectedRoute>} />
      <Route path="/sales-engine" element={<ProtectedRoute moduleId="sales-engine">{withSuspense(SalesEnginePage)}</ProtectedRoute>} />
      <Route path="/sales-engine/create" element={<ProtectedRoute moduleId="sales-engine">{withSuspense(SalesEngineCreateCampaignPage)}</ProtectedRoute>} />
      <Route path="/members" element={<ProtectedRoute>{withSuspense(MembersPage)}</ProtectedRoute>} />
      <Route path="/member-details" element={<ProtectedRoute>{withSuspense(MemberDetailsPage)}</ProtectedRoute>} />
      <Route path="/collaborators" element={<ProtectedRoute>{withSuspense(CollaboratorsPage)}</ProtectedRoute>} />
      <Route path="/member-analytics" element={<ProtectedRoute>{withSuspense(MemberAnalyticsPage)}</ProtectedRoute>} />
      <Route path="/member-profile" element={<ProtectedRoute moduleId="member-profile"><ProfileModuleRoute>{withSuspense(MemberProfilePage)}</ProfileModuleRoute></ProtectedRoute>} />
      <Route path="/member/create_member" element={<ProtectedRoute moduleId="member-profile"><ProfileModuleRoute>{withSuspense(MemberProfilePage)}</ProfileModuleRoute></ProtectedRoute>} />
      <Route path="/member-profile/:regId" element={<Navigate to="/member-profile" replace />} />
      <Route path="/member/create_member/:regId" element={<Navigate to="/member/create_member" replace />} />
      <Route path="/executive-body" element={<ProtectedRoute moduleId="executive-bodies">{withSuspense(ExecutiveBodyPage)}</ProtectedRoute>} />
      <Route path="/directory-display" element={<ProtectedRoute moduleId="directory-display">{withSuspense(DirectoryDisplayPage)}</ProtectedRoute>} />
      <Route path="/home/marquee" element={<ProtectedRoute moduleId="marquee">{withSuspense(MarqueeUpdatesPage)}</ProtectedRoute>} />
      <Route path="/home/gallery" element={<ProtectedRoute moduleId="gallery">{withSuspense(GalleryPage)}</ProtectedRoute>} />
      <Route path="/home/gallery/:folderId" element={<ProtectedRoute moduleId="gallery">{withSuspense(GalleryFolderPage)}</ProtectedRoute>} />
      <Route path="/home/sponsor" element={<ProtectedRoute moduleId="sponsor">{withSuspense(SponsorPage)}</ProtectedRoute>} />
      <Route path="/home/sponsor/create_sponsor" element={<ProtectedRoute moduleId="sponsor">{withSuspense(SponsorCreatePage)}</ProtectedRoute>} />
      <Route path="/home/sponsor/edit_details" element={<ProtectedRoute moduleId="sponsor">{withSuspense(SponsorCreatePage)}</ProtectedRoute>} />
      </Route>
    </Routes>
  );
}

export default AppRoutes;
