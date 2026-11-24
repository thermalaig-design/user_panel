import { useLoaderColor } from "../../utils/useLoaderColor";
import "./PageLoader.css";

// The app-wide loader. `overlay` covers the whole screen with a blurred backdrop
// (route changes, trust switching); otherwise it fills the space of the block it is placed in.
function PageLoader({ overlay = false }) {
  const color = useLoaderColor();
  return (
    <div
      className={overlay ? "ld-overlay" : "ld-inline"}
      style={color ? { "--loader-color": color } : undefined}
      role="status"
      aria-live="polite"
      aria-label="Loading"
    >
      <div className="ld-stack">
        <div className="ld-morph" aria-hidden="true" />
        <div className="ld-line" aria-hidden="true" />
        <p className="ld-text">Loading…</p>
      </div>
    </div>
  );
}

export default PageLoader;
