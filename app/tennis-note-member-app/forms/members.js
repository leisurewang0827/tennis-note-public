// members 관련 함수들.
//
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function syncMemberVisualViewport() {
  const { height, offsetTop } = memberViewportGeometry();
  document.documentElement.style.setProperty("--tn-visual-viewport-height", `${height}px`);
  document.documentElement.style.setProperty("--tn-visual-viewport-offset-top", `${offsetTop}px`);
  document.documentElement.style.setProperty("--tn-sheet-viewport-height", `${Math.round(height * 0.86)}px`);
}

async function refreshMemberRuntimeDiagnostics() {
  const platform = nativeAppPlatform();
  const appPlugin = window.Capacitor?.Plugins?.App;
  if (platform !== "web" && appPlugin?.getInfo) {
    try {
      const info = await appPlugin.getInfo();
      memberNativeAppInfo = {
        platform,
        version: String(info?.version || ""),
        build: String(info?.build || ""),
      };
    } catch {
      memberNativeAppInfo = { platform, version: "", build: "" };
    }
  }
  renderMemberRuntimeDiagnostics();
}

function mergeMemberScheduleWindows(windows) {
  return windows
    .map((window) => ({ ...window, startMinutes: minutesFromTime(window.start), endMinutes: minutesFromTime(window.end) }))
    .filter((window) => window.startMinutes < window.endMinutes)
    .sort((left, right) => left.startMinutes - right.startMinutes)
    .reduce((merged, window) => {
      const previous = merged[merged.length - 1];
      if (!previous || window.startMinutes > previous.endMinutes) {
        merged.push({ ...window });
      } else {
        previous.endMinutes = Math.max(previous.endMinutes, window.endMinutes);
        previous.end = `${String(Math.floor(previous.endMinutes / 60)).padStart(2, "0")}:${String(previous.endMinutes % 60).padStart(2, "0")}`;
      }
      return merged;
    }, []);
}

function setEnrollmentInputValue(selector, value = "") {
  const input = $(selector);
  if (input) input.value = value ?? "";
}

function runMemberHelpAction(action) {
  closeMemberHelpModal();
  window.setTimeout(() => {
    if (action === "schedule" || action === "shop") {
      navigateMemberView(action === "schedule" ? "scheduleView" : "shopView");
      jumpToTop();
      return;
    }
    if (action === "notification") {
      navigateMemberView("profileView");
      $("#pushNotificationButton")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (action === "refresh") {
      $("#memberRefreshButton")?.click();
      return;
    }
    if (action === "support") openKakaoInquiryModal();
  }, 80);
}

async function refreshSelectedMemberScheduleWeek() {
  if (state.dataMode !== "live" || !state.member?.profileId) {
    renderSelectedMemberScheduleWeek();
    return false;
  }
  const requestId = ++memberScheduleV2RequestSequence;
  const week = { ...activeMemberWeek() };
  const context = memberScheduleV2Context(state.profile, week);
  memberScheduleV2WorkspaceCache = null;
  if (state.scheduleV2LoadedKey === context.key) state.scheduleV2LoadedKey = "";
  state.scheduleV2SyncStatus = "loading";
  state.scheduleV2TargetKey = context.key;
  state.scheduleV2SyncError = "";
  state.scheduleV2SyncErrorCode = "";
  renderSelectedMemberScheduleWeek();
  try {
    const synced = await syncMemberLessonsFromServer(state.profile, { force: true, requestId, week });
    if (requestId !== memberScheduleV2RequestSequence || memberScheduleV2Context().key !== context.key) return false;
    state.scheduleV2SyncStatus = synced ? "ready" : "error";
    if (synced) state.scheduleV2LoadedKey = context.key;
    renderSelectedMemberScheduleWeek();
    if (state.memberScheduleMode === "availability" || !$("#changeRequestModal")?.hidden) {
      const source = currentScheduledLessonsForChange().find((lesson) => (
        lesson.id === (state.selectedMemberChangeSourceId || $("#absenceLesson")?.value)
      ));
      if (synced || source?.couponBooking) await syncMemberChangeCandidates(source);
    }
    saveSnapshot();
    return synced;
  } catch (_error) {
    if (requestId !== memberScheduleV2RequestSequence) return false;
    state.scheduleV2SyncStatus = "error";
    state.scheduleV2SyncError = "시간표를 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.";
    renderSelectedMemberScheduleWeek();
    const source = currentScheduledLessonsForChange().find((lesson) => (
      lesson.id === (state.selectedMemberChangeSourceId || $("#absenceLesson")?.value)
    ));
    if (source?.couponBooking && (state.memberScheduleMode === "availability" || !$("#changeRequestModal")?.hidden)) {
      await syncMemberChangeCandidates(source);
      renderSelectedMemberScheduleWeek();
    }
    return false;
  }
}

async function editMemberChangeRequest(requestId) {
  const request = state.makeupRequests.find((item) => (
    String(item.serverRequestId || item.id || "") === String(requestId || "")
    && item.rawStatus === "pending"
  ));
  if (!request) {
    showToast("수정할 승인 대기 요청을 찾지 못했습니다. 새로고침 후 다시 확인해 주세요.");
    return;
  }
  state.editingChangeRequestId = request.serverRequestId;
  const source = [
    ...memberScheduleLessons(),
    ...loadedFutureScheduledLessonsForChange(),
    ...(state.liveLessons || []),
  ].find((lesson) => (
    isOwnMemberScheduleLesson(lesson)
    && String(lesson.serverLessonId || "") === String(request.lessonId || "")
  ));
  if (!source) {
    state.editingChangeRequestId = "";
    showToast("원래 수업을 찾지 못했습니다. 시간표를 새로고침해 주세요.");
    return;
  }
  closeAppModal("requestHistoryModal");
  if ($("#changeReason")) $("#changeReason").value = request.reason || "";
  await openChangeRequestModal(source.id, { editing: true });
}

function setNicknameStatus(targetId, message, tone = "") {
  const target = $(`#${targetId}`);
  if (!target) return;
  target.textContent = message;
  target.classList.toggle("is-available", tone === "available");
  target.classList.toggle("is-unavailable", tone === "unavailable");
}

function setIdentityPhoneStatus(message, tone = "", surface = "signup") {
  const target = phoneVerificationControls(surface).status;
  if (!target) return;
  target.textContent = message;
  target.classList.toggle("is-verified", tone === "verified");
  target.classList.toggle("is-error", tone === "error");
}

function syncIdentityPhoneCapabilityControl() {
  syncPhoneVerificationControl("signup");
  syncPhoneVerificationControl("profile");
}

function syncAuthProviderCapabilityControlsDevelopmentPreserved() {
  const providerSelectors = {
    naver: '[data-login-provider="네이버"]',
    kakao: '[data-login-provider="카카오"]',
    apple: '[data-login-provider="Apple"]',
    google: '[data-login-provider="Google"]',
  };
  Object.entries(providerSelectors).forEach(([provider, selector]) => {
    $$(selector).forEach((button) => {
      const available = identityAuthCapabilities.providers[provider];
      if (provider === "apple") {
        button.hidden = false;
        button.disabled = available !== true || Boolean(oauthLoginInFlightProvider);
        button.toggleAttribute("aria-disabled", available !== true);
        if (available === true) button.removeAttribute("aria-describedby");
        else button.setAttribute("aria-describedby", "appleLoginAvailabilityNote");
        return;
      }
      if (available === false) {
        button.hidden = true;
        button.disabled = true;
        button.setAttribute("aria-disabled", "true");
        return;
      }
      if (available === true) {
        button.hidden = false;
        button.removeAttribute("aria-disabled");
        if (!oauthLoginInFlightProvider) button.disabled = false;
      }
    });
  });
  const appleNote = $("#appleLoginAvailabilityNote");
  if (appleNote) {
    const appleCapability = identityAuthCapabilities.providers.apple;
    appleNote.hidden = appleCapability === true;
    appleNote.textContent = appleCapability === false
      ? "Apple 로그인은 개발 환경에서 사용할 수 없습니다. 네이버·카카오 로그인을 이용해 주세요."
      : "Apple 로그인 가능 여부를 확인하지 못했습니다. 네이버·카카오 로그인을 이용해 주세요.";
  }
  const emailPanel = $("#memberEmailAuthPanel");
  if (emailPanel) {
    const emailUiAvailable = emailPasswordSignInUiEnabled();
    emailPanel.hidden = !emailUiAvailable;
    emailPanel.inert = !emailUiAvailable;
    emailPanel.setAttribute("aria-hidden", String(!emailUiAvailable));
    if (emailUiAvailable) setEmailAuthMode("login", { focus: false, clearStatus: false });
  }
  syncIdentityPhoneCapabilityControl();
}

function syncAuthProviderCapabilityControls() {
  if (window.TennisNoteRuntimeEnvironment?.canSignInWithEmail?.() === true) return syncAuthProviderCapabilityControlsDevelopmentPreserved(...arguments);
  const providerSelectors = {
    naver: '[data-login-provider="네이버"]',
    kakao: '[data-login-provider="카카오"]',
    apple: '[data-login-provider="Apple"]',
    google: '[data-login-provider="Google"]',
  };
  Object.entries(providerSelectors).forEach(([provider, selector]) => {
    $$(selector).forEach((button) => {
      const available = identityAuthCapabilities.providers[provider];
      if (provider === "apple") {
        button.hidden = false;
        button.disabled = available !== true || Boolean(oauthLoginInFlightProvider);
        button.toggleAttribute("aria-disabled", available !== true);
        if (available === true) button.removeAttribute("aria-describedby");
        else button.setAttribute("aria-describedby", "appleLoginAvailabilityNote");
        return;
      }
      if (available === false) {
        button.hidden = true;
        button.disabled = true;
        button.setAttribute("aria-disabled", "true");
        return;
      }
      if (available === true) {
        button.hidden = false;
        button.removeAttribute("aria-disabled");
        if (!oauthLoginInFlightProvider) button.disabled = false;
      }
    });
  });
  const appleNote = $("#appleLoginAvailabilityNote");
  if (appleNote) {
    const appleCapability = identityAuthCapabilities.providers.apple;
    appleNote.hidden = appleCapability === true;
    appleNote.textContent = appleCapability === false
      ? "Apple 로그인은 개발 환경에서 사용할 수 없습니다. 네이버·카카오 로그인을 이용해 주세요."
      : "Apple 로그인 가능 여부를 확인하지 못했습니다. 네이버·카카오 로그인을 이용해 주세요.";
  }
  const emailPanel = $("#memberEmailAuthPanel");
  if (emailPanel) {
    const emailUiAvailable = emailPasswordAuthUiEnabled()
      && identityAuthCapabilities.providers.email !== false;
    emailPanel.hidden = !emailUiAvailable;
    emailPanel.inert = !emailUiAvailable;
    emailPanel.setAttribute("aria-hidden", String(!emailUiAvailable));
  }
  syncIdentityPhoneCapabilityControl();
}

function resetIdentityPhoneVerification(message = "휴대전화 인증이 필요합니다.", surface = "signup") {
  const verification = { phone: "", status: "unverified", source: "" };
  if (surface === "profile") profilePhoneVerification = verification;
  else identityPhoneVerification = verification;
  const controls = phoneVerificationControls(surface);
  if (controls.code) controls.code.value = "";
  if (controls.row) controls.row.hidden = true;
  if (controls.send) controls.send.disabled = false;
  setIdentityPhoneStatus(message, "", surface);
  syncIdentityPhoneCapabilityControl();
}

function markIdentityPhoneVerified(phone, source = "sms", surface = "signup") {
  const normalizedPhone = normalizeIdentityPhone(phone);
  if (surface === "profile" && normalizeIdentityPhone(phoneVerificationControls(surface).input?.value || "") !== normalizedPhone) {
    resetIdentityPhoneVerification("입력 번호가 바뀌었습니다. 현재 번호를 인증한 후 저장하세요.", surface);
    return false;
  }
  const verification = { phone: normalizedPhone, status: "verified", source, owner: phoneVerificationOwner() };
  if (surface === "profile") profilePhoneVerification = verification;
  else identityPhoneVerification = verification;
  const controls = phoneVerificationControls(surface);
  if (controls.input && surface === "signup") controls.input.value = formatIdentityPhone(normalizedPhone);
  if (controls.row) controls.row.hidden = true;
  if (controls.send) controls.send.disabled = true;
  setIdentityPhoneStatus(
    surface === "profile" ? "휴대전화 인증이 완료되었습니다. 저장하면 본인 프로필에 반영됩니다." : source === "provider"
      ? "로그인 제공자가 확인한 번호입니다. 기존 회원 DB 연결에 사용합니다."
      : "휴대전화 인증이 완료되었습니다. 기존 회원 DB 연결에 사용합니다.",
    "verified", surface,
  );
}

function populateIdentitySetup(user = null) {
  const realName = state.profile.name === "가입 확인 중" ? "" : state.profile.name || "";
  const suggestedNickname = state.profile.nickname || state.profile.suggestedNickname || suggestedNicknameFromUser(user);
  const providerPhone = verifiedPhoneFromAuthUser(user || {});
  const initialPhone = providerPhone || state.profile.phone || "";
  if ($("#identityRealName")) $("#identityRealName").value = realName;
  if ($("#identityNickname")) $("#identityNickname").value = suggestedNickname;
  if ($("#identityPhone")) $("#identityPhone").value = formatIdentityPhone(initialPhone);
  if ($("#identityBirthYear")) $("#identityBirthYear").value = state.profile.birthYear || state.member?.birthYear || "";
  if ($("#identityNeighborhood")) $("#identityNeighborhood").value = state.profile.neighborhood || state.member?.neighborhood || "";
  if ($("#identityGender")) $("#identityGender").value = state.profile.gender || state.member?.gender || "";
  if ($("#identityTermsConsent")) {
    $("#identityTermsConsent").checked = state.profile.termsConsentVersion === identityTermsVersion;
  }
  if ($("#identityPrivacyConsent")) {
    $("#identityPrivacyConsent").checked = state.profile.privacyConsentVersion === identityPrivacyVersion;
  }
  if ($("#identityMarketingPush")) $("#identityMarketingPush").checked = state.profile.marketingPushConsent === true;
  if ($("#identityMarketingSms")) $("#identityMarketingSms").checked = state.profile.marketingSmsConsent === true;
  if ($("#identityMarketingEmail")) $("#identityMarketingEmail").checked = state.profile.marketingEmailConsent === true;
  const naverPhoneButton = $("#identityNaverPhoneButton");
  if (naverPhoneButton) {
    naverPhoneButton.hidden = Boolean(providerPhone) || !authUserHasProvider(user || {}, "custom:naver");
    naverPhoneButton.disabled = false;
  }
  setNicknameStatus("identityNicknameStatus", "닉네임은 모든 회원 사이에서 중복될 수 없습니다.");
  if (providerPhone) markIdentityPhoneVerified(providerPhone, "provider");
  else if (authUserHasProvider(user || {}, "custom:naver")) {
    resetIdentityPhoneVerification("네이버 번호를 다시 받거나 문자 인증 후 기존 회원 DB와 연결합니다.");
  } else resetIdentityPhoneVerification("휴대전화 인증 후 기존 회원 DB와 안전하게 연결합니다.");
  syncIdentityPhoneCapabilityControl();
  if ($("#identitySetupMessage")) $("#identitySetupMessage").textContent = "";
}

function setMemberSessionRestoring(restoring) {
  const indicator = $("#memberSessionRestoring");
  document.body.classList.toggle("member-session-restoring", restoring);
  if (indicator) indicator.hidden = !restoring;
}

function activeMemberViewId() {
  return $(".view.is-active")?.id || "homeView";
}

function installMemberLiveScheduleRefresh() {
  if (memberLiveScheduleRefreshTimer) return;
  const refresh = () => refreshMemberLiveSchedule().catch(() => false);
  const forceRefresh = () => refreshMemberLiveSchedule({ force: true }).catch(() => false);
  window.addEventListener("focus", forceRefresh);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) forceRefresh();
  });
  memberLiveScheduleRefreshTimer = window.setInterval(refresh, 60_000);
}

function installMemberScheduleRevisionWatcher() {
  if (memberScheduleRevisionWatcher || !window.TennisNoteScheduleRevision?.watch) return;
  memberScheduleRevisionWatcher = window.TennisNoteScheduleRevision.watch({
    branchId: memberRevisionBranchId,
    active: () => !$("#appScreen")?.hidden,
    onChange: async () => {
      invalidateMemberHomeSchedule();
      memberScheduleV2WorkspaceCache = null;
      memberLiveScheduleLastRefreshAt = 0;
      await refreshMemberLiveSchedule({ force: true, render: true });
    },
  });
}

function installMemberConnectivityStatus() {
  renderMemberConnectivityStatus(false);
  window.addEventListener("offline", () => renderMemberConnectivityStatus(false));
  window.addEventListener("online", () => {
    invalidateMemberHomeSchedule();
    memberScheduleV2WorkspaceCache = null;
    memberLiveScheduleLastRefreshAt = 0;
    void refreshMemberLiveSchedule({ force: true, render: true }).finally(() => {
      renderMemberConnectivityStatus(true);
    });
  });
}


function phoneVerificationControls(surface = "signup") {
  const prefix = surface === "profile" ? "profilePhone" : "identityPhone";
  return { input: $(surface === "profile" ? "#profilePhoneInput" : "#identityPhone"),
    send: $(`#${prefix}SendButton`), verify: $(`#${prefix}VerifyButton`), code: $(`#${prefix}Code`),
    row: $(`#${prefix}CodeRow`), status: $(`#${prefix}Status`), block: $(`#${prefix}Verification`) };
}

function phoneVerificationState(surface = "signup") {
  return surface === "profile" ? profilePhoneVerification : identityPhoneVerification;
}

function phoneVerificationOwner() {
  const client = window.TennisNoteDataClient;
  return { client, authId: String(client?.getSession?.()?.user?.id || state.member?.authUserId || ""),
    profileId: String(state.liveProfileId || state.member?.profileId || state.member?.id || "") };
}

function phoneVerificationOwnerCurrent(owner) {
  const current = phoneVerificationOwner();
  return Boolean(owner && hasLiveMemberSession() && owner.client === current.client
    && owner.authId === current.authId && owner.profileId === current.profileId);
}

function phoneVerificationRequestCurrent(owner, phone, surface) {
  return phoneVerificationOwnerCurrent(owner)
    && normalizeIdentityPhone(phoneVerificationControls(surface).input?.value || "") === phone;
}

function syncPhoneVerificationControl(surface) {
  const controls = phoneVerificationControls(surface);
  if (!signupSmsEnabled) {
    controls.block?.setAttribute("hidden", "");
    if (controls.send) controls.send.disabled = true;
    if (controls.verify) controls.verify.disabled = true;
    if (surface === "signup" && $("#identityNaverPhoneButton")) $("#identityNaverPhoneButton").disabled = true;
    return;
  }
  controls.block?.removeAttribute("hidden");
  const button = controls.send;
  const verification = phoneVerificationState(surface);
  if (!button) return;
  const exactVerified = verification.status === "verified" && phoneVerificationOwnerCurrent(verification.owner)
    && verification.phone === normalizeIdentityPhone(controls.input?.value || "");
  button.textContent = verification.status === "pending" ? "인증번호 다시 받기" : "인증번호 받기";
  button.disabled = exactVerified || identityPhoneRequestInFlight || identityPhoneConfirmInFlight;
  if (controls.verify) controls.verify.disabled = identityPhoneConfirmInFlight || identityPhoneRequestInFlight;
  if (exactVerified) return;
  if (identityAuthCapabilities.status === "checking") {
    button.disabled = true;
    setIdentityPhoneStatus("문자 인증 가능 여부를 확인하고 있습니다.", "", surface);
    return;
  }
  if (identityAuthCapabilities.providers.phone === false || identityAuthCapabilities.status === "unavailable") {
    button.disabled = true;
    controls.row?.setAttribute("hidden", "");
    setIdentityPhoneStatus(phoneAuthUnavailableMessage(), "error", surface);
    return;
  }
  button.disabled = identityPhoneRequestInFlight || identityPhoneConfirmInFlight;
  if (identityAuthCapabilities.status === "ready" && identityAuthCapabilities.providers.phone === true) {
    const currentStatus = controls.status?.textContent || "";
    if (currentStatus.includes("가능 여부") || currentStatus.includes("설정을 확인하지 못했습니다") || currentStatus.includes("문자 인증을 준비 중")) {
      const naverRepromptAvailable = !$("#identityNaverPhoneButton")?.hidden;
      setIdentityPhoneStatus(surface === "profile" ? "새 번호를 인증한 후 본인 프로필에 저장하세요." : naverRepromptAvailable
        ? "네이버 번호를 다시 받거나 문자 인증 후 기존 회원 DB와 연결합니다."
        : "휴대전화 인증 후 기존 회원 DB와 안전하게 연결합니다.", "", surface);
    }
  }
  if (identityAuthCapabilities.status === "unknown" && identityAuthCapabilities.errorCode) {
    setIdentityPhoneStatus("문자 인증 설정을 확인하지 못했습니다. 입력은 유지되며 다시 시도할 수 있습니다.", "error", surface);
  }
}
