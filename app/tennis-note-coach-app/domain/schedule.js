// 시간표의 주차·요일·시간대를 계산하는 함수들.
//
// 화면(DOM)을 직접 만지지 않고 서버도 부르지 않는다. 값을 받아 판정해 돌려준다.
// 일부는 app.js 에 남은 읽기 도우미를 부른다. 그 이름은 호출 시점에 해석되므로
// 동작에는 문제가 없다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function coachScheduleToday() {
  const seoul = new Date(Date.now() + 9 * 3600000);
  return new Date(seoul.getUTCFullYear(), seoul.getUTCMonth(), seoul.getUTCDate(), 12);
}

function buildScheduleWeeks() {
  const today = coachScheduleToday();
  const mondayOffset = today.getDay() === 0 ? -6 : 1 - today.getDay();
  const currentMonday = new Date(today.getFullYear(), today.getMonth(), today.getDate() + mondayOffset);
  return [0, 1, 2].map((offset) => {
    const start = new Date(currentMonday.getFullYear(), currentMonday.getMonth(), currentMonday.getDate() + offset * 7);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    const monthStart = new Date(start.getFullYear(), start.getMonth(), 1);
    const monthStartOffset = monthStart.getDay() === 0 ? 6 : monthStart.getDay() - 1;
    const weekOfMonth = Math.floor((monthStartOffset + start.getDate() - 1) / 7) + 1;
    return {
      label: `${start.getMonth() + 1}월 ${weekOfMonth}주차`,
      range: `${start.getMonth() + 1}/${start.getDate()}~${end.getMonth() + 1}/${end.getDate()}`,
      startDate: localDateKey(start),
      endDate: localDateKey(end),
    };
  });
}

function scheduleWeek(offset = 0) {
  const today = coachScheduleToday();
  const mondayOffset = today.getDay() === 0 ? -6 : 1 - today.getDay();
  const currentMonday = new Date(today.getFullYear(), today.getMonth(), today.getDate() + mondayOffset);
  const start = new Date(currentMonday.getFullYear(), currentMonday.getMonth(), currentMonday.getDate() + offset * 7);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  const day = selectedCoachScheduleDay();
  const selected = new Date(start.getFullYear(), start.getMonth(), start.getDate() + scheduleDays.indexOf(day));
  return {
    ...(offset >= 0 ? scheduleWeeks[offset] || {} : {}),
    label: `${selected.getMonth() + 1}월 ${selected.getDate()}일 (${day})`,
    range: `${start.getMonth() + 1}/${start.getDate()}~${end.getMonth() + 1}/${end.getDate()}`,
    startDate: localDateKey(start),
    endDate: localDateKey(end),
  };
}

function activeWeekIndex() {
  const offset = Math.max(
    coachScheduleMinWeekOffset,
    Math.min(Number(state.selectedWeekIndex) || 0, coachScheduleMaxWeekOffset),
  );
  state.selectedWeekIndex = offset;
  return offset;
}

function activeScheduleWeek() {
  return scheduleWeek(activeWeekIndex());
}

function coachScheduleV2SyncRange(week = activeScheduleWeek(), today = coachScheduleToday()) {
  const feedbackCutoff = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7);
  const todayKey = localDateKey(today);
  const cutoffKey = localDateKey(feedbackCutoff);
  const candidateFrom = week.startDate > cutoffKey ? cutoffKey : week.startDate;
  const candidateTo = week.endDate < todayKey ? todayKey : week.endDate;
  const spanDays = Math.round((
    new Date(`${candidateTo}T12:00:00`) - new Date(`${candidateFrom}T12:00:00`)
  ) / 86_400_000);
  if (spanDays <= 31) return { startDate: candidateFrom, endDate: candidateTo };
  return { startDate: week.startDate, endDate: week.endDate };
}

function weekLessons() {
  const week = activeWeekIndex();
  if (state.liveLessonsLoaded || state.dataMode === "live") {
    const selectedWeek = activeScheduleWeek();
    return coachProjectPastAbsenceGroups([...state.liveLessons, ...(state.releasedMakeupSlots || []), ...(state.pastReadOnlyHistory || [])].filter((lesson) => (
      !lesson.lessonDate
      || (lesson.lessonDate >= selectedWeek.startDate && lesson.lessonDate <= selectedWeek.endDate)
    )));
  }
  const adminLessons = adminLessonsForCoachApp();
  const baseLessons = adminLessons.length
    ? adminLessons.map((lesson) => {
        const stored = state.todayLessons.find((item) => item.id === lesson.id);
        return stored ? { ...lesson, ...stored, coach: lesson.coach, ticket: lesson.ticket, type: lesson.type } : lesson;
      })
    : state.todayLessons;
  if (week === 0) return baseLessons;
  if (week === 1) {
    return [
      ...baseLessons.filter((lesson) => !["lesson-1", "lesson-4"].includes(lesson.id)),
      { id: "week2-change-1", day: "화", time: "18:50", coach: "노 코치", member: "김서준", type: "시간변경", ticket: "개인레슨 10회", status: "변경 완료", remaining: 7, task: "수요일 20:00에서 변경됨", changeNote: "변경 완료" },
      { id: "week2-request-1", day: "금", time: "19:00", coach: "강 코치", member: "이하린", type: "변경요청", ticket: "개인레슨 8회", status: "승인 대기", remaining: 2, task: "기준시간 이내 요청", changeNote: "승인 필요" },
    { id: "week2-change-2", day: "토", time: "20:20", coach: "박창준 코치", member: "임현우", type: "시간변경", ticket: "주말반 8회", status: "변경 완료", remaining: 3, task: "코치 일정 변경", changeNote: "코치 변경" },
    ];
  }
  if (week === 2) {
    return [
      ...baseLessons,
      { id: "week3-request-1", day: "목", time: "19:40", coach: "노 코치", member: "오윤정", type: "변경요청", ticket: "주2회 12회", status: "승인 대기", remaining: 10, task: "회원 요청", changeNote: "승인 필요" },
    ];
  }
  return [];
}

function makeCoachTimeRange(startTime, endTime, stepMinutes = scheduleBlockMinutes) {
  const result = [];
  for (let current = minutesFromTime(startTime); current <= minutesFromTime(endTime); current += stepMinutes) {
    result.push(`${String(Math.floor(current / 60)).padStart(2, "0")}:${String(current % 60).padStart(2, "0")}`);
  }
  return result;
}

function coachScheduleCardCoachLabel(lesson = {}) {
  const actualCoach = shortCoachName(lesson.coach || "");
  return lesson.isSubstitute ? `대타 ${actualCoach || "확인"}` : actualCoach;
}

function coachScheduleTimes(policy = loadCoachSchedulePolicy()) {
  const range = "all";
  const allStart = policy.openStart;
  const allEnd = policy.openEnd;
  if (range === "morning") return makeCoachTimeRange(allStart, "12:00");
  if (range === "afternoon") return makeCoachTimeRange("12:00", "17:00");
  if (range === "evening") return makeCoachTimeRange("17:00", allEnd);
  if (range === "all") return makeCoachTimeRange(allStart, allEnd);
  const lessons = weekLessons().filter((lesson) => lesson.status !== "available");
  if (!lessons.length) return makeCoachTimeRange("17:00", allEnd);
  const starts = lessons.map((lesson) => minutesFromTime(lesson.time));
  const ends = lessons.map((lesson) => minutesFromTime(lesson.time) + lessonDuration(lesson));
  const start = Math.max(minutesFromTime(allStart), Math.floor((Math.min(...starts) - 30) / 10) * 10);
  const end = Math.min(minutesFromTime(allEnd), Math.ceil((Math.max(...ends) + 30) / 10) * 10);
  const startText = `${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`;
  const endText = `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
  return makeCoachTimeRange(startText, endText);
}

function coachFutureRoundLabel(lesson = {}) {
  // 주간 일부 조회만으로 첫 회차를 만들지 않는다. 남은 전체 차감 단위가
  // exact 회원/회원권별로 맞는 경우에만 미래 순서를 표시한다.
  if (!state.liveLessonsLoaded || lesson.serverStatus !== "scheduled" || lesson.lessonSource !== "regular") return "";
  const identity = (row) => String(row.serverLessonId || "");
  const records = (row) => Array.isArray(row.v2Participants) ? row.v2Participants : [];
  const pending = (record) => !record.recordStatus || record.recordStatus === "draft";
  const validCounts = (record) => [record.totalSessions, record.usedSessions, record.remainingSessions]
    .every((value) => Number.isSafeInteger(value) && value >= 0)
    && record.totalSessions > 0 && record.remainingSessions > 0
    && record.totalSessions === record.usedSessions + record.remainingSessions;
  const sameCounts = (left, right) => ["totalSessions", "usedSessions", "remainingSessions"]
    .every((key) => left[key] === right[key]);
  const targetRecords = records(lesson);
  if (!identity(lesson) || !targetRecords.length || targetRecords.some((record) => (
    !record.userId || !record.ticketId || !pending(record) || !validCounts(record)
  )) || new Set(targetRecords.map((record) => record.userId)).size !== targetRecords.length) return "";
  const workspace = scheduleV2CoachWorkspace();
  const labels = [];
  for (const participant of targetRecords) {
    const matching = (row) => records(row).filter((record) => record.userId === participant.userId && record.ticketId === participant.ticketId);
    const rows = (state.liveLessons || []).filter((row) => row.serverStatus === "scheduled" && matching(row).length);
    if (!rows.length || rows.some((row) => matching(row).length !== 1
      || !pending(matching(row)[0]) || !sameCounts(matching(row)[0], participant)
      || row.lessonSource !== "regular" || !identity(row))) return "";
    const tickets = (workspace?.tickets || []).filter((ticket) => ticket.id === participant.ticketId);
    if (tickets.length > 1 || (tickets.length === 1 && !sameCounts(tickets[0], participant))) return "";
    // 타 회원권의 분 단위를 첫 참가자 회원권에서 빌려오지 않는다.
    const unit = tickets.length === 1 ? tickets[0].lessonMinutes
      : lesson.ticketId === participant.ticketId ? lesson.ticketLessonMinutes : 0;
    if (!Number.isSafeInteger(unit) || unit <= 0) return "";
    const occurrences = coachDisplayLessons(rows);
    const ids = new Set();
    const entries = [];
    for (const row of occurrences) {
      const id = identity(row);
      const duration = Number(row.durationMinutes);
      const time = String(row.time || "");
      const date = String(row.lessonDate || "");
      if (ids.has(id) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
        || !Number.isSafeInteger(duration) || duration <= 0 || !row.coachRoleId
        || (row.ticketId === participant.ticketId && row.ticketLessonMinutes !== unit)) return "";
      ids.add(id);
      const start = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
      entries.push({ id, date, start, end: start + duration, units: Math.ceil(duration / unit), row });
    }
    entries.sort((left, right) => left.date.localeCompare(right.date) || left.start - right.start || left.id.localeCompare(right.id));
    if (entries.some((entry, index) => entry.end > 1440 || (index > 0
      && entries[index - 1].date === entry.date && entries[index - 1].end > entry.start))) return "";
    if (entries.reduce((sum, entry) => sum + entry.units, 0) !== participant.remainingSessions) return "";
    const index = entries.findIndex((entry) => entry.id === identity(lesson));
    if (index < 0) return "";
    const current = entries[index];
    const sourceSegments = current.row.displaySegments || [current.row];
    if (!sourceSegments.some((row) => row.id === lesson.id && row.lessonDate === lesson.lessonDate
      && row.time === lesson.time && row.serverRevision === lesson.serverRevision
      && row.coachRoleId === lesson.coachRoleId)) return "";
    const first = participant.usedSessions + entries.slice(0, index).reduce((sum, entry) => sum + entry.units, 0) + 1;
    const last = first + current.units - 1;
    labels.push(`${first === last ? first : `${first}~${last}`}/${participant.totalSessions}회차`);
  }
  const uniqueLabels = [...new Set(labels)];
  return uniqueLabels.length === 1 ? uniqueLabels[0] : `회원별 ${uniqueLabels.join(" · ")}`;
}

function coachScheduleRoundLabel(lesson = {}) {
  if (lesson.oneDayBooking === true) return "원데이 · 차감 없음";
  if (lesson.pastAbsenceGroup === true || lesson.pastReadOnlyHistory === true) return "불참 이력";
  const finalRecords = (Array.isArray(lesson.v2Participants) ? lesson.v2Participants : [])
    .filter((record) => String(record.recordStatus || record.record_status || "").toLowerCase() === "final");
  const sessionStates = finalRecords.map(coachTicketSessionSnapshot).filter((state) => state.confirmed);
  if (sessionStates.length) {
    const labels = [...new Set(sessionStates.map((state) => {
      const snapshot = state.snapshot;
      const round = snapshot.ticketDeductedSessions > 1
        ? `${snapshot.usedBefore + 1}~${snapshot.usedAfter}`
        : `${snapshot.usedAfter}`;
      return `${round}/${snapshot.totalSessions}회차`;
    }))];
    return labels.length === 1 ? `이번 수업 ${labels[0]}` : `회원별 ${labels.join(" · ")}`;
  }
  const finalized = finalRecords.length > 0
    || ["completed", "no_show", "absence", "absent", "cancelled", "holiday"]
      .includes(String(lesson.serverStatus || "").toLowerCase());
  if (finalized) return coachTicketSessionSnapshot(lesson).label;
  return coachFutureRoundLabel(lesson);
}

function applyCoachScheduleChangeLabels(lessons, requests = [], adminMoves = []) {
  const byLesson = new Map();
  const finishedRequests = requests.filter((request) => request.is_current_move !== false
    && ["approved", "auto_approved"].includes(request.status));
  const confirmedMoves = adminMoves.map((move) => ({ ...move, status: "admin_moved" }));
  [...finishedRequests, ...confirmedMoves].sort((left, right) =>
    String(right.decided_at || right.created_at || "").localeCompare(String(left.decided_at || left.created_at || ""))
  ).forEach((request) => {
    if (!byLesson.has(request.lesson_id)) byLesson.set(request.lesson_id, []);
    byLesson.get(request.lesson_id).push(request);
  });
  const labels = { auto_approved: "회원 자동 변경", approved: "회원 요청 승인", admin_moved: "관리자 변경" };
  (lessons || []).forEach((lesson) => {
    if (!lessonAssignedToCurrentCoachForTasks(lesson)) return;
    const request = byLesson.get(lesson.serverLessonId)?.find((row) =>
      (lesson.lessonSource !== "coach_change" || row.status === "admin_moved")
      && row.requested_lesson_date === lesson.lessonDate
      && String(row.requested_start_time || "").slice(0, 5) === lesson.time);
    if (!request) return;
    lesson.scheduleChange = {
      label: labels[request.status],
      previous: [request.original_lesson_date, String(request.original_start_time || "").slice(0, 5)].filter(Boolean).join(" "),
    };
  });
}

function coachScheduleEditDate(lesson) {
  return lesson.scheduleEditDraft?.date || lesson.lessonDate || coachWeekDateForDay(lesson.day);
}

function coachScheduleParticipantBalance(participant, today = localDateKey()) {
  const { totalSessions: total, usedSessions: used, remainingSessions: remaining } = participant;
  if (!participant.userId || !participant.ticketId || !participant.ticketStatus
    || ![total, used, remaining].every((value) => Number.isSafeInteger(value) && value >= 0)
    || total <= 0 || used + remaining !== total) return "";
  const usable = participant.ticketStatus === "active" && !participant.ticketRefundHeld
    && (!participant.ticketStartsOn || participant.ticketStartsOn <= today)
    && (!participant.ticketExpiresOn || participant.ticketExpiresOn >= today);
  return `사용 ${used}/${total} · 잔여 ${usable ? remaining : 0}회`;
}

function coachScheduleExceptionLabel(lesson = {}) {
  if (lesson.pastAbsenceGroup === true) return "회원별 보강 상태";
  if (lesson.pastReadOnlyHistory === true) return "보강권 종료";
  if (lesson.releasedOriginLabel) return lesson.releasedOriginLabel;
  if (coachLessonCardState(lesson).id === "scheduled") {
    if (lesson.scheduleChange?.label) return lesson.scheduleChange.label;
    if (lesson.lessonSource === "coach_change") return "코치 변경";
  }
  const context = `${lesson.lessonSource || ""} ${lesson.type || ""} ${lesson.changeNote || ""} ${lesson.task || ""}`;
  let detail = "";
  if ((lesson.originalCoachRoleId && lesson.coachRoleId && lesson.originalCoachRoleId !== lesson.coachRoleId) || /대타/.test(context)) detail = "대타";
  else if (/코치\s*변경/.test(context)) detail = "코치 변경";
  else if (/시간\s*변경|변경\s*완료/.test(context)) detail = "시간 변경";
  const cardState = coachLessonCardState(lesson);
  const stateLabel = cardState.id === "scheduled" ? "" : cardState.label;
  return stateLabel ? `${stateLabel}${detail ? ` · ${detail}` : ""}` : detail;
}

function currentCoachScheduleDay() {
  const dayIndex = coachScheduleToday().getDay();
  return scheduleDays[dayIndex === 0 ? 6 : dayIndex - 1];
}

function selectedCoachScheduleDay() {
  if (!scheduleDays.includes(state.selectedFullScheduleDay)) state.selectedFullScheduleDay = currentCoachScheduleDay();
  return state.selectedFullScheduleDay;
}

function coachWeekDateForDay(day) {
  const week = activeScheduleWeek();
  const dayIndex = scheduleDays.indexOf(day);
  if (!week?.startDate || dayIndex < 0) return "";
  const value = new Date(`${week.startDate}T00:00:00`);
  value.setDate(value.getDate() + dayIndex);
  return localDateKey(value);
}

function coachScheduleDateLabel(day) {
  const value = coachWeekDateForDay(day);
  if (!value) return day;
  const [, month, date] = value.split("-");
  return `${Number(month)}/${Number(date)}`;
}

function coachScheduleOperationDay(day) {
  const date = coachWeekDateForDay(day);
  return (state.scheduleOperationDays || []).find((operation) => operation.date === date) || null;
}

function makeCoachStartTimes(startTime, endTime, stepMinutes = scheduleBlockMinutes) {
  const result = [];
  for (let current = minutesFromTime(startTime); current < minutesFromTime(endTime); current += stepMinutes) {
    result.push(`${String(Math.floor(current / 60)).padStart(2, "0")}:${String(current % 60).padStart(2, "0")}`);
  }
  return result;
}

function coachOperatingWindows(day, policy) {
  return mergeCoachScheduleWindows(policy.coaches.flatMap((coach) => (
    (coach.workBlocks || []).filter((block) => block.days.includes(day))
  )));
}

function coachCanAddToSlot(coach, day, time, durationMinutes = scheduleBlockMinutes, policy = loadCoachSchedulePolicy()) {
  return coachSlotAccess(coach, day, time, durationMinutes, policy).allowed;
}

function coachQuickAddSlotMarkup({ coach, day, time, className, label, style = "", renderedLessons = [], policy = loadCoachSchedulePolicy() }) {
  const access = coachSlotAccess(coach, day, time, 20, policy);
  const canAdd = access.allowed;
  const lockedOverride = access.reason === "locked_time_override";
  const date = coachWeekDateForDay(day);
  const overrideClass = canAdd && lockedOverride ? " locked-override" : "";
  const laneTools = window.TennisNoteScheduleLanes;
  // Closed histories are rendered but deliberately do not reserve the slot.
  const origins = (laneTools?.originsAt?.(date, time, String(coach.roleId || coach.id)) || [])
    .filter(row => row.kind !== "absence" || !renderedLessons.some(lesson =>
      lesson.time === time && (!lesson.lessonDate || lesson.lessonDate === date)
      && (lesson.sourceLessonId || lesson.serverLessonId || lesson.id) === row.lesson_id));
  const moved = (state.memberScheduleMoveOrigins || []).find((row) =>
    row.coach_role_id === String(coach.roleId || coach.id)
    && row.original_lesson_date === date
    && String(row.original_start_time || "").slice(0, 5) === time);
  const movedLabel = moved?.originLabel || (moved ? "회원 변경" : "");
  const moveDetail = moved ? ` · ${movedLabel} → ${moved.current_lesson_date || moved.requested_lesson_date} ${String(moved.current_start_time || moved.requested_start_time || "").slice(0, 5)}` : "";
  const content = canAdd
    ? `<span aria-hidden="true">+</span><small>${escapeHtml(movedLabel || (lockedOverride ? "수동" : ""))}</small>`
    : (movedLabel || label) ? `<span>${escapeHtml(movedLabel || label)}</span>` : "";
  const styleAttr = style ? ` style="${style}"` : "";
  if (!canAdd && !origins.length && !movedLabel && !label) return `<div class="${className}"${styleAttr} aria-hidden="true"></div>`;
  const slotLabel = `${day}요일 ${time} ${shortCoachName(coach.name)}`;
  if (origins.length) {
    const add = canAdd ? `<button class="coach-add-slot${overrideClass}" type="button" data-coach-add-lesson data-date="${date}" data-day="${day}" data-time="${time}" data-coach-role-id="${escapeHtml(coach.roleId || coach.id)}" aria-label="${escapeHtml(slotLabel + " 수업 추가")}">${"+ 등록"}</button>` : "";
    return laneTools.originSlot(origins, style, add, escapeHtml);
  }
  if (!canAdd) return `<div class="${className}${overrideClass}"${styleAttr} aria-label="${escapeHtml(`${slotLabel} ${label || "빈 시간"}${moveDetail}`)}">${content}</div>`;
  return `<button class="${className} coach-add-slot${overrideClass}"${styleAttr} type="button" data-coach-add-lesson data-date="${date}" data-day="${day}" data-time="${time}" data-coach-role-id="${escapeHtml(coach.roleId || coach.id)}" aria-label="${escapeHtml(`${slotLabel} ${lockedOverride ? "브레이크·상담 시간 수동 등록" : "수업 추가"}${moveDetail}`)}">${content}</button>`;
}

function coachLockedTimesForDay(day, policy) {
  if (policy.allowCoachLockedTimeOverride === false) return [];
  const currentRoleId = currentCoachRoleId();
  const coach = policy.coaches.find((item) => String(item.roleId || item.id || "") === currentRoleId);
  if (!coach || !(coach.workBlocks || []).some((block) => block.days.includes(day))) return [];
  const rules = [...(policy.breakRules || []), ...(coach.blockedBlocks || [])]
    .filter((rule) => Array.isArray(rule.days) && rule.days.includes(day));
  const seen = new Set();
  return rules.flatMap((rule) => makeCoachStartTimes(rule.start, rule.end)
    .filter((time) => coachSlotAccess(coach, day, time, scheduleBlockMinutes, policy).allowed)
    .map((time) => ({ time, label: rule.label || "브레이크·상담" })))
    .filter((item) => {
      if (seen.has(item.time)) return false;
      seen.add(item.time);
      return true;
    });
}

function fullScheduleFilterOptions() {
  return [
    { id: "mine", label: "내 수업" },
    { id: "feedback", label: "처리 필요" },
    { id: "makeupChange", label: "변경·보강" },
    { id: "all", label: "전체 시간표" },
  ];
}

function fullScheduleFilterLabel(filter) {
  return fullScheduleFilterOptions().find((item) => item.id === filter)?.label || "전체";
}

function filterFullScheduleLessons(lessons, filter) {
  if (state.dataMode === "live" || state.liveProfileId) {
    if (!currentCoachRoleId() || !state.coach?.branchId) return [];
    lessons = lessons.filter(item => !(item.branchId || item.branch_id)
      || (item.branchId || item.branch_id) === state.coach.branchId);
  }
  if (filter === "mine") return lessons.filter((lesson) => (
    lessonBelongsToCurrentCoach(lesson)
    || lessonAssignedToCurrentCoachForTasks(lesson)
  ));
  if (filter === "feedback") return lessons.filter((lesson) => (
    lessonAssignedToCurrentCoachForTasks(lesson)
    && coachLessonCardState(lesson).needsFeedback
  ));
  if (filter === "makeupChange") return lessons.filter((lesson) => {
    if (!lessonBelongsToCurrentCoach(lesson)) return false;
    const context = `${lesson.type || ""} ${lesson.status || ""} ${lesson.changeNote || ""} ${lesson.task || ""} ${lesson.scheduleChange?.label || ""}`;
    return context.includes("보강") || context.includes("변경") || context.includes("승인 대기");
  });
  return lessons;
}

function coachRequestTimelineState(lesson = {}) {
  const context = `${lesson.type || ""} ${lesson.status || ""} ${lesson.changeNote || ""} ${lesson.task || ""} ${lesson.scheduleChange?.label || ""}`;
  if (/승인 대기|승인 필요|pending_change/.test(context)) return { id: "approval", label: "승인 필요", order: 0 };
  if (lesson.releasedMakeupSlot || /시간 선택 대기|보강 가능/.test(context)) return { id: "slot", label: "시간 선택", order: 1 };
  if (/변경/.test(context)) return { id: "changed", label: lesson.scheduleChange?.label || "변경 완료", order: 2 };
  return { id: "booked", label: "보강 확정", order: 3 };
}

function coachRequestTimelineDate(lesson = {}) {
  return String(lesson.lessonDate || coachWeekDateForDay(lesson.day) || "");
}

function coachWeekOffsetForDate(value) {
  const date = value instanceof Date ? value : new Date(`${value}T12:00:00`);
  const targetDayOffset = date.getDay() === 0 ? -6 : 1 - date.getDay();
  const targetMonday = new Date(date.getFullYear(), date.getMonth(), date.getDate() + targetDayOffset);
  const today = coachScheduleToday();
  const currentDayOffset = today.getDay() === 0 ? -6 : 1 - today.getDay();
  const currentMonday = new Date(today.getFullYear(), today.getMonth(), today.getDate() + currentDayOffset);
  return Math.round((targetMonday - currentMonday) / 604800000);
}

function coachScheduleMonthValue(week = activeScheduleWeek()) {
  return String(week.startDate || "").slice(0, 7);
}
