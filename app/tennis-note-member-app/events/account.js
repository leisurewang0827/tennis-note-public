// 로그인·로그아웃·도움말·문의.
//
// bindEvents() 에서 본문 그대로 잘라 옮겼다. app.js 의 bindEvents() 가
// 이 함수들을 순서대로 부른다.

function bindAccountEvents() {
  $$("[data-login-provider]").forEach((button) => {
    button.addEventListener("click", (event) => {
      if (!event.isTrusted || (navigator.userActivation && !navigator.userActivation.isActive)
          || !button.matches("button:enabled") || button.getAttribute("aria-disabled") === "true"
          || !["카카오", "네이버", "Apple", "Google"].includes(button.dataset.loginProvider)) return;
      if (button.dataset.loginProvider === "카카오") {
        const homeBefore = button.dataset.loginHome;
        const targetBefore = button.closest("form");
        if (!window.confirm("카카오 로그인을 계속할까요?\n직접 시작한 경우에만 확인을 눌러 주세요.")) return;
        if (document.visibilityState !== "visible" || !button.isConnected
            || !button.matches("button:enabled") || button.getAttribute("aria-disabled") === "true"
            || button.dataset.loginProvider !== "카카오" || button.dataset.loginHome !== homeBefore
            || button.closest("form") !== targetBefore) return;
      }
      login(button.dataset.loginProvider, button.dataset.loginHome);
    });
  });
  $("#memberEmailLoginForm")?.addEventListener("submit", loginWithEmail);
  $("#memberEmailSignupForm")?.addEventListener("submit", signUpWithEmail);
  $("#memberPasswordResetButton")?.addEventListener("click", requestPasswordReset);
  $("#memberPasswordRecoveryForm")?.addEventListener("submit", updateRecoveredPassword);
  $$('[data-email-auth-mode]').forEach((button) => {
    button.addEventListener("click", () => setEmailAuthMode(button.dataset.emailAuthMode));
  });
  $$("[data-install-pwa]").forEach((button) => {
    button.addEventListener("click", promptPwaInstall);
  });
  $("#logoutButton")?.addEventListener("click", logout);
  $("#profileLogoutButton")?.addEventListener("click", logout);
  $("#pendingLogoutButton")?.addEventListener("click", logout);
  $("#coachModeButton")?.addEventListener("click", openCoachMode);
  $("#openMemberHelpButton")?.addEventListener("click", openMemberHelpModal);
  $("#memberHelpSearch")?.addEventListener("input", (event) => {
    memberHelpQuery = event.target.value;
    renderMemberHelp();
  });
  $("#memberHelpModal")?.addEventListener("click", (event) => {
    if (event.target.closest("[data-close-member-help]")) {
      closeMemberHelpModal();
      return;
    }
    const categoryButton = event.target.closest("[data-member-help-category]");
    if (categoryButton) {
      memberHelpCategory = categoryButton.dataset.memberHelpCategory || "all";
      renderMemberHelp();
      return;
    }
    const actionButton = event.target.closest("[data-member-help-action]");
    if (actionButton) runMemberHelpAction(actionButton.dataset.memberHelpAction);
  });
  $("#openKakaoInquiryButton")?.addEventListener("click", openKakaoInquiryModal);
  $("#kakaoInquiryModal")?.addEventListener("click", (event) => {
    if (event.target.closest("[data-close-kakao-inquiry-modal]")) closeKakaoInquiryModal();
  });
  $("#homeAccountSummary")?.addEventListener("click", () => navigateMemberView("profileView"));
  $("#memberRefreshButton")?.addEventListener("click", () => window.location.reload());
  $$("[data-summary-action]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.renewalTicketId && openMemberRenewalNoticeTicket(button.dataset.renewalTicketId)) return;
      handleSummaryAction(button.dataset.summaryAction);
    });
  });
}
