import { ArrowRight } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { developerLogin, verifyOtp } from "../../services/authService";
import CodeInput from "./CodeInput";
import "./VerifyOtpPage.css";

function maskEmail(email) {
  const [name, domain] = String(email || "").split("@");
  if (!name || !domain) return email;
  return `${name.slice(0, 2)}***@${domain}`;
}

function maskIdentifier(identifier) {
  const value = String(identifier || "").trim();
  if (value.includes("@")) return maskEmail(value);
  const digits = value.replace(/[^\d]/g, "");
  if (digits.length < 4) return value;
  return `${digits.slice(0, 2)}***${digits.slice(-2)}`;
}

function VerifyOtpPage() {
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const identifier = String(location.state?.identifier || location.state?.email || location.state?.mobile || "").trim();
  const masked = useMemo(() => maskIdentifier(identifier), [identifier]);

  const handleContinue = async () => {
    setLoading(true);
    setError("");

    try {
      const otpData = await verifyOtp(identifier, code);
      localStorage.setItem("loginIdentifier", otpData?.identifier || identifier);
      if (otpData?.userId) localStorage.setItem("userId", otpData.userId);
      if (otpData?.trustId) localStorage.setItem("trustId", otpData.trustId);
      localStorage.setItem("userTrusts", JSON.stringify(Array.isArray(otpData?.trusts) ? otpData.trusts : []));
      localStorage.removeItem("selectedTrust");
      navigate("/auth/select-trust", { state: { identifier: otpData?.identifier || identifier } });
      return;
    } catch (otpErr) {
      try {
        const data = await developerLogin(identifier, code);
        localStorage.setItem("sessionToken", data.sessionToken);
        localStorage.setItem("userEmail", data.email || "");
        localStorage.setItem("loginIdentifier", data.identifier || identifier);
        localStorage.setItem("userId", data.userId || "");
        if (data.trustId) localStorage.setItem("trustId", data.trustId);
        localStorage.setItem("isDeveloperLogin", "true");
        localStorage.setItem("userTrusts", JSON.stringify(Array.isArray(data.trusts) ? data.trusts : []));
        localStorage.removeItem("selectedTrust");
        navigate("/auth/select-trust", { state: { identifier: data.identifier || identifier } });
        return;
      } catch (devErr) {
        setError(devErr.message || otpErr.message || "Invalid code");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-flow-screen dark-theme">
      <section className="auth-left-panel otp-left">
        <div className="left-brand">Setu-Power Connects AI</div>
        <h1>Enter OTP or secret code.</h1>
        <p>Use the code sent to {masked}, or enter the developer code.</p>
      </section>

      <section className="auth-right-panel">
        <div className="auth-box">
          <h3>Enter Code</h3>
          <p>Type the OTP received on email/mobile, or the developer code</p>
          <strong className="masked-text">{masked}</strong>

          <div className="auth-form-stack">
            <CodeInput id="code" label="OTP / SECRET CODE" value={code} onChange={setCode} mask />
            <button type="button" className="primary-btn" onClick={handleContinue} disabled={code.length !== 6 || loading}>
              <ArrowRight size={17} />
              {loading ? "Checking..." : "Next"}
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

export default VerifyOtpPage;
