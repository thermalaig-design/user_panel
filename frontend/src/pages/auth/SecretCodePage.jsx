import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { developerLogin } from "../../services/authService";
import { safeSetItem } from "../../utils/safeStorage";
import CodeInput from "./CodeInput";
import { routeAfterLoginTrust } from "./postLoginTrustRouting";
import "./VerifyOtpPage.css";

function SecretCodePage() {
  const [developerCode, setDeveloperCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const identifier = String(location.state?.identifier || "").trim();

  const handleLogin = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await developerLogin(identifier, developerCode);
      safeSetItem("sessionToken", data.sessionToken);
      safeSetItem("userEmail", data.email || "");
      const nextIdentifier = data.identifier || identifier;
      const nextUserId = data.userId || "";
      safeSetItem("loginIdentifier", nextIdentifier);
      safeSetItem("userId", nextUserId);
      safeSetItem("isDeveloperLogin", "true");
      localStorage.removeItem("userTrusts");
      localStorage.removeItem("selectedTrust");
      localStorage.removeItem("trustId");
      const routed = await routeAfterLoginTrust({
        userId: nextUserId,
        identifier: nextIdentifier,
        navigate
      });
      if (!routed) {
        navigate("/auth/select-trust", { state: { identifier: nextIdentifier } });
      }
    } catch (err) {
      setError(err.message || "Secret code login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-flow-screen dark-theme">
      <section className="auth-left-panel otp-left">
        <div className="left-brand">Setu-Power Connects AI</div>
        <h1>Enter secret code.</h1>
        <p>Use the saved secret code to continue.</p>
      </section>

      <section className="auth-right-panel">
        <div className="auth-box">
          <h3>Enter Secret Code</h3>
          <p>Enter the code saved in database to continue</p>

          <div className="auth-form-stack">
            <CodeInput id="developerCode" label="SECRET CODE" value={developerCode} onChange={setDeveloperCode} mask />
            <button type="button" className="primary-btn" onClick={handleLogin} disabled={developerCode.length !== 6 || loading}>
              <ArrowRight size={17} />
              {loading ? "Logging in..." : "Login"}
            </button>
          </div>
          {error && <p className="auth-error-text">{error}</p>}

          <div className="auth-link-row">
            <button type="button" className="link-btn" onClick={() => navigate("/auth/login")}>
              Change email or mobile
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

export default SecretCodePage;
