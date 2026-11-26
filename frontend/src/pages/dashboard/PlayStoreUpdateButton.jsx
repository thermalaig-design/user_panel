import { CloudUpload, Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchPlayReleaseEligibility, fetchPlayReleaseStatus, requestPlayRelease } from "../../services/dashboardService";

const POLL_MS = 10000;
const STORAGE_KEY = "play-release:dispatchedAt";
const MAX_RESUME_MS = 20 * 60 * 1000;
const ROLLOUTS = [
  { value: "0.1", label: "10%" },
  { value: "0.5", label: "50%" },
  { value: "1.0", label: "100%" }
];

// Only a non-sensitive timestamp is stored, so a refresh can resume polling.
function readDispatchedAt() {
  try {
    const value = Number(window.localStorage.getItem(STORAGE_KEY));
    return value && Date.now() - value < MAX_RESUME_MS ? value : 0;
  } catch {
    return 0;
  }
}

function writeDispatchedAt(value) {
  try {
    if (value) window.localStorage.setItem(STORAGE_KEY, String(value));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
}

export default function PlayStoreUpdateButton() {
  const [allowed, setAllowed] = useState(false);
  const [phase, setPhase] = useState("idle"); // idle | queued | building | uploaded | failed
  const [error, setError] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [fraction, setFraction] = useState("0.1");
  const [submitting, setSubmitting] = useState(false);
  const timerRef = useRef(null);
  const aliveRef = useRef(true);

  const stopPolling = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const poll = useCallback(async () => {
    try {
      const data = await fetchPlayReleaseStatus();
      if (!aliveRef.current) return;
      if (data.state === "uploaded") {
        writeDispatchedAt(0);
        setPhase("uploaded");
        return;
      }
      if (data.state === "failed") {
        writeDispatchedAt(0);
        setError("");
        setPhase("failed");
        return;
      }
      setPhase(data.state === "building" ? "building" : "queued");
      timerRef.current = setTimeout(poll, POLL_MS);
    } catch (err) {
      if (!aliveRef.current) return;
      if (err.status === 403) {
        writeDispatchedAt(0);
        setAllowed(false);
        return;
      }
      timerRef.current = setTimeout(poll, POLL_MS);
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    fetchPlayReleaseEligibility()
      .then((data) => {
        if (!aliveRef.current || !data.allowed) return;
        setAllowed(true);
        if (readDispatchedAt()) {
          setPhase("queued");
          poll();
        }
      })
      .catch(() => {
        /* not eligible or unreachable: render nothing */
      });
    return () => {
      aliveRef.current = false;
      stopPolling();
    };
  }, [poll, stopPolling]);

  const handleConfirm = async () => {
    setSubmitting(true);
    setError("");
    try {
      await requestPlayRelease(fraction);
      if (!aliveRef.current) return;
      writeDispatchedAt(Date.now());
      setConfirmOpen(false);
      setPhase("queued");
      stopPolling();
      timerRef.current = setTimeout(poll, POLL_MS);
    } catch (err) {
      if (!aliveRef.current) return;
      setConfirmOpen(false);
      setError(err.message || "Could not start the release.");
      setPhase("idle");
    } finally {
      if (aliveRef.current) setSubmitting(false);
    }
  };

  if (!allowed) return null;

  const inProgress = phase === "queued" || phase === "building";
  let subtitle = "Release to all Setu users";
  if (error) subtitle = error;
  else if (phase === "queued") subtitle = "Queued";
  else if (phase === "building") subtitle = "Building (about 5 minutes)";
  else if (phase === "uploaded") subtitle = "Uploaded. Google review in progress, users will get the update after approval";
  else if (phase === "failed") subtitle = "Failed - tap to retry";

  const confirmModal = confirmOpen ? (
    <div className="dashboard-premium-overlay" role="presentation" onClick={() => !submitting && setConfirmOpen(false)}>
      <div
        className="dashboard-premium-modal dashboard-play-release-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="play-release-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id="play-release-title">Update app on Play Store?</h3>
        <p>
          This releases the Setu app to ALL Setu users via Google Play, after Google review. Choose how much of the
          audience gets it first.
        </p>
        <div className="dashboard-play-release-rollouts" role="radiogroup" aria-label="Rollout percentage">
          {ROLLOUTS.map((item) => (
            <label key={item.value} className={fraction === item.value ? "is-selected" : ""}>
              <input
                type="radio"
                name="play-release-rollout"
                value={item.value}
                checked={fraction === item.value}
                onChange={() => setFraction(item.value)}
                disabled={submitting}
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
        <div className="dashboard-play-release-actions">
          <button type="button" className="dashboard-play-release-cancel" onClick={() => setConfirmOpen(false)} disabled={submitting}>
            Cancel
          </button>
          <button type="button" className="dashboard-premium-buy-btn" onClick={handleConfirm} disabled={submitting}>
            {submitting ? "Starting…" : "Confirm"}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <>
      <button
        type="button"
        className="dashboard-update-card dashboard-release-card"
        id="dashboard-play-release"
        onClick={() => setConfirmOpen(true)}
        disabled={inProgress}
      >
        <span className="dashboard-update-icon tone-green">
          {inProgress ? <Loader2 size={22} className="dashboard-aab-spin" /> : <CloudUpload size={22} />}
        </span>
        <span className="dashboard-update-text">
          <strong>Update app on Play Store</strong>
          <span className={error ? "is-error" : ""}>{subtitle}</span>
        </span>
      </button>
      {confirmModal}
    </>
  );
}
