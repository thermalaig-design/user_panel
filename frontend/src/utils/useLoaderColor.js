import { useEffect, useState } from "react";
import { getLoaderColor, subscribeLoaderColor } from "./loaderTheme";

// The current trust theme color, kept in sync if it changes while the component is mounted.
export function useLoaderColor() {
  const [color, setColor] = useState(() => getLoaderColor());
  useEffect(() => subscribeLoaderColor(() => setColor(getLoaderColor())), []);
  return color;
}
