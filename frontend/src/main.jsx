import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { installSessionExpiryGuard } from "./utils/sessionExpiryGuard";
import "./global.css";

// When embedded in the SETU member app (iframe/WebView), iOS won't scroll the
// iframe's document reliably, so global.css switches to an inner scroll container.
try {
  if (window.self !== window.top) {
    document.documentElement.classList.add("is-embedded");
  }
} catch {
  document.documentElement.classList.add("is-embedded");
}

installSessionExpiryGuard();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
