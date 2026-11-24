import { ArrowRight, Boxes, LayoutGrid, PackagePlus, Receipt, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import PermissionDeniedModal from "../common/PermissionDeniedModal";
import { canViewModule, usePermissions } from "../../context/PermissionsContext";
import { isModuleEnabled, useModuleFlags } from "../../context/ModuleFlagsContext";
import "../../pages/home/HomePage.css";

const productModuleCards = [
  {
    id: "category-hierarchy",
    title: "Manage Categories",
    description: "View and manage products and their categories",
    accentClass: "teal",
    icon: Boxes,
    path: "/products/category-hierarchy",
    moduleId: "products",
  },
  {
    id: "product-list",
    title: "Product List",
    description: "View and manage created products",
    accentClass: "gold",
    icon: LayoutGrid,
    path: "/products/list",
    moduleId: "products",
  },
  {
    id: "app-display",
    title: "App Display",
    description: "Set slider and cards order",
    accentClass: "pink",
    icon: SlidersHorizontal,
    path: "/products/app-display",
    moduleId: "products",
  },
  {
    id: "purchase-details",
    title: "Purchase Details",
    description: "Search member purchases, invoices & payments",
    accentClass: "blue",
    icon: Receipt,
    path: "/products/purchase-details",
    moduleId: "order-history",
  },
  {
    id: "create-product",
    title: "Create Product",
    description: "Open the product creation wizard",
    accentClass: "violet",
    icon: PackagePlus,
    path: "/products/create",
    moduleId: "products",
    badge: "Deactivated",
    isDeactivated: true,
  },
];

function ProductsModuleCards() {
  const navigate = useNavigate();
  const { permissions, loading: permissionsLoading } = usePermissions();
  const { flags, loading: flagsLoading } = useModuleFlags();
  const [deniedCard, setDeniedCard] = useState(null);
  const visibleCards = productModuleCards.filter(
    (card) => !card.isDeactivated && isModuleEnabled(flags, card.moduleId)
  );

  return (
    <div className="module-grid">
      {visibleCards.map((card) => {
        const Icon = card.icon;

        return (
          <button
            key={card.id}
            type="button"
            className={`module-card ${card.accentClass} ${card.isDeactivated ? "is-deactivated" : ""}`}
            onClick={() => {
              if (card.isDeactivated) return;
              if (permissionsLoading || flagsLoading) return;
              if (!isModuleEnabled(flags, card.moduleId)) return;
              if (!canViewModule(permissions, card.moduleId)) {
                setDeniedCard(card);
                return;
              }
              navigate(card.path);
            }}
            disabled={card.isDeactivated}
            aria-disabled={card.isDeactivated || undefined}
          >
            {card.badge ? <span className="module-badge">{card.badge}</span> : null}
            <span className="module-icon-wrap">
              <Icon className="module-icon-svg" />
            </span>
            <span className="module-copy">
              <span className="module-title">{card.title}</span>
              <span className="module-desc">{card.description}</span>
            </span>
            <span className="module-arrow">
              <ArrowRight className="module-arrow-svg" />
            </span>
          </button>
        );
      })}
      <PermissionDeniedModal
        open={Boolean(deniedCard)}
        featureLabel={deniedCard?.title}
        onClose={() => setDeniedCard(null)}
      />
    </div>
  );
}

export default ProductsModuleCards;
