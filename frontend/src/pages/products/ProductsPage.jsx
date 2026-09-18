import PageShell from "../../components/layout/PageShell";
import ProductsModuleCards from "../../components/products/ProductsModuleCards";
import "./ProductsPage.css";

function ProductsPage() {
  return (
    <PageShell title="Product Management">
      <section className="products-shell">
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
