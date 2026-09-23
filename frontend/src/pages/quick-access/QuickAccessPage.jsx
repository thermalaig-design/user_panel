import { useEffect, useState } from "react";
import PageShell from "../../components/layout/PageShell";
import QuickAccessModuleCards from "../../components/quick-access/QuickAccessModuleCards";
import "./QuickAccessPage.css";

function QuickAccessPage() {
  const [cardsAnimateIn, setCardsAnimateIn] = useState(false);

  useEffect(() => {
    setCardsAnimateIn(true);
    const timeout = window.setTimeout(() => setCardsAnimateIn(false), 900);
    return () => window.clearTimeout(timeout);
  }, []);

  return (
    <PageShell title="Quick Actions">
      <section className={`quick-actions-shell${cardsAnimateIn ? " modules-animate-in" : ""}`}>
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
