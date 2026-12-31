// 프로필·신원 확인·푸시 알림·계정 삭제·NTRP.
//
// bindEvents() 에서 본문 그대로 잘라 옮겼다. app.js 의 bindEvents() 가
// 이 함수들을 순서대로 부른다.

function bindProfileEvents() {
  // A legacy draft may assign "3" to a select whose option is "3.0".
  $("#profileSelfNtrp")?.addEventListener("change", event => {
    const field = event.currentTarget;
    if (event.isTrusted || field.selectedIndex >= 0) return;
    const saved = recordsLevel(state.profile?.selfNtrp);
    if (Array.from(field.options).some(option => option.value === saved)) field.value = saved;
  });
  $("#profilePhotoInput")?.addEventListener("change", handleProfilePhotoChange);
  $("#removeProfilePhoto")?.addEventListener("click", removeProfilePhoto);
  $("#saveProfileInfo")?.addEventListener("click", saveProfileInfo);
  $("#profileNicknameCheckButton")?.addEventListener("click", () => checkNicknameAvailability("profileNicknameInput", "profileNicknameStatus"));
  $("#profileNicknameInput")?.addEventListener("input", () => setNicknameStatus("profileNicknameStatus", "저장할 때 중복 여부를 다시 확인합니다."));
  bindBranchLinkEvents();
  $("#identitySetupForm")?.addEventListener("submit", submitIdentitySetup);
  $("#identityNicknameCheckButton")?.addEventListener("click", () => checkNicknameAvailability("identityNickname", "identityNicknameStatus"));
  $("#identityNickname")?.addEventListener("input", () => setNicknameStatus("identityNicknameStatus", "저장할 때 중복 여부를 다시 확인합니다."));
  $("#identitySetupLogoutButton")?.addEventListener("click", logout);
  $("#openProfileEditorButton")?.addEventListener("click", () => openProfileEditor());
  $("#openProfileEditorMenuButton")?.addEventListener("click", () => openProfileEditor());
  $("#openNtrpEditorButton")?.addEventListener("click", () => openProfileEditor(true));
  $("#openDiscountCouponWalletButton")?.addEventListener("click", () => {
    renderDiscountCouponWallet();
    openAppSheet("discountCouponWalletSheet", { initialFocus: "[data-close-discount-coupon-wallet]" });
  });
  $("#discountCouponWalletSheet")?.addEventListener("click", (event) => {
    if (event.target.closest("[data-close-discount-coupon-wallet]")) closeAppSheet("discountCouponWalletSheet");
  });
  $("#profileEditorSheet")?.addEventListener("click", (event) => {
    if (event.target.closest("[data-close-profile-editor]")) closeAppSheet("profileEditorSheet");
  });
  $("#pushNotificationButton")?.addEventListener("click", async event => {
    const button = event.currentTarget;
    if (button.disabled || accountDeletionBlocksNotifications(state.accountDeletionRequest?.status)) return;
    const mode = recordsPushMode();
    if (mode === "web" || mode === "pwa") {
      const open = button.getAttribute("aria-expanded") !== "true";
      button.setAttribute("aria-expanded", String(open));
      $("#pushNotificationDetail").textContent = open ? recordsPushGuide(mode)
        : "수업·회원권 알림은 휴대폰 앱에서 받을 수 있습니다.";
      return;
    }
    if (button.dataset.busy) return;
    button.dataset.busy = "1";
    try {
      if (mode === "denied" || mode === "unsupported") {
        await syncNativePushRegistration(null, false);
      } else if (state.pushNotifications?.permission === "granted") {
        if (!window.confirm("이 기기에서 수업·회원권 알림을 끌까요?")) return;
        await disableNativePushForMember();
      } else {
        localStorage.removeItem(pushPrimerDeferredStorageKey);
        setPushPreferenceEnabled(true);
        await syncNativePushRegistration(null, true);
      }
    } catch {
      setPushNotificationState("unknown", "알림 연결 실패", "네트워크와 앱 설정을 확인한 뒤 다시 시도해 주세요.");
    } finally {
      delete button.dataset.busy;
      renderPushNotificationSettings();
    }
  });
  $("#bankNotificationBridgeButton")?.addEventListener("click", () => {
    void connectBankNotificationBridge();
  });
  $("#pushPrimerModal")?.addEventListener("click", (event) => {
    if (event.target.closest("[data-defer-push-primer]")) deferNativePushPrimer();
  });
  $("#enablePushFromPrimer")?.addEventListener("click", enableNativePushFromPrimer);
  $("#openAccountDeletionButton")?.addEventListener("click", async () => {
    if (state.accountDeletionRequest?.status === "pending") await cancelAccountDeletionRequest();
    else openAccountDeletionModal();
  });
  $("#accountDeletionModal")?.addEventListener("click", (event) => {
    if (event.target.closest("[data-close-account-deletion-modal]")) closeAccountDeletionModal();
  });
  $("#accountDeletionForm")?.addEventListener("submit", submitAccountDeletionRequest);
  $("#requestNtrpCheck")?.addEventListener("click", requestNtrpCheck);
  $("#calculateNtrp")?.addEventListener("click", calculateNtrpFromSurvey);
  $("#ntrpReferenceCards")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-open-ntrp-reference]");
    if (button) openNtrpReference(button.dataset.openNtrpReference);
  });
}
