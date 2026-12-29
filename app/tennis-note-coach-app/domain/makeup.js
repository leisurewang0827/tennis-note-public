// 보강 요청과 보강권을 다루는 함수들.
//
// 화면(DOM)을 직접 만지지 않고 서버도 부르지 않는다. 값을 받아 판정해 돌려준다.
// 일부는 app.js 에 남은 읽기 도우미를 부른다. 그 이름은 호출 시점에 해석되므로
// 동작에는 문제가 없다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function pendingMakeupRequests() {
  return state.makeupRequests.filter((request) => request.status === "승인 대기");
}

function ownPendingMakeupRequests() {
  return pendingMakeupRequests().filter(makeupRequestBelongsToCurrentCoach);
}

function ownOpenMakeupEntitlements() {
  return (state.makeupEntitlements || []).filter((item) => (
    item.status === "open"
    && makeupRequestBelongsToCurrentCoach(item)
  ));
}

function getMakeupLinkedLog(request = {}) {
  // 표시 이름으로 연결하지 않습니다. 원래 수업과 참가자를 모두 기존 키로 확인합니다.
  const lessonId = String(request.originalLessonId || "");
  const expected = request.requesterUserId ? [String(request.requesterUserId)] : (request.memberUserIds || []).map(String).filter(Boolean);
  if (!lessonId || !expected.length) return null;
  const matches = state.lessonLogs.filter((log) => {
    if (String(log.serverLessonId || "") !== lessonId || !recordBelongsToCurrentCoach(log)) return false;
    const explicit = [log.serverUserId, ...(log.memberUserIds || []), ...(log.participantResults || []).map((item) => item.userId)].filter(Boolean).map(String);
    const ids = explicit;
    return expected.every((id) => ids.includes(id));
  });
  // 같은 수업에도 기록이 여러 개면 자동 선택하지 않고 확인 필요 상태를 보존합니다.
  return matches.length === 1 ? matches[0] : null;
}

function coachMakeupDisplayState(item) {
  return item.makeupDisplay || { kind: "review", canChoose: false, label: "회원권 확인 필요" };
}
