import { ArrowRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { developerLogin, requestOtp, verifyOtp } from "../../services/authService";
import CodeInput from "./CodeInput";
import { completeLoginAndNavigate } from "./postLoginTrustRouting";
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
    localStorage.removeItem("userTrusts");
    localStorage.removeItem("selectedTrust");

    try {
      const data = await developerLogin(identifier, code);
      localStorage.setItem("isDeveloperLogin", "true");
      if (data.requiresTrustSelection) {
        navigate("/auth/select-trust", {
          state: {
            identifier: data.identifier || identifier,
            trusts: data.trusts || [],
            loginChallenge: data.loginChallenge
          }
        });
        return;
      }
      await completeLoginAndNavigate({ data, navigate });
      return;
    } catch (devErr) {
      try {
        const otpData = await verifyOtp(identifier, code);
        localStorage.removeItem("isDeveloperLogin");
        if (otpData?.requiresTrustSelection) {
          navigate("/auth/select-trust", {
            state: {
              identifier: otpData.identifier || identifier,
              trusts: otpData.trusts || [],
              loginChallenge: otpData.loginChallenge
            }
          });
          return;
        }
        await completeLoginAndNavigate({ data: otpData, navigate });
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
