// 수강 신청과 신원 확인을 제출하는 함수들.
//
// 사용자가 누른 것을 처리한다. 화면을 읽고 서버를 부르고 상태를 바꾼다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function updateEnrollmentPartnerFields(product = null) {
  const selectedProduct = product || membershipProducts().find((item) => item.id === state.pendingPurchaseProductId);
  const isGroup = isGroupMembershipProduct(selectedProduct || {});
  const fields = $("#enrollmentPartnerFields");
  if (fields) fields.hidden = !isGroup;
  ["#enrollmentPartnerName", "#enrollmentPartnerPhone"].forEach((selector) => {
    const input = $(selector);
    if (input) input.required = isGroup;
  });
}

async function submitMemberEnrollment(event) {
  event.preventDefault();
  const product = membershipProducts().find((item) => item.id === state.pendingPurchaseProductId);
  const message = $("#memberEnrollmentMessage");
  if (!product || !message) return;
  const isGroup = isGroupMembershipProduct(product);
  const birthYear = Number($("#enrollmentBirthYear")?.value || 0);
  const partnerBirthYear = Number($("#enrollmentPartnerBirthYear")?.value || 0) || null;
  const maxBirthYear = new Date().getFullYear() - 5;
  const payload = {
    target_product_id: product.id,
    target_form_version: memberEnrollmentFormVersion,
    target_applicant_name: $("#enrollmentName")?.value.trim() || "",
    target_phone: $("#enrollmentPhone")?.value.trim() || "",
    target_birth_year: birthYear,
    target_neighborhood: $("#enrollmentNeighborhood")?.value.trim() || "",
    target_gender: $("#enrollmentGender")?.value || "",
    target_experience_level: memberEnrollmentLegacyDefaults.experienceLevel,
    target_lesson_goal: memberEnrollmentLegacyDefaults.lessonGoal,
    target_preferred_schedule: memberEnrollmentLegacyDefaults.preferredSchedule,
    target_partner_name: isGroup ? $("#enrollmentPartnerName")?.value.trim() || "" : "",
    target_partner_phone: isGroup ? $("#enrollmentPartnerPhone")?.value.trim() || "" : "",
    target_partner_birth_year: isGroup ? partnerBirthYear : null,
    target_partner_neighborhood: isGroup ? $("#enrollmentPartnerNeighborhood")?.value.trim() || "" : "",
    target_partner_gender: isGroup ? $("#enrollmentPartnerGender")?.value || "" : "",
    target_privacy_consent: Boolean($("#enrollmentPrivacyConsent")?.checked),
    target_terms_consent: Boolean($("#enrollmentTermsConsent")?.checked),
  };
  if (!payload.target_applicant_name || payload.target_phone.replace(/\D/g, "").length < 9) {
    message.textContent = "이름과 연락처를 확인해 주세요.";
    return;
  }
  if (birthYear < 1900 || birthYear > maxBirthYear) {
    message.textContent = "출생연도를 확인해 주세요.";
    return;
  }
  if (isGroup && (!payload.target_partner_name || payload.target_partner_phone.replace(/\D/g, "").length < 9)) {
    message.textContent = "2대1 파트너 이름과 연락처를 입력해 주세요.";
    return;
  }
  if (!payload.target_privacy_consent || !payload.target_terms_consent) {
    message.textContent = "필수 안내 두 가지를 확인하고 동의해 주세요.";
    return;
  }

  const submitButton = $("#memberEnrollmentForm button[type='submit']");
  if (submitButton) submitButton.disabled = true;
  message.textContent = "가입서를 안전하게 저장하는 중입니다.";
  try {
    const client = window.TennisNoteDataClient;
    if (hasLiveMemberSession() && client?.rpc) {
      await client.rpc("tn_submit_member_enrollment", payload);
      if (state.member) state.member.memberKind = state.member.memberKind === "lesson_member" ? "lesson_member" : "lesson_pending";
      await syncMemberEnrollmentFromServer();
    } else {
      state.memberEnrollment = {
        id: `demo-enrollment-${Date.now()}`,
        user_id: state.member?.profileId || "demo-member",
        requested_product_id: product.id,
        form_version: memberEnrollmentFormVersion,
        status: "submitted",
        applicant_name: payload.target_applicant_name,
        phone: payload.target_phone,
        birth_year: payload.target_birth_year,
        neighborhood: payload.target_neighborhood,
        gender: payload.target_gender,
        experience_level: payload.target_experience_level,
        lesson_goal: payload.target_lesson_goal,
        preferred_schedule: payload.target_preferred_schedule,
        group_size: isGroup ? 2 : 1,
        partner_name: payload.target_partner_name,
        partner_phone: payload.target_partner_phone,
        submitted_at: new Date().toISOString(),
      };
      if (state.member) state.member.memberKind = "lesson_pending";
    }
    state.profile.name = payload.target_applicant_name;
    state.profile.phone = payload.target_phone;
    state.ticketHistory.unshift({ text: `${product.title} 수강 가입서 제출 완료`, tone: "done" });
    saveSnapshot();
    renderAll();
    window.TennisNoteInputGuard?.markSaved?.("#memberEnrollmentModal");
    closeMemberEnrollmentModal();
    if (hasLiveMemberSession()) {
      await startProductPayment(product.id, { skipEnrollmentGate: true });
    } else {
      state.pendingPaymentCheckStatus = { tone: "done", text: "데모 가입서 제출 완료 · 실제 로그인 후 결제로 이어집니다." };
      renderAll();
      setView("shopView");
    }
  } catch (error) {
    message.textContent = memberEnrollmentErrorMessage(error);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}

function applySavedIdentity(profile = {}, { preserveCompletion = false } = {}) {
  state.profile.name = normalizeIdentityText(profile.name || state.profile.name);
  state.profile.nickname = normalizeIdentityText(profile.nickname || state.profile.nickname);
  state.profile.phone = normalizeIdentityPhone(preserveCompletion ? (Object.prototype.hasOwnProperty.call(profile, "phone") ? profile.phone || "" : state.profile.phone) : (profile.phone || state.profile.phone));
  state.profile.birthYear = profile.birth_year || state.profile.birthYear || "";
  state.profile.neighborhood = normalizeIdentityText(profile.neighborhood || state.profile.neighborhood || "");
  state.profile.gender = profile.gender || state.profile.gender || "";
  state.profile.profileCompletedAt = preserveCompletion ? profile.profile_completed_at || "" : profile.profile_completed_at || state.profile.profileCompletedAt || new Date().toISOString();
  state.profile.privacyConsentVersion = preserveCompletion ? profile.privacy_consent_version || "" : profile.privacy_consent_version || state.profile.privacyConsentVersion || identityPrivacyVersion;
  state.profile.privacyConsentedAt = preserveCompletion ? profile.privacy_consented_at || "" : profile.privacy_consented_at || state.profile.privacyConsentedAt || new Date().toISOString();
  if (profile.updated_at) state.profile.serverRevision = profile.updated_at;
  if (state.member) {
    state.member.name = state.profile.name;
    state.member.nickname = state.profile.nickname;
  }
}

function applyConsentPreferences(preferences = {}) {
  state.profile.termsConsentVersion = preferences.termsVersion || state.profile.termsConsentVersion || "";
  state.profile.termsConsentedAt = preferences.termsConsentedAt || state.profile.termsConsentedAt || "";
  state.profile.privacyConsentVersion = preferences.privacyVersion || state.profile.privacyConsentVersion || "";
  state.profile.privacyConsentedAt = preferences.privacyConsentedAt || state.profile.privacyConsentedAt || "";
  state.profile.marketingPushConsent = preferences.marketingPush === true;
  state.profile.marketingSmsConsent = preferences.marketingSms === true;
  state.profile.marketingEmailConsent = preferences.marketingEmail === true;
}

async function requestIdentityPhoneVerification(surface = "signup") {
  if (!signupSmsEnabled) return false;
  const controls = phoneVerificationControls(surface);
  const button = controls.send;
  if (!button || identityPhoneRequestInFlight || identityPhoneConfirmInFlight) return false;
  const phone = normalizeIdentityPhone(controls.input?.value || "");
  const e164Phone = identityPhoneE164(phone);
  if (!/^01[0-9]{8,9}$/u.test(phone) || !e164Phone) {
    setIdentityPhoneStatus("휴대전화 번호를 010부터 정확히 입력해 주세요.", "error", surface);
    controls.input?.focus();
    return false;
  }
  const client = window.TennisNoteDataClient;
  if (!hasLiveMemberSession() || !client?.requestPhoneChangeVerification) {
    setIdentityPhoneStatus("로그인 상태를 다시 확인해 주세요.", "error", surface);
    return false;
  }
  identityPhoneRequestInFlight = true;
  button.disabled = true;
  const owner = phoneVerificationOwner();
  try {
    const currentUser = await client.getAuthUser?.();
    if (!phoneVerificationRequestCurrent(owner, phone, surface)
      || (owner.authId && currentUser?.id && currentUser.id !== owner.authId)) return false;
    if (verifiedPhoneFromAuthUser(currentUser || {}, surface === "profile") === phone) {
      markIdentityPhoneVerified(phone, "provider", surface);
      return true;
    }
    const capabilities = await refreshAuthProviderCapabilities({ force: true });
    if (!phoneVerificationRequestCurrent(owner, phone, surface)) return false;
    if (capabilities.providers.phone === false || capabilities.status === "unavailable") {
      setIdentityPhoneStatus(phoneAuthUnavailableMessage(), "error", surface);
      return false;
    }
    if (capabilities.status !== "ready") {
      setIdentityPhoneStatus("문자 인증 설정을 확인하지 못했습니다. 입력은 유지되며 다시 시도할 수 있습니다.", "error", surface);
      return false;
    }
    setIdentityPhoneStatus("인증번호를 보내고 있습니다.", "", surface);
    await client.requestPhoneChangeVerification(e164Phone);
    if (!phoneVerificationRequestCurrent(owner, phone, surface)) return false;
    const verification = { phone, status: "pending", source: "sms", owner };
    if (surface === "profile") profilePhoneVerification = verification;
    else identityPhoneVerification = verification;
    if (controls.code) controls.code.value = "";
    if (controls.row) controls.row.hidden = false;
    setIdentityPhoneStatus("문자로 받은 인증번호 6자리를 입력해 주세요.", "", surface);
    window.setTimeout(() => { if (phoneVerificationRequestCurrent(owner, phone, surface)) controls.code?.focus(); }, 40);
    return true;
  } catch (error) {
    if (phoneVerificationRequestCurrent(owner, phone, surface)) {
      resetIdentityPhoneVerification(identityErrorMessage(error), surface);
      setIdentityPhoneStatus(identityErrorMessage(error), "error", surface);
    }
    return false;
  } finally {
    identityPhoneRequestInFlight = false;
    syncIdentityPhoneCapabilityControl();
  }
}

async function requestNaverPhoneConsent() {
  const button = $("#identityNaverPhoneButton");
  const client = window.TennisNoteDataClient;
  if (!button || !hasLiveMemberSession() || !client?.signInWithOAuth) {
    setIdentityPhoneStatus("로그인 상태를 다시 확인해 주세요.", "error");
    return false;
  }
  button.disabled = true;
  setIdentityPhoneStatus("네이버에서 휴대전화번호 제공 동의 화면을 여는 중입니다.");
  try {
    await client.signInWithOAuth("Naver", { authType: "reprompt" });
    return true;
  } catch (error) {
    button.disabled = false;
    setIdentityPhoneStatus(oauthLoginErrorMessage(error, "네이버"), "error");
    return false;
  }
}

async function confirmIdentityPhoneVerification(surface = "signup") {
  if (!signupSmsEnabled) return false;
  const controls = phoneVerificationControls(surface);
  const button = controls.verify;
  if (!button || identityPhoneConfirmInFlight || identityPhoneRequestInFlight) return false;
  const phone = normalizeIdentityPhone(controls.input?.value || "");
  const code = normalizeIdentityPhone(controls.code?.value || "");
  const verification = phoneVerificationState(surface);
  if (verification.status !== "pending" || verification.phone !== phone || !phoneVerificationOwnerCurrent(verification.owner)) {
    setIdentityPhoneStatus("휴대전화 번호가 바뀌었습니다. 인증번호를 다시 받아 주세요.", "error", surface);
    return false;
  }
  if (!/^[0-9]{6}$/u.test(code)) {
    setIdentityPhoneStatus("인증번호 6자리를 입력해 주세요.", "error", surface);
    controls.code?.focus();
    return false;
  }
  const client = window.TennisNoteDataClient;
  const owner = phoneVerificationOwner();
  identityPhoneConfirmInFlight = true;
  button.disabled = true;
  setIdentityPhoneStatus("인증번호를 확인하고 있습니다.", "", surface);
  try {
    await client.verifyPhoneChange(identityPhoneE164(phone), code);
    if (!phoneVerificationRequestCurrent(owner, phone, surface)) return false;
    const authUser = await client.getAuthUser?.();
    if (!phoneVerificationRequestCurrent(owner, phone, surface)
      || (owner.authId && authUser?.id && authUser.id !== owner.authId)) return false;
    const verifiedPhone = verifiedPhoneFromAuthUser(authUser || {}, surface === "profile");
    if (verifiedPhone !== phone) throw new Error("phone_verification_not_confirmed");
    markIdentityPhoneVerified(phone, "sms", surface);
    return true;
  } catch (error) {
    if (phoneVerificationRequestCurrent(owner, phone, surface)) {
      if (normalizedIdentityErrorCode(error).includes("otp_expired")) resetIdentityPhoneVerification(identityErrorMessage(error), surface);
      setIdentityPhoneStatus(identityErrorMessage(error), "error", surface);
    }
    return false;
  } finally {
    identityPhoneConfirmInFlight = false;
    syncIdentityPhoneCapabilityControl();
  }
}

function branchLinkAuthCurrent(owner) {
  return memberOwnsSessionProfile(owner);
}

let branchLinkRequest = null;
let branchReviewReadSequence = 0;
let branchLinkSelectionRevision = 0;

function clearBranchLinkVerification() {
  branchLinkRequest = null;
  const phone = $("#branchLinkPhone");
  const code = $("#branchLinkCode");
  if (phone) {
    phone.value = "";
    phone.readOnly = false;
  }
  if (code) code.value = "";
  $("#branchReviewRequest").disabled = false;
  $("#branchLinkVerification").hidden = true;
  $("#branchLinkSend").disabled = false;
  $("#branchLinkConfirm").disabled = false;
  $("#branchLinkCodeRow").hidden = true;
}

function clearBranchLinkRecords() {
  $("#branchLinkTickets").replaceChildren();
  $("#branchLinkLessons").replaceChildren();
  $("#branchLinkRecords").hidden = true;
}

function branchLinkContext() {
  return {
    owner: phoneVerificationOwner(),
    revision: branchLinkSelectionRevision,
    branchId: $("#branchLinkSelection").value,
  };
}

function branchLinkContextCurrent(context) {
  return !$("#branchLinkModal").hidden && branchLinkAuthCurrent(context.owner)
    && context.revision === branchLinkSelectionRevision
    && $("#branchLinkSelection").value === context.branchId;
}

async function openBranchLinkModal() {
  branchLinkSelectionRevision += 1;
  const context = branchLinkContext();
  if (!context.owner.authId || !context.owner.profileId || !branchLinkAuthCurrent(context.owner)) return;
  branchReviewReadSequence += 1;
  showBranchReviewState("none");
  clearBranchLinkVerification();
  clearBranchLinkRecords();
  const selection = $("#branchLinkSelection");
  selection.replaceChildren(new Option("이용 지점 선택", ""));
  selection.disabled = true;
  $("#branchLinkAction").disabled = true;
  $("#branchLinkTitle").textContent = "이용 지점";
  $("#branchLinkStatus").textContent = "이용할 지점을 불러오고 있습니다.";
  openAppModal("branchLinkModal", "#branchLinkSelection");
  try {
    const branches = await context.owner.client.rpc("tn_list_my_signup_branches", {}, { requireCurrentSession: true, retryAuth: false });
    if (!branchLinkAuthCurrent(context.owner) || $("#branchLinkModal").hidden
      || context.revision !== branchLinkSelectionRevision) return;
    for (const branch of Array.isArray(branches) ? branches : []) {
      if (branch?.id && branch?.name) selection.add(new Option(branch.name, branch.id));
    }
    const requestedBranch = new URL(window.location.href).searchParams.get("signupBranch");
    if (Array.from(selection.options).some((option) => option.value === requestedBranch)) selection.value = requestedBranch;
    selection.disabled = selection.options.length === 1;
    selectBranchForMemberLink();
    if (selection.disabled) $("#branchLinkStatus").textContent = "현재 연결을 신청할 수 있는 지점이 없습니다.";
  } catch {
    if (branchLinkAuthCurrent(context.owner) && !$("#branchLinkModal").hidden
      && context.revision === branchLinkSelectionRevision) {
      $("#branchLinkStatus").textContent = "지점을 불러오지 못했습니다. 닫은 뒤 다시 시도해 주세요.";
    }
  }
}

function showBranchReviewState(status) {
  const target = $("#branchReviewState");
  const labels = {
    checking: "검토 상태를 확인하고 있습니다.",
    pending: "검토 대기 중 · 지점에서 확인하고 있습니다. 나중에 상태를 다시 확인해 주세요.",
    approved: "연결 승인 · ‘기존 회원 기록 연결’을 눌러 회원권과 수업 기록을 확인하세요.",
    rejected: "연결 거절 · 지점에 등록된 이름과 번호를 확인한 뒤 다시 요청해 주세요.",
    unavailable: "연결 상태를 확인할 수 없습니다. 선택한 지점에 문의해 주세요.",
    unconfirmed: "접수된 요청을 확인할 수 없습니다. 다시 요청하기 전에 선택한 지점에 문의해 주세요.",
    unknown: "검토 결과를 불러오지 못했습니다. 상태를 다시 확인해 주세요.",
  };
  target.textContent = Object.hasOwn(labels, status) ? labels[status] : "";
  $("#branchReviewStateBox").hidden = !target.textContent;
  $("#branchReviewRefresh").disabled = status === "checking";
}

async function readBranchReviewState(expectReview = false) {
  const context = branchLinkContext();
  const stamp = ++branchReviewReadSequence;
  if (!context.branchId || !context.owner.authId || !branchLinkContextCurrent(context)) {
    showBranchReviewState("none");
    return;
  }
  const current = () => stamp === branchReviewReadSequence && branchLinkContextCurrent(context);
  showBranchReviewState("checking");
  try {
    const result = await context.owner.client.rpc("tn_my_branch_link_review_status",
      { target_branch_id: context.branchId }, { requireCurrentSession: true, retryAuth: false });
    if (!current()) return;
    if (result?.branchId !== context.branchId ||
      !["none", "pending", "approved", "rejected", "unavailable"].includes(result.status)) throw new Error("review_unconfirmed");
    showBranchReviewState(expectReview === true && result.status === "none" ? "unconfirmed" : result.status);
  } catch (error) {
    if (!current()) return;
    const unavailable = error?.status === 403 && error.payload?.code === "42501"
      && error.payload.message === "review_unavailable";
    showBranchReviewState(unavailable ? "unavailable" : "unknown");
  } finally {
    if (stamp === branchReviewReadSequence && !branchLinkContextCurrent(context)) showBranchReviewState("none");
  }
}

function selectBranchForMemberLink() {
  branchLinkSelectionRevision += 1;
  clearBranchLinkVerification();
  clearBranchLinkRecords();
  const choice = $("#branchLinkSelection");
  $("#branchLinkTitle").textContent = choice.value ? choice.selectedOptions[0].textContent : "이용 지점";
  $("#branchLinkAction").disabled = !choice.value;
  $("#branchLinkStatus").textContent = "";
  void readBranchReviewState();
}

function showLinkedBranchRecords(records) {
  const list = (target, items) => {
    const element = $(target);
    element.replaceChildren();
    for (const value of items.length ? items : ["표시할 기록이 없습니다."]) {
      const item = document.createElement("li");
      item.textContent = value;
      element.append(item);
    }
  };
  const tickets = Array.isArray(records.tickets) ? records.tickets : [];
  const lessons = Array.isArray(records.lessons) ? records.lessons : [];
  const lessonStatus = { scheduled: "예정", completed: "완료", cancelled: "취소", no_show: "불참", pending_change: "변경 대기" };
  list("#branchLinkTickets", tickets.map((ticket) =>
    `${ticket.startsOn || ""} ~ ${ticket.expiresOn || ""} · 잔여 ${Number(ticket.remaining) || 0}회`));
  list("#branchLinkLessons", lessons.map((lesson) =>
    `${lesson.date || ""} ${String(lesson.time || "").slice(0, 5)} · ${Number(lesson.durationMinutes) || 0}분 · ${lessonStatus[lesson.status] || "기록"}`));
  $("#branchLinkRecords").hidden = false;
}

async function connectSelectedBranchMember() {
  const context = branchLinkContext();
  if (!context.branchId || !context.owner.authId || !branchLinkContextCurrent(context)) return;
  const action = $("#branchLinkAction");
  const status = $("#branchLinkStatus");
  if (action.disabled) return;
  action.disabled = true;
  clearBranchLinkRecords();
  status.textContent = "선택한 지점의 연결 상태를 확인하고 있습니다.";
  try {
    const client = context.owner.client;
    const args = { target_branch_id: context.branchId };
    const result = await client.rpc("tn_link_my_verified_branch_member", args, { requireCurrentSession: true, retryAuth: false });
    if (!branchLinkContextCurrent(context)) return;
    if (result?.branchId !== context.branchId) throw new Error("branch_link_readback_unconfirmed");
    if (result.status === "verification_required") {
      $("#branchLinkVerification").hidden = false;
      status.textContent = "이 지점에 등록된 휴대전화 번호를 확인해 주세요.";
      return;
    }
    if (result.status !== "linked") {
      clearBranchLinkVerification();
      $("#branchLinkVerification").hidden = false;
      status.textContent = "기존 기록을 바로 연결하지 못했습니다. 선택한 지점에 확인을 요청해 주세요.";
      return;
    }
    const records = await client.rpc("tn_read_my_linked_branch_records", args, { requireCurrentSession: true, retryAuth: false });
    if (!branchLinkContextCurrent(context)) return;
    if (records?.status !== "linked" || records.branchId !== context.branchId) {
      throw new Error("branch_link_readback_unconfirmed");
    }
    clearBranchLinkVerification();
    branchReviewReadSequence += 1;
    showBranchReviewState("none");
    showLinkedBranchRecords(records);
    status.textContent = "선택한 지점의 회원 기록을 연결했습니다.";
  } catch {
    if (branchLinkContextCurrent(context)) status.textContent = "연결 상태를 확인하지 못했습니다. 다시 시도해 주세요.";
  } finally {
    if (branchLinkContextCurrent(context)) action.disabled = false;
  }
}

async function sendBranchLinkCode() {
  const context = branchLinkContext();
  const phone = identityPhoneE164($("#branchLinkPhone").value);
  const button = $("#branchLinkSend");
  const status = $("#branchLinkStatus");
  if (!context.branchId || !context.owner.authId || !branchLinkContextCurrent(context) || button.disabled) return;
  if (!phone || !/^\+821[0-9]{8,9}$/u.test(phone)) {
    status.textContent = "휴대전화 번호를 010부터 정확히 입력해 주세요.";
    return;
  }
  button.disabled = true;
  branchLinkRequest = null;
  $("#branchLinkCodeRow").hidden = true;
  try {
    await context.owner.client.requestPhoneChangeVerification(phone);
    if (!branchLinkContextCurrent(context) || phone !== identityPhoneE164($("#branchLinkPhone").value)) return;
    branchLinkRequest = { ...context, phone };
    $("#branchLinkCodeRow").hidden = false;
    $("#branchLinkCode").value = "";
    status.textContent = "발송 요청이 접수되었습니다. 받은 인증번호를 입력해 주세요.";
  } catch (error) {
    if (branchLinkContextCurrent(context)) status.textContent = identityErrorMessage(error);
  } finally {
    if (branchLinkContextCurrent(context)) button.disabled = false;
  }
}

async function confirmBranchLinkCode() {
  const request = branchLinkRequest;
  const button = $("#branchLinkConfirm");
  const status = $("#branchLinkStatus");
  if (!request || !branchLinkContextCurrent(request) || button.disabled
    || request.phone !== identityPhoneE164($("#branchLinkPhone").value)) return;
  const code = normalizeIdentityPhone($("#branchLinkCode").value);
  if (!/^[0-9]{6}$/u.test(code)) {
    status.textContent = "받은 인증번호 6자리를 입력해 주세요.";
    return;
  }
  button.disabled = true;
  try {
    await request.owner.client.verifyPhoneChange(request.phone, code);
    if (branchLinkRequest === request && branchLinkContextCurrent(request)) await connectSelectedBranchMember();
  } catch (error) {
    if (branchLinkContextCurrent(request)) status.textContent = identityErrorMessage(error);
  } finally {
    if (branchLinkContextCurrent(request)) button.disabled = false;
  }
}

async function requestBranchLinkReview() {
  const context = branchLinkContext();
  const phone = identityPhoneE164($("#branchLinkPhone").value);
  const button = $("#branchReviewRequest");
  const status = $("#branchLinkStatus");
  if (!context.branchId || !context.owner.authId || !branchLinkContextCurrent(context) || button.disabled
      || $("#branchLinkVerification").hidden || $("#branchLinkAction").disabled) return;
  if (!phone || !/^\+821[0-9]{8,9}$/u.test(phone)) {
    status.textContent = "지점에 등록한 휴대전화 번호를 입력해 주세요.";
    return;
  }
  branchReviewReadSequence += 1;
  showBranchReviewState("none");
  button.disabled = true;
  $("#branchLinkAction").disabled = true;
  $("#branchLinkSend").disabled = true;
  $("#branchLinkConfirm").disabled = true;
  $("#branchLinkPhone").readOnly = true;
  status.textContent = "선택한 지점에 검토를 요청하고 있습니다.";
  try {
    const result = await context.owner.client.rpc("tn_request_branch_link_review", {
      target_branch_id: context.branchId, contact_phone: phone,
    }, { requireCurrentSession: true, retryAuth: false });
    if (!branchLinkContextCurrent(context)) return;
    if (result?.branchId !== context.branchId || result?.status !== "received") throw new Error("review_unconfirmed");
    clearBranchLinkVerification();
    status.textContent = "";
    showBranchReviewState("pending");
    void readBranchReviewState(true);
  } catch {
    if (branchLinkContextCurrent(context)) {
      status.textContent = "이번 요청의 접수 여부는 확인되지 않았습니다. 이전 요청의 결과가 표시될 수 있습니다.";
      void readBranchReviewState(true);
    }
  } finally {
    if (branchLinkContextCurrent(context)) {
      button.disabled = false;
      $("#branchLinkAction").disabled = false;
      $("#branchLinkSend").disabled = false;
      $("#branchLinkConfirm").disabled = false;
      $("#branchLinkPhone").readOnly = false;
    }
  }
}

function bindBranchLinkEvents() {
  $("#openBranchLinkButton")?.addEventListener("click", openBranchLinkModal);
  $("#branchLinkSelection")?.addEventListener("change", selectBranchForMemberLink);
  $("#branchLinkAction")?.addEventListener("click", connectSelectedBranchMember);
  $("#branchReviewRefresh")?.addEventListener("click", readBranchReviewState);
  $("#branchReviewRequest")?.addEventListener("click", requestBranchLinkReview);
  $("#branchLinkSend")?.addEventListener("click", sendBranchLinkCode);
  $("#branchLinkConfirm")?.addEventListener("click", confirmBranchLinkCode);
  $("#branchLinkPhone")?.addEventListener("input", () => {
    branchLinkRequest = null;
    $("#branchLinkCodeRow").hidden = true;
  });
  $("#closeBranchLinkButton")?.addEventListener("click", () => {
    branchLinkSelectionRevision += 1;
    branchReviewReadSequence += 1;
    showBranchReviewState("none");
    clearBranchLinkVerification();
    clearBranchLinkRecords();
    closeAppModal("branchLinkModal");
  });
}

let accountSignupOperation = { fingerprint: "", id: "" };
let accountSignupSubmitting = false;

async function completeAccountSignup(targetProfile) {
  const owner = phoneVerificationOwner();
  const client = owner.client;
  if (!owner.authId || !owner.profileId || !phoneVerificationOwnerCurrent(owner) || !client?.rpc) {
    throw new Error("login_required");
  }
  const fingerprint = JSON.stringify([owner.authId, owner.profileId, targetProfile]);
  if (accountSignupOperation.fingerprint !== fingerprint) {
    accountSignupOperation = { fingerprint, id: crypto.randomUUID() };
  }
  const rawResult = await retryTransientNetwork(() => {
    if (!phoneVerificationOwnerCurrent(owner)) throw new Error("login_required");
    return client.rpc("tn_complete_my_account_signup", {
      target_profile_id: owner.profileId,
      target_profile: targetProfile,
      target_operation_id: accountSignupOperation.id,
    });
  });
  const result = Array.isArray(rawResult) ? rawResult[0] : rawResult;
  if (!phoneVerificationOwnerCurrent(owner) || !result?.ok || result.profile?.id !== owner.profileId
    || result.consent?.termsVersion !== identityTermsVersion
    || result.consent?.privacyVersion !== identityPrivacyVersion) {
    throw new Error("signup_account_readback_unconfirmed");
  }
  const rows = await client.selectRows("tn_users", {
    select: "id,name,nickname,phone,birth_year,neighborhood,gender,role,status,profile_completed_at,privacy_consent_version,privacy_consented_at,updated_at",
    filters: { id: owner.profileId }, limit: 2,
    requireFresh: true, requireCurrentSession: true, retryAuth: false,
  });
  const profile = rows?.length === 1 ? rows[0] : null;
  const saved = result.profile;
  if (!phoneVerificationOwnerCurrent(owner) || !profile || profile.id !== owner.profileId
    || profile.role !== "member" || profile.status !== "active" || !profile.profile_completed_at
    || profile.updated_at !== saved.updated_at || profile.name !== saved.name || profile.nickname !== saved.nickname
    || profile.phone !== saved.phone || Number(profile.birth_year) !== Number(saved.birth_year)
    || profile.neighborhood !== saved.neighborhood || profile.gender !== saved.gender
    || profile.privacy_consent_version !== identityPrivacyVersion) {
    throw new Error("signup_account_readback_unconfirmed");
  }
  applySavedIdentity(profile, { preserveCompletion: true });
  applyConsentPreferences(result.consent);
}

async function submitIdentitySetup(event) {
  event.preventDefault();
  if (accountSignupSubmitting) return;
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const message = $("#identitySetupMessage");
  if (!$("#identityTermsConsent")?.checked) {
    if (message) message.textContent = "서비스 이용약관 동의가 필요합니다.";
    return;
  }
  if (!$("#identityPrivacyConsent")?.checked) {
    if (message) message.textContent = "개인정보 처리방침 동의가 필요합니다.";
    return;
  }
  accountSignupSubmitting = true;
  button.disabled = true;
  if (message) message.textContent = "가입 정보를 안전하게 저장하고 있습니다.";
  try {
    await completeAccountSignup({
      name: normalizeIdentityText($("#identityRealName")?.value || ""),
      nickname: normalizeIdentityText($("#identityNickname")?.value || ""),
      birthYear: Number($("#identityBirthYear")?.value) || 0,
      neighborhood: normalizeIdentityText($("#identityNeighborhood")?.value || ""),
      gender: $("#identityGender")?.value || "",
      termsVersion: identityTermsVersion,
      privacyVersion: identityPrivacyVersion,
      termsConsent: true,
      privacyConsent: true,
      marketingPush: $("#identityMarketingPush")?.checked === true,
      marketingSms: $("#identityMarketingSms")?.checked === true,
      marketingEmail: $("#identityMarketingEmail")?.checked === true,
    });
    $("#identitySetupModal").hidden = true;
    document.body.classList.remove("identity-setup-required");
    renderAll();
    saveSnapshot();
    showToast("가입이 완료되었습니다.");
    await applyPendingOnboardingIntent();
  } catch (error) {
    const errorMessage = identityErrorMessage(error);
    if (message) message.textContent = errorMessage;
    setNicknameStatus("identityNicknameStatus", errorMessage, "unavailable");
  } finally {
    accountSignupSubmitting = false;
    button.disabled = false;
  }
}
