import { ArrowRight } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { verifyPasswordResetOtp } from "../../services/authService";
import "./RecoveryPasswordPage.css";

function maskEmail(email) {
  const [name, domain] = String(email || "").split("@");
  if (!name || !domain) return email;
  return `${name.slice(0, 2)}***@${domain}`;
}

function VerifyRecoveryOtpPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const email = location.state?.email || localStorage.getItem("recoveryEmail") || "";
  const otpPreview = location.state?.otpPreview || localStorage.getItem("recoveryOtpPreview") || "";
  const masked = useMemo(() => maskEmail(email), [email]);

  const [otp, setOtp] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const onSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const data = await verifyPasswordResetOtp(email, otp);
      localStorage.setItem("userEmail", data.email);
      localStorage.removeItem("recoveryOtpPreview");
      navigate("/change-password", { state: { email: data.email } });
    } catch (err) {
      setError(err.message || "OTP verification failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-flow-screen dark-theme">
      <section className="auth-left-panel password-left">
        <div className="left-brand">Setu-Power Connects AI</div>
        <span className="left-badge">OTP VERIFICATION</span>
        <h1>Verify recovery OTP.</h1>
        <p>Enter OTP sent to your registered email to continue.</p>
      </section>

      <section className="auth-right-panel">
        <div className="auth-box password-box">
          <h3>Verify OTP</h3>
          <p>Enter the OTP sent to your email address.</p>
          <strong className="masked-text">{masked || "No email selected"}</strong>
          {otpPreview && <p className="state-text">Dev OTP: {otpPreview}</p>}

          <form className="auth-form-stack" onSubmit={onSubmit}>
            <label htmlFor="recoveryOtp">OTP</label>
            <input
              id="recoveryOtp"
              type="text"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="Enter 6-digit OTP"
              maxLength={6}
              required
            />

            <button type="submit" className="primary-btn" disabled={!email || otp.length !== 6 || loading}>
              <ArrowRight size={17} />
              {loading ? "Verifying..." : "Verify OTP"}
            </button>
          </form>

          {error && <p className="auth-error-text">{error}</p>}

          <div className="auth-link-row">
            <button type="button" className="link-btn" onClick={() => navigate("/auth/recovery-password")}>Change email</button>
            <button type="button" className="link-btn" onClick={() => navigate("/auth/login")}>Back to login</button>
          </div>
        </div>
      </section>
    </div>
  );
}

export default VerifyRecoveryOtpPage;
