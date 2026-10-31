import { useEffect, useState } from "react";
import "./BoxLoader.css";

const BOX_LOADER_TAGS = [
  { delay: "0s", x: "0px", rotate: "-14deg", stroke: "#2563eb", fill: "#dbe6fd", shapes: (
    <>
      <path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z" fill="#dbe6fd" />
      <circle cx="7.5" cy="7.5" r="1.3" fill="#2563eb" />
    </>
  ) },
  { delay: ".7s", x: "-12px", rotate: "16deg", stroke: "#b86e2c", shapes: (
    <path d="M8 3 4 5 2 9l3 2 1-1v10h12V10l1 1 3-2-2-4-4-2c0 1.7-1.8 3-4 3S8 4.7 8 3Z" fill="#f3e3d1" />
  ) },
  { delay: "1.4s", x: "12px", rotate: "-10deg", stroke: "#2f8a52", shapes: (
    <>
      <path d="M4 7h11v9a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V7Z" fill="#dcefe2" />
      <path d="M15 9h2a3 3 0 0 1 0 6h-2" />
      <path d="M8 2.5v2M11 2.5v2" />
    </>
  ) },
  { delay: "2.1s", x: "-6px", rotate: "12deg", stroke: "#1b1f4b", shapes: (
    <>
      <rect x="6" y="2" width="12" height="20" rx="2.5" fill="#e3e5f5" />
      <path d="M11 18h2" />
    </>
  ) },
  { delay: "2.8s", x: "8px", rotate: "-16deg", stroke: "#b5482f", shapes: (
    <>
      <rect x="3" y="8" width="18" height="4" rx="1" fill="#f8d9cf" />
      <rect x="5" y="12" width="14" height="9" rx="1" fill="#f8d9cf" />
      <path d="M12 8v13" />
      <path d="M12 8C10 4 7 5 8 7.5 9 8 12 8 12 8ZM12 8c2-4 5-3 4-.5C15 8 12 8 12 8Z" />
    </>
  ) },
];

export default function BoxLoader({ title = "Loading", steps = [], style }) {
  const [stepIndex, setStepIndex] = useState(0);
  useEffect(() => {
    if (steps.length < 2) return undefined;
    const timer = window.setInterval(() => setStepIndex((index) => (index + 1) % steps.length), 2000);
    return () => window.clearInterval(timer);
  }, [steps.length]);

  return (
    <div className="pl-box" role="status" aria-live="polite" style={style}>
      <div className="pl-box__scene" aria-hidden="true">
        {BOX_LOADER_TAGS.map((tag) => (
          <svg
            key={tag.delay}
            className="pl-box__tag"
            style={{ "--d": tag.delay, "--x": tag.x, "--r": tag.rotate }}
            viewBox="0 0 24 24"
            fill="none"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            stroke={tag.stroke}
          >
            {tag.shapes}
          </svg>
        ))}
        <span className="pl-box__flap pl-box__flap--l" />
        <span className="pl-box__flap pl-box__flap--r" />
        <div className="pl-box__body" />
      </div>
      <p className="pl-box__title">{title}</p>
      <p className="pl-box__sub">{steps[stepIndex] || ""}</p>
      <div className="pl-box__bar" aria-hidden="true" />
    </div>
  );
}
