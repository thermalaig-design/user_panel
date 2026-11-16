import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import SalesEngineCampaignsPanel from "../../components/sales-engine/SalesEngineCampaignsPanel";
import SalesEngineHeader from "../../components/sales-engine/SalesEngineHeader";
import "../../components/sales-engine/SalesEngine.css";

const salesEngineData = {
  campaigns: [],
  categories: [],
  memberRoles: [],
  statuses: [],
};

const PAGE_SIZE = 8;

function SalesEnginePage() {
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState("");
  const [dateRange, setDateRange] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [memberRoleId, setMemberRoleId] = useState("");
  const [status, setStatus] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  const filteredCampaigns = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return salesEngineData.campaigns.filter((campaign) => {
      const matchesSearch = !query || String(campaign.name || "").toLowerCase().includes(query);
      const matchesCategory = !categoryId || String(campaign.categoryId) === String(categoryId);
      const matchesRole = !memberRoleId || String(campaign.memberRoleId) === String(memberRoleId);
      const matchesStatus = !status || String(campaign.status) === String(status);
      return matchesSearch && matchesCategory && matchesRole && matchesStatus;
    });
  }, [categoryId, memberRoleId, searchQuery, status]);

  const totalPages = Math.max(1, Math.ceil(filteredCampaigns.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const visibleCampaigns = filteredCampaigns.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const startCount = filteredCampaigns.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const endCount = Math.min(safePage * PAGE_SIZE, filteredCampaigns.length);
  const hasFilters = Boolean(searchQuery || dateRange || categoryId || memberRoleId || status);

  function clearFilters() {
    setSearchQuery("");
    setDateRange("");
    setCategoryId("");
    setMemberRoleId("");
    setStatus("");
    setCurrentPage(1);
  }

  return (
    <PageShell
      title="Sales Engine"
      hideMobileMenu
      headerContent={({ openMobileSidebar }) => (
        <SalesEngineHeader
          onCreateCampaign={() => navigate("/sales-engine/create")}
          onOpenSidebar={openMobileSidebar}
        />
      )}
    >
      <section className="sales-engine-shell">
        <SalesEngineCampaignsPanel
          campaigns={visibleCampaigns}
          categories={salesEngineData.categories}
          dateRange={dateRange}
          endCount={endCount}
          hasFilters={hasFilters}
          memberRoleId={memberRoleId}
          memberRoles={salesEngineData.memberRoles}
          onCategoryChange={(value) => {
            setCategoryId(value);
            setCurrentPage(1);
          }}
          onClearFilters={clearFilters}
          onCreateCampaign={() => navigate("/sales-engine/create")}
          onDateRangeChange={(value) => {
            setDateRange(value);
            setCurrentPage(1);
          }}
          onMemberRoleChange={(value) => {
            setMemberRoleId(value);
            setCurrentPage(1);
          }}
          onPageChange={setCurrentPage}
          onSearchChange={(value) => {
            setSearchQuery(value);
            setCurrentPage(1);
          }}
          onStatusChange={(value) => {
            setStatus(value);
            setCurrentPage(1);
          }}
          page={safePage}
          pageSize={PAGE_SIZE}
          searchQuery={searchQuery}
          startCount={startCount}
          status={status}
          statuses={salesEngineData.statuses}
          totalCount={filteredCampaigns.length}
          totalPages={totalPages}
          selectedCategoryId={categoryId}
        />
      </section>
    </PageShell>
  );
}

export default SalesEnginePage;
