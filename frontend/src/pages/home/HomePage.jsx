import { useEffect, useState } from "react";
import PageShell from "../../components/layout/PageShell";
import RootTopbar from "../../components/layout/RootTopbar";
import EditingHeader from "../../components/common/EditingHeader";
import HomeModuleCards from "../../components/home/HomeModuleCards";
import "./HomePage.css";

function HomePage() {
  const [cardsAnimateIn, setCardsAnimateIn] = useState(false);

  useEffect(() => {
    setCardsAnimateIn(true);
    const timeout = window.setTimeout(() => setCardsAnimateIn(false), 900);
    return () => window.clearTimeout(timeout);
  }, []);

  return (
    <PageShell
      title="Home"
      headerContent={({ openMobileSidebar }) => <RootTopbar title="Home" openMobileSidebar={openMobileSidebar} />}
    >
      <section className={`home-shell${cardsAnimateIn ? " modules-animate-in" : ""}`}>
        <EditingHeader showBanner={false} />

        <section className="home-banner">
          <div className="home-banner-copy">
            <h3>Manage your app's home screen</h3>
            <p>Update sponsors, gallery albums, the marquee and notifications. Changes show up in the member app right away.</p>
          </div>
          <svg className="home-banner-art" viewBox="0 0 120 110" aria-hidden="true">
            <rect x="30" y="8" width="60" height="94" rx="12" fill="#fff" stroke="#c7d8f5" strokeWidth="3" />
            <rect x="38" y="18" width="44" height="10" rx="4" fill="#6d8fe0" />
            <rect x="38" y="34" width="44" height="5" rx="2.5" fill="#d6e2f8" />
            <rect x="38" y="46" width="20" height="20" rx="5" fill="#8fb0f2" />
            <rect x="62" y="46" width="20" height="20" rx="5" fill="#d6e2f8" />
            <rect x="38" y="72" width="20" height="20" rx="5" fill="#d6e2f8" />
            <rect x="62" y="72" width="20" height="20" rx="5" fill="#8fb0f2" />
            <circle cx="94" cy="20" r="13" fill="#f6b73c" />
            <path d="M94 12 l2.6 5.4 5.9.8 -4.3 4.1 1 5.8 -5.2 -2.8 -5.2 2.8 1 -5.8 -4.3 -4.1 5.9 -.8z" fill="#fff" />
          </svg>
        </section>

        <div className="home-head">
          <h2>What would you like to manage?</h2>
        </div>

        <HomeModuleCards />
      </section>
    </PageShell>
  );
}

export default HomePage;
