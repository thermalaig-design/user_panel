import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { requestPasswordResetOtp } from "../../services/authService";
import "./RecoveryPasswordPage.css";

function RecoveryPasswordPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState(location.state?.email || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const onSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setInfo("");

    try {
      const data = await requestPasswordResetOtp(String(email || "").trim());
      localStorage.setItem("recoveryEmail", data.email);
      if (data.otp) {
        localStorage.setItem("recoveryOtpPreview", data.otp);
      }
      setInfo("OTP sent successfully.");
      navigate("/auth/recovery-password/verify-otp", {
        state: { email: data.email, otpPreview: data.otp || "" }
      });
    } catch (err) {
      setError(err.message || "Unable to send OTP");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-flow-screen dark-theme">
      <section className="auth-left-panel password-left">
        <div className="left-brand">Setu-Power Connects AI</div>
        <span className="left-badge">PASSWORD RECOVERY</span>
        <h1>Recover your account access.</h1>
        <p>Enter your registered email address and we will send an OTP.</p>
      </section>

      <section className="auth-right-panel">
        <div className="auth-box password-box">
          <h3>Recovery Password</h3>
          <p>Enter your email address to receive OTP.</p>

          <form className="auth-form-stack" onSubmit={onSubmit}>
            <label htmlFor="recoveryEmail">EMAIL ADDRESS</label>
            <input
              id="recoveryEmail"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
            />

            <button type="submit" className="primary-btn" disabled={!email || loading}>
              <ArrowRight size={17} />
              {loading ? "Sending..." : "Send OTP"}
            </button>
          </form>

          {error && <p className="auth-error-text">{error}</p>}
          {info && <p className="auth-info-text">{info}</p>}

          <button type="button" className="link-btn" onClick={() => navigate("/auth/login")}>
            Back to login
          </button>
        </div>
      </section>
    </div>
  );
}

export default RecoveryPasswordPage;
