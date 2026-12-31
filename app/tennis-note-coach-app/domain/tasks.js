// 오늘 할 일 목록의 탭과 펼침 상태를 정하는 함수들.
//
// 화면(DOM)을 직접 만지지 않고 서버도 부르지 않는다. 값을 받아 판정해 돌려준다.
// 일부는 app.js 에 남은 읽기 도우미를 부른다. 그 이름은 호출 시점에 해석되므로
// 동작에는 문제가 없다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function todayTaskTab() {
  if (state.todayTaskTab === "makeup") return "changes";
  return ["lessons", "changes", "records"].includes(state.todayTaskTab) ? state.todayTaskTab : "lessons";
}

function isTodayTaskExpanded(tab) {
  return Boolean(state.expandedTodayTasks?.[tab]);
}

function todayTaskVisibleItems(items, tab) {
  return isTodayTaskExpanded(tab) ? items : items.slice(0, 3);
}

function todayTaskToggleButton(items, tab) {
  if (items.length <= 3) return "";
  return `
    <button class="small-button task-more-button" type="button" data-toggle-task-list="${tab}">
      ${isTodayTaskExpanded(tab) ? "접기" : `전체 보기 ${items.length}개`}
    </button>`;
}

function coachQuickAddOperationKey(prefix = "coach-add") {
  const random = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`.slice(0, 120);
}

function coachQuickAddParticipantIds(ticket) {
  const participants = (ticket.participantUserIds || []).filter(Boolean);
  return participants.length ? participants : [ticket.ownerUserId].filter(Boolean);
}

function coachQuickAddTickets(workspace = scheduleV2CoachWorkspace()) {
  const draft = state.coachQuickAdd;
  if (!draft?.coachRoleId) return [];
  const today = localDateKey();
  const targetDate = draft.date || today;
  const requiredExpiry = targetDate < today ? today : targetDate;
  return (workspace?.tickets || []).filter((ticket) => (
    String(ticket.coachRoleId || "") === String(draft.coachRoleId)
    && ["regular", "group"].includes(ticket.productKind)
    && ticket.status === "active"
    && Number(ticket.remainingSessions) > 0
    && !ticket.refundHoldRefundId && !ticket.refundHoldAt
    && coachQuickAddParticipantIds(ticket).length > 0
    && (!ticket.startsOn || ticket.startsOn <= targetDate)
    && (!ticket.expiresOn || ticket.expiresOn >= requiredExpiry)
  ));
}

// One in-flight write per lesson in this app instance, including preflight.
// Server revision, operation key and authoritative readback still apply.
const coachPendingWrites = new Set();
async function coachWithLessonWrite(lessonId, write) {
  if (!lessonId) return false;
  const key = JSON.stringify([state.liveProfileId, state.coach?.branchId, lessonId]);
  if (coachPendingWrites.has(key)) return false;
  coachPendingWrites.add(key);
  try { return await write(); } finally { coachPendingWrites.delete(key); }
}
