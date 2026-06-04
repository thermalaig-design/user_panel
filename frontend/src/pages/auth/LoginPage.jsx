import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import "./LoginPage.css";

function LoginPage() {
  const [email, setEmail] = useState("");
  const navigate = useNavigate();

  const onSubmit = (e) => {
    e.preventDefault();
    navigate("/auth/verify-otp", { state: { email: String(email || "").trim() } });
  };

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
          <p>Enter your email to continue</p>

          <form onSubmit={onSubmit} className="auth-form-stack">
            <label htmlFor="email">EMAIL ADDRESS</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
            />

            <button type="submit" className="primary-btn" disabled={!email}>
              <ArrowRight size={17} />
              Next
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}

export default LoginPage;
