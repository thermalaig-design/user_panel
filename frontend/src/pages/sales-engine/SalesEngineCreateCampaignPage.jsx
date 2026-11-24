import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import SalesEngineCreateHeader from "../../components/sales-engine/SalesEngineCreateHeader";
import SalesEngineCreateStepper from "../../components/sales-engine/SalesEngineCreateStepper";
import SalesEngineMemberDetailsModal from "../../components/sales-engine/SalesEngineMemberDetailsModal";
import SalesEngineMemberStep from "../../components/sales-engine/SalesEngineMemberStep";
import SalesEngineProductDetailsModal from "../../components/sales-engine/SalesEngineProductDetailsModal";
import SalesEngineProductStep from "../../components/sales-engine/SalesEngineProductStep";
import SalesEngineReviewStep from "../../components/sales-engine/SalesEngineReviewStep";
import { api } from "../../lib/apiClient";
import { fetchMembersFullDetailsByTrustId } from "../../services/membersService";
import "../../components/sales-engine/SalesEngine.css";

function readSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function getTrustId(trust) {
  if (!trust) return "";
  return String(trust.id ?? trust.trust_id ?? trust.trustId ?? "").trim();
}

function getCategoryName(category) {
  return String(category?.name ?? category?.category_name ?? category?.title ?? "").trim();
}

function getCategoryParentId(category) {
  return (
    category?.parent_id ??
    category?.parentId ??
    category?.parent_id_fk ??
    category?.parent?.id ??
    category?.parent_category_id ??
    category?.category_parent_id ??
    null
  );
}

function buildCategoryPathMap(categories) {
  const pathById = new Map();
  const categoryById = new Map(categories.map((category) => [String(category.id), category]));

  const buildPath = (categoryId, visited = new Set()) => {
    const id = String(categoryId);
    if (pathById.has(id)) return pathById.get(id);

    const category = categoryById.get(id);
    if (!category) return "";

    const name = getCategoryName(category);
    if (visited.has(id)) return name;

    visited.add(id);
    const parentId = getCategoryParentId(category);
    const parentPath = parentId != null ? buildPath(parentId, visited) : "";
    const path = parentPath ? `${parentPath} > ${name}` : name;
    pathById.set(id, path);
    return path;
  };

  categories.forEach((category) => buildPath(category.id));
  return pathById;
}

function getActiveProductImage(product) {
  const images = Array.isArray(product?.images)
    ? product.images
    : Array.isArray(product?.product_images)
      ? product.product_images
      : [];

  const activeImages = images
    .filter((image) => image?.status !== "inactive")
    .sort(
      (left, right) =>
        Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0) ||
        String(left.id ?? "").localeCompare(String(right.id ?? "")),
    );

  return activeImages[0]?.image_url ?? activeImages[0]?.imageUrl ?? null;
}

function isActiveProduct(product) {
  return String(product?.status || "").trim().toLowerCase() === "active";
}

function normalizeCampaignCreateCatalog(payload) {
  const rawCategories = payload?.categories || [];
  const categoryPathById = buildCategoryPathMap(rawCategories);
  const categories = rawCategories.map((category) => ({
    id: category.id,
    name: getCategoryName(category),
    label:
      category.category_path ??
      category.categoryPath ??
      category.breadcrumb ??
      categoryPathById.get(String(category.id)) ??
      getCategoryName(category),
    parentId: getCategoryParentId(category),
    productCount: (category.products || []).filter(isActiveProduct).length,
  }));

  const products = rawCategories.flatMap((category) => {
    const categoryName =
      category.category_path ??
      category.categoryPath ??
      category.breadcrumb ??
      categoryPathById.get(String(category.id)) ??
      getCategoryName(category);
    return (category.products || []).filter(isActiveProduct).map((product) => ({
      id: product.id,
      name: product.product_name ?? product.name ?? "",
      code: product.product_code ?? product.productCode ?? product.code ?? "",
      description: product.description ?? product.short_description ?? "",
      aliasName: product.alias_name ?? product.aliasName ?? "",
      categoryId: category.id,
      categoryName,
      productType: product.product_type ?? product.productType ?? "",
      attributes: product.attributes ?? {},
      status: product.status ?? "",
      imageUrl: getActiveProductImage(product),
      images: Array.isArray(product.images)
        ? product.images
        : Array.isArray(product.product_images)
          ? product.product_images
          : [],
      prices: Array.isArray(product.prices) ? product.prices : [],
      rawProduct: product,
    }));
  });

  return { categories, products };
}

function getMemberId(member) {
  return String(member?.reg_id || member?.member_id || member?.id || "").trim();
}

function normalizeCampaignMembers(payload) {
  return (payload?.items || [])
    .map((member) => ({
      id: getMemberId(member),
      name: member.name || "",
      role: String(member.member_role || member.role || "").trim(),
      mobile: member.mobile || member.whatsapp || "",
      membershipNo: member.membership_no || member.membership_number || "",
      company: member.company_name || "",
      email: member.email || "",
      gender: member.gender || "",
      bloodGroup: member.blood_group || "",
      maritalStatus: member.marital_status || "",
      homeAddress: member.home_address || "",
      officeAddress: member.office_address || "",
      residentLandline: member.resident_landline || "",
      officeLandline: member.office_landline || "",
      nationality: member.nationality || "",
      aadhaarId: member.aadhaar_id || "",
      whatsapp: member.whatsapp || "",
      instagram: member.instagram || "",
      linkedin: member.linkedin || "",
      facebook: member.facebook || "",
      twitter: member.twitter || "",
      emergencyName: member.emergency_name || "",
      emergencyNumber: member.emergency_number || "",
      spouseName: member.spouse_name || "",
      spouseContact: member.spouse_contact || "",
      childrenCount: member.no_of_children ?? "",
      profilePhotoUrl: member.profile_photo_url || "",
      memberType: member.member_type || "",
      joinedDate: member.joined_date || "",
      dob: member.dob || member.date_of_birth || "",
      isActive: member.is_active !== false,
      rawMember: member,
    }))
    .filter((member) => member.id && member.isActive);
}

function buildRoleOptions(members) {
  const counts = new Map();
  members.forEach((member) => {
    const role = String(member.role || "").trim();
    if (!role) return;
    counts.set(role, (counts.get(role) || 0) + 1);
  });

  return [...counts.entries()]
    .map(([role, count]) => ({ id: role, name: role, memberCount: count }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

function useDebouncedValue(value, delayMs = 200) {
  const [debouncedValue, setDebouncedValue] = useState(value);

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedValue(value), delayMs);
    return () => window.clearTimeout(timeout);
  }, [delayMs, value]);

  return debouncedValue;
}

function SalesEngineCreateCampaignPage() {
  const navigate = useNavigate();
  const [selectedTrust, setSelectedTrust] = useState(() => readSelectedTrust());
  const trustId = useMemo(() => getTrustId(selectedTrust), [selectedTrust]);
  const [campaignCreateData, setCampaignCreateData] = useState({ categories: [], products: [] });
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [members, setMembers] = useState([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState("");
  const [membersLoadRequested, setMembersLoadRequested] = useState(false);
  const [membersLoadedTrustId, setMembersLoadedTrustId] = useState("");
  const [currentStep, setCurrentStep] = useState(1);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState([]);
  const [productSearch, setProductSearch] = useState("");
  const [selectedProductIds, setSelectedProductIds] = useState([]);
  const [previewProduct, setPreviewProduct] = useState(null);
  const [selectedRoleIds, setSelectedRoleIds] = useState([]);
  const [memberSearch, setMemberSearch] = useState("");
  const [selectedMemberIds, setSelectedMemberIds] = useState([]);
  const [previewMember, setPreviewMember] = useState(null);
  const debouncedProductSearch = useDebouncedValue(productSearch);
  const debouncedMemberSearch = useDebouncedValue(memberSearch);
  const shouldPrepareMembers = currentStep >= 2 || membersLoadRequested;

  useEffect(() => {
    const syncTrust = () => setSelectedTrust(readSelectedTrust());
    syncTrust();
    window.addEventListener("storage", syncTrust);
    return () => window.removeEventListener("storage", syncTrust);
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (!trustId) {
      setCampaignCreateData({ categories: [], products: [] });
      setCatalogError("Select a trust to load products.");
      setCatalogLoading(false);
      return undefined;
    }

    setCatalogLoading(true);
    setCatalogError("");
    api
      .getProductCatalog(trustId)
      .then((payload) => {
        if (cancelled) return;
        setCampaignCreateData(normalizeCampaignCreateCatalog(payload));
      })
      .catch((error) => {
        if (cancelled) return;
        setCampaignCreateData({ categories: [], products: [] });
        setCatalogError(error.message || "Failed to load products.");
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [trustId]);

  useEffect(() => {
    let cancelled = false;

    if (!membersLoadRequested) {
      setMembersLoading(false);
      return undefined;
    }

    if (!trustId) {
      setMembers([]);
      setMembersError("Select a trust to load members.");
      setMembersLoading(false);
      return undefined;
    }

    if (membersLoadedTrustId === trustId) {
      setMembersLoading(false);
      return undefined;
    }

    setMembersLoading(true);
    setMembersError("");
    fetchMembersFullDetailsByTrustId(trustId)
      .then((payload) => {
        if (cancelled) return;
        setMembers(normalizeCampaignMembers(payload));
        setMembersLoadedTrustId(trustId);
      })
      .catch((error) => {
        if (cancelled) return;
        setMembers([]);
        setMembersError(error.message || "Failed to load members.");
      })
      .finally(() => {
        if (!cancelled) setMembersLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [membersLoadRequested, membersLoadedTrustId, trustId]);

  useEffect(() => {
    setMembers([]);
    setMembersError("");
    setMembersLoading(false);
    setMembersLoadRequested(false);
    setMembersLoadedTrustId("");
    setSelectedRoleIds([]);
    setSelectedMemberIds([]);
  }, [trustId]);

  const selectedCategories = useMemo(
    () => {
      const selectedIds = new Set(selectedCategoryIds.map(String));
      return campaignCreateData.categories.filter((category) => selectedIds.has(String(category.id)));
    },
    [campaignCreateData.categories, selectedCategoryIds],
  );

  const visibleProducts = useMemo(() => {
    const query = debouncedProductSearch.trim().toLowerCase();
    const selectedIds = new Set(selectedCategoryIds.map(String));
    return campaignCreateData.products.filter((product) => {
      const matchesCategory = selectedIds.size === 0 || selectedIds.has(String(product.categoryId));
      const matchesSearch =
        !query ||
        [product.name, product.code, product.productCode, product.description, product.categoryName].some((value) =>
          String(value || "").toLowerCase().includes(query)
        );
      return matchesCategory && matchesSearch;
    });
  }, [campaignCreateData.products, debouncedProductSearch, selectedCategoryIds]);

  const roleOptions = useMemo(
    () => shouldPrepareMembers ? buildRoleOptions(members) : [],
    [members, shouldPrepareMembers]
  );

  const selectedRoles = useMemo(
    () => {
      if (!shouldPrepareMembers) return [];
      const selectedIds = new Set(selectedRoleIds.map(String));
      return roleOptions.filter((role) => selectedIds.has(String(role.id)));
    },
    [roleOptions, selectedRoleIds, shouldPrepareMembers],
  );

  const visibleMembers = useMemo(() => {
    if (!shouldPrepareMembers) return [];

    const query = debouncedMemberSearch.trim().toLowerCase();
    const selectedIds = new Set(selectedRoleIds.map(String));
    return members.filter((member) => {
      const matchesRole = selectedIds.size === 0 || selectedIds.has(String(member.role));
      const matchesSearch =
        !query ||
        [member.name, member.role, member.mobile, member.membershipNo, member.company, member.email].some((value) =>
          String(value || "").toLowerCase().includes(query)
        );
      return matchesRole && matchesSearch;
    });
  }, [debouncedMemberSearch, members, selectedRoleIds, shouldPrepareMembers]);

  const maxAccessibleStep = useMemo(() => {
    if (selectedProductIds.length === 0) return 1;
    if (selectedMemberIds.length === 0) return 2;
    return 3;
  }, [selectedMemberIds.length, selectedProductIds.length]);

  function syncSelectedProductsToCategories(nextCategoryIds) {
    const nextIds = new Set(nextCategoryIds.map(String));
    if (nextIds.size === 0) return;

    const allowedProductIds = new Set(
      campaignCreateData.products
        .filter((product) => nextIds.has(String(product.categoryId)))
        .map((product) => String(product.id)),
    );

    setSelectedProductIds((prev) => prev.filter((id) => allowedProductIds.has(String(id))));
  }

  function handleCategorySelectionChange(nextCategoryIds) {
    const uniqueIds = [...new Set(nextCategoryIds.map(String))];
    setSelectedCategoryIds(uniqueIds);
    syncSelectedProductsToCategories(uniqueIds);
  }

  function handleCategoryClear() {
    setSelectedCategoryIds([]);
  }

  function handleCategorySelectAll() {
    const allCategoryIds = campaignCreateData.categories.map((category) => String(category.id));
    setSelectedCategoryIds(allCategoryIds);
  }

  function handleToggleProduct(productId) {
    const id = String(productId);
    setSelectedProductIds((prev) => {
      const selectedIds = new Set(prev.map(String));
      if (selectedIds.has(id)) {
        selectedIds.delete(id);
        return [...selectedIds];
      }
      return [...selectedIds, id];
    });
  }

  function handleSelectAllProducts() {
    const visibleIds = visibleProducts.map((product) => String(product.id));
    if (visibleIds.length === 0) return;
    setSelectedProductIds((prev) => {
      const selectedIds = new Set(prev.map(String));
      const visibleIdSet = new Set(visibleIds);
      if (visibleIds.every((id) => selectedIds.has(id))) {
        return prev.filter((id) => !visibleIdSet.has(String(id)));
      }
      return [...new Set([...prev.map(String), ...visibleIds])];
    });
  }

  function syncSelectedMembersToRoles(nextRoleIds) {
    const nextIds = new Set(nextRoleIds.map(String));
    if (nextIds.size === 0) return;

    const allowedMemberIds = new Set(
      members
        .filter((member) => nextIds.has(String(member.role)))
        .map((member) => String(member.id)),
    );

    setSelectedMemberIds((prev) => prev.filter((id) => allowedMemberIds.has(String(id))));
  }

  function handleRoleSelectionChange(nextRoleIds) {
    const uniqueIds = [...new Set(nextRoleIds.map(String))];
    setSelectedRoleIds(uniqueIds);
    syncSelectedMembersToRoles(uniqueIds);
  }

  function handleRoleClear() {
    setSelectedRoleIds([]);
  }

  function handleRoleSelectAll() {
    setSelectedRoleIds(roleOptions.map((role) => String(role.id)));
  }

  function handleToggleMember(memberId) {
    const id = String(memberId);
    setSelectedMemberIds((prev) => {
      const selectedIds = new Set(prev.map(String));
      if (selectedIds.has(id)) {
        selectedIds.delete(id);
        return [...selectedIds];
      }
      return [...selectedIds, id];
    });
  }

  function handleSelectAllMembers() {
    const visibleIds = visibleMembers.map((member) => String(member.id));
    if (visibleIds.length === 0) return;
    setSelectedMemberIds((prev) => {
      const selectedIds = new Set(prev.map(String));
      const visibleIdSet = new Set(visibleIds);
      if (visibleIds.every((id) => selectedIds.has(id))) {
        return prev.filter((id) => !visibleIdSet.has(String(id)));
      }
      return [...new Set([...prev.map(String), ...visibleIds])];
    });
  }

  function handleStepChange(step) {
    if (step > maxAccessibleStep) return;

    if (step >= 2 && membersLoadedTrustId !== trustId) {
      setMembersLoadRequested(true);
      if (trustId) setMembersLoading(true);
    }

    setCurrentStep(step);
  }

  return (
    <PageShell
      title="Create Campaign"
      headerContent={<SalesEngineCreateHeader onCancel={() => navigate("/sales-engine")} />}
    >
      <section className="sales-engine-create-shell">
        <SalesEngineCreateStepper
          currentStep={currentStep}
          maxAccessibleStep={maxAccessibleStep}
          onStepChange={handleStepChange}
        />

        {currentStep === 1 ? (
          <SalesEngineProductStep
            categories={campaignCreateData.categories}
            error={catalogError}
            loading={catalogLoading}
            onCategoryClear={handleCategoryClear}
            onCategorySelectAll={handleCategorySelectAll}
            onCategorySelectionChange={handleCategorySelectionChange}
            onNext={() => handleStepChange(2)}
            onProductSearchChange={setProductSearch}
            onProductPreview={setPreviewProduct}
            onSelectAllProducts={handleSelectAllProducts}
            onToggleProduct={handleToggleProduct}
            productSearch={productSearch}
            products={visibleProducts}
            selectedCategories={selectedCategories}
            selectedCategoryIds={selectedCategoryIds}
            selectedProductIds={selectedProductIds}
          />
        ) : currentStep === 2 ? (
          <SalesEngineMemberStep
            error={membersError}
            loading={membersLoading}
            memberSearch={memberSearch}
            members={visibleMembers}
            onBack={() => setCurrentStep(1)}
            onMemberSearchChange={setMemberSearch}
            onMemberPreview={setPreviewMember}
            onNext={() => handleStepChange(3)}
            onRoleClear={handleRoleClear}
            onRoleSelectAll={handleRoleSelectAll}
            onRoleSelectionChange={handleRoleSelectionChange}
            onSelectAllMembers={handleSelectAllMembers}
            onToggleMember={handleToggleMember}
            roles={roleOptions}
            selectedMemberIds={selectedMemberIds}
            selectedRoleIds={selectedRoleIds}
            selectedRoles={selectedRoles}
          />
        ) : (
          <SalesEngineReviewStep
            onBack={() => setCurrentStep(2)}
            selectedMemberCount={selectedMemberIds.length}
            selectedProductCount={selectedProductIds.length}
          />
        )}
      </section>

      <SalesEngineProductDetailsModal
        product={previewProduct}
        onClose={() => setPreviewProduct(null)}
      />
      <SalesEngineMemberDetailsModal
        member={previewMember}
        onClose={() => setPreviewMember(null)}
      />
    </PageShell>
  );
}

export default SalesEngineCreateCampaignPage;
