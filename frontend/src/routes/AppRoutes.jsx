import { Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { lazyPage } from "../utils/lazyPage";

const LoginPage = lazyPage(() => import("../pages/auth/LoginPage"));
const SelectTrustPage = lazyPage(() => import("../pages/auth/SelectTrustPage"));
const VerifyOtpPage = lazyPage(() => import("../pages/auth/VerifyOtpPage"));
const RecoveryPasswordPage = lazyPage(() => import("../pages/auth/RecoveryPasswordPage"));
const VerifyRecoveryOtpPage = lazyPage(() => import("../pages/auth/VerifyRecoveryOtpPage"));
const ChangePasswordPage = lazyPage(() => import("../pages/auth/ChangePasswordPage"));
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
const MembersPage = lazyPage(() => import("../pages/members/MembersPage"));
const MemberProfilePage = lazyPage(() => import("../pages/MemberProfilePage"));
const ExecutiveBodyPage = lazyPage(() => import("../pages/members/ExecutiveBodyPage"));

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

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/home" replace />} />

      <Route path="/auth" element={<Navigate to="/auth/login" replace />} />
      <Route path="/auth/login" element={withSuspense(LoginPage)} />
      <Route path="/auth/verify-otp" element={withSuspense(VerifyOtpPage)} />
      <Route path="/auth/recovery-password" element={withSuspense(RecoveryPasswordPage)} />
      <Route path="/auth/recovery-password/verify-otp" element={withSuspense(VerifyRecoveryOtpPage)} />
      <Route path="/auth/select-trust" element={withSuspense(SelectTrustPage)} />

      <Route path="/home" element={withSuspense(HomePage)} />
      <Route path="/dashboard" element={withSuspense(DashboardPage)} />
      <Route path="/quick-access" element={withSuspense(QuickAccessPage)} />
      <Route path="/quick-access/noticeboard" element={withSuspense(NoticeboardPage)} />
      <Route path="/quick-access/noticeboard/create_notice" element={withSuspense(NoticeboardPage)} />
      <Route path="/quick-access/noticeboard/edit_details" element={withSuspense(NoticeboardPage)} />
      <Route path="/quick-access/noticeboard/:noticeId" element={withSuspense(NoticeboardPage)} />
      <Route path="/quick-access/events" element={withSuspense(EventsPage)} />
      <Route path="/quick-access/events/create_event" element={withSuspense(EventsPage)} />
      <Route path="/quick-access/events/edit_details" element={withSuspense(EventsPage)} />
      <Route path="/quick-access/events/:eventId" element={withSuspense(EventsPage)} />
      <Route path="/facilities" element={withSuspense(FacilitiesPage)} />
      <Route path="/facilities/create_facility" element={withSuspense(FacilitiesPage)} />
      <Route path="/facilities/edit_details" element={withSuspense(FacilitiesPage)} />
      <Route path="/facilities/:facilityId" element={withSuspense(FacilitiesPage)} />
      <Route path="/achievements" element={withSuspense(AchievementsPage)} />
      <Route path="/achievements/create_achievement" element={withSuspense(AchievementsPage)} />
      <Route path="/achievements/edit_details" element={withSuspense(AchievementsPage)} />
      <Route path="/achievements/:achievementId" element={withSuspense(AchievementsPage)} />
      <Route path="/donations" element={withSuspense(DonationsPage)} />
      <Route path="/donations/create_donation" element={withSuspense(DonationsPage)} />
      <Route path="/donations/edit_details" element={withSuspense(DonationsPage)} />
      <Route path="/donations/:donationId" element={withSuspense(DonationsPage)} />
      <Route path="/menu" element={withSuspense(MenuPage)} />
      <Route path="/notification" element={withSuspense(NotificationPage)} />
      <Route path="/menu/notifications" element={withSuspense(NotificationPage)} />
      <Route path="/contact-us" element={withSuspense(ContactUsPage)} />
      <Route path="/contact-us/create_contact" element={withSuspense(ContactUsPage)} />
      <Route path="/contact-us/edit_details" element={withSuspense(ContactUsPage)} />
      <Route path="/menu/contact-us" element={withSuspense(ContactUsPage)} />
      <Route path="/members" element={withSuspense(MembersPage)} />
      <Route path="/member-profile" element={withSuspense(MemberProfilePage)} />
      <Route path="/executive-body" element={withSuspense(ExecutiveBodyPage)} />
      <Route path="/change-password" element={withSuspense(ChangePasswordPage)} />
      <Route path="/home/marquee" element={withSuspense(MarqueeUpdatesPage)} />
      <Route path="/home/gallery" element={withSuspense(GalleryPage)} />
      <Route path="/home/gallery/:folderId" element={withSuspense(GalleryFolderPage)} />
      <Route path="/home/sponsor" element={withSuspense(SponsorPage)} />
      <Route path="/home/sponsor/create_sponsor" element={withSuspense(SponsorCreatePage)} />
      <Route path="/home/sponsor/edit_details" element={withSuspense(SponsorCreatePage)} />
    </Routes>
  );
}

export default AppRoutes;
