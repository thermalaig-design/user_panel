import { ArrowRight, KeyRound, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import "./ChangePasswordPage.css";

function ChangePasswordPage() {
  const navigate = useNavigate();

  const onSubmit = (e) => {
    e.preventDefault();
  };

  return (
    <div className="auth-flow-screen dark-theme">
      <section className="auth-left-panel password-left">
        <div className="left-brand">TEI Trust Platform</div>
        <span className="left-badge">SECURE PORTAL</span>
        <h1>Change your password safely.</h1>
        <p>Protect your account with a strong and updated password.</p>
      </section>

      <section className="auth-right-panel">
        <div className="auth-box password-box">
          <h3>Change Password</h3>
          <p>Use a strong password with letters, numbers, and symbols.</p>

          <form className="auth-form-stack" onSubmit={onSubmit}>
            <label htmlFor="currentPassword">CURRENT PASSWORD</label>
            <input
              id="currentPassword"
              name="currentPassword"
              type="password"
              placeholder="Enter current password"
              required
            />

            <label htmlFor="newPassword">NEW PASSWORD</label>
            <input
              id="newPassword"
              name="newPassword"
              type="password"
              placeholder="Enter new password"
              required
            />

            <label htmlFor="confirmPassword">CONFIRM PASSWORD</label>
            <input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              placeholder="Re-enter new password"
              required
            />

            <button type="submit" className="primary-btn">
              <ArrowRight size={17} />
              Save Password
            </button>
          </form>

          <button
            type="button"
            className="link-btn"
            onClick={() => navigate("/dashboard")}
          >
            Back to Dashboard
          </button>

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
