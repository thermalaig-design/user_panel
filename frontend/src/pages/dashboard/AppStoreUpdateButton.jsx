import { Loader2, Smartphone } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  approveIosRelease,
  fetchIosReleaseEligibility,
  fetchIosReleaseStatus,
  rejectIosRelease,
  requestIosRelease,
  retryIosRelease
} from "../../services/dashboardService";

const POLL_FAST_MS = 15000; // building, submitting
const POLL_SLOW_MS = 60000; // awaiting approval (a person has to test first)
const VERSION_PATTERN = /^\d+(\.\d+){1,2}$/;
const MAX_NOTES = 4000;

function pollDelay(state) {
  if (state === "building" || state === "submitting") return POLL_FAST_MS;
  if (state === "awaiting_approval") return POLL_SLOW_MS;
  return 0;
}

function subtitleFor(status) {
  switch (status.state) {
    case "building":
      return "Building and uploading to TestFlight";
    case "awaiting_approval":
      return `Test ${status.version || "?"} (${status.buildNumber || "?"}) on TestFlight, then approve`;
    case "submitting":
      return "Sending to App Review";
    case "submitted":
      return "Sent to Apple review. Check App Store Connect";
    case "submit_failed":
      return `Not submitted: ${status.message || "another version may still be under Apple review"}`;
    case "rejected":
      return "Rejected after testing";
    case "build_failed":
    case "failed":
      return "Failed, tap to start again";
    default:
      return "Release the Setu iOS app";
  }
}

export default function AppStoreUpdateButton() {
  const [allowed, setAllowed] = useState(false);
  const [status, setStatus] = useState({ state: "idle" });
  const [modal, setModal] = useState(null); // null | "form" | "approval" | "failed"
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [version, setVersion] = useState("");
  const [notes, setNotes] = useState("");
  const [releaseType, setReleaseType] = useState("manual");
  const [phased, setPhased] = useState(false);

  const [tested, setTested] = useState(false);
  const [confirmReject, setConfirmReject] = useState(false);

  const timerRef = useRef(null);
  const aliveRef = useRef(true);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const load = useCallback(async () => {
    clearTimer();
    let delay = 0;
    try {
      const data = await fetchIosReleaseStatus();
      if (!aliveRef.current) return;
      setStatus(data);
      delay = pollDelay(data.state);
    } catch (err) {
      if (!aliveRef.current) return;
      if (err.status === 403) {
        setAllowed(false);
        return;
      }
      // Keep the last known state and try again on the slow cadence.
      delay = POLL_SLOW_MS;
    }
    if (delay && aliveRef.current) timerRef.current = setTimeout(load, delay);
  }, [clearTimer]);

  useEffect(() => {
    aliveRef.current = true;
    fetchIosReleaseEligibility()
      .then((data) => {
        if (!aliveRef.current || !data.allowed) return;
        setAllowed(true);
        load();
      })
      .catch(() => {
        /* not eligible or unreachable: render nothing */
      });
    return () => {
      aliveRef.current = false;
      clearTimer();
    };
  }, [load, clearTimer]);

  const closeModal = () => {
    if (busy) return;
    setModal(null);
    setTested(false);
    setConfirmReject(false);
    setError("");
  };

  const openForm = () => {
    setError("");
    setModal("form");
  };

  const onCardClick = () => {
    switch (status.state) {
      case "awaiting_approval":
        setTested(false);
        setConfirmReject(false);
        setError("");
        setModal("approval");
        break;
      case "submit_failed":
        setError("");
        setModal("failed");
        break;
      case "building":
      case "submitting":
        break;
      default:
        openForm();
    }
  };

  // Runs a server action, then refreshes the real state from GitHub.
  const act = async (fn, { optimistic } = {}) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      if (!aliveRef.current) return;
      if (optimistic) setStatus((prev) => ({ ...prev, ...optimistic }));
      setModal(null);
      setTested(false);
      setConfirmReject(false);
      await load();
    } catch (err) {
      if (!aliveRef.current) return;
      setError(err.message || "Something went wrong. Please try again.");
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  const versionValid = VERSION_PATTERN.test(version.trim());
  const notesValid = notes.trim().length > 0 && notes.trim().length <= MAX_NOTES;

  const submitForm = () =>
    act(
      () =>
        requestIosRelease({
          version: version.trim(),
          releaseNotes: notes.trim(),
          releaseType,
          phasedRelease: phased
        }),
      { optimistic: { state: "building", runId: null, version: null, buildNumber: null, message: "" } }
    );

  if (!allowed) return null;

  const disabled = status.state === "building" || status.state === "submitting";
  const spinning = disabled;
  const subtitle = subtitleFor(status);
  const isProblem = ["submit_failed", "rejected", "build_failed", "failed"].includes(status.state);

  const overlay = (children, labelId) => (
    <div className="dashboard-premium-overlay" role="presentation" onClick={closeModal}>
      <div
        className="dashboard-premium-modal dashboard-play-release-modal dashboard-ios-release-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelId}
        onClick={(event) => event.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );

  let modalNode = null;

  if (modal === "form") {
    modalNode = overlay(
      <>
        <h3 id="ios-release-title">Update app on App Store?</h3>
        <p>
          This builds the Setu iOS app and uploads it to TestFlight first. You test it there, come back here and send it
          to App Review.
        </p>
        <div className="dashboard-ios-release-form">
          <label>
            <span>Version</span>
            <input
              type="text"
              inputMode="decimal"
              placeholder="e.g. 1.7"
              value={version}
              onChange={(event) => setVersion(event.target.value)}
              disabled={busy}
              maxLength={20}
            />
          </label>
          <label>
            <span>What&apos;s New</span>
            <textarea
              rows={4}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              disabled={busy}
              maxLength={MAX_NOTES}
            />
          </label>
          <fieldset disabled={busy}>
            <legend>Release type</legend>
            <label className="dashboard-ios-release-choice">
              <input type="radio" name="ios-release-type" checked={releaseType === "manual"} onChange={() => setReleaseType("manual")} />
              <span>Manual (you press release after Apple approves)</span>
            </label>
            <label className="dashboard-ios-release-choice">
              <input type="radio" name="ios-release-type" checked={releaseType === "automatic"} onChange={() => setReleaseType("automatic")} />
              <span>Automatic</span>
            </label>
            {releaseType === "automatic" ? (
              <small>If App Review accepts it, users get the update automatically, without another click.</small>
            ) : null}
          </fieldset>
          <label className="dashboard-ios-release-choice">
            <input type="checkbox" checked={phased} onChange={(event) => setPhased(event.target.checked)} disabled={busy} />
            <span>7-day phased release</span>
          </label>
        </div>
        {error ? <p className="dashboard-ios-release-error">{error}</p> : null}
        <div className="dashboard-play-release-actions">
          <button type="button" className="dashboard-play-release-cancel" onClick={closeModal} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="dashboard-premium-buy-btn" onClick={submitForm} disabled={busy || !versionValid || !notesValid}>
            {busy ? "Starting…" : "Confirm"}
          </button>
        </div>
      </>,
      "ios-release-title"
    );
  }

  if (modal === "approval") {
    const ref = { runId: status.runId, buildNumber: status.buildNumber };
    modalNode = overlay(
      <>
        <h3 id="ios-release-title">Send this build to the App Store?</h3>
        <div className="dashboard-ios-release-build" aria-label="Build waiting for approval">
          <strong>{status.version || "?"}</strong>
          <span>build {status.buildNumber || "?"}</span>
        </div>
        {confirmReject ? (
          <>
            <p>Reject this build? Nothing will be sent to Apple and you will need to start a new release.</p>
            {error ? <p className="dashboard-ios-release-error">{error}</p> : null}
            <div className="dashboard-play-release-actions">
              <button type="button" className="dashboard-play-release-cancel" onClick={() => setConfirmReject(false)} disabled={busy}>
                Back
              </button>
              <button
                type="button"
                className="dashboard-premium-buy-btn dashboard-ios-release-danger"
                onClick={() => act(() => rejectIosRelease(ref))}
                disabled={busy}
              >
                {busy ? "Rejecting…" : "Yes, reject"}
              </button>
            </div>
          </>
        ) : (
          <>
            <label className="dashboard-ios-release-choice dashboard-ios-release-tested">
              <input type="checkbox" checked={tested} onChange={(event) => setTested(event.target.checked)} disabled={busy} />
              <span>I installed this exact build from TestFlight and tested it</span>
            </label>
            <p className="dashboard-ios-release-note">
              If another version of the app is still under Apple review, this submission will not go through. Wait for that review to finish, then tap Retry. You do not need a new build.
            </p>
            {error ? <p className="dashboard-ios-release-error">{error}</p> : null}
            <div className="dashboard-ios-release-stack">
              <button
                type="button"
                className="dashboard-premium-buy-btn"
                onClick={() =>
                  act(() => approveIosRelease(ref), { optimistic: { state: "submitting" } })
                }
                disabled={busy || !tested}
              >
                {busy ? "Sending…" : "Send to App Store"}
              </button>
              <button type="button" className="dashboard-play-release-cancel" onClick={() => setConfirmReject(true)} disabled={busy}>
                Test failed, reject
              </button>
              <button type="button" className="dashboard-play-release-cancel" onClick={closeModal} disabled={busy}>
                Close
              </button>
            </div>
          </>
        )}
      </>,
      "ios-release-title"
    );
  }

  if (modal === "failed") {
    modalNode = overlay(
      <>
        <h3 id="ios-release-title">Not submitted to App Review</h3>
        <p>{status.message || "The App Store submission did not go through. Another version of the app may still be under Apple review. Wait for that review to finish, then tap Retry. No new build is needed."}</p>
        {error ? <p className="dashboard-ios-release-error">{error}</p> : null}
        <div className="dashboard-ios-release-stack">
          <button
            type="button"
            className="dashboard-premium-buy-btn"
            onClick={() => act(() => retryIosRelease({ runId: status.runId }), { optimistic: { state: "submitting" } })}
            disabled={busy}
          >
            {busy ? "Retrying…" : "Retry"}
          </button>
          {status.url ? (
            <a className="dashboard-play-release-cancel dashboard-ios-release-link" href={status.url} target="_blank" rel="noopener noreferrer">
              Open GitHub run
            </a>
          ) : null}
          <button type="button" className="dashboard-play-release-cancel" onClick={openForm} disabled={busy}>
            New release
          </button>
          <button type="button" className="dashboard-play-release-cancel" onClick={closeModal} disabled={busy}>
            Close
          </button>
        </div>
      </>,
      "ios-release-title"
    );
  }

  return (
    <>
      <button
        type="button"
        className="dashboard-update-card dashboard-release-card"
        id="dashboard-ios-release"
        onClick={onCardClick}
        disabled={disabled}
      >
        <span className="dashboard-update-icon tone-blue">
          {spinning ? <Loader2 size={22} className="dashboard-aab-spin" /> : <Smartphone size={22} />}
        </span>
        <span className="dashboard-update-text">
          <strong>Update app on App Store</strong>
          <span className={isProblem ? "is-error" : ""}>{subtitle}</span>
        </span>
      </button>
      {modalNode}
    </>
  );
}
