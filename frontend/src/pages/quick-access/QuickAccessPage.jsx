import PageShell from "../../components/layout/PageShell";
import QuickAccessModuleCards from "../../components/quick-access/QuickAccessModuleCards";
import "./QuickAccessPage.css";

function QuickAccessPage() {
  return (
    <PageShell
      title="Quick Actions"
      headerContent={
        <div className="quick-actions-page-header">
          <h1>Quick Actions</h1>
        </div>
      }
    >
      <section className="quick-actions-shell">
        <div className="quick-actions-head">
          <h2>Modules</h2>
          <p>Select a module to manage</p>
        </div>
        <QuickAccessModuleCards />
      </section>
    </PageShell>
  );
}

export default QuickAccessPage;
