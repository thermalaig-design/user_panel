import { ChevronLeft, ChevronRight } from "lucide-react";

const VISIBLE_PAGE_BUTTONS = [1, 2, 3, 4, 5];

function SalesEnginePagination({ endCount, onPageChange, page, startCount, totalCount, totalPages }) {
  return (
    <div className="sales-engine-table-footer">
      <span>
        Showing {startCount} to {endCount} of {totalCount} campaigns
      </span>
      <div className="sales-engine-pagination" aria-label="Campaign pages">
        <button
          type="button"
          aria-label="Previous page"
          disabled={page === 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
        >
          <ChevronLeft size={17} />
        </button>
        {VISIBLE_PAGE_BUTTONS.map((pageNumber) => (
          <button
            key={pageNumber}
            type="button"
            className={page === pageNumber ? "is-active" : ""}
            disabled={pageNumber > totalPages}
            onClick={() => onPageChange(pageNumber)}
          >
            {pageNumber}
          </button>
        ))}
        <button
          type="button"
          aria-label="Next page"
          disabled={page === totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
        >
          <ChevronRight size={17} />
        </button>
      </div>
    </div>
  );
}

export default SalesEnginePagination;
