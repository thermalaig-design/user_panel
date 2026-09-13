import { ArrowRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { developerLogin, requestOtp, verifyOtp } from "../../services/authService";
import CodeInput from "./CodeInput";
import { routeAfterLoginTrust } from "./postLoginTrustRouting";
import "./VerifyOtpPage.css";

const RESEND_COOLDOWN_SECONDS = 60;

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
  const [resendCooldown, setResendCooldown] = useState(RESEND_COOLDOWN_SECONDS);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendMessage, setResendMessage] = useState("");
  const codeInputRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();
  const identifier = String(location.state?.identifier || location.state?.email || location.state?.mobile || "").trim();
  const masked = useMemo(() => maskIdentifier(identifier), [identifier]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      codeInputRef.current?.focus?.();
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  const handleResend = async () => {
    if (resendCooldown > 0 || resendLoading) return;
    setResendLoading(true);
    setResendMessage("");
    setError("");

    try {
      await requestOtp(identifier);
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setResendMessage("OTP resent successfully.");
    } catch (resendErr) {
      setError(resendErr?.message || "Failed to resend OTP");
    } finally {
      setResendLoading(false);
    }
  };

  const handleContinue = async () => {
    setLoading(true);
    setError("");

    try {
      const data = await developerLogin(identifier, code);
      localStorage.setItem("sessionToken", data.sessionToken);
      localStorage.setItem("userEmail", data.email || "");
      localStorage.setItem("loginIdentifier", data.identifier || identifier);
      localStorage.setItem("userId", data.userId || "");
      if (data.trustId) localStorage.setItem("trustId", data.trustId);
      localStorage.setItem("isDeveloperLogin", "true");
      localStorage.removeItem("userTrusts");
      localStorage.removeItem("selectedTrust");
      const nextIdentifier = data.identifier || identifier;
      const nextUserId = data.userId || "";
      const routed = await routeAfterLoginTrust({
        userId: nextUserId,
        identifier: nextIdentifier,
        navigate
      });
      if (!routed) {
        navigate("/auth/select-trust", { state: { identifier: nextIdentifier } });
      }
      return;
    } catch (devErr) {
      try {
        const otpData = await verifyOtp(identifier, code);
        const nextIdentifier = otpData?.identifier || identifier;
        const nextUserId = otpData?.userId || "";
        if (otpData?.sessionToken) localStorage.setItem("sessionToken", otpData.sessionToken);
        localStorage.setItem("loginIdentifier", nextIdentifier);
        if (nextUserId) localStorage.setItem("userId", nextUserId);
        if (otpData?.trustId) localStorage.setItem("trustId", otpData.trustId);
        localStorage.removeItem("userTrusts");
        localStorage.removeItem("selectedTrust");
        const routed = await routeAfterLoginTrust({
          userId: nextUserId,
          identifier: nextIdentifier,
          navigate
        });
        if (!routed) {
          navigate("/auth/select-trust", { state: { identifier: nextIdentifier } });
        }
        return;
      } catch (otpErr) {
        console.error("[auth] code login failed:", {
          developerLogin: devErr?.message || devErr,
          otp: otpErr?.message || otpErr
        });
        setError("Invalid code. Enter the correct OTP sent to you.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-flow-screen dark-theme">
      <section className="auth-left-panel otp-left">
        <div className="left-brand">Setu-Power Connects AI</div>
        <h1>Enter OTP</h1>
        <p>Use the code sent to {masked}.</p>
      </section>

      <section className="auth-right-panel">
        <div className="auth-box">
          <h3>Enter Code</h3>
          <p>Type the OTP received on email/mobile.</p>
          <strong className="masked-text">{masked}</strong>

          <form
            className="auth-form-stack"
            onSubmit={(event) => {
              event.preventDefault();
              if (code.length !== 6 || loading) return;
              handleContinue();
            }}
          >
            <CodeInput id="code" ref={codeInputRef} label="OTP" value={code} onChange={setCode} mask />
            <button type="submit" className="primary-btn" disabled={code.length !== 6 || loading}>
              <ArrowRight size={17} />
              {loading ? "Checking..." : "Next"}
            </button>
          </form>
          {error && <p className="auth-error-text">{error}</p>}
          {!error && resendMessage && <p className="auth-info-text">{resendMessage}</p>}

          <div className="auth-link-row">
            <button
              type="button"
              className="link-btn"
              onClick={handleResend}
              disabled={resendCooldown > 0 || resendLoading}
            >
              {resendLoading
                ? "Sending..."
                : resendCooldown > 0
                ? `Resend OTP in ${resendCooldown}s`
                : "Resend OTP"}
            </button>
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
