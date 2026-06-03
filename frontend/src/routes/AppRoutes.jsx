import { Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import LoginPage from "../pages/auth/LoginPage";
import SelectTrustPage from "../pages/auth/SelectTrustPage";
import VerifyOtpPage from "../pages/auth/VerifyOtpPage";
import RecoveryPasswordPage from "../pages/auth/RecoveryPasswordPage";
import VerifyRecoveryOtpPage from "../pages/auth/VerifyRecoveryOtpPage";
import DashboardPage from "../pages/dashboard/DashboardPage";
import HomePage from "../pages/home/HomePage";
import QuickAccessPage from "../pages/quick-access/QuickAccessPage";
import MenuPage from "../pages/menu/MenuPage";
import MembersPage from "../pages/members/MembersPage";
import ChangePasswordPage from "../pages/auth/ChangePasswordPage";
import { lazyPage } from "../utils/lazyPage";

const MarqueeUpdatesPage = lazyPage(() => import("../pages/home/MarqueeUpdatesPage"));
const GalleryPage = lazyPage(() => import("../pages/home/GalleryPage"));
const GalleryFolderPage = lazyPage(() => import("../pages/home/GalleryFolderPage"));
const SponsorPage = lazyPage(() => import("../pages/home/SponsorPage"));
const SponsorCreatePage = lazyPage(() => import("../pages/home/SponsorCreatePage"));
const NotificationPage = lazyPage(() => import("../pages/menu/NotificationPage"));
const ContactUsPage = lazyPage(() => import("../pages/menu/ContactUsPage"));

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
      <Route path="/auth/login" element={<LoginPage />} />
      <Route path="/auth/verify-otp" element={<VerifyOtpPage />} />
      <Route path="/auth/recovery-password" element={<RecoveryPasswordPage />} />
      <Route path="/auth/recovery-password/verify-otp" element={<VerifyRecoveryOtpPage />} />
      <Route path="/auth/select-trust" element={<SelectTrustPage />} />

      <Route path="/home" element={<HomePage />} />
      <Route path="/dashboard" element={<DashboardPage />} />
      <Route path="/quick-access" element={<QuickAccessPage />} />
      <Route path="/menu" element={<MenuPage />} />
      <Route path="/notification" element={withSuspense(NotificationPage)} />
      <Route path="/menu/notifications" element={withSuspense(NotificationPage)} />
      <Route path="/contact-us" element={withSuspense(ContactUsPage)} />
      <Route path="/contact-us/create_contact" element={withSuspense(ContactUsPage)} />
      <Route path="/contact-us/edit_details" element={withSuspense(ContactUsPage)} />
      <Route path="/menu/contact-us" element={withSuspense(ContactUsPage)} />
      <Route path="/members" element={<MembersPage />} />
      <Route path="/change-password" element={<ChangePasswordPage />} />
      <Route path="/home/marquee" element={withSuspense(MarqueeUpdatesPage)} />
      <Route path="/home/gallery" element={withSuspense(GalleryPage)} />
      <Route path="/home/gallery/:folderId" element={withSuspense(GalleryFolderPage)} />
      <Route path="/home/sponsor" element={withSuspense(SponsorPage)} />
      <Route path="/home/sponsor/create_sponsor" element={withSuspense(SponsorCreatePage)} />
    </Routes>
  );
}

export default AppRoutes;
