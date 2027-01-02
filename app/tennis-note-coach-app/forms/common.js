// common 관련 함수들.
//
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function coachStatusLabel(group, value, fallback = "") {
  return window.TennisNoteUiLanguage?.statusLabel?.(group, value, fallback) || fallback || value || "";
}

function coachDisplayLessons(lessons = []) {
  return window.TennisNoteUiLanguage?.mergeLessonDisplaySegments?.(lessons) || lessons;
}

function coachTicketSessionSnapshot(record = {}) {
  return window.TennisNoteUiLanguage?.ticketSessionSnapshot?.(record) || {
    confirmed: false,
    adjusted: false,
    label: "기록 당시 회차 미확정",
    detail: "현재 회원권 횟수와 분리된 과거 기록입니다.",
    snapshot: null,
  };
}

function coachDisplaySegmentAttrs(lesson = {}) {
  const ids = Array.isArray(lesson.displaySegmentIds) ? lesson.displaySegmentIds : [];
  return ids.length ? ` data-lesson-segments="${escapeHtml(ids.join(","))}"` : "";
}

function registerPwaServiceWorker() {
  const coachPortal = window.TennisNoteRuntimeEnvironment?.resolvePortal?.("coach");
  window.TennisNoteReleaseUpdater?.start({
    manifestUrl: "../release.json",
    workerUrl: "./service-worker.js?v=1.0.673",
    remoteAppUrl: coachPortal?.ok ? coachPortal.url : "",
  });
}

function setView(viewId, options = {}) {
  if (!viewId || !$("#" + viewId)) return;
  $$(".view").forEach((view) => view.classList.toggle("is-active", view.id === viewId));
  $$(".tab").forEach((tab) => tab.classList.toggle("is-active", tab.dataset.view === viewId));
  const profileButton = $("#coachProfileButton");
  if (profileButton) {
    const profileActive = viewId === "coachProfileView";
    profileButton.classList.toggle("is-active", profileActive);
    profileButton.setAttribute("aria-pressed", String(profileActive));
  }
  const screenTitles = {
    todayView: "오늘",
    fullScheduleView: "레슨표",
    membersView: "회원",
    curriculumView: "커리큘럼",
    coachProfileView: "내 정보",
  };
  $("#coachScreenTitle")?.setAttribute("aria-label", screenTitles[viewId] || "테니스노트 코치");
  document.body.dataset.activeView = viewId;
  jumpToTop();
  const historyState = typeof history.state === "object" && history.state ? history.state : {};
  const nextState = { ...historyState, tennisNoteMode: "coach", tennisNoteView: viewId };
  delete nextState.tennisNoteModal;
  if (options.pushHistory && historyState.tennisNoteView !== viewId) history.pushState(nextState, "", window.location.href);
  else if (!historyState.tennisNoteView || options.replaceHistory) history.replaceState(nextState, "", window.location.href);
}

function coachMobileScheduleSegments(day, policy, scheduleLessons) {
  const windows = coachOperatingWindows(day, policy);
  const range = "all";
  if (range === "morning") return windows.filter((window) => window.startMinutes < minutesFromTime("17:00"));
  if (range === "evening") return windows.filter((window) => window.endMinutes > minutesFromTime("17:00"));
  if (range === "all") return windows;
  const focusLesson = scheduleLessons.find((lesson) => lesson.day === day && canonicalCoachName(lesson.coach) === currentCoachName())
    || scheduleLessons.find((lesson) => lesson.day === day);
  const fallbackWindow = windows.length ? (scheduleDays.indexOf(day) < 5 ? windows[windows.length - 1] : windows[0]) : null;
  const focusMinutes = focusLesson ? minutesFromTime(focusLesson.time) : fallbackWindow?.startMinutes;
  const matching = windows.find((window) => focusMinutes >= window.startMinutes && focusMinutes < window.endMinutes) || fallbackWindow;
  if (!matching) return [];

  const windowMinutes = 90;
  const preferredStart = Math.floor((focusMinutes - 40) / 10) * 10;
  const latestStart = Math.max(matching.startMinutes, matching.endMinutes - windowMinutes);
  const startMinutes = Math.min(Math.max(preferredStart, matching.startMinutes), latestStart);
  const endMinutes = Math.min(matching.endMinutes, startMinutes + windowMinutes);
  const timeText = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  return [{
    start: timeText(startMinutes),
    end: timeText(endMinutes),
    startMinutes,
    endMinutes,
  }];
}

function refreshCoachMemberChartBodies(userId = "") {
  // Change text only, never rebuild a participant's form when history arrives.
  const lesson = state.todayLessons?.find(l => l.id === state.editingLessonId);
  if (lesson) {
    $$('#lessonEditModal [data-modal-participant-row]').forEach(row => {
      if (row.dataset.modalParticipantRow !== lesson.id || row.dataset.userId !== userId) return;
      const person = lesson.v2Participants?.find(p => p.userId === userId && p.ticketId === row.dataset.ticketId);
      const text = row.querySelector(".lesson-chart-goal strong");
      if (person && text && !text.isContentEditable) text.textContent = coachPriorGoal98(lesson, person) || "선택 안 됨";
    });
  }
  $$('[data-member-chart-body]').filter((target) => String(target.dataset.memberUserId || "") === String(userId)).forEach((target) => {
    const goal = target.closest("[data-modal-participant-row]")?.querySelector(".lesson-chart-goal strong")?.textContent;
    target.innerHTML = coachMemberChartBodyMarkup(
      target.dataset.memberUserId || "",
      target.dataset.memberName || "",
      Number(target.dataset.memberChartLimit) || 5,
      goal === "선택 안 됨" ? "" : goal,
    );
  });
  $$('#todayLessons [data-home-goal98]').forEach(label => {
    const id = label.closest("[data-edit-lesson-id]")?.dataset.editLessonId;
    const current = state.liveLessons?.find(l => l.id === id);
    if (current?.v2Participants?.length === 1 && current.v2Participants[0].userId === userId
        && label.dataset.homeGoal98 === String(current.serverRevision)) label.textContent = coachHomeLine98(current, label.dataset.goalRange98);
  });
}

function coachCurriculumSearchResults(query) {
  const value = String(query || "").trim();
  if (!value) return [];
  const search = window.TennisNoteCurriculumSearch;
  if (search?.search) return search.search(curriculumSteps, value, { limit: 24 }).map((result) => result.step);
  const normalized = value.toLocaleLowerCase("ko-KR");
  return curriculumSteps
    .filter((step) => `${step.id} ${step.title} ${step.trackTitle || ""} ${step.category || ""}`.toLocaleLowerCase("ko-KR").includes(normalized))
    .slice(0, 24);
}

function activeViewField(selector) {
  return document.querySelector(`.view.is-active ${selector}`) || document.querySelector(selector);
}
