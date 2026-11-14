import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Menu, Search } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { fetchDirectoryDisplayRoles, updateDirectoryDisplayRole } from "../../services/directoryDisplayService";
import "./DirectoryDisplayPage.css";
import { goBack } from "../../utils/navigation";
import { getLoaderColor } from "../../utils/loaderTheme";

function getSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function DirectoryDisplayPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const trust = useMemo(() => location.state?.trust || getSelectedTrust(), [location.state]);
  const trustId = String(location.state?.trustId || trust?.id || "").trim();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const themeColor = getLoaderColor();

  useEffect(() => {
    let ignore = false;
    const load = async () => {
      try {
        setLoading(true);
        setError("");
        if (!trustId) {
          setRows([]);
          setError("Trust select nahi hua hai. Pehle trust select karo.");
          return;
        }
        const payload = await fetchDirectoryDisplayRoles(trustId);
        if (ignore) return;
        setRows(payload.data || []);
      } catch (err) {
        if (!ignore) setError(err.message || "Failed to load directory display roles");
      } finally {
        if (!ignore) setLoading(false);
      }
    };
    load();
    return () => {
      ignore = true;
    };
  }, [trustId]);

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter((item) => [item.role, item.status].some((value) => String(value || "").toLowerCase().includes(query)));
  }, [rows, search]);

  const handleToggleStatus = async (row) => {
    if (!row?.id) return;
    const nextStatus = row.status === "active" ? "inactive" : "active";
    try {
      setSavingId(row.id);
      setError("");
      const updated = await updateDirectoryDisplayRole(row.id, { role: row.role, status: nextStatus });
      setRows((prev) => prev.map((item) => (item.id === row.id ? updated : item)));
    } catch (err) {
      setError(err.message || "Failed to update status");
    } finally {
      setSavingId("");
    }
  };

  return (
    <PageShell
      title="Directory Display"
      headerContent={({ openMobileSidebar }) => (
        <div className="directory-display-header module-page-header">
          <button type="button" className="directory-display-back module-page-back" aria-label="Go back" onClick={() => goBack(navigate, "/members")}>
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Directory Display</h2>
            <p>Manage directory display roles for your trust.</p>
          </div>
          <button type="button" className="directory-display-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="directory-display-shell" style={themeColor ? { "--dd-accent": themeColor } : undefined}>
        <div className="directory-display-toolbar">
          <div className="directory-display-search">
            <Search size={18} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search display names" />
          </div>
        </div>

        {error ? <div className="directory-display-error">{error}</div> : null}

        <div className="directory-display-card">
          {loading ? (
            <div className="directory-display-empty">Loading...</div>
          ) : filteredRows.length === 0 ? (
            <div className="directory-display-empty">No directory display roles found.</div>
          ) : (
            <div className="directory-display-table-wrap">
              <table className="directory-display-table">
                <thead>
                  <tr>
                    <th>Display Name</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => (
                    <tr key={row.id}>
                      <td>{row.role || "-"}</td>
                      <td>
                        <div className="directory-status-cell">
                          <button
                            type="button"
                            className={row.status === "active" ? "directory-toggle on" : "directory-toggle off"}
                            role="switch"
                            aria-checked={row.status === "active"}
                            aria-label={`Toggle status for ${row.role || "role"}`}
                            onClick={() => handleToggleStatus(row)}
                            disabled={savingId === row.id}
                          >
                            <span className="directory-toggle-thumb" />
                          </button>
                          <span className={`directory-status ${row.status}`}>
                            {savingId === row.id ? "Saving..." : row.status}
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </PageShell>
  );
}

export default DirectoryDisplayPage;
