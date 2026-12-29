// 브라우저 로컬 저장소를 읽고 쓰는 함수들.
//
// localStorage 는 사용자가 지울 수 있고 사파리 프라이빗 모드에서는 던진다.
// 그래서 읽기·쓰기를 여기 한곳에 모아 감싼다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function saveScheduleSafetySnapshot(source = lessons, reason = "refresh") {
  const today = new Date();
  const rangeStart = new Date(today);
  const rangeEnd = new Date(today);
  rangeStart.setDate(rangeStart.getDate() - 14);
  rangeEnd.setDate(rangeEnd.getDate() + 63);
  const startDate = rangeStart.toISOString().slice(0, 10);
  const endDate = rangeEnd.toISOString().slice(0, 10);
  const savedLessons = persistentScheduleLessons(source)
    .filter((lesson) => !lesson.lessonDate || (lesson.lessonDate >= startDate && lesson.lessonDate <= endDate))
    .sort((left, right) => `${left.lessonDate || ""}T${left.time || ""}`.localeCompare(`${right.lessonDate || ""}T${right.time || ""}`))
    .slice(0, scheduleSafetySnapshotLimit);
  if (!savedLessons.length) return;
  try {
    localStorage.setItem(scheduleSafetySnapshotKey, JSON.stringify({
      version: adminSnapshotVersion,
      savedAt: new Date().toISOString(),
      reason,
      lessons: savedLessons,
    }));
  } catch {
    // Storage is a secondary safety net. The Supabase schedule remains canonical.
  }
}

function writeCachedOperationsIdentity(user, profile) {
  return null;
}

function clearCachedOperationsIdentity() {
  return null;
}

function restoreCachedOperationsIdentity() {
  return null;
}

function loadSharedData() {
  try {
    const shared = JSON.parse(localStorage.getItem(sharedStorageKey) || "null") || {};
    return {
      lessonLogs: Array.isArray(shared.lessonLogs) ? shared.lessonLogs : [],
      feedbackRequests: Array.isArray(shared.feedbackRequests) ? shared.feedbackRequests : [],
      ntrpRequests: Array.isArray(shared.ntrpRequests) ? shared.ntrpRequests : [],
      paymentRequests: Array.isArray(shared.paymentRequests) ? shared.paymentRequests : [],
      makeupRequests: Array.isArray(shared.makeupRequests) ? shared.makeupRequests : [],
      holdingRequests: Array.isArray(shared.holdingRequests) ? shared.holdingRequests : [],
      notices: Array.isArray(shared.notices) ? shared.notices : [defaultPopupNotice],
      noticeSource: shared.noticeSource || "",
    };
  } catch {
    return { lessonLogs: [], feedbackRequests: [], ntrpRequests: [], paymentRequests: [], makeupRequests: [], holdingRequests: [], notices: [defaultPopupNotice], noticeSource: "" };
  }
}

function saveSharedData(shared) {
  localStorage.setItem(sharedStorageKey, JSON.stringify(shared));
}

function restoreSnapshot() {
  return null;
}

function writeSnapshotNow() {
  return null;
}

function resetNoticeDismissals() {
  [
    "tennis-note-member-live-v1",
    "tennis-note-coach-live-v1",
    "tennis-note-member-demo-v1",
    "tennis-note-coach-demo-v1",
  ].forEach((key) => {
    try {
      const snapshot = JSON.parse(localStorage.getItem(key) || "null");
      if (!snapshot?.state) return;
      snapshot.state.noticeHiddenDate = "";
      snapshot.state.noticeHiddenId = "";
      snapshot.state.noticeHiddenIds = [];
      localStorage.setItem(key, JSON.stringify(snapshot));
    } catch {
      localStorage.removeItem(key);
    }
  });
}

function paymentGatewayConfig() {
  try {
    return JSON.parse(localStorage.getItem(paymentConfigKey) || "{}") || {};
  } catch {
    localStorage.removeItem(paymentConfigKey);
    return {};
  }
}

function savePaymentGatewayConfig() {
  const storeId = $("#paymentStoreId")?.value.trim() || "";
  const channelKey = $("#paymentChannelKey")?.value.trim() || "";
  const nextConfig = {
    provider: "portone",
    storeId,
    channelKey,
    updatedAt: new Date().toISOString(),
  };
  localStorage.setItem(paymentConfigKey, JSON.stringify(nextConfig));
  renderServiceReadiness();
  showToast(storeId && channelKey ? "결제 연결값 저장 완료" : "결제 연결값 임시 저장 완료");
}

function clearPaymentGatewayConfig() {
  localStorage.removeItem(paymentConfigKey);
  renderServiceReadiness();
  showToast("결제 연결값 삭제 완료");
}

function persistAdminLayoutLocal() {
  localStorage.setItem(adminLayoutLocalKey, JSON.stringify(adminLayoutSettings));
}
