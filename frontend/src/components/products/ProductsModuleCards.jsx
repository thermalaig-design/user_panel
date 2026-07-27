import { ArrowRight, Boxes, LayoutGrid, PackagePlus, Receipt, SlidersHorizontal } from "lucide-react";
import { useNavigate } from "react-router-dom";
import "./ProductsModuleCards.css";

const productModuleCards = [
  {
    id: "category-hierarchy",
    title: "Manage Products",
    description: "View and manage products and their categories",
    accentClass: "teal",
    icon: Boxes,
    path: "/products/category-hierarchy",
  },
  {
    id: "product-list",
    title: "Product List",
    description: "View and manage created products",
    accentClass: "gold",
    icon: LayoutGrid,
    path: "/products/list",
  },
  {
    id: "app-display",
    title: "App Display",
    description: "Set slider and cards order",
    accentClass: "pink",
    icon: SlidersHorizontal,
    path: "/products/app-display",
  },
  {
    id: "purchase-details",
    title: "Purchase Details",
    description: "Search member purchases, invoices & payments",
    accentClass: "blue",
    icon: Receipt,
    path: "/products/purchase-details",
  },
  {
    id: "create-product",
    title: "Create Product",
    description: "Open the product creation wizard",
    accentClass: "violet",
    icon: PackagePlus,
    path: "/products/create",
    badge: "Deactivated",
    isDeactivated: true,
  },
];

function ProductsModuleCards() {
  const navigate = useNavigate();

  return (
    <div className="products-modules-grid">
      {productModuleCards.map((card) => {
        const Icon = card.icon;

        return (
          <button
            key={card.id}
            type="button"
            className={`products-module-card ${card.accentClass} ${card.isDeactivated ? "is-deactivated" : ""}`}
            onClick={() => {
              if (card.isDeactivated) return;
              navigate(card.path);
            }}
            disabled={card.isDeactivated}
            aria-disabled={card.isDeactivated || undefined}
          >
            {card.badge ? <span className="products-module-badge">{card.badge}</span> : null}
            <span className="products-module-icon-wrap">
              <Icon className="products-module-icon" />
            </span>
            <span className="products-module-copy">
              <span className="products-module-title">{card.title}</span>
              <span className="products-module-desc">{card.description}</span>
            </span>
            <span className="products-module-arrow">
              <ArrowRight className="products-module-arrow-icon" />
            </span>
          </button>
        );
      })}
    </div>
  );
}

export default ProductsModuleCards;
