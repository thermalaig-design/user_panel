import { useState } from "react";
import { AlertCircle, ChevronDown, Plus, Trash2 } from "lucide-react";
import { REQUIRED_MOBILE_IDS } from "./bulkUploadColumns";

// Mobile (<768px) view of the bulk upload editor. It owns no business state: rows,
// field rendering and handlers all come from ProductBulkUploadPage, so it behaves
// exactly like the desktop table - each product is just laid out as a card.

function missingRequiredCount(row) {
  return [row.product_name, row.category_id, row.pricing?.mrp, row.pricing?.gst_pct].filter(
    (value) => !String(value ?? "").trim(),
  ).length;
}

function ProductCard({ row, index, optionalColumns, renderField, renderImageCell, imageError, serverError, rowError, onRemoveRow }) {
  const [open, setOpen] = useState(false);
  const flagged = Boolean(rowError || serverError);
  const imgErr = imageError(row);
  const left = missingRequiredCount(row);
  const byId = (id, extra) => renderField(row, { ...REQUIRED_MOBILE_IDS[id], ...extra });
  // Open "More details" automatically when one of its fields is the invalid one.
  const optionalHasError = optionalColumns.some((col) => rowError?.[col.id]);
  const expanded = open || optionalHasError;

  return (
    <div className={flagged ? "bpu-mcard bad" : "bpu-mcard"} data-row={row.tempId}>
      <div className="bpu-mcard-top">
        <strong className="bpu-mcard-num">Product {index + 1}</strong>
        {left > 0 ? (
          <span className="bpu-mleft">
            {left} field{left === 1 ? "" : "s"} left
          </span>
        ) : null}
        <button type="button" className="bpu-trash" onClick={() => onRemoveRow(row.tempId)} aria-label={`Delete product ${index + 1}`}>
          <Trash2 size={18} aria-hidden="true" />
        </button>
      </div>

      <div className={imgErr ? "bpu-cell bad" : "bpu-cell"} data-invalid={imgErr ? "true" : undefined}>
        {renderImageCell(row)}
        {imgErr ? <small className="bpu-err">{imgErr}</small> : null}
      </div>

      {serverError ? (
        <p className="bpu-mwarn">
          <AlertCircle size={14} aria-hidden="true" /> {serverError}
        </p>
      ) : null}

      <label className="bpu-mfield">
        <span>Product name *</span>
        {byId("product_name", { placeholder: "e.g. Cotton kurta" })}
      </label>
      <div className="bpu-mfield">
        <span>Category *</span>
        {byId("category_id")}
      </div>
      <div className="bpu-mrow">
        <label className="bpu-mfield">
          <span>MRP (Rs) *</span>
          {byId("mrp", { placeholder: "0.00" })}
        </label>
        <div className="bpu-mfield">
          <span>GST *</span>
          {byId("gst_pct")}
        </div>
      </div>

      {optionalColumns.length > 0 ? (
        <>
          <button type="button" className="bpu-more" aria-expanded={expanded} onClick={() => setOpen((value) => !value)}>
            More details
            <ChevronDown size={16} aria-hidden="true" className={expanded ? "flip" : undefined} />
          </button>
          {expanded
            ? optionalColumns.map((col) => (
                <div key={col.id} className="bpu-mfield">
                  <span>{col.label}</span>
                  {renderField(row, col)}
                </div>
              ))
            : null}
        </>
      ) : null}
    </div>
  );
}

function BulkProductUploadMobile({
  rows,
  optionalColumns,
  renderField,
  renderImageCell,
  imageError,
  serverRowErrors,
  errors,
  draftLabel,
  saving,
  addDisabled,
  statusRow,
  applyBar,
  columnsMenu,
  onAddRow,
  onSave,
  onDiscard,
  onRemoveRow,
}) {
  const count = rows.length;
  return (
    <div className="bpu-m">
      <div className="bpu-m-draftrow">
        {draftLabel ? <span className="bpu-draft">{draftLabel}</span> : <span />}
        <button type="button" className="bpu-btn bpu-m-addmore" onClick={onAddRow} disabled={saving || addDisabled}>
          <Plus size={14} aria-hidden="true" />
          Add more
        </button>
      </div>
      {statusRow}
      <div className="bpu-msame">
        {applyBar}
        <div className="bpu-m-extra">
          <span>Extra fields</span>
          <div className="bpu-m-extra-actions">
            {columnsMenu}
          </div>
        </div>
      </div>

      {rows.map((row, index) => (
        <ProductCard
          key={row.tempId}
          row={row}
          index={index}
          optionalColumns={optionalColumns}
          renderField={renderField}
          renderImageCell={renderImageCell}
          imageError={imageError}
          serverError={serverRowErrors[row.tempId]}
          rowError={errors[row.tempId]}
          onRemoveRow={onRemoveRow}
        />
      ))}

      <div className="bpu-mbar">
        <button type="button" className="bpu-btn" onClick={onDiscard} disabled={saving}>
          Discard
        </button>
        <button type="button" className="bpu-btn primary" onClick={onSave} disabled={saving} aria-busy={saving}>
          {saving ? "Saving…" : `Save ${count} product${count === 1 ? "" : "s"}`}
        </button>
      </div>
    </div>
  );
}

export default BulkProductUploadMobile;
