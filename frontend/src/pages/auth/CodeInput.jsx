import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";

function CodeInput({ id, value, onChange, label = "CODE", disabled = false, mask = false }) {
  const [isVisible, setIsVisible] = useState(false);
  const digits = String(value || "").replace(/\D/g, "").slice(0, 6);

  const handleChange = (event) => {
    onChange(event.target.value.replace(/\D/g, "").slice(0, 6));
  };

  return (
    <label className="code-input-field" htmlFor={id}>
      <span>{label}</span>
      <div className="code-input-row">
        <div className="code-input-wrap">
          <input
            id={id}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={digits}
            onChange={handleChange}
            maxLength={6}
            disabled={disabled}
            aria-label={label}
          />
          <div className="code-boxes" aria-hidden="true">
            {Array.from({ length: 6 }).map((_, index) => (
              <span key={index} className={digits.length === index ? "active" : ""}>
                {digits[index] ? (mask && !isVisible ? "•" : digits[index]) : ""}
              </span>
            ))}
          </div>
        </div>
        {mask ? (
          <button
            type="button"
            className="code-visibility-btn"
            onClick={() => setIsVisible((current) => !current)}
            aria-label={isVisible ? "Hide secret code" : "Show secret code"}
            aria-pressed={isVisible}
          >
            {isVisible ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        ) : null}
      </div>
    </label>
  );
}

export default CodeInput;
