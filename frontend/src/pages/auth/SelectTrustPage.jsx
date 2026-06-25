import { ArrowRight, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { activateTrust } from "../../services/authService";
import { fetchTrusts } from "../../services/trustService";
import "./SelectTrustPage.css";

function SelectTrustPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [trusts, setTrusts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activatingTrustId, setActivatingTrustId] = useState("");
  const [error, setError] = useState("");
  const userId = localStorage.getItem("userId") || "";
  const loginIdentifier = localStorage.getItem("loginIdentifier") || "";

  useEffect(() => {
    let mounted = true;

    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const data = await fetchTrusts("", "", userId, loginIdentifier);
        if (mounted) setTrusts(data);
      } catch (err) {
        if (mounted) setError(err.message || "Unable to load trusts");
      } finally {
        if (mounted) setLoading(false);
      }
    };

    load();
    return () => {
      mounted = false;
    };
  }, [userId, loginIdentifier]);

  const filteredTrusts = useMemo(() => {
    const term = String(search || "").trim().toLowerCase();
    if (!term) return trusts;
    return trusts.filter((trust) => {
      const name = String(trust?.name || "").toLowerCase();
      const note = String(trust?.note || "").toLowerCase();
      return name.includes(term) || note.includes(term);
    });
  }, [search, trusts]);

  const hasTrusts = useMemo(() => filteredTrusts.length > 0, [filteredTrusts]);

  const handleTrustSelect = async (trust) => {
    const nextTrustId = String(trust?.id || "").trim();
    if (!nextTrustId) return;

    setActivatingTrustId(nextTrustId);
    setError("");

    try {
      const payload = await activateTrust(nextTrustId);
      if (payload?.sessionToken) {
        localStorage.setItem("sessionToken", payload.sessionToken);
      }
      localStorage.setItem("selectedTrust", JSON.stringify(payload?.trust || trust));
      localStorage.setItem("trustId", payload?.trustId || nextTrustId);
      navigate("/dashboard", { state: { trust: payload?.trust || trust } });
    } catch (err) {
      setError(err.message || "Unable to activate trust");
    } finally {
      setActivatingTrustId("");
    }
  };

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

          {loading && <p className="state-text">Loading trusts...</p>}
          {error && <p className="state-text error">{error}</p>}
          {!loading && !error && !hasTrusts && (
            <p className="state-text">No trusts found.</p>
          )}

          {!loading && !error && hasTrusts && (
            <div className="trust-list">
              {filteredTrusts.map((trust) => (
                <button
                  key={trust.id}
                  type="button"
                  className="trust-item"
                  disabled={loading || activatingTrustId === trust.id}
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
