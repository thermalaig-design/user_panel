import { Navigate, Route, Routes } from "react-router-dom";
import LoginPage from "../pages/auth/LoginPage";
import SelectTrustPage from "../pages/auth/SelectTrustPage";
import VerifyOtpPage from "../pages/auth/VerifyOtpPage";
import DashboardPage from "../pages/dashboard/DashboardPage";
import HomePage from "../pages/home/HomePage";
import QuickAccessPage from "../pages/quick-access/QuickAccessPage";
import MenuPage from "../pages/menu/MenuPage";
import MembersPage from "../pages/members/MembersPage";
import ChangePasswordPage from "../pages/auth/ChangePasswordPage";

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/home" replace />} />

      <Route path="/auth" element={<Navigate to="/auth/login" replace />} />
      <Route path="/auth/login" element={<LoginPage />} />
      <Route path="/auth/verify-otp" element={<VerifyOtpPage />} />
      <Route path="/auth/select-trust" element={<SelectTrustPage />} />

      <Route path="/home" element={<HomePage />} />
      <Route path="/dashboard" element={<DashboardPage />} />
      <Route path="/quick-access" element={<QuickAccessPage />} />
      <Route path="/menu" element={<MenuPage />} />
      <Route path="/members" element={<MembersPage />} />
      <Route path="/change-password" element={<ChangePasswordPage />} />
    </Routes>
  );
}

export default AppRoutes;
