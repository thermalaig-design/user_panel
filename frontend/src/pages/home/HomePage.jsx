import { useEffect, useState } from "react";
import PageShell from "../../components/layout/PageShell";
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
    <PageShell title="Home">
      <section className={`home-shell${cardsAnimateIn ? " modules-animate-in" : ""}`}>
        <div className="home-head">
          <h2>Modules</h2>
          <p>Select a module to manage</p>
        </div>

        <HomeModuleCards />
      </section>
    </PageShell>
  );
}

export default HomePage;
