import { Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { lazyPage } from "../utils/lazyPage";
import { MODULE_FLAGS } from "../config/moduleFlags";

const LoginPage = lazyPage(() => import("../pages/auth/LoginPage"));
const SelectTrustPage = lazyPage(() => import("../pages/auth/SelectTrustPage"));
const VerifyOtpPage = lazyPage(() => import("../pages/auth/VerifyOtpPage"));
const SecretCodePage = lazyPage(() => import("../pages/auth/SecretCodePage"));
const DashboardPage = lazyPage(() => import("../pages/dashboard/DashboardPage"));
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
const MenuPage = lazyPage(() => import("../pages/menu/MenuPage"));
const NotificationPage = lazyPage(() => import("../pages/menu/NotificationPage"));
const ContactUsPage = lazyPage(() => import("../pages/menu/ContactUsPage"));
const SettingPage = lazyPage(() => import("../pages/setting/SettingPage"));
const ThemePage = lazyPage(() => import("../pages/setting/ThemePage"));
const ProductsPage = lazyPage(() => import("../pages/products/ProductsPage"));
const ProductCreatePage = lazyPage(() => import("../pages/products/ProductCreatePage"));
const ProductCategoryCreatePage = lazyPage(() => import("../pages/products/ProductCategoryCreatePage"));
const ProductCategoryHierarchyPage = lazyPage(() => import("../pages/products/ProductCategoryHierarchyPage"));
const ProductListPage = lazyPage(() => import("../pages/products/ProductListPage"));
const ProductAppDisplayPage = lazyPage(() => import("../pages/products/ProductAppDisplayPage"));
const PurchaseDetailsPage = lazyPage(() => import("../pages/products/PurchaseDetailsPage"));
const MembersPage = lazyPage(() => import("../pages/members/MembersPage"));
const MemberDetailsPage = lazyPage(() => import("../pages/members/MemberDetailsPage"));
const MemberProfilePage = lazyPage(() => import("../pages/MemberProfilePage"));
const ExecutiveBodyPage = lazyPage(() => import("../pages/members/ExecutiveBodyPage"));
const DirectoryDisplayPage = lazyPage(() => import("../pages/quick-access/DirectoryDisplayPage"));

function RouteFallback() {
  return <div className="route-fallback">Loading page...</div>;
}

function withSuspense(PageComponent) {
  return (
    <Suspense fallback={<RouteFallback />}>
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

function ProtectedRoute({ children }) {
  return hasAuthSession() ? children : <Navigate to="/auth/login" replace />;
}

function ProfileModuleRoute({ children }) {
  return MODULE_FLAGS.memberProfile ? children : <Navigate to="/members" replace />;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/auth/login" replace />} />

      <Route path="/auth" element={<Navigate to="/auth/login" replace />} />
      <Route path="/auth/login" element={withSuspense(LoginPage)} />
      <Route path="/auth/verify-otp" element={withSuspense(VerifyOtpPage)} />
      <Route path="/auth/secret-code" element={withSuspense(SecretCodePage)} />
      <Route path="/auth/select-trust" element={withSuspense(SelectTrustPage)} />

      <Route path="/home" element={<ProtectedRoute>{withSuspense(HomePage)}</ProtectedRoute>} />
      <Route path="/dashboard" element={<ProtectedRoute>{withSuspense(DashboardPage)}</ProtectedRoute>} />
      <Route path="/quick-access" element={<ProtectedRoute>{withSuspense(QuickAccessPage)}</ProtectedRoute>} />
      <Route path="/quick-access/noticeboard" element={<ProtectedRoute>{withSuspense(NoticeboardPage)}</ProtectedRoute>} />
      <Route path="/quick-access/noticeboard/create_notice" element={<ProtectedRoute>{withSuspense(NoticeboardPage)}</ProtectedRoute>} />
      <Route path="/quick-access/noticeboard/edit_details" element={<ProtectedRoute>{withSuspense(NoticeboardPage)}</ProtectedRoute>} />
      <Route path="/quick-access/noticeboard/:noticeId" element={<Navigate to="/quick-access/noticeboard" replace />} />
      <Route path="/quick-access/events" element={<ProtectedRoute>{withSuspense(EventsPage)}</ProtectedRoute>} />
      <Route path="/quick-access/events/create_event" element={<ProtectedRoute>{withSuspense(EventsPage)}</ProtectedRoute>} />
      <Route path="/quick-access/events/edit_details" element={<ProtectedRoute>{withSuspense(EventsPage)}</ProtectedRoute>} />
      <Route path="/quick-access/events/:eventId" element={<ProtectedRoute>{withSuspense(EventsPage)}</ProtectedRoute>} />
      <Route path="/facilities" element={<ProtectedRoute>{withSuspense(FacilitiesPage)}</ProtectedRoute>} />
      <Route path="/facilities/create_facility" element={<ProtectedRoute>{withSuspense(FacilitiesPage)}</ProtectedRoute>} />
      <Route path="/facilities/edit_details" element={<ProtectedRoute>{withSuspense(FacilitiesPage)}</ProtectedRoute>} />
      <Route path="/facilities/:facilityId" element={<Navigate to="/facilities" replace />} />
      <Route path="/achievements" element={<ProtectedRoute>{withSuspense(AchievementsPage)}</ProtectedRoute>} />
      <Route path="/achievements/create_achievement" element={<ProtectedRoute>{withSuspense(AchievementsPage)}</ProtectedRoute>} />
      <Route path="/achievements/edit_details" element={<ProtectedRoute>{withSuspense(AchievementsPage)}</ProtectedRoute>} />
      <Route path="/achievements/:achievementId" element={<Navigate to="/achievements" replace />} />
      <Route path="/donations" element={<ProtectedRoute>{withSuspense(DonationsPage)}</ProtectedRoute>} />
      <Route path="/donations/create_donation" element={<ProtectedRoute>{withSuspense(DonationsPage)}</ProtectedRoute>} />
      <Route path="/donations/edit_details" element={<ProtectedRoute>{withSuspense(DonationsPage)}</ProtectedRoute>} />
      <Route path="/donations/:donationId" element={<Navigate to="/donations" replace />} />
      <Route path="/menu" element={<ProtectedRoute>{withSuspense(MenuPage)}</ProtectedRoute>} />
      <Route path="/notification" element={<ProtectedRoute>{withSuspense(NotificationPage)}</ProtectedRoute>} />
      <Route path="/menu/notifications" element={<ProtectedRoute>{withSuspense(NotificationPage)}</ProtectedRoute>} />
      <Route path="/contact-us" element={<ProtectedRoute>{withSuspense(ContactUsPage)}</ProtectedRoute>} />
      <Route path="/contact-us/create_contact" element={<ProtectedRoute>{withSuspense(ContactUsPage)}</ProtectedRoute>} />
      <Route path="/contact-us/edit_details" element={<ProtectedRoute>{withSuspense(ContactUsPage)}</ProtectedRoute>} />
      <Route path="/menu/contact-us" element={<ProtectedRoute>{withSuspense(ContactUsPage)}</ProtectedRoute>} />
      <Route path="/setting" element={<ProtectedRoute>{withSuspense(SettingPage)}</ProtectedRoute>} />
      <Route path="/setting/theme" element={<ProtectedRoute>{withSuspense(ThemePage)}</ProtectedRoute>} />
      <Route path="/products" element={<ProtectedRoute>{withSuspense(ProductsPage)}</ProtectedRoute>} />
      <Route path="/products/create" element={<ProtectedRoute>{withSuspense(ProductCreatePage)}</ProtectedRoute>} />
      <Route path="/products/category-create" element={<ProtectedRoute>{withSuspense(ProductCategoryCreatePage)}</ProtectedRoute>} />
      <Route path="/products/category-hierarchy" element={<ProtectedRoute>{withSuspense(ProductCategoryHierarchyPage)}</ProtectedRoute>} />
      <Route path="/products/list" element={<ProtectedRoute>{withSuspense(ProductListPage)}</ProtectedRoute>} />
      <Route path="/products/app-display" element={<ProtectedRoute>{withSuspense(ProductAppDisplayPage)}</ProtectedRoute>} />
      <Route path="/products/purchase-details" element={<ProtectedRoute>{withSuspense(PurchaseDetailsPage)}</ProtectedRoute>} />
      <Route path="/members" element={<ProtectedRoute>{withSuspense(MembersPage)}</ProtectedRoute>} />
      <Route path="/member-details" element={<ProtectedRoute>{withSuspense(MemberDetailsPage)}</ProtectedRoute>} />
      <Route path="/member-profile" element={<ProtectedRoute><ProfileModuleRoute>{withSuspense(MemberProfilePage)}</ProfileModuleRoute></ProtectedRoute>} />
      <Route path="/member/create_member" element={<ProtectedRoute><ProfileModuleRoute>{withSuspense(MemberProfilePage)}</ProfileModuleRoute></ProtectedRoute>} />
      <Route path="/member-profile/:regId" element={<Navigate to="/member-profile" replace />} />
      <Route path="/member/create_member/:regId" element={<Navigate to="/member/create_member" replace />} />
      <Route path="/executive-body" element={<ProtectedRoute>{withSuspense(ExecutiveBodyPage)}</ProtectedRoute>} />
      <Route path="/directory-display" element={<ProtectedRoute>{withSuspense(DirectoryDisplayPage)}</ProtectedRoute>} />
      <Route path="/home/marquee" element={<ProtectedRoute>{withSuspense(MarqueeUpdatesPage)}</ProtectedRoute>} />
      <Route path="/home/gallery" element={<ProtectedRoute>{withSuspense(GalleryPage)}</ProtectedRoute>} />
      <Route path="/home/gallery/:folderId" element={<ProtectedRoute>{withSuspense(GalleryFolderPage)}</ProtectedRoute>} />
      <Route path="/home/sponsor" element={<ProtectedRoute>{withSuspense(SponsorPage)}</ProtectedRoute>} />
      <Route path="/home/sponsor/create_sponsor" element={<ProtectedRoute>{withSuspense(SponsorCreatePage)}</ProtectedRoute>} />
      <Route path="/home/sponsor/edit_details" element={<ProtectedRoute>{withSuspense(SponsorCreatePage)}</ProtectedRoute>} />
    </Routes>
  );
}

export default AppRoutes;
