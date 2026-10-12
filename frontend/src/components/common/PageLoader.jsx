import { useMemo } from "react";
import { getLoaderColor } from "../../utils/loaderTheme";
import "./PageLoader.css";

// The app-wide loader. `overlay` covers the whole screen (route changes, trust
// switching); otherwise it fills the space of the block it is placed in.
function PageLoader({ overlay = false }) {
  const color = useMemo(() => getLoaderColor(), []);
  return (
    <div
      className={overlay ? "page-loader page-loader-overlay" : "page-loader"}
      style={color ? { "--loader-color": color } : undefined}
      role="status"
      aria-live="polite"
      aria-label="Loading"
    >
      <div className="loader" />
    </div>
  );
}

export default PageLoader;
