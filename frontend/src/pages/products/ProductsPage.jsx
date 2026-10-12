import { useEffect, useState } from "react";
import PageShell from "../../components/layout/PageShell";
import RootTopbar from "../../components/layout/RootTopbar";
import ProductsModuleCards from "../../components/products/ProductsModuleCards";
import "./ProductsPage.css";

function ProductsPage() {
  const [cardsAnimateIn, setCardsAnimateIn] = useState(false);

  useEffect(() => {
    setCardsAnimateIn(true);
    const timeout = window.setTimeout(() => setCardsAnimateIn(false), 900);
    return () => window.clearTimeout(timeout);
  }, []);

  return (
    <PageShell
      title="Product Management"
      headerContent={({ openMobileSidebar }) => <RootTopbar title="Product Management" openMobileSidebar={openMobileSidebar} />}
    >
      <section className={`products-shell${cardsAnimateIn ? " modules-animate-in" : ""}`}>
        <div className="products-head">
          <h2>Modules</h2>
          <p>Select a product module to manage</p>
        </div>
        <ProductsModuleCards />
      </section>
    </PageShell>
  );
}

export default ProductsPage;
