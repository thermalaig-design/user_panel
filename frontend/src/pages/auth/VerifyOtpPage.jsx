import { ArrowRight } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { developerLogin } from "../../services/authService";
import CodeInput from "./CodeInput";
import "./VerifyOtpPage.css";

function maskEmail(email) {
  const [name, domain] = email.split("@");
  if (!name || !domain) return email;
  const head = name.slice(0, 2);
  return `${head}***@${domain}`;
}

function maskIdentifier(identifier) {
  const value = String(identifier || "").trim();
  if (value.includes("@")) {
    return maskEmail(value);
  }

  const digits = value.replace(/[^\d]/g, "");
  if (digits.length < 4) return value;
  return `${digits.slice(0, 2)}***${digits.slice(-2)}`;
}

function VerifyOtpPage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [developerCode, setDeveloperCode] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const email = String(location.state?.email || "").trim();
  const mobile = String(location.state?.mobile || "").trim();
  const identifier = email || mobile || location.state?.identifier || "user@example.com";
  const masked = useMemo(() => maskIdentifier(identifier), [identifier]);

  const handleDeveloperLogin = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await developerLogin(identifier, developerCode);
      localStorage.setItem("sessionToken", data.sessionToken);
      localStorage.setItem("userEmail", data.email || "");
      localStorage.setItem("loginIdentifier", data.identifier || identifier);
      localStorage.setItem("userId", data.userId || "");
      localStorage.setItem("isDeveloperLogin", "true");
      const trusts = Array.isArray(data.trusts) ? data.trusts : [];
      localStorage.setItem("userTrusts", JSON.stringify(trusts));
      localStorage.removeItem("selectedTrust");
      localStorage.removeItem("trustId");
      navigate("/auth/select-trust", { state: { identifier: data.identifier || identifier } });
      localStorage.removeItem("isDeveloperEmailPending");
    } catch (err) {
      setError(err.message || "Developer login failed");
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = () => {
    navigate("/auth/recovery-password", { state: { email: identifier } });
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
            <CodeInput
              id="developerCode"
              label="SECRET CODE"
              value={developerCode}
              onChange={setDeveloperCode}
              mask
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
              Change email or mobile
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
