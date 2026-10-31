import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BadgeInfo, BarChart3, ChevronRight, ClipboardList, Download, Lock, UserRound, Users } from "lucide-react";
import EditingHeader from "../../components/common/EditingHeader";
import PremiumFeatureModal from "../../components/common/PremiumFeatureModal";
import PageShell from "../../components/layout/PageShell";
import RootTopbar from "../../components/layout/RootTopbar";
import { MODULE_FLAGS } from "../../config/moduleFlags";
import { downloadAppDownloadsCsv, fetchAppDownloadsSummary, fetchDashboard } from "../../services/dashboardService";
import { fetchTrustPanelDetails } from "../../services/trustService";
import { getLoaderColor, readableTextOn } from "../../utils/loaderTheme";
import "./MembersPage.css";

function getSelectedTrustId() {
  try {
    return String(JSON.parse(localStorage.getItem("selectedTrust") || "null")?.id || "").trim();
  } catch {
    return "";
  }
}

function MembersPage() {
  const navigate = useNavigate();
  const isProfileEnabled = MODULE_FLAGS.memberProfile;
  const trustId = getSelectedTrustId();
  const userId = String(localStorage.getItem("userId") || "").trim();

  const [totalMembers, setTotalMembers] = useState(null);
  const [panelUsers, setPanelUsers] = useState(null);
  const [downloaded, setDownloaded] = useState(null);
  const [notDownloaded, setNotDownloaded] = useState(null);
  const [isPremium, setIsPremium] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [premiumOpen, setPremiumOpen] = useState(false);
  const [reportError, setReportError] = useState("");

  useEffect(() => {
    if (!trustId) return undefined;
    let active = true;
    fetchDashboard(trustId, userId)
      .then((payload) => {
        if (!active) return;
        setTotalMembers(Number(payload?.data?.total_members || 0));
        setPanelUsers(Number(payload?.data?.panel_users || 0));
      })
      .catch(() => {});
    fetchAppDownloadsSummary(trustId)
      .then((payload) => {
        if (!active) return;
        setDownloaded(Number(payload?.data?.downloaded_count || 0));
        setNotDownloaded(Number(payload?.data?.not_downloaded_count || 0));
      })
      .catch(() => {});
    fetchTrustPanelDetails(trustId)
      .then((details) => {
        if (active) setIsPremium(String(details?.subscription_type || "").trim().toLowerCase() === "premium");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [trustId, userId]);

  const percent = useMemo(() => {
    if (!totalMembers || downloaded === null) return 0;
    return Math.max(0, Math.min(100, Math.round((downloaded / totalMembers) * 100)));
  }, [downloaded, totalMembers]);

  const themeColor = getLoaderColor();
  const themeStyle = themeColor ? { "--mp-accent": themeColor, "--mp-accent-text": readableTextOn(themeColor) } : undefined;
  const show = (value) => (value === null ? "—" : value);

  const handleReport = async (group) => {
    setReportError("");
    if (!isPremium) {
      setPremiumOpen(true);
      return;
    }
    try {
      const blob = await downloadAppDownloadsCsv(group);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = group === "downloaded" ? "downloaded_members.csv" : "not_downloaded_members.csv";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      if (err?.message === "This is a premium feature") {
        setPremiumOpen(true);
        return;
      }
      setReportError(err?.message || "Unable to download the report.");
    }
  };

  const actions = [
    ...(isProfileEnabled
      ? [{ key: "profile", title: "Member profile", subtitle: "Open and edit member profiles", icon: UserRound, tone: "blue", path: "/member-profile" }]
      : []),
    { key: "details", title: "Member details", subtitle: "View and manage member records", icon: BadgeInfo, tone: "teal", path: "/member-details" },
    { key: "analytics", title: "Member analytics", subtitle: "See member insights and trends", icon: BarChart3, tone: "purple", path: "/member-analytics" },
    { key: "directory", title: "Directory", subtitle: "Manage directory display names", icon: ClipboardList, tone: "blue", path: "/directory-display" }
  ];

  return (
    <PageShell
      title="Membership"
      headerContent={({ openMobileSidebar }) => <RootTopbar title="Membership" openMobileSidebar={openMobileSidebar} />}
    >
      <section className="members-page mp2" style={themeStyle}>
        <EditingHeader
          showBanner={false}
          actions={(
            <button type="button" className="mp2-report-btn" onClick={() => setReportOpen((open) => !open)} aria-expanded={reportOpen}>
              {isPremium ? <Download size={16} /> : <Lock size={16} />}
              <span>Download report</span>
            </button>
          )}
        />

        {reportOpen ? (
          <div className="mp2-report-options">
            <button type="button" onClick={() => handleReport("downloaded")}>
              <Download size={15} />
              Downloaded members
            </button>
            <button type="button" onClick={() => handleReport("not_downloaded")}>
              <Download size={15} />
              Not downloaded members
            </button>
          </div>
        ) : null}
        {reportError ? <p className="mp2-error">{reportError}</p> : null}

        <div className="mp2-top">
        <article className="mp2-hero">
          <div className="mp2-hero-top">
            <span className="mp2-hero-icon" aria-hidden="true">
              <Users size={22} />
            </span>
            <div>
              <strong className="mp2-hero-count">{show(totalMembers)}</strong>
              <span className="mp2-hero-label">registered members</span>
            </div>
          </div>
          <div className="mp2-progress-meta">
            <span>{show(downloaded)} downloaded the app</span>
            <span>{downloaded === null ? "—" : `${percent}%`}</span>
          </div>
          <div className="mp2-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <span style={{ width: `${percent}%` }} />
          </div>
          <p className="mp2-hero-note">
            {notDownloaded === null ? "Loading download status…" : `${notDownloaded} ${notDownloaded === 1 ? "member hasn't" : "members haven't"} downloaded it yet`}
          </p>
        </article>

        <div className="mp2-glance">
          <div className="mp2-tile teal">
            <span>Downloaded</span>
            <strong>{show(downloaded)}</strong>
          </div>
          <div className="mp2-tile rose">
            <span>Not downloaded</span>
            <strong>{show(notDownloaded)}</strong>
          </div>
          <div className="mp2-tile mint">
            <span>Panel users</span>
            <strong>{show(panelUsers)}</strong>
          </div>
          <div className="mp2-tile rate">
            <span>Download rate</span>
            <strong>{downloaded === null ? "—" : `${percent}%`}</strong>
          </div>
        </div>
        </div>

        <h3 className="mp2-title">What would you like to do?</h3>
        <div className="mp2-actions">
          {actions.map(({ key, title, subtitle, icon: Icon, tone, path }) => (
            <button key={key} type="button" className="mp2-action" onClick={() => navigate(path)}>
              <span className={`mp2-action-icon tone-${tone}`}>
                <Icon size={22} />
              </span>
              <span className="mp2-action-copy">
                <strong>{title}</strong>
                <span>{subtitle}</span>
              </span>
              <ChevronRight size={18} className="mp2-chevron" />
            </button>
          ))}
        </div>
      </section>

      <PremiumFeatureModal open={premiumOpen} onClose={() => setPremiumOpen(false)} />
    </PageShell>
  );
}

export default MembersPage;
