import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import "./FilterSelect.css";

// Custom dropdown that replaces a native <select> for filter bars.
// options: [{ value, label }]; searchable adds a filter box for long lists.
export default function FilterSelect({ id, value, options, onChange, ariaLabel, searchable = false, className = "", icon = null, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef(null);
  const listRef = useRef(null);

  const needle = query.trim().toLowerCase();
  const visible = useMemo(
    () => (needle ? options.filter((option) => option.label.toLowerCase().includes(needle)) : options),
    [options, needle],
  );
  const selected = options.find((option) => String(option.value) === String(value)) || options[0];

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  const openMenu = () => {
    setQuery("");
    setActiveIndex(Math.max(0, options.findIndex((option) => option === selected)));
    setOpen(true);
  };
  const choose = (option) => {
    setOpen(false);
    onChange(option.value);
  };
  const onKeyDown = (event) => {
    if (event.key === "Escape") {
      setOpen(false);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) openMenu();
      else setActiveIndex((i) => Math.min(visible.length - 1, i + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      if (visible[activeIndex]) choose(visible[activeIndex]);
    }
  };

  return (
    <div className={`fsel ${className}`} ref={rootRef} onKeyDown={onKeyDown}>
      <button
        id={id}
        type="button"
        className={`fsel-trigger ${open ? "open" : ""}`}
        onClick={() => (open ? setOpen(false) : openMenu())}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
      >
        {icon}
        <span className="fsel-value">{selected?.label}</span>
        <ChevronDown size={16} aria-hidden="true" className="fsel-chevron" />
      </button>
      {open ? (
        <div className="fsel-menu">
          {searchable ? (
            <input
              className="fsel-search"
              autoFocus
              placeholder="Search…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
            />
          ) : null}
          <div className="fsel-list" role="listbox" ref={listRef}>
            {visible.length === 0 ? <div className="fsel-empty">No matches</div> : null}
            {visible.map((option, index) => {
              const isSelected = String(option.value) === String(selected?.value);
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-active={index === activeIndex}
                  className={`fsel-option ${isSelected ? "selected" : ""} ${index === activeIndex ? "active" : ""} ${option.className || ""}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => choose(option)}
                >
                  <span>{option.label}</span>
                  {isSelected ? <Check size={15} aria-hidden="true" /> : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
