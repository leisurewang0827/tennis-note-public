// 서버에서 코치 데이터를 불러와 화면 상태에 채우는 함수들.
//
// 서버(Supabase)에 붙는다. 권한은 여기가 아니라 RLS 정책이 책임진다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

async function hydrateCoachWorkspaceParticipantProcessingState(client, workspace = {}) {
  const lessonIds = [...new Set((workspace.lessons || []).map((lesson) => String(lesson.id || "")).filter(Boolean))];
  if (!lessonIds.length || !client?.selectRows) return workspace;
  try {
    workspace.attendanceLoaded751 = false;
    const chunks = [];
    for (let index = 0; index < lessonIds.length; index += 75) chunks.push(lessonIds.slice(index, index + 75));
    const rows = (await Promise.all(chunks.map((ids) => client.selectRows("tn_lesson_participant_records_v2", {
      select: "id,lesson_id,user_id,ticket_id,record_status,outcome,deduction_requested,deducted_sessions,updated_at,ticket_session_snapshot,ticket_session_snapshot_at",
      filters: { lesson_id: { in: ids } },
      limit: Math.max(100, ids.length * 4),
    })))).flat();
    workspace.attendanceLoaded751 = rows.every((row) => row && row.lesson_id && row.user_id);
    const recordsByLessonAndUser = new Map(rows.map((record) => [
      `${record.lesson_id}:${record.user_id}`,
      record,
    ]));
    workspace.lessons = (workspace.lessons || []).map((lesson) => ({
      ...lesson,
      participants: (lesson.participants || []).map((participant) => {
        const record = recordsByLessonAndUser.get(`${lesson.id}:${participant.userId}`);
        if (!record) return participant;
        return {
          ...participant,
          recordStatus: record.record_status || participant.recordStatus || "",
          outcome: record.outcome || participant.outcome || "",
          deductionRequested: record.deduction_requested === true,
          deductionRequestedKnown: true,
          deductedSessions: Number(record.deducted_sessions) || 0,
          recordTicketId: record.ticket_id || "",
          recordTicketKnown: true,
          ticketSessionSnapshot: record.ticket_session_snapshot || null,
          ticketSessionSnapshotAt: record.ticket_session_snapshot_at || "",
          updatedAt: record.updated_at || participant.updatedAt || "",
        };
      }),
    }));
  } catch (error) {
    console.warn("Tennis Note coach participant processing state read failed; keeping the confirmed workspace state.", error);
  }
  return workspace;
}

function coachPastLegacyEntitlements(workspace, rows, scope) {
  if (!scope || !scope.sameIdentity() || workspace?.branchId !== scope.branch || !Array.isArray(rows)) return [];
  const lessons = Array.isArray(workspace.lessons) ? workspace.lessons : [];
  const existing = Array.isArray(workspace.makeupEntitlements) ? workspace.makeupEntitlements : [];
  const value = x => String(x || "");
  return rows.flatMap((row) => {
    const id = value(row.id), source = value(row.source_lesson_id), ticket = value(row.ticket_id);
    if (!id || !source || !ticket || value(row.branch_id) !== scope.branch || value(row.coach_role_id) !== scope.role
      || !["open", "booked"].includes(row.status)) return [];
    if (rows.filter(x => value(x.id) === id || (value(x.source_lesson_id) === source && value(x.ticket_id) === ticket)).length !== 1
      || existing.some(x => value(x.id) === id || (value(x.sourceLessonId) === source && value(x.ticketId) === ticket))) return [];
    const matches = lessons.filter(x => value(x.id) === source);
    if (matches.length !== 1) return [];
    const lesson = matches[0], date = value(lesson.lessonDate), time = value(lesson.startTime).slice(0, 5);
    const start = /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time) ? Date.parse(`${date}T${time}:00+09:00`) : NaN;
    if (lesson.status !== "cancelled" || value(lesson.coachRoleId) !== scope.role || !Number.isFinite(start) || start >= Date.now()) return [];
    const sourceParticipants = Array.isArray(lesson.participants) ? lesson.participants : [];
    if (sourceParticipants.some(x => !value(x?.userId) || !value(x?.ticketId))) return [];
    const participants = sourceParticipants.filter(x => value(x.ticketId) === ticket);
    if (participants.length !== 1 || !value(participants[0].userId) || !value(participants[0].name)) return [];
    return [{ id, sourceLessonId: source, ticketId: ticket, userId: value(participants[0].userId),
      memberName: value(participants[0].name), coachRoleId: scope.role, branchId: scope.branch,
      durationMinutes: Number(row.duration_minutes) || 20, status: row.status,
      reason: row.reason || "회원 사전 불참", bookedLessonId: row.booked_lesson_id || "", pastAbsenceOnly: true }];
  });
}

function coachFutureLegacyEntitlements(workspace, rows, scope, now = Date.now()) {
  if (!scope || !scope.sameIdentity() || workspace?.branchId !== scope.branch
    || String(workspace.actor?.coachRoleId || "") !== scope.role
    || String(workspace.actor?.userId || "") !== scope.profile || !Array.isArray(rows)) return [];
  const lessons = Array.isArray(workspace.lessons) ? workspace.lessons : [];
  const existing = Array.isArray(workspace.makeupEntitlements) ? workspace.makeupEntitlements : [];
  const value = x => String(x || "");
  return rows.flatMap(row => {
    const id = value(row?.id), source = value(row?.source_lesson_id), ticket = value(row?.ticket_id);
    if (!id || !source || !ticket || value(row.branch_id) !== scope.branch || value(row.coach_role_id) !== scope.role
      || !["open", "booked"].includes(row.status)) return [];
    if (rows.filter(x => value(x?.id) === id || (value(x?.source_lesson_id) === source && value(x?.ticket_id) === ticket)).length !== 1
      || existing.some(x => value(x.id) === id || (value(x.sourceLessonId) === source && value(x.ticketId) === ticket))) return [];
    const matches = lessons.filter(x => value(x.id) === source);
    if (matches.length !== 1) return [];
    const lesson = matches[0], date = value(lesson.lessonDate), time = value(lesson.startTime).slice(0, 5);
    const start = /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time) ? Date.parse(`${date}T${time}:00+09:00`) : NaN;
    const duration = Number(row.duration_minutes);
    if (lesson.status !== "cancelled" || value(lesson.coachRoleId) !== scope.role || !Number.isFinite(start) || start <= now
      || new Date(start + 9 * 60 * 60 * 1000).toISOString().slice(0, 16) !== `${date}T${time}`
      || !Number.isSafeInteger(duration) || duration <= 0 || duration !== Number(lesson.durationMinutes)) return [];
    const participants = Array.isArray(lesson.participants) ? lesson.participants : [];
    if (participants.some(x => !value(x?.userId) || !value(x?.ticketId))) return [];
    const matching = participants.filter(x => value(x.ticketId) === ticket);
    if (matching.length !== 1 || !value(matching[0].userId) || !value(matching[0].name)) return [];
    const proof = coachPastAbsenceProof(scope, workspace.branchId, source, scope.role,
      value(matching[0].userId), ticket, lessons, participants, value(matching[0].name));
    if (!proof) return [];
    return [{ id, sourceLessonId: source, ticketId: ticket, userId: proof.userId,
      memberName: proof.memberName, coachRoleId: scope.role, branchId: scope.branch,
      durationMinutes: duration, status: row.status, reason: row.reason || "회원 사전 불참",
      bookedLessonId: row.booked_lesson_id || "", futureLegacyAbsence: true }];
  });
}

// Read-only projection: closed entitlements never enter booking/released-slot state.
function coachClosedAbsenceHistory(workspace, legacyRows, v2Rows, scope, now = Date.now()) {
  const value = x => String(x || "");
  if (!scope || !scope.sameIdentity() || workspace?.branchId !== scope.branch
    || value(workspace.actor?.coachRoleId) !== scope.role || value(workspace.actor?.userId) !== scope.profile
    || !Array.isArray(legacyRows) || !Array.isArray(v2Rows) || legacyRows.length >= 300 || v2Rows.length >= 300) return [];
  const lessons = Array.isArray(workspace.lessons) ? workspace.lessons : [];
  const all = [...legacyRows.map(row => ({row, kind:"legacy"})), ...v2Rows.map(row => ({row, kind:"v2"}))];
  const active = Array.isArray(workspace.makeupEntitlements) ? workspace.makeupEntitlements : [];
  return all.flatMap(({row,kind}) => {
    const id=value(row?.id), source=value(row?.source_lesson_id), ticket=value(row?.ticket_id), status=value(row?.status);
    if (!id || !source || !ticket || !["cancelled","expired"].includes(status)
      || value(row.branch_id)!==scope.branch || value(row.coach_role_id)!==scope.role) return [];
    if (all.filter(x => value(x.row?.id)===id || (value(x.row?.source_lesson_id)===source && (
      (kind==="v2" && x.kind==="v2" && value(row.user_id) && value(x.row?.user_id)===value(row.user_id))
      || (value(x.row?.ticket_id)===ticket && (kind==="legacy" || x.kind==="legacy" || !value(row.user_id) || !value(x.row?.user_id)))))).length!==1
      || active.some(x => value(x.sourceLessonId)===source && !["cancelled","expired"].includes(value(x.status)) && (
        (kind==="v2" && value(row.user_id) && value(x.userId)===value(row.user_id))
        || (value(x.ticketId)===ticket && (kind==="legacy" || !value(row.user_id) || !value(x.userId)))))) return [];
    const matches=lessons.filter(x => value(x.id)===source);
    if (matches.length!==1) return [];
    const lesson=matches[0],date=value(lesson.lessonDate),time=value(lesson.startTime).slice(0,5),duration=Number(row.duration_minutes);
    const start=/^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time) ? Date.parse(`${date}T${time}:00+09:00`) : NaN;
    if (lesson.status!=="cancelled" || value(lesson.coachRoleId)!==scope.role || !Number.isFinite(start) || start>=now
      || new Date(start+9*60*60*1000).toISOString().slice(0,16)!==`${date}T${time}`
      || !Number.isSafeInteger(duration) || duration<=0 || duration!==Number(lesson.durationMinutes)) return [];
    const participants=Array.isArray(lesson.participants) ? lesson.participants : [];
    if (participants.some(p => !value(p?.userId) || !value(p?.ticketId))) return [];
    const found=participants.filter(p => value(p.ticketId)===ticket && (kind!=="v2" || value(p.userId)===value(row.user_id)));
    if (found.length!==1 || !value(found[0].name) || (kind==="v2" && !value(row.user_id))) return [];
    const proof=coachPastAbsenceProof(scope,workspace.branchId,source,scope.role,value(found[0].userId),ticket,lessons,participants,value(found[0].name));
    if (!proof) return [];
    return [{id:`history:${kind}:${id}`,pastReadOnlyHistory:true,sourceLessonId:source,userId:proof.userId,ticketId:ticket,
      coachRoleId:scope.role,branchId:scope.branch,pastAbsenceProof:proof,member:proof.memberName,
      lessonDate:date,time,durationMinutes:duration,closedStatus:status}];
  });
}

async function coachLoadClosedAbsenceHistory(client, workspace, scope) {
  if (!scope || !scope.sameIdentity() || workspace?.branchId !== scope.branch) return null;
  const ids=[...new Set((workspace.lessons || []).filter(x => x?.status==="cancelled"
    && String(x.coachRoleId || "")===scope.role && x.id).map(x => String(x.id)))];
  if (!ids.length || ids.length>300) return null;
  const legacy=[],v2=[];
  try {
    for(let i=0;i<ids.length;i+=75) {
      const filters={branch_id:scope.branch,source_lesson_id:{in:ids.slice(i,i+75)}};
      const [a,b]=await Promise.all([
        client.selectRows("tn_makeup_entitlements",{select:"id,source_lesson_id,ticket_id,branch_id,coach_role_id,duration_minutes,status",filters,limit:300}),
        client.selectRows("tn_makeup_entitlements_v2",{select:"id,source_lesson_id,user_id,ticket_id,branch_id,coach_role_id,duration_minutes,status",filters,limit:300}),
      ]);
      if (!Array.isArray(a) || !Array.isArray(b) || a.length>=300 || b.length>=300 || !scope.sameIdentity()) return null;
      legacy.push(...a);v2.push(...b);
    }
    if (legacy.length>=300 || v2.length>=300) return null;
    return {legacy,v2};
  } catch (_) { return null; }
}

// Some workspace projections omit the employment period. Only resolve roles
// already returned for this branch. Never match a name or use another snapshot.
async function coachLoadShiftDates(client, workspace) {
  const coaches = Array.isArray(workspace.coaches) ? workspace.coaches : [];
  const missing = coaches.filter(coach => coach.roleId && (
    (coach.employmentStartedOn === undefined && coach.employment_started_on === undefined)
    || (coach.employmentEndedOn === undefined && coach.employment_ended_on === undefined)
  ));
  for (let i = 0; i < missing.length; i += 40) {
    const batch = missing.slice(i, i + 40);
    try {
      const rows = await client.selectRows("tn_coach_roles", {
        select: "id,branch_id,employment_started_on,employment_ended_on",
        filters: { branch_id: workspace.branchId, id: { in: batch.map(coach => coach.roleId) } },
        limit: batch.length, requireFresh: true, requireCurrentSession: true, retryAuth: false,
      });
      for (const coach of batch) {
        const row = rows.find(item => item.branch_id === workspace.branchId && item.id === coach.roleId);
        if (!row) continue;
        coach.employmentStartedOn = row.employment_started_on;
        coach.employmentEndedOn = row.employment_ended_on;
      }
    } catch {
      // Keep lessons visible. Missing dates must not grant permission to add.
      break;
    }
  }
}

async function syncCoachScheduleV2(options = {}) {
  const client = window.TennisNoteDataClient;
  const requestId = ++coachScheduleV2RequestSequence;
  const branchId = state.coach?.branchId || "";
  const pastAbsenceScope = beginCoachPastAbsenceScope(client);
  if (!client?.rpc || !client.getSession?.()?.access_token || !branchId) return false;
  const week = activeScheduleWeek();
  const syncRange = coachScheduleV2SyncRange(week);
  const moveActor = state.coach;
  const moveProfile = state.liveProfileId;
  const moveRole = moveActor.coachRoleId;
  const sameOriginActor = () => {
    const session = client.getSession?.();
    return Boolean(moveProfile && moveRole && state.liveProfileId === moveProfile && session?.access_token
      && state.coach?.coachRoleId === moveRole && state.coach?.branchId === branchId
      && (!moveActor.authUserId || client.sessionSubject?.(session) === moveActor.authUserId));
  };
  const originStaff = {
    rpc: (name, args) => client.rpc(name, args),
    refresh: async () => {
      const updated = await syncCoachLessonsFromServer().catch(() => false);
      renderAll();
      showToast(updated ? "원래 시간으로 복원했습니다." : "복원됐습니다. 시간표를 새로고침해 주세요.");
    },
    actions: (row, cell, trigger) => {
      const date = row.original_lesson_date;
      const time = row.original_start_time.slice(0, 5);
      const day = ["일","월","화","수","목","금","토"][new Date(date + "T12:00:00+09:00").getUTCDay()];
      const policy = loadCoachSchedulePolicy();
      const coach = policy.coaches.find(item => String(item.roleId || item.id) === row.coach_role_id);
      const old = cell.querySelector("[data-restore-absence-id]");
      const released = old?.dataset.restoreAbsenceId === row.event ? coachReleasedAbsenceStatus(row.event) : null;
      const other = cell.querySelector("[data-edit-lesson-id], [data-coach-past-absence-id]");
      const start = minutesFromTime(time);
      const occupied = (state.liveLessons || []).some(lesson => lesson.coachRoleId === row.coach_role_id
        && lesson.lessonDate === date && !lesson.releasedMakeupSlot && !lesson.pastReadOnlyHistory
        && !["cancelled","holiday"].includes(lesson.status)
        && minutesFromTime(lesson.time) < start + 20 && minutesFromTime(lesson.time) + lessonDuration(lesson) > start);
      const canAdd = !occupied && !other && coach && Date.parse(date + "T" + time + ":00+09:00") > Date.now()
        && coachWeekDateForDay(day) === date && coachSlotAccess(coach, day, time, 20, policy).allowed
        && (released ? released.canAdd : Boolean(cell.querySelector("[data-coach-add-lesson], .released-makeup-slot")));
      return {
        add: canAdd ? () => {
          if (released && !coachReleasedAbsenceStatus(row.event).canAdd) return showToast("시간표를 새로고침해 주세요.");
          openCoachQuickAdd({ dataset: { date, day, time, coachRoleId: row.coach_role_id } });
        } : null,
        move: released?.canMove ? () => openCoachReleasedAbsenceActions(row.event, trigger, true) : null,
        record: other && !other.disabled ? () => other.click() : null,
      };
    },
  };
  const readOrigins = (event = null) => client.rpc("tn_schedule_v2_origin_history", {
    target_branch_id: branchId, target_from: week.startDate, target_to: week.endDate, target_event: event,
  });
  const cacheKey = `${moveProfile}:${moveActor.coachRoleId}:${branchId}:${week.startDate}:${syncRange.startDate}:${syncRange.endDate}`;
  const operationScope = JSON.stringify([moveProfile, moveRole, branchId]);
  if (state.scheduleOperationScope !== operationScope) {
    state.scheduleOperationDays = [];
    state.scheduleOperationScope = operationScope;
  }
  const cached = coachScheduleV2WorkspaceCache;
  if (!options.force && cached?.key === cacheKey && Array.isArray(cached.originRows) && Date.now() - cached.loadedAt < 10_000) {
    const verified = cached.pastAbsenceScope?.sameIdentity?.() && activateCoachPastAbsenceScope(pastAbsenceScope, cached.workspace?.branchId);
    cached.pastAbsenceScope = verified ? pastAbsenceScope : null;
    window.TennisNoteScheduleLanes?.useOrigins?.(cached.originRows, readOrigins, sameOriginActor, originStaff);
    return applyScheduleV2CoachWorkspace(cached.workspace, cached.oneDayRows, cached.roster, cached.legacyChangeRequests, cached.pastAbsenceScope);
  }
  try {
    const [workspace, oneDayRows, roster, operationDays, pendingChangeRequests, adminMoves, memberMoves, changes759, originRows] = await Promise.all([
      client.rpc("tn_schedule_v2_coach_workspace", {
        target_branch_id: branchId,
        target_from: syncRange.startDate,
        target_to: syncRange.endDate,
      }),
      client.rpc("tn_visible_one_day_bookings", {}).catch(() => []),
      client.rpc("tn_schedule_v2_coach_member_roster", {
        target_branch_id: branchId,
      }).catch(() => null),
      client.rpc("tn_schedule_v2_operation_days_between", {
        target_branch_id: branchId,
        target_from: week.startDate,
        target_to: week.endDate,
      }).catch(() => null),
      client.selectRows("tn_lesson_change_requests", {
        select: "id,lesson_id,requester_user_id,requested_lesson_date,requested_start_time,reason,policy_window,policy_snapshot,policy_revision,status,original_lesson_date,original_start_time,reviewed_note,deducted_sessions,decided_at,created_at,updated_at",
        filters: { status: "pending" },
        order: "created_at.desc",
        limit: 300,
      }).catch(() => client.selectRows("tn_lesson_change_requests", {
        select: "id,lesson_id,requester_user_id,requested_lesson_date,requested_start_time,reason,policy_window,status,original_lesson_date,original_start_time,reviewed_note,deducted_sessions,decided_at,created_at",
        filters: { status: "pending" },
        order: "created_at.desc",
        limit: 300,
      }).catch(() => null)),
      client.rpc("tn_coach_admin_lesson_moves", {
        target_branch_id: branchId,
        target_from: syncRange.startDate,
        target_to: syncRange.endDate,
      }).catch(() => []),
      client.rpc("tn_schedule_v2_member_lesson_moves", {
        target_branch_id: branchId,
        target_from: syncRange.startDate,
        target_to: syncRange.endDate,
      }).catch(() => null),
      client.rpc("tn_coach_changes759", {
        target_branch: branchId, target_from: syncRange.startDate, target_to: syncRange.endDate,
      }, { requireCurrentSession:true, retryAuth:false, requireFresh:true }).catch(() => null),
      window.TennisNoteScheduleLanes?.readOriginRows?.(readOrigins, () =>
        requestId === coachScheduleV2RequestSequence && activeScheduleWeek().startDate === week.startDate && sameOriginActor()),
    ]);
    if (requestId !== coachScheduleV2RequestSequence) return false;
    if (!workspace?.branchId || !Array.isArray(workspace.lessons)) return false;
    const coachRoleId = workspace.actor?.coachRoleId;
    const movingIds = Array.isArray(memberMoves) ? [] : [...new Set(workspace.lessons.filter((lesson) => lesson.id && coachRoleId
      && (lesson.coachRoleId === coachRoleId || lesson.substitute?.coachRoleId === coachRoleId))
      .map((lesson) => String(lesson.id)))];
    const finishedChangeRows = [];
    // Keep confirmed rows when a feed is missing or may have hit its page limit.
    workspace.pendingChangeIncomplete = !Array.isArray(pendingChangeRequests) || pendingChangeRequests.length >= 300;
    workspace.finishedChangeIncomplete = false;
    for (let index = 0; index < movingIds.length; index += 60) {
      const batch = await client.selectRows("tn_lesson_change_requests", {
        select: "id,lesson_id,status,requested_lesson_date,requested_start_time,original_lesson_date,original_start_time,decided_at,created_at",
        filters: { lesson_id: { in: movingIds.slice(index, index + 60) }, status: { in: ["approved", "auto_approved"] } },
        order: "decided_at.desc,created_at.desc",
        limit: 300,
      }).catch(() => null);
      if (requestId !== coachScheduleV2RequestSequence) return false;
      if (!Array.isArray(batch) || batch.length >= 300) workspace.finishedChangeIncomplete = true;
      if (Array.isArray(batch)) finishedChangeRows.push(...batch);
    }
    const legacyChangeRequests = [...(Array.isArray(pendingChangeRequests) ? pendingChangeRequests : []), ...finishedChangeRows];
    await hydrateCoachWorkspaceParticipantProcessingState(client, workspace);
    if (requestId !== coachScheduleV2RequestSequence) return false;
    const verifiedPastScope = activateCoachPastAbsenceScope(pastAbsenceScope, workspace.branchId);
    if (verifiedPastScope) {
      const pastIds = (workspace.lessons || []).filter(lesson => lesson.status === "cancelled"
        && String(lesson.coachRoleId || "") === pastAbsenceScope.role && lesson.id).map(lesson => lesson.id);
      if (pastIds.length) {
        const legacyRows = await client.selectRows("tn_makeup_entitlements", {
          select: "id,source_lesson_id,ticket_id,branch_id,coach_role_id,duration_minutes,status,reason,booked_lesson_id",
          filters: { branch_id: branchId, source_lesson_id: { in: pastIds } }, limit: 300,
        }).catch(() => null);
        if (requestId !== coachScheduleV2RequestSequence) return false;
        workspace.pastLegacyAbsences = coachPastLegacyEntitlements(workspace, legacyRows, pastAbsenceScope);
        workspace.futureLegacyAbsenceRows = Array.isArray(legacyRows) ? legacyRows : [];
      }
    }
    workspace.closedHistoryRows = verifiedPastScope ? await coachLoadClosedAbsenceHistory(client, workspace, pastAbsenceScope) : null;
    if (requestId !== coachScheduleV2RequestSequence) return false;
    if (state.coach !== moveActor || state.liveProfileId !== moveProfile
        || state.coach?.branchId !== branchId || state.coach?.coachRoleId !== moveRole
        || workspace.branchId !== branchId || workspace.actor?.userId !== moveProfile
        || workspace.actor?.coachRoleId !== moveRole) return false;
    await coachLoadShiftDates(client, workspace);
    if (requestId !== coachScheduleV2RequestSequence || !sameOriginActor() || state.coach !== moveActor) return false;
    const incompleteDays = !Array.isArray(operationDays);
    workspace.coachOperationReadFailed = incompleteDays;
    if (!incompleteDays) workspace.operationDays = operationDays;
    else {
      if (!Array.isArray(workspace.operationDays)) workspace.operationDays = [];
      showToast("운영일 조회에 실패했습니다. 시간표를 새로고침해 주세요.");
    }
    workspace.changes759 = changes759?.actor === moveProfile && changes759?.coach === moveRole && changes759?.branch === branchId
      && workspace.actor?.userId === moveProfile && workspace.actor?.coachRoleId === moveRole && workspace.branchId === branchId
      && Array.isArray(changes759.rows) ? {...changes759,week:week.startDate} : null;
    workspace.adminMoves = Array.isArray(adminMoves) ? adminMoves : [];
    workspace.memberMoves = Array.isArray(memberMoves) ? memberMoves : null;
    if (!Array.isArray(originRows) && Array.isArray(memberMoves) && memberMoves.length && workspace.branchId === branchId && coachRoleId
      && moveProfile && workspace.actor?.userId === moveProfile
      && coachRoleId === moveActor.coachRoleId && window.TennisNoteScheduleLanes?.resolveMoveOrigins) {
      workspace.memberMoves = await window.TennisNoteScheduleLanes.resolveMoveOrigins(memberMoves, workspace, {
        branchId, from: week.startDate, to: week.endDate, coachRoleId,
        readDay: (date) => client.rpc("tn_schedule_v2_coach_workspace", {
          target_branch_id: branchId, target_from: date, target_to: date,
        }),
      });
      // Optional day reads can absorb request_context_changed. Check the active login
      // again before publishing the earlier workspace, including its member roster.
      if (requestId !== coachScheduleV2RequestSequence || state.coach !== moveActor ||
          client !== window.TennisNoteDataClient || !sameOriginActor()) return false;
    }
    if (state.coach !== moveActor || state.liveProfileId !== moveProfile) return false;
    const safeOrigins = workspace.branchId === branchId && workspace.actor?.userId === moveProfile && coachRoleId === moveRole
      ? originRows : [];
    window.TennisNoteScheduleLanes?.useOrigins?.(safeOrigins, readOrigins, sameOriginActor, originStaff);
    coachScheduleV2WorkspaceCache = {
      originRows: safeOrigins,
      originWeek: week.startDate,
      key: cacheKey,
      loadedAt: incompleteDays ? 0 : Date.now(),
      workspace,
      oneDayRows: Array.isArray(oneDayRows) ? oneDayRows : [],
      roster,
      legacyChangeRequests: Array.isArray(legacyChangeRequests) ? legacyChangeRequests : [],
      pastAbsenceScope: verifiedPastScope ? pastAbsenceScope : null,
    };
    return applyScheduleV2CoachWorkspace(
      workspace,
      coachScheduleV2WorkspaceCache.oneDayRows,
      roster,
      coachScheduleV2WorkspaceCache.legacyChangeRequests,
      coachScheduleV2WorkspaceCache.pastAbsenceScope,
    );
  } catch (error) {
    const text = `${error?.payload?.message || ""} ${error?.message || ""}`;
    if (!/tn_schedule_v2_coach_workspace|PGRST202|42883|schema cache/i.test(text)) {
      console.warn("Tennis Note Schedule V2 coach feed failed; using the compatible feed.", error);
    }
    return false;
  }
}

async function syncLegacyCoachSchedulePreview() {
  const client = window.TennisNoteDataClient;
  if (!client?.rpc || !client.getSession?.()?.access_token) return false;
  if (await syncCoachScheduleV2()) return true;
  const selectedWeek = activeScheduleWeek();
  const payload = await client.rpc("tn_coach_schedule_feed", {
    target_start_date: selectedWeek.startDate,
    target_end_date: selectedWeek.endDate,
  });
  const rows = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.lessons)
      ? payload.lessons
      : [];
  if (!rows.length) return false;
  const oneDayLessons = state.liveLessons.filter((lesson) => lesson.oneDayBooking);
  state.liveLessons = [
    ...rows
      .filter((lesson) => lesson.status !== "cancelled")
      .map((lesson) => {
        const dayIndex = new Date(`${lesson.lesson_date}T00:00:00`).getDay();
        const participantIds = Array.isArray(lesson.participant_user_ids) ? lesson.participant_user_ids : [];
        const memberNames = Array.isArray(lesson.participant_names) ? lesson.participant_names : [];
        const groupSize = Number(lesson.product_group_size) || participantIds.length || 1;
        return {
          id: lesson.id,
          serverLessonId: lesson.id,
          lessonDate: lesson.lesson_date,
          day: scheduleDays[dayIndex === 0 ? 6 : dayIndex - 1],
          time: String(lesson.start_time || "").slice(0, 5),
          coach: lesson.coach_name || "담당 코치",
          coachRoleId: lesson.coach_role_id,
          originalCoachRoleId: lesson.original_coach_role_id || "",
          originalCoach: lesson.original_coach_name || "",
          isSubstitute: Boolean(lesson.original_coach_role_id && lesson.original_coach_role_id !== lesson.coach_role_id),
          member: memberNames.join("&") || "회원",
          memberUserIds: participantIds,
          type: `${groupSize > 1 ? "2대1" : "개인"} ${Number(lesson.duration_minutes) || 20}분`,
          lessonSource: lesson.lesson_source || "regular",
          durationMinutes: Number(lesson.duration_minutes) || 20,
          ticketLessonMinutes: Number(lesson.product_lesson_minutes) || Number(lesson.duration_minutes) || 20,
          ticketId: lesson.member_ticket_id || "",
          totalSessions: Number(lesson.ticket_total_sessions) || 0,
          usedSessions: Number(lesson.ticket_used_sessions) || 0,
          ticket: `${groupSize > 1 ? "2대1" : "개인"} ${lesson.ticket_total_sessions || ""}회`.replace("  회", ""),
          status: serverLessonStatusLabel(lesson.status),
          serverStatus: lesson.status,
          remaining: Number(lesson.ticket_remaining_sessions) || 0,
          task: lesson.status === "pending_change" ? "변경 요청 확인" : "수업 후 코멘트/다음 커리큘럼",
        };
      }),
    ...oneDayLessons,
  ];
  state.liveLessonsLoaded = true;
  return true;
}

// Guard reads by the requesting session's subject and current role, including a
// return to the same branch with a newly activated actor. Never store a token.
function coachPrivateReadGuard(client) {
  const actor = state.coach;
  const profile = state.liveProfileId;
  const role = actor?.coachRoleId;
  const branch = actor?.branchId;
  const subject = actor?.authUserId;
  return () => Boolean(profile && role && branch && actor === state.coach &&
    state.liveProfileId === profile && actor.coachRoleId === role && actor.branchId === branch &&
    client === window.TennisNoteDataClient && client?.getSession?.()?.access_token &&
    subject && actor.authUserId === subject && client.sessionSubject?.() === subject &&
    actor.coachRoleUserId === profile);
}

async function syncCoachLessonsFromServer() {
  const client = window.TennisNoteDataClient;
  if (!client?.rpc) return false;
  const current = coachPrivateReadGuard(client);
  const activeSession = client.ensureSession
    ? await client.ensureSession().catch(() => client.getSession?.())
    : client.getSession?.();
  if (!activeSession?.access_token || !current()) return false;
  const request = syncCoachScheduleV2({ force: true });
  const sequence = coachScheduleV2RequestSequence;
  const synced = await request;
  if (!current() || sequence !== coachScheduleV2RequestSequence) return false;
  if (synced) return true;
  // Keep the last confirmed schedule and member cache during a transient read
  // failure. The visible error and retry action explain that it may be stale.
  state.liveLessonsLoaded = true;
  state.liveMembersLoaded = true;
  state.scheduleV2SyncError = "시간표를 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.";
  return false;
}

async function syncLegacyCoachLessonsFromServer() {
  const client = window.TennisNoteDataClient;
  if (!client?.selectRows) return false;
  try {
    const activeSession = client.ensureSession
      ? await client.ensureSession().catch(() => client.getSession?.())
      : client.getSession?.();
    if (!activeSession?.access_token) return false;
    const currentProfile = client.selectCurrentProfile
      ? await client.selectCurrentProfile().catch(() => null)
      : null;
    if (state.coach?.branchId && await syncCoachScheduleV2()) return true;
    const legacyPastScope = beginCoachPastAbsenceScope(client);
    const scheduleRangeStart = new Date();
    scheduleRangeStart.setDate(scheduleRangeStart.getDate() - 31);
    const scheduleRangeEnd = new Date();
    scheduleRangeEnd.setDate(scheduleRangeEnd.getDate() + 370);
    let scheduleFeedError = null;
    const [scheduleFeedPayload, scheduleRows, participantRows, userRows, coachRows, ticketRows, productRows, recordRows, changeRequestRows, makeupEntitlementRows, oneDayBookingRows] = await Promise.all([
      client.rpc
        ? client.rpc("tn_coach_schedule_feed", {
          target_start_date: localDateKey(scheduleRangeStart),
          target_end_date: localDateKey(scheduleRangeEnd),
        }).catch((error) => {
          scheduleFeedError = error;
          return [];
        })
        : Promise.resolve([]),
      client.selectRows("tn_lessons", {
        select: "id,branch_id,member_ticket_id,coach_role_id,original_coach_role_id,lesson_date,day_of_week,start_time,duration_minutes,status,lesson_source",
        limit: 1000,
      }).catch((error) => {
        console.warn("Tennis Note coach full schedule read failed; retrying with the signed-in coach scope.", error);
        return [];
      }),
      client.selectRows("tn_lesson_participants", {
        select: "lesson_id,user_id,ticket_id",
        limit: 2000,
      }).catch(() => []),
      client.selectRows("tn_user_directory_safe", { select: "id,name,phone,birth_year,neighborhood,gender,role,member_kind,status,profile_photo_url,self_ntrp,coach_ntrp,ntrp_requested_at,ntrp_survey,tennis_goal,play_style_memo", limit: 1000 }).catch(() => []),
      client.selectRows("tn_coach_roles", { select: "id,display_name,color,status,employment_status,archived_at,deleted_at", limit: 100 }).catch(() => []),
      client.selectRows("tn_member_tickets", { select: "id,user_id,product_id,coach_role_id,total_sessions,used_sessions,remaining_sessions,starts_on,expires_on,status,created_at,origin749:policy_snapshot->>source,baseline749:policy_snapshot->>importedUsed,day749:policy_snapshot->>usedThrough", limit: 1000 }).catch(() => []),
      client.selectRows("tn_membership_products", { select: "id,name,group_size,lesson_minutes", limit: 200 }).catch(() => []),
      client.selectRows("tn_lesson_records", { select: "lesson_id,deducted_sessions,completed_at,ticket_session_snapshot,ticket_session_snapshot_at", limit: 1000 }).catch(() => []),
      client.selectRows("tn_lesson_change_requests", {
        select: "id,lesson_id,requester_user_id,requested_lesson_date,requested_start_time,reason,policy_window,policy_snapshot,policy_revision,status,original_lesson_date,original_start_time,reviewed_note,deducted_sessions,decided_at,created_at,updated_at",
        limit: 300,
      }).catch(() => []),
      client.selectRows("tn_makeup_entitlements", {
        select: "id,source_lesson_id,ticket_id,branch_id,coach_role_id,duration_minutes,status,reason,marked_at,booked_lesson_id,booked_at",
        limit: 300,
      }).catch(() => []),
      client.rpc
        ? client.rpc("tn_visible_one_day_bookings", {}).catch(() => [])
        : Promise.resolve([]),
    ]);
    let scheduleFeedRows = Array.isArray(scheduleFeedPayload)
      ? scheduleFeedPayload
      : Array.isArray(scheduleFeedPayload?.lessons)
        ? scheduleFeedPayload.lessons
        : [];
    if (!scheduleFeedRows.length && currentProfile?.coachRole?.id && client.rpc) {
      scheduleFeedRows = await client.rpc("tn_coach_schedule_feed", {
        target_start_date: localDateKey(scheduleRangeStart),
        target_end_date: localDateKey(scheduleRangeEnd),
      }).then((payload) => (
        Array.isArray(payload)
          ? payload
          : Array.isArray(payload?.lessons)
            ? payload.lessons
            : []
      )).catch((error) => {
        scheduleFeedError = error;
        return [];
      });
    }
    if (scheduleFeedError && !scheduleFeedRows.length) {
      console.warn("Tennis Note coach schedule feed failed after profile confirmation.", scheduleFeedError);
    }
    const currentCoachRoleId = currentProfile?.coachRole?.id || "";
    const currentCoachRows = currentCoachRoleId
      ? (await Promise.all([
        client.selectRows("tn_lessons", {
          select: "id,branch_id,member_ticket_id,coach_role_id,original_coach_role_id,lesson_date,day_of_week,start_time,duration_minutes,status,lesson_source",
          filters: { coach_role_id: currentCoachRoleId },
          limit: 1000,
        }).catch(() => []),
        client.selectRows("tn_lessons", {
          select: "id,branch_id,member_ticket_id,coach_role_id,original_coach_role_id,lesson_date,day_of_week,start_time,duration_minutes,status,lesson_source",
          filters: { original_coach_role_id: currentCoachRoleId },
          limit: 1000,
        }).catch(() => []),
      ])).flat()
      : [];
    const directLessonRows = [...(scheduleRows || []), ...currentCoachRows]
      .filter((lesson, index, items) => items.findIndex((candidate) => candidate.id === lesson.id) === index);
    const lessonRows = Array.isArray(scheduleFeedRows) && scheduleFeedRows.length
      ? scheduleFeedRows
      : directLessonRows;
    const usersById = new Map((userRows || []).map((user) => [
      user.id,
      normalizeCoachScheduleMemberName(user.name, ""),
    ]));
    const coachesById = new Map((coachRows || [])
      .filter((coach) => (
        coach.status === "approved"
        && (coach.employment_status || "active") === "active"
        && !coach.archived_at
        && !coach.deleted_at
      ))
      .map((coach) => [coach.id, coach]));
    if (currentProfile?.coachRole?.id && !coachesById.has(currentProfile.coachRole.id)) {
      coachesById.set(currentProfile.coachRole.id, currentProfile.coachRole);
    }
    const ticketsById = new Map((ticketRows || []).map((ticket) => [ticket.id, ticket]));
    const productsById = new Map((productRows || []).map((product) => [product.id, product]));
    const participantIdsByLesson = new Map();
    (participantRows || []).forEach((participant) => {
      if (!participantIdsByLesson.has(participant.lesson_id)) participantIdsByLesson.set(participant.lesson_id, []);
      participantIdsByLesson.get(participant.lesson_id).push(participant.user_id);
    });
    const recordsByLessonId = new Map((recordRows || []).map((record) => [record.lesson_id, record]));
    const completedLessonIds = new Set(recordsByLessonId.keys());

    const mappedLessons = (lessonRows || [])
      .filter((lesson) => lesson.status !== "cancelled")
      .map((lesson) => {
        const feedParticipantIds = Array.isArray(lesson.participant_user_ids) ? lesson.participant_user_ids : [];
        const feedParticipantNames = Array.isArray(lesson.participant_names) ? lesson.participant_names : [];
        const participantIds = feedParticipantIds.length ? feedParticipantIds : (participantIdsByLesson.get(lesson.id) || []);
        const memberNames = (feedParticipantNames.length
          ? feedParticipantNames
          : participantIds.map((userId) => usersById.get(userId)).filter(Boolean)
        ).map((name) => normalizeCoachScheduleMemberName(name, "")).filter(Boolean);
        const ticket = ticketsById.get(lesson.member_ticket_id) || {};
        const product = productsById.get(ticket.product_id) || {};
        const coach = coachesById.get(lesson.coach_role_id) || {};
        const originalCoach = coachesById.get(lesson.original_coach_role_id) || {};
        const isSubstitute = Boolean(lesson.original_coach_role_id && lesson.original_coach_role_id !== lesson.coach_role_id);
        const lessonRecord = recordsByLessonId.get(lesson.id);
        const lessonKind = lesson.lesson_source === "makeup"
          ? "보강"
          : lesson.lesson_source === "coupon"
            ? "쿠폰"
            : lesson.lesson_source === "coach_change"
              ? "코치변경"
              : "정규";
        const dayIndex = new Date(`${lesson.lesson_date}T00:00:00`).getDay();
        return {
          id: `server-${lesson.id}`,
          serverLessonId: lesson.id,
          lessonDate: lesson.lesson_date,
          day: scheduleDays[dayIndex === 0 ? 6 : dayIndex - 1],
          time: String(lesson.start_time || "").slice(0, 5),
          coach: lesson.coach_name || coach.display_name || "담당 코치",
          coachRoleId: lesson.coach_role_id,
          originalCoachRoleId: lesson.original_coach_role_id || "",
          originalCoach: lesson.original_coach_name || originalCoach.display_name || "",
          isSubstitute,
          member: memberNames.join("&") || "회원",
          memberUserIds: participantIds,
          type: `${lessonKind} ${lesson.duration_minutes}분`,
          lessonSource: lesson.lesson_source || "regular",
          durationMinutes: Number(lesson.duration_minutes) || 20,
          ticketLessonMinutes: Number(lesson.product_lesson_minutes) || Number(product.lesson_minutes) || Number(lesson.duration_minutes) || 20,
          ticketId: lesson.member_ticket_id || "",
          totalSessions: Number(lesson.ticket_total_sessions ?? ticket.total_sessions) || 0,
          usedSessions: Number(lesson.ticket_used_sessions ?? ticket.used_sessions) || 0,
          ticket: `${Number(lesson.product_group_size ?? product.group_size) > 1 || participantIds.length > 1 ? "2대1" : "개인"} ${lesson.ticket_total_sessions ?? ticket.total_sessions ?? ""}회`.replace("  회", ""),
          status: serverLessonStatusLabel(lesson.status),
          serverStatus: lesson.status,
          remaining: Number(lesson.ticket_remaining_sessions ?? ticket.remaining_sessions) || 0,
          deductedSessions: lessonRecord ? Number(lessonRecord.deducted_sessions) || 0 : null,
          sourceDuration: Number(lesson.duration_minutes),
          hasAttendanceRecord: Boolean(lessonRecord),
          hasImportedUsage: ticket.origin749 === "excel_single_sheet" && Number(ticket.baseline749) > 0,
          usedThrough: /^\d{4}-\d{2}-\d{2}$/.test(ticket.day749) ? ticket.day749 : "",
          completedAt: lessonRecord?.completed_at || "",
          ticketSessionSnapshot: lessonRecord?.ticket_session_snapshot || null,
          ticketSessionSnapshotAt: lessonRecord?.ticket_session_snapshot_at || "",
          task: lesson.status === "pending_change" ? "변경 요청 확인" : "수업 후 코멘트/다음 커리큘럼",
        };
      });
    const oneDayLessons = (oneDayBookingRows || [])
      .filter((booking) => ["reserved", "checked_in", "completed"].includes(booking.status))
      .map((booking) => {
        const dayIndex = new Date(`${booking.booking_date}T00:00:00`).getDay();
        const coach = coachesById.get(booking.coach_role_id) || {};
        const bookingStatus = booking.status === "completed"
          ? "원데이 완료"
          : booking.status === "checked_in"
            ? "방문"
            : "원데이 예약";
        return {
          id: `one-day-${booking.id}`,
          serverOneDayBookingId: booking.id,
          oneDayBooking: true,
          lessonDate: booking.booking_date,
          day: scheduleDays[dayIndex === 0 ? 6 : dayIndex - 1],
          time: String(booking.start_time || "").slice(0, 5),
          coach: coach.display_name || "담당 코치",
          coachRoleId: booking.coach_role_id,
          member: booking.guest_name || "원데이",
          memberUserIds: [],
          type: `원데이 ${booking.duration_minutes}분`,
          lessonSource: "one_day",
          durationMinutes: Number(booking.duration_minutes) || 20,
          ticketLessonMinutes: Number(booking.duration_minutes) || 20,
          ticketId: "",
          totalSessions: 0,
          usedSessions: 0,
          ticket: "원데이",
          status: bookingStatus,
          serverStatus: booking.status,
          remaining: 0,
          task: "원데이 예약",
        };
      });
    state.liveLessons = [...mappedLessons, ...oneDayLessons];

    const lessonRowsById = new Map((lessonRows || []).map((lesson) => [lesson.id, lesson]));
    activateCoachPastAbsenceScope(legacyPastScope, state.coach?.branchId);
    state.makeupEntitlements = (makeupEntitlementRows || []).map((entitlement) => {
      const sourceLesson = lessonRowsById.get(entitlement.source_lesson_id) || {};
      const participantIds = participantIdsByLesson.get(entitlement.source_lesson_id) || [];
      const memberNames = participantIds.map((userId) => usersById.get(userId)).filter(Boolean);
      const coach = coachesById.get(entitlement.coach_role_id) || {};
      const bookedLesson = lessonRowsById.get(entitlement.booked_lesson_id) || {};
      const pairs = (participantRows || []).filter((p) => String(p.lesson_id || "") === String(entitlement.source_lesson_id || "")
        && String(p.ticket_id || "") === String(entitlement.ticket_id || "") && p.user_id);
      const matchedUser = pairs.length === 1 ? String(pairs[0].user_id) : "";
      const proof = String(sourceLesson.branch_id || "") === String(entitlement.branch_id || "")
        ? coachPastAbsenceProof(legacyPastScope, entitlement.branch_id, entitlement.source_lesson_id,
          entitlement.coach_role_id, matchedUser, entitlement.ticket_id, lessonRows, pairs, usersById.get(matchedUser)) : null;
      return {
        id: entitlement.id,
        sourceLessonId: entitlement.source_lesson_id,
        bookedLessonId: entitlement.booked_lesson_id || "",
        ticketId: entitlement.ticket_id,
        userId: proof?.userId || "",
        branchId: entitlement.branch_id || "",
        pastAbsenceProof: proof,
        coachRoleId: entitlement.coach_role_id,
        coach: coach.display_name || "담당 코치",
        member: memberNames.join("&") || "회원",
        durationMinutes: Number(entitlement.duration_minutes) || 20,
        status: entitlement.status,
        reason: entitlement.reason || "회원 사전 불참",
        originalDate: sourceLesson.lesson_date || "",
        originalTime: String(sourceLesson.start_time || "").slice(0, 5),
        original: `${sourceLesson.lesson_date || "기존일"} ${String(sourceLesson.start_time || "").slice(0, 5)}`.trim(),
        bookedDate: bookedLesson.lesson_date || "",
        bookedTime: String(bookedLesson.start_time || "").slice(0, 5),
      };
    });
    const todayIso = new Date().toISOString().slice(0, 10);
    state.releasedMakeupSlots = state.makeupEntitlements
      .flatMap((entitlement) => {
        const sourceLesson = lessonRowsById.get(entitlement.sourceLessonId);
        if (!["open", "booked"].includes(entitlement.status) || sourceLesson?.status !== "cancelled") return [];
        if (!entitlement.originalDate || !entitlement.originalTime) return [];
        const releasedStart = minutesFromTime(entitlement.originalTime);
        const releasedEnd = releasedStart + entitlement.durationMinutes;
        const occupyingLesson = state.liveLessons.find((lesson) => {
          if (lesson.lessonDate !== entitlement.originalDate || lesson.coachRoleId !== entitlement.coachRoleId) return false;
          const lessonStart = minutesFromTime(lesson.time);
          return releasedStart < lessonStart + lessonDuration(lesson) && lessonStart < releasedEnd;
        });
        if (occupyingLesson) {
          occupyingLesson.releasedOriginMember = entitlement.member;
          occupyingLesson.releasedOriginLabel = `${entitlement.member} 정규 불참 자리`;
          return [];
        }
        const dayIndex = new Date(`${entitlement.originalDate}T00:00:00`).getDay();
        const historicalReleasedSlot = entitlement.originalDate < todayIso;
        return [{
          id: `released-${entitlement.id}`,
          releasedMakeupSlot: true,
          historicalReleasedSlot,
          lessonDate: entitlement.originalDate,
          day: scheduleDays[dayIndex === 0 ? 6 : dayIndex - 1],
          time: entitlement.originalTime,
          coach: entitlement.coach,
          coachRoleId: entitlement.coachRoleId,
          member: entitlement.member,
          releasedOriginalMember: entitlement.member,
          entitlementId: entitlement.id,
          sourceLessonId: entitlement.sourceLessonId,
          userId: entitlement.userId,
          ticketId: entitlement.ticketId,
          pastAbsenceProof: entitlement.pastAbsenceProof,
          type: historicalReleasedSlot
            ? `정규 · 불참 · 차감 없음 ${entitlement.durationMinutes}분`
            : `정규 · 불참 · 보강·원데이 가능 ${entitlement.durationMinutes}분`,
          lessonSource: "makeup",
          durationMinutes: entitlement.durationMinutes,
          status: "available",
          task: "보강 가능",
        }];
      });

    const ticketIdsByUser = new Map();
    (ticketRows || []).forEach((ticket) => {
      if (!ticket.user_id) return;
      const ids = ticketIdsByUser.get(ticket.user_id) || [];
      ids.push(ticket.id);
      ticketIdsByUser.set(ticket.user_id, ids);
    });
    (participantRows || []).forEach((participant) => {
      if (!participant.user_id || !participant.ticket_id) return;
      const ids = ticketIdsByUser.get(participant.user_id) || [];
      if (!ids.includes(participant.ticket_id)) ids.push(participant.ticket_id);
      ticketIdsByUser.set(participant.user_id, ids);
    });

    const latestLessonByUser = new Map();
    [...state.liveLessons]
      .sort((left, right) => `${right.lessonDate || ""} ${right.time || ""}`.localeCompare(`${left.lessonDate || ""} ${left.time || ""}`))
      .forEach((lesson) => {
        (lesson.memberUserIds || []).forEach((userId) => {
          if (!latestLessonByUser.has(userId)) latestLessonByUser.set(userId, lesson);
        });
      });

    const ticketRank = { active: 0, paused: 1, pending_payment: 2, expired: 3, refunded: 4 };
    const memberRows = (userRows || [])
      .filter((user) => ticketIdsByUser.has(user.id))
      .map((user) => {
        const userTickets = (ticketIdsByUser.get(user.id) || [])
          .map((ticketId) => ticketsById.get(ticketId))
          .filter(Boolean)
          .sort((left, right) => {
            const rank = (ticketRank[left.status] ?? 9) - (ticketRank[right.status] ?? 9);
            return rank || String(right.created_at || "").localeCompare(String(left.created_at || ""));
          });
        const ticketGroups = window.TennisNoteTicketState?.split
          ? window.TennisNoteTicketState.split(userTickets)
          : { current: userTickets.filter((item) => ["active", "paused"].includes(item.status)), upcoming: [] };
        const ticket = ticketGroups.current[0] || ticketGroups.upcoming[0] || userTickets[0] || {};
        const product = productsById.get(ticket.product_id) || {};
        const coach = coachesById.get(ticket.coach_role_id) || {};
        const latestLesson = latestLessonByUser.get(user.id);
        const isActive = ticketGroups.current.length > 0;
        return {
          id: user.id,
          serverUserId: user.id,
          name: user.name || "이름 확인 필요",
          photoUrl: user.profile_photo_url || "",
          coach: coach.display_name || "담당 코치 미지정",
          ticket: product.name || `${ticket.total_sessions || 0}회 회원권`,
          total: Number(ticket.total_sessions) || 0,
          used: Number(ticket.used_sessions) || 0,
          remaining: Number(ticket.remaining_sessions) || 0,
          status: isActive ? "수강중" : "회원권 마감",
          lastLesson: latestLesson ? `${latestLesson.day} ${latestLesson.time}` : "최근 수업 없음",
          expiredAt: ticket.expires_on || "",
          phone: user.phone || "",
          birthYear: user.birth_year || "",
          neighborhood: user.neighborhood || "",
          gender: user.gender || "",
          selfNtrp: user.self_ntrp ? String(user.self_ntrp) : "-",
          coachNtrp: user.coach_ntrp ? String(user.coach_ntrp) : "측정 전",
          ntrpRequest: user.ntrp_requested_at ? (user.coach_ntrp ? "완료" : "요청") : "미요청",
          ntrpSurvey: user.ntrp_survey || {},
          ntrpGoal: user.tennis_goal || "",
          ntrpMemo: user.play_style_memo || "",
        };
      });
    state.members = memberRows.filter((member) => member.status === "수강중");
    state.expiredMembers = memberRows.filter((member) => member.status !== "수강중");
    state.liveMembersLoaded = true;
    state.liveLessonsLoaded = true;

    const requestStatusLabel = {
      pending: "승인 대기",
      approved: "승인 완료",
      rejected: "거절",
      auto_approved: "자동 변경 완료",
      cancelled: "회원 취소",
    };
    state.memberScheduleMoveOrigins = [];
    applyCoachScheduleChangeLabels(state.liveLessons, changeRequestRows);
    state.makeupRequests = (changeRequestRows || [])
      .filter((request) => request.status === "pending")
      .sort((left, right) => String(right.created_at || "").localeCompare(String(left.created_at || "")))
      .map((request) => {
        const lesson = state.liveLessons.find((item) => item.serverLessonId === request.lesson_id) || {};
        if (!lessonAssignedToCurrentCoachForTasks(lesson)) return null;
        const originalDate = request.original_lesson_date || lesson.lessonDate || "";
        const originalTime = String(request.original_start_time || lesson.time || "").slice(0, 5);
        return {
          id: request.id,
          serverRequestId: request.id,
          originalLessonId: String(request.lesson_id || ""),
          member: usersById.get(request.requester_user_id) || lesson.member || "회원",
          original: `${originalDate} ${originalTime}`.trim() || "기존 수업",
          requested: `${request.requested_lesson_date || ""} ${String(request.requested_start_time || "").slice(0, 5)}`.trim(),
          reason: request.reason === "정책상 사유 없음" ? "사유 없음" : request.reason || "이유 미입력",
          policy: lessonChangePolicyText(request),
          policySnapshot: lessonChangePolicySnapshot(request),
          requestedAt: lessonChangeRequestedAtText(request.created_at),
          remainingTime: lessonChangeRemainingText(originalDate, originalTime),
          status: requestStatusLabel[request.status] || request.status,
          coach: lesson.coach || "담당 코치",
          coachRoleId: lesson.coachRoleId || "",
          source: "server",
          canReview: true,
        };
      })
      .filter(Boolean);

    const today = localDateKey();
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 7);
    const cutoff = localDateKey(cutoffDate);
    state.liveLessons
      .filter((lesson) => lesson.serverStatus === "scheduled" && lesson.lessonDate >= cutoff && lesson.lessonDate <= today && !completedLessonIds.has(lesson.serverLessonId))
      .forEach((lesson) => {
        if (state.lessonLogs.some((log) => log.serverLessonId === lesson.serverLessonId)) return;
        state.lessonLogs.unshift({
          id: `server-lesson-${lesson.serverLessonId}`,
          serverJournalId: "",
          serverLessonId: lesson.serverLessonId,
          member: lesson.member,
          lesson: `${lesson.day} ${lesson.time} · ${lesson.type}`,
          content: "회원 운동일지 미작성 · 코치 기록으로 수업 완료 가능",
          selfMemo: "회원 일지와 관계없이 코치 코멘트와 다음 커리큘럼을 등록하면 횟수가 차감됩니다.",
          mediaNames: [],
          mediaItems: [],
          curriculumId: "FH-01",
          nextCurriculumId: "FH-01",
          coachComment: "",
          validationMessage: "",
          status: "확인 대기",
          curriculumRegistered: false,
        });
      });
    return true;
  } catch (error) {
    console.warn("Tennis Note coach lesson sync failed", error);
    // Keep the last confirmed schedule visible during transient network or permission failures.
    return false;
  }
}

let coachJournalReadSequence = 0;
async function syncCoachJournalEntriesFromServer() {
  const client = window.TennisNoteDataClient;
  if (!client?.selectRows || !client.getSession?.()?.access_token) return false;
  const owns = coachPrivateReadGuard(client);
  if (!owns()) return false;
  const sequence = ++coachJournalReadSequence;
  const current = () => owns() && sequence === coachJournalReadSequence;
  try {
    const [journalRows, recordRows, userRows, mediaRows] = await Promise.all([
      client.selectRows("tn_journal_entries", {
        select: "id,user_id,lesson_id,entry_date,entry_type,body,created_at,updated_at",
        limit: 100,
      }),
      client.selectRows("tn_lesson_records", {
        select: "lesson_id,coach_comment,deducted_sessions,completed_at,ticket_session_snapshot,ticket_session_snapshot_at",
        limit: 100,
      }).catch(() => []),
      client.selectRows("tn_users", {
        select: "id,name",
        limit: 100,
      }).catch(() => []),
      client.selectRows("tn_media_files", {
        select: "id,owner_user_id,journal_entry_id,storage_path,media_type,created_at",
        limit: 300,
      }).catch(() => []),
    ]);
    if (!current()) return false;
    const recordsByLesson = new Map((recordRows || []).map((record) => [record.lesson_id, record]));
    const namesByUser = new Map((userRows || []).map((user) => [user.id, user.name]));
    for (const row of (journalRows || []).sort((left, right) => String(right.created_at).localeCompare(String(left.created_at)))) {
      const payload = parseServerJournalBody(row.body);
      if (!payload) continue;
      const record = recordsByLesson.get(row.lesson_id);
      const mediaForJournal = (mediaRows || [])
        .filter((media) => media.journal_entry_id === row.id)
        .sort((left, right) => String(left.created_at).localeCompare(String(right.created_at)));
      const mediaItems = (await Promise.all(mediaForJournal.map((media, index) => (
        downloadCoachJournalMedia(client, media, payload.mediaNames?.[index] || `첨부 ${index + 1}`).catch(() => null)
      )))).filter(Boolean);
      if (!current()) return false;
      const serverLog = {
        id: payload.clientLogId || `server-journal-${row.id}`,
        serverJournalId: row.id,
        serverLessonId: row.lesson_id || "",
        member: namesByUser.get(row.user_id) || "회원",
        lesson: payload.lessonLabel || `${row.entry_date} 서버 수업기록`,
        content: payload.content || "수업 내용 미입력",
        selfMemo: payload.selfMemo || "자기 운동 일지 미입력",
        mediaNames: payload.mediaNames || [],
        mediaItems,
        curriculumId: payload.curriculumId || "FH-01",
        nextCurriculumId: payload.nextCurriculumId || payload.curriculumId || "FH-01",
        coachComment: record?.coach_comment || "",
        sessionSnapshot: record?.ticket_session_snapshot || null,
        sessionSnapshotAt: record?.ticket_session_snapshot_at || "",
        sessionRoundLabel: coachTicketSessionSnapshot(record || {}).label,
        validationMessage: "",
        status: record ? "확인 완료" : "확인 대기",
        curriculumRegistered: Boolean(record),
        completedAt: record?.completed_at || "",
      };
      const existingIndex = state.lessonLogs.findIndex((log) => log.serverJournalId === row.id || log.id === serverLog.id || (row.lesson_id && log.serverLessonId === row.lesson_id));
      // The journal read may finish after the editor has created a local draft.
      if (existingIndex >= 0 && coachLessonLogHasUnsyncedDraft(state.lessonLogs[existingIndex])) continue;
      if (existingIndex >= 0) state.lessonLogs[existingIndex] = { ...state.lessonLogs[existingIndex], ...serverLog };
      else state.lessonLogs.unshift(serverLog);
    }
    return true;
  } catch {
    return false;
  }
}

async function liveCurriculumRefId(step = {}) {
  const client = window.TennisNoteDataClient;
  if (!client?.selectRows) return null;
  try {
    if (client.rpc && client.getSession?.()?.access_token) {
      const ensuredId = await client.rpc("tn_ensure_curriculum_ref", {
        target_code: step.id,
        target_level: `${step.trackTitle || step.category || "커리큘럼"} · ${step.stageLabel || step.level || "단계"}`,
        target_title: step.title,
        target_notion_url: curriculumNotionUrl(step),
      });
      if (ensuredId) return ensuredId;
    }
    const rows = await client.selectRows("tn_curriculum_refs", {
      select: "id,title,skill_label,status",
      filters: { status: "active" },
      limit: 100,
    });
    const matched = (rows || []).find((row) => row.skill_label === step.id || row.title === step.title);
    return matched?.id || null;
  } catch {
    return null;
  }
}

let coachSettlementRequestSequence = 0;
async function syncCoachSettlementFromServer() {
  const client = window.TennisNoteDataClient;
  if (!state.coach?.coachRoleId || !client?.rpc || !client.getSession?.()?.access_token) { ownReport797.revoke(); return false; }
  const stamp797 = ownReport797.stamp();
  if (!stamp797) { ownReport797.revoke(); return false; }
  ownReport797.erase();
  const requestSequence = ++coachSettlementRequestSequence;
  state.coachSettlementLoading = true;
  state.coachSettlementError = "";
  renderCoachSettlement();
  const scope = coachSettlementReconciliationScope();
  const stillCurrent = () => stamp797 === ownReport797.stamp() && requestSequence === coachSettlementRequestSequence && coachSettlementReconciliationScopeSignature(scope)
    === coachSettlementReconciliationScopeSignature();
  try {
    const result = await window.TennisNoteSettlementPolicy.readProjection(client, scope);
    if (!stillCurrent()) return false;
    return ownReport797.accept(result,scope,stamp797);
  } catch (error) {
    if (!stillCurrent()) return false;
    state.coachSettlement = null;
    if (ownReport797.forbidden(error)) { ownReport797.revoke(); return false; }
    state.coachSettlementError = window.TennisNoteSettlementAdjustment.effectiveError(error);
    return false;
  } finally {
    if (stillCurrent()) {
      state.coachSettlementLoading = false;
      renderCoachSettlement();
    } else if (requestSequence === coachSettlementRequestSequence) {
      ownReport797.validate();
    }
  }
}

async function syncCoachMemberChart(userId = "", memberName = "", force = false) {
  const normalizedId = String(userId || "");
  if (!normalizedId) return false;
  const client = window.TennisNoteDataClient;
  const owns = coachPrivateReadGuard(client);
  if (!client?.rpc || !owns()) return false;
  const cached = currentCoachMemberChart(normalizedId);
  if (!force && cached?.status === "ready" && Date.now() - Number(cached.loadedAt || 0) < 60_000) return true;
  const pending = { owns, status: "loading" };
  const current = () => owns() && coachMemberChartCache.get(normalizedId) === pending;
  coachMemberChartCache.set(normalizedId, pending);
  refreshCoachMemberChartBodies(normalizedId);
  try {
    const response = await client.rpc("tn_member_lesson_chart", {
      target_user_id: normalizedId,
      target_limit: 30,
    });
    if (!current()) return false;
    coachMemberChartCache.set(normalizedId, {
      owns, status: "ready",
      items: Array.isArray(response) ? response : [],
      loadedAt: Date.now(),
      memberName,
    });
    refreshCoachMemberChartBodies(normalizedId);
    return true;
  } catch (error) {
    if (!current()) return false;
    coachMemberChartCache.set(normalizedId, {
      owns,
      status: "error",
      error: String(error?.payload?.message || error?.message || "member_chart_failed"),
      memberName,
    });
    refreshCoachMemberChartBodies(normalizedId);
    return false;
  }
}

async function refreshCoachLiveSchedule(options = {}) {
  const client = window.TennisNoteDataClient;
  const force = options.force === true;
  if (
    coachLiveScheduleRefreshInFlight
    || document.hidden
    || state.dataMode !== "live"
    || !state.coach
    || !client?.getSession?.()?.access_token
    || (!force && Date.now() - coachLiveScheduleLastRefreshAt < COACH_LIVE_REFRESH_STALE_MS)
  ) return false;

  coachLiveScheduleRefreshInFlight = true;
  try {
    const synced = await syncCoachLessonsFromServer();
    if (synced) coachLiveScheduleLastRefreshAt = Date.now();
    if (synced && options.render !== false) renderAll();
    return synced;
  } finally {
    coachLiveScheduleRefreshInFlight = false;
  }
}
// Never persisted: historical ledger state is authoritative only for this live session/scope.
const coachSettlementHistory = {
  coachSettlementReconciliationSubmitting: false,
  coachSettlementReconciliationValidation: "",
  coachSettlementReconciliationChoice: "",
  coachSettlementReconciliationReason: "",
  coachSettlementReconciliationOperation: null,
  coachSettlementReconciliationRequestId: 0,
  coachSettlementReconciliation: null,
  coachSettlementReconciliationUiState: "EMPTY",
  coachSettlementReconciliationLoading: false,
  coachSettlementReconciliationMessage: "",
  coachSettlementPayoutState: null,
  coachSettlementPayoutMessage: "",
};
let coachSettlementHistoryPending = null;

function resetCoachSettlementHistory() {
  coachSettlementHistory.coachSettlementReconciliationSubmitting = false;
  coachSettlementHistory.coachSettlementReconciliationValidation = "";
  coachSettlementHistory.coachSettlementReconciliationChoice = "";
  coachSettlementHistory.coachSettlementReconciliationReason = "";
  coachSettlementHistory.coachSettlementReconciliationOperation = null;
  coachSettlementHistory.coachSettlementReconciliationRequestId += 1;
  coachSettlementHistory.coachSettlementReconciliation = null;
  coachSettlementHistory.coachSettlementReconciliationUiState = "EMPTY";
  coachSettlementHistory.coachSettlementReconciliationLoading = false;
  coachSettlementHistory.coachSettlementReconciliationMessage = "";
  coachSettlementHistory.coachSettlementPayoutState = null;
  coachSettlementHistory.coachSettlementPayoutMessage = "";
  coachSettlementHistoryPending = null;
}

async function readCoachSettlementHistory(scope = coachSettlementReconciliationScope()) {
  return window.TennisNoteDataClient.rpc("tn_coach_monthly_settlement_reconciliation_state", {
    target_branch_id: scope.branchId,
    target_coach_role_id: scope.coachRoleId,
    target_month: scope.settlementMonth,
  });
}

function coachSettlementPayoutPayloadIsExact(value, reconciliation, scope) {
  const expected = reconciliation?.snapshot || {};
  const snapshot = value?.snapshot || {};
  const payout = value?.payout;
  if (!coachSettlementReconciliationPayloadIsExact(value, scope) || !payout || typeof payout !== "object"
    || String(snapshot.snapshotId || "") !== String(expected.snapshotId || "")
    || Number(snapshot.revision || 0) !== Number(expected.revision || 0)
    || String(snapshot.sourceFingerprint || "") !== String(expected.sourceFingerprint || "")
    || !["NOT_RECORDED", "RECORDED", "REVERSED"].includes(String(payout.state || "").toUpperCase())
    || typeof payout.recordingEnabled !== "boolean" || !Array.isArray(payout.events)) return false;
  return payout.events.every((event) => Boolean(event?.eventId && event?.snapshotId
    && Number.isInteger(Number(event.snapshotRevision)) && Number(event.snapshotRevision) > 0
    && /^[0-9a-f]{64}$/i.test(String(event.sourceFingerprint || ""))
    && Number.isFinite(Number(event.amount)) && Number(event.amount) >= 0
    && ["payout_recorded", "payout_record_reversed"].includes(String(event.eventType || ""))));
}

async function readCoachSettlementPayoutState(scope) {
  return window.TennisNoteSettlementAdjustment.readUnpaidState(window.TennisNoteDataClient, scope);
}

async function syncCoachSettlementHistoryFromServer() {
  const stamp797 = ownReport797.stamp();
  if (!stamp797) { ownReport797.revoke(); return false; }
  if (coachSettlementHistory.coachSettlementReconciliationSubmitting) return false;
  const client = window.TennisNoteDataClient;
  const scope = coachSettlementReconciliationScope();
  const profileId = String(state.liveProfileId || "");
  const session = client?.getSession?.()?.access_token;
  const signature = coachSettlementReconciliationScopeSignature(scope);
  // Token stays in memory and is never logged, serialized or attached to a receipt.
  const isCurrent = () => stamp797 === ownReport797.stamp() && profileId === String(state.liveProfileId || "")
    && signature === coachSettlementReconciliationScopeSignature()
    && session === client?.getSession?.()?.access_token;
  if (!profileId || !scope.branchId || !scope.coachRoleId || !client?.rpc || !session) {
    resetCoachSettlementHistory();
    coachSettlementHistory.coachSettlementReconciliationUiState = "ERROR";
    coachSettlementHistory.coachSettlementReconciliationMessage = "현재 담당 코치 권한과 지점을 확인한 뒤 다시 시도해 주세요.";
    renderCoachSettlementHistory();
    return false;
  }
  if (coachSettlementHistoryPending?.signature === signature
    && coachSettlementHistoryPending.profileId === profileId
    && coachSettlementHistoryPending.session === session) return coachSettlementHistoryPending.promise;
  const requestId = ++coachSettlementHistory.coachSettlementReconciliationRequestId;
  coachSettlementHistory.coachSettlementReconciliation = null;
  coachSettlementHistory.coachSettlementReconciliationLoading = true;
  coachSettlementHistory.coachSettlementReconciliationUiState = "LOADING";
  coachSettlementHistory.coachSettlementReconciliationMessage = "";
  coachSettlementHistory.coachSettlementPayoutState = null;
  coachSettlementHistory.coachSettlementPayoutMessage = "";
  renderCoachSettlementHistory();
  const promise = (async () => {
    try {
      const raw = await readCoachSettlementHistory(scope);
      const result = Array.isArray(raw) ? raw[0] || null : raw;
      if (requestId !== coachSettlementHistory.coachSettlementReconciliationRequestId || !isCurrent()) return false;
      if (!coachSettlementReconciliationPayloadIsExact(result, scope)) throw Error("settlement_reconciliation_scope_mismatch");
      coachSettlementHistory.coachSettlementReconciliation = result;
      coachSettlementHistory.coachSettlementReconciliationUiState = String(result.state).toUpperCase();
      try {
        const payoutRaw = await readCoachSettlementPayoutState(scope);
        const payout = Array.isArray(payoutRaw) ? payoutRaw[0] || null : payoutRaw;
        if (requestId !== coachSettlementHistory.coachSettlementReconciliationRequestId || !isCurrent()) return false;
        if (!coachSettlementPayoutPayloadIsExact(payout, result, scope)) throw Error("settlement_payout_scope_mismatch");
        coachSettlementHistory.coachSettlementPayoutState = payout;
      } catch (error) {
        if (requestId !== coachSettlementHistory.coachSettlementReconciliationRequestId || !isCurrent()) return false;
        if (ownReport797.forbidden(error)) { ownReport797.revoke(); return false; }
        coachSettlementHistory.coachSettlementPayoutState = null;
        coachSettlementHistory.coachSettlementPayoutMessage = "수동 기록 이력을 확인하지 못했습니다. 실제 송금 상태로 간주하지 않습니다.";
      }
      return true;
    } catch (error) {
      if (requestId !== coachSettlementHistory.coachSettlementReconciliationRequestId || !isCurrent()) return false;
      if (ownReport797.forbidden(error)) { ownReport797.revoke(); return false; }
      const contract = coachSettlementReconciliationErrorContract(error);
      coachSettlementHistory.coachSettlementReconciliation = null;
      coachSettlementHistory.coachSettlementReconciliationUiState = contract.state;
      coachSettlementHistory.coachSettlementReconciliationMessage = contract.message;
      return false;
    } finally {
      if (requestId === coachSettlementHistory.coachSettlementReconciliationRequestId) {
        if (!isCurrent()) resetCoachSettlementHistory();
        else {
          coachSettlementHistory.coachSettlementReconciliationLoading = false;
          coachSettlementHistoryPending = null;
        }
        renderCoachSettlementHistory();
      }
    }
  })();
  coachSettlementHistoryPending = { signature, profileId, session, promise };
  return promise;
}

// Private-authority response extraction; draft/session evidence stays RAM-only.
function coachSettlementReconciliationContinuation(scope = coachSettlementReconciliationScope()) {
  if (!ownReport797.current(scope)) return null;
  const client = window.TennisNoteDataClient;
  const token = client?.getSession?.()?.access_token || "";
  const profileId = String(state.liveProfileId || "");
  const authUserId = String(state.coach?.authUserId || "");
  const actorRole = String(state.coach?.role || "");
  const roleOwnerId = String(state.coach?.coachRoleUserId || "");
  const selfRoleAllowed = actorRole === "coach"
    || (actorRole === "admin" && roleOwnerId === profileId && Boolean(profileId));
  const signature = coachSettlementReconciliationScopeSignature(scope);
  if (!client?.rpc || !token || !profileId || !authUserId || state.dataMode !== "live"
    || !selfRoleAllowed || !scope.branchId || !scope.coachRoleId) return null;
  return () => window.TennisNoteDataClient === client
    && token === (client.getSession?.()?.access_token || "")
    && profileId === String(state.liveProfileId || "")
    && authUserId === String(state.coach?.authUserId || "")
    && state.dataMode === "live" && state.coach?.role === actorRole
    && (actorRole !== "admin" || roleOwnerId === String(state.coach?.coachRoleUserId || ""))
    && signature === coachSettlementReconciliationScopeSignature();
}

function resetCoachSettlementReconciliation() {
  resetCoachSettlementHistory();
}

function coachSettlementReconciliationResponseMatches(value, expected, targetStatus, targetReason, scope) {
  if (!coachSettlementReconciliationPayloadIsExact(value, scope)) return false;
  const snapshot = value.snapshot || {};
  const confirmation = value.confirmation || {};
  const reconciliation = value.reconciliation || {};
  return String(value.state || "").toUpperCase() === targetStatus.toUpperCase()
    && String(snapshot.snapshotId || "") === String(expected.snapshotId || "")
    && Number(snapshot.revision || 0) === Number(expected.revision || 0)
    && String(snapshot.sourceFingerprint || "") === String(expected.sourceFingerprint || "")
    && String(confirmation.confirmationId || "") === String(expected.confirmationId || "")
    && String(reconciliation.status || "").toLowerCase() === targetStatus
    && normalizeCoachSettlementReconciliationReason(reconciliation.reason || "") === targetReason;
}

function coachSettlementReconciliationOperationKey(expected, targetStatus, targetReason) {
  const signature = [
    expected.confirmationId,
    expected.snapshotId,
    expected.revision,
    expected.sourceFingerprint,
    targetStatus,
    targetReason,
  ].join(":");
  if (coachSettlementHistory.coachSettlementReconciliationOperation?.signature !== signature) {
    const random = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    coachSettlementHistory.coachSettlementReconciliationOperation = {
      signature,
      key: `settlement-coach-response:${expected.confirmationId}:${random}`.slice(0, 120),
    };
  }
  return coachSettlementHistory.coachSettlementReconciliationOperation.key;
}

function finishCoachSettlementReconciliation(readback, recoveredAfterResponseLoss = false) {
  coachSettlementHistory.coachSettlementReconciliation = readback;
  coachSettlementHistory.coachSettlementReconciliationUiState = String(readback.state || "").toUpperCase();
  coachSettlementHistory.coachSettlementReconciliationMessage = recoveredAfterResponseLoss
    ? "응답이 끊겼지만 서버 기록을 다시 읽어 완료 상태를 확인했습니다."
    : coachSettlementHistory.coachSettlementReconciliationUiState === "DISPUTED"
      ? "이의 사유를 관리자에게 전달했습니다."
      : "관리자 확정 정산을 확인했다고 응답했습니다.";
  coachSettlementHistory.coachSettlementReconciliationValidation = "";
  coachSettlementHistory.coachSettlementReconciliationChoice = "";
  coachSettlementHistory.coachSettlementReconciliationReason = "";
  coachSettlementHistory.coachSettlementReconciliationOperation = null;
}

async function submitCoachSettlementReconciliation() {
  if (coachSettlementHistory.coachSettlementReconciliationSubmitting || coachSettlementHistory.coachSettlementReconciliationLoading) return false;
  const scope = coachSettlementReconciliationScope();
  const continuationIsCurrent = coachSettlementReconciliationContinuation(scope);
  if (!continuationIsCurrent) {
    resetCoachSettlementReconciliation();
    coachSettlementHistory.coachSettlementReconciliationUiState = "ERROR";
    coachSettlementHistory.coachSettlementReconciliationMessage = "현재 담당 코치 권한과 지점을 확인한 뒤 다시 시도해 주세요.";
    renderCoachSettlementHistory();
    return false;
  }
  const payload = coachSettlementHistory.coachSettlementReconciliation;
  const targetStatus = String(coachSettlementHistory.coachSettlementReconciliationChoice || "");
  const targetReason = targetStatus === "disputed"
    ? normalizeCoachSettlementReconciliationReason(coachSettlementHistory.coachSettlementReconciliationReason)
    : "";
  if (
    coachSettlementHistory.coachSettlementReconciliationUiState !== "PENDING"
    || !coachSettlementReconciliationPayloadIsExact(payload, scope)
    || payload.reconciliation
  ) return false;
  if (!["acknowledged", "disputed"].includes(targetStatus)) {
    coachSettlementHistory.coachSettlementReconciliationValidation = "확인 또는 이의 중 하나를 선택해 주세요.";
    renderCoachSettlementHistory();
    return false;
  }
  const reasonError = targetStatus === "disputed" ? coachSettlementReconciliationReasonError(targetReason) : "";
  if (reasonError) {
    coachSettlementHistory.coachSettlementReconciliationValidation = reasonError;
    renderCoachSettlementHistory();
    $("#coachSettlementReconciliationReason")?.focus();
    return false;
  }
  const expected = {
    confirmationId: payload.confirmation.confirmationId,
    snapshotId: payload.snapshot.snapshotId,
    revision: Number(payload.snapshot.revision),
    sourceFingerprint: payload.snapshot.sourceFingerprint,
  };
  const operationKey = coachSettlementReconciliationOperationKey(expected, targetStatus, targetReason);
  const submitRequestId = ++coachSettlementHistory.coachSettlementReconciliationRequestId;
  const submitIsCurrent = () => submitRequestId === coachSettlementHistory.coachSettlementReconciliationRequestId
    && continuationIsCurrent();
  coachSettlementHistory.coachSettlementReconciliationSubmitting = true;
  coachSettlementHistory.coachSettlementReconciliationMessage = "확정 계산본과 담당 범위를 서버에서 다시 확인하고 있습니다.";
  coachSettlementHistory.coachSettlementReconciliationValidation = "";
  renderCoachSettlementHistory();
  try {
    const rawResponse = await window.TennisNoteDataClient.rpc("tn_coach_respond_monthly_settlement_confirmation", {
      target_confirmation_id: expected.confirmationId,
      target_snapshot_id: expected.snapshotId,
      target_branch_id: scope.branchId,
      target_coach_role_id: scope.coachRoleId,
      target_month: scope.settlementMonth,
      expected_snapshot_revision: expected.revision,
      expected_source_fingerprint: expected.sourceFingerprint,
      target_status: targetStatus,
      target_reason: targetReason || null,
      target_operation_key: operationKey,
    });
    const response = Array.isArray(rawResponse) ? rawResponse[0] || null : rawResponse;
    if (!submitIsCurrent()) return false;
    if (!coachSettlementReconciliationResponseMatches(response, expected, targetStatus, targetReason, scope)) {
      throw new Error("settlement_reconciliation_response_mismatch");
    }
    const rawReadback = await readCoachSettlementHistory(scope);
    const readback = Array.isArray(rawReadback) ? rawReadback[0] || null : rawReadback;
    if (!submitIsCurrent()) return false;
    if (!coachSettlementReconciliationResponseMatches(readback, expected, targetStatus, targetReason, scope)) {
      throw new Error("settlement_reconciliation_readback_mismatch");
    }
    finishCoachSettlementReconciliation(readback, false);
    return true;
  } catch (error) {
    if (!submitIsCurrent()) return false;
    let recovered = null;
    try {
      const rawRecovered = await readCoachSettlementHistory(scope);
      recovered = Array.isArray(rawRecovered) ? rawRecovered[0] || null : rawRecovered;
    } catch (_) {
      recovered = null;
    }
    if (!submitIsCurrent()) return false;
    if (coachSettlementReconciliationResponseMatches(recovered, expected, targetStatus, targetReason, scope)) {
      finishCoachSettlementReconciliation(recovered, true);
      return true;
    }
    if (
      recovered
      && coachSettlementReconciliationPayloadIsExact(recovered, scope)
      && ["ACKNOWLEDGED", "DISPUTED"].includes(String(recovered.state || "").toUpperCase())
    ) {
      coachSettlementHistory.coachSettlementReconciliation = recovered;
      coachSettlementHistory.coachSettlementReconciliationUiState = "CONFLICT";
      coachSettlementHistory.coachSettlementReconciliationMessage = "다른 화면에서 이미 응답했습니다. 서버에 저장된 상태를 다시 확인해 주세요.";
      coachSettlementHistory.coachSettlementReconciliationValidation = "";
      coachSettlementHistory.coachSettlementReconciliationChoice = "";
      coachSettlementHistory.coachSettlementReconciliationReason = "";
      coachSettlementHistory.coachSettlementReconciliationOperation = null;
      return false;
    }
    if (recovered && coachSettlementReconciliationPayloadIsExact(recovered, scope)) {
      coachSettlementHistory.coachSettlementReconciliation = recovered;
    }
    const contract = coachSettlementReconciliationErrorContract(error);
    coachSettlementHistory.coachSettlementReconciliationUiState = contract.state;
    coachSettlementHistory.coachSettlementReconciliationMessage = contract.message;
    coachSettlementHistory.coachSettlementReconciliationValidation = contract.validation;
    return false;
  } finally {
    if (submitRequestId === coachSettlementHistory.coachSettlementReconciliationRequestId) {
      if (!continuationIsCurrent()) resetCoachSettlementReconciliation();
      coachSettlementHistory.coachSettlementReconciliationSubmitting = false;
      renderCoachSettlementHistory();
      saveSnapshot();
    }
  }
}

// The list and a payment-specific push both write to the same visible panel.
let coachActivityRead = null;

function clearCoachPaymentActivity() {
  coachActivityRead = null;
  state.paymentActivity = null;
  state.paymentActivityOwner = "";
  state.paymentActivityLoading = "";
  const host = $("#coachPaymentActivity");
  if (host) host.textContent = "담당 회원 결제 정보를 확인하지 못했습니다.";
}

async function syncCoachPaymentActivity(paymentId = "", force = false) {
  const actor = String(state.liveProfileId || "");
  const owner = String(state.coach?.coachRoleId || "");
  const branch = String(state.coach?.branchId || "");
  const role = state.coach?.role;
  const feature = window.TennisNotePaymentActivity;
  const client = window.TennisNoteDataClient;
  const sameActor = coachPrivateReadGuard(client);
  const owns = () => sameActor() && state.coach.role === role;
  if (!actor || !owner || !branch || !feature?.read || !owns()) {
    clearCoachPaymentActivity();
    return false;
  }
  const same = coachActivityRead?.owns();
  if (same && coachActivityRead.pending && !paymentId && !force) return false;

  const request = { owns, pending: true };
  coachActivityRead = request;
  const current = () => coachActivityRead === request && owns();
  state.paymentActivity = null;
  state.paymentActivityOwner = "";
  state.paymentActivityLoading = owner;
  const host = $("#coachPaymentActivity");
  if (host) host.textContent = "담당 회원 결제 정보를 확인하고 있습니다.";
  try {
    const payload = await feature.read(client, {
      role: "coach", actorKey: actor, ownerKey: owner, branchId: branch, paymentId,
      force: force || Boolean(paymentId) || !same, isCurrent: current,
    });
    if (!current() || !payload || payload.unavailable) return false;
    if (paymentId && (payload.rows.length !== 1 || String(payload.rows[0]?.id || "") !== paymentId)) return false;
    if (host) host.innerHTML = feature.markup(payload, "coach");
    state.paymentActivity = payload;
    state.paymentActivityOwner = owner;
    request.pending = false;
    state.paymentActivityLoading = "";
    return true;
  } catch {
    return false;
  } finally {
    if (coachActivityRead === request && request.pending) clearCoachPaymentActivity();
  }
}

for (const event of ["pagehide", "tennisnote:access-invalidated"]) {
  window.addEventListener(event, () => {
    if (coachActivityRead) clearCoachPaymentActivity();
  });
}

let coachSettlementPolicyWatcher = null;
function stopCoachSettlementPolicyWatcher() {
  coachSettlementPolicyWatcher?.dispose(); coachSettlementPolicyWatcher = null;
}
function ensureCoachSettlementPolicyWatcher() {
  const stamp797 = ownReport797.stamp();
  if (!stamp797) { ownReport797.revoke(); return; }
  if (coachSettlementPolicyWatcher) return;
  coachSettlementPolicyWatcher = window.TennisNoteSettlementPolicy.watch({
    client: () => ({
      async rpc(name, args, options) {
        if (stamp797 !== ownReport797.stamp() ||
            !["tn_settlement_policy_revision", "tn_settlement_policy_view"].includes(name)) {
          throw Error("settlement_context_changed");
        }
        try {
          return await window.TennisNoteDataClient.rpc(name, args, options);
        } catch (error) {
          if (stamp797 === ownReport797.stamp() && ownReport797.forbidden(error)) ownReport797.revoke();
          throw error;
        }
      },
    }),
    scope: () => ({ ...coachSettlementReconciliationScope(), contextKey: JSON.stringify([
      state.coach?.coachRoleId, state.coach?.branchId, window.TennisNoteDataClient?.getSession?.()?.access_token]) }),
    visible: () => stamp797 === ownReport797.stamp() && !document.hidden && $("#coachSettlementModal")?.hidden === false
      && Boolean(state.coach?.coachRoleId && window.TennisNoteDataClient?.getSession?.()?.access_token),
    stale(message) {
      if (stamp797 !== ownReport797.stamp()) return;
      ownReport797.erase();
      // Also invalidate an earlier non-watcher fetch before it can apply a stale amount.
      coachSettlementRequestSequence += 1;
      state.coachSettlement = null; state.coachSettlementLoading = false; state.coachSettlementError = message;
      renderCoachSettlement();
    },
    accept(view, scope) {
      if (stamp797 !== ownReport797.stamp() || !ownReport797.current(scope)) return;
      ++coachSettlementRequestSequence;
      state.coachSettlementLoading = false;
      if (["UNCONFIRMED", "LOCKED"].includes(view.state)) {
        ownReport797.accept(window.TennisNoteSettlementPolicy.project(view, scope),scope,stamp797);
      } else {
        state.coachSettlement = null;
        state.coachSettlementError = view.state === "LOCKED" ? "이미 확정된 월입니다. 아래 확정 이력의 원래 금액을 확인해 주세요."
          : "정산 기준 확인 필요 · 결제·기간 근거를 확인해 주세요.";
      }
      renderCoachSettlement();
    },
  });
}
window.addEventListener("pagehide", stopCoachSettlementPolicyWatcher);
