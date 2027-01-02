// 코치 관련해 관리자가 누른 것을 처리하는 함수들.
//
// 화면을 읽고 서버를 부르고 상태를 바꾼다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function setCoachWorkBlocks(coachId, workBlocks, allCoaches = coaches) {
  const coach = allCoaches.find((item) => item.id === coachId);
  if (!coach) return;
  coach.workBlocks = workBlocks.map((block, index) => ({
    id: block.id || `${coachId}-preset-${index}`,
    days: block.days,
    start: block.start,
    end: block.end,
    label: block.label || "근무",
  }));
  const detail = getCoachAvailabilityDetail(coachId);
  coach.availableDays = detail.days;
  coach.availableStart = detail.start;
  coach.availableEnd = detail.end;
}

async function setCoachApproval(coachId, nextStatus, button) {
  const coach = coachForStaffEditKey(coachId);
  if (!coach?.serverRoleId) {
    showToast("실서버 코치 권한 정보를 다시 불러와 주세요.");
    return;
  }
  const disabling = nextStatus === "disabled";
  if (disabling && !window.confirm(`${coach.name}의 코치 승인을 해제할까요?\n\n회원 계정과 과거 수업·정산 기록은 유지되고 코치 모드만 중지됩니다.`)) return;
  const result = await invokeAdminAccountControl({
    action: "set_coach_status",
    coachRoleId: coach.serverRoleId,
    status: nextStatus,
  }, button, disabling ? "코치 승인을 해제했습니다." : "코치 승인을 다시 완료했습니다.");
  if (result && !disabling) {
    const refreshedCoach = coaches.find((item) => item.serverRoleId === coach.serverRoleId);
    if (refreshedCoach) openCoachStaffModal(coachStaffEditKey(refreshedCoach));
  }
}

function applyServerCoachSnapshot({
  serverUsers = [],
  serverCoachRoles = [],
  serverCoachAvailability = [],
  serverAuthLinks = [],
  serverAuthSwitches = [],
  serverSettlementTerms = [],
} = {}) {
  const usersById = new Map(serverUsers.map((user) => [user.id, user]));
  const authLinksByUserId = new Map();
  serverAuthLinks.forEach((link) => {
    const links = authLinksByUserId.get(link.user_id) || [];
    links.push(link);
    authLinksByUserId.set(link.user_id, links);
  });
  const availabilityByRoleId = new Map();
  serverCoachAvailability.forEach((availability) => {
    const rows = availabilityByRoleId.get(availability.coach_role_id) || [];
    rows.push(availability);
    availabilityByRoleId.set(availability.coach_role_id, rows);
  });
  const pendingAuthSwitchByUserId = new Map(
    serverAuthSwitches
      .filter((item) => item.status === "pending")
      .map((item) => [item.user_id, item]),
  );
  const settlementTermByCoachRoleId = new Map();
  const ambiguousCurrentTermRoles = new Set();
  const settlementToday = adminLocalDateKey(new Date());
  serverSettlementTerms.forEach((term) => {
    if (!term.coach_role_id || !["active", "scheduled", "ended"].includes(term.status)
      || !term.effective_from || term.effective_from > settlementToday
      || (term.effective_to && term.effective_to < settlementToday)) return;
    if (settlementTermByCoachRoleId.has(term.coach_role_id)) {
      settlementTermByCoachRoleId.delete(term.coach_role_id);
      ambiguousCurrentTermRoles.add(term.coach_role_id);
    } else if (!ambiguousCurrentTermRoles.has(term.coach_role_id)) {
      settlementTermByCoachRoleId.set(term.coach_role_id, term);
    }
  });
  const coachIdByRole = new Map();
  const orderedCoachRoles = [...serverCoachRoles].sort((left, right) => {
    const score = (role) => {
      const user = usersById.get(role.user_id) || {};
      const links = authLinksByUserId.get(role.user_id) || [];
      return Number(role.employment_status === "active") * 4
        + Number(role.status === "approved") * 2
        + Number(Boolean(user.auth_user_id || links.length));
    };
    return score(left) - score(right);
  });
  orderedCoachRoles.forEach((role, index) => {
    const coach = mergeServerCoachRole(role, index);
    const coachUser = usersById.get(role.user_id) || {};
    const authLinks = authLinksByUserId.get(role.user_id) || [];
    coach.accountLinked = Boolean(coachUser.auth_user_id || authLinks.length);
    coach.account = coach.accountLinked ? (coachUser.name || role.display_name || "가입 완료") : "회원가입 전";
    coach.phone = coachUser.phone || "";
    const coachPhone = normalizedMemberPhone(coach.phone);
    const coachName = normalizedCoachLinkName(coachUser.name || role.display_name);
    const loginCandidates = !coach.accountLinked && coachPhone && coachName
      ? serverUsers.filter((candidate) => {
        if (candidate.id === role.user_id || candidate.status !== "active" || candidate.merged_into_user_id) return false;
        const candidateLinks = authLinksByUserId.get(candidate.id) || [];
        return candidate.role === "member"
          && Boolean(candidate.auth_user_id || candidateLinks.length)
          && normalizedMemberPhone(candidate.phone) === coachPhone
          && normalizedCoachLinkName(candidate.name) === coachName;
      })
      : [];
    coach.loginCandidateUserId = loginCandidates.length === 1 ? loginCandidates[0].id : "";
    coach.loginCandidateCount = loginCandidates.length;
    coach.photoUrl = coachUser.profile_photo_url || coach.photoUrl || "";
    coach.serverUserId = role.user_id;
    coach.role = role.job_title || coach.role || "레슨";
    coach.bio = role.bio || "";
    coach.employmentStatus = role.employment_status || (role.status === "disabled" ? "ended" : "active");
    coach.employmentStartedOn = role.employment_started_on || "";
    coach.employmentEndedOn = role.employment_ended_on || "";
    coach.archivedAt = role.archived_at || "";
    coach.deletedAt = role.deleted_at || "";
    coach.authProviders = authProvidersFromLinks(authLinks);
    coach.authSwitch = pendingAuthSwitchByUserId.get(role.user_id) || null;
    coach.lastSignInAt = authLinks.map((link) => link.last_sign_in_at).filter(Boolean).sort().slice(-1)[0] || "";
    coach.approvalStatus = role.status || "pending";
    const availabilityRows = availabilityByRoleId.get(role.id) || [];
    coach.workBlocks = coachBlocksFromAvailability(availabilityRows, "available");
    coach.breakBlocks = coachBlocksFromAvailability(availabilityRows, "blocked");
    coachIdByRole.set(role.id, coach.id);
  });
  const liveCoachIds = new Set(coachIdByRole.values());
  replaceArray(coaches, coaches.filter((coach) => liveCoachIds.has(coach.id)));
  const savedSettlementRules = [...coachSettlementRules];
  replaceArray(coachSettlementRules, coaches.map((coach) => {
    const term = settlementTermByCoachRoleId.get(coach.serverRoleId);
    const savedRule = savedSettlementRules.find((rule) => rule.coach === coach.name);
    const baseRule = defaultCoachSettlementRule(coach, savedRule);
    const roleRate = Number(coach.settlementRate) > 1 ? Number(coach.settlementRate) / 100 : Number(coach.settlementRate);
    return {
      ...baseRule,
      currentTermUnavailable: Boolean(coach.serverRoleId && !term),
      method: term?.settlement_type || coach.settlementType || baseRule.method,
      ratio: term?.settlement_type === "ratio" ? Number(term.coach_rate) : (coach.settlementType === "ratio" ? roleRate : 0),
      hourly: term?.settlement_type === "hourly" ? Number(term.hourly_rate) : (coach.settlementType === "hourly" ? Number(coach.hourlyRate) : 0),
      cardBase: term?.settlement_basis === "actual_paid_inc_vat" ? "paid" : "cash",
      calculationMode: term?.settlement_calculation_mode || coach.settlementCalculationMode || baseRule.calculationMode,
      substitute: term?.substitute_policy || baseRule.substitute,
      effectiveFrom: term?.effective_from || baseRule.effectiveFrom,
      serverRoleId: coach.serverRoleId,
    };
  }));
  return { coachIdByRole, pendingAuthSwitchByUserId };
}

function addCoachStaffBlock(type) {
  const draft = coachStaffEditorState.draft;
  if (!draft) return;
  const title = type === "break" ? "Break" : "Work";
  const days = $$(`[data-coach-staff-${type}-day]:checked`).map((input) => input.value);
  const start = $(`#coachStaff${title}Start`)?.value || "";
  const end = $(`#coachStaff${title}End`)?.value || "";
  const label = $(`#coachStaff${title}Label`)?.value.trim() || (type === "break" ? "브레이크" : "근무");
  if (!days.length || !start || !end || timeToMinutes(start) >= timeToMinutes(end)) {
    coachStaffEditorState.message = "요일과 시작·종료 시간을 확인해주세요.";
    renderCoachStaffModal();
    return;
  }
  delete (coachStaffEditorState.workForms || {})[type];
  const target = type === "break" ? draft.breakBlocks : draft.workBlocks;
  const editingId = coachStaffEditorState.editingBlockType === type
    ? coachStaffEditorState.editingBlockId
    : "";
  const nextBlock = { id: editingId || `${type}-${Date.now()}`, days, start, end, label };
  if (editingId) {
    const index = target.findIndex((block) => block.id === editingId);
    if (index >= 0) target.splice(index, 1, nextBlock);
    else target.push(nextBlock);
  } else {
    target.push(nextBlock);
  }
  coachStaffEditorState.editingBlockType = "";
  coachStaffEditorState.editingBlockId = "";
  coachStaffEditorState.message = "변경사항이 있습니다. 아래 저장을 눌러 서버에 반영하세요.";
  renderCoachStaffModal();
}

function cancelCoachStaffBlockEdit() {
  delete (coachStaffEditorState.workForms || {})[coachStaffEditorState.editingBlockType];
  coachStaffEditorState.editingBlockType = "";
  coachStaffEditorState.editingBlockId = "";
  coachStaffEditorState.message = "";
  renderCoachStaffModal();
}

function removeCoachStaffBlock(type, blockId, allCoachStaffEditorState = coachStaffEditorState) {
  const draft = allCoachStaffEditorState.draft;
  if (!draft) return;
  if (type === "break") draft.breakBlocks = draft.breakBlocks.filter((block) => block.id !== blockId);
  else draft.workBlocks = draft.workBlocks.filter((block) => block.id !== blockId);
  if (allCoachStaffEditorState.editingBlockId === blockId) {
    allCoachStaffEditorState.editingBlockType = "";
    allCoachStaffEditorState.editingBlockId = "";
  }
  allCoachStaffEditorState.message = "삭제할 시간이 표시에서 빠졌습니다. 아래 저장을 눌러 서버에 반영하세요.";
  renderCoachStaffModal();
}

async function saveCoachStaff() {
  if (coachStaffEditorState.saving) return;
  if (coachStaffEditorState.tab === "settlement") return saveCoachSettlementPolicy();
  readCoachStaffPanel();
  const draft = coachStaffEditorState.draft;
  const client = window.TennisNoteDataClient;
  if (!draft || !adminApprovalReady() || !client?.rpc) {
    coachStaffEditorState.message = "관리자 로그인과 서버 연결을 확인해주세요.";
    renderCoachStaffModal();
    return;
  }
  if (!draft.name || (coachStaffEditorState.mode === "create" && !draft.phone)) {
    coachStaffEditorState.message = "이름과 휴대전화를 입력해주세요.";
    renderCoachStaffModal();
    return;
  }
  const branchId = activeOperationBranchId();
  if (!branchId || String(draft.branchId || "") !== branchId) {
    coachStaffEditorState.message = "현재 운영 지점과 코치 소속 지점을 다시 확인해주세요.";
    renderCoachStaffModal();
    return;
  }
  if (draft.settlement.method === "ratio" && (draft.settlement.ratio < 0 || draft.settlement.ratio > 100)) {
    coachStaffEditorState.message = "정산 비율은 0~100 사이로 입력해주세요.";
    renderCoachStaffModal();
    return;
  }
  if (draft.settlement.method === "hourly" && draft.settlement.hourly <= 0) {
    coachStaffEditorState.message = "시급을 입력해주세요.";
    renderCoachStaffModal();
    return;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.settlement.effectiveFrom || "")) {
    coachStaffEditorState.message = "정산 적용 시작일을 확인해주세요.";
    coachStaffEditorState.settlementDetailsOpen = true;
    renderCoachStaffModal();
    return;
  }
  const button = $("#saveCoachStaffButton");
  coachStaffEditorState.saving = true;
  if (button) { button.disabled = true; button.textContent = "저장 중"; }
  try {
    const schedulePolicyBeforeSave = liveSchedulePolicyPayload();
    const result = await client.rpc("tn_admin_save_coach_staff_v2", {
      target_record: coachStaffPayload(draft),
      expected_revision: draft.coachRoleId ? Number(draft.availabilityRevision) || 0 : null,
    });
    const coachRoleId = result?.coachRoleId || result?.coach_role_id || draft.coachRoleId;
    const refreshed = await refreshCoachStaffData();
    if (refreshed !== true) throw new Error("coach_staff_server_verification_failed");
    const saved = coaches.find((coach) => (
      coach.serverRoleId === coachRoleId
      && String(coach.branchId || "") === branchId
    ));
    if (!coachStaffServerMatches(saved, draft, adminLiveDataState.coachSettlementTerms)
      || !coachStaffFreshSettlementTermMatches(
        adminLiveDataState.coachSettlementTerms,
        coachRoleId,
        draft.settlement,
      )) {
      throw new Error("coach_staff_server_verification_failed");
    }
    updateActiveOperationProfileFromCurrent();
    const snapshotStatus = await syncLiveSchedulePolicyToServer(schedulePolicyBeforeSave);
    if (snapshotStatus === "conflict") {
      await loadLiveSchedulePolicyFromServer();
    }
    window.TennisNoteInputGuard?.markSaved?.("#coachStaffModal");
    closeCoachStaffModal();
    renderCoaches();
    if (state.view === "schedule") renderSchedule();
    showToast("코치·직원 정보가 서버에 저장되었습니다.");
  } catch (error) {
    const raw = `${error?.payload?.message || ""} ${error?.message || ""}`;
    coachStaffEditorState.message = raw.includes("tn_admin_save_coach_staff_v2") || raw.includes("PGRST202")
      ? "코치·직원 통합 DB 기능을 먼저 적용해주세요."
      : raw.includes("coach_staff_revision_conflict")
        ? "다른 화면에서 코치 정보가 먼저 수정되었습니다. 최신 내용을 다시 불러온 뒤 다시 수정해주세요."
      : raw.includes("server_verification")
        ? "저장은 요청됐지만 서버 재확인에 실패했습니다. 새로고침 후 확인해주세요."
        : `저장 실패: ${error?.payload?.code || error?.message || "server_error"}`;
    renderCoachStaffModal();
  } finally {
    coachStaffEditorState.saving = false;
    const current = $("#saveCoachStaffButton");
    if (current) { current.disabled = false; current.textContent = "저장"; }
  }
}

async function setCoachStaffState(targetState) {
  const draft = coachStaffEditorState.draft;
  const client = window.TennisNoteDataClient;
  if (!draft?.coachRoleId || !client?.rpc || operationsRole() !== "admin") return;
  const labels = { approved: "코치 승인", disabled: "승인 해제", ended: "근무 종료", archived: "목록에서 숨기기(보관)", restored: "근무 복원" };
  if (!window.confirm(`${draft.name} 코치를 ${labels[targetState] || targetState} 처리할까요?`)) return;
  try {
    await client.rpc("tn_admin_set_coach_staff_state", {
      target_coach_role_id: draft.coachRoleId,
      target_state: targetState,
      target_effective_on: new Date().toISOString().slice(0, 10),
    });
    await refreshCoachStaffData();
    const saved = coaches.find((coach) => coach.serverRoleId === draft.coachRoleId);
    const expectedApproval = ["approved", "restored"].includes(targetState) ? "approved" : "disabled";
    const expectedEmployment = targetState === "ended"
      ? "ended"
      : targetState === "archived"
        ? "archived"
        : "active";
    if (
      !saved
      || saved.approvalStatus !== expectedApproval
      || (saved.employmentStatus || "active") !== expectedEmployment
    ) {
      throw new Error("coach_staff_state_verification_failed");
    }
    updateActiveOperationProfileFromCurrent();
    const snapshotStatus = await syncLiveSchedulePolicyToServer();
    if (snapshotStatus === "conflict") await loadLiveSchedulePolicyFromServer();
    window.TennisNoteInputGuard?.markSaved?.("#coachStaffModal");
    closeCoachStaffModal();
    renderCoaches();
    if (state.view === "schedule") renderSchedule();
    const completion = targetState === "archived"
      ? "보관했습니다. 근무 중 목록에서 숨겨지고 종료·보관에서 복원할 수 있습니다."
      : targetState === "ended"
        ? "근무 종료했습니다. 신규 수업 배정에서 제외됩니다."
        : targetState === "restored"
          ? "근무 중으로 복원했습니다."
          : `${labels[targetState] || "상태 변경"} 완료`;
    showToast(completion);
  } catch (error) {
    coachStaffEditorState.message = `상태 변경 실패: ${error?.payload?.code || error?.message || "server_error"}`;
    renderCoachStaffModal();
  }
}

async function deleteCoachStaff() {
  const draft = coachStaffEditorState.draft;
  const client = window.TennisNoteDataClient;
  if (!draft?.coachRoleId || !client?.rpc || operationsRole() !== "admin") return;
  if (!window.confirm(`${draft.name} 코치를 삭제할까요?\n현재 앱과 시간표에서는 제외하고 과거 수업·정산 기록은 보존합니다.`)) return;
  try {
    const result = await client.rpc("tn_admin_delete_coach_staff", {
      target_coach_role_id: draft.coachRoleId,
    });
    await refreshCoachStaffData();
    const saved = coaches.find((coach) => coach.serverRoleId === draft.coachRoleId);
    if (!saved?.deletedAt || saved.approvalStatus !== "disabled") {
      throw new Error("coach_staff_delete_verification_failed");
    }
    updateActiveOperationProfileFromCurrent();
    const snapshotStatus = await syncLiveSchedulePolicyToServer();
    if (snapshotStatus === "conflict") await loadLiveSchedulePolicyFromServer();
    window.TennisNoteInputGuard?.markSaved?.("#coachStaffModal");
    closeCoachStaffModal();
    renderCoaches();
    if (state.view === "schedule") renderSchedule();
    const futureCount = Number(result?.futureLessonCount) || 0;
    showToast(futureCount
      ? `코치를 삭제했습니다. 남은 예정 수업 ${futureCount}건은 재배정이 필요합니다.`
      : "코치를 삭제했습니다.");
  } catch (error) {
    coachStaffEditorState.message = `코치 삭제 실패: ${error?.payload?.code || error?.message || "server_error"}`;
    renderCoachStaffModal();
  }
}

async function saveCoachLaneOrder() {
  const client = window.TennisNoteDataClient;
  const branchId = activeOperationBranchId();
  if (!client?.rpc || !branchId || !coachLaneOrderEditorState.confirmed || !coachLaneOrderEditorState.revision) return;
  coachLaneOrderEditorState.saving = true;
  coachLaneOrderEditorState.message = "시간표 열 순서를 저장하는 중입니다.";
  renderCoachLaneOrderEditor();
  try {
    const saved = await client.rpc("tn_admin_save_coach_schedule_lane_order", {
      target_branch_id: branchId,
      target_role_ids: coachLaneOrderEditorState.roleIds,
      target_expected_revision: coachLaneOrderEditorState.revision,
      target_reason: "운영 설정 시간표 열 순서 변경",
    });
    if (!saved?.saved || !Array.isArray(saved.after)) throw new Error("coach_lane_order_save_verification_failed");
    const savedOrder = saved.after.map((item) => String(item.roleId));
    if (savedOrder.join("|") !== coachLaneOrderEditorState.roleIds.join("|")) {
      throw new Error("coach_lane_order_server_mismatch");
    }
    await refreshCoachStaffData();
    coachLaneOrderEditorState.roleIds = savedOrder;
    coachLaneOrderEditorState.baselineRoleIds = [...savedOrder];
    coachLaneOrderEditorState.revision = String(saved.revision || "");
    coachLaneOrderEditorState.confirmed = false;
    coachLaneOrderEditorState.message = "서버 저장 완료. 회원·코치·관리자 시간표에 같은 순서가 적용됩니다.";
    scheduleAdminOperationalCacheWrite();
    saveSnapshot();
    renderCoaches();
    showToast("시간표 열 순서를 저장했습니다.");
  } catch (error) {
    const raw = `${error?.message || ""} ${error?.payload?.message || ""}`;
    coachLaneOrderEditorState.confirmed = false;
    coachLaneOrderEditorState.message = /coach_lane_order_revision_conflict/i.test(raw)
      ? "다른 관리자가 먼저 변경했습니다. 서버 확인을 다시 눌러주세요."
      : `순서 저장 실패: ${error?.payload?.code || error?.message || "server_error"}`;
  } finally {
    coachLaneOrderEditorState.saving = false;
    renderCoachLaneOrderEditor();
  }
}

// 공개·비공개 연락처 대조는 서버 한 경로로 제한한다. 결과가 불분명한 연결은 같은 화면에서 다시 제출하지 않는다.
const coachSignupPending07 = new Set();
let closeCoachSignup07 = null;

function privateCoachReady07(coach) {
  return !!coach && !adminLocalPreviewMode && operationsRole() === "admin"
    && coach.accountLinked === false && Number.isInteger(coach.loginCandidateCount) && coach.loginCandidateCount >= 0 && coach.loginCandidateCount <= 1
    && coach.employmentStatus === "active" && coach.approvalStatus === "approved"
    && !coach.archivedAt && !coach.deletedAt && !!coach.serverUserId
    && !!coach.branchId && coach.branchId === activeOperationBranchId();
}

function reconcileCoachLogin(event, button) {
  if (!event.isTrusted) return;
  const row = button.closest("[data-coach-row]");
  const key = row?.dataset.coachRow;
  if (!key || button.closest("#coachRows") !== $("#coachRows")) return;
  const coach = coachForStaffEditKey(key);
  const client = window.TennisNoteDataClient;
  const profile = adminImportAuthState.profile;
  const subject = adminImportAuthState.user?.id;
  const actor = profile?.id;
  const branch = coach?.branchId;
  const role = coach?.serverRoleId;
  const owner = coach?.serverUserId;
  const name = coach?.name;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!privateCoachReady07(coach) || ![actor, subject, branch, role, owner].every(id => uuid.test(id))
      || key !== "role:" + role || !name || !client?.rpc || !client?.selectRows) {
    showToast("현재 지점과 코치 정보를 다시 확인해 주세요.");
    return;
  }
  const branchName = activeOperationBranchName();
  // Read the selected store before any session getter can copy a fallback into it.
  function storedSignup96() {
    try {
      if (client !== window.TennisNoteDataClient || !client.authStorageKey) return null;
      const mode = client.sessionPersistence();
      if (mode !== "local" && mode !== "session") return null;
      const store = mode === "session" ? window.sessionStorage : window.localStorage;
      const raw = JSON.parse(store.getItem(client.authStorageKey));
      if (typeof raw?.access_token !== "string" || !raw.access_token.trim()) return null;
      return { mode, session: raw };
    } catch { return null; }
  }
  const initial96 = storedSignup96();
  if (!initial96) return;
  const token = initial96.session.access_token;
  function currentSession96() {
    const now = storedSignup96();
    return now?.mode === initial96.mode && now.session.access_token === token ? now.session : null;
  }
  const args = { target_branch_id: branch, target_coach_role_id: role };
  const opts = { requireCurrentSession: true, retryAuth: false };
  const panel = button.closest('[data-settings-panel="coach"]');
  const view = button.closest('#settingsView');
  function current() {
    const session = currentSession96();
    return client === window.TennisNoteDataClient && token && session?.access_token === token
      && (client.sessionSubject?.(session) || session.user?.id) === subject
      && (!session.user?.id || session.user.id === subject)
      && adminImportAuthState.user?.id === subject && !adminImportAuthState.loading
      && adminImportAuthState.profile === profile && profile.id === actor
      && (!profile.auth_user_id || profile.auth_user_id === subject)
      && (!profile.status || profile.status === "active") && adminApprovalReady()
      && privateCoachReady07(coach) && coachForStaffEditKey(key) === coach
      && coach.serverRoleId === role && coach.serverUserId === owner && coach.name === name
      && coach.branchId === branch && activeOperationBranchName() === branchName
      && !!branchName && branchName !== "전체 지점"
      && state.view === "settings" && state.settingsTab === "coach"
      && !document.hidden && navigator.onLine && view?.classList.contains("is-active")
      && panel?.contains(row) && row.contains(button) && row.dataset.coachRow === key
      && button.isConnected && !button.closest("[hidden]") && !button.disabled
      && !document.querySelector("#coachStaffModal:not([hidden])");
  }
  return openCandidate();
  async function openCandidate() {
    if (!current()) return;
    if (closeCoachSignup07) {
      const expanded = button.getAttribute("aria-expanded") === "true";
      closeCoachSignup07();
      if (expanded) return;
    }
    const area = document.createElement("div");
    area.className = "coach-signup07-panel";
    area.dataset.tnDraftIgnore = "true";
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    const choose = document.createElement("button");
    choose.type = "button";
    choose.hidden = true;
    choose.className = "small-button";
    choose.textContent = "일치 계정 선택";
    area.append(status, choose);
    row.append(area);
    button.setAttribute("aria-expanded","true");
    button.textContent = "닫기";
    const controller = new AbortController();
    const signal = controller.signal;
    let version = "";
    let sending = false;
    function close() {
      if (signal.aborted) return;
      controller.abort();
      observer.disconnect();
      clearInterval(timer);
      version = "";
      area.remove();
      button.textContent = coachSignupPending07.has(role) ? "연결 상태 확인" : "가입 계정 확인";
      button.setAttribute("aria-expanded","false");
      if (closeCoachSignup07 === close) closeCoachSignup07 = null;
    }
    closeCoachSignup07 = close;
    const active = () => closeCoachSignup07 === close && current() && area.parentElement === row;
    const expires = performance.now() + 15000;
    const currentCandidate = () => active() && performance.now() < expires;
    const check = () => { if (!active() || (!sending && performance.now() >= expires)) close(); };
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") { close(); button.focus(); }
    }, {signal});
    const observer = new MutationObserver(check);
    observer.observe(view,{subtree:true,attributes:true,attributeFilter:["hidden","class"],childList:true});
    const timer = setInterval(check,500);
    for (const type of ["pagehide", "offline"]) window.addEventListener(type, close, {signal});
    window.addEventListener("storage", e => {
      if (e.key === null || e.key === client.authStorageKey || e.key === client.authPersistenceKey) close();
    }, {signal});
    document.addEventListener("visibilitychange",close,{signal});
    const matches = dto => dto?.ok === true && dto.approvalStatus === "approved" && dto.branchId === branch && dto.coachRoleId === role;
    const read = () => client.rpc("tn_admin_coach_signup_candidate787", args, opts);
    const uncertain = "연결 결과를 확인하지 못했습니다. 다시 연결하지 말고 목록을 새로고침해 주세요.";
    const hold = "연결할 계정을 확인할 수 없습니다. 지점과 가입 정보를 확인해 주세요.";
    const linked = dto => matches(dto) && dto.state === "linked";
    const validVersion = dto => matches(dto) && dto.state === "candidate"
      && typeof dto.matchVersion === "string" && /^[0-9a-f]{64}$/.test(dto.matchVersion)
      && Object.keys(dto).every(k => ["ok","approvalStatus","state","branchId","coachRoleId","matchVersion"].includes(k));
    async function syncLinked() {
      const updated = await refreshCoachStaffData({
        current: active,
        accept: (roles, users, links) => {
          const targets = roles.filter(r => r.id === role);
          const saved = targets[0];
          const user = users.find(u => u.id === saved?.user_id);
          return targets.length === 1 && saved.branch_id === branch
            && saved.status === coach.approvalStatus && saved.employment_status === "active"
            && !saved.archived_at && !saved.deleted_at && uuid.test(saved.user_id) && saved.user_id !== owner
            && user?.status === "active" && user.role === "coach" && !user.merged_into_user_id
            && !!(user.auth_user_id || links.some(l => l.user_id === saved.user_id));
        },
      });
      if (!updated || closeCoachSignup07 !== close) return false;
      const now = currentSession96();
      if (client !== window.TennisNoteDataClient || now?.access_token !== token
          || profile !== adminImportAuthState.profile || profile.id !== actor || !adminApprovalReady()
          || subject !== adminImportAuthState.user?.id || branch !== activeOperationBranchId()
          || document.hidden || !area.isConnected || state.view !== "settings" || state.settingsTab !== "coach") return false;
      const refreshed = coachForStaffEditKey(key);
      if (!refreshed?.accountLinked || refreshed.serverUserId === owner || refreshed.branchId !== branch
          || refreshed.approvalStatus !== "approved") return false;
      coachSignupPending07.delete(role);
      close();
      renderCoaches();
      showToast("코치의 계정 연결 상태를 확인했습니다.");
      return true;
    }
    status.textContent = "가입 계정을 확인하고 있습니다.";
    try {
      const dto = await read();
      if (!currentCandidate()) { close(); return; }
      if (linked(dto)) {
        coachSignupPending07.add(role);
        if (!(await syncLinked()) && active()) status.textContent = uncertain;
        return;
      }
      if (coachSignupPending07.has(role)) { status.textContent = uncertain; return; }
      if (!validVersion(dto)) {
        status.textContent = hold;
        return;
      }
      version = dto.matchVersion;
      status.textContent = "일치하는 가입 계정 1개 · 가입 화면에서 본인과 지점을 직접 확인하세요.";
      choose.hidden = false;
    } catch {
      if (active()) status.textContent = "가입 계정을 조회하지 못했습니다. 잠시 후 다시 확인해 주세요.";
      return;
    }
    choose.addEventListener("click", async pick => {
      if (!pick.isTrusted || !active() || !version || sending || coachSignupPending07.has(role)) return;
      if (choose.disabled || !currentCandidate()) { close(); return; }
      choose.disabled = true;
      try {
        const latest = await read();
        if (!currentCandidate() || !validVersion(latest) || latest.matchVersion !== version
            || coachSignupPending07.has(role)) { close(); return; }
      } catch {
        close();
        return;
      } finally {
        choose.disabled = false;
      }
      if (!window.confirm("[" + branchName + "] " + name + " 코치와 선택한 가입자가 같은 사람임을 직접 확인했나요?\n연결하면 이 지점의 기존 수업에 접근할 수 있습니다.")) return;
      if (!currentCandidate() || !version || sending || coachSignupPending07.has(role)) { close(); return; }
      sending = true;
      choose.hidden = true;
      status.textContent = "연결 결과를 확인하고 있습니다.";
      try {
        const op = crypto.randomUUID();
        coachSignupPending07.add(role);
        const dto = await client.rpc("tn_admin_connect_coach_signup787", {
          ...args, expected_match_version:version, confirmed_same_person:true, target_operation_id:op,
        }, opts);
        version = "";
        if (!active()) return;
        if (!matches(dto) || dto.linked !== true || dto.operationId !== op || typeof dto.idempotent !== "boolean") throw new Error();
        const fresh = await read();
        if (!active()) return;
        if (!linked(fresh) || !await syncLinked()) throw new Error();
      } catch {
        version = "";
        if (active()) status.textContent = uncertain;
      }
    }, {signal});
  }
}

function coachSettlementPolicyMarkup(draft) {
  const control = coachStaffEditorState.policyControl;
  const ready = control?.draft === draft && control.status === "ready" && !control.busy && !control.checking;
  const head = control?.currentHead || control?.head;
  const current = head ? `${window.TennisNoteSettlementPolicy.basisLabel(head.normalBasis)} · VAT 제외 · 기준 v${head.revision}` : "서버 기준 확인 중";
  const history = control?.history || [];
  return `<section class="coach-staff-settlement-policy" aria-label="미확정 정산 기준">
    <p><strong>현재 서버 기준</strong> <span id="coachStaffPolicyCurrentBasis">${escapeHtml(current)}</span></p>
    <label class="form-field"><span>일반결제 정산 기준</span>
      <select id="coachStaffSettlementNormalBasis" ${!ready ? "disabled" : ""}>
        <option value="historical_cash" ${draft.settlement.normalBasis !== "pg_actual_paid" ? "selected" : ""}>일반결제 현금가 · 할인결제 실결제</option>
        <option value="pg_actual_paid" ${draft.settlement.normalBasis === "pg_actual_paid" ? "selected" : ""}>일반·할인결제 모두 실결제</option>
      </select>
    </label>
    <p class="coach-staff-inline-note">선택한 금액에서 부가세를 한 번 제외합니다. 할인결제는 PG가 확인한 최종 실결제액을 사용합니다.</p>
    <p class="coach-staff-inline-note">이 기준은 기존·신규 미확정 정산 모두에 즉시 적용됩니다. 아래 비율·시급·계산방법·대타의 적용일과 구분됩니다. 확정·지급 내역은 보존합니다.</p>
    <button type="button" class="small-button" data-preview-settlement-policy ${!ready ? "disabled" : ""}>변경 영향 확인</button>
    <p id="coachStaffPolicyLiveStatus" role="status" aria-live="polite">${escapeHtml(control?.message || (!draft.coachRoleId ? "코치·직원을 먼저 등록한 뒤 정산 기준을 설정해 주세요." : "서버 기준을 확인 중입니다."))}</p>
    ${control?.preview?.state === "UNCONFIRMED" ? `<p><strong>선택 월 미확정 예상</strong> ${Number(control.preview.beforeAmount).toLocaleString("ko-KR")}원 → ${Number(control.preview.afterAmount).toLocaleString("ko-KR")}원</p>`
      : control?.preview?.state === "LOCKED" ? `<p>선택 월은 이미 확정됨 · 원래 ${Number(control.preview.lockedAmount).toLocaleString("ko-KR")}원 보존</p>`
      : control?.preview ? "<p>선택 월 정산 기준 확인 필요 · 임의 금액을 계산하지 않았습니다.</p>" : ""}
    ${control?.impact ? `<p>자료가 있는 월 ${Number(control.impact.knownMonths)}개 · 확정 잠금 ${Number(control.impact.lockedMonths)}개. 미확정 월도 결제 근거가 부족하면 확인 필요로 남습니다.</p>` : ""}
    ${history.length ? `<details><summary>기준 변경 이력</summary><ul>${history.map((h) => `<li>v${h.revision} · ${escapeHtml(window.TennisNoteSettlementPolicy.basisLabel(h.normalBasis))} · ${escapeHtml(h.savedAt)}</li>`).join("")}</ul></details>` : ""}
  </section>`;
}

function coachSettlementPolicyContext(draft) {
  const client = window.TennisNoteDataClient;
  return { client, actor: String(adminImportAuthState.profile?.id || ""), branch: activeOperationBranchId(),
    session: client?.getSession?.()?.access_token || "", month: state.billingMonth, draft };
}
function coachSettlementPolicyCurrent(ctx) {
  return ctx.month === state.billingMonth && coachStaffEditorState.draft === ctx.draft && operationsRole() === "admin" && adminApprovalReady()
    && ctx.client === window.TennisNoteDataClient && ctx.actor === String(adminImportAuthState.profile?.id || "")
    && ctx.branch === activeOperationBranchId() && ctx.branch === ctx.draft.branchId
    && ctx.session === (ctx.client?.getSession?.()?.access_token || "");
}

async function loadCoachSettlementPolicy(draft, previewOnly = false) {
  if (!draft?.coachRoleId) return;
  let control = coachStaffEditorState.policyControl;
  if (!control || control.draft !== draft) {
    control = { draft, status: "loading", message: "서버 정산 기준 확인 중", head: null, busy: false, uncertain: false };
    coachStaffEditorState.policyControl = control;
  }
  if (control.busy) return;
  const ctx = coachSettlementPolicyContext(draft);
  if (!coachSettlementPolicyCurrent(ctx)) return;
  control.actorContext = control.actorContext || ctx;
  if (!coachSettlementPolicyCurrent(control.actorContext)) return;
  const previewDraft = JSON.parse(JSON.stringify(draft.settlement));
  control.busy = true;
  try {
    const value = await ctx.client.rpc("tn_admin_settlement_policy_preview", {
      target_branch_id: ctx.branch, target_coach_role_id: draft.coachRoleId, target_actor_id: ctx.actor,
      target_normal_basis: draft.settlement.normalBasis || "historical_cash",
      target_terms: coachStaffPayload(draft).settlement, target_month: `${state.billingMonth}-01`,
    }, { requireCurrentSession: true, retryAuth: false });
    if (!coachSettlementPolicyCurrent(ctx) || coachStaffEditorState.policyControl !== control) return;
    const head = window.TennisNoteSettlementPolicy.policy(value.policy, { branchId: ctx.branch, coachRoleId: draft.coachRoleId });
    if (control.head && window.TennisNoteSettlementPolicy.token(control.head) !== window.TennisNoteSettlementPolicy.token(head)) {
      control.status = "conflict";
      control.message = "다른 화면에서 기준이 변경되었습니다. 입력은 보존했습니다. 창을 다시 열어 최신 기준과 비교해 주세요.";
      return;
    }
    if (!control.head) {
      // The editor changes the current policy; billingMonth only selects its impact/frozen preview.
      const term = coachSettlementCurrentServerTerm(value.terms, draft.coachRoleId);
      const serverSettlement = { ...coachSettlementTermDraft(term), normalBasis: head.normalBasis || "historical_cash" };
      const hasIntent = coachStaffEditorState.settlementDraftRestored
        || JSON.stringify(previewDraft) !== coachStaffEditorState.initialSettlement
        || JSON.stringify(draft.settlement) !== JSON.stringify(previewDraft);
      if (!hasIntent) draft.settlement = { ...serverSettlement };
      draft.availabilityRevision = head.roleRevision;
      coachStaffEditorState.settlementBaseline = { ...serverSettlement };
      control.cleanSettlement = JSON.stringify(serverSettlement);
      window.TennisNoteInputGuard?.markSavedSection?.("#coachStaffModal", "settlement", serverSettlement);
    }
    control.head = head; control.currentHead = head;
    control.history = value.history;
    control.impact = value.impact; control.preview = value.preview;
    control.previewInput = JSON.stringify([previewDraft, ctx.month, head.revision, head.termsFingerprint]);
    control.status = "ready";
    control.message = previewOnly ? "대상 월을 확인했습니다. 확정 내역은 보존하며 금액은 저장 후 서버 재계산으로 확인합니다." : "서버 기준을 확인했습니다.";
  } catch (_error) {
    if (coachSettlementPolicyCurrent(ctx) && coachStaffEditorState.policyControl === control) { control.status = "error"; control.message = "정산 기준을 확인하지 못했습니다. 입력은 보존했고 저장은 차단됐습니다."; }
  } finally {
    control.busy = false;
    if (coachSettlementPolicyCurrent(ctx) && coachStaffEditorState.policyControl === control) {
      if (coachStaffEditorState.tab === "settlement") renderCoachStaffModal();
      window.TennisNoteInputGuard?.saveDraft?.($("#coachStaffModal"));
    }
  }
}

async function saveCoachSettlementPolicy() {
  readCoachStaffPanel();
  const draft = coachStaffEditorState.draft;
  const control = coachStaffEditorState.policyControl;
  if (!draft || control?.draft !== draft || control.status !== "ready" || control.busy || control.uncertain) return;
  const ctx = control.actorContext;
  if (!ctx || !coachSettlementPolicyCurrent(ctx)) {
    control.status = "conflict"; control.message = "로그인·지점·조회 월이 변경됐습니다. 입력을 보존했습니다. 현재 권한으로 다시 확인해 주세요.";
    renderCoachStaffModal(); return;
  }
  if (control.previewInput !== JSON.stringify([draft.settlement, state.billingMonth, control.head.revision, control.head.termsFingerprint])) {
    await loadCoachSettlementPolicy(draft, true);
    control.message = "변경 영향과 예상 금액을 확인한 뒤 정산 기준 저장을 다시 눌러주세요.";
    renderCoachStaffModal(); return;
  }
  const savedSettlement = JSON.parse(JSON.stringify(draft.settlement));
  const terms = coachStaffPayload(draft).settlement;
  const request = { target_branch_id: ctx.branch, target_coach_role_id: draft.coachRoleId, target_actor_id: ctx.actor,
    expected_policy_revision: control.head.revision, expected_terms_fingerprint: control.head.termsFingerprint,
    target_normal_basis: draft.settlement.normalBasis, target_terms: terms,
    target_month: `${state.billingMonth}-01`, target_operation_key: `settlement-policy:${crypto.randomUUID()}` };
  control.watchGeneration = (control.watchGeneration || 0) + 1;
  control.busy = true; coachStaffEditorState.saving = true;
  control.message = "정산 기준 저장·재계산 확인 중";
  renderCoachStaffModal();
  try {
    const result = await ctx.client.rpc("tn_admin_save_settlement_policy", request, { requireCurrentSession: true, retryAuth: false });
    if (!coachSettlementPolicyCurrent(ctx) || coachStaffEditorState.policyControl !== control) return;
    const view = window.TennisNoteSettlementPolicy.validateView(result?.view, { branchId: ctx.branch, coachRoleId: draft.coachRoleId, settlementMonth: request.target_month });
    const p = window.TennisNoteSettlementPolicy.policy(view?.policy, { branchId: ctx.branch, coachRoleId: draft.coachRoleId });
    if (result.ok !== true || !Number.isSafeInteger(result.savedRevision) || result.savedRevision !== request.expected_policy_revision + 1
      || p.revision !== result.savedRevision || p.normalBasis !== request.target_normal_basis || !["UNCONFIRMED", "LOCKED", "REVIEW_REQUIRED"].includes(view.state)) throw Error("settlement_policy_readback_mismatch");
    if (view.state === "UNCONFIRMED") {
      const bound = view.projection?.sourceManifest?.basisPolicy;
      if (!bound || window.TennisNoteSettlementPolicy.token(bound) !== window.TennisNoteSettlementPolicy.token(p)) throw Error("settlement_policy_readback_mismatch");
      window.TennisNoteSettlementAdjustment.effectiveProjection(view.projection, { branchId: ctx.branch, coachRoleId: draft.coachRoleId, settlementMonth: request.target_month });
    }
    control.head = p; control.currentHead = p; control.cleanSettlement = JSON.stringify(savedSettlement);
    control.history = [{revision:p.revision,normalBasis:p.normalBasis,savedAt:p.savedAt}, ...(control.history || [])].slice(0,20);
    draft.availabilityRevision = p.roleRevision;
    coachStaffEditorState.settlementBaseline = { ...savedSettlement };
    window.TennisNoteInputGuard?.markSavedSection?.("#coachStaffModal", "settlement", savedSettlement);
    control.message = view.state === "UNCONFIRMED" ? "저장된 기준과 같은 버전의 미확정 정산을 확인했습니다."
      : view.state === "LOCKED" ? "기준은 저장했습니다. 선택 월은 이미 확정돼 원래 정산을 보존했습니다."
        : "기준은 저장했습니다. 결제·기간 근거가 부족한 정산은 확인 필요로 남습니다.";
    invalidateEffectiveSettlementPreview("정산 기준이 바뀌어 최신 금액을 다시 확인 중입니다.");
    if (state.view === "billing") await refreshEffectiveSettlementPreview(effectiveSettlementPreviewSignature());
    // Only the acknowledged settlement section is clean; basic/work and edits made in flight remain drafts.
  } catch (_error) {
    if (coachSettlementPolicyCurrent(ctx) && coachStaffEditorState.policyControl === control) {
      control.uncertain = true; control.status = "uncertain";
      control.message = "저장 결과를 확인하지 못했습니다. 자동 재저장하지 않습니다. 입력을 보존한 채 최신 서버 기준을 다시 확인해 주세요.";
    }
  } finally {
    control.busy = false;
    if (coachSettlementPolicyCurrent(ctx) && coachStaffEditorState.policyControl === control) {
      coachStaffEditorState.saving = false;
      renderCoachStaffModal();
      window.TennisNoteInputGuard?.saveDraft?.($("#coachStaffModal"));
    }
  }
}

function stopCoachStaffPolicyWatcher() {
  coachStaffEditorState.policyWatcher?.dispose(); coachStaffEditorState.policyWatcher = null;
}
function ensureCoachStaffPolicyWatcher() {
  const draft = coachStaffEditorState.draft;
  const control = coachStaffEditorState.policyControl;
  if (coachStaffEditorState.policyWatcher || !draft || !control?.head) return;
  const actorContext = control.actorContext;
  coachStaffEditorState.policyWatcher = window.TennisNoteSettlementPolicy.watch({
    client: () => window.TennisNoteDataClient,
    visible: () => !document.hidden && $("#coachStaffModal")?.hidden === false
      && coachStaffEditorState.tab === "settlement" && !control.busy && actorContext && coachSettlementPolicyCurrent(actorContext),
    scope: () => ({ branchId: draft.branchId, coachRoleId: draft.coachRoleId, settlementMonth: `${state.billingMonth}-01`,
      contextKey: JSON.stringify([adminImportAuthState.profile?.id, window.TennisNoteDataClient?.getSession?.()?.access_token, control.watchGeneration || 0]) }),
    stale(message) { if (!control.busy) {
      control.message = message; control.checking = true;
      const status = $("#coachStaffPolicyLiveStatus"); if (status) status.textContent = message;
      const save = $("#saveCoachStaffButton"); if (save) save.disabled = true;
    } },
    accept(view) {
      if (control.busy || view.policy.revision < control.head.revision) return;
      control.currentHead = view.policy; control.checking = false;
      if (window.TennisNoteSettlementPolicy.token(view.policy) !== window.TennisNoteSettlementPolicy.token(control.head)) {
        control.status = "conflict";
        control.message = "서버 기준이 변경됐습니다. 입력 중인 값과 원래 버전은 보존했습니다. 창을 다시 열어 비교해 주세요.";
      } else if (!control.uncertain && control.status === "ready") {
        control.message = control.cleanSettlement === JSON.stringify(draft.settlement) ? "저장된 기준과 현재 서버 버전이 같습니다." : "현재 서버 기준을 확인했습니다. 입력 중인 값은 아직 저장되지 않았습니다.";
      }
      const summary = $("#coachStaffPolicyCurrentBasis");
      if (summary) summary.textContent = `${window.TennisNoteSettlementPolicy.basisLabel(view.policy.normalBasis)} · VAT 제외 · 기준 v${view.policy.revision}`;
      const status = $("#coachStaffPolicyLiveStatus"); if (status) status.textContent = control.message;
      const save = $("#saveCoachStaffButton"); if (save) save.disabled = control.status !== "ready" || control.busy || control.uncertain;
    },
  });
}
