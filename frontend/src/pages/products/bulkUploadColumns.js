// Mandatory bulk-upload columns. Their ids double as keys of a row's error map,
// and they can't be removed from the editor.
export const REQUIRED_COLUMNS = [
  { id: "product_name", label: "Product Name", kind: "text", required: true },
  { id: "category_id", label: "Category", kind: "category", required: true },
  { id: "mrp", label: "MRP", kind: "number", required: true },
  { id: "gst_pct", label: "GST", kind: "gst", required: true },
];

export const REQUIRED_MOBILE_IDS = Object.fromEntries(REQUIRED_COLUMNS.map((col) => [col.id, col]));
