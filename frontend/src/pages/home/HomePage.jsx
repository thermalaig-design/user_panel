import PageShell from "../../components/layout/PageShell";
import HomeModuleCards from "../../components/home/HomeModuleCards";
import "./HomePage.css";

function HomePage() {
  return (
    <PageShell title="Home">
      <section className="home-shell">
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
