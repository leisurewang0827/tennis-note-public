// 코치 자신과 다른 코치를 다루는 함수들.
//
// 화면(DOM)을 직접 만지지 않고 서버도 부르지 않는다. 값을 받아 판정해 돌려준다.
// 일부는 app.js 에 남은 읽기 도우미를 부른다. 그 이름은 호출 시점에 해석되므로
// 동작에는 문제가 없다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function approvedCoachesFromAdmin() {
  try {
    const snapshot = readAdminSnapshot();
    const adminCoaches = Array.isArray(snapshot?.coaches) ? snapshot.coaches : [];
    const approved = adminCoaches
      .filter((coach) => (
        coach.status === "active"
        && coach.coachMode === "approved"
        && (coach.employmentStatus || "active") === "active"
        && !coach.archivedAt
        && !coach.deletedAt
        && coach.name !== "무인"
      ))
      .map((coach) => ({ id: coach.id, name: coach.name, role: coach.role || "레슨" }));
    if (approved.length) return approved;
  } catch {
    return [];
  }
  return [
    { id: "coach-no", name: "노 코치", role: "레슨" },
    { id: "coach-kang", name: "강 코치", role: "레슨" },
    { id: "coach-hwang", name: "황 코치", role: "레슨/보강" },
  ];
}

function adminCoachNameForCoachApp(lesson, snapshot) {
  const coach = (snapshot?.coaches || []).find((item) => item.id === lesson.coachId);
  return coach?.name || lesson.coach || "미지정 코치";
}

function coachOrder(id = "") {
  const order = ["coach-no", "coach-hwang", "coach-kang", "coach-park"];
  const index = order.indexOf(id);
  return index >= 0 ? index : order.length;
}

function coachFromLesson(lesson, policy) {
  const scheduleCoachName = lesson.isSubstitute && lesson.originalCoach
    ? lesson.originalCoach
    : lesson.coach;
  const roleId = String(lesson.originalCoachRoleId || lesson.coachRoleId || "");
  const key = coachKeyFromName(scheduleCoachName);
  return policy.coaches.find((coach) => String(coach.roleId || coach.id) === roleId)
    || policy.coaches.find((coach) => coach.id === key)
    || policy.coaches.find((coach) => coach.name === scheduleCoachName)
    || normalizeCoachPolicyItem({ id: key || scheduleCoachName, name: scheduleCoachName || "미지정 코치" });
}

function coachColorClass(name) {
  if (name.includes("노")) return "coach-color-no";
  if (name.includes("강")) return "coach-color-kang";
  if (name.includes("황")) return "coach-color-hwang";
  if (name.includes("박")) return "coach-color-park";
  return "coach-color-default";
}

function canUseCoachAppProfile(profile, coachRole) {
  return Boolean(profile?.id && coachRole?.status === "approved");
}

// Read once before the shared transition finishes. No new storage or authorization.
const memberSignupHint96 = (() => {
  try {
    const p = new URLSearchParams(window.location.search);
    const hints = p.getAll("signupBranch");
    if (window.location.hash || [...p.keys()].some(key => !["v", "view", "modeTransition", "signupBranch", "__tn_release"].includes(key))
      || p.getAll("modeTransition").length !== 1 || p.get("modeTransition") !== "1"
      || hints.length !== 1 || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(hints[0])) return "";
    const trip = JSON.parse(sessionStorage.getItem("tennis-note-mode-transition-v1"));
    const age = Date.now() - trip?.startedAt;
    return trip?.from === "member" && trip.to === "coach" && age >= 0 && age <= 30000
      && sessionStorage.getItem("tennis-note-coach-mode-entry") === "member-profile"
      && p.getAll("view").length === 1 && p.get("view") === trip.targetView ? hints[0] : "";
  } catch { return ""; }
})();

function memberModeUrl(openProfile = false, memberMode = true, event = null) {
  const params = new URLSearchParams({ v: "1.0.634" });
  if (memberMode && openProfile && memberSignupHint96
    && event?.type === "click" && event.currentTarget?.id === "userModeButton") {
    const p = new URLSearchParams(window.location.search);
    if (!window.location.hash && !p.has("mode") && !p.has("code") && !p.has("error")
      && p.getAll("signupBranch").length === 1 && p.get("signupBranch") === memberSignupHint96) {
      params.set("signupBranch", memberSignupHint96);
    }
  }
  if (memberMode) params.set("mode", "member");
  if (openProfile) params.set("view", "profileView");
  return `../tennis-note-member-app/index.html?${params.toString()}`;
}

function requestCoach(request) {
  if (request.coach) return request.coach;
  const exactMember = state.members.find((member) => member.name === request.member);
  if (exactMember?.coach) return exactMember.coach;
  const groupedMember = state.members.find((member) => member.name.includes(request.member));
  if (groupedMember?.coach) return groupedMember.coach;
  const requested = String(request.requested || "");
  return requested.includes("강") ? "강 코치" : requested.includes("황") ? "황 코치" : "노 코치";
}

function currentCoachProfile() {
  ensureMemberLists();
  const name = currentCoachName();
  return state.coachProfiles[name] || state.coachProfiles["노 코치"] || {};
}

// ── 아래는 2차 정리에서 app.js 에서 더 옮겨온 것들 ──

function scheduleV2CoachWorkspace() {
  return coachScheduleV2WorkspaceCache?.workspace || null;
}

async function syncCoachSchedulePreview() {
  if (await syncCoachScheduleV2()) {
    state.scheduleV2SyncError = "";
    return true;
  }
  return false;
}

function resetCoachScheduleLaunchView() {
  if (coachSchedulePreferenceTouched) return;
  state.selectedWeekIndex = 0;
  state.scheduleFilter = "mine";
  state.selectedFullScheduleDay = currentCoachScheduleDay();
}

function setCoachPushNotificationState(permission, status, detail) {
  coachPushUiState = { permission, status, detail };
  renderCoachPushNotificationSettings();
}

function resumeCoachScheduleToday(dayChanged = false) {
  if (document.body.classList.contains("modal-open") || state.coachQuickAdd
    || document.querySelector("dialog[open], input:focus, textarea:focus, select:focus, [contenteditable=true]:focus")) return false;
  const today = currentCoachScheduleDay();
  const changedWeek = activeWeekIndex() !== 0 || dayChanged;
  if (!changedWeek && state.selectedFullScheduleDay === today) return false;
  state.selectedWeekIndex = 0;
  state.selectedFullScheduleDay = today;
  renderFullSchedule();
  if (changedWeek) refreshSelectedCoachScheduleWeek();
  return changedWeek;
}

function navigateCoachView(viewId) {
  if (viewId === "fullScheduleView" && document.body.dataset.activeView !== viewId) resumeCoachScheduleToday();
  setView(viewId, { pushHistory: true });
}

async function markCoachLessonAbsent(id) {
  return processCoachAttendance(id, "absence", false);
}

async function processCoachNoShow(lessonId, deduct) {
  return processCoachAttendance(lessonId, "no_show", deduct);
}

function refreshSelectedCoachScheduleWeek() {
  if (state.dataMode !== "live" || !state.coach?.branchId) return;
  coachScheduleV2WorkspaceCache = null;
  void syncCoachScheduleV2({ force: true }).then((synced) => {
    if (!synced) return refreshCoachLiveSchedule({ force: true });
    renderAll();
    saveSnapshot();
    return true;
  }).catch(() => false);
}

function changeCoachMonth(delta) {
  const currentStart = new Date(`${activeScheduleWeek().startDate}T12:00:00`);
  const targetMonthStart = new Date(currentStart.getFullYear(), currentStart.getMonth() + delta, 1);
  const targetLastDay = new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth() + 1, 0).getDate();
  const target = new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth(), Math.min(currentStart.getDate(), targetLastDay));
  state.selectedWeekIndex = Math.max(
    coachScheduleMinWeekOffset,
    Math.min(coachWeekOffsetForDate(target), coachScheduleMaxWeekOffset),
  );
  renderAll();
  saveSnapshot();
  refreshSelectedCoachScheduleWeek();
}

function selectCoachMonth(value) {
  if (!/^\d{4}-\d{2}$/.test(value || "")) return;
  const [year, month] = value.split("-").map(Number);
  const currentStart = new Date(`${activeScheduleWeek().startDate}T12:00:00`);
  const targetLastDay = new Date(year, month, 0).getDate();
  const target = new Date(year, month - 1, Math.min(currentStart.getDate(), targetLastDay));
  state.selectedWeekIndex = Math.max(
    coachScheduleMinWeekOffset,
    Math.min(coachWeekOffsetForDate(target), coachScheduleMaxWeekOffset),
  );
  renderAll();
  saveSnapshot();
  refreshSelectedCoachScheduleWeek();
}
