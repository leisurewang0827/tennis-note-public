// 수업 하나를 어떻게 다루고 보여줄지 정하는 함수들.
//
// 화면(DOM)을 직접 만지지 않고 서버도 부르지 않는다. 값을 받아 판정해 돌려준다.
// 일부는 app.js 에 남은 읽기 도우미를 부른다. 그 이름은 호출 시점에 해석되므로
// 동작에는 문제가 없다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function adminTicketForMember(memberName, snapshot) {
  const ticket = (snapshot?.tickets || []).find((item) => item.member === memberName || `${item.member || ""}`.includes(memberName));
  return ticket || {};
}

function normalizeAdminLessonForCoachApp(lesson, snapshot) {
  const coach = adminCoachNameForCoachApp(lesson, snapshot);
  const rawText = `${lesson.type || ""} ${lesson.status || ""} ${coach}`;
  if (/무인|볼머신/.test(rawText)) return null;
  const member = lesson.member === "빈자리" || lesson.member === "보강대기" ? "" : lesson.member || "";
  if (!member && lesson.status === "available") return null;
  const duration = Number(lesson.durationMinutes) || 20;
  const ticket = adminTicketForMember(member, snapshot);
  const pending = lesson.status === "pending" || /요청|접수/.test(rawText);
  const ticketLabel = coach.includes("박창준") && member === "박민재"
    ? "박창준 코치 주 1회 개인 30분"
    : ticket.product || ticket.lessonKind || "회원권 연결";
  return {
    id: `admin-${lesson.id}`,
    day: lesson.day,
    time: lesson.time,
    coach,
    member: member || "변경요청",
    type: pending ? "변경요청" : `${lesson.makeup ? "보강" : "정규"} ${duration}분`,
    ticket: ticketLabel,
    status: pending ? "승인 대기" : lesson.status === "confirmed" ? "확인됨" : "예정",
    lessonSource: lesson.lessonSource || (lesson.makeup ? "makeup" : "regular"),
    remaining: Number(ticket.remaining ?? ticket.total ?? 8),
    task: pending ? "보강/변경 요청 확인" : "수업 후 코멘트/다음 커리큘럼",
    changeNote: pending ? "승인 필요" : "",
  };
}

function adminLessonsForCoachApp() {
  const snapshot = readAdminSnapshot();
  if (!snapshot || !Array.isArray(snapshot.lessons)) return [];
  return snapshot.lessons
    .map((lesson) => normalizeAdminLessonForCoachApp(lesson, snapshot))
    .filter(Boolean);
}

function ensureCoachLessonRecord(id) {
  let lesson = state.todayLessons.find((item) => item.id === id);
  // A cached editor can outlive a cancellation. Keep the draft intact,
  // but never reopen it over a newer cancelled occurrence.
  if (state.dataMode === "live" || state.liveProfileId) {
    const row = (state.liveLessons || []).find(item => item.id === id);
    const serverId = row?.serverLessonId || lesson?.serverLessonId;
    if (serverId && !lesson?.oneDayBooking && !row?.oneDayBooking) {
      const workspace = scheduleV2CoachWorkspace();
      const raw = workspace?.lessons?.find(item => item.id === serverId);
      const cancelled = status => ["cancelled", "canceled", "취소"].includes(status);
      if (cancelled(raw?.status) || cancelled(row?.serverStatus) || cancelled(row?.status)
        || (!row && lesson && workspace?.from && workspace?.to
          && lesson.lessonDate >= workspace.from && lesson.lessonDate <= workspace.to)) return null;
    }
  }
  if (lesson) return lesson;
  const source = weekLessons().find((item) => item.id === id)
    || ownTodayLessons().find(item => item.id === id && (canProcessLesson(item) || canRescheduleLesson(item)));
  if (!source) return null;
  lesson = { ...source };
  state.todayLessons.push(lesson);
  return lesson;
}

function lessonBelongsToCurrentCoach(lesson = {}) {
  const roleId = currentCoachRoleId();
  const lessonRoleId = String(lesson.coachRoleId || lesson.coach_role_id || "").trim();
  if (roleId && lessonRoleId) return roleId === lessonRoleId;
  if (roleId && (state.dataMode === "live" || state.liveProfileId)) return false;
  return canonicalCoachName(lesson.coach) === currentCoachName();
}

function lessonAssignedToCurrentCoachForTasks(lesson = {}) {
  if (lesson.branchId && lesson.branchId !== state.coach?.branchId) return false;
  if ((state.dataMode === "live" || state.liveProfileId) && (!state.coach?.branchId || !currentCoachRoleId())) return false;
  const roleId = currentCoachRoleId();
  const lessonRoleId = String(lesson.coachRoleId || lesson.coach_role_id || "").trim();
  const substituteRoleId = String(lesson.substituteCoachRoleId || lesson.substitute_coach_role_id || "").trim();
  if (lesson.isSubstitute || substituteRoleId) {
    if (roleId && substituteRoleId) return roleId === substituteRoleId;
    if (roleId && lessonRoleId) return roleId === lessonRoleId;
    if (roleId && (state.dataMode === "live" || state.liveProfileId)) return false;
    return canonicalCoachName(lesson.coach) === currentCoachName();
  }
  if (roleId && lessonRoleId) return roleId === lessonRoleId;
  return lessonBelongsToCurrentCoach(lesson);
}

// The week picker belongs to the timetable, not the today dashboard.
function coachTodayRows() {
  if (!state.liveLessonsLoaded && state.dataMode !== "live" && !state.liveProfileId) return weekLessons();
  const today = localDateKey();
  return (state.liveLessons || []).filter(lesson => lesson.lessonDate === today
    && (!lesson.branchId || lesson.branchId === state.coach?.branchId)
    && !lesson.releasedRegularSlot && !lesson.pastReadOnlyHistory
    && !["cancelled", "holiday"].includes(lesson.serverStatus || lesson.status));
}

function ownTodayLessons() {
  const currentLessons = coachTodayRows();
  return currentLessons.filter((lesson) => (
    lessonAssignedToCurrentCoachForTasks(lesson)
    && !lesson.releasedMakeupSlot
    && lesson.status !== "available"
  ));
}

function isMakeupLesson(lesson) {
  return `${lesson.type || ""} ${lesson.status || ""}`.includes("보강");
}

function memberForLesson(lesson) {
  const names = String(lesson?.member || "")
    .split("&")
    .map((name) => name.trim())
    .filter(Boolean);
  return (
    state.members.find((member) => member.name === lesson?.member) ||
    state.members.find((member) => names.includes(member.name)) ||
    state.members.find((member) => names.some((name) => member.name.includes(name))) ||
    null
  );
}

function canProcessLesson(lesson) {
  if (!lesson) return false;
  if (!lessonAssignedToCurrentCoachForTasks(lesson)) return false;
  if (lesson.v2Permissions) return lesson.v2Permissions.canProcess === true;
  return true;
}

function lessonOutcomeWindowOpen(lesson, now = new Date()) {
  if (!lesson) return false;
  const lessonDate = String(lesson.lessonDate || lesson.lesson_date || "").trim();
  const lessonTime = String(lesson.time || lesson.startTime || lesson.start_time || "").slice(0, 5);
  const strictLiveLesson = Boolean(state.dataMode === "live" || state.liveProfileId || lesson.serverLessonId);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lessonDate) || !/^\d{2}:\d{2}$/.test(lessonTime)) {
    return !strictLiveLesson;
  }
  const today = localDateKey(now);
  if (lessonDate < today) return true;
  if (lessonDate > today) return false;
  const startMinutes = minutesFromTime(lessonTime);
  if (!Number.isFinite(startMinutes)) return !strictLiveLesson;
  const durationMinutes = Math.max(1, Number(lesson.durationMinutes) || lessonDuration(lesson));
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  return currentMinutes >= startMinutes + durationMinutes;
}

function lessonOutcomeGuardMessage() {
  return "수업 종료 후 피드백 완료와 회원권 횟수 차감을 처리할 수 있습니다.";
}

function transferredTodayLessons() {
  const currentLessons = coachTodayRows();
  return currentLessons.filter((lesson) => (
    lesson.isSubstitute
    && (currentCoachRoleId() ? lesson.originalCoachRoleId === currentCoachRoleId() : canonicalCoachName(lesson.originalCoach) === currentCoachName())
    && canonicalCoachName(lesson.coach) !== currentCoachName()
    && !lesson.releasedMakeupSlot
  ));
}

function canRescheduleLesson(lesson) {
  if (!lesson) return false;
  if (!lessonAssignedToCurrentCoachForTasks(lesson)) return false;
  if (lesson.v2Permissions && lesson.v2Permissions.canEdit !== true) return false;
  if (lesson.serverStatus) return lesson.serverStatus === "scheduled";
  return !["완료", "취소", "노쇼", "변경 요청"].includes(lesson.status);
}

function canMarkRegularLessonAbsent(lesson) {
  return canRescheduleLesson(lesson) && String(lesson.lessonSource || lesson.lesson_source || "regular") === "regular";
}

function todayLessonPriority(lesson = {}, now = new Date()) {
  const start = minutesFromTime(String(lesson.time || ""));
  const current = now.getHours() * 60 + now.getMinutes();
  if (!Number.isFinite(start)) return { group: 3, distance: Number.MAX_SAFE_INTEGER, start: Number.MAX_SAFE_INTEGER };
  const end = start + Math.max(1, Number(lesson.durationMinutes) || lessonDuration(lesson));
  if (start <= current && current < end) return { group: 0, distance: 0, start };
  if (start > current) return { group: 1, distance: start - current, start };
  return { group: 2, distance: current - end, start: -start };
}

function compareTodayLessonsByNearest(left, right, now = new Date()) {
  const leftPriority = todayLessonPriority(left, now);
  const rightPriority = todayLessonPriority(right, now);
  return leftPriority.group - rightPriority.group
    || leftPriority.distance - rightPriority.distance
    || leftPriority.start - rightPriority.start;
}

function lessonCreditUnits(lesson = {}) {
  const duration = Math.max(1, Number(lesson.durationMinutes) || lessonDuration(lesson));
  const ticketUnit = Math.max(1, Number(lesson.ticketLessonMinutes) || duration);
  return Math.max(1, Math.ceil(duration / ticketUnit));
}

function lessonDurationUsageLabel(lesson = {}) {
  const duration = Math.max(1, Number(lesson.durationMinutes) || lessonDuration(lesson));
  const units = lessonCreditUnits(lesson);
  return `${duration}분${units > 1 ? ` · ${units}회 사용` : ""}`;
}

function coachLessonStateClass(lesson = {}) {
  return coachLessonCardState(lesson).className;
}

function coachLessonVisualKind(lesson = {}) {
  const source = String(lesson.lessonSource || lesson.lesson_source || "").toLowerCase();
  if (lesson.releasedMakeupSlot || lesson.status === "available") return "released";
  if (["no_show", "cancelled_late"].includes(String(lesson.serverStatus || lesson.status || "").toLowerCase())) return "noShow";
  if (source === "makeup" || String(lesson.type || "").includes("보강")) return "makeup";
  if (source === "one_day") return "coupon";
  if (source === "coupon" || String(lesson.type || "").includes("쿠폰")) return "coupon";
  if (lessonDuration(lesson) === 30) return "regular30";
  return "regular";
}

let coachPastAbsenceScopeEpoch = 0;
let coachPastAbsenceCurrentScope = null;
function beginCoachPastAbsenceScope(client) {
  coachPastAbsenceCurrentScope = null;
  const epoch = ++coachPastAbsenceScopeEpoch;
  const branch = String(state.coach?.branchId || ""), profile = String(state.liveProfileId || ""), role = String(currentCoachRoleId() || "");
  const token = client?.getSession?.()?.access_token || "";
  if (!branch || !profile || !role || !token || state.dataMode !== "live") return null;
  const sameIdentity = () => {
    try {
      return state.dataMode === "live" && String(state.coach?.branchId || "") === branch
        && String(state.liveProfileId || "") === profile && String(currentCoachRoleId() || "") === role
        && client?.getSession?.()?.access_token === token;
    } catch { return false; }
  };
  return { branch, profile, role, epoch, sameIdentity };
}
function activateCoachPastAbsenceScope(scope, responseBranch) {
  if (!scope || scope.epoch !== coachPastAbsenceScopeEpoch || !scope.sameIdentity()
    || String(responseBranch || "") !== scope.branch) return false;
  coachPastAbsenceCurrentScope = scope;
  return true;
}
function coachPastAbsenceProof(scope, branch, lessonId, coachRoleId, userId, ticketId, lessonRows, participantPairs, memberName) {
  const value = x => String(x || "");
  if (!scope || coachPastAbsenceCurrentScope !== scope || scope.epoch !== coachPastAbsenceScopeEpoch || !scope.sameIdentity()
    || value(branch) !== scope.branch || !value(lessonId) || !value(coachRoleId) || value(coachRoleId) !== scope.role
    || !value(userId) || !value(ticketId) || !value(memberName)) return null;
  const lessons = (Array.isArray(lessonRows) ? lessonRows : []).filter(x => value(x.id) === value(lessonId));
  if (lessons.length !== 1 || value(lessons[0].coachRoleId || lessons[0].coach_role_id) !== value(coachRoleId)) return null;
  const pairs = (Array.isArray(participantPairs) ? participantPairs : []).filter(x => value(x.userId || x.user_id) === value(userId) && value(x.ticketId || x.ticket_id) === value(ticketId));
  if (pairs.length !== 1) return null;
  return { scope, branch: value(branch), lessonId: value(lessonId), coachRoleId: value(coachRoleId), userId: value(userId), ticketId: value(ticketId), memberName: value(memberName) };
}
function coachPastAbsenceProofCurrent(proof, entitlement, slot) {
  return !!proof && !!proof.scope && coachPastAbsenceCurrentScope === proof.scope
    && proof.scope.epoch === coachPastAbsenceScopeEpoch && proof.scope.sameIdentity()
    && proof.branch === proof.scope.branch && proof.lessonId === String(entitlement.sourceLessonId || "")
    && proof.coachRoleId === String(entitlement.coachRoleId || "")
    && proof.userId === String(entitlement.userId || "") && proof.ticketId === String(entitlement.ticketId || "")
    && slot.pastAbsenceProof === proof && slot.userId === proof.userId && slot.ticketId === proof.ticketId;
}

// Display-only grouping; underlying rights, history and booking arrays are unchanged.
function coachPastGroupTuple(item) {
  const fields=[item?.sourceLessonId,item?.branchId || item?.pastAbsenceProof?.branch,item?.coachRoleId,item?.lessonDate,String(item?.time || "").slice(0,5),Number(item?.durationMinutes)];
  if (fields.some(x => !x) || !Number.isSafeInteger(fields[5]) || fields[5]<=0) return "";
  return JSON.stringify(fields.map(String));
}
function coachPastGroupContext(id, expectedSlot) {
  const source=String(id || "").startsWith("past-group:") ? String(id).slice(11) : "";
  if (!source) return null;
  const rows=[...(state.releasedMakeupSlots || []).filter(x => x?.releasedMakeupSlot===true && x?.historicalReleasedSlot===true),...(state.pastReadOnlyHistory || [])]
    .filter(x => String(x?.sourceLessonId || "")===source);
  if (rows.length!==2) return null;
  const tuple=coachPastGroupTuple(rows[0]);if (!tuple || rows.some(x => coachPastGroupTuple(x)!==tuple)) return null;
  const contexts=rows.map(x => coachPastAbsenceDetailContext(x.pastReadOnlyHistory===true ? x.id : x.entitlementId,x));
  if (contexts.some(x => !x) || new Set(contexts.map(x => String(x.slot.userId || ""))).size!==2
    || contexts.some(x => !x.slot.userId || !x.slot.ticketId || !x.slot.member)) return null;
  const [lessonId,branch,role,date,time,duration]=JSON.parse(tuple);
  if (expectedSlot && (expectedSlot.pastAbsenceGroup!==true || String(expectedSlot.id || "")!==String(id)
    || coachPastGroupTuple(expectedSlot)!==tuple)) return null;
  const members=contexts.map(x => ({name:x.slot.member, status:x.historyOnly
    ? (x.closedStatus==="expired" ? "보강권 만료" : "보강권 취소")
    : (x.entitlement.status==="booked" ? "보강 예약됨" : "보강 대기")}));
  return {groupOnly:true,slot:{sourceLessonId:lessonId,branchId:branch,coachRoleId:role,lessonDate:date,time,durationMinutes:Number(duration),member:members.map(x=>x.name).join(" · ")},members,date,time};
}
function coachProjectPastAbsenceGroups(items) {
  const selected=Array.isArray(items)?items:[],groups=new Map();
  for(const item of selected){if (!(item?.pastReadOnlyHistory===true || (item?.releasedMakeupSlot===true && item?.historicalReleasedSlot===true))) continue;
    const tuple=coachPastGroupTuple(item);if (!tuple) continue;const list=groups.get(tuple)||[];list.push(item);groups.set(tuple,list);}
  const used=new Set(),result=[];
  for(const item of selected){const history=item?.pastReadOnlyHistory===true,eligible=history || (item?.releasedMakeupSlot===true && item?.historicalReleasedSlot===true),tuple=eligible?coachPastGroupTuple(item):"",group=tuple?groups.get(tuple):null;
    if (!group || group.length<2){if (!history || coachPastAbsenceProofCurrent(item.pastAbsenceProof,item,item)) result.push(item);continue;}
    if (used.has(tuple)) continue;used.add(tuple);
    const id='past-group:'+String(item.sourceLessonId || ''),context=coachPastGroupContext(id),parts=JSON.parse(tuple);
    result.push({id,pastAbsenceGroup:true,sourceLessonId:parts[0],branchId:parts[1],coachRoleId:parts[2],lessonDate:parts[3],time:parts[4],durationMinutes:Number(parts[5]),day:item.day,coach:item.coach,
      member:context ? context.slot.member : "불참 이력 확인 필요",type:"불참 수업",task:"보강 상태 확인",lessonSource:"regular",status:"cancelled",serverStatus:"cancelled"});
  }
  return result;
}

function coachPastAbsenceDetailContext(entitlementId, expectedSlot) {
  const id = String(entitlementId || "");
  if (!id) return null;
  if (id.startsWith("past-group:")) return coachPastGroupContext(id, expectedSlot);
  if (id.startsWith("history:")) {
    const matches=(state.pastReadOnlyHistory || []).filter(x => String(x.id || "")===id);
    if (matches.length!==1) return null;
    const h=matches[0],proof=h.pastAbsenceProof,date=String(h.lessonDate || ""),time=String(h.time || "").slice(0,5);
    if (h.pastReadOnlyHistory!==true || !["cancelled","expired"].includes(h.closedStatus)
      || !coachPastAbsenceProofCurrent(proof,h,h) || (!canProcessLesson(h) && !canRescheduleLesson(h))
      || String(state.coach?.branchId || "")!==proof.branch || String(h.branchId || "")!==proof.branch) return null;
    const start=/^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time) ? Date.parse(date+"T"+time+":00+09:00") : NaN;
    if (!Number.isFinite(start) || start>=Date.now() || new Date(start+9*60*60*1000).toISOString().slice(0,16)!==date+"T"+time) return null;
    if (expectedSlot && (expectedSlot.pastReadOnlyHistory!==true || ["id","sourceLessonId","coachRoleId","userId","ticketId","lessonDate","time"].some(k => String(expectedSlot[k] || "")!==String(h[k] || "")))) return null;
    return {slot:{...h,member:proof.memberName},date,time,historyOnly:true,closedStatus:h.closedStatus};
  }

  const slots = (state.releasedMakeupSlots || []).filter((item) => String(item.entitlementId || "") === id);
  const entitlements = [...(state.makeupEntitlements || []), ...(state.pastLegacyAbsenceEntitlements || [])]
    .filter((item) => String(item.id || "") === id);
  if (slots.length !== 1 || entitlements.length !== 1) return null;
  const slot = slots[0], entitlement = entitlements[0];
  const proof = entitlement.pastAbsenceProof;
  if (!coachPastAbsenceProofCurrent(proof, entitlement, slot)) return null;
  if (slot.releasedMakeupSlot !== true || slot.historicalReleasedSlot !== true
    || !["open", "booked"].includes(entitlement.status)
    || (!canProcessLesson(slot) && !canRescheduleLesson(slot))) return null;
  const date = String(slot.lessonDate || ""), time = String(slot.time || "").slice(0, 5);
  const start = /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time)
    ? Date.parse(`${date}T${time}:00+09:00`) : NaN;
  if (!Number.isFinite(start) || start >= Date.now()
    || new Date(start + 9 * 60 * 60 * 1000).toISOString().slice(0, 10) !== date) return null;
  if (!slot.sourceLessonId || String(slot.sourceLessonId) !== String(entitlement.sourceLessonId || "")
    || !slot.coachRoleId || String(slot.coachRoleId) !== String(entitlement.coachRoleId || "")
    || date !== String(entitlement.originalDate || "")
    || time !== String(entitlement.originalTime || "").slice(0, 5)) return null;
  const branchId = String(state.coach?.branchId || "");
  if ((branchId && String(entitlement.branchId || "") !== branchId)
    || (slot.branchId && String(slot.branchId) !== branchId)
    || ((state.dataMode === "live" || state.liveProfileId) && !branchId)) return null;
  if (expectedSlot && (expectedSlot.releasedMakeupSlot !== true || expectedSlot.historicalReleasedSlot !== true
    || ["entitlementId", "sourceLessonId", "coachRoleId", "lessonDate", "time"].some((key) => String(expectedSlot[key] || "") !== String(slot[key] || "")))) return null;
  return { slot: { ...slot, member: proof.memberName }, entitlement, date, time };
}

function coachScheduleLessonActionAttrs(lesson = {}) {
  const segmentAttrs = coachDisplaySegmentAttrs(lesson);
  if (lesson.branchId && lesson.branchId !== state.coach?.branchId) return 'disabled aria-label="지점 확인 필요"';
  if (lesson.oneDayBooking) {
    const assigned = currentCoachRoleId() && String(lesson.coachRoleId || "") === currentCoachRoleId();
    return assigned && lesson.serverOneDayBookingId
      ? `data-edit-lesson-id="${escapeHtml(lesson.id)}" aria-label="원데이 피드백 상세"`
      : `disabled aria-label="원데이 예약 읽기 전용"`;
  }
  if (!canProcessLesson(lesson) && !canRescheduleLesson(lesson)) {
    return `disabled aria-label="${escapeHtml(lesson.member || "회원")} 다른 코치 수업 읽기 전용"`;
  }
  if (lesson.pastAbsenceGroup === true) {
    return coachPastAbsenceDetailContext(lesson.id,lesson)
      ? `data-coach-past-absence-id="${escapeHtml(lesson.id)}" aria-label="그룹 불참 수업 상세"`
      : 'disabled aria-label="그룹 불참 수업의 최신 상태를 확인해 주세요."';
  }
  if (lesson.pastReadOnlyHistory === true) {
    return coachPastAbsenceDetailContext(lesson.id, lesson)
      ? `data-coach-past-absence-id="${escapeHtml(lesson.id)}" aria-label="${escapeHtml(lesson.member || "회원")} 과거 불참 수업 상세"`
      : 'disabled aria-label="불참 수업의 최신 상태와 담당 코치를 확인해 주세요."';
  }
  if (lesson.releasedMakeupSlot) {
    if (lesson.historicalReleasedSlot) {
      return coachPastAbsenceDetailContext(lesson.entitlementId, lesson)
        ? `data-coach-past-absence-id="${escapeHtml(lesson.entitlementId)}" aria-label="${escapeHtml(lesson.member || "회원")} 과거 불참 수업 상세"`
        : 'disabled aria-label="불참 수업의 최신 상태와 담당 코치를 확인해 주세요."';
    }
    return `data-restore-absence-id="${lesson.entitlementId || ""}" aria-label="${lesson.member || "회원"} 불참 수업 상세"`;
  }
  return `data-edit-lesson-id="${lesson.id}"${segmentAttrs}`;
}

function coachLessonColorStyle(lesson, policy) {
  const kind = coachLessonVisualKind(lesson);
  if (kind === "released") return "--lesson-color:#111827";
  const changed = ["makeup", "coupon"].includes(kind);
  const fallback = { regular: "#2f6fc4", regular30: "#2f6fc4", makeup: "#7357ad", coupon: "#7357ad", noShow: "#7357ad" };
  const custom = (policy?.lessonColorRules || []).find((rule) => rule.match && `${lesson.type || ""} ${lesson.lessonSource || ""}`.includes(rule.match));
  const saved = changed
    ? policy?.lessonColors?.changed || ""
    : custom?.color || policy?.lessonColors?.[kind] || "";
  const color = /^#[0-9a-f]{6}$/i.test(saved) ? saved : fallback[kind];
  return `--lesson-color:${color}`;
}

function recordableCoachLessons() {
  const lessons = ownTodayLessons();
  if (lessons.length || state.dataMode === "live") return lessons;
  return state.todayLessons;
}

function lessonRecordOptions(selectedId) {
  const lessons = [...recordableCoachLessons()];
  const selected = coachRecordWriterLesson(selectedId);
  if (selected && !lessons.some((lesson) => lesson.id === selected.id)) lessons.unshift(selected);
  return lessons
    .map((lesson) => `<option value="${escapeHtml(lesson.id)}" ${lesson.id === selectedId ? "selected" : ""}>${escapeHtml(lesson.lessonDate || lesson.day)} ${escapeHtml(lesson.time)} · ${escapeHtml(lesson.member)} · ${escapeHtml(lesson.type)}</option>`)
    .join("");
}

function requestCoachRoleId(request = {}) {
  return String(
    request.coachRoleId
    || request.coach_role_id
    || request.targetCoachRoleId
    || request.target_coach_role_id
    || "",
  ).trim();
}

function makeupRequestBelongsToCurrentCoach(request = {}) {
  const roleId = currentCoachRoleId();
  const targetRoleId = requestCoachRoleId(request);
  if (roleId && targetRoleId) return roleId === targetRoleId;
  if (state.dataMode === "live" || state.liveProfileId) return false;
  return canonicalCoachName(requestCoach(request)) === currentCoachName();
}

function coachLessonProcessingState(lesson = {}, now = new Date()) {
  // 원데이는 회원권 참가자 스냅샷이 없는 별도 예약이다.
  // 수업 상태만 표시하며 피드백 레코드의 존재를 추정하지 않는다.
  if (lesson.oneDayBooking === true && String(lesson.serverStatus || lesson.status || "").toLowerCase() === "completed") {
    return Object.freeze({ id: "completed", label: "수업 완료", actionLabel: "원데이 기록 보기", needsFeedback: false, resolved: true });
  }
  const participants = Array.isArray(lesson.v2Participants) ? lesson.v2Participants : [];
  const resolver = globalThis.TennisNoteUiLanguage?.lessonProcessingState;
  if (!resolver) {
    return lessonOutcomeWindowOpen(lesson, now)
      ? { id: "processing_required", label: "처리 필요", actionLabel: "피드백 작성", needsFeedback: true, resolved: false }
      : { id: "scheduled", label: "예정", actionLabel: "수업 보기", needsFeedback: false, resolved: false };
  }
  return resolver({
    lessonStatus: lesson.serverStatus || lesson.status,
    participantRecords: participants,
    participantCount: participants.length,
    hasEnded: lessonOutcomeWindowOpen(lesson, now),
    released: Boolean(lesson.releasedMakeupSlot || lesson.releasedRegularSlot),
    hasError: Boolean(lesson.completionNeedsReview),
    partialFailure: Boolean(lesson.groupPartialFailure),
  });
}

function lessonGroupDeductionSummary(lesson = {}, participants = []) {
  if (participants.length < 2 || !lessonChartFinalized(lesson)) return "";
  const deducted = participants.reduce((total, participant) => (
    total + (Number(participant.deductedSessions ?? participant.deducted_sessions) || 0)
  ), 0);
  const deductionRequested = participants.some((participant) => participant.deductionRequested === true || participant.deduction_requested === true);
  if (deductionRequested && deducted === 0) return `${participants.length}명 기록 완료 · 차감 확인 필요`;
  if (!deductionRequested && deducted === 0) return `${participants.length}명 완료 · 차감 없음`;
  return deducted === 1
    ? `${participants.length}명 완료 · 공유 회원권 1회 차감`
    : `${participants.length}명 완료 · 회원권 ${deducted}회 차감`;
}

function normalizedLessonCompletionErrorCode(error) {
  let code = error?.payload?.message || error?.payload?.code || error?.message || "server_error";
  if (typeof code === "string" && code.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(code);
      code = parsed.message || parsed.code || code;
    } catch {
      // Keep the provider message when it is not JSON.
    }
  }
  return String(code || "server_error").trim().slice(0, 120);
}

function lessonCompletionErrorMessage(code, { fromOfflineQueue = false } = {}) {
  const normalized = String(code || "server_error").toLowerCase();
  const mappings = [
    [["lesson_not_ended"], lessonOutcomeGuardMessage()],
    [["already_processed", "existing_final", "status_invalid", "concurrent_update"], "다른 화면에서 이미 처리됐습니다. 최신 상태를 다시 확인해 주세요."],
    [["ticket_units_unavailable", "ticket_unavailable", "remaining_sessions"], "차감 가능한 회원권 횟수가 없습니다. 회원권 잔여 횟수를 확인해 주세요."],
    [["ticket_expired", "ticket_paused", "ticket_inactive"], "만료·중지된 회원권입니다. 사용할 회원권을 먼저 확인해 주세요."],
    [["participant_ticket_mismatch", "participant_input_missing", "participant_reference_invalid"], "수업 회원과 회원권 연결이 맞지 않습니다. 최신 상태를 확인해 주세요."],
    [["group", "participant_missing"], "그룹수업 참가자 또는 회원권 연결이 일부 누락됐습니다. 전체 연결을 확인해 주세요."],
    [["next_curriculum", "curriculum_ref"], "다음 커리큘럼 서버 연결을 확인한 뒤 다시 시도해 주세요."],
    [["comment_too_short"], "코치 코멘트는 직접 5자 이상 작성해야 합니다."],
    [["comment_too_generic"], "짧은 칭찬이나 확인 문구만으로는 횟수 차감이 불가합니다."],
    [["comment_recent_duplicate", "comment_member_duplicate_limit"], "같은 회원에게 동일한 코멘트는 2회까지만 사용할 수 있습니다."],
    [["forbidden", "coach_required", "assigned_coach"], "담당 코치 또는 지정된 대타 코치만 처리할 수 있습니다."],
    [["login_required", "jwt", "session"], "로그인이 만료됐습니다. 다시 로그인한 뒤 작성 내용을 확인해 주세요."],
  ];
  const matched = mappings.find(([needles]) => needles.some((needle) => normalized.includes(needle)));
  if (matched) return matched[1];
  if (fromOfflineQueue) return "자동 동기화에 실패했습니다. 연결 상태를 확인한 뒤 최신 상태를 다시 확인해 주세요.";
  return `수업 완료 처리에 실패했습니다. 최신 상태를 다시 확인해 주세요. (오류 ${normalized.replace(/[^a-z0-9_:-]/g, "_").slice(0, 40) || "server_error"})`;
}

function coachCompletionPreflightMessage(status = "") {
  return ({
    superseded: "시간이 변경되어 종료된 이전 수업입니다. 최신 시간표를 다시 불러왔습니다.",
    prior_ticket: "이전 회원권에 연결된 수업입니다. 현재 회원권 일정에서 처리해 주세요.",
    session_limit: "회원권 횟수 종료로 닫힌 수업입니다. 현재 회원권을 확인해 주세요.",
    date_range: "회원권 기간 종료로 닫힌 수업입니다. 현재 회원권을 확인해 주세요.",
    ticket_status: "사용이 종료된 회원권의 수업입니다. 현재 회원권을 확인해 주세요.",
    member_absence: "회원 불참으로 종료된 수업입니다. 차감·피드백 처리 대상이 아닙니다.",
    admin_cancelled: "관리자가 취소한 수업입니다. 관리자 시간표에서 복구한 뒤 처리해 주세요.",
    cancelled: "취소 또는 변경된 수업입니다. 최신 시간표를 다시 불러왔습니다.",
    status_invalid: "현재 상태에서는 처리할 수 없는 수업입니다. 최신 시간표를 확인해 주세요.",
    lesson_not_found: "삭제되거나 교체된 수업입니다. 최신 시간표를 다시 불러왔습니다.",
    participants_missing: "수업 참가자 연결이 비어 있습니다. 관리자에게 연결 확인을 요청해 주세요.",
    participant_ticket_mismatch: "회원과 회원권 연결이 일치하지 않습니다. 관리자에게 연결 확인을 요청해 주세요.",
    ticket_unavailable: "회원권이 만료·중지·소진되어 처리할 수 없습니다.",
  })[String(status || "").toLowerCase()] || "최신 수업·회원권 상태를 확인하지 못했습니다. 다시 시도해 주세요.";
}

function coachLessonOccupiesSlot(lesson = {}, time = "", slotMinutes = scheduleBlockMinutes) {
  const status = String(lesson.status || "").trim().toLowerCase();
  if (["cancel", "cancelled", "canceled", "취소"].includes(status)) return false;
  const lessonStart = minutesFromTime(lesson.time || lesson.startTime || "");
  const slotStart = minutesFromTime(time);
  if (!Number.isFinite(lessonStart) || !Number.isFinite(slotStart)) return false;
  const lessonEnd = lessonStart + Math.max(1, lessonDuration(lesson));
  const slotEnd = slotStart + Math.max(1, Number(slotMinutes) || scheduleBlockMinutes);
  return lessonStart < slotEnd && lessonEnd > slotStart;
}


function coachRecordWriterActorMatches(actor = state.writingLessonActor) {
  if (state.dataMode !== "live" && !state.liveProfileId) return true;
  return Boolean(actor?.profileId && actor?.roleId && actor?.branchId
    && actor.profileId === String(state.liveProfileId || "")
    && actor.roleId === currentCoachRoleId()
    && actor.branchId === String(state.coach?.branchId || ""));
}


function coachRecordWriterLesson(id, actor = state.writingLessonActor) {
  const targetId = String(id || "").trim();
  if (!targetId || !coachRecordWriterActorMatches(actor)) return null;
  if (state.dataMode === "live" || state.liveProfileId) {
    const workspace = scheduleV2CoachWorkspace();
    const current = (state.liveLessons || []).find((item) => item.id === targetId);
    const serverId = String(current?.serverLessonId || current?.id || "");
    const authoritative = workspace?.lessons?.find((item) => String(item.id || "") === serverId);
    const from = String(workspace?.from || "");
    const to = String(workspace?.to || "");
    const date = String(authoritative?.lessonDate || "");
    const assignedRole = String(authoritative?.substitute?.coachRoleId || authoritative?.coachRoleId || "");
    if (state.scheduleV2SyncError || !current || !authoritative || workspace?.branchId !== actor.branchId
      || workspace?.actor?.userId !== actor.profileId || workspace?.actor?.coachRoleId !== actor.roleId
      || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)
      || date < from || date > to || date !== current.lessonDate || assignedRole !== actor.roleId
      || authoritative.status === "cancelled" || !lessonAssignedToCurrentCoachForTasks(current)
      || current.releasedMakeupSlot || ["available", "cancelled"].includes(current.status)) return null;
    // todayLessons is a draft cache, never the authority after a server refresh.
    return current;
  }
  const source = state.todayLessons.find((item) => item.id === targetId)
    || weekLessons().find((item) => item.id === targetId);
  if (!source || !lessonAssignedToCurrentCoachForTasks(source)
    || source.releasedMakeupSlot || ["available", "cancelled"].includes(source.status)) return null;
  return ensureCoachLessonRecord(targetId);
}
