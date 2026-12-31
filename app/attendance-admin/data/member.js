// 서버(Supabase)에서 회원 데이터를 가져오는 함수들.
//
// 서버에 붙는다. 권한은 여기가 아니라 RLS 정책이 책임진다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

async function loadAdminMemberDetail(member, { force = false, renderResult = true } = {}) {
  const userId = String(member?.serverUserId || "");
  if (!userId || operationsRole() !== "admin" || !window.TennisNoteDataClient?.rpc) return false;
  const current = adminMemberDetailCache.get(userId);
  if (!force && current?.status === "loaded") return true;
  if (!force && current?.promise) return current.promise;

  const requestId = Number(current?.requestId || 0) + 1;
  const entry = { status: "loading", error: "", data: null, requestId, promise: null };
  entry.promise = window.TennisNoteDataClient.rpc("tn_admin_member_detail", {
    target_user_id: userId,
  }).then((response) => {
    const latest = adminMemberDetailCache.get(userId);
    if (latest !== entry || latest.requestId !== requestId) return false;
    const payload = Array.isArray(response) ? response[0] : response;
    applyAdminMemberDetail(member, payload);
    Object.assign(latest, { status: "loaded", error: "", data: payload, promise: null });
    if (renderResult && state.view === "members" && state.selectedMemberId === member.id) {
      renderMembers({ preserveList: true });
    }
    return true;
  }).catch((error) => {
    const latest = adminMemberDetailCache.get(userId);
    if (latest !== entry || latest.requestId !== requestId) return false;
    Object.assign(latest, {
      status: "failed",
      error: String(error?.message || error || "member_detail_failed"),
      promise: null,
    });
    if (renderResult && state.view === "members" && state.selectedMemberId === member.id) {
      renderMembers({ preserveList: true });
    }
    return false;
  });
  adminMemberDetailCache.set(userId, entry);
  if (force && current?.status === "failed" && state.view === "members" && state.selectedMemberId === member.id) {
    renderMembers({ preserveList: true });
  }
  return entry.promise;
}

async function searchOnsiteRegistrationMembers(branchId, query) {
  const response = await window.TennisNoteDataClient.rpc("tn_admin_member_directory_page", {
    target_branch_id: branchId,
    target_status: "all",
    target_search: query,
    target_coach_role_id: null,
    target_product_kind: null,
    target_page: 0,
    target_page_size: 20,
  });
  const payload = Array.isArray(response) ? response[0] : response;
  if (!Array.isArray(payload?.rows)) throw new Error("member_lookup_invalid_page");
  if (Number(payload.total) > payload.rows.length || (payload.rows.length >= 20 && payload.total == null))
    throw new Error("member_lookup_narrow_search");
  const total = payload.total;
  if (total != null && (!/^\d+$/.test(String(total)) || Number(total) !== payload.rows.length))
    throw new Error("member_lookup_invalid_page");
  const ids = new Set();
  for (const row of payload.rows) {
    if (!row?.user_id || ids.has(row.user_id)) throw new Error("member_lookup_invalid_page");
    ids.add(row.user_id);
  }
  return payload.rows.filter((row) =>
    row?.user_id && (!row.branch_id || row.branch_id === branchId) && row.user_status === "active" && row.user_role === "member"
  );
}

// The directory, badge counts and delayed reads belong to the same actor and branch.
function memberDirectoryContextKey() {
  return JSON.stringify([adminImportAuthState.user?.id, adminImportAuthState.profile?.id,
    operationsRole(), activeOperationBranchId(), adminLocalPreviewMode]);
}

function alignMemberDirectoryContext() {
  const key = memberDirectoryContextKey();
  const directory = adminMemberDirectoryState;
  if (directory.contextKey !== undefined && directory.contextKey !== key) {
    Object.assign(directory, { loading: false, loaded: false, error: "", signature: "", rows: [],
      total: 0, counts: null, baseCounts: null, preserveCountsWhileLoading: false, requestId: directory.requestId + 1 });
    Object.assign(adminMemberIdentityReviewState, { loading: false, loaded: false, error: "", count: null, promise: null });
    state.memberTableView = "simple";
  }
  directory.contextKey = key;
  return key;
}

async function loadAdminMemberDirectoryPage({ force = false, render = true, preserveList = false, sameRestoreView = null, correctPage = true } = {}) {
  if (sameRestoreView && !sameRestoreView()) return false;
  if (operationsRole() !== "admin" || !window.TennisNoteDataClient?.rpc) return false;
  const context = alignMemberDirectoryContext();
  const signature = adminMemberDirectorySignature();
  if (!force && adminMemberDirectoryState.loaded && adminMemberDirectoryState.signature === signature) return false;

  const requestId = adminMemberDirectoryState.requestId + 1;
  const superseded = () => {
    if (requestId !== adminMemberDirectoryState.requestId) return true;
    if (context === memberDirectoryContextKey() && signature === adminMemberDirectorySignature()
        && (adminLocalPreviewMode || operationsAccessReady())) return false;
    Object.assign(adminMemberDirectoryState, { loading: false, preserveCountsWhileLoading: false });
    return true;
  };
  Object.assign(adminMemberDirectoryState, {
    loading: true,
    error: "",
    counts: preserveList ? adminMemberDirectoryState.counts : null,
    preserveCountsWhileLoading: Boolean(preserveList && adminMemberDirectoryState.counts),
    requestId,
  });
  if (render && state.view === "members") {
    renderMembers({ preserveList });
    rememberAdminViewRender("members");
  }
  try {
    const query = JSON.parse(signature);
    const identityReviewMode = query.status === "app_link";
    const response = identityReviewMode
      ? await window.TennisNoteDataClient.rpc("tn_admin_member_identity_reconciliation_page", {
        target_branch_id: query.branchId,
        target_search: query.search,
        target_page: query.page,
        target_page_size: query.pageSize,
      })
      : await window.TennisNoteDataClient.rpc("tn_admin_member_directory_page", {
        target_branch_id: query.branchId,
        target_status: query.status,
        target_search: query.search,
        target_coach_role_id: query.coachRoleId,
        target_product_kind: query.productKind,
        target_page: query.page,
        target_page_size: query.pageSize,
      });
    if (superseded()) return false;
    if (sameRestoreView && !sameRestoreView()) {
      Object.assign(adminMemberDirectoryState, { loading: false, loaded: false, preserveCountsWhileLoading: false });
      return false;
    }
    const payload = Array.isArray(response) ? response[0] : response;
    const total = Number(payload?.total);
    if (!Array.isArray(payload?.rows) || !/^\d+$/.test(String(payload?.total)) || !Number.isSafeInteger(total))
      throw new Error("member_directory_invalid_page");
    const directoryRows = payload.rows;
    const last = Math.max(0, Math.ceil(total / query.pageSize) - 1);
    if (query.page > last && !directoryRows.length && correctPage && !sameRestoreView) {
      // The last member on this page may have disappeared while browsing.
      state.memberListPage = last;
      return loadAdminMemberDirectoryPage({ force: true, render, correctPage: false });
    }
    if (query.page > last || directoryRows.length > query.pageSize)
      throw new Error("member_directory_changed_page");
    directoryRows.forEach((row) => memberFromAdminDirectoryRow(row));
    const responseCounts = payload?.counts && typeof payload.counts === "object" ? payload.counts : null;
    if (!identityReviewMode && responseCounts) adminMemberDirectoryState.baseCounts = responseCounts;
    if (identityReviewMode && responseCounts && Object.prototype.hasOwnProperty.call(responseCounts, "app_link")) {
      Object.assign(adminMemberIdentityReviewState, {
        loading: false,
        loaded: true,
        error: "",
        count: Math.max(0, Number(responseCounts.app_link) || 0),
        promise: null,
      });
    }
    Object.assign(adminMemberDirectoryState, {
      loading: false,
      loaded: true,
      error: "",
      signature,
      rows: directoryRows,
      total,
      counts: {
        ...(adminMemberDirectoryState.baseCounts || adminMemberDirectoryState.counts || {}),
        ...(responseCounts || {}),
        ...(adminMemberIdentityReviewState.loaded ? { app_link: adminMemberIdentityReviewState.count } : {}),
      },
      preserveCountsWhileLoading: false,
    });
    if (render && state.view === "members") {
      renderMembers();
      rememberAdminViewRender("members");
    }
    if (!identityReviewMode) void loadAdminMemberIdentityReviewCount();
    return true;
  } catch (error) {
    if (superseded()) return false;
    if (sameRestoreView && !sameRestoreView()) {
      Object.assign(adminMemberDirectoryState, { loading: false, loaded: false, preserveCountsWhileLoading: false });
      return false;
    }
    Object.assign(adminMemberDirectoryState, {
      loading: false,
      loaded: false,
      error: String(error?.message || error || "member_directory_page_failed"),
      signature: "",
      counts: null,
      preserveCountsWhileLoading: false,
    });
    console.warn("[Tennis Note] member directory server paging unavailable; using local fallback", error);
    if (render && state.view === "members") {
      renderMembers();
      rememberAdminViewRender("members");
    }
    return false;
  }
}

async function loadMemberLinkCandidates(member, query = memberManagementModalState.linkQuery || "") {
  if (!member?.serverUserId || operationsRole() !== "admin") return;
  const inputGuardWasDirty = Boolean(
    window.TennisNoteInputGuard?.isDirty?.("#memberManagementModal"),
  );
  memberManagementModalState.linkQuery = String(query || "").trim();
  memberManagementModalState.linkCandidatesLoading = true;
  memberManagementModalState.linkCandidatesLoadedFor = member.serverUserId;
  renderMemberManagementModal();
  if (!inputGuardWasDirty) {
    window.TennisNoteInputGuard?.markSaved?.("#memberManagementModal");
  }
  try {
    const result = await window.TennisNoteDataClient.rpc("tn_admin_member_link_candidates", {
      target_user_id: member.serverUserId,
      target_query: memberManagementModalState.linkQuery || null,
    });
    if (memberManagementModalState.memberId !== member.id || memberManagementModalState.action !== "app_link") return;
    memberManagementModalState.linkCandidates = Array.isArray(result?.candidates) ? result.candidates : [];
  } catch (error) {
    memberManagementModalState.message = memberManagementErrorText(error);
    memberManagementModalState.linkCandidates = [];
  } finally {
    memberManagementModalState.linkCandidatesLoading = false;
    if (memberManagementModalState.memberId === member.id && memberManagementModalState.action === "app_link") {
      const inputGuardWasDirtyAfterRequest = Boolean(
        window.TennisNoteInputGuard?.isDirty?.("#memberManagementModal"),
      );
      renderMemberManagementModal();
      if (!inputGuardWasDirtyAfterRequest) {
        window.TennisNoteInputGuard?.markSaved?.("#memberManagementModal");
      }
    }
  }
}

async function loadMemberTicketForceDeletePreview(ticketId) {
  const client = window.TennisNoteDataClient;
  if (!ticketId || !client?.rpc || memberManagementModalState.action !== "force_delete") return;
  memberManagementModalState.forceDeletePreviewLoading = true;
  memberManagementModalState.forceDeletePreview = null;
  memberManagementModalState.forceDeletePreviewError = "";
  renderMemberManagementModal();
  try {
    const result = await client.rpc("tn_admin_member_ticket_force_delete_preview", {
      target_ticket_id: ticketId,
    });
    if (memberManagementModalState.action !== "force_delete" || memberManagementModalState.ticketId !== ticketId) return;
    const preview = normalizedRpcResult(result);
    if (!preview?.ok || preview.ticketId !== ticketId) throw new Error("force_delete_preview_not_confirmed");
    memberManagementModalState.forceDeletePreview = preview;
  } catch (error) {
    if (memberManagementModalState.action !== "force_delete" || memberManagementModalState.ticketId !== ticketId) return;
    memberManagementModalState.forceDeletePreviewError = memberManagementErrorText(error);
  } finally {
    if (memberManagementModalState.action === "force_delete" && memberManagementModalState.ticketId === ticketId) {
      memberManagementModalState.forceDeletePreviewLoading = false;
      renderMemberManagementModal();
      window.TennisNoteInputGuard?.markSaved?.("#memberManagementModal");
    }
  }
}

async function loadMemberTicketFutureClosePreview(memberUserId) {
  const client = window.TennisNoteDataClient;
  if (!memberUserId || !client?.rpc || memberManagementModalState.action !== "close") return;
  memberManagementModalState.closePreviewLoading = true;
  memberManagementModalState.closePreview = null;
  memberManagementModalState.closePreviewError = "";
  renderMemberManagementModal();
  try {
    const result = await client.rpc("tn_admin_preview_member_ticket_and_future_lessons_close", {
      target_user_id: memberUserId,
    });
    if (memberManagementModalState.action !== "close") return;
    const preview = normalizedRpcResult(result);
    if (!preview?.ok || preview.userId !== memberUserId) throw new Error("member_close_preview_not_confirmed");
    memberManagementModalState.closePreview = preview;
  } catch (error) {
    if (memberManagementModalState.action !== "close") return;
    memberManagementModalState.closePreviewError = memberManagementErrorText(error);
  } finally {
    if (memberManagementModalState.action === "close") {
      memberManagementModalState.closePreviewLoading = false;
      renderMemberManagementModal();
      window.TennisNoteInputGuard?.markSaved?.("#memberManagementModal");
    }
  }
}

async function loadMemberManagementPolicyFromServer() {
  const client = window.TennisNoteDataClient;
  if (!client?.rpc || !client.getSession?.()?.access_token) return false;
  try {
    const result = await client.rpc("tn_member_management_policy", {});
    Object.assign(memberManagementPolicy, normalizeMemberManagementPolicy(result || {}));
    renderMemberManagementPolicySettings();
    return true;
  } catch {
    Object.assign(memberManagementPolicy, defaultMemberManagementPolicy);
    renderMemberManagementPolicySettings();
    return false;
  }
}

async function searchManualMemberPartnerCandidates(form, options = {}) {
  if (!form?.elements?.partnerSearch) return [];
  const query = String(form.elements.partnerSearch.value || "").trim();
  const normalizedQuery = normalizedMemberLinkSearch(query);
  const queryDigits = normalizedMemberPhone(query);
  if (normalizedQuery.length < 2 && queryDigits.length < 4) {
    manualMemberPartnerSearchState.delete(form);
    filterManualMemberPartnerOptions(form);
    return [];
  }
  const client = window.TennisNoteDataClient;
  if (!client?.rpc || operationsRole() !== "admin") {
    setManualMemberPartnerStatus(form, "서버 회원 검색을 사용할 수 없습니다. 관리자 로그인 상태를 확인해 주세요.", "danger");
    return [];
  }
  const requestId = createMemberChangeBatchId();
  const stateValue = {
    query: query.toLowerCase(),
    requestId,
    loading: true,
    candidates: [],
  };
  manualMemberPartnerSearchState.set(form, stateValue);
  filterManualMemberPartnerOptions(form);
  try {
    const response = await client.rpc("tn_admin_search_member_partner_candidates", {
      target_query: query,
      target_branch_id: activeOperationBranchId() || null,
      target_current_user_id: form.querySelector("[data-manual-existing-partner]")?.dataset.currentMemberUserId || null,
      target_limit: 20,
    });
    if (manualMemberPartnerSearchState.get(form)?.requestId !== requestId) return [];
    const candidates = (Array.isArray(response) ? response : response?.candidates || [])
      .filter((candidate) => candidate?.id)
      .map((candidate) => ({
        ...candidate,
        id: String(candidate.id),
        eligible: candidate.eligible === true,
        eligibilityCode: String(candidate.eligibilityCode || ""),
      }));
    manualMemberPartnerSearchState.set(form, {
      query: query.toLowerCase(),
      requestId,
      loading: false,
      candidates,
    });
    const exactEligible = candidates.filter((candidate) => candidate.eligible && candidate.exactPhoneMatch === true);
    const exactBlocked = candidates.filter((candidate) => !candidate.eligible && candidate.exactPhoneMatch === true);
    if (options.promoteExactPhone && exactEligible.length === 1) {
      const existingMode = form.querySelector('input[name="partnerMode"][value="existing"]');
      if (existingMode) existingMode.checked = true;
      syncManualMemberPartnerField(form);
      form.elements.partnerSearch.value = query;
      setManualMemberPartnerStatus(form, `${exactEligible[0].name || "앱 가입 회원"} 계정을 찾았습니다. 이름을 확인하고 선택해 주세요.`, "good");
    } else if (options.promoteExactPhone && exactEligible.length > 1) {
      setManualMemberPartnerStatus(form, "같은 전화번호의 회원 계정이 여러 개입니다. 임의로 연결하지 말고 계정 연결 점검을 진행해 주세요.", "danger", "new");
    } else if (options.promoteExactPhone && exactBlocked.length) {
      setManualMemberPartnerStatus(form, manualMemberPartnerCandidateStatus(exactBlocked[0]), "danger", "new");
    } else if (!candidates.length) {
      setManualMemberPartnerStatus(form, "일치하는 회원 계정이 없습니다. 신규 회원이면 새 파트너 등록을 계속하세요.");
    } else {
      setManualMemberPartnerStatus(form, "검색 결과에서 이름과 전화번호 끝자리를 확인한 뒤 선택해 주세요.");
    }
    filterManualMemberPartnerOptions(form);
    return candidates;
  } catch (error) {
    if (manualMemberPartnerSearchState.get(form)?.requestId !== requestId) return [];
    manualMemberPartnerSearchState.set(form, {
      query: query.toLowerCase(),
      requestId,
      loading: false,
      candidates: [],
      error: String(error?.message || error || "partner_search_failed"),
    });
    setManualMemberPartnerStatus(form, "회원 계정 검색에 실패했습니다. 네트워크와 서버 기능 적용 여부를 확인한 뒤 다시 검색해 주세요.", "danger");
    filterManualMemberPartnerOptions(form);
    return [];
  }
}

async function loadAdminMemberIdentityReviewCount({ force = false } = {}) {
  if (operationsRole() !== "admin" || !window.TennisNoteDataClient?.rpc) return false;
  const context = alignMemberDirectoryContext();
  if (!force && adminMemberIdentityReviewState.loaded) return true;
  if (!force && adminMemberIdentityReviewState.promise) return adminMemberIdentityReviewState.promise;
  adminMemberIdentityReviewState.loading = true;
  adminMemberIdentityReviewState.error = "";
  const isCurrent = () => context === memberDirectoryContextKey() && adminMemberIdentityReviewState.promise === pending;
  const pending = window.TennisNoteDataClient.rpc(
    "tn_admin_member_identity_reconciliation_page",
    {
      target_branch_id: activeOperationBranchId() || null,
      target_search: "",
      target_page: 0,
      target_page_size: 1,
    },
  ).then((response) => {
    if (!isCurrent()) return false;
    const payload = Array.isArray(response) ? response[0] : response;
    const count = Math.max(0, Number(payload?.counts?.app_link ?? payload?.total) || 0);
    Object.assign(adminMemberIdentityReviewState, {
      loading: false,
      loaded: true,
      error: "",
      count,
      promise: null,
    });
    adminMemberDirectoryState.counts = {
      ...(adminMemberDirectoryState.baseCounts || adminMemberDirectoryState.counts || {}),
      app_link: count,
    };
    if (state.view === "members") renderMemberStatusCounts();
    return true;
  }).catch((error) => {
    if (!isCurrent()) return false;
    Object.assign(adminMemberIdentityReviewState, {
      loading: false,
      loaded: false,
      error: String(error?.message || error || "member_identity_review_failed"),
      count: null,
      promise: null,
    });
    if (state.view === "members") renderMemberStatusCounts();
    return false;
  });
  adminMemberIdentityReviewState.promise = pending;
  return pending;
}

async function resolveManualRegistrationMember(form) {
  const phone = normalizedMemberPhone(form?.elements?.memberPhone?.value);
  if (!/^01[0-9]{8,9}$/.test(phone)) throw new Error("member_phone_invalid");
  const client = window.TennisNoteDataClient;
  if (!client?.rpc) throw new Error("member_registration_identity_search_unavailable");
  setManualPrimaryPhoneStatus(form, "기존 앱 가입 계정 확인 중…");
  const response = await client.rpc("tn_admin_search_member_partner_candidates", {
    target_query: phone,
    target_branch_id: activeOperationBranchId() || null,
    target_current_user_id: null,
    target_limit: 20,
  });
  const rows = Array.isArray(response) ? response : response?.candidates;
  if (!Array.isArray(rows) || rows.length >= 20 || rows.some(row => !row?.id ||
      typeof row.exactPhoneMatch !== "boolean" || row.exactPhoneMatch !== (normalizedMemberPhone(row.phone) === phone))) {
    throw new Error("member_registration_identity_search_unavailable");
  }
  const candidates = rows.filter(row => row.exactPhoneMatch);
  if (!candidates.length) {
    setManualPrimaryPhoneStatus(form, "신규회원으로 확인됐습니다. 마지막 확인 후 등록합니다.", "good");
    return null;
  }
  if (candidates.length > 1) throw new Error("member_registration_phone_multiple_accounts");
  const candidate = candidates[0];
  const name = String(form.elements.memberName?.value || "").normalize("NFC").trim();
  if (!name || String(candidate.name || "").normalize("NFC").trim() !== name)
    throw new Error("member_registration_name_mismatch");
  if (candidate.eligible !== true) {
    throw new Error(`member_registration_existing_account_unavailable:${candidate.eligibilityCode || "unknown"}`);
  }
  if (!["app_signup_without_membership", "branchless_member"].includes(String(candidate.eligibilityCode || ""))) {
    throw new Error("member_registration_existing_member_use_ticket_action");
  }
  if (form.elements.lessonType?.value === "one_on_two" && form.elements.partnerMode?.value === "new") {
    throw new Error("member_registration_existing_group_partner_required");
  }
  setManualPrimaryPhoneStatus(form, `${candidate.name || "앱 가입 회원"} 계정을 확인한 후 연결합니다.`, "good");
  return candidate;
}
