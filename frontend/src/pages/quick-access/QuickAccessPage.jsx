import { useEffect, useState } from "react";
import EditingHeader from "../../components/common/EditingHeader";
import PageShell from "../../components/layout/PageShell";
import RootTopbar from "../../components/layout/RootTopbar";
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
    <PageShell
      title="Post Updates"
      headerContent={({ openMobileSidebar }) => <RootTopbar title="Post Updates" openMobileSidebar={openMobileSidebar} />}
    >
      <section className={`quick-actions-shell${cardsAnimateIn ? " modules-animate-in" : ""}`}>
        <EditingHeader showBanner={false} />

        <section className="quick-post-banner">
          <div className="quick-post-banner-copy">
            <h3>Share news with your members</h3>
            <p>Post a notice, event, facility update or achievement. It shows up in the member app right away.</p>
          </div>
          <svg className="quick-post-banner-art" viewBox="0 0 120 110" aria-hidden="true">
            <rect x="26" y="14" width="68" height="86" rx="10" fill="#fff" stroke="#c7d8f5" strokeWidth="3" />
            <rect x="36" y="26" width="30" height="6" rx="3" fill="#6d8fe0" />
            <rect x="36" y="40" width="48" height="5" rx="2.5" fill="#d6e2f8" />
            <rect x="36" y="51" width="48" height="5" rx="2.5" fill="#d6e2f8" />
            <rect x="36" y="62" width="36" height="5" rx="2.5" fill="#d6e2f8" />
            <rect x="36" y="76" width="48" height="12" rx="4" fill="#8fb0f2" />
            <circle cx="94" cy="20" r="13" fill="#f6b73c" />
            <path d="M94 12 l2.6 5.4 5.9.8 -4.3 4.1 1 5.8 -5.2 -2.8 -5.2 2.8 1 -5.8 -4.3 -4.1 5.9 -.8z" fill="#fff" />
          </svg>
        </section>

        <h3 className="quick-post-title">What would you like to post?</h3>
        <QuickAccessModuleCards />
      </section>
    </PageShell>
  );
}

export default QuickAccessPage;
