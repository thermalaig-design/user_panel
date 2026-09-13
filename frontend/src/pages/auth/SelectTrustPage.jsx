import { ArrowRight, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchTrusts, getTrustsCacheKey } from "../../services/trustService";
import { peekCachedQuery } from "../../utils/responseCache";
import { selectTrustAndNavigate } from "./postLoginTrustRouting";
import "./SelectTrustPage.css";

function SelectTrustPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const userId = localStorage.getItem("userId") || "";
  const loginIdentifier = localStorage.getItem("loginIdentifier") || "";
  const cacheKey = getTrustsCacheKey("", "", userId, loginIdentifier);
  const cachedPayload = peekCachedQuery(cacheKey);
  const cachedTrusts = useMemo(
    () => (Array.isArray(cachedPayload?.data) ? cachedPayload.data : []),
    [cachedPayload]
  );
  const hasCachedTrusts = cachedTrusts.length > 0;
  const [trusts, setTrusts] = useState(cachedTrusts);
  const [loading, setLoading] = useState(() => !hasCachedTrusts);
  const [error, setError] = useState("");

  useEffect(() => {
    if (hasCachedTrusts) {
      setTrusts(cachedTrusts);
      setLoading(false);
    }
  }, [cachedTrusts, hasCachedTrusts]);

  useEffect(() => {
    let mounted = true;

    const load = async () => {
      setError("");
      if (!hasCachedTrusts) {
        setLoading(true);
      }
      try {
        const data = await fetchTrusts("", "", userId, loginIdentifier);
        if (mounted) setTrusts(data);
      } catch (err) {
        if (mounted) setError(err.message || "Unable to load trusts");
      } finally {
        if (mounted && !hasCachedTrusts) setLoading(false);
      }
    };

    load();
    return () => {
      mounted = false;
    };
  }, [hasCachedTrusts, userId, loginIdentifier]);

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
    // Each trust can have its own users.id for the same logged-in person, so the
    // trust-specific id returned by fetchTrusts() must win over the id captured
    // at login — otherwise permission checks after switching trusts run against
    // the wrong trust's user_roles rows.
    await selectTrustAndNavigate({
      trust,
      navigate,
      fallbackUserId: userId,
      loginIdentifier
    });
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
