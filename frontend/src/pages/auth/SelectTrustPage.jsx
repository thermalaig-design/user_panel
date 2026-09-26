import { ArrowRight, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { selectTrustForLogin } from "../../services/authService";
import { completeLoginAndNavigate } from "./postLoginTrustRouting";
import "./SelectTrustPage.css";

// Normalizes the login_to_userpanel RPC's Trust-list shape
// ({ trust_id, trust_name, user_id }) into the { id, name } shape the
// existing trust-card markup below expects.
function normalizeTrust(trust) {
  return {
    id: trust?.trust_id || trust?.id || "",
    name: trust?.trust_name || trust?.name || "Unnamed Trust",
    note: trust?.note || ""
  };
}

function SelectTrustPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [search, setSearch] = useState("");
  const [selectingId, setSelectingId] = useState("");
  const [error, setError] = useState("");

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
    if (!loginChallenge) {
      setError("Login session expired. Please login again.");
      return;
    }
    if (selectingId) return;

    setError("");
    setSelectingId(trust.id);

    try {
      const data = await selectTrustForLogin(trust.id, loginChallenge);
      await completeLoginAndNavigate({ data, navigate });
    } catch (err) {
      setError(err?.message || "Unable to select this trust. Please try again.");
    } finally {
      setSelectingId("");
    }
  };

  if (!identifier || !loginChallenge) {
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
      <section className="auth-left-panel trust-left">
        <div className="left-brand">Setu-Power Connects AI</div>
        <h1>Select your trust</h1>
        <p>Choose one trust to enter your user dashboard.</p>
      </section>

      <section className="auth-right-panel">
        <div className="auth-box trust-box">
          <h3>Choose a Trust</h3>
          <p>Click on a trust to continue</p>

          <div className="search-box">
            <Search size={16} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search trust..."
            />
          </div>

          {error && <p className="state-text error">{error}</p>}
          {!hasTrusts && !error && (
            <p className="state-text">No trusts found.</p>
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
