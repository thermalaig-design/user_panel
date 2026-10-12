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

        <div className="home-head">
          <h2>What would you like to manage?</h2>
        </div>

        <HomeModuleCards />
      </section>
    </PageShell>
  );
}

export default HomePage;
