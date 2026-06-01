import { ArrowRight } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { developerLogin } from "../../services/authService";
import "./VerifyOtpPage.css";

function maskEmail(email) {
  const [name, domain] = email.split("@");
  if (!name || !domain) return email;
  const head = name.slice(0, 2);
  return `${head}***@${domain}`;
}

function VerifyOtpPage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [developerCode, setDeveloperCode] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const email = location.state?.email || "user@example.com";
  const masked = useMemo(() => maskEmail(email), [email]);

  const handleDeveloperLogin = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await developerLogin(email, developerCode);
      localStorage.setItem("sessionToken", data.sessionToken);
      localStorage.setItem("userEmail", data.email);
      localStorage.setItem("userId", data.userId || "");
      localStorage.setItem("isDeveloperLogin", "true");
      const trusts = Array.isArray(data.trusts) ? data.trusts : [];
      localStorage.setItem("userTrusts", JSON.stringify(trusts));
      localStorage.removeItem("selectedTrust");
      localStorage.removeItem("trustId");
      navigate("/auth/select-trust", { state: { email: data.email } });
      localStorage.removeItem("isDeveloperEmailPending");
    } catch (err) {
      setError(err.message || "Developer login failed");
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = () => {
    navigate("/auth/recovery-password", { state: { email } });
  };

  return (
    <div className="auth-flow-screen dark-theme">
      <section className="auth-left-panel otp-left">
        <div className="left-brand">Setu-Power Connects AI</div>
        <h1>Secure access to your portal.</h1>
        <p>Enter your secret code to continue to your dashboard.</p>
      </section>

      <section className="auth-right-panel">
        <div className="auth-box">
          <h3>Enter Secret Code</h3>
          <p>Enter the code saved in database to continue</p>
          <strong className="masked-text">{masked}</strong>

          <div className="auth-form-stack">
            <label htmlFor="developerCode">SECRET CODE</label>
            <input
              id="developerCode"
              type="password"
              value={developerCode}
              onChange={(e) => setDeveloperCode(e.target.value)}
              placeholder="Enter secret code"
            />
            <button
              type="button"
              className="primary-btn"
              onClick={handleDeveloperLogin}
              disabled={!developerCode || loading}
            >
              <ArrowRight size={17} />
              {loading ? "Logging in..." : "Login"}
            </button>
          </div>
          {error && <p className="auth-error-text">{error}</p>}

          <div className="auth-link-row">
            <button
              type="button"
              className="link-btn"
              onClick={() => navigate("/auth/login")}
            >
              Change email address
            </button>
            <button
              type="button"
              className="link-btn forgot-link-btn"
              onClick={handleForgotPassword}
            >
              Forgot password?
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

export default VerifyOtpPage;
