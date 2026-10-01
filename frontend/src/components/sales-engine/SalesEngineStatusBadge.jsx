function formatStatusLabel(value) {
  return String(value || "")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase())
    .trim();
}

function SalesEngineStatusBadge({ status }) {
  if (!status) return <span className="sales-engine-status is-neutral">-</span>;

  return (
    <span className={`sales-engine-status is-${String(status).toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
      <span aria-hidden="true" />
      {formatStatusLabel(status)}
    </span>
  );
}

export default SalesEngineStatusBadge;
