import { ArrowRight, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { activateTrust, selectTrustForLogin } from "../../services/authService";
import { completeLoginAndNavigate, completeTrustSwitchAndNavigate } from "./postLoginTrustRouting";
import PageLoader from "../../components/common/PageLoader";
import "./SelectTrustPage.css";

// Normalizes the login_to_userpanel RPC's Trust-list shape
// ({ trust_id, trust_name, user_id }) into the { id, name } shape the
// existing trust-card markup below expects.
function normalizeTrust(trust) {
  return {
    id: trust?.trust_id || trust?.id || "",
    name: trust?.trust_name || trust?.name || "Unnamed App",
    note: trust?.note || ""
  };
}

function SelectTrustPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [search, setSearch] = useState("");
  const [selectingId, setSelectingId] = useState("");
  const [error, setError] = useState("");

  const isSwitchMode = location.state?.mode === "switch";
  const currentTrustId = String(location.state?.currentTrustId || "").trim();
  const identifier = String(location.state?.identifier || "").trim();
  const loginChallenge = String(location.state?.loginChallenge || "").trim();
  const trusts = useMemo(
    () => (Array.isArray(location.state?.trusts) ? location.state.trusts.map(normalizeTrust) : []),
    [location.state]
  );

  const filteredTrusts = useMemo(() => {
    const term = String(search || "").trim().toLowerCase();
    if (!term) return trusts;
    return trusts.filter((trust) => {
      const name = String(trust?.name || "").toLowerCase();
      const note = String(trust?.note || "").toLowerCase();
      return name.includes(term) || note.includes(term);
    });
  }, [search, trusts]);

  const hasTrusts = filteredTrusts.length > 0;

  const handleTrustSelect = async (trust) => {
    if (selectingId) return;

    if (isSwitchMode) {
      // Authenticated switch: uses the saved session token, never the login challenge.
      if (trust.id === currentTrustId) {
        navigate(-1);
        return;
      }
      setError("");
      setSelectingId(trust.id);
      try {
        const data = await activateTrust(trust.id);
        await completeTrustSwitchAndNavigate({ data, navigate });
      } catch (err) {
        // A 401 is already handled globally by sessionExpiryGuard (re-login).
        setError("Unable to switch app. Please try again.");
        console.error("[trust][switch] failed:", err?.message || err);
      } finally {
        setSelectingId("");
      }
      return;
    }

    if (!loginChallenge) {
      setError("Login session expired. Please login again.");
      return;
    }

    setError("");
    setSelectingId(trust.id);

    try {
      const data = await selectTrustForLogin(trust.id, loginChallenge);
      await completeLoginAndNavigate({ data, navigate });
    } catch (err) {
      setError(err?.message || "Unable to select this app. Please try again.");
    } finally {
      setSelectingId("");
    }
  };

  if (!isSwitchMode && (!identifier || !loginChallenge)) {
    return (
      <div className="auth-flow-screen dark-theme">
        <section className="auth-right-panel">
          <div className="auth-box trust-box">
            <p className="state-text error">Login session expired. Please login again.</p>
            <button type="button" className="primary-btn" onClick={() => navigate("/auth/login")}>
              Back to login
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="auth-flow-screen dark-theme">
      {selectingId ? <PageLoader overlay /> : null}
      <section className="auth-left-panel trust-left">
        <div className="left-brand">Setu-Power Connects AI</div>
        <h1>Select your app</h1>
        <p>Choose one app to enter your user dashboard.</p>
      </section>

      <section className="auth-right-panel">
        <div className="auth-box trust-box">
          <h3>Choose an App</h3>
          <p>Click on an app to continue</p>

          <div className="search-box">
            <Search size={16} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search app..."
            />
          </div>

          {error && <p className="state-text error">{error}</p>}
          {!hasTrusts && !error && (
            <p className="state-text">No apps found.</p>
          )}

          {hasTrusts && (
            <div className="trust-list">
              {filteredTrusts.map((trust) => (
                <button
                  key={trust.id}
                  type="button"
                  className="trust-item"
                  disabled={Boolean(selectingId)}
                  onClick={() => handleTrustSelect(trust)}
                >
                  <div>
                    <h4>{trust.name}</h4>
                    <p>{trust.note || " "}</p>
                  </div>
                  <ArrowRight size={18} />
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export default SelectTrustPage;
