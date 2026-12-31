// 회원 화면의 이벤트 등록.
//
// app.js 의 bindEvents() 에서 문장을 그대로 옮겨왔다. 순서는 원본 안에서의
// 상대 순서를 유지한다. 등록 대상과 이벤트 종류가 화면마다 겹치지 않아
// 화면 사이의 순서는 결과에 영향을 주지 않는다.
// (같은 요소에 두 번 등록되는 건 document 뿐이고, 그건 delegated.js 에서
//  원래 순서 그대로 유지한다. stopImmediatePropagation 은 쓰이지 않는다.)

// Handle only roster selection at its own controls before the document's generic handlers.
function bindRosterPageSelection() {
  const body = $("#memberRows");
  if (!body || body.rosterBound) return;
  body.rosterBound = true;
  const change = event => {
    const single = event.target.matches("[data-select-member-row]");
    if (!single && event.currentTarget === body) return;
    event.stopPropagation();
    const inputs = rosterPageInputs(body);
    if (rosterPageReady(body) && (!single || inputs.includes(event.target))) {
      const selected = selectedMemberIdSet();
      const checked = event.type === "click"
        ? !inputs.every(input => selected.has(Number(input.dataset.selectMemberRow)))
        : event.target.checked;
      for (const input of single ? [event.target] : inputs) {
        const id = Number(input.dataset.selectMemberRow);
        if (checked) selected.add(id);
        else selected.delete(id);
      }
      state.selectedMemberIds = [...selected];
    }
    renderMemberBulkToolbar();
  };
  body.addEventListener("change", change);
  $("#selectVisibleMembers")?.addEventListener("change", change);
  $("#selectAllFilteredMembers")?.addEventListener("click", change);
  for (const id of ["runMemberBulkAction", "deleteSelectedMembers"]) {
    $("#" + id)?.addEventListener("click", event => {
      const count = selectedMemberIdSet().size;
      renderMemberBulkToolbar();
      if (!rosterPageReady(body) || !count || count !== state.selectedMemberIds.length) {
        event.stopPropagation();
        event.preventDefault();
        showToast("목록이 변경됐습니다. 선택한 회원을 다시 확인하세요.");
      }
    });
  }
}

function bindMembersEvents() {
  bindRosterPageSelection();
  $("#onsitePaymentMemberSearch")?.addEventListener("input", renderOnsitePaymentMembers);
  $("#onsitePaymentMemberSearch")?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    $("#onsitePaymentMember")?.focus();
  });
  $("#onsitePaymentMember")?.addEventListener("change", syncOnsitePaymentSourceTickets);
  $("#adminScheduleMemberSearch")?.addEventListener("input", (event) => {
    if (state.scheduleMemberSearch !== event.target.value) state.scheduleSearchLastAutoJump = "";
    state.scheduleMemberSearch = event.target.value;
    renderSchedule();
    autoJumpToExactScheduleMember();
  });
  $("#adminScheduleMemberSearch")?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const target = scheduleMemberSearchMatches()[0];
    if (target) jumpToScheduleSearchResult(target.lessonDate, target.day, target.id);
  });
  $("#clearAdminScheduleMemberSearch")?.addEventListener("click", () => {
    state.scheduleMemberSearch = "";
    state.scheduleSearchLastAutoJump = "";
    renderSchedule();
    $("#adminScheduleMemberSearch")?.focus();
  });
  $("#adminScheduleMemberSearchResult")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-jump-schedule-date]");
    if (button) jumpToScheduleSearchResult(button.dataset.jumpScheduleDate, button.dataset.jumpScheduleDay, button.dataset.jumpScheduleLesson);
  });
  $("#globalSearch").addEventListener("input", () => {
    renderGlobalSearchResults();
    if (state.view === "members") renderMembers();
    if (state.view === "schedule") renderSchedule();
  });
  $("#dashboardDetailToggle")?.addEventListener("click", (event) => {
    const toggle = event.currentTarget;
    const expand = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(expand));
    toggle.textContent = expand ? "수업·운영 상세 접기" : "수업·운영 상세 보기";
    applyAdminLayoutSettings();
    $$("#dashboardView .dashboard-detail").forEach((panel) => { panel.open = expand && !panel.hidden; });
  });
  $("#dashboardFrontDesk")?.addEventListener("click", (event) => {
    const entry = event.target.closest("[data-front-desk]");
    if (!entry || operationsRole() !== "admin" || !operationsAccessReady()) return;
    const target = entry.dataset.frontDesk;
    if (!["addMemberButton", "openSingleSheetPreviewButton"].includes(target)) return;
    const open = () => {
      if (operationsRole() !== "admin" || !operationsAccessReady()) return;
      setView("members");
      const button = document.getElementById(target);
      if (state.view === "members" && button && !button.hidden && !button.disabled) button.click();
    };
    if (requestAdminUnlock("members", open)) open();
  });
  $("#addMemberButton").addEventListener("click", openSimpleMemberRegistrationHub);
  bindSingleSheetPreviewEntry();
  $("#manualCreateMemberButton")?.addEventListener("click", openManualMemberModal);
  $$('[data-member-payment-view]').forEach((button) => {
    button.addEventListener("click", () => setView(button.dataset.memberPaymentView));
  });
  $("#exportMembersButton")?.addEventListener("click", exportVisibleMembers);
  $("#toggleMemberTableView")?.addEventListener("click", () => {
    state.memberTableView = state.memberTableView === "detail" ? "simple" : "detail";
    if ($("#memberDirectoryTable")?.dataset.roster) renderMembers();
    else renderMemberTableViewMode();
    saveSnapshot();
  });
  $("#memberListSearch")?.addEventListener("input", (event) => {
    state.memberSearch = event.target.value;
    state.memberListPage = 0;
    window.clearTimeout(memberSearchRenderTimer);
    memberSearchRenderTimer = window.setTimeout(() => {
      state.selectedMemberId = null;
      renderMembers();
      void loadAdminMemberDirectoryPage({ force: true });
    }, 120);
  });
  $("#resetMemberFilters")?.addEventListener("click", () => {
    state.memberSearch = "";
    state.memberCoachFilter = "all";
    state.memberTicketFilter = "all";
    state.memberTicketGridFilter = "all";
    state.memberListPage = 0;
    state.selectedMemberId = null;
    renderMembers();
    void loadAdminMemberDirectoryPage({ force: true });
    saveSnapshot();
  });
  $("#memberCoachFilter")?.addEventListener("change", (event) => {
    state.memberCoachFilter = event.target.value;
    state.memberListPage = 0;
    state.selectedMemberId = null;
    renderMembers();
    void loadAdminMemberDirectoryPage({ force: true });
    saveSnapshot();
  });
  $("#memberTicketFilter")?.addEventListener("change", (event) => {
    state.memberTicketFilter = event.target.value;
    state.memberListPage = 0;
    state.selectedMemberId = null;
    renderMembers();
    void loadAdminMemberDirectoryPage({ force: true });
    saveSnapshot();
  });
  $("#memberTicketGridFilter")?.addEventListener("change", (event) => {
    const changedPage = state.memberListPage !== 0;
    state.memberTicketGridFilter = event.target.value;
    state.memberListPage = 0;
    state.selectedMemberId = null;
    renderMembers();
    if (changedPage) void loadAdminMemberDirectoryPage();
    saveSnapshot();
  });
  $("#downloadMemberImportTemplateButton")?.addEventListener("click", downloadImportTemplate);
  $("#uploadMemberImportWorkbookButton")?.addEventListener("click", () => {
    openAdminToolsModal("data");
    window.setTimeout(() => $("#dataImportFile")?.click(), 0);
  });
  const memberScheduleRequestOnlyInput = $("#memberScheduleRequestOnly");
  if (memberScheduleRequestOnlyInput) {
    memberScheduleRequestOnlyInput.addEventListener("change", async () => {
      const previousValue = scheduleSettings.memberScheduleRequestOnly !== false;
      scheduleSettings.memberScheduleRequestOnly = memberScheduleRequestOnlyInput.checked;
      renderScheduleSettings();
      saveSnapshot();
      const synced = await syncLiveSchedulePolicyToServer();
      if (!(await recoverLiveSchedulePolicySave(synced, () => {
        scheduleSettings.memberScheduleRequestOnly = previousValue;
      }))) return;
      showToast("회원앱 시간표 표시 저장 완료");
    });
  }
  $("#lessonMemberSearch").addEventListener("input", () => {
    state.pinnedLessonTicketId = "";
    state.lessonSourceTouched = false;
    refreshLessonMemberOptions();
    alignCoachToSelectedMemberTicket();
    refreshLessonTicketOptions();
    syncLessonSourceFromTicket(true);
    refreshLessonDayOptions();
    renderLessonExpiredTickets();
    refreshLessonMakeupEntitlementOptions();
    renderLessonPreview();
  });
  $("#lessonMemberSearch").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !state.quickLessonEntry) return;
    event.preventDefault();
    const selectedMember = $("#lessonMember");
    if (!selectedMember?.value) return;
    selectedMember.focus();
  });
  $("#lessonMember").addEventListener("change", () => {
    state.pinnedLessonTicketId = "";
    state.lessonSourceTouched = false;
    alignCoachToSelectedMemberTicket();
    refreshLessonTicketOptions();
    syncLessonModalWeekToSelectedTicket();
    syncLessonSourceFromTicket(true);
    refreshLessonDayOptions();
    renderLessonExpiredTickets();
    refreshLessonMakeupEntitlementOptions();
    renderLessonPreview();
  });
  $("#lessonAdminOverride")?.addEventListener("change", () => {
    const currentMember = $("#lessonMember")?.value || "";
    refreshLessonMemberOptions(currentMember, getCurrentEditingLesson());
    if (currentMember && [...$("#lessonMember").options].some((option) => option.value === currentMember)) {
      $("#lessonMember").value = currentMember;
    }
    refreshLessonTicketOptions();
    syncLessonSourceOptions();
    refreshLessonDurationOptions();
    refreshLessonDayOptions();
    refreshLessonTimeOptions($("#lessonTime").value);
    refreshLessonMakeupEntitlementOptions();
    renderLessonPreview();
  });
  $("#memberManagementModal")?.addEventListener("click", (event) => {
    if (event.target.id === "memberManagementModal") closeMemberManagementModal();
    if (event.target.closest("[data-search-member-link]")) {
      event.preventDefault();
      const member = members.find((item) => item.id === memberManagementModalState.memberId);
      const query = $("#memberManagementForm")?.elements.memberLinkQuery?.value || "";
      loadMemberLinkCandidates(member, query);
    }
    if (event.target.closest("[data-search-existing-member-link]")) {
      event.preventDefault();
      const query = $("#memberManagementForm")?.elements.existingMemberLinkQuery?.value || "";
      memberManagementModalState.linkQuery = String(query).trim();
      renderMemberManagementModal();
      setTimeout(() => $("#memberManagementForm")?.elements.existingMemberLinkQuery?.focus(), 0);
    }
  });
  $("#memberManagementModal")?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !["memberLinkQuery", "existingMemberLinkQuery"].includes(event.target?.name)) return;
    event.preventDefault();
    if (event.target.name === "existingMemberLinkQuery") {
      memberManagementModalState.linkQuery = String(event.target.value || "").trim();
      renderMemberManagementModal();
      setTimeout(() => $("#memberManagementForm")?.elements.existingMemberLinkQuery?.focus(), 0);
      return;
    }
    const member = members.find((item) => item.id === memberManagementModalState.memberId);
    loadMemberLinkCandidates(member, event.target.value);
  });
  $$(".segment[data-member-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      const more = button.closest(".member-more-filters");
      if (more) {
        more.open = false;
        more.querySelector("summary").focus();
      }
      state.memberFilter = button.dataset.memberFilter;
      state.memberListPage = 0;
      state.selectedMemberId = null;
      renderMembers();
      void loadAdminMemberDirectoryPage({ force: true });
      if (state.memberFilter === "deletion" && operationsRole() === "admin") {
        void Promise.all([
          loadServerAccountDeletionRequests(),
          checkAccountDeletionServerReadiness({ force: true }),
        ]);
      }
      if (state.memberFilter === "pending" && operationsRole() === "admin" && !adminPendingUsersState.loaded && !adminPendingUsersState.loading) {
        refreshAdminPendingUsers();
      }
      saveSnapshot();
    });
  });
  $("#membershipProductSearch")?.addEventListener("input", (event) => {
    state.membershipProductSearch = event.target.value;
    state.membershipProductPage = 0;
    state.activeMembershipProductId = "";
    renderServiceReadiness();
  });
  $("#membershipProductStatusFilter")?.addEventListener("change", (event) => {
    state.membershipProductStatusFilter = event.target.value;
    state.membershipProductPage = 0;
    state.activeMembershipProductId = "";
    renderServiceReadiness();
    saveSnapshot();
  });
}
