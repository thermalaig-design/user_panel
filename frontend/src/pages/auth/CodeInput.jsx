import { forwardRef } from "react";

const CodeInput = forwardRef(function CodeInput({ id, value, onChange, label = "CODE", disabled = false }, ref) {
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
            ref={ref}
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
                {digits[index] || ""}
              </span>
            ))}
          </div>
        </div>
      </div>
    </label>
  );
});

export default CodeInput;
