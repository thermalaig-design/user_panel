import { useEffect, useMemo, useState } from "react";
import ThemeLivePreview from "../setting/ThemeLivePreview";
import { buildLayoutOptions, normalizeLayoutKey } from "../setting/ThemePage";
import { fetchCustomThemes } from "../../services/themeService";
import { fetchTrustPanelDetails } from "../../services/trustService";

// Module-level cache so the preview opens instantly once prefetched on page load.
const cache = new Map(); // trustId -> { data, promise }

function load(trustId) {
  let entry = cache.get(trustId);
  if (!entry) {
    entry = { data: null, promise: null };
    entry.promise = Promise.allSettled([fetchCustomThemes(trustId), fetchTrustPanelDetails(trustId)]).then(([themes, panel]) => {
      const list = themes.status === "fulfilled" ? themes.value || [] : [];
      entry.data = {
        theme: list.find((item) => item.is_applied) || list[0] || null,
        features: panel.status === "fulfilled" && Array.isArray(panel.value?.features) ? panel.value.features : null
      };
      return entry.data;
    });
    cache.set(trustId, entry);
  }
  return entry;
}

export function prefetchSponsorPreview(trustId) {
  if (trustId) load(trustId);
}

// Same phone preview as the Theme page, using the trust's applied theme, with the
// sponsor box showing the details currently typed into the form.
function SponsorLivePreview({ trustId, trustName, sponsor }) {
  const [data, setData] = useState(() => (trustId ? load(trustId).data : null));

  useEffect(() => {
    if (!trustId || data) return undefined;
    let active = true;
    load(trustId).promise.then((next) => {
      if (active) setData(next);
    });
    return () => {
      active = false;
    };
  }, [trustId, data]);

  const theme = data?.theme || null;
  const features = data?.features || null;
  const loading = !data;

  const { layoutOptions, homeLayout, modes } = useMemo(() => {
    const options = buildLayoutOptions(features);
    if (!options.some((opt) => opt.key === "sponsors")) {
      options.push({ key: "sponsors", label: "Sponsors", sublabel: "sponsors", kind: "section", modes: ["box"] });
    }
    const keys = options.map((opt) => opt.key);
    const saved = [...new Set((theme?.home_layout || []).map(normalizeLayoutKey))].filter((key) => keys.includes(key));
    const layout = saved.length ? saved : keys;
    return {
      layoutOptions: options,
      homeLayout: layout.includes("sponsors") ? layout : ["sponsors", ...layout],
      modes: { ...(theme?.home_layout_modes || {}), sponsors: "box" }
    };
  }, [theme, features]);

  if (loading) return <p className="muted">Loading preview...</p>;

  return (
    <ThemeLivePreview
      themeConfig={theme?.theme_config}
      homeLayout={homeLayout}
      layoutOptions={layoutOptions}
      homeLayoutModes={modes}
      animations={theme?.animations || {}}
      trustName={trustName}
      sponsorPreview={sponsor}
    />
  );
}

export default SponsorLivePreview;
