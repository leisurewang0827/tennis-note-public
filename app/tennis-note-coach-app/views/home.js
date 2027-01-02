// 홈 요약과 앱 전체를 다시 그리는 함수들.
//
// 전역과 DOM 을 참조한다. app.js 보다 먼저 로드되지만 호출은 그 뒤에
// 일어나므로 이름은 호출 시점에 해석된다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function renderCoachAccessMessage() {
  setCoachAccessMessage(state.coachAccessMessage, state.coachAccessTone || "wait");
}

function renderSummary() {
  const note = $("#recordRequiredNote");
  if (!note) return;
  const { from, to } = state.pendingLessonAuthority || {};
  note.hidden = todayTaskTab() !== "records" || coachRecordStatusFilter() === "completed" || !coachPendingAuthorityReady();
  note.textContent = from && to ? `담당 수업 · ${from} ~ ${to}` : "담당 수업";
}

function renderCoachModeList() {
  if (!state.coach) {
    if ($("#coachModeList")) {
      $("#coachModeList").innerHTML = "";
      $("#coachModeList").hidden = true;
    }
    return;
  }
  const coaches = approvedCoachesFromAdmin();
  const markup = coaches
    .map(
      (coach) => `
        <button class="coach-mode-chip ${canonicalCoachName(state.coach?.name || state.selectedCoachName) === canonicalCoachName(coach.name) ? "is-active" : ""}" type="button" data-select-coach-mode="${escapeHtml(coach.name)}">
          <strong>${escapeHtml(coach.name)}</strong>
          <span>${escapeHtml(coach.role)} · 코치모드 생성됨</span>
        </button>`,
    )
    .join("");
  if ($("#coachModeList")) {
    $("#coachModeList").hidden = true;
    $("#coachModeList").innerHTML = markup;
  }
}

function renderTodayTaskTabs({ lessonCount, changeCount, recordCount }) {
  const active = todayTaskTab();
  const tabs = [
    { id: "lessons", label: "오늘 수업", count: lessonCount },
    { id: "changes", label: "수업 변경", count: changeCount },
    { id: "records", label: "수업 종료", count: recordCount },
  ];
  return `
    <div class="today-task-tabs" role="tablist" aria-label="오늘 처리 일정 구분">
      ${tabs
        .map(
          (tab) => `
            <button class="today-task-tab ${active === tab.id ? "is-active" : ""}" type="button" role="tab" aria-selected="${active === tab.id}" data-today-task-tab="${tab.id}">
              <span>${tab.label}</span>
              <b>${tab.count}</b>
            </button>`,
        )
        .join("")}
    </div>`;
}

function todayChangeTimes(request) {
  const from = String(request.original || "기존 수업");
  const to = String(request.requested || "시간 확인 필요");
  const date = /^(\d{4}-\d{2}-\d{2}) \d{2}:\d{2}$/.exec(from)?.[1];
  const sameDay = date && to.startsWith(date + " ") && /^\d{2}:\d{2}$/.test(to.slice(11));
  const label = escapeHtml(from + " → " + (sameDay ? to.slice(11) : to));
  return label.replace(/(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/g, '<time datetime="$1T$2">$1 $2</time>');
}

function coachHomeLine98(lesson, range = lesson.displayTimeRange) {
  const people = lesson.v2Participants || [];
  const goal = people.length === 1 ? coachPriorGoal98(lesson, people[0]) : "";
  const label = goal ? `오늘 목표 · ${goal}` : `${lesson.type} · ${lessonDurationUsageLabel(lesson)}`;
  return (range ? range + " · " : "") + label
    + (lesson.isSubstitute ? " · 대타 · 원 담당 " + (lesson.originalCoach || "확인") : "");
}

function renderTodayLessons() {
  const schedulePolicy = loadCoachSchedulePolicy();
  const ownLessons = coachDisplayLessons([...ownTodayLessons()]).sort(compareTodayLessonsByNearest);
  const transferredLessons = transferredTodayLessons();
  const scope = activeScheduleWeek();
  const waiting = ownPendingMakeupRequests().map(r =>
    `<button class="makeup-alert-card" type="button" data-open-makeup-detail="${escapeHtml(r.id)}"><strong>${escapeHtml(r.member || "회원")}</strong><span>${todayChangeTimes(r)}</span></button>`);
  const changeHistory = renderCoachChanges759();
  const live = state.dataMode === "live" || state.liveProfileId;
  const unavailable = live && (!state.liveLessonsLoaded || state.scheduleV2SyncError);
  const workspace = coachScheduleV2WorkspaceCache?.workspace;
  const partialChanges = workspace?.pendingChangeIncomplete || workspace?.finishedChangeIncomplete;
  const changesUnknown = unavailable || partialChanges || state.carryReadError;
  const outsideToday = live && !unavailable && (!workspace || workspace.actor?.userId !== state.liveProfileId
    || workspace.actor?.coachRoleId !== currentCoachRoleId() || workspace.branchId !== state.coach?.branchId
    || !workspace.from || !workspace.to || workspace.from > localDateKey() || workspace.to < localDateKey());
  const pendingRecordCount = live && (!coachPendingAuthorityReady() || unavailable) ? "—" : pendingRecordTotal();
  const lessonTimes = [...new Set(ownLessons.map((lesson) => lesson.time))].sort((a, b) => a.localeCompare(b));
  const activeTab = todayTaskTab();
  const visibleLessons = todayTaskVisibleItems(ownLessons, "lessons");
  const visibleLessonTimes = lessonTimes.filter(time => visibleLessons.some(item => item.time === time));
  const visibleChanges = todayTaskVisibleItems(waiting, "changes");
  $("#todayLessons").innerHTML = `
    ${renderTodayTaskTabs({ lessonCount: unavailable || outsideToday ? "—" : ownLessons.length, changeCount: changesUnknown ? "—" : waiting.length, recordCount: pendingRecordCount })}
    ${outsideToday && activeTab === "lessons" ? '<p role="status">현재 조회 범위에 오늘이 없습니다. 레슨표에서 오늘을 선택해 주세요.</p>' : ""}
    ${unavailable ? `<p role="status">${state.scheduleV2SyncError ? "최신 수업을 확인하지 못했습니다. 레슨표를 새로고침하세요." : "수업을 불러오는 중입니다."}</p>` : ""}
    ${
      activeTab === "lessons"
        ? `<section class="today-task-section" aria-label="오늘 레슨 스케줄 확인">
            <div class="today-task-title"><strong>${localDateKey()} · 내 수업</strong></div>
            <div class="today-vertical-board" aria-label="오늘 내 수업 세로 시간표">
              ${outsideToday || (unavailable && !lessonTimes.length) ? "" : lessonTimes.length
                ? visibleLessonTimes
                    .map((time) => {
                      const lessons = visibleLessons.filter((lesson) => lesson.time === time);
                      return `
                        <section class="today-time-row">
                          <div class="today-time">${time}</div>
                          <div class="today-time-stack">
                            ${lessons
                              .map(
                                (lesson) => `
                                  <button class="board-lesson lesson-source lesson-kind-${coachLessonVisualKind(lesson)} ${coachColorClass(lesson.coach)} ${coachLessonStateClass(lesson)} ${lesson.remaining <= 2 ? "needs-renewal" : ""}" style="${coachLessonColorStyle(lesson, schedulePolicy)}" type="button" ${coachScheduleLessonActionAttrs(lesson)}>
                                    <strong>${escapeHtml(lesson.member)}</strong>
                                    <span data-home-goal98="${Number(lesson.serverRevision) || 0}" data-goal-range98="${escapeHtml(lesson.displayTimeRange || "")}">${escapeHtml(coachHomeLine98(lesson))}</span>
                                    <small class="schedule-card-note">${escapeHtml(coachLessonCardState(lesson).label)}</small>${coachOutcomeMarkup(lesson)}
                                  </button>`,
                              )
                              .join("") || "<p class='empty-text'>이 시간에 확정된 레슨은 없습니다.</p>"}
                          </div>
                        </section>`;
                    })
                    .join("")
                : coachEmptyState({
                    title: "오늘 예정된 수업이 없습니다",
                    reason: "담당 수업이 등록되면 시간순으로 표시됩니다.",
                    action: { label: "전체 레슨표 보기", view: "fullScheduleView" },
                    compact: true,
                  })}
            </div>
            ${!outsideToday && transferredLessons.length ? `
              <div class="substitute-transfer-list" aria-label="대타 코치 처리 일정">
                ${transferredLessons.map((lesson) => `
                  <article>
                    <strong>${escapeHtml(lesson.time)} · ${escapeHtml(lesson.member)}</strong>
                    <span>대타 코치 ${escapeHtml(lesson.coach)} 처리 일정</span>
                  </article>`).join("")}
              </div>` : ""}
            ${outsideToday ? "" : todayTaskToggleButton(ownLessons, "lessons")}
          </section>`
        : ""
    }
    ${
      activeTab === "changes"
        ? `<section class="today-task-section today-changes" aria-label="수업 변경 내역">
            <div class="makeup-alert-list" aria-label="승인 대기" aria-live="polite">
              ${visibleChanges.join("") || (changesUnknown ? "" : '<p class="today-changes-empty">변경 요청이 없습니다.</p>')}
              ${partialChanges ? '<p role="status">변경 요청 전체를 확인하지 못했습니다. 레슨표를 새로고침하세요.</p>' : ""}
              ${state.carryReadError ? '<p role="status">이월 내역을 불러오지 못했습니다. 시간표를 새로고침하세요.</p>' : ""}
            </div>
            ${todayTaskToggleButton(waiting, "changes")}
            ${changeHistory.length ? `<details class="today-change-history">
              <summary>변경 이력 ${changeHistory.length}건</summary>
              <p>${escapeHtml(scope.startDate)} ~ ${escapeHtml(scope.endDate)}</p>
              <div class="makeup-alert-list">${changeHistory.join("")}</div>
            </details>` : ""}
          </section>`
        : ""
    }`;
}

function renderCoachConnectivityStatus() {
  const status = $("#coachConnectivityStatus");
  const message = $("#coachConnectivityMessage");
  const retry = $("#coachSyncRetryButton");
  if (!status || !message || !retry) return;
  window.clearTimeout(coachSyncStatusTimer);
  const online = window.TennisNoteDataClient?.isOnline?.() !== false;
  const pendingCount = coachPendingSyncLogs().length;
  retry.hidden = true;
  retry.disabled = coachSyncUiState === "syncing";
  if (!online) {
    status.hidden = false;
    status.dataset.tone = "offline";
    message.textContent = pendingCount
      ? `오프라인 · 기록 ${pendingCount}건을 연결 후 처리합니다.`
      : "오프라인 · 최근 자료만 볼 수 있으며 수업 완료는 연결 후 가능합니다.";
    return;
  }
  if (coachSyncUiState === "syncing") {
    status.hidden = false;
    status.dataset.tone = "online";
    message.textContent = `수업기록 ${pendingCount}건을 동기화하는 중입니다.`;
    return;
  }
  if (pendingCount) {
    status.hidden = false;
    status.dataset.tone = coachSyncUiState === "failed" ? "error" : "online";
    message.textContent = coachSyncUiState === "failed"
      ? `동기화 실패 ${pendingCount}건 · 서버 확인 전에는 차감되지 않았습니다.`
      : `동기화 대기 ${pendingCount}건 · 서버 확인 전에는 차감되지 않습니다.`;
    retry.hidden = false;
    return;
  }
  if (coachSyncUiState === "restored") {
    status.hidden = false;
    status.dataset.tone = "online";
    message.textContent = "동기화 완료 · 기록과 횟수 차감을 확인했습니다.";
    coachSyncStatusTimer = window.setTimeout(() => {
      coachSyncUiState = "idle";
      renderCoachConnectivityStatus();
    }, 2500);
    return;
  }
  status.hidden = true;
  status.dataset.tone = "";
  message.textContent = "";
}

function renderAll() {
  if (state.dataMode !== "live") {
    ensureTodayLessonDashboard();
    ensureMemberLists();
    ensureCoachDemoConsistency();
    importMemberLessonLogs();
    importPracticeFeedbackRequests();
    importMakeupRequests();
  }
  renderCoachAccessMessage();
  renderCoachModeList();
  renderCoachProfile();
  renderCoachPushNotificationSettings();
  renderTodayLessons();
  renderFullSchedule();
  renderMembers();
  renderMakeups();
  renderLogs();
  renderCurriculums();
  renderCoachConnectivityStatus();
  saveSnapshot();
}
