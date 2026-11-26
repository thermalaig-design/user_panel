import { Download, Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { downloadAab, fetchAabStatus, requestAab } from "../../services/dashboardService";

const POLL_MS = 10000;

function slugFromUrl(url) {
  const match = String(url || "").match(/\/app\/([^/?#]+)/i);
  return match ? match[1].toLowerCase() : "app";
}

function storageKey(trustId) {
  return `aab:${trustId}`;
}

function readJob(trustId) {
  try {
    return window.localStorage.getItem(storageKey(trustId)) || "";
  } catch {
    return "";
  }
}

function writeJob(trustId, jobId) {
  try {
    if (jobId) window.localStorage.setItem(storageKey(trustId), jobId);
    else window.localStorage.removeItem(storageKey(trustId));
  } catch {
    /* storage unavailable */
  }
}

export default function DownloadAabButton({
  trustId,
  webAppUrl,
  loading = false,
  className = "dashboard-share-app-btn",
  iconSize = 18,
  variant = "pill"
}) {
  const [phase, setPhase] = useState("idle"); // idle | building | ready | failed | nolink
  const [jobId, setJobId] = useState("");
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const timerRef = useRef(null);
  const aliveRef = useRef(true);
  const slug = slugFromUrl(webAppUrl);
  const hasLink = Boolean(String(webAppUrl || "").trim()) && !(phase === "nolink");
  const showNoLink = !loading && (!String(webAppUrl || "").trim() || phase === "nolink");

  const stopPolling = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const fail = useCallback(
    (message, code = "") => {
      stopPolling();
      writeJob(trustId, "");
      setJobId("");
      if (code === "WEB_APP_URL_MISSING" || code === "WEB_APP_URL_INVALID") {
        // Retrying cannot fix a missing link, so show a disabled state instead of "Retry".
        setError("");
        setPhase("nolink");
        return;
      }
      setError(message || "Build fail ho gaya. Dobara try karo.");
      setPhase("failed");
    },
    [stopPolling, trustId]
  );

  const poll = useCallback(
    async (id) => {
      try {
        const data = await fetchAabStatus(id, trustId);
        if (!aliveRef.current) return;
        if (data.status === "ready") {
          setPhase("ready");
          return;
        }
        if (data.status === "failed") {
          fail(data.message);
          return;
        }
        timerRef.current = setTimeout(() => poll(id), POLL_MS);
      } catch (err) {
        if (!aliveRef.current) return;
        if (err.message && /nahi mila|not found/i.test(err.message)) {
          fail(err.message);
          return;
        }
        timerRef.current = setTimeout(() => poll(id), POLL_MS);
      }
    },
    [fail, trustId]
  );

  // Resume a saved job after refresh / trust switch; stop polling on unmount.
  useEffect(() => {
    aliveRef.current = true;
    stopPolling();
    setPhase("idle");
    setError("");
    setJobId("");
    const saved = trustId ? readJob(trustId) : "";
    if (saved) {
      setJobId(saved);
      setPhase("building");
      poll(saved);
    }
    return () => {
      aliveRef.current = false;
      stopPolling();
    };
  }, [trustId, poll, stopPolling]);

  const handleStart = async () => {
    setError("");
    setPhase("building");
    try {
      const data = await requestAab(trustId);
      if (!aliveRef.current) return;
      writeJob(trustId, data.jobId);
      setJobId(data.jobId);
      stopPolling();
      timerRef.current = setTimeout(() => poll(data.jobId), POLL_MS);
    } catch (err) {
      if (aliveRef.current) fail(err.message, err.code);
    }
  };

  const handleDownload = async () => {
    setDownloading(true);
    setError("");
    try {
      await downloadAab(jobId, trustId, slug);
      writeJob(trustId, "");
      setJobId("");
      setPhase("idle");
    } catch (err) {
      if (err.status === 410 || err.status === 404) {
        fail(err.message);
      } else {
        setError(err.message || "Download fail ho gaya.");
      }
    } finally {
      if (aliveRef.current) setDownloading(false);
    }
  };

  let label = "Download AAB";
  let onClick = handleStart;
  let disabled = !hasLink || !trustId || loading || phase === "nolink";
  if (phase === "building") {
    label = "Building… (3-6 min)";
    disabled = true;
  } else if (phase === "ready") {
    label = downloading ? "Downloading…" : "AAB ready - Download";
    onClick = handleDownload;
    disabled = downloading;
  } else if (phase === "failed") {
    label = "Retry";
  }

  if (variant === "card") {
    // Same state and handlers, laid out like the dashboard "update" cards (mobile grid).
    let subtitle = "Build your Android app bundle";
    if (showNoLink) subtitle = "Is trust ka web app link set nahi hai";
    else if (error) subtitle = error;
    else if (phase === "building") subtitle = "Building… (3-6 min)";
    else if (phase === "ready") subtitle = downloading ? "Downloading…" : "Ready - tap to download";
    else if (phase === "failed") subtitle = "Failed - tap to retry";

    return (
      <button
        type="button"
        className={`dashboard-update-card ${className}`}
        id="dashboard-aab"
        onClick={onClick}
        disabled={disabled}
      >
        <span className="dashboard-update-icon tone-teal">
          {phase === "building" || downloading ? (
            <Loader2 size={22} className="dashboard-aab-spin" />
          ) : (
            <Download size={22} />
          )}
        </span>
        <span className="dashboard-update-text">
          <strong>Download AAB</strong>
          <span className={error ? "is-error" : ""}>{subtitle}</span>
        </span>
      </button>
    );
  }

  return (
    <span className="dashboard-aab-wrap">
      <button
        type="button"
        className={className}
        id="dashboard-aab"
        onClick={onClick}
        disabled={disabled}
        title={showNoLink ? "Is trust ka web app link set nahi hai" : ""}
      >
        <span className="dashboard-share-app-glow" aria-hidden="true" />
        {phase === "building" || downloading ? (
          <Loader2 size={iconSize} className="dashboard-aab-spin" />
        ) : (
          <Download size={iconSize} />
        )}
        <span>{label}</span>
      </button>
      {showNoLink ? <small className="dashboard-aab-hint">Is trust ka web app link set nahi hai</small> : null}
      {error ? <small className="dashboard-aab-hint is-error">{error}</small> : null}
    </span>
  );
}
