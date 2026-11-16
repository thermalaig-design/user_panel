// Back that follows real browser history (so it matches the phone's back gesture).
// Falls back to `fallback` only when there is nothing to go back to, e.g. the page
// was opened directly or after a refresh.
export function goBack(navigate, fallback = "/dashboard") {
  const idx = typeof window !== "undefined" ? window.history.state?.idx : 0;
  if (typeof idx === "number" && idx > 0) {
    navigate(-1);
    return;
  }
  navigate(fallback, { replace: true });
}
