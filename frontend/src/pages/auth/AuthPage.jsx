import { ShieldCheck } from "lucide-react";
import "./AuthPage.css";

function AuthPage() {
  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-head">
          <span className="auth-badge">
            <ShieldCheck size={18} />
          </span>
          <h1>Welcome Back</h1>
          <p>Login to continue to your user panel.</p>
        </div>

        <form className="auth-form" onSubmit={(e) => e.preventDefault()}>
          <label>
            Email
            <input type="email" placeholder="you@example.com" />
          </label>

          <label>
            Password
            <input type="password" placeholder="Enter password" />
          </label>

          <button type="submit" className="login-btn">
            Login
          </button>

          <button type="button" className="ghost-btn">
            Forgot Password?
          </button>
        </form>
      </div>
    </div>
  );
}

export default AuthPage;
