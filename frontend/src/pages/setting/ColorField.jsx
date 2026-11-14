import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./ColorField.css";

// Drop-in replacement for <input type="color">. Desktop and iOS keep the native
// picker (it is good there). Android's native picker is poor, so there we render
// a transparent hit area that opens our own bottom-sheet picker instead.

const IS_ANDROID = typeof navigator !== "undefined" && /android/i.test(navigator.userAgent || "");

const PRESETS = [
  "#ef4444", "#f97316", "#f59e0b", "#eab308", "#84cc16", "#22c55e", "#10b981", "#14b8a6",
  "#06b6d4", "#0ea5e9", "#2563eb", "#4f46e5", "#7c3aed", "#a855f7", "#d946ef", "#ec4899",
  "#f43f5e", "#a97642", "#78716c", "#0f172a", "#475569", "#94a3b8", "#e2e8f0", "#ffffff"
];

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function hexToRgb(hex) {
  let v = String(hex || "").replace("#", "").trim();
  if (v.length === 3) v = v.split("").map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}$/i.test(v)) return null;
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16));
}

function rgbToHex([r, g, b]) {
  return "#" + [r, g, b].map((x) => clamp(Math.round(x), 0, 255).toString(16).padStart(2, "0")).join("");
}

function rgbToHsv([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max ? d / max : 0, max];
}

function hsvToRgb([h, s, v]) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let rgb = [0, 0, 0];
  if (h < 60) rgb = [c, x, 0];
  else if (h < 120) rgb = [x, c, 0];
  else if (h < 180) rgb = [0, c, x];
  else if (h < 240) rgb = [0, x, c];
  else if (h < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return rgb.map((n) => (n + m) * 255);
}

// Pointer-driven 2D / 1D drag surface. Reports 0..1 coordinates.
function useDrag(onMove) {
  const ref = useRef(null);
  const handle = (event) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    onMove(
      clamp((event.clientX - rect.left) / rect.width, 0, 1),
      clamp((event.clientY - rect.top) / rect.height, 0, 1)
    );
  };
  return {
    ref,
    onPointerDown: (event) => {
      event.currentTarget.setPointerCapture?.(event.pointerId);
      handle(event);
    },
    onPointerMove: (event) => {
      if (event.buttons || event.pressure > 0) handle(event);
    }
  };
}

function PickerSheet({ value, onChange, onClose }) {
  const initial = hexToRgb(value) || [37, 99, 235];
  const [hsv, setHsv] = useState(() => rgbToHsv(initial));
  const [hexText, setHexText] = useState(rgbToHex(initial));

  const emit = (next) => {
    setHsv(next);
    const hex = rgbToHex(hsvToRgb(next));
    setHexText(hex);
    onChange(hex);
  };

  const sv = useDrag((x, y) => emit([hsv[0], x, 1 - y]));
  const hue = useDrag((x) => emit([x * 360, hsv[1] || 0.01, hsv[2] || 0.01]));

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, []);

  const current = rgbToHex(hsvToRgb(hsv));
  const hueColor = rgbToHex(hsvToRgb([hsv[0], 1, 1]));

  const onHexInput = (raw) => {
    const text = raw.startsWith("#") ? raw : `#${raw}`;
    setHexText(text.slice(0, 7));
    const rgb = hexToRgb(text);
    if (rgb && text.length === 7) {
      setHsv(rgbToHsv(rgb));
      onChange(rgbToHex(rgb));
    }
  };

  const pickPreset = (hex) => {
    const rgb = hexToRgb(hex);
    setHsv(rgbToHsv(rgb));
    setHexText(hex);
    onChange(hex);
  };

  return createPortal(
    <div className="cf-backdrop" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="cf-sheet" role="dialog" aria-label="Pick a colour" onClick={(e) => e.stopPropagation()}>
        <div className="cf-grab" />
        <div className="cf-top">
          <span className="cf-current" style={{ background: current }} />
          <input
            className="cf-hex"
            value={hexText.toUpperCase()}
            onChange={(e) => onHexInput(e.target.value)}
            maxLength={7}
            spellCheck={false}
            autoCapitalize="characters"
            aria-label="Hex colour"
          />
          <button type="button" className="cf-done" onClick={onClose}>Done</button>
        </div>

        <div className="cf-sv" ref={sv.ref} onPointerDown={sv.onPointerDown} onPointerMove={sv.onPointerMove} style={{ background: hueColor }}>
          <div className="cf-sv-white" />
          <div className="cf-sv-black" />
          <span className="cf-knob" style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%`, background: current }} />
        </div>

        <div className="cf-hue" ref={hue.ref} onPointerDown={hue.onPointerDown} onPointerMove={hue.onPointerMove}>
          <span className="cf-knob hue" style={{ left: `${(hsv[0] / 360) * 100}%`, background: hueColor }} />
        </div>

        <div className="cf-presets">
          {PRESETS.map((hex) => (
            <button
              type="button"
              key={hex}
              className={hex === current ? "active" : ""}
              style={{ background: hex }}
              onClick={() => pickPreset(hex)}
              aria-label={hex}
            />
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
}

export default function ColorField({ value, onChange }) {
  const [open, setOpen] = useState(false);

  if (!IS_ANDROID) {
    return <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />;
  }

  return (
    <>
      <button type="button" className="cf-hit" aria-label="Choose colour" onClick={(e) => { e.preventDefault(); setOpen(true); }} />
      {open ? <PickerSheet value={value} onChange={onChange} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
