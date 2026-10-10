import { ArrowRight, Settings, Smartphone, X, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { requestOtp } from "../../services/authService";
import setuLogo from "./setu-logo.jpeg";
import "./LoginPage.css";

function LoginPage() {
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [loading, setLoading] = useState(false);
  const location = useLocation();
  // Set by /auth/app-sso when automatic login fails.
  const [error, setError] = useState(String(location.state?.message || ""));
  const [showAppDownloadModal, setShowAppDownloadModal] = useState(false);
  const navigate = useNavigate();
  const hasEmail = String(email || "").trim().length > 0;
  const hasMobile = String(mobile || "").trim().length > 0;

  const openAppDownload = () => {
    const url = "https://teiltd.in/app-download";
    // When this page is embedded inside the member app's WebView (Android/
    // Capacitor), window.open() from inside this iframe doesn't reliably
    // open a new top-level window — it can fall back to navigating this same
    // iframe, and the eventual redirect to play.google.com then gets refused
    // because Google blocks its pages from loading inside any frame. Posting
    // to the parent lets it open the link from the top-level window instead,
    // where that redirect works normally.
    if (window.self !== window.top) {
      window.parent.postMessage({ type: "OPEN_EXTERNAL_LINK", url }, "*");
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleContinue = async () => {
    const cleanEmail = String(email || "").trim();
    const cleanMobile = String(mobile || "").replace(/\D+/g, "").slice(0, 10);
    const identifier = cleanEmail || cleanMobile;
    console.info("[login][continue] submit", {
      identifier,
      hasEmail: Boolean(cleanEmail),
      hasMobile: Boolean(cleanMobile)
    });

    if (!identifier) {
      setError("Enter email or mobile number");
      return;
    }

    setLoading(true);
    setError("");

    try {
      console.info("[login][continue] requesting otp", { identifier });
      await requestOtp(identifier);
      console.info("[login][continue] otp requested successfully", { identifier });
      navigate("/auth/verify-otp", {
        state: {
          email: cleanEmail,
          mobile: cleanMobile,
          identifier
        }
      });
    } catch (err) {
      console.error("[login][continue] otp request failed", {
        identifier,
        message: String(err?.message || err || "").trim()
      });
      const message = String(err?.message || "").trim();
      const isUserNotFound =
        message.toLowerCase().includes("user not found") ||
        message.toLowerCase().includes("user does not exist");

      if (isUserNotFound) {
        setShowAppDownloadModal(true);
        return;
      }

      setError(message || "User does not exist");
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    await handleContinue();
  };

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== "Enter") return;
      if (loading) return;
      if (!String(email || "").trim() && !String(mobile || "").trim()) return;
      event.preventDefault();
      handleContinue();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [email, mobile, loading]);

  return (
    <div className="auth-flow-screen dark-theme">
      <section className="auth-left-panel">
        <div className="left-brand">Setu-Power Connects AI</div>
        <span className="left-badge">SECURE PORTAL</span>
        <h1>Manage your app with ease.</h1>
      </section>

      <section className="auth-right-panel">
        <h1 className="auth-mobile-heading">Manage your app</h1>
        <div className="auth-box">
          <h3>Welcome back</h3>
          <p>Enter your mobile number to continue</p>

          <form onSubmit={onSubmit} className="auth-form-stack">
            {/* Hidden for now (not removed) — email login is temporarily disabled. */}
            <div style={{ display: "none" }}>
              <label htmlFor="email">EMAIL ADDRESS</label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => {
                  const nextEmail = e.target.value;
                  setEmail(nextEmail);
                  if (nextEmail.trim()) setMobile("");
                  if (error) setError("");
                  if (showAppDownloadModal) setShowAppDownloadModal(false);
                }}
                placeholder="you@example.com"
                disabled={hasMobile}
              />

              <div className="auth-or-divider" aria-hidden="true">
                <span>OR</span>
              </div>
            </div>

            <label htmlFor="mobile">MOBILE NUMBER</label>
            <input
              id="mobile"
              type="tel"
              value={mobile}
              onChange={(e) => {
                const nextMobile = String(e.target.value || "").replace(/\D+/g, "").slice(0, 10);
                setMobile(nextMobile);
                if (nextMobile) setEmail("");
                if (error) setError("");
                if (showAppDownloadModal) setShowAppDownloadModal(false);
              }}
              placeholder="9876543210"
              inputMode="numeric"
              pattern="[0-9]*"
              disabled={hasEmail}
            />

            {error && <p className="auth-error-text">{error}</p>}

            <button type="submit" className="primary-btn" disabled={(!email && !mobile) || loading}>
              <ArrowRight size={17} />
              {loading ? "Checking..." : "Next"}
            </button>
          </form>
        </div>
      </section>

      {showAppDownloadModal && (
        <div className="app-download-modal-backdrop" role="presentation">
          <div
            className="app-download-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="app-download-title"
          >
            <button
              type="button"
              className="app-download-close-btn"
              onClick={() => setShowAppDownloadModal(false)}
              aria-label="Close"
            >
              <X size={16} />
            </button>
            <div className="app-download-content">
              <div className="app-download-copy">
                <img className="app-download-brand-logo" src={setuLogo} alt="Setu logo" />
                <h2 id="app-download-title">
                  <span>Create your</span>
                  <span className="gold-text">first mobile app</span>
                  <span>with SETU AI</span>
                </h2>
                <p className="app-download-subtitle">
                  Your name. Your brand. Your app.
                  <span>In just a few clicks.</span>
                </p>
                <div className="app-download-features" aria-label="App creation benefits">
                  <div className="app-download-feature">
                    <span><Zap size={26} fill="currentColor" /></span>
                    <strong>Fast<br />Setup</strong>
                  </div>
                  <div className="app-download-feature">
                    <span><Settings size={26} fill="currentColor" /></span>
                    <strong>Smart<br />Customisation</strong>
                  </div>
                  <div className="app-download-feature">
                    <span><Smartphone size={26} /></span>
                    <strong>Your<br />Branded App</strong>
                  </div>
                </div>
                <button type="button" className="primary-btn app-download-ok-btn" onClick={openAppDownload}>
                  OK
                  <ArrowRight size={34} />
                </button>
                <p className="app-download-signature">From Idea to App<br />with AI</p>
              </div>
              <div className="app-download-phone" aria-hidden="true">
                <div className="phone-side-key" />
                <div className="phone-screen">
                  <span className="phone-speaker" />
                  <img src={setuLogo} alt="" />
                  <div className="phone-network" />
                  <p>Build <span /> Connect <span /> Grow</p>
                  <div className="phone-home-bar" />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default LoginPage;
