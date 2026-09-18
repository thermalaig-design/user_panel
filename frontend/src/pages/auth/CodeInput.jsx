import { forwardRef, useImperativeHandle, useRef, useState } from "react";

const CODE_LENGTH = 6;

function toBoxes(value) {
  const digits = String(value || "").replace(/\D/g, "").slice(0, CODE_LENGTH).split("");
  const boxes = Array(CODE_LENGTH).fill("");
  digits.forEach((digit, index) => {
    boxes[index] = digit;
  });
  return boxes;
}

const CodeInput = forwardRef(function CodeInput({ id, value, onChange, label = "CODE", disabled = false }, ref) {
  const [boxes, setBoxes] = useState(() => toBoxes(value));
  const inputRefs = useRef([]);

  useImperativeHandle(ref, () => ({
    focus: () => inputRefs.current[0]?.focus()
  }));

  const commit = (nextBoxes) => {
    setBoxes(nextBoxes);
    onChange(nextBoxes.join(""));
  };

  const fillFrom = (startIndex, digits) => {
    const next = [...boxes];
    let index = startIndex;
    for (const digit of digits) {
      if (index > CODE_LENGTH - 1) break;
      next[index] = digit;
      index += 1;
    }
    commit(next);
    inputRefs.current[Math.min(index, CODE_LENGTH - 1)]?.focus();
  };

  const handleChange = (index, event) => {
    const raw = event.target.value.replace(/\D/g, "");

    if (!raw) {
      const next = [...boxes];
      next[index] = "";
      commit(next);
      return;
    }

    if (raw.length > 1) {
      fillFrom(index, raw.split(""));
      return;
    }

    const next = [...boxes];
    next[index] = raw;
    commit(next);
    if (index < CODE_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index, event) => {
    if (event.key === "Backspace") {
      event.preventDefault();
      const next = [...boxes];
      if (next[index]) {
        next[index] = "";
        commit(next);
        return;
      }
      if (index > 0) {
        next[index - 1] = "";
        commit(next);
        inputRefs.current[index - 1]?.focus();
      }
      return;
    }

    if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      inputRefs.current[index - 1]?.focus();
      return;
    }

    if (event.key === "ArrowRight" && index < CODE_LENGTH - 1) {
      event.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (index, event) => {
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "");
    if (!pasted) return;
    event.preventDefault();
    fillFrom(index, pasted.slice(0, CODE_LENGTH - index).split(""));
  };

  return (
    <label className="code-input-field" htmlFor={id}>
      <span>{label}</span>
      <div className="code-input-row">
        <div className="code-boxes">
          {boxes.map((digit, index) => (
            <input
              key={index}
              ref={(el) => {
                inputRefs.current[index] = el;
              }}
              id={index === 0 ? id : undefined}
              type="text"
              inputMode="numeric"
              autoComplete={index === 0 ? "one-time-code" : "off"}
              maxLength={CODE_LENGTH}
              value={digit}
              onChange={(event) => handleChange(index, event)}
              onKeyDown={(event) => handleKeyDown(index, event)}
              onPaste={(event) => handlePaste(index, event)}
              onFocus={(event) => event.target.select()}
              disabled={disabled}
              aria-label={`${label} digit ${index + 1}`}
            />
          ))}
        </div>
      </div>
    </label>
  );
});

export default CodeInput;
