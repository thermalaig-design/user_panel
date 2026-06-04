import { ArrowRight, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchTrusts } from "../../services/trustService";
import "./SelectTrustPage.css";

function SelectTrustPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [trusts, setTrusts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const userId = localStorage.getItem("userId") || "";

  useEffect(() => {
    let mounted = true;

    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const storedTrustsRaw = localStorage.getItem("userTrusts");
        const storedTrusts = storedTrustsRaw ? JSON.parse(storedTrustsRaw) : [];
        const validStoredTrusts = Array.isArray(storedTrusts)
          ? storedTrusts.filter((item) => item && item.id)
          : [];

        if (validStoredTrusts.length > 0) {
          if (mounted) setTrusts(validStoredTrusts);
          return;
        }

        const data = await fetchTrusts("", "", userId);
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
  }, [userId]);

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

  const handleTrustSelect = (trust) => {
    localStorage.setItem("selectedTrust", JSON.stringify(trust));
    localStorage.setItem("trustId", trust.id || "");
    navigate("/dashboard", { state: { trust } });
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
