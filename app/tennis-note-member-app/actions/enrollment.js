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

function branchLinkAuthCurrent(owner) {
  return memberOwnsSessionProfile(owner);
}

let branchLinkRequest = null;
let branchReviewReadSequence = 0;
let branchLinkSelectionRevision = 0;

function clearBranchLinkVerification() {
  branchLinkRequest = null;
  const phone = $("#branchLinkPhone");

  if (phone) {
    phone.value = "";
    phone.readOnly = false;
  }
  
  $("#branchReviewRequest").disabled = false;
  $("#branchLinkVerification").hidden = true;
}

function clearBranchLinkRecords() {
  $("#branchLinkTickets").replaceChildren();
  $("#branchLinkLessons").replaceChildren();
  $("#branchLinkRecords").hidden = true;
}

function branchLinkContext() {
  if (!branchDirectory797?.current()) return {owner:{},branchId:"",revision:-1};
  return {
    owner: phoneVerificationOwner(),
    revision: branchLinkSelectionRevision,
    branchId: $("#branchLinkSelection").value,
  };
}

function branchLinkContextCurrent(context) {
  return listedBranch797(context) && branchLinkAuthCurrent(context.owner)
    && context.revision === branchLinkSelectionRevision
    && $("#branchLinkSelection").value === context.branchId;
}

// B07–10. An authenticated member directory is not a staff grant or a signed invitation.
let branchDirectory797 = null;
const branchId797 = v => typeof v === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
function branchHint797() {
  const p = new URLSearchParams(location.search);
  const values = p.getAll("signupBranch");
  const profileReturn = p.getAll("mode").length === 1 && p.get("mode") === "member"
    && p.getAll("view").length === 1 && p.get("view") === "profileView";
  // Inert suggestion only. Never used by the OAuth destination or as an access grant.
  return (!p.has("mode") || profileReturn) && values.length === 1 && branchId797(values[0]) ? values[0] : "";
}
function branchViewer797(owner, member) {
  return state.dataMode === "live" && state.member === member && member?.profileId === owner?.profileId
    && !document.hidden && navigator.onLine !== false && joinViewer769(owner);
}
function branchReturn797(owner, current) {
  const root = $("#joinOffer769"), hint = branchHint797();
  if (!hint || !current() || !branchViewer797(owner,state.member)) return;
  const bound67 = branchSession66(state.member);
  if (!bound67) return;
  const button = joinButton769("가입 링크의 지점 확인","small-button",() => {
    if (!button.isConnected) return;
    if (branchSession66(state.member) !== bound67 || hint !== branchHint797() || !current()) {
      button.remove();
      return;
    }
    void openBranchLinkModal();
  });
  button.style.minHeight = "44px";
  button.dataset.branchReturn797 = "true";
  root.prepend(button);
  root.hidden = false;
}
function clearBranchDirectory797() {
  branchDirectory797?.listeners.abort();
  branchDirectory797 = null;
  $("#branchSearchBox797")?.remove();
  const select = $("#branchLinkSelection");
  if (select) {
    select.replaceChildren(new Option("이용 지점 선택",""));
    select.disabled = true;
  }
  if ($("#branchLinkTitle")) $("#branchLinkTitle").textContent = "이용 지점";
}
function listedBranch797(context) {
  const d = branchDirectory797;
  return !!d && d.current() && d.names.has(context.branchId) && context.owner.client === d.owner.client
    && context.owner.authId === d.owner.authId && context.owner.profileId === d.owner.profileId;
}
async function readBranchDirectory797(owner,current) {
  if (!current()) throw Error("branch_unavailable");
  const rows = await owner.client.rpc("tn_list_my_signup_branches", {}, {requireCurrentSession:true,retryAuth:false});
  if (!current() || !Array.isArray(rows)) throw Error("branch_unavailable");
  const names = new Map();
  for (const row of rows) {
    if (!branchId797(row?.id) || names.has(row.id) || typeof row.name !== "string" || !row.name.trim()
        || row.active === false || row.published === false || row.deleted_at || row.archived_at)
      throw Error("branch_unavailable");
    names.set(row.id,row.name.trim());
  }
  return names;
}
function renderBranchDirectory797(directory,hint) {
  const {names,current} = directory;
  const selection = $("#branchLinkSelection");
  const box = document.createElement("div");
  box.id = "branchSearchBox797";
  const label = document.createElement("label");
  label.textContent = "테니스장 이름";
  const input = document.createElement("input");
  input.type = "search";
  input.autocomplete = "off";
  input.placeholder = "이름으로 찾기";
  input.maxLength = 80;
  input.setAttribute("data-tn-draft-ignore","");
  input.style.cssText = "min-height:44px;font-size:16px;width:100%;min-width:0;box-sizing:border-box";
  selection.style.cssText = "min-height:44px;font-size:16px;width:100%;min-width:0;max-width:100%";
  label.append(input);
  box.append(label);
  selection.closest("label").before(box);
  const normalize = text => text.normalize("NFC").toLocaleLowerCase("ko").replace(/\s+/g,"");
  const fill = () => {
    if (!current()) return;
    const query = normalize(input.value);
    selection.replaceChildren(new Option("이용 지점 선택",""));
    for (const [id,name] of names) if (normalize(name).includes(query)) selection.add(new Option(name,id));
    selection.disabled = selection.options.length === 1;
    selectBranchForMemberLink();
    $("#branchLinkStatus").textContent = !selection.disabled ? "" : names.size
      ? "일치하는 지점이 없습니다. 이름을 다시 입력해 주세요." : "현재 연결을 신청할 수 있는 지점이 없습니다.";
  };
  fill();
  // URL hints can only render a choice. An explicit click is required before any detail request.
  let dismissed = false;
  const suggestion = names.has(hint) && hint === branchHint797()
    ? joinButton769(names.get(hint)+" 선택","small-button",() => {
        if (!current() || hint !== branchHint797() || !suggestion.isConnected) return;
        dismissed = true;
        suggestion.remove();
        selection.value = hint;
        if (selection.value === hint) selectBranchForMemberLink();
      }) : null;
  if (suggestion) {
    suggestion.style.cssText = "min-height:44px;max-width:100%;overflow-wrap:anywhere;white-space:normal";
    box.prepend(suggestion);
  } else if (hint && names.size) {
    $("#branchLinkStatus").textContent = "링크의 지점을 확인할 수 없습니다. 이용 지점을 선택해 주세요.";
  }
  const signal=directory.listeners.signal;
  input.addEventListener("input",() => {
    suggestion?.remove();
    if (!current()) return;
    if (hint !== branchHint797()) dismissed = true;
    fill();
    if (suggestion && !dismissed && !input.value && current() && names.has(hint)) box.prepend(suggestion);
  },{signal});
  selection.addEventListener("change",() => {
    dismissed = true;
    suggestion?.remove();
  },{once:true,signal});
}
function explainBranchAccess819(owner,member) {
  if (document.hidden || $("#appScreen")?.hidden) return;
  const online = navigator.onLine !== false;
  const identified = state.dataMode === "live" && memberOwnsSessionProfile(owner);
  if (online && identified && member?.role === "member" && member.status === "active"
      && !identityProfileComplete()) {
    syncIdentitySetupModal();
    return;
  }
  const reason = !online ? "인터넷에 연결한 뒤 다시 시도해 주세요."
    : !identified ? "로그인 정보를 확인할 수 없습니다. 로그인 상태를 확인한 뒤 다시 시도해 주세요."
    : member.status !== "active" ? "계정이 활성 상태가 아닙니다. 지점에 이용 상태를 문의해 주세요."
    : member.role === "coach" || member.role === "admin"
      ? "코치·관리자 계정은 회원 모드에서도 직접 연결할 수 없습니다. 재구매하지 말고 이용 지점에 기존 기록 연결을 문의해 주세요."
    : "지금은 직접 연결할 수 없습니다. 이용 지점에 기존 기록 연결을 문의해 주세요.";
  openKakaoInquiryModal();
  $("#kakaoInquiryTitle").textContent = "기존 회원권 연결 안내";
  $("#kakaoInquiryModal .support-modal-card > p:not(.eyebrow)").textContent = reason;
}

async function openBranchLinkModal({ automatic = false } = {}) {
  const bound66 = branchSession66(state.member);
  if (state.member?.role === "member" && state.member?.status === "active" && !bound66) {
    if (!automatic) showToast("앱을 다시 열고, 문제가 계속되면 다시 로그인해 주세요.");
    return;
  }
  const owner = phoneVerificationOwner(), member = state.member;
  if (!bound66 || !branchViewer797(owner,member)) {
    if (!automatic) explainBranchAccess819(owner,member);
    return;
  }
  const origin = member.branchId, view = memberViewEpoch819();
  ++branchLinkSelectionRevision;
  ++branchReviewReadSequence;
  clearBranchDirectory797();
  showBranchReviewState("none");
  clearBranchLinkVerification();
  clearBranchLinkRecords();
  eraseCheck08($("#joinDecision769"));
  $("#branchLinkAction").hidden = false;
  $("#joinDecision769").dataset.saved = "";
  $("#branchLinkAction").disabled = true;
  $("#branchLinkStatus").textContent = "이용할 지점을 불러오고 있습니다.";
  const hint = branchHint797();
  const directory = {owner,names:new Map(),listeners:new AbortController(),current:() => branchDirectory797 === directory && branchSession66(member) === bound66 &&
    !$("#branchLinkModal").hidden && member.branchId === origin
    && memberViewEpoch819() === view && branchViewer797(owner,member)};
  branchDirectory797 = directory;
  openAppModal("branchLinkModal","#closeBranchLinkButton");
  try {
    const names = await readBranchDirectory797(owner,directory.current);
    if (!directory.current()) return;
    directory.names = names;
    renderBranchDirectory797(directory,hint);
  } catch {
    if (directory.current()) {
      clearBranchDirectory797();
      $("#branchLinkStatus").textContent = "지점을 불러오지 못했습니다. 닫은 뒤 다시 시도해 주세요.";
    }
  } finally {
    if (directory === branchDirectory797 && !directory.current()) {
      clearBranchDirectory797();
      if (!$("#branchLinkModal").hidden) closeAppModal("branchLinkModal");
    }
  }
}

function showBranchReviewState(status) {
  const target = $("#branchReviewState");
  const labels = {
    checking: "검토 상태를 확인하고 있습니다.",
    pending: "검토 대기 중 · 지점에서 확인하고 있습니다. 나중에 상태를 다시 확인해 주세요.",
    approved: "연결 승인 · ‘연결 상태 확인’을 눌러 회원권과 수업 기록을 확인하세요.",
    rejected: "연결 거절 · 지점에 등록된 이름과 번호를 확인한 뒤 다시 요청해 주세요.",
    unavailable: "연결 상태를 확인할 수 없습니다. 선택한 지점에 문의해 주세요.",
    unconfirmed: "접수된 요청을 확인할 수 없습니다. 다시 요청하기 전에 선택한 지점에 문의해 주세요.",
    unknown: "검토 결과를 불러오지 못했습니다. 상태를 다시 확인해 주세요.",
  };
  if (status === "pending" || status === "approved") {
    clearBranchLinkVerification();
    $("#branchLinkStatus").textContent = "";
  } else if (status === "rejected" && $("#branchLinkSelection").value) {
    $("#branchLinkVerification").hidden = false;
  }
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
  ++branchReviewReadSequence;
  showBranchReviewState("none");
  branchLinkSelectionRevision += 1;
  clearBranchLinkVerification();
  clearBranchLinkRecords();
  const choice = $("#branchLinkSelection");
  $("#branchLinkTitle").textContent = choice.value ? choice.selectedOptions[0].textContent : "이용 지점";
  $("#branchLinkAction").disabled = !choice.value;
  $("#branchLinkStatus").textContent = "";
  $("#joinDecision769").hidden=true;
  $("#joinDecision769").dataset.saved="";
  $("#joinDecision769").replaceChildren();
  $("#branchLinkAction").hidden=false;
  if (choice.value) {
    const context = branchLinkContext();
    if (branchLinkContextCurrent(context)) void chooseSavedContact769(context);
    else {
      $("#branchLinkAction").disabled = true;
      $("#branchLinkTitle").textContent = "이용 지점";
      $("#branchLinkStatus").textContent = "지점을 다시 확인해 주세요.";
    }
  }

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
  list("#branchLinkTickets", tickets.map(linkedTicketText769));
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
    // Only an already authorized link may return records. Reading never creates a link.
    const records = await client.rpc("tn_read_my_linked_branch_records", args, { requireCurrentSession: true, retryAuth: false });
    if (!branchLinkContextCurrent(context)) return;
    if (records?.branchId !== context.branchId) throw new Error("branch_link_readback_unconfirmed");
    if (records.status === "not_linked") {
      if ($("#joinDecision769").dataset.saved === "yes") {
        status.textContent = "연결 상태가 바뀌었습니다. 승인 결과를 다시 확인해 주세요.";
        clearJoinPanels769();
        return;
      }
      $("#branchLinkVerification").hidden = false;
      status.textContent = "아직 연결된 기록이 없습니다.";
      void readBranchReviewState();
      return;
    }
    if (records.status !== "linked" ||
        !["tickets","lessons"].every(k=>Array.isArray(records[k]) && records[k].every(row=>
          row && typeof row==="object" && !Array.isArray(row) &&
          (row.branchId===undefined || row.branchId===context.branchId) &&
          (row.branch_id===undefined || row.branch_id===context.branchId))) ||
        (records.branch_id!==undefined && records.branch_id!==context.branchId))
      throw new Error("branch_link_readback_unconfirmed");
    clearBranchLinkVerification();
    branchReviewReadSequence += 1;
    showBranchReviewState("none");
    showLinkedBranchRecords(records);
    recordsPendingLink = context.branchId;
    selectedBranch06 = {owner: context.owner.profileId, id: context.branchId};
    void refreshJoin769();
    status.textContent = "연결된 기록은 조회용입니다. 예약 가능 여부는 시간표에서 확인하세요.";
  } catch {
    if (branchLinkContextCurrent(context)) status.textContent = "연결 상태를 확인하지 못했습니다. 다시 시도해 주세요.";
  } finally {
    if (branchLinkContextCurrent(context)) action.disabled = false;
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
      $("#branchLinkPhone").readOnly = false;
    }
  }
}

// Scope just this member directory. No storage fallback, auth writes or persisted sessions.
const branchSessions66 = new WeakMap();
function branchSession66(member) {
  if (!member || member !== state.member || member.role !== "member" ||
      member.status !== "active" || !member.authUserId || !member.profileId ||
      typeof branchLogoutPending66 === "undefined" || branchLogoutPending66) return null;
  try {
    const client = window.TennisNoteDataClient;
    const source = client.sessionPersistence() === "session" ? sessionStorage : localStorage;
    const raw = JSON.parse(source.getItem(client.authStorageKey));
    if (!raw?.access_token || !client.coachInboxCurrent42(raw, member.authUserId)) return null;
    const part = raw.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const sid = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4)*4,"="))).session_id;
    if (typeof sid !== "string" || !sid.trim()) return null;
    if (!branchSessions66.has(member)) branchSessions66.set(member, {sid, client, source});
    const bound = branchSessions66.get(member);
    return bound && bound.sid === sid && bound.client === client && bound.source === source ? bound : null;
  } catch { return null; }
}
function clearReturn67() {
  $("#joinOffer769")?.querySelectorAll("[data-branch-return797]").forEach(button => button.remove());
}
function retireBranch66(member) {
  clearReturn67();
  if (member && branchSessions66.has(member)) branchSessions66.set(member, null);
  forgetExisting66();
  document.querySelectorAll("[data-existing66]").forEach(button => {button.hidden=true;});
  const modal = $("#branchLinkModal");
  if (modal && !modal.hidden) closeAppModal("branchLinkModal");
  ++branchLinkSelectionRevision;
  ++branchReviewReadSequence;
  clearBranchDirectory797();
  clearBranchLinkRecords();
  clearBranchLinkVerification();
  showBranchReviewState("none");
  eraseCheck08($("#joinDecision769"));
  $("#branchLinkStatus").textContent = "";
  $("#branchLinkAction").disabled = true;
}
function verifyBranch66(event) {
  const member = state.member;
  const bound = member && branchSessions66.get(member);
  if (!bound) return;
  if (event.type === "storage" && (event.storageArea !== bound.source ||
      (event.key !== null && event.key !== bound.client.authStorageKey))) return;
  if ((event.type === "storage" && event.newValue === null) || branchSession66(member) !== bound)
    retireBranch66(member);
}

let existingFocus66 = null;

function forgetExisting66() {
  existingFocus66?.events.abort();
  existingFocus66 = null;
}

function trackExisting66(button) {
  forgetExisting66();
  const modal = $("#branchLinkModal");
  // The local guard owns return focus for this invocation only.
  appModalReturnFocus = null;
  const owner = phoneVerificationOwner();
  const member = state.member;
  const origin = member.branchId;
  const view = memberViewEpoch819();
  const events = new AbortController();
  const options = { signal: events.signal, capture: true };
  const pending = { events, explicit: false, back: false };
  existingFocus66 = pending;

  function restore() {
    if (existingFocus66 !== pending) return;
    forgetExisting66();
    if (activeAppModalId || !modal.hidden || document.hidden ||
        Array.from(document.querySelectorAll('[role="dialog"],.app-bottom-sheet')).some(el => el.getClientRects().length) ||
        memberViewEpoch819() !== view || member !== state.member || member.branchId !== origin ||
        !branchSession66(member) || !branchViewer797(owner, member) || !button.isConnected || button.disabled || button.hidden ||
        button.closest('[hidden],[inert],[aria-hidden="true"]') ||
        ![document.body, document.documentElement, button].includes(document.activeElement)) return;
    const rect = button.getBoundingClientRect();
    const style = getComputedStyle(button);
    if (style.visibility !== "visible" || Number(style.opacity) === 0 ||
        !rect.width || !rect.height || rect.bottom <= 0 || rect.top >= innerHeight ||
        rect.right <= 0 || rect.left >= innerWidth) return;
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    if (hit && button.contains(hit)) button.focus({ preventScroll: true });
  }

  const schedule = () => {
    // Allow the shared delayed initial focus and the history transition to finish.
    window.setTimeout(restore, 60);
  };
  $("#closeBranchLinkButton").addEventListener("click", () => {
    if (activeAppModalId !== modal.id || modal.hidden) return;
    pending.explicit = true;
    if (history.state?.tennisNoteModal !== modal.id) schedule();
  }, options);
  window.addEventListener("popstate", () => {
    if ((!modal.hidden && activeAppModalId === modal.id) ||
        (pending.justClosed && modal.hidden && !activeAppModalId && !history.state?.tennisNoteModal)) pending.back = true;
    if ((pending.explicit && modal.hidden) || pending.back) schedule();
    else forgetExisting66();
  }, options);
  const observer = new MutationObserver(changes => {
    if (existingFocus66 !== pending) return;
    const another = changes.some(({target}) => target !== modal && !target.hidden &&
      target.matches('[role="dialog"],.change-request-modal,.modal,.app-bottom-sheet'));
    if (another) return forgetExisting66();
    if (modal.hidden && !pending.explicit && !pending.back) {
      // Earlier window listeners can close the modal before this popstate listener runs.
      pending.justClosed = changes.some(change => change.target === modal && change.oldValue === null);
      window.setTimeout(() => {
        if (existingFocus66 === pending && !pending.back && !pending.explicit) forgetExisting66();
      }, 0);
    }
  });
  observer.observe(document.body, {subtree:true, attributes:true, attributeFilter:["hidden"], attributeOldValue:true});
  events.signal.addEventListener("abort", () => observer.disconnect(), {once:true});
  window.addEventListener("tennisnote:access-invalidated", forgetExisting66, options);
  window.addEventListener("pagehide", forgetExisting66, options);
  window.addEventListener("offline", forgetExisting66, options);
  document.addEventListener("visibilitychange", forgetExisting66, options);
}

function syncExisting66() {
  const visible = !!branchSession66(state.member)
    && branchViewer797(phoneVerificationOwner(), state.member);
  if (!visible) clearReturn67();
  if (branchDirectory797 && !branchDirectory797.current()) {
    forgetExisting66();
    clearBranchDirectory797();
    if (!$("#branchLinkModal").hidden) closeAppModal("branchLinkModal");
  }
  document.querySelectorAll("[data-existing66]").forEach(button => {
    button.hidden = !visible;
  });
}

function openExisting66(event) {
  const button = event.currentTarget;
  if (!button.isConnected || button.hidden || !$("#branchLinkModal").hidden) return;
  syncExisting66();
  if (button.hidden) return;
  void openBranchLinkModal();
  if (activeAppModalId === "branchLinkModal" && branchDirectory797?.current()) trackExisting66(button);
}

function bindBranchLinkEvents() {
  window.addEventListener("storage", verifyBranch66, true);
  window.addEventListener("tennisnote:inbox09-invalid", verifyBranch66);
  window.addEventListener("tennisnote:branch-logout66", () => retireBranch66(state.member));
  document.querySelectorAll("[data-existing66]").forEach(button => {
    button.addEventListener("click", openExisting66);
  });
  attachJoin769();
  $("#openBranchLinkButton")?.addEventListener("click", openBranchLinkModal);
  $("#branchLinkSelection")?.addEventListener("change", selectBranchForMemberLink);
  $("#branchLinkAction")?.addEventListener("click", connectSelectedBranchMember);
  $("#branchReviewRefresh")?.addEventListener("click", readBranchReviewState);
  $("#branchReviewRequest")?.addEventListener("click", requestBranchLinkReview);
  $("#branchLinkPhone")?.addEventListener("input", () => {
    branchLinkRequest = null;
  });
  $("#closeBranchLinkButton")?.addEventListener("click", () => {
    clearBranchDirectory797();
    branchLinkSelectionRevision += 1;
    branchReviewReadSequence += 1;
    showBranchReviewState("none");
    clearBranchLinkVerification();
    clearBranchLinkRecords();
    eraseCheck08($("#joinDecision769"));
    closeAppModal("branchLinkModal");
  });
}

let accountSignupOperation = { fingerprint: "", id: "" };
let accountSignupSubmitting = false;

async function completeAccountSignup(targetProfile, joinContact) {
  const owner = phoneVerificationOwner();
  const client = owner.client;
  if (!owner.authId || !owner.profileId || !phoneVerificationOwnerCurrent(owner) || !client?.rpc) {
    throw new Error("login_required");
  }
  // This form also opens when an existing member needs to renew required consent.
  // Never use a hidden checkbox, another account's snapshot, or an empty response as consent.
  const rawConsent = await client.rpc("tn_my_consent_preferences", {}, { requireCurrentSession: true, retryAuth: false });
  if (!phoneVerificationOwnerCurrent(owner)) throw new Error("login_required");
  const prefs = Array.isArray(rawConsent) && rawConsent.length === 1 ? rawConsent[0] : rawConsent;
  if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) throw new Error("signup_consent_unavailable");
  const prior = Object.keys(prefs).length > 0;
  const fields = ["marketingPush", "marketingSms", "marketingEmail"];
  if (prior && !fields.every(key => typeof prefs[key] === "boolean")) throw new Error("signup_consent_unavailable");
  targetProfile = { ...targetProfile, marketingPush: prior && prefs.marketingPush,
    marketingSms: prior && prefs.marketingSms, marketingEmail: prior && prefs.marketingEmail };
  const fingerprint = JSON.stringify([owner.authId, owner.profileId, targetProfile,joinContact]);
  if (accountSignupOperation.fingerprint !== fingerprint) {
    accountSignupOperation = { fingerprint, id: crypto.randomUUID() };
  }
  const rawResult = await retryTransientNetwork(() => {
    if (!phoneVerificationOwnerCurrent(owner)) throw new Error("login_required");
    return client.rpc(joinContact ? "tn_signup_with_contact769" : "tn_complete_my_account_signup", {
      ...(joinContact ? {contact_phone:joinContact} : {}),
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
  const isNew = !state.profile?.profileCompletedAt;
  const joinContact = isNew ? joinContactValue769() : null;
  if (isNew && !joinContact) {
    if (message) message.textContent="휴대전화 번호를 확인해 주세요.";
    $("#joinMobile769")?.focus();
    return;
  }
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
    const signupOwner769=phoneVerificationOwner();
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
    }, joinContact);
    if (!phoneVerificationOwnerCurrent(signupOwner769)) return;
    accountSignupOperation={fingerprint:"",id:""};
    $("#joinMobile769").value="";
    $("#identitySetupModal").hidden = true;
    document.body.classList.remove("identity-setup-required");
    renderAll();
    saveSnapshot();
    showToast("가입이 완료되었습니다.");
    if (isNew) {
      await refreshJoin769();
      if (!phoneVerificationOwnerCurrent(signupOwner769)) return;
      if (!$("#joinOffer769").hidden && document.body.dataset.activeMemberView==="homeView") return;
    }
    await applyPendingOnboardingIntent();
  } catch (error) {
    if (String(error?.payload?.message || error?.message || "").includes("join_contact_invalid")) {
      if (message) message.textContent = "휴대전화 번호를 확인해 주세요.";
      return;
    }
    if (error?.message === "signup_consent_unavailable") {
      if (message) message.textContent = "기존 설정을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.";
      return;
    }
    const errorMessage = identityErrorMessage(error);
    if (message) message.textContent = errorMessage;
    setNicknameStatus("identityNicknameStatus", errorMessage, "unavailable");
  } finally {
    accountSignupSubmitting = false;
    button.disabled = false;
  }
}

// New accounts use the one saved contact. The former manual path is only for pre-769 accounts.
let checkEpoch08=0;
async function chooseSavedContact769(context) {
  const epoch=checkEpoch08;
  const current=()=>epoch===checkEpoch08 && !document.hidden && navigator.onLine!==false && branchLinkContextCurrent(context);
  const panel=$("#joinDecision769");
  const box=$("#branchLinkVerification");
  const action=$("#branchLinkAction");
  const status=$("#branchLinkStatus");
  box.hidden=true;
  panel.hidden=true;
  panel.replaceChildren();
  action.hidden=false;
  action.disabled=true;
  status.textContent="연결 상태를 확인하고 있습니다.";
  try {
    const info=await joinChoices769(context.owner);
    if (!current()) return;
    panel.dataset.saved=info.saved?"yes":"legacy";
    const matches=info.choices.filter(item=>item.branchId===context.branchId);
    if (matches.length>1) throw Error("branch_ambiguous");
    const option=matches[0];
    if (option?.status==="unavailable") throw Error("branch_unavailable");
    status.textContent="";
    if (option?.status==="approved") {
      action.disabled=false;
      await connectSelectedBranchMember();
      return;
    }
    if (info.saved) {
      action.hidden=true;
      presentJoin769(panel,option||{branchId:context.branchId,label:"이용 지점",status:"none"},context.owner,current,true);
      return;
    }
    action.disabled=false;
    box.hidden=false;
    $("#branchLinkStatus").textContent="기존 수업이 있다면 등록한 번호로 연결을 요청하세요.";
    void readBranchReviewState();
  } catch {
    if (current()) {
      action.hidden=false;
      action.disabled=true;
      panel.hidden=false;
      panel.replaceChildren(joinButton769("지점 다시 확인","small-button",()=>{
        if(current()) selectBranchForMemberLink();
      }));
      status.textContent="지점 정보를 확인하지 못했습니다.";
    }
  }
}
// Signup contact is never a phone-verification claim. Even a match only creates an offer.
let joinRevision769 = 0;
let joinRequest769 = null;
let joinContactOwner769 = null;
let joinPaint769 = null;
let joinBusy769 = null;
function joinContactValue769() {
  const raw = ($("#joinMobile769")?.value || "").trim();
  if (!/^(?:01|\+?82[ -]?1)[0-9 -]+$/u.test(raw)) return "";
  const digits = raw.replace(/[ -]/gu,"").replace(/^\+?82(?=1)/u,"0");
  return /^01(?:0[0-9]{8}|[16789][0-9]{7,8})$/u.test(digits) ? digits : "";
}

function clearJoinPanels769() {
  for (const box of document.querySelectorAll("[data-joined-panel]")) {
    box.hidden = true;
    box.replaceChildren();
  }
}

function resetJoin769() {
  forgetExisting66();
  clearBranchDirectory797();
  recordsTicketSummary = null;
  discardMemberPayments819();
  recordsTicketRead = null;
  recordsPendingLink = "";
  selectedBranch06 = null;
  lastLinkedViewM03=null;
  joinRevision769++;
  refreshLinkedViewsM03();
  joinRequest769 = null;
  joinPaint769 = null;
  eraseCheck08($("#joinOffer769"));
  eraseCheck08($("#joinDecision769"));
  joinBusy769 = null;
  clearJoinPanels769();
  if ($("#joinMobile769")) $("#joinMobile769").value = "";
  if ($("#joinOffer769")) $("#joinOffer769").hidden = true;
  if ($("#joinReview769")) $("#joinReview769").hidden = true;
  if ($("#joinDecision769")) $("#joinDecision769").replaceChildren();
  if ($("#branchLinkModal") && !$("#branchLinkModal").hidden) {
    branchLinkSelectionRevision++;
    branchReviewReadSequence++;
    clearBranchLinkRecords();
    clearBranchLinkVerification();
    $("#branchLinkModal").hidden = true;
  }
}

function configureJoinPhone769() {
  const owner = phoneVerificationOwner();
  const phone = $("#joinMobile769");
  const required = !state.profile?.profileCompletedAt;
  if (!phone) return;
  if (joinContactOwner769?.authId !== owner.authId || joinContactOwner769?.profileId !== owner.profileId || !required) phone.value = "";
  joinContactOwner769 = owner;
  phone.disabled = !required;
  phone.required = required;
  $("#joinMobileRow769").hidden = !required;
}

function joinElement769(tag, label, css = "") {
  const node = document.createElement(tag);
  node.textContent = label;
  if (css) node.className = css;
  return node;
}

function joinButton769(label, css, callback) {
  const node = joinElement769("button",label,css);
  node.type = "button";
  node.addEventListener("click", callback);
  return node;
}

function joinViewer769(owner) {
  return memberOwnsSessionProfile(owner) && !$("#appScreen").hidden &&
    $("#identitySetupModal").hidden && identityProfileComplete() && state.member?.role === "member" && state.member?.status === "active";
}

async function joinChoices769(owner) {
  const meta = await owner.client.rpc("tn_options08", {}, {requireCurrentSession:true,retryAuth:false});
  if (!joinViewer769(owner) || meta?.profileId !== owner.profileId || typeof meta.saved !== "boolean"
    || !Array.isArray(meta.choices) || !meta.choices.every(row => row && typeof row.label === "string"
      && typeof row.branchId === "string" && row.branchId && ["none","offer","pending","approved","rejected","unavailable"].includes(row.status))) {
    throw new Error("review_unavailable");
  }
  if (new Set(meta.choices.map(row=>row.branchId)).size !== meta.choices.length)
    throw Error("branch_ambiguous");
  return meta;
}

function presentJoin769(el, entry, owner, current, modal = false) {
  const buttons = joinElement769("div","","join-buttons769");
  const message = joinElement769("p","","join-note769");
  message.setAttribute("role","status");
  const make = (label, action) => joinButton769(label,"small-button",action);
  const refresh = () => modal ? selectBranchForMemberLink() : void refreshJoin769();
  const title = entry.label || "이용 지점";
  el.hidden = false;
  el.replaceChildren(joinElement769("strong",title),message,buttons);
  if (entry.status === "none") return void checkBranch08(message,buttons,entry,owner,current,refresh);
  if (entry.status === "offer") {
    message.textContent = "기존 회원권과 수업 기록을 연결할까요? 담당자가 본인을 확인한 뒤 연결됩니다.";
    const submit = joinButton769("연결 요청","primary-button",async () => {
      if (!current() || joinBusy769 || submit.disabled) return;
      const lease = {};
      joinBusy769 = lease;
      submit.disabled = true;
      defer.disabled = true;
      message.textContent = "연결을 요청하고 있습니다.";
      try {
        const answer = await owner.client.rpc("tn_request_signup_review769", {target_branch_id:entry.branchId},
          {requireCurrentSession:true,retryAuth:false});
        if (!current()) return;
        if (answer?.branchId !== entry.branchId || answer.status !== "received") throw new Error("review_unavailable");
        recordsPendingLink = entry.branchId;
        if (modal) {
          selectBranchForMemberLink();
          void refreshJoin769();
        } else await refreshJoin769();
      } catch {
        if (!current()) return;
        message.textContent = "접수 여부를 확인하지 못했습니다. 먼저 상태를 확인해 주세요.";
        buttons.replaceChildren(make("상태 확인",refresh));
      } finally {
        if (joinBusy769 === lease) joinBusy769=null;
      }
    });
    const defer = make("나중에",()=>{
      if (!current() || joinBusy769) return;
      el.hidden=true;
      if (modal) $("#closeBranchLinkButton").click();
      else { $("#joinOffer769").hidden=!$("#joinOffer769").querySelector("article:not([hidden])"); void applyPendingOnboardingIntent(); }
    });
    buttons.append(submit,defer);
  } else {
    message.textContent = ({
      pending:"연결 요청을 보냈습니다. 지점 승인 후 기존 기록을 조회할 수 있습니다.",
      rejected:"지점에서 연결을 승인하지 않았습니다. 담당자에게 등록 정보를 확인해 주세요.",
      unavailable:"연결을 확인하려면 지점 담당자에게 문의해 주세요.",
      none:"이름과 등록 정보를 지점 담당자에게 확인해 주세요.",
    })[entry.status] || "기존 기록 조회가 승인됐습니다.";
    if (entry.status === "pending") buttons.append(make("상태 확인",refresh));
  }
}

let recordsPendingLink = "";
async function refreshRecordsAfterLink(branch) {
  const owner = phoneVerificationOwner();
  const member = state.member;
  const role = member?.role;
  const origin = member?.branchId;
  const valid = () => state.dataMode === "live" && member === state.member && member?.status === "active"
    && member.role === role && member.branchId === origin && memberOwnsSessionProfile(owner) && !document.hidden
    && (!branch || (role === "member" && branch === recordsBranch()));
  if (!valid()) return;
  await syncMemberTicketsFromServer();
  if (!valid()) return;
  await syncMemberLessonsFromServer(null, {force:true});
  if (valid()) renderActiveMemberView();
}


let selectedBranch06 = null;
// Only retain the already rendered read-only details. No live ticket or booking authority.
let lastLinkedViewM03=null;
function transientReadM03(error) {
  if (error?.status || error?.payload?.code) return false;
  return ["server_request_timeout","server_connection_failed"].includes(error?.code);
}
function restoreLinkedViewM03(owner,branch,current) {
  const saved=lastLinkedViewM03;
  if (!saved || !current() || document.hidden || saved.member!==state.member ||
      saved.branch!==branch || saved.id!==selectedBranch06?.id ||
      (branch && branch!==saved.id) || selectedBranch06.owner!==owner.profileId ||
      !memberOwnsSessionProfile(saved.owner)) {
    lastLinkedViewM03=null;
    return;
  }
  for (const [panel,details] of saved.panels) {
    if (!panel.isConnected || !details) continue;
    panel.append(joinElement769("p","이전 조회 기록입니다. 최신 내용은 다시 확인해 주세요.","join-note769"),details);
    panel.hidden=false;
  }
}

function linkedRows06(entry, rows) {
  return entry.status === "approved" && rows?.branchId === entry.branchId && rows.status === "linked"
    && (rows.branch_id === undefined || rows.branch_id === entry.branchId)
    && ["tickets","lessons"].every(key => Array.isArray(rows[key])
      && rows[key].every(row => row && typeof row==="object" && !Array.isArray(row)
        && (row.branchId === undefined || row.branchId === entry.branchId)
        && (row.branch_id === undefined || row.branch_id === entry.branchId)));
}

function presentBranch06(packages, owner, current) {
  if (!current()) return;
  const active = packages.find(p => p.branchId === selectedBranch06?.id && selectedBranch06.owner === owner.profileId)
    || packages.find(p => p.branchId === state.member?.branchId) || packages[0];
  selectedBranch06 = active ? {owner:owner.profileId, id:active.branchId} : null;
  renderApproved769(active ? [active] : []);
  lastLinkedViewM03=active && active.branchId ? {
    owner,member:state.member,branch:state.member?.branchId,id:active.branchId,
    panels:Array.from(document.querySelectorAll("[data-joined-panel]"),
      panel=>[panel,panel.querySelector("details.join-records769")])
  } : null;
  if (packages.length >= 2) linkedBranchPicker92(packages,owner,current,active);
}

// A failed or removed linked branch never implies consent to open a different one.
function linkedBranchPicker92(packages, owner, current, active = null) {
  for (const node of document.querySelectorAll("[data-joined-panel]")) {
    const label = joinElement769("label","이용 지점 ");
    const picker = document.createElement("select");
    picker.style.cssText = "min-height:44px;max-width:100%;font-size:16px";
    if (!active) {
      const placeholder = new Option("다른 지점 선택", "");
      placeholder.disabled = true;
      picker.add(placeholder);
    }
    for (const item of packages) picker.add(new Option(item.label,item.branchId));
    picker.value = active?.branchId || "";
    picker.addEventListener("change", () => {
      if (!current() || !picker.isConnected || document.hidden || node.hidden || navigator.onLine === false) return;
      const next = packages.find(item => item.branchId === picker.value);
      if (!next) return;
      selectedBranch06 = {owner:owner.profileId,id:next.branchId};
      if (!active) {
        // Re-read both approval and records instead of displaying the old package.
        lastLinkedViewM03=null;
        void refreshJoin769(selectedBranch06);
        return;
      }
      presentBranch06(packages,owner,current);
      if (joinPaint769?.partial) joinedNotice769(joinPaint769.partial,current,true);
      void refreshRecordsAfterLink(next.branchId);
      refreshLinkedViewsM03();
    });
    label.append(picker);
    node.prepend(label);
  }
}


function renderApproved769(packages) {
  for (const node of document.querySelectorAll("[data-joined-panel]")) {
    node.replaceChildren();
    for (const entry of packages) {
      const item = joinElement769("details","","join-records769");
      item.open=true;
      item.append(joinElement769("summary",entry.label+" · 연결된 수업 기록 (조회용)"));
      const list = document.createElement("ul");
      const tickets=entry.records.tickets, lessons=entry.records.lessons;
      const status={scheduled:"예정",completed:"완료",cancelled:"취소",no_show:"불참",pending_change:"변경 대기"};
      if (node.dataset.joinedPanel !== "schedule") for(const ticket of tickets) {
        list.append(joinElement769("li",linkedTicketText769(ticket)));
      }
      if (node.dataset.joinedPanel !== "tickets") {
        const rows=lessons.slice().sort((a,b)=>String(a.date+" "+a.time).localeCompare(String(b.date+" "+b.time)));
        const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"}).format(new Date());
        const visible=node.dataset.joinedPanel==="home" ? rows.filter(l=>l.date>=today&&l.status==="scheduled").slice(0,3) : rows;
        for (const lesson of visible) {
          list.append(joinElement769("li",[lesson.date,String(lesson.time||"").slice(0,5),String(lesson.durationMinutes||0)+"분",status[lesson.status]||"기록"].join(" · ")));
        }
      }
      if (!list.childElementCount) list.append(joinElement769("li","현재 표시할 기록이 없습니다."));
      item.append(list);
      node.append(item);
    }
    node.hidden=!node.childElementCount;
  }
}

// Linked records are separate from the signed-in branch's live membership.
function memberLinkedRecordStateM03() {
  const view=joinPaint769;
  if (!view || view.member!==state.member || view.stamp!==joinRevision769 || view.branch!==state.member?.branchId ||
      !joinViewer769(view.owner)) return "unconfirmed";
  if (navigator.onLine===false || view.failure) return "error";
  if (view.loading) return "loading";
  if (view.approved) return "linked";
  if (view.pending) return "pending";
  return view.empty===true ? "empty" : "unconfirmed";
}

let linkedRenderQueuedM03=false;
function refreshLinkedViewsM03() {
  if (linkedRenderQueuedM03) return;
  linkedRenderQueuedM03=true;
  queueMicrotask(()=>{
    try {
      if (document.hidden || $("#appScreen")?.hidden) return;
      if (typeof renderMemberHomeOverview==="function") renderMemberHomeOverview();
      if (typeof renderDynamicMemberSchedule==="function" && $("#scheduleGrid")) renderDynamicMemberSchedule();
      if (typeof renderCurrentTicketPanel==="function") renderCurrentTicketPanel();
    } finally { linkedRenderQueuedM03=false; }
  });
}

function linkedTicketText769(ticket) {
  const raw = ticket.remaining;
  const count = typeof raw === "string" && /^\d+$/.test(raw.trim()) ? Number(raw) : raw;
  const known = Number.isSafeInteger(count) && count >= 0;
  const state = window.TennisNoteTicketState?.classify?.({ ...ticket, remaining: known ? count : null })?.state;
  const label = ({ expired:"만료", exhausted:"모두 사용", cancelled:"취소", refunded:"환불",
    pending_payment:"결제 대기", voided:"무효", upcoming:"사용 예정", current:"이용 중",
    held:"이용 보류", paused:"휴회", unknown:"상태 확인 필요" })[state];
  const dates = [ticket.startsOn,ticket.expiresOn].filter(Boolean).join(" ~ ");
  return ["회원권", label, known ? `잔여 ${count}회` : "잔여 횟수 확인 필요", dates].filter(Boolean).join(" · ");
}

function joinedNotice769(message,current,retry=false) {
  for (const box of document.querySelectorAll("[data-joined-panel]")) {
    const note=joinElement769("p",message,"join-note769");
    note.setAttribute("role","status");
    box.append(note);
    if (retry) box.append(joinButton769("다시 확인","small-button",()=>{
      if (current() && box.isConnected && !box.hidden) void refreshJoin769();
    }));
    box.hidden=false;
  }
}

async function refreshJoin769(recovery = null) {
  const owner=phoneVerificationOwner();
  const stamp=++joinRevision769;
  const member=state.member;
  const branch=member?.branchId;
  const current=()=>stamp===joinRevision769 && state.dataMode==="live" && state.member===member
    && member?.branchId===branch && joinViewer769(owner);
  if (lastLinkedViewM03 && (lastLinkedViewM03.member!==member || lastLinkedViewM03.branch!==branch)) {
    selectedBranch06=null;
    recordsPendingLink="";
    lastLinkedViewM03=null;
  }
  const root=$("#joinOffer769");
  clearJoinPanels769();
  root.replaceChildren();root.hidden=true;
  joinPaint769=null;
  refreshLinkedViewsM03();
  if (!current() || document.hidden) { lastLinkedViewM03=null; return; }
  if (navigator.onLine===false) {
    lastLinkedViewM03=null;
    joinPaint769={owner,member,branch,stamp,failure:"offline"};
    joinedNotice769("인터넷 연결 후 기존 회원권을 다시 확인해 주세요.",current,true);
    return;
  }
  joinPaint769={owner,member,branch,stamp,loading:true};
  restoreLinkedViewM03(owner,branch,current);
  joinedNotice769("기존 회원권을 확인하고 있습니다.",current);
  const approved=[];
  const failed=[];
  let stage="options";
  try {
    const info=await joinChoices769(owner);
    if(!current())return;
    stage="display";
    if (lastLinkedViewM03 && !info.choices.some(row=>row.branchId===lastLinkedViewM03.id && row.status==="approved")) {
      lastLinkedViewM03=null;
      clearJoinPanels769();
    }
    for(const entry of info.choices) {
      if (entry.status==="approved") {
        let rows;
        try {
          rows=await owner.client.rpc("tn_read_my_linked_branch_records",{target_branch_id:entry.branchId},
            {requireCurrentSession:true,retryAuth:false});
        } catch (error) {
          if(!current())return;
          const retryable=transientReadM03(error);
          if (!retryable && lastLinkedViewM03?.id===entry.branchId) {
            lastLinkedViewM03=null;
            clearJoinPanels769();
          }
          failed.push({id:entry.branchId,reason:"records",retryable});
          continue;
        }
        if(!current())return;
        if(!linkedRows06(entry,rows)) {
          if (lastLinkedViewM03?.id===entry.branchId) {
            lastLinkedViewM03=null;
            clearJoinPanels769();
          }
          const gone=rows?.branchId===entry.branchId && rows?.status==="not_linked";
          failed.push({id:entry.branchId,reason:gone ? "stale-link" : "invalid-records"});
          continue;
        }
        approved.push({...entry,records:rows});
      } else if (entry.status==="unavailable") {
        failed.push({id:entry.branchId,reason:"unavailable"});
      } else {
        const card=joinElement769("article","","join-card769");
        root.append(card);root.hidden=false;
        presentJoin769(card,entry,owner,()=>current()&&card.isConnected&&!card.hidden);
      }
    }
    if (!current()) return;
    clearJoinPanels769();
    const selected=selectedBranch06?.owner===owner.profileId ? selectedBranch06.id : branch;
    const previouslySelected=selectedBranch06?.owner===owner.profileId && selectedBranch06.id;
    const recovered=recovery && recovery===selectedBranch06 && previouslySelected;
    const selectedFailure=failed.find(item=>item.id===selected)
      || (previouslySelected && !approved.some(item=>item.branchId===selected)
          ? {reason:"stale-link"} : null);
    // Never replace a failed selected branch with another branch's records.
    if (!selectedFailure) presentBranch06(approved,owner,current);
    else if (selectedFailure.retryable) restoreLinkedViewM03(owner,branch,current);
    else lastLinkedViewM03=null;
    const failure=(selectedFailure || failed[0])?.reason;
    const pending=info.choices.some(x=>x.status==="pending");
    if (pending && !recordsPendingLink) {
      const waiting = info.choices.filter(item => item.status === "pending");
      if (waiting.length === 1) recordsPendingLink = waiting[0].branchId;
    }
    // "none" can still start a separate identity review, so it cannot certify absence.
    const empty=!failure && !approved.length && !pending && info.choices.length===0;
    // Keep a retry for other branches without invalidating this selected read.
    const displayed = selected || selectedBranch06?.id;
    const partial = failure && !selectedFailure && displayed && selectedBranch06?.id===displayed
      && approved.some(item=>item.branchId===displayed) ? "일부 지점의 기존 기록을 확인하지 못했습니다." : "";
    joinPaint769={owner,member,branch,stamp,approved:!selectedFailure && approved.length>0,
      pending,failure:partial ? "" : failure,partial,empty};
    if (joinPaint769.approved && selectedBranch06?.id && recordsPendingLink === selectedBranch06.id) {
      recordsPendingLink = "";
      void refreshRecordsAfterLink(selectedBranch06.id);
    } else if (joinPaint769.approved && recovered && selectedBranch06?.id===recovered) {
      void refreshRecordsAfterLink(recovered);
    }
    if (failure) {
      const scope=selectedFailure ? "선택한 지점의 " : approved.length ? "일부 지점의 " : "";
      const reason=failure==="stale-link" ? "회원권 연결이 변경됐습니다. 연결 상태를 확인해 주세요."
        : failure==="unavailable" ? "회원권 연결을 확인할 수 없습니다. 지점에 문의해 주세요."
        : "기존 회원권을 불러오지 못했습니다.";
      joinedNotice769(partial || scope+reason,current,true);
      if (selectedFailure && approved.length) linkedBranchPicker92(approved,owner,current);
    } else if (pending && !approved.length) {
      for(const box of document.querySelectorAll("[data-joined-panel]")) {
        if (box.dataset.joinedPanel==="home") continue;
        box.replaceChildren(joinElement769("p","기존 회원권 연결은 지점 승인 대기 중입니다.","join-note769"));
        box.hidden=false;
      }
    }
  } catch (error) {
    if(!current())return;
    clearJoinPanels769();
    if (stage==="options" && transientReadM03(error)) restoreLinkedViewM03(owner,branch,current);
    else lastLinkedViewM03=null;
    root.replaceChildren();root.hidden=true;
    joinPaint769={owner,member,branch,stamp,approved:false,pending:false,failure:stage};
    joinedNotice769("기존 회원권을 불러오지 못했습니다.",current,true);
  } finally {
    if (stamp===joinRevision769) {
      if (!current() || document.hidden) {
        joinPaint769=null;
        lastLinkedViewM03=null;
        clearJoinPanels769();
        root.replaceChildren();root.hidden=true;
      } else {
        branchReturn797(owner,current);
      }
      refreshLinkedViewsM03();
    }
  }
}


function attachJoin769() {
  const update=()=>{if (state.profile?.profileCompletedAt && hasLiveMemberSession()) void refreshJoin769();};
  const modal=$("#branchLinkModal");
  const clear08=()=>{
    forgetExisting66();
    document.querySelectorAll("[data-existing66]").forEach(button => { button.hidden = true; });
    ++branchLinkSelectionRevision;
    ++branchReviewReadSequence;
    clearBranchDirectory797();
    showBranchReviewState("none");
    clearBranchLinkVerification();
    $("#branchLinkAction").disabled=true;
    $("#branchLinkStatus").textContent="";
    recordsTicketSummary = null;
    ++joinRevision769;
    lastLinkedViewM03=null;
    joinPaint769=null;
    ++checkEpoch08;
    refreshLinkedViewsM03();
    clearJoinPanels769();
    clearBranchLinkRecords();
    eraseCheck08($("#joinOffer769"));
    eraseCheck08($("#joinDecision769"));
  };
  const resume08=()=>{
    if (document.hidden || navigator.onLine===false) return;
    syncExisting66();
    update();
    if (modal && !modal.hidden && !branchDirectory797) void openBranchLinkModal({automatic:true});
  };
  if (modal) new MutationObserver(()=>{
    if (modal.hidden) {
      clearBranchDirectory797();
      clearBranchLinkRecords();
      clearBranchLinkVerification();
      eraseCheck08($("#joinDecision769"));
    }
  }).observe(modal,{attributes:true,attributeFilter:["hidden"]});
  window.addEventListener("tennisnote:access-invalidated",()=>{
    clear08();
    if (modal && !modal.hidden) closeAppModal("branchLinkModal");
  });
  window.addEventListener("pagehide",clear08);
  window.addEventListener("pageshow",event=>{if(event.persisted)resume08();});
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden) clear08();
    else resume08();
  });
  window.addEventListener("offline",clear08);
  window.addEventListener("online",resume08);
}

function eraseCheck08(panel) {
  if (!panel) return;
  for (const field of panel.querySelectorAll("input")) field.value = "";
  panel.replaceChildren();
  panel.hidden = true;
}

async function checkBranch08(message, buttons, entry, owner, current, refresh) {
  const read = async (submit, phone = null, withdraw = false) => {
    if (!current()) return;
    buttons.replaceChildren();
    message.textContent = submit ? "접수 결과 확인 중" : "접수 내역 확인 중";
    try {
      const result = await owner.client.rpc("tn_check08_member", {
        target_branch_id: entry.branchId, submit_request: submit, corrected_phone:phone, withdraw_request:withdraw
      }, {requireCurrentSession:true, retryAuth:false});
      if (!current()) return;
      if (result?.branchId !== entry.branchId) throw Error();
      if (result.state === "received" && /^[a-f0-9]{8}$/.test(result.receipt) && /^[a-f0-9]{8}$/.test(result.code)) {
        message.textContent = "확인 요청 접수 · 접수번호 " + result.receipt + " · 확인 코드 " + result.code + " · 지점에서 본인 확인 후 담당자에게 이 화면을 보여 주세요.";
        buttons.append(joinButton769("요청 취소","small-button",()=>void read(false,null,true)));
      } else if (result.state === "corrected") {
        message.textContent = "가입 번호 확인이 끝났습니다. 상태 확인을 눌러 연결을 요청해 주세요. 지점 승인 뒤 기록이 표시됩니다.";
      } else if (!submit && ["ready","returned","withdrawn"].includes(result.state)) {
        message.textContent = (result.state === "returned" ? "지점에서 재확인을 요청했습니다. " : result.state === "withdrawn" ? "접수를 취소했습니다. " : "가입은 완료됐습니다. ") +
          "지점에 등록한 이름과 번호를 확인해 주세요. 가입 번호가 다르면 정정할 번호를 입력하세요. 지점에서 대면 확인 후 가입용 번호만 수정합니다. 하루 최대 3회 접수, 정정 1회입니다.";
        const input = joinElement769("input","");
        input.type = "tel";
        input.autocomplete = "off";
        input.setAttribute("data-tn-draft-ignore","");
        input.placeholder = "정정할 번호 (선택)";
        input.setAttribute("aria-label","정정할 가입 번호");
        input.maxLength = 13;
        const send = joinButton769("지점에 확인 요청","primary-button",()=>{
          if (send.disabled || !current()) return;
          const digits = input.value.replace(/[ -]/g,"");
          if (digits && !/^01(0[0-9]{8}|[16789][0-9]{7,8})$/.test(digits)) {
            message.textContent = "휴대전화 번호를 확인해 주세요.";
            input.focus();
            return;
          }
          send.disabled = true;
          input.value = "";
          void read(true,digits || null);
        });
        buttons.append(input,send);
        return;
      } else throw Error();
    } catch {
      if (!current()) return;
      message.textContent = "접수 상태를 확인하지 못했습니다. 다시 조회하거나 지점에 문의해 주세요.";
    }
    buttons.append(joinButton769("상태 확인","small-button",refresh));
  };
  await read(false);
}
