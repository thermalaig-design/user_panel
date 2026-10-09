import { ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { loginBypass, selectLoginBypassTrust } from "../../services/authService";
import { clearAuthSession } from "../../utils/authStorage";
import { completeLoginAndNavigate } from "./postLoginTrustRouting";
import "./SelectTrustPage.css";

const EXPIRED_MESSAGE = "Automatic login expired. Please login normally.";

function normalizeTrust(trust) {
  return {
    id: trust?.trust_id || trust?.id || "",
    name: trust?.trust_name || trust?.name || "Unnamed Trust"
  };
}

// Landing page for setu-member-app auto-login: /auth/app-sso?token=...
// Exchanges the short-lived SETU token for a normal User Panel session via the
// backend, then persists it exactly like the OTP flow (completeLoginAndNavigate).
function AppSsoPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const startedRef = useRef(false);
  const [trusts, setTrusts] = useState([]);
  const [bypassTrustChallenge, setBypassTrustChallenge] = useState("");
  const [selectingId, setSelectingId] = useState("");
  // Completed single-Trust login held until the user confirms on the Trust page.
  const [pendingLogin, setPendingLogin] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    // StrictMode runs effects twice; the token is single-use-ish and has been
    // stripped from the URL by then, so only exchange once.
    if (startedRef.current) return;
    startedRef.current = true;

    const token = String(searchParams.get("token") || "").trim();

    // Remove the token from the address bar / history entry right away.
    window.history.replaceState(window.history.state, "", window.location.pathname);

    if (!token) {
      navigate("/auth/login", { replace: true });
      return;
    }

    (async () => {
      try {
        // Drop any previous user's auth BEFORE exchanging the new token, and
        // never restore it on failure.
        clearAuthSession();

        const data = await loginBypass(token);
        if (data?.requiresTrustSelection) {
          setTrusts((data.trusts || []).map(normalizeTrust));
          setBypassTrustChallenge(data.bypassTrustChallenge || "");
          return;
        }
        // SETU's requested Trust was found: go straight in, no Trust page.
        if (data?.requestedTrustMatched) {
          await completeLoginAndNavigate({ data, navigate });
          return;
        }
        // Single Trust: still show the Trust page; the session is persisted on click.
        setTrusts(
          (data.trusts?.length ? data.trusts : [{ id: data.trustId, name: data.trustName }]).map(normalizeTrust)
        );
        setPendingLogin(data);
      } catch (err) {
        console.error("[auth][app-sso] failed:", err?.message || err);
        clearAuthSession();
        navigate("/auth/login", { replace: true, state: { message: EXPIRED_MESSAGE } });
      }
    })();
  }, [navigate, searchParams]);

  const handleTrustSelect = async (trust) => {
    if (selectingId) return;
    setError("");
    setSelectingId(trust.id);
    try {
      if (pendingLogin) {
        await completeLoginAndNavigate({ data: pendingLogin, navigate });
        return;
      }
      const data = await selectLoginBypassTrust(trust.id, bypassTrustChallenge);
      await completeLoginAndNavigate({ data, navigate });
    } catch (err) {
      setError(err?.message || "Unable to select this trust. Please try again.");
    } finally {
      setSelectingId("");
    }
  };

  if (!bypassTrustChallenge && !pendingLogin) {
    return (
      <div className="auth-flow-screen dark-theme">
        <section className="auth-right-panel">
          <div className="auth-box trust-box">
            <p className="state-text">Signing you in...</p>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="auth-flow-screen dark-theme">
      <section className="auth-left-panel trust-left">
        <div className="left-brand">Setu-Power Connects AI</div>
        <h1>Select your trust</h1>
        <p>Choose one trust to enter your user dashboard.</p>
      </section>

      <section className="auth-right-panel">
        <div className="auth-box trust-box">
          <h3>Choose a Trust</h3>
          <p>Click on a trust to continue</p>

          {error && <p className="state-text error">{error}</p>}
          {trusts.length === 0 && !error && <p className="state-text">No trusts found.</p>}

          <div className="trust-list">
            {trusts.map((trust) => (
              <button
                key={trust.id}
                type="button"
                className="trust-item"
                disabled={Boolean(selectingId)}
                onClick={() => handleTrustSelect(trust)}
              >
                <div>
                  <h4>{trust.name}</h4>
                </div>
                <ArrowRight size={18} />
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

export default AppSsoPage;
