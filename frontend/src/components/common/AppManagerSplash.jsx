import { useMemo } from "react";
import { getLoaderColor } from "../../utils/loaderTheme";
import "./PageLoader.css";
import "./AppManagerSplash.css";

// Full-screen splash shown while a SETU auto-login is being exchanged.
function AppManagerSplash({ title = "Opening App Manager...", subtitle = "You are entering the place where you can update your app." }) {
  const color = useMemo(() => getLoaderColor(), []);
  return (
    <div
      className="app-splash"
      style={color ? { "--loader-color": color } : undefined}
      role="status"
      aria-live="polite"
    >
      <img className="app-splash-art" src="/app-edit-icon.gif" alt="" aria-hidden="true" />
      <h1>{title}</h1>
      <p>{subtitle}</p>
      <div className="loader" aria-hidden="true" />
    </div>
  );
}

export default AppManagerSplash;
