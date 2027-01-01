// 홈 화면의 카드와 이용권 패널.
//
// bindEvents() 에서 본문 그대로 잘라 옮겼다. app.js 의 bindEvents() 가
// 이 함수들을 순서대로 부른다.

function bindHomeEvents() {
  document.addEventListener("click", async event => {
    const button = event.target.closest('[data-records-retry="true"], #recordsConnect, [data-records-connect], [data-records-inquiry]');
    if (!button) return;
    event.stopImmediatePropagation();
    if (button.id === "recordsConnect" || button.hasAttribute("data-records-connect")) {
      if (!button.hidden && !button.disabled) await openBranchLinkModal();
      return;
    }
    if (button.dataset.recordsInquiry) {
      const log = state.lessonLogs.find(item => String(item.id) === button.dataset.recordsInquiry);
      if (!log || (state.dataMode === "live" && !memberOwnsSessionProfile(phoneVerificationOwner()))) return;
      openKakaoInquiryModal();
      const description = $("#kakaoInquiryModal")?.querySelector(".support-modal-card > p:not(.eyebrow)");
      if (description) description.textContent = [log.journalDate, log.lessonLabel, recordsUsageLabel(log),
        "이 수업의 이용 횟수를 확인해 주세요. 위 내용을 복사해 문의해 주세요."].filter(Boolean).join(" · ");
      return;
    }
    if (button.disabled) return;
    button.disabled = true;
    try { await refreshRecordsAfterLink(); }
    finally { button.disabled = false; }
  }, true);
  $("#openChangeHistory")?.addEventListener("click", openChangeHistoryModal);
  $("#currentTicketPanel")?.addEventListener("click", (event) => {
    const refundRequestButton = event.target.closest("[data-open-member-refund-request]");
    if (refundRequestButton) {
      void openMemberRefundRequest(refundRequestButton.dataset.openMemberRefundRequest);
      return;
    }
    const membershipPurchaseButton = event.target.closest("[data-open-membership-products]");
    if (membershipPurchaseButton) {
      openMembershipDetails("membershipPurchaseDetails");
      return;
    }
    const membershipHistoryButton = event.target.closest("[data-open-membership-history]");
    if (membershipHistoryButton) {
      openMembershipDetails("membershipHistoryDetails");
      return;
    }
    const holdingButton = event.target.closest("[data-open-holding-request]");
    if (holdingButton) {
      openHoldingRequestModal(holdingButton.dataset.openHoldingRequest);
      return;
    }
    const resumeButton = event.target.closest("[data-resume-pending-ticket]");
    if (resumeButton) {
      resumePendingTicketPayment(resumeButton.dataset.resumePendingTicket);
      return;
    }
    const cancelButton = event.target.closest("[data-cancel-pending-ticket]");
    if (cancelButton) {
      cancelPendingTicketPayment(cancelButton.dataset.cancelPendingTicket);
      return;
    }
    const button = event.target.closest("[data-check-pending-ticket]");
    if (button) checkPendingTicketPayment(button.dataset.checkPendingTicket);
  });
  $("#memberRefundRequestForm")?.addEventListener("submit", (event) => {
    event.preventDefault();
    void submitMemberRefundRequest();
  });
  $$("[data-close-member-refund-request]").forEach((button) => button.addEventListener("click", () => closeAppSheet("memberRefundRequestSheet")));
  $("#todayActionCards")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-home-action]");
    if (button) handleHomeAction(button.dataset.homeAction);
  });
  $("#homeUpcomingLessons")?.addEventListener("click", (event) => {
    const scheduleButton = event.target.closest("[data-home-ticket-schedule]");
    if (scheduleButton) {
      state.selectedMemberScheduleTicketId = scheduleButton.dataset.homeTicketSchedule || "";
      state.memberScheduleMode = "mine";
      state.memberScheduleModeTouched = true;
      setView("scheduleView");
      renderSchedule();
      jumpToTop();
      saveSnapshot();
      return;
    }
    const availabilityButton = event.target.closest("[data-home-ticket-availability]");
    if (availabilityButton) {
      state.selectedMemberScheduleTicketId = availabilityButton.dataset.homeTicketAvailability || "";
      const source = currentScheduledLessonsForChange().find((lesson) => (
        memberLessonTicketId(lesson) === state.selectedMemberScheduleTicketId
      ));
      void openMemberChangeTimetable(source?.id || "");
      return;
    }
    const button = event.target.closest("[data-home-change-lesson]");
    if (!button) return;
    state.selectedMemberScheduleTicketId = button.dataset.homeTicketId || "";
    void openMemberChangeTimetable(button.dataset.homeChangeLesson || "");
  });
}
