// 정산 화면의 이벤트 등록.
//
// app.js 의 bindEvents() 에서 문장을 그대로 옮겨왔다. 순서는 원본 안에서의
// 상대 순서를 유지한다. 등록 대상과 이벤트 종류가 화면마다 겹치지 않아
// 화면 사이의 순서는 결과에 영향을 주지 않는다.
// (같은 요소에 두 번 등록되는 건 document 뿐이고, 그건 delegated.js 에서
//  원래 순서 그대로 유지한다. stopImmediatePropagation 은 쓰이지 않는다.)

function bindBillingEvents() {
  $("#deskDiscountShortcut")?.addEventListener("click",() => deskOpenSection("discounts"));
  window.addEventListener("popstate",deskRestore);
  window.addEventListener("tennisnote:admin-view-change",({detail}) => {
    if (detail.view !== "dashboard") deskClearList();
    const top = deskNav.at(-1);
    if (top && (top.scope !== deskScope() || (top.target !== detail.view && !(top.target === "list" && detail.view === "dashboard")))) {
      deskNav.length = 0;
    }
  });
  window.addEventListener("pagehide",() => { deskClearList(); deskNav.length = 0; });
  $("#adminSettlementHistoryCoach")?.addEventListener("change", (event) => {
    resetAdminSettlementHistory();
    adminSettlementHistory.coachRoleId = event.target.value;
    renderAdminSettlementHistory();
  });
  $("#adminSettlementHistoryRead")?.addEventListener("click", () => void refreshAdminSettlementHistory());
  $("#adminR3SettlementPreview")?.addEventListener("click", () => void previewAdminMonthlySettlement());
  $("#adminR3SettlementConfirm")?.addEventListener("click", () => void confirmAdminMonthlySettlementSnapshot());
  $("#adminR3PayoutRecord")?.addEventListener("click", () => void recordAdminMonthlySettlementPayout());
  $("#adminR3PayoutReverse")?.addEventListener("click", () => void reverseAdminMonthlySettlementPayout());
  $("#adminR3PayoutDate")?.addEventListener("change", () => renderAdminSettlementHistory());
  $("#adminR3PayoutMethod")?.addEventListener("change", () => renderAdminSettlementHistory());
  $("#adminR3PayoutReverseReason")?.addEventListener("change", () => renderAdminSettlementHistory());
  $("#openOnsitePaymentButton")?.addEventListener("click",event => {
    if (deskReadable("billing") && deskCan("payment.collect")) openOnsitePaymentModal(event);
    else showToast("수납 권한과 잠금 상태를 확인하세요.");
  });
  $$("[data-close-onsite-payment]").forEach((button) => button.addEventListener("click", closeOnsitePaymentModal));
  $("#onsitePaymentModal")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) closeOnsitePaymentModal();
  });
  $("#onsitePaymentSourceTicket")?.addEventListener("change", () => syncOnsitePaymentSourceTickets({ keepSelection: true }));
  $("#onsitePaymentProduct")?.addEventListener("change", () => {
    syncOnsitePaymentCoaches();
    updateOnsitePaymentAmount();
    syncOnsitePaymentScheduleChoice();
  });
  $("#onsitePaymentMethod")?.addEventListener("change", updateOnsitePaymentAmount);
  $("#onsiteMembershipLink")?.addEventListener("click", async () => {
    if ($("#onsitePaymentForm")?.dataset.purchaseSubmitting === "true") return;
    const userId = $("#onsitePaymentMember")?.value;
    const matches = userId ? operationBranchMembers().filter((member) => member.serverUserId === userId) : [];
    closeOnsitePaymentModal();
    setView("members");
    if (matches.length === 1) {
      await openMemberManagementModal(matches[0], "assign");
      return;
    }
    $("#memberListSearch")?.focus();
  });
  $("#onsitePaymentForm")?.addEventListener("submit", submitOnsitePayment);
  $("#billingMonthNavigation")?.addEventListener("change", (event) => {
    const [month, filter] = event.target.value.split("|");
    if (!/^\d{4}-\d{2}$/.test(month) || !filter) return;
    const input = $("#billingMonthFilter");
    input.value = month;
    input.dispatchEvent(new Event("change"));
    if (state.billingMonth !== month || adminBillingRepairContext || adminBankTransferOrder) return;
    if ($("#billingSheetSearch")) {
      state.billingSearch = "";
      $("#billingSheetSearch").value = "";
    }
    const tab = [...document.querySelectorAll("[data-billing-filter]")].find((button) => button.dataset.billingFilter === filter);
    tab?.click();
    tab?.focus();
  });
  $("#billingMonthFilter")?.addEventListener("change", (event) => {
    clearAdminBillingRepairContext();
    adminBankTransferOrder = "";
    if (state.billingFilter === "undated") state.billingFilter = "deposit";
    state.billingMonth = event.target.value || currentBillingMonthKst();
    adminViewRenderCache.delete("dashboard");
    resetAdminSettlementHistory();
    state.billingPage = 0;
    state.settlementPage = 0;
    renderBilling();
    renderCoachSettlementPreview();
    saveSnapshot();
  });
  $("#refundForm")?.addEventListener("submit", (event) => {
    event.preventDefault();
    confirmRefundFromModal();
  });
  $("#paymentCancelForm")?.addEventListener("submit", (event) => {
    event.preventDefault();
    confirmPaymentCancelFromModal();
  });
  $("#closePaymentCancelModal")?.addEventListener("click", closePaymentCancelModal);
  $("#dismissPaymentCancelModal")?.addEventListener("click", closePaymentCancelModal);
  $("#paymentCancelModal")?.addEventListener("click", (event) => {
    if (event.target.id === "paymentCancelModal") closePaymentCancelModal();
  });
  $("#closeRefundModal")?.addEventListener("click", closeRefundModal);
  $("#cancelRefundModal")?.addEventListener("click", closeRefundModal);
  $("#cancelManualRefundRequest")?.addEventListener("click", cancelManualRefundRequestFromModal);
  $("#rejectMemberRefundRequest")?.addEventListener("click", rejectMemberRefundRequestFromModal);
  $("#retryRefundReconcile")?.addEventListener("click", reconcileRefundFromModal);
  $("#refundModal")?.addEventListener("click", (event) => {
    if (event.target.id === "refundModal") closeRefundModal();
  });
  $("#downloadSettlementButton")?.addEventListener("click", downloadSettlementCsv);
}
