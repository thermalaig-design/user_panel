import PageShell from "../../components/layout/PageShell";
import ProductsModuleCards from "../../components/products/ProductsModuleCards";
import "./ProductsPage.css";

function ProductsPage() {
  return (
    <PageShell
      title="Products"
      headerContent={
        <div className="products-page-header">
          <h1>Product Management</h1>
        </div>
      }
    >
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
