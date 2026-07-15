import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { requestOtp } from "../../services/authService";
import "./LoginPage.css";

function LoginPage() {
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const hasEmail = String(email || "").trim().length > 0;
  const hasMobile = String(mobile || "").trim().length > 0;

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
        <h1>Manage your trust with ease.</h1>
        <p>Members, activities, and trust operations - all in one place.</p>
      </section>

      <section className="auth-right-panel">
        <div className="auth-box">
          <h3>Welcome back</h3>
          <p>Enter your email or mobile number to continue</p>

          <form onSubmit={onSubmit} className="auth-form-stack">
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
              }}
              placeholder="you@example.com"
              disabled={hasMobile}
            />

            <div className="auth-or-divider" aria-hidden="true">
              <span>OR</span>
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
    </div>
  );
}

export default LoginPage;
