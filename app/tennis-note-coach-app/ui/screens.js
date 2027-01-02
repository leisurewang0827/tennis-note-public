// 화면별 모달과 패널을 여닫는 함수들.
//
// DOM 을 직접 만진다. app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라
// 호출부는 예전과 같다.

function openCoachApp(showFromLogin = false) {
  if (!state.coach) return;
  setCoachAccessMessage("");
  $("#coachLoginLabel").textContent = `${state.coach.provider} 로그인 유지`;
  $("#coachName").textContent = state.coach.name;
  renderPersonAvatar($("#coachTopAvatar"), state.coach, "small");
  $("#coachLoginScreen").hidden = true;
  $("#coachAppScreen").hidden = false;
  document.body.dataset.screen = "coach-app";
  jumpToTop();
  const requestedView = new URLSearchParams(window.location.search).get("view");
  setView(showFromLogin ? "todayView" : requestedView || document.body.dataset.activeView || "todayView", { replaceHistory: true });
  window.setTimeout(showNoticeAfterLiveSync, 0);
  void syncCoachPaymentActivity();
}

function showNoticeIfNeeded() {
  if (!state.coach) {
    setNoticeDialogOpen(false);
    return;
  }
  const today = localDateKey();
  const activeNotices = activeNoticesForApp("coach");
  const hiddenToday = new Set(state.noticeHiddenDate === today
    ? [...(Array.isArray(state.noticeHiddenIds) ? state.noticeHiddenIds : []), state.noticeHiddenId].filter(Boolean)
    : []);
  const notice = activeNotices.find((item) => (
    !noticeSessionSeenIds.has(noticeAcknowledgementIdentity(item))
    && !window.TennisNoteRuntimeEnvironment?.hasNoticeAcknowledgement?.(item, "coach")
    && !(item.showOncePerDay && hiddenToday.has(item.id))
  ));
  if (!notice) {
    setNoticeDialogOpen(false);
    return;
  }
  const noticeIndex = activeNotices.findIndex((item) => item.id === notice.id);
  $("#noticeTitle").textContent = notice.title;
  $("#noticeBody").textContent = notice.body;
  $("#noticeMeta").textContent = `${noticeMetaText(notice)} · ${noticeIndex + 1}/${activeNotices.length}`;
  const noticeImage = $("#noticeImage");
  noticeImage.hidden = !notice.imageUrl;
  noticeImage.src = notice.imageUrl || "";
  noticeImage.alt = notice.imageAlt || notice.title;
  const noticeAction = $("#noticeAction");
  const safeActionUrl = /^https?:\/\//i.test(notice.actionUrl) ? notice.actionUrl : "";
  const hasAction = Boolean(safeActionUrl);
  noticeAction.hidden = !hasAction;
  noticeAction.href = hasAction ? safeActionUrl : "#";
  noticeAction.textContent = notice.actionLabel || "자세히 보기";
  $("#noticeDialog").dataset.noticeId = notice.id;
  setNoticeDialogOpen(true);
}

function openUserMode(event) {
  event?.preventDefault?.();
  sessionStorage.setItem(appModePreferenceKey, "member");
  sessionStorage.setItem("tennis-note-member-mode-transition", String(Date.now()));
  sessionStorage.removeItem("tennis-note-coach-mode-entry");
  saveSnapshot();
  const url = new URL(memberModeUrl(true, true, event), window.location.href).href;
  if (!window.TennisNoteModeTransition?.navigate(url, {
    from: "coach",
    to: "member",
    sourceView: document.body.dataset.activeView || "coachProfileView",
    targetView: "profileView",
    label: "회원 화면을 여는 중",
  })) window.location.replace(url);
}

async function openCoachNotificationTarget(data = {}, route = "today") {
  const sequence = (Number(state.notificationTargetSequence) || 0) + 1;
  state.notificationTargetSequence = sequence;
  const requestId = String(data.requestId || data.request_id || "").trim();
  if (requestId) {
    const matches = (state.makeupRequests || []).filter((item) => (
      String(item.serverRequestId || item.id || "") === requestId
    ));
    const request = matches.length === 1 ? matches[0] : null;
    const localId = typeof request?.id === "string" ? request.id.trim() : "";
    if (!localId || request.id !== localId || state.makeupRequests.filter((item) => item.id === localId).length !== 1) {
      showToast("알림의 요청을 확인하지 못했습니다. 다른 요청을 대신 열지 않습니다.");
      return false;
    }
    openMakeupApprovalModal(localId);
    return true;
  }

  const lesson = coachNotificationLesson(data);
  if (lesson) {
    const templateKey = String(data.templateKey || data.template_key || "").trim();
    if (route === "feedback" || templateKey === "coach_feedback_missing") {
      return openCoachNotificationRecordTarget(data, lesson, sequence);
    }
    if (route === "schedule") state.selectedFullScheduleDay = lesson.day || state.selectedFullScheduleDay;
    openLessonEditor(lesson.id);
    return true;
  }

  if (requestId || String(data.lessonId || data.lesson_id || "").trim()) {
    showToast("알림에 연결된 수업이나 요청을 찾지 못했습니다. 최신 레슨표를 다시 확인해 주세요.");
  }
  jumpToTop();
  return false;
}

async function toggleNativeCoachPush() {
  if (coachPushUiState.permission === "granted" && coachPushPreferenceEnabled()) {
    await disableNativeCoachPush().catch(() => {
      setCoachPushNotificationState("unknown", "알림 끄기 실패", "네트워크 연결을 확인한 뒤 다시 시도해 주세요.");
    });
    return;
  }
  if (coachPushUiState.permission === "denied") {
    showToast("휴대폰 설정에서 Tennis Note 알림을 허용한 뒤 다시 눌러 주세요.");
    return;
  }
  await enableNativeCoachPush();
}

function openTodayTaskTab(tab, shouldScroll = true) {
  if (tab === "makeup") tab = "changes";
  state.todayTaskTab = ["lessons", "changes", "records"].includes(tab === "makeup" ? "changes" : tab) ? (tab === "makeup" ? "changes" : tab) : "lessons";
  setView("todayView");
  renderAll();
  if (shouldScroll) {
    requestAnimationFrame(() => {
      document.querySelector("#todayView")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }
}

function toggleTodayTaskList(tab) {
  state.expandedTodayTasks = {
    ...(state.expandedTodayTasks || {}),
    [tab]: !isTodayTaskExpanded(tab),
  };
  renderAll();
}

function openCoachSettlement() {
  if (!ownReport797.valid()) { ownReport797.revoke(); showToast("지점과 코치 권한을 다시 확인해 주세요."); return; }
  if (document.body.dataset.activeView !== "membersView") setView("membersView", { pushHistory: true });
  state.coachSettlement = null;
  state.coachSettlementLoading = true;
  renderCoachSettlement();
  openCoachModal("coachSettlementModal");
  ensureCoachSettlementPolicyWatcher();
  void coachSettlementPolicyWatcher?.refresh();
  void syncCoachSettlementHistoryFromServer();
}

function closeCoachSettlementModal() {
  stopCoachSettlementPolicyWatcher();
  coachSettlementRequestSequence += 1;
  resetCoachSettlementHistory();
  renderCoachSettlementHistory();
  closeCoachModal("coachSettlementModal");
}

function openMemberDetail(memberId, groupName = "") {
  const member = findMemberDetail(memberId, groupName);
  if (!member) return;
  state.viewingMemberDetailId = memberId;
  state.viewingMemberGroupName = groupName;
  renderMemberDetailModal(member);
}

function closeMemberDetailModal() {
  closeCoachModal("memberDetailModal");
}

function openMakeupDetail(id) {
  state.focusedMakeupId = id;
  openMakeupApprovalModal(id);
}

function openLinkedLog(id) {
  const requests = state.makeupRequests.filter((item) => item.id === id);
  if (!id || requests.length !== 1) return false;
  const request = requests[0];
  const log = getMakeupLinkedLog(request);
  if (!log) {
    showToast("수업·회원 ID가 일치하는 연결 기록을 확인하지 못했습니다.");
    return false;
  }
  state.focusedLogId = log.id;
  state.todayTaskTab = "records";
  if (!$("#lessonEditModal")?.hidden) closeLessonEditor();
  renderAll();
  setView("todayView");
  requestAnimationFrame(() => {
    const selector = log ? `#todayRecordPanel [data-log-card="${log.id}"]` : "#todayRecordPanel";
    document.querySelector(selector)?.scrollIntoView({ behavior: "smooth", block: "center" });
  });
  return true;
}

function openLessonEditor(id) {
  const lesson = ensureCoachLessonRecord(id);
  if (!lesson) {
    showToast("수업이 취소되었거나 변경되었습니다. 레슨표를 다시 확인하세요.");
    return;
  }
  const lessonModal = $("#lessonEditModal");
  if (lessonModal) lessonModal.dataset.tnInputGuard = `coach-lesson-record:${id}`;
  state.coachQuickAdd = null;
  state.editingLessonId = id;
  state.editingMakeupId = null;
  state.writingLessonId = null;
  state.viewingCurriculumId = null;
  renderLessonEditModal();
  openCoachModal("lessonEditModal");
  if (lesson?.oneDayBooking) return;
  (completionParticipantsForLesson(lesson) || []).forEach((participant) => {
    if (participant.userId) void syncCoachMemberChart(participant.userId, participant.name || "회원");
  });
}

function closeLessonEditor(fromHistory = false) {
  window.TennisNoteOneDayFeedback?.unmount($("#lessonEditModalContent"));
  const lesson = state.editingLessonId ? ensureCoachLessonRecord(state.editingLessonId) : null;
  if (lesson && !lesson.oneDayBooking) delete lesson.scheduleEditDraft;
  state.editingLessonId = null;
  state.coachQuickAdd = null;
  state.editingMakeupId = null;
  state.writingLessonId = null;
  state.viewingCurriculumId = null;
  closeCoachModal("lessonEditModal", fromHistory);
}

function requestCloseLessonEditor() {
  const modal = $("#lessonEditModal");
  if (!modal || modal.hidden) return false;
  const closeTrigger = $("#lessonEditModal .lesson-completion-actions [data-cancel-schedule-edit]")
    || $("#lessonEditModal .lesson-detail-sheet-close")
    || $("#lessonEditModal [data-close-lesson-modal]");
  if (!closeTrigger?.isConnected) return false;
  closeTrigger.click();
  return true;
}

function coachReleasedAbsenceStatus(entitlementId, now = Date.now()) {
  const slot = state.releasedMakeupSlots.find(s => s.entitlementId === entitlementId);
  const entitlement = state.makeupEntitlements.find(e => e.id === entitlementId);
  if (!slot || !entitlement || !["open","booked"].includes(entitlement.status) || !canProcessLesson(slot)) {
    return { message:"불참 수업의 최신 상태와 담당 코치를 확인해 주세요." };
  }
  if (entitlement.futureLegacyAbsence === true && (slot.futureLegacyAbsence !== true
    || !coachPastAbsenceProofCurrent(entitlement.pastAbsenceProof, entitlement, slot)
    || slot.branchId !== entitlement.branchId || slot.sourceLessonId !== entitlement.sourceLessonId
    || slot.coachRoleId !== entitlement.coachRoleId || slot.lessonDate !== entitlement.originalDate
    || slot.time !== entitlement.originalTime || slot.durationMinutes !== entitlement.durationMinutes)) {
    return { message:"불참 수업의 최신 상태와 담당 코치를 확인해 주세요." };
  }
  const date = String(slot.lessonDate || "");
  const time = String(slot.time || "").slice(0,5);
  const start = /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time) ? Date.parse(`${date}T${time}:00+09:00`) : NaN;
  if (slot.historicalReleasedSlot || !Number.isFinite(start) || start <= now) return { message:"이미 시작했거나 지난 수업입니다." };
  const a = minutesFromTime(time), duration = Number(slot.durationMinutes);
  if (!Number.isFinite(a) || !Number.isSafeInteger(duration) || duration <= 0) return { message:"원래 수업 시간을 확인할 수 없습니다." };
  const occupied = state.liveLessons.some(other => {
    if (other.lessonDate !== date || other.coachRoleId !== slot.coachRoleId) return false;
    const b = minutesFromTime(other.time);
    return a < b + lessonDuration(other) && b < a + duration;
  });
  if (occupied) return { message:"같은 시간에 이미 다른 수업이 있습니다." };
  const policy = loadCoachSchedulePolicy();
  const coach = policy.coaches.find(c => String(c.roleId || c.id) === String(slot.coachRoleId));
  const canAdd = coach && date === coachWeekDateForDay(slot.day) && coachSlotAccess(coach, slot.day, time, Math.max(20, duration), policy).allowed;
  const canMove = slot.futureLegacyAbsence === true && entitlement.individualMoveProven === true
    && entitlement.status === "open" && !entitlement.bookedLessonId;
  return { slot, entitlement, canAdd, canMove, date, time, duration };
}

function openCoachReleasedAbsenceActions(id, trigger, showMove = false) {
  window.TennisNoteCoachAbsenceDialog?.open({
    trigger, showMove,
    read: () => coachReleasedAbsenceStatus(id),
    add: ({ date, slot, time }) => openCoachQuickAdd({ dataset: { date, day: slot.day, time, coachRoleId: slot.coachRoleId } }),
    restore: () => restoreCoachLessonAbsence(id),
    move: async (args) => {
      const response = await window.TennisNoteDataClient.rpc("tn_coach_move_open_absence", args);
      if (response?.ok !== true) return response;
      const refreshed = await syncCoachLessonsFromServer().catch(() => false);
      renderAll();
      return { ok: true, refreshed };
    },
    notify: showToast,
    refreshModal: refreshCoachModalState,
    minDate: localDateKey(),
  });
}

function openCoachPastAbsenceDetail(id, trigger) {
  const context = coachPastAbsenceDetailContext(id);
  if (!context) { showToast("불참 수업의 최신 상태와 담당 코치를 확인해 주세요."); return; }
  if (document.querySelector("#coachPastAbsenceDetail")?.open) return;
  const dialog = document.createElement("dialog");
  if (typeof dialog.showModal !== "function") { showToast("이 앱에서 불참 상세를 열 수 없습니다."); return; }
  dialog.id = "coachPastAbsenceDetail";
  dialog.setAttribute("aria-labelledby", "coachPastAbsenceDetailTitle");
  dialog.setAttribute("aria-describedby", "coachPastAbsenceReason");
  dialog.style.cssText = "width:min(calc(100% - 24px),28rem);border:1px solid var(--line,GrayText);box-sizing:border-box;padding:16px 16px calc(12px + env(safe-area-inset-bottom));margin:auto auto 0;border-radius:16px 16px 0 0;color:var(--ink,CanvasText);background:var(--paper,Canvas);color-scheme:inherit;max-height:85vh;overflow:auto";
  const makeup = context.groupOnly ? "" : context.historyOnly ? (context.closedStatus === "expired" ? "보강권 만료" : "보강권 취소") : context.entitlement.status === "booked" ? "보강 예약됨" : "보강 대기";
  dialog.innerHTML = `<header style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h2 id="coachPastAbsenceDetailTitle" style="margin:0;font-size:1.2rem">불참 수업 상세</h2><button type="button" data-coach-past-absence-close style="min-height:44px;min-width:44px">닫기</button></header>
    <p><strong>${escapeHtml(context.groupOnly ? "그룹 수업" : context.slot.member || "회원")}</strong><br>${escapeHtml(context.date)} · ${escapeHtml(context.time)} · 불참</p>
    <p id="coachPastAbsenceReason">이미 시작했거나 지난 수업입니다.</p>
    ${context.groupOnly ? `<ul>${context.members.map(member => `<li>${escapeHtml(member.name)} · ${escapeHtml(member.status)}</li>`).join("")}</ul>` : `<p>보강: ${escapeHtml(makeup)}</p>`}`;
  const correction = dialog.querySelector("details") || document.createElement("details");
  correction.className = "coach-absence-manage";
  correction.innerHTML = `<summary>원래 수업 변경</summary><p>지난 불참 정정은 관리자 웹에서 기존 관리자 로그인·지점 권한을 확인한 뒤 진행합니다.</p><button type="button" data-open-absence-admin hidden style="min-height:44px;width:100%">관리자 웹에서 정정</button><p data-absence-admin-message role="status"></p>`;
  if (!correction.isConnected) dialog.append(correction);
  const correctionButton = correction.querySelector("[data-open-absence-admin]");
  const correctionMessage = correction.querySelector("[data-absence-admin-message]");
  const handoffRole = String(state.coach?.role || "");
  correctionButton.hidden = !["admin", "coach"].includes(handoffRole);
  if (correctionButton.hidden) correctionMessage.textContent = "정정은 권한이 있는 관리자에게 요청해 주세요.";
  const handoffClient = window.TennisNoteDataClient;
  const handoffToken = handoffClient?.getSession?.()?.access_token || "";
  const handoffConfig = handoffClient?.loadConfig?.() || {};
  const handoffActor = String(state.liveProfileId || "");
  const handoffBranch = String(state.coach?.branchId || "");
  const handoffCoachRole = String(state.coach?.coachRoleId || "");
  let handoffOrigin = "";
  correctionButton.disabled = true;
  void window.TennisNoteAbsenceHandoff?.runtime?.(handoffClient, "coach").then((origin) => {
    handoffOrigin = origin;
    correctionButton.disabled = !origin || !handoffToken || !["admin", "coach"].includes(handoffRole) || state.coach?.role !== handoffRole;
  });
  correctionButton.onclick = () => {
    const current = coachPastAbsenceDetailContext(id);
    const resolvedPortal = window.TennisNoteRuntimeEnvironment?.resolvePortal?.("admin");
    const portal = handoffOrigin === "https://r4-absence-group-qa.tennisnote-admin-dev.pages.dev"
      && resolvedPortal?.ok === true && resolvedPortal.url === "https://tennisnote-admin-dev.pages.dev/"
      ? {ok: true, url: `${handoffOrigin}/`} : resolvedPortal;
    const config = handoffClient?.loadConfig?.() || {};
    if (!current || !["admin", "coach"].includes(handoffRole) || state.coach?.role !== handoffRole || window.TennisNoteDataClient !== handoffClient
      || !handoffToken || handoffClient?.getSession?.()?.access_token !== handoffToken || !handoffOrigin
      || !handoffActor || String(state.liveProfileId || "") !== handoffActor || !handoffBranch
      || String(state.coach?.branchId || "") !== handoffBranch || !handoffCoachRole || String(state.coach?.coachRoleId || "") !== handoffCoachRole
      || config.environment !== handoffConfig.environment || config.projectFingerprint !== handoffConfig.projectFingerprint || config.supabaseUrl !== handoffConfig.supabaseUrl) {
      correctionMessage.textContent = "현재 로그인과 원래 수업을 다시 확인해 주세요."; return;
    }
    try {
      const href = window.TennisNoteAbsenceHandoff.link(portal, {branchId: String(state.coach.branchId || ""), lessonId: String(current.slot.sourceLessonId || ""), date: current.date}, handoffOrigin);
      window.open(href, "_blank", "noopener,noreferrer");
      correctionMessage.textContent = "관리자 웹에서 기존 로그인·지점·잠금을 확인해 주세요.";
    } catch (_) { correctionMessage.textContent = "관리자 화면을 안전하게 열 수 없습니다. 원래 수업을 다시 확인해 주세요."; }
  };
  const closeButton = dialog.querySelector("[data-coach-past-absence-close]");
  dialog.addEventListener("close", () => {
    dialog.remove();
    refreshCoachModalState();
    const replacement = trigger?.isConnected ? trigger : [...document.querySelectorAll("[data-coach-past-absence-id]")]
      .find(element => element.dataset.coachPastAbsenceId === String(id) && !element.matches(":disabled") && element.getClientRects().length);
    const target = replacement || document.querySelector('button[data-view="fullScheduleView"]');
    target?.focus();
  }, { once: true });
  closeButton.onclick = () => dialog.close();
  (trigger?.closest?.("#r4ScopedCoachApp, .coach-shell") || document.body).append(dialog);
  dialog.showModal();
  refreshCoachModalState();
  closeButton.focus();
}

function openCoachQuickAdd(button) {
  const policy = loadCoachSchedulePolicy();
  const coach = policy.coaches.find((item) => String(item.roleId || item.id) === String(button.dataset.coachRoleId || ""));
  const access = coach && button.dataset.date === coachWeekDateForDay(button.dataset.day)
    ? coachSlotAccess(coach, button.dataset.day, button.dataset.time, 20, policy) : { allowed: false };
  if (!coach || !access.allowed) {
    showToast(access.reason === "holiday_locked"
      ? "휴무일에는 관리자만 수업을 등록할 수 있습니다."
      : "현재 근무 시간과 빈자리를 다시 확인해 주세요.");
    return;
  }
  state.editingLessonId = null;
  state.editingMakeupId = null;
  state.writingLessonId = null;
  state.viewingCurriculumId = null;
  state.coachQuickAdd = {
    branchId: state.coach.branchId,
    date: button.dataset.date,
    day: button.dataset.day,
    time: button.dataset.time,
    coachRoleId: button.dataset.coachRoleId,
    coachName: coach.name,
    kind: "regular",
    durationMinutes: 20,
    ticketId: "",
    note: "",
    validationMessage: "",
  };
  renderLessonEditModal();
  openCoachModal("lessonEditModal");
}

function openMakeupApprovalModal(id) {
  state.editingLessonId = null;
  state.writingLessonId = null;
  state.viewingCurriculumId = null;
  state.editingMakeupId = id || ownPendingMakeupRequests()[0]?.id || "__none__";
  renderLessonEditModal();
  openCoachModal("lessonEditModal");
}

function openLessonRecordWriter(id) {
  const firstLesson = recordableCoachLessons()[0];
  const targetId = id || firstLesson?.id || "__none__";
  const actor = { profileId: String(state.liveProfileId || ""), roleId: currentCoachRoleId(), branchId: String(state.coach?.branchId || "") };
  if (targetId !== "__none__" && !coachRecordWriterLesson(targetId, actor)) {
    showToast("해당 수업을 확인하지 못했습니다. 다른 수업을 대신 열지 않습니다.");
    return false;
  }
  state.editingLessonId = null;
  state.editingMakeupId = null;
  state.viewingCurriculumId = null;
  state.writingLessonId = targetId;
  state.writingLessonActor = actor;
  renderLessonEditModal();
  openCoachModal("lessonEditModal");
  return true;
}

async function completeLessonFromModal(id) {
  const lesson = ensureCoachLessonRecord(id);
  if (!lesson || !canProcessLesson(lesson) || lesson.completionSubmitting) return;
  if (!lessonOutcomeWindowOpen(lesson)) {
    lesson.validationMessage = lessonOutcomeGuardMessage();
    renderLessonEditModal();
    return;
  }
  const content = `${lesson.member} ${lesson.type} 수업 진행`;
  const participantResults = captureLessonChartDraft(id);
  const primaryResult = participantResults[0] || {};
  const existingLog = state.lessonLogs.find((item) => item.serverLessonId && item.serverLessonId === lesson.serverLessonId && item.status !== "확인 완료");
  const logId = existingLog?.id || `coach-complete-${Date.now()}`;
  const log = existingLog || {
    id: logId,
    serverLessonId: lesson.serverLessonId || "",
    serverJournalId: "",
    member: lesson.member,
    lesson: `${lesson.day} ${lesson.time} ${lesson.type}`,
    content,
    selfMemo: "회원 운동노트 미작성이어도 코치가 기록/차감 확인을 진행했습니다.",
    curriculumId: primaryResult.nextCurriculumId || "",
    nextCurriculumId: primaryResult.nextCurriculumId || "",
    coachComment: primaryResult.coachComment || "",
    participantResults,
    validationMessage: "",
    status: "확인 대기",
    curriculumRegistered: false,
    ticketDeducted: false,
  };
  Object.assign(log, {
    content,
    curriculumId: primaryResult.nextCurriculumId || "",
    nextCurriculumId: primaryResult.nextCurriculumId || "",
    coachComment: primaryResult.coachComment || "",
    participantResults,
    validationMessage: "",
  });
  const usesV2Participants = Array.isArray(lesson.v2Participants) && lesson.v2Participants.length > 0;
  const missingParticipant = participantResults.find((result) => (
    !result.coachComment
    || !result.nextCurriculumId
    || (usesV2Participants && (!result.userId || !result.ticketId))
  ));
  if (!participantResults.length || missingParticipant) {
    lesson.validationMessage = missingParticipant
      ? `${missingParticipant.name} 회원의 코치 코멘트와 다음 커리큘럼을 입력해 주세요.`
      : "수업 참여자와 회원권 연결을 확인해 주세요.";
    renderLessonEditModal();
    return;
  }
  const invalidParticipant = participantResults
    .map((result) => ({
      name: result.name,
      message: coachCommentValidationMessage({
        id: `${logId}:${result.userId}:${result.ticketId}`,
        member: result.name,
        coachComment: result.coachComment,
      }),
    }))
    .find((result) => result.message);
  if (invalidParticipant) {
    lesson.validationMessage = `${invalidParticipant.name}: ${invalidParticipant.message}`;
    renderLessonEditModal();
    return;
  }
  if (!existingLog) state.lessonLogs.unshift(log);
  lesson.validationMessage = "";
  lesson.completionSubmitting = true;
  const submit = activeViewField(`[data-complete-lesson-from-modal="${id}"]`);
  if (submit) {
    submit.disabled = true;
    submit.textContent = "저장 중";
  }
  const completed = await confirmLog(log.id, { skipDraft: true });
  lesson.completionSubmitting = false;
  if (!completed) {
    lesson.validationMessage = log.validationMessage || "완료 처리에 실패했습니다. 같은 화면에서 다시 시도해 주세요.";
    renderLessonEditModal();
    return;
  }
  delete state.lessonChartDrafts?.[id];
  saveSnapshot();
  window.TennisNoteInputGuard?.markSaved?.("#lessonEditModal");
  state.todayTaskTab = "lessons";
  state.focusedLogId = "";
  closeLessonEditor();
  renderAll();
  setView("todayView");
}

function filterCurriculumOptions(input) {
  const select = input?.closest("label")?.querySelector("select");
  if (!select) return;
  const selectedId = select.value || "";
  select.innerHTML = `<option value="">검색·선택</option>${curriculumOptions(selectedId, input.value, true)}`;
  if ([...select.options].some((option) => option.value === selectedId)) select.value = selectedId;
  renderCoachCurriculumSuggestions(input);
  updateCoachCurriculumDetailLink(input);
}

function openCurriculumDetail(id) {
  state.viewingCurriculumId = id;
  state.editingLessonId = null;
  state.editingMakeupId = null;
  state.writingLessonId = null;
  renderLessonEditModal();
  openCoachModal("lessonEditModal");
}

function toggleCurriculumFavorite(id) {
  id = canonicalCurriculumId(id);
  const favorites = new Set((state.favoriteCurriculums || []).map(canonicalCurriculumId));
  if (favorites.has(id)) favorites.delete(id);
  else favorites.add(id);
  state.favoriteCurriculums = [...favorites];
  renderCurriculums();
  saveSnapshot();
}


async function openCoachNotificationRecordTarget(data, lesson, sequence) {
  const actor = {
    profileId: String(state.liveProfileId || ""),
    roleId: currentCoachRoleId(),
    branchId: String(state.coach?.branchId || ""),
  };
  const serverId = String(lesson.serverLessonId || lesson.id || "");
  const targetDate = String(lesson.lessonDate || "");
  const unavailable = () => {
    showToast("알림의 수업을 안전하게 열지 못했습니다. 레슨표에서 해당 수업을 다시 확인해 주세요.");
    return false;
  };
  const sameActor = () => coachRecordWriterActorMatches(actor)
    && state.notificationTargetSequence === sequence;
  if (!sameActor() || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return unavailable();
  const parsedDate = new Date(`${targetDate}T12:00:00`);
  if (!Number.isFinite(parsedDate.getTime()) || localDateKey(parsedDate) !== targetDate) return unavailable();
  const offset = coachWeekOffsetForDate(parsedDate);
  if (!Number.isInteger(offset) || offset < coachScheduleMinWeekOffset || offset > coachScheduleMaxWeekOffset) return unavailable();
  const currentWeek = activeScheduleWeek();
  const moveWeek = targetDate < currentWeek.startDate || targetDate > currentWeek.endDate;
  if (moveWeek) {
    // Same product navigation as the normal week controls; date comes only from the authorized server lesson.
    state.selectedWeekIndex = offset;
    coachSchedulePreferenceTouched = true;
    coachScheduleV2WorkspaceCache = null;
    const synced = await syncCoachScheduleV2({ force: true }).catch(() => false);
    if (!synced || !sameActor() || activeWeekIndex() !== offset) return unavailable();
  }
  const workspace = scheduleV2CoachWorkspace();
  const fresh = workspace?.lessons?.find((item) => String(item.id || "") === serverId);
  if (!sameActor() || workspace?.branchId !== actor.branchId
    || workspace?.actor?.userId !== actor.profileId || workspace?.actor?.coachRoleId !== actor.roleId
    || !fresh || fresh.lessonDate !== targetDate || fresh.status === "cancelled") return unavailable();
  if (!(await authorizeCoachNotificationAction(data, { syncLessons: false })) || !sameActor()) return unavailable();
  const confirmed = coachNotificationLesson(data);
  if (!confirmed || String(confirmed.serverLessonId || confirmed.id || "") !== serverId
    || confirmed.lessonDate !== targetDate || !lessonAssignedToCurrentCoachForTasks(confirmed)
    || !coachRecordWriterLesson(confirmed.id, actor)) return unavailable();
  if (moveWeek) {
    state.selectedFullScheduleDay = confirmed.day || state.selectedFullScheduleDay;
    renderAll();
    setView("fullScheduleView");
  }
  if (!sameActor()) return unavailable();
  return openLessonRecordWriter(confirmed.id);
}
