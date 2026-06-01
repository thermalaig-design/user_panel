import { KeyRound, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { resetDeveloperSecretCode } from "../../services/authService";
import "./ChangePasswordPage.css";

function ChangePasswordPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const email = useMemo(
    () => location.state?.email || localStorage.getItem("userEmail") || "",
    [location.state]
  );
  const [newSecretCode, setNewSecretCode] = useState("");
  const [confirmSecretCode, setConfirmSecretCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const onSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setInfo("");
    if (!email) {
      setError("Session email missing. Please login again.");
      return;
    }
    if (!/^\d{6}$/.test(newSecretCode)) {
      setError("New secret code must be exactly 6 digits");
      return;
    }
    if (newSecretCode !== confirmSecretCode) {
      setError("Secret code and confirm code must match");
      return;
    }

    setLoading(true);
    try {
      await resetDeveloperSecretCode(email, newSecretCode);
      setInfo("Secret code reset successful. Logging out...");
      setNewSecretCode("");
      setConfirmSecretCode("");
      localStorage.removeItem("sessionToken");
      localStorage.removeItem("userEmail");
      localStorage.removeItem("isDeveloperLogin");
      localStorage.removeItem("selectedTrust");
      setTimeout(() => {
        navigate("/auth/login");
      }, 900);
    } catch (err) {
      setError(err.message || "Unable to reset secret code");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-flow-screen dark-theme">
      <section className="auth-left-panel password-left">
        <div className="left-brand">Setu-Power Connects AI</div>
        <span className="left-badge">SECURE PORTAL</span>
        <h1>Change your password safely.</h1>
        <p>Protect your account with a strong and updated password.</p>
      </section>

      <section className="auth-right-panel">
        <div className="auth-box password-box">
          <h3>Change Password</h3>
          <p>Set your new 6-digit secret code.</p>

          <form className="auth-form-stack" onSubmit={onSubmit}>
            <label htmlFor="newSecretCode">NEW SECRET CODE</label>
            <input
              id="newSecretCode"
              name="newSecretCode"
              type="password"
              value={newSecretCode}
              onChange={(e) => setNewSecretCode(e.target.value)}
              placeholder="Enter new 6-digit secret code"
              maxLength={6}
              required
            />

            <label htmlFor="confirmSecretCode">CONFIRM SECRET CODE</label>
            <input
              id="confirmSecretCode"
              name="confirmSecretCode"
              type="password"
              value={confirmSecretCode}
              onChange={(e) => setConfirmSecretCode(e.target.value)}
              placeholder="Re-enter 6-digit secret code"
              maxLength={6}
              required
            />

            <div className="password-actions">
              <button type="submit" className="primary-btn" disabled={loading}>
                {loading ? "Saving..." : "Submit"}
              </button>
              <button
                type="button"
                className="primary-btn secondary-btn cancel-btn"
                onClick={() => navigate("/auth/login")}
                disabled={loading}
              >
                Cancel
              </button>
            </div>
          </form>
          {error && <p className="auth-error-text">{error}</p>}
          {info && <p className="auth-info-text">{info}</p>}

          <div className="auth-chip-row">
            <span>
              <ShieldCheck size={14} /> Secure Password Update
            </span>
            <span>
              <KeyRound size={14} /> Account Safety
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}

export default ChangePasswordPage;
