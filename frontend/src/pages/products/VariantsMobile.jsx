import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Image as ImageIcon, Lock, Plus, Save, Trash2, X } from "lucide-react";
import { applyImageItems, getRowImages, useFileUrls } from "./variantRowImages";
import "./VariantsMobile.css";

const COLLAPSED_CHIPS = 5;

// Mobile (<768px) view of the variants page. It owns no business state: rows,
// handlers, price calculation and GST options all come from ProductVariantsPage,
// so it behaves exactly like the desktop table.

function ChipList({ chips }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? chips : chips.slice(0, COLLAPSED_CHIPS);
  const hidden = chips.length - COLLAPSED_CHIPS;
  return (
    <div className="pvm-chips">
      {shown.map((chip) => (
        <span key={chip.key} className="pvm-chip">
          {chip.label}
        </span>
      ))}
      {hidden > 0 ? (
        <button type="button" className="pvm-more" aria-expanded={expanded} onClick={() => setExpanded((open) => !open)}>
          {expanded ? "View less" : `+${hidden} · View more`}
        </button>
      ) : null}
    </div>
  );
}

function Thumb({ url }) {
  return <span className="pvm-thumb">{url ? <img src={url} alt="" /> : <ImageIcon size={20} aria-hidden="true" />}</span>;
}

function VariantThumb({ row }) {
  const first = getRowImages(row)[0];
  const urls = useFileUrls(first?.kind === "new" ? [first.file] : []);
  return <Thumb url={first?.kind === "new" ? urls[0] : first?.url} />;
}

function EditSheet({ row, index, specColumns, gstOptions, maxImageBytes, calcPayable, formatMoney, themeStyle, onApply, onClose }) {
  const [name, setName] = useState(row.product_name);
  const [code, setCode] = useState(row.product_code);
  const [mrp, setMrp] = useState(row.pricing.mrp);
  const [gst, setGst] = useState(String(row.pricing.gst_pct));
  const [specs, setSpecs] = useState(row.specs || {});
  const [items, setItems] = useState(() => getRowImages(row));
  const [removed, setRemoved] = useState([]);
  const [photoNote, setPhotoNote] = useState("");
  const [codeTouched, setCodeTouched] = useState(false);
  const fileRef = useRef(null);

  const newFiles = useMemo(() => items.filter((item) => item.kind === "new").map((item) => item.file), [items]);
  const newUrls = useFileUrls(newFiles);
  const urlFor = (item) => (item.kind === "new" ? newUrls[newFiles.indexOf(item.file)] : item.url);

  const pay = calcPayable({ mrp, gst, discountPct: row.pricing.discount_pct, transportFee: row.pricing.transport_fee });
  const codeMissing = !code.trim();

  // The sheet owns one history entry, so the system back gesture closes it without
  // leaving the page. Every close path goes through history.back() -> popstate.
  const close = () => window.history.back();
  useEffect(() => {
    window.history.pushState(window.history.state, "");
    const onPop = () => onClose();
    const onKey = (event) => event.key === "Escape" && window.history.back();
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const addPhotos = (event) => {
    const picked = [...(event.target.files || [])];
    event.target.value = "";
    const accepted = [];
    const rejected = [];
    for (const file of picked) {
      if (!file.type.startsWith("image/")) rejected.push(`${file.name}: not an image`);
      else if (file.size > maxImageBytes) rejected.push(`${file.name}: larger than ${Math.round(maxImageBytes / 1024 / 1024)}MB`);
      else accepted.push(file);
    }
    setPhotoNote(rejected.length ? `Skipped ${rejected.join("; ")}.` : "");
    if (accepted.length) {
      setItems((prev) => [
        ...prev,
        ...accepted.map((file) => ({ kind: "new", uid: `n-${Date.now()}-${Math.random().toString(36).slice(2)}`, file })),
      ]);
    }
  };
  const makeCover = (uid) =>
    setItems((prev) => {
      const picked = prev.find((item) => item.uid === uid);
      return prev[0]?.uid === uid ? prev : [picked, ...prev.filter((item) => item.uid !== uid)];
    });
  const removePhoto = (item) => {
    setItems((prev) => prev.filter((entry) => entry.uid !== item.uid));
    if (item.kind === "existing") setRemoved((prev) => [...prev, item.ref.id]);
  };

  const handleDone = () => {
    const imagesChanged =
      removed.length > 0 ||
      items.map((item) => item.uid).join("|") !== getRowImages(row).map((item) => item.uid).join("|");
    const fieldsChanged =
      name !== row.product_name ||
      code !== row.product_code ||
      mrp !== row.pricing.mrp ||
      gst !== String(row.pricing.gst_pct) ||
      specColumns.some((col) => (specs[col.id] ?? "") !== (row.specs?.[col.id] ?? ""));
    if (fieldsChanged || imagesChanged) {
      onApply(row.key, {
        product_name: name,
        product_code: code,
        specs,
        pricing: { ...row.pricing, mrp, gst_pct: gst },
        ...(imagesChanged ? applyImageItems(row, items, removed) : {}),
      });
    }
    close();
  };

  return createPortal(
    <div className="pvm-overlay" style={themeStyle} role="presentation" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div className="pvm-sheet" role="dialog" aria-modal="true" aria-labelledby="pvm-sheet-title">
        <span className="pvm-handle" aria-hidden="true" />
        <div className="pvm-sheet-head">
          <div>
            <h3 id="pvm-sheet-title">Edit variant {index + 1}</h3>
            <p>Starts with the base product's details</p>
          </div>
          <button type="button" className="pvm-icon-btn" onClick={close} aria-label="Close">
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="pvm-sheet-body">
          <div className="pvm-field">
            <div className="pvm-label-row">
              <span className="pvm-label">Photos</span>
              <span className="pvm-hint">{items.length} added</span>
            </div>
            <div className="pvm-photos">
              {items.map((item, position) => (
                <div key={item.uid} className="pvm-photo">
                  <button type="button" className="pvm-photo-img" onClick={() => makeCover(item.uid)} aria-label={position === 0 ? "Cover photo" : "Make cover photo"}>
                    <img src={urlFor(item)} alt="" />
                    {position === 0 ? <span className="pvm-cover">Cover</span> : null}
                  </button>
                  <button type="button" className="pvm-photo-x" onClick={() => removePhoto(item)} aria-label="Remove photo">
                    <span aria-hidden="true">
                      <X size={12} />
                    </span>
                  </button>
                </div>
              ))}
              <button type="button" className="pvm-photo-add" onClick={() => fileRef.current?.click()}>
                <Plus size={20} aria-hidden="true" />
                Add photos
              </button>
            </div>
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={addPhotos} />
            {photoNote ? <p className="pvm-hint">{photoNote}</p> : <p className="pvm-hint">Tap a photo to make it the cover.</p>}
          </div>

          <label className="pvm-field">
            <span className="pvm-label">Variant name</span>
            <input className="pvm-input" value={name} onChange={(event) => setName(event.target.value)} />
          </label>

          <label className="pvm-field">
            <span className="pvm-label">Price (MRP)</span>
            <span className="pvm-prefixed">
              <span aria-hidden="true">Rs</span>
              <input className="pvm-input" type="number" min="0" inputMode="decimal" value={mrp} onChange={(event) => setMrp(event.target.value)} />
            </span>
          </label>

          <div className="pvm-field" role="group" aria-label="GST rate">
            <span className="pvm-label">GST</span>
            <div className="pvm-gst">
              {gstOptions.map((option) => (
                <button key={option.value} type="button" className={gst === option.value ? "pvm-gst-btn on" : "pvm-gst-btn"} aria-pressed={gst === option.value} onClick={() => setGst(option.value)}>
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pvm-pay">
            <span>Customer pays</span>
            <strong>Rs {formatMoney(pay.total)}</strong>
            <small>incl. Rs {formatMoney(pay.gstAmt)} GST</small>
          </div>

          <label className="pvm-field">
            <span className="pvm-label">Product code *</span>
            <input
              className={codeMissing && codeTouched ? "pvm-input warn" : "pvm-input"}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              onBlur={() => setCodeTouched(true)}
              aria-invalid={codeMissing && codeTouched}
            />
            {codeMissing ? <span className="pvm-helper">Each variant needs its own code</span> : null}
          </label>

          {specColumns.length > 0 ? (
            <>
              <p className="pvm-section">From product specifications</p>
              {specColumns.map((col) => (
                <label key={col.id} className="pvm-field">
                  <span className="pvm-label">{col.label}</span>
                  <input className="pvm-input" value={specs[col.id] ?? ""} onChange={(event) => setSpecs((prev) => ({ ...prev, [col.id]: event.target.value }))} />
                </label>
              ))}
            </>
          ) : null}
        </div>

        <div className="pvm-sheet-foot">
          <button type="button" className="pvm-btn secondary" onClick={close}>
            Cancel
          </button>
          <button type="button" className="pvm-btn primary" onClick={handleDone}>
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function VariantsMobile({
  product,
  rows,
  specColumns,
  pricing,
  basePay,
  baseCoverUrl,
  draftLabel,
  dirtyCount,
  saving,
  saveError,
  rowErrors,
  gstOptions,
  maxImageBytes,
  calcPayable,
  formatMoney,
  themeStyle,
  onAddRow,
  onRemoveRow,
  onUpdateRow,
  onSave,
  onCancel,
}) {
  const [editKey, setEditKey] = useState(null);
  const editRow = rows.find((row) => row.key === editKey) || null;

  const baseChips = [
    ...(product.code ? [{ key: "code", label: `Code: ${product.code}` }] : []),
    ...specColumns.filter((col) => col.value).map((col) => ({ key: col.id, label: `${col.label}: ${col.value}` })),
  ];

  return (
    <div className="pvm" style={themeStyle}>
      <div className="pvm-section-head">
        <h3>Variants</h3>
        <span className="pvm-draft">{draftLabel}</span>
      </div>

      <div className="pvm-card">
        <div className="pvm-card-top">
          <Thumb url={baseCoverUrl} />
          <div className="pvm-card-title">
            <strong>{product.product_name}</strong>
            <span className="pvm-tag">Base product · fixed</span>
          </div>
          <Lock size={18} className="pvm-lock" aria-label="Fixed" />
        </div>
        <div className="pvm-stats">
          <div className="pvm-stat pays">
            <span>Pays</span>
            <strong>Rs {formatMoney(basePay.total)}</strong>
          </div>
          <div className="pvm-stat">
            <span>MRP</span>
            <strong>Rs {formatMoney(basePay.mrp)}</strong>
          </div>
          <div className="pvm-stat">
            <span>GST</span>
            <strong>{pricing.gst_pct != null && pricing.gst_pct !== "" ? `${pricing.gst_pct}%` : "-"}</strong>
          </div>
        </div>
        {baseChips.length > 0 ? <ChipList chips={baseChips} /> : null}
      </div>

      {rows.map((row, index) => {
        const pay = calcPayable({
          mrp: row.pricing.mrp,
          gst: row.pricing.gst_pct,
          discountPct: row.pricing.discount_pct,
          transportFee: row.pricing.transport_fee,
        });
        const chips = specColumns
          .filter((col) => String(row.specs?.[col.id] ?? "").trim())
          .map((col) => ({ key: col.id, label: `${col.label}: ${row.specs[col.id]}` }));
        const rowError = rowErrors[row.variant_id || row.tempId];
        return (
          <div key={row.key} className={row.dirty ? "pvm-card unsaved" : "pvm-card"}>
            <div className="pvm-card-top">
              <VariantThumb row={row} />
              <div className="pvm-card-title">
                <strong>{row.product_name || "Untitled variant"}</strong>
                <span className="pvm-tag">
                  Variant {index + 1}
                  {row.dirty ? " · Unsaved" : ""}
                </span>
              </div>
              {row.variant_id ? null : (
                <button type="button" className="pvm-icon-btn danger" onClick={() => onRemoveRow(row.key)} aria-label={`Delete variant ${index + 1}`}>
                  <Trash2 size={18} aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="pvm-price">
              <span>Customer pays</span>
              <strong>Rs {formatMoney(pay.total)}</strong>
              <small>
                MRP Rs {formatMoney(pay.mrp)} · GST {row.pricing.gst_pct}% (+Rs {formatMoney(pay.gstAmt)})
              </small>
            </div>
            {chips.length > 0 ? <ChipList chips={chips} /> : null}
            {!row.product_code.trim() ? <p className="pvm-warning">Product code is missing</p> : null}
            {rowError ? <p className="pvm-warning">{rowError}</p> : null}
            <button type="button" className="pvm-btn secondary full" onClick={() => setEditKey(row.key)}>
              Edit details
            </button>
          </div>
        );
      })}

      <button type="button" className="pvm-add" onClick={onAddRow}>
        <Plus size={18} aria-hidden="true" />
        Add variant
      </button>

      {saveError ? <div className="products-error">{saveError}</div> : null}

      <div className="pvm-bar">
        <div className="pvm-bar-copy">
          <strong>{dirtyCount === 0 ? "No unsaved variants" : `${dirtyCount} unsaved variant${dirtyCount === 1 ? "" : "s"}`}</strong>
          <span>Draft is kept on this device</span>
        </div>
        <button type="button" className="pvm-btn" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button type="button" className="pvm-btn primary" onClick={onSave} disabled={saving} aria-busy={saving}>
          <Save size={16} aria-hidden="true" />
          {saving ? "Saving…" : "Save"}
        </button>
      </div>

      {editRow ? (
        <EditSheet
          key={editRow.key}
          row={editRow}
          index={rows.indexOf(editRow)}
          specColumns={specColumns}
          gstOptions={gstOptions}
          maxImageBytes={maxImageBytes}
          calcPayable={calcPayable}
          formatMoney={formatMoney}
          themeStyle={themeStyle}
          onApply={onUpdateRow}
          onClose={() => setEditKey(null)}
        />
      ) : null}
    </div>
  );
}

export default VariantsMobile;
