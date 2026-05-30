import { ArrowRight } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import "./VerifyOtpPage.css";

function maskEmail(email) {
  const [name, domain] = email.split("@");
  if (!name || !domain) return email;
  const head = name.slice(0, 2);
  return `${head}***@${domain}`;
}

function VerifyOtpPage() {
  const [otp, setOtp] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const email = location.state?.email || "user@example.com";
  const masked = useMemo(() => maskEmail(email), [email]);

  const onSubmit = (e) => {
    e.preventDefault();
    navigate("/auth/select-trust", { state: { email } });
  };

  return (
    <div className="auth-flow-screen dark-theme">
      <section className="auth-left-panel otp-left">
        <div className="left-brand">TEI Trust Platform</div>
        <h1>Secure access to your portal.</h1>
        <p>Verify OTP sent to your email before entering dashboard.</p>
      </section>

      <section className="auth-right-panel">
        <div className="auth-box">
          <h3>Enter OTP</h3>
          <p>Enter the 6-digit OTP to continue</p>
          <strong className="masked-text">{masked}</strong>

          <form onSubmit={onSubmit} className="auth-form-stack">
            <label htmlFor="otp">ENTER OTP</label>
            <input
              id="otp"
              type="text"
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              placeholder="123456"
              maxLength={6}
              required
            />

            <button type="submit" className="primary-btn">
              <ArrowRight size={17} />
              Verify OTP
            </button>
          </form>

          <button
            type="button"
            className="link-btn"
            onClick={() => navigate("/auth/login")}
          >
            Change email address
          </button>
        </div>
      </section>
    </div>
  );
}

export default VerifyOtpPage;
