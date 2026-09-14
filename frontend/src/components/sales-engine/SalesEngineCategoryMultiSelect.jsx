import { ChevronDown, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

function SalesEngineCategoryMultiSelect({
  categories,
  disabled,
  onChange,
  onClear,
  onSelectAll,
  selectedCategoryIds,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const fieldRef = useRef(null);
  const selectedIds = useMemo(() => new Set(selectedCategoryIds.map(String)), [selectedCategoryIds]);
  const selectedCategories = useMemo(
    () => categories.filter((category) => selectedIds.has(String(category.id))),
    [categories, selectedIds],
  );
  const filteredCategories = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return categories;
    return categories.filter((category) =>
      [category.label, category.name].some((value) => String(value || "").toLowerCase().includes(needle)),
    );
  }, [categories, query]);

  useEffect(() => {
    function handlePointerDown(event) {
      if (!fieldRef.current?.contains(event.target)) setOpen(false);
    }

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  function handleToggle(categoryId) {
    const id = String(categoryId);
    const nextIds = selectedIds.has(id)
      ? selectedCategoryIds.filter((item) => String(item) !== id)
      : [...selectedCategoryIds, id];
    onChange(nextIds);
  }

  function handleFieldKeyDown(event) {
    if (disabled) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setOpen((value) => !value);
    }
  }

  return (
    <div className="sales-engine-create-field sales-engine-category-field" ref={fieldRef}>
      <span>Product Categories <strong>*</strong></span>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        className="sales-engine-category-multiselect"
        onClick={() => !disabled && setOpen((value) => !value)}
        onKeyDown={handleFieldKeyDown}
        aria-disabled={disabled}
        aria-expanded={open}
      >
        <span className="sales-engine-category-chips">
          {disabled ? (
            <span className="sales-engine-category-placeholder">Loading categories...</span>
          ) : selectedCategories.length === 0 ? (
            <span className="sales-engine-category-placeholder">All active products</span>
          ) : (
            selectedCategories.slice(0, 3).map((category) => (
              <span className="sales-engine-category-chip" key={category.id}>
                <span className="sales-engine-category-chip-label">{category.label || category.name}</span>
                <span
                  role="button"
                  tabIndex={0}
                  aria-label={`Remove ${category.label || category.name}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    handleToggle(category.id);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      event.stopPropagation();
                      handleToggle(category.id);
                    }
                  }}
                >
                  <X size={13} />
                </span>
              </span>
            ))
          )}
          {selectedCategories.length > 3 ? (
            <span className="sales-engine-category-chip is-count">+{selectedCategories.length - 3}</span>
          ) : null}
        </span>
        <ChevronDown size={18} />
      </div>

      {open ? (
        <div className="sales-engine-category-menu">
          <label className="sales-engine-category-search">
            <Search size={16} />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search categories..."
              autoFocus
            />
          </label>

          <div className="sales-engine-category-menu-actions">
            <button type="button" onClick={onSelectAll} disabled={categories.length === 0}>
              Select All
            </button>
            <button type="button" onClick={onClear} disabled={selectedCategoryIds.length === 0}>
              Clear
            </button>
          </div>

          <div className="sales-engine-category-options">
            {filteredCategories.length > 0 ? (
              filteredCategories.map((category) => {
                const checked = selectedIds.has(String(category.id));
                return (
                  <label className="sales-engine-category-option" key={category.id}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggle(category.id)}
                    />
                    <span>
                      <strong>{category.label || category.name}</strong>
                      <small>{category.productCount || 0} active products</small>
                    </span>
                  </label>
                );
              })
            ) : (
              <div className="sales-engine-category-empty">No categories found.</div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default SalesEngineCategoryMultiSelect;
