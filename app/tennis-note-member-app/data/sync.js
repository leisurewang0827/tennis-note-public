async function loadMemberHomeScheduleWorkspace(client, context, isCurrent) {
  const read = async (from, to) => {
    const value = await client.rpc("tn_schedule_v2_member_workspace", { target_from: from, target_to: to });
    if (!isCurrent()) throw new Error("member_home_request_superseded");
    if (String(value?.actorUserId || "") !== String(context.profileId)
      || value.from !== from || value.to !== to || !Array.isArray(value.lessons) || !Array.isArray(value.tickets)) {
      throw new Error("member_home_scope_mismatch");
    }
    return value;
  };
  const first = await read(context.week.startDate, context.workspaceEndDate);
  const key = memberHomeScheduleTicketKey(first.tickets);
  const dateKey = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))
    && localDateKey(new Date(`${value}T12:00:00`)) === value ? String(value) : "";
  const eligible = first.tickets.filter((ticket) => ["active", "paused"].includes(ticket.status));
  let from = context.week.startDate;
  let to = context.workspaceEndDate;
  const completeTicketIds = [];
  eligible.forEach((ticket) => {
    const start = dateKey(ticket.startsOn);
    const end = dateKey(ticket.expiresOn);
    if (!start || !end || end < start) return;
    from = start < from ? start : from;
    to = end > to ? end : to;
    completeTicketIds.push(String(ticket.id));
  });
  const addDays = (key, count) => {
    const day = new Date(`${key}T12:00:00`);
    day.setDate(day.getDate() + count);
    return localDateKey(day);
  };
  // RPC는 양끝 포함 최대 32일. 전체 768일, discovery 포함 최대 25회.
  if (to > addDays(from, 767)) throw new Error("member_home_range_unconfirmed");
  const pages = [first];
  const missing = [[from, addDays(first.from, -1)], [addDays(first.to, 1), to]];
  for (const [begin, last] of missing) for (let start = begin; start <= last;) {
    if (pages.length >= 25) throw new Error("member_home_range_unconfirmed");
    const end = addDays(start, 31) < last ? addDays(start, 31) : last;
    const page = await read(start, end);
    if (memberHomeScheduleTicketKey(page.tickets) !== key) throw new Error("member_home_ticket_changed");
    pages.push(page);
    start = addDays(end, 1);
  }
  const workspace = { ...first, from, to };
  for (const field of ["lessons", "memberSameDayAbsences", "makeupEntitlements"]) {
    const rows = new Map();
    for (const page of pages) for (const row of page[field] || []) {
      if (!row.id) throw new Error("member_home_row_identity_missing");
      const old = rows.get(String(row.id));
      if (old && JSON.stringify(old) !== JSON.stringify(row)) throw new Error("member_home_row_changed");
      rows.set(String(row.id), row);
    }
    workspace[field] = [...rows.values()];
  }
  return { workspace, completeTicketIds };
}

async function readMemberLessonsFromServer(profile = null, options = {}) {
  const client = window.TennisNoteDataClient;
  const profileId = profile?.id || state.member?.profileId || "";
  if (!client?.rpc || !client.getSession?.()?.access_token || !profileId) return false;
  const requestId = options.requestId || ++memberScheduleMemory.sequence;
  if (await syncMemberScheduleV2(profile, { ...options, requestId })) return true;
  if (requestId !== memberScheduleMemory.sequence
    || (options.homeReadKey && options.homeReadKey !== memberHomeScheduleReadKey(profileId))) return false;
  if (state.scheduleV2SyncErrorCode && state.scheduleV2SyncErrorCode !== "member_schedule_load_failed") {
    state.liveLessonsLoaded = true;
    renderMemberRuntimeDiagnostics();
    return false;
  }
  if (!state.scheduleV2WorkspaceLoaded) {
    state.liveLessons = [];
    state.liveMakeupEntitlements = [];
    state.liveReleasedMakeupSlots = [];
    state.renewalPrioritySlots = [];
  }
  state.liveLessonsLoaded = true;
  state.scheduleV2SyncError = "시간표를 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.";
  state.scheduleV2SyncErrorCode = "member_schedule_load_failed";
  renderMemberRuntimeDiagnostics();
  return false;
}

// 서버에서 회원 데이터를 불러와 화면 상태에 채우는 함수들.
//
// 서버(Supabase)에 붙는다. 권한은 여기가 아니라 RLS 정책이 책임진다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

async function syncMemberNotificationsFromServer(profile = null) {
  const client = window.TennisNoteDataClient;
  const profileId = profile?.id || state.member?.profileId || "";
  const notifyMember = state.member;
  const notifyOwner = phoneVerificationOwner();
  if (profileId !== notifyOwner.profileId || !memberOwnsSessionProfile(notifyOwner)) return false;
  if (!client?.readiness?.().ready || !client.selectRows || !profileId) return false;
  try {
    const rows = await client.selectRows("tn_notifications", {
      select: "id,user_id,channel,template_key,title,body,payload,scheduled_at,sent_at,status,created_at",
      filters: { user_id: profileId, channel: "app", status: "sent" },
      order: "sent_at.desc.nullslast,created_at.desc,id.desc",
      limit: 20,
    });
    if (state.member !== notifyMember || !memberOwnsSessionProfile(notifyOwner)) return false;
    const notifications = (rows || [])
      .filter((row) => row.channel === "app" && row.status === "sent")
      .filter((row, index, all) => all.findIndex((other) => other.id === row.id) === index)
      .map((row) => normalizeLiveNotification(row))
      .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    const previousKey = state.lastLiveNotificationKey;
    state.liveNotifications = notifications;
    void syncMemberPaymentActivity(Boolean(notifications[0] && `${notifications[0].id}:${notifications[0].status}` !== state.lastLiveNotificationKey));
    const latest = notifications[0];
    const latestKey = latest ? `${latest.id}:${latest.status}` : "";
    if (latest && latestKey !== state.lastLiveNotificationKey) {
      state.lastLiveNotificationKey = latestKey;
      state.ticketHistory.unshift({ text: `${latest.title} · ${latest.body}`, tone: latest.tone });
    }
    return {
      ok: true,
      newNotification: previousKey && latest && latestKey !== previousKey ? latest : null,
    };
  } catch {
    return false;
  }
}

async function syncMemberEnrollmentFromServer(profile = null) {
  const client = window.TennisNoteDataClient;
  const profileId = profile?.id || state.member?.profileId || "";
  if (!client?.selectRows || !client.readiness?.().ready || !profileId) return false;
  try {
    const rows = await client.selectRows("tn_member_enrollments", {
      select: "id,user_id,branch_id,requested_product_id,form_version,status,applicant_name,phone,birth_year,neighborhood,gender,experience_level,lesson_goal,preferred_schedule,group_size,partner_name,partner_phone,partner_birth_year,partner_neighborhood,partner_gender,submitted_at,approved_at,updated_at",
      filters: { user_id: profileId },
      limit: 20,
    });
    state.memberEnrollment = (rows || [])
      .filter((row) => row.form_version === memberEnrollmentFormVersion)
      .sort((left, right) => new Date(right.submitted_at || 0) - new Date(left.submitted_at || 0))[0] || null;
    return true;
  } catch {
    state.memberEnrollment = null;
    return false;
  }
}

async function syncMemberChangeCandidates(source = null) {
  if (!memberChangeUsesServerCandidates(source)) {
    state.serverChangeCandidateStatus = "fallback";
    state.serverChangeCandidateKey = "";
    state.serverChangeCandidates = [];
    state.serverChangeCandidateError = "";
    state.serverChangeCandidateExclusions = {};
    state.serverChangeAnchorGapMinutes = 40;
    state.serverChangePolicySnapshot = null;
    state.serverChangeBlockedReason = "";
    return false;
  }
  const week = { ...activeMemberWeek() };
  const range = memberChangeCandidateRange(source, week);
  const key = memberChangeCandidateKey(source, week);
  const client = window.TennisNoteDataClient;
  if (!client?.rpc || !client.getSession?.()?.access_token) {
    state.serverChangeCandidateStatus = "error";
    state.serverChangeCandidateKey = key;
    state.serverChangeCandidates = [];
    state.serverChangeCandidateError = "로그인 연결을 다시 확인한 뒤 가능한 시간을 조회해 주세요.";
    renderSelects();
    renderAvailableSlots();
    renderSchedule();
    return false;
  }
  const requestId = ++memberChangeCandidateRequestSequence;
  state.serverChangeCandidateStatus = "loading";
  state.serverChangeCandidateKey = key;
  state.serverChangeCandidates = [];
  state.serverChangeCandidateError = "";
  state.serverChangeCandidateExclusions = {};
  state.serverChangeAnchorGapMinutes = 40;
  state.serverChangePolicySnapshot = null;
  state.serverChangeBlockedReason = "";
  renderSelects();
  renderAvailableSlots();
  renderSchedule();
  try {
    const ticketId = source.member_ticket_id || source.ticketId || "";
    const candidateArgs = source.couponBooking
      ? {
        target_ticket_id: ticketId,
        target_from: range.from,
        target_to: range.to,
      }
      : {
        target_lesson_id: source.serverLessonId,
        target_from: range.from,
        target_to: range.to,
      };
    let result;
    if (source.couponBooking) {
      result = await client.rpc("tn_member_coupon_candidates", candidateArgs, { timeoutMs: 12_000 });
    } else {
      if (state.editingChangeRequestId) {
        result = await client.rpc("tn_member_change_request_edit_candidates", {
          target_request_id: state.editingChangeRequestId,
          target_from: range.from,
          target_to: range.to,
        }, { timeoutMs: 12_000 });
      } else {
        try {
          result = await client.rpc("tn_member_change_candidates_v2", candidateArgs, { timeoutMs: 12_000 });
        } catch (error) {
          const errorText = `${error?.payload?.message || ""} ${error?.message || ""}`;
          if (!/tn_member_change_candidates_v2|PGRST202|42883|schema cache/i.test(errorText)) throw error;
          result = await client.rpc("tn_member_change_candidates", candidateArgs, { timeoutMs: 12_000 });
        }
      }
    }
    if (requestId !== memberChangeCandidateRequestSequence || memberChangeCandidateKey(source) !== key) return false;
    if (!result || !Array.isArray(result.candidates)) {
      state.serverChangeCandidateStatus = source.couponBooking || state.editingChangeRequestId ? "error" : "fallback";
      state.serverChangeCandidateError = state.editingChangeRequestId
        ? "승인 대기 요청의 가능한 시간을 서버에서 확인하지 못했습니다. 다시 확인해 주세요."
        : source.couponBooking
        ? "쿠폰 예약 가능 시간을 서버에서 확인하지 못했습니다. 다시 확인해 주세요."
        : "";
      renderSelects();
      renderAvailableSlots();
      renderSchedule();
      return false;
    }
    const reportedGap = result.anchorGapMinutes ?? result.anchorRule?.gapMinutes;
    state.serverChangeAnchorGapMinutes = reportedGap === null ? null : Math.max(0, Number(reportedGap) || 40);
    state.serverChangePolicySnapshot = result.policySnapshot && typeof result.policySnapshot === "object"
      ? result.policySnapshot
      : null;
    state.serverChangeBlockedReason = String(result.blockedReason || "");
    const mappedCandidates = memberUniqueAvailableSlots(
      result.candidates.map((candidate) => mapServerMemberChangeCandidate(candidate, source)),
    );
    state.serverChangeCandidates = mappedCandidates;
    state.serverChangeCandidateExclusions = result.exclusionSummary && typeof result.exclusionSummary === "object"
      ? result.exclusionSummary
      : {};
    state.serverChangeCandidateStatus = "ready";
    renderSelects();
    renderAvailableSlots();
    renderSchedule();
    return true;
  } catch (error) {
    if (requestId !== memberChangeCandidateRequestSequence) return false;
    const errorText = `${error?.payload?.message || ""} ${error?.message || ""}`;
    if (/tn_member_(change|coupon)_candidates|tn_member_change_request_edit_candidates|PGRST202|42883|schema cache/i.test(errorText)) {
      state.serverChangeCandidateStatus = source.couponBooking || state.editingChangeRequestId ? "error" : "fallback";
      state.serverChangeCandidateError = state.editingChangeRequestId
        ? "승인 대기 요청의 가능한 시간을 서버에서 확인하지 못했습니다. 잠시 후 다시 확인해 주세요."
        : source.couponBooking
        ? "쿠폰 예약 가능 시간을 서버에서 확인하지 못했습니다. 다시 확인해 주세요."
        : "";
      renderSelects();
      renderAvailableSlots();
      renderSchedule();
      return false;
    }
    const failure = memberChangeCandidateFailure(errorText);
    state.serverChangeCandidateStatus = "error";
    state.serverChangeCandidateError = failure.message;
    state.scheduleV2SyncErrorCode = failure.code;
    renderSelects();
    renderAvailableSlots();
    renderSchedule();
    return false;
  }
}

async function loadMemberOwnOneDayBookingIds(client, profileId) {
  if (!client?.selectRows || !profileId) return new Set();
  try {
    const rows = await client.selectRows("tn_payments", {
      select: "one_day_booking_id,status",
      filters: { user_id: profileId, status: "verified" },
      limit: 50,
    });
    return memberOneDayBookingIdsFromPayments(rows);
  } catch {
    return new Set();
  }
}

async function hydrateMemberWorkspaceSessionSnapshots(client, workspace = {}, profileId = "") {
  const lessonIds = [...new Set((workspace.lessons || [])
    .filter((lesson) => lesson.isOwnLesson === true)
    .map((lesson) => String(lesson.id || ""))
    .filter(Boolean))];
  if (!lessonIds.length || !profileId || !client?.selectRows) return workspace;
  try {
    const chunks = [];
    for (let index = 0; index < lessonIds.length; index += 75) chunks.push(lessonIds.slice(index, index + 75));
    const rows = (await Promise.all(chunks.map((ids) => client.selectRows("tn_lesson_participant_records_v2", {
      select: "lesson_id,user_id,ticket_id,record_status,outcome,deduction_requested,deducted_sessions,coach_comment,next_goal,next_curriculum_ref_id,finalized_at,updated_at,ticket_session_snapshot,ticket_session_snapshot_at",
      filters: { lesson_id: { in: ids }, user_id: profileId },
      limit: ids.length,
    })))).flat();
    const recordsByLessonId = new Map(rows.map((record) => [String(record.lesson_id || ""), record]));
    workspace.lessons = (workspace.lessons || []).map((lesson) => {
      const record = recordsByLessonId.get(String(lesson.id || ""));
      if (!record) return lesson;
      return {
        ...lesson,
        participantRecord: {
          ...(lesson.participantRecord || {}),
          recordStatus: record.record_status || lesson.participantRecord?.recordStatus || "",
          outcome: record.outcome || lesson.participantRecord?.outcome || "",
          deductedSessions: Number(record.deducted_sessions) || 0,
          coachComment: record.coach_comment || lesson.participantRecord?.coachComment || "",
          nextGoal: record.next_goal || lesson.participantRecord?.nextGoal || "",
          nextCurriculumRefId: record.next_curriculum_ref_id || lesson.participantRecord?.nextCurriculumRefId || "",
          finalizedAt: record.finalized_at || lesson.participantRecord?.finalizedAt || "",
          updatedAt: record.updated_at || lesson.participantRecord?.updatedAt || "",
          ticketSessionSnapshot: record.ticket_session_snapshot || null,
          ticketSessionSnapshotAt: record.ticket_session_snapshot_at || "",
        },
      };
    });
  } catch (error) {
    console.warn("Tennis Note member session snapshot read failed; keeping the confirmed workspace state.", error);
  }
  return workspace;
}

async function syncMemberScheduleV2(profile = null, options = {}) {
  const client = window.TennisNoteDataClient;
  const requestId = options.requestId || ++memberScheduleMemory.sequence;
  const home = !options.week && (activeMemberViewId() === "homeView" || options.recordsNext === true);
  const context = memberScheduleV2Context(profile, home ? { startDate: localDateKey() } : options.week || activeMemberWeek());
  context.home = home;
  if (home) context.key = `home:${context.key}`;
  const { profileId, week, workspaceEndDate, key: cacheKey } = context;
  if (!client?.rpc || !client.getSession?.()?.access_token || !profileId) return false;
  const operationScope = JSON.stringify([profileId, state.member?.branchId || ""]);
  if (state.scheduleOperationScope !== operationScope) {
    state.scheduleOperationDays = [];
    state.scheduleOperationScope = operationScope;
  }
  const cached = home ? null : memberScheduleMemory.workspaceEntry;
  if (!options.force && cached?.key === cacheKey && cached.operationScope === operationScope && Date.now() - cached.loadedAt < 10_000) {
    if (requestId !== memberScheduleMemory.sequence) return false;
    const identityIssue = memberScheduleIdentityIssue(cached.workspace, cached.integrity, profileId);
    if (identityIssue) return rejectMemberScheduleIdentity(identityIssue, cached.integrity);
    state.scheduleV2Integrity = cached.integrity || null;
    const applied = applyScheduleV2MemberWorkspace(
      cached.workspace,
      cached.releasedMakeupSlots,
      cached.oneDaySlots,
      cached.ownOneDayBookingIds,
    );
    if (applied) state.scheduleV2LoadedKey = cacheKey;
    return applied;
  }
  if (home) {
    memberHomeScheduleSnapshot = null;
    state.scheduleV2SyncErrorCode = "";
  }
  try {
    let homeResult = null;
    const operationBranch = state.member?.branchId || "";
    const operationMember = state.member;
    const [workspace, releasedMakeupSlots, oneDaySlots, ownOneDayBookingIds, integrity] = await Promise.all([
      home ? loadMemberHomeScheduleWorkspace(client, context, () => requestId === memberScheduleMemory.sequence
        && String(state.member?.profileId || "") === String(profileId)
        && (!options.homeReadKey || options.homeReadKey === memberHomeScheduleReadKey(profileId)))
        .then((result) => { homeResult = result; return result.workspace; }) : client.rpc("tn_schedule_v2_member_workspace", {
        target_from: week.startDate,
        target_to: workspaceEndDate,
      }),
      client.rpc("tn_member_released_makeup_slots", {}).catch(() => []),
      client.rpc("tn_member_one_day_schedule_slots", {}).catch(() => []),
      loadMemberOwnOneDayBookingIds(client, profileId),
      client.rpc("tn_current_member_schedule_integrity", {}).catch(() => null),
    ]);
    if (requestId !== memberScheduleMemory.sequence) return false;
    if (!workspace?.actorUserId || !Array.isArray(workspace.lessons)) return false;
    await hydrateMemberWorkspaceSessionSnapshots(client, workspace, profileId);
    if (requestId !== memberScheduleMemory.sequence) return false;
    const branchIds = [...new Set((workspace.branches || []).map((branch) => branch.id).filter(Boolean))];
    const operationRows = await Promise.all(branchIds.map((branchId) => (
      client.rpc("tn_schedule_v2_operation_days_between", {
        target_branch_id: branchId,
        target_from: week.startDate,
        target_to: workspaceEndDate,
      }).catch(() => null)
    )));
    if (requestId !== memberScheduleMemory.sequence) return false;
    if (home && options.homeReadKey && options.homeReadKey !== memberHomeScheduleReadKey(profileId)) return false;
    const identityIssue = memberScheduleIdentityIssue(workspace, integrity, profileId);
    if (identityIssue) return rejectMemberScheduleIdentity(identityIssue, integrity);
    if (state.member !== operationMember || String(state.member?.profileId || "") !== String(profileId)
        || (state.member?.branchId || "") !== operationBranch) {
      if (state.scheduleOperationScope === operationScope) state.scheduleOperationDays = [];
      return false;
    }
    const incompleteDays = !operationRows.every(Array.isArray);
    const operationDays = incompleteDays
      ? (Array.isArray(workspace.operationDays) ? workspace.operationDays : [])
      : operationRows.flat();
    workspace.slotsOperationReadFailed = incompleteDays;
    workspace.operationDays = operationDays;
    state.scheduleOperationDays = operationDays;
    if (incompleteDays) showToast("운영일 조회에 실패했습니다. 시간표를 새로고침해 주세요.");
    if (!home && memberHomeScheduleSnapshot) {
      const currentRows = new Map(workspace.lessons.map((lesson) => [String(lesson.id), lesson]));
      const changed = memberHomeScheduleSnapshot.ticketKey !== memberHomeScheduleTicketKey(workspace.tickets)
        || workspace.lessons.some((row) => row.isOwnLesson === true
          && !memberHomeScheduleSnapshot.lessons.some((lesson) => String(lesson.id) === String(row.id)))
        || memberHomeScheduleSnapshot.lessons.some((lesson) => {
          if (lesson.lessonDate < workspace.from || lesson.lessonDate > workspace.to) return false;
          const row = currentRows.get(String(lesson.id));
          return !row || row.status !== lesson.serverStatus || Number(row.revision || 0) !== Number(lesson.serverRevision || 0);
        });
      if (changed) memberHomeScheduleSnapshot = null;
    }
    const confirmed = {
      operationScope,
      key: cacheKey,
      loadedAt: incompleteDays ? 0 : Date.now(),
      workspace,
      releasedMakeupSlots: Array.isArray(releasedMakeupSlots) ? releasedMakeupSlots : [],
      oneDaySlots: Array.isArray(oneDaySlots) ? oneDaySlots : [],
      ownOneDayBookingIds,
      integrity,
    };
    state.scheduleV2Integrity = integrity || null;
    const applied = applyScheduleV2MemberWorkspace(
      workspace,
      confirmed.releasedMakeupSlots,
      confirmed.oneDaySlots,
      confirmed.ownOneDayBookingIds,
    );
    if (applied && home) captureMemberHomeSchedule(workspace, context, homeResult.completeTicketIds);
    if (applied && !home) {
      memberScheduleMemory.workspaceEntry = confirmed;
      state.scheduleV2LoadedKey = cacheKey;
    }
    return applied;
  } catch (error) {
    const text = `${error?.payload?.message || ""} ${error?.message || ""}`;
    if (!/tn_schedule_v2_member_workspace|PGRST202|42883|schema cache/i.test(text)) {
      console.warn("Tennis Note Schedule V2 member feed failed; using the compatible feed.", error);
    }
    return false;
  }
}

async function syncMemberLessonsFromServer(profile = null, options = {}) {
  const home = !options.week && (activeMemberViewId() === "homeView" || options.recordsNext === true);
  if (!home) {
    return readMemberLessonsFromServer(profile, options);
  }
  const key = memberHomeScheduleReadKey(profile?.id || state.member?.profileId);
  const pending = memberHomeScheduleInFlight;
  if (pending?.key === key && pending.requestId === memberScheduleMemory.sequence) return pending.promise;
  if (!options.force && memberHomeScheduleAuthority()) return true;
  memberHomeScheduleSnapshot = null;
  const requestId = options.requestId || ++memberScheduleMemory.sequence;
  const flight = { key, requestId, promise: null };
  memberHomeScheduleInFlight = flight;
  flight.promise = readMemberLessonsFromServer(profile, { ...options, requestId, homeReadKey: key });
  try { return await flight.promise; }
  finally { if (memberHomeScheduleInFlight === flight) memberHomeScheduleInFlight = null; }
}

async function syncLegacyMemberLessonsFromServer(profile = null) {
  const client = window.TennisNoteDataClient;
  const profileId = profile?.id || state.member?.profileId || "";
  if (!client?.selectRows || !profileId) return false;
  try {
    if (await syncMemberScheduleV2(profile)) return true;
    const participants = await client.selectRows("tn_lesson_participants", {
      select: "lesson_id,ticket_id,user_id",
      filters: { user_id: profileId },
      limit: 100,
    });
    const ownLessonIds = new Set((participants || []).map((item) => item.lesson_id));
    const [scheduleRows, coachRoles, makeupEntitlementRows, releasedMakeupSlots, oneDaySlots, ownOneDayBookingIds] = await Promise.all([
      client.selectRows("tn_lessons", {
        select: "id,member_ticket_id,coach_role_id,lesson_date,start_time,duration_minutes,status,lesson_source",
        limit: 1000,
      }),
      client.selectRows("tn_coach_roles", {
        select: "id,display_name,color,status",
        filters: { status: "approved" },
        limit: 50,
      }).catch(() => []),
      client.selectRows("tn_makeup_entitlements", {
        select: "id,source_lesson_id,ticket_id,coach_role_id,duration_minutes,status,reason,marked_at,booked_lesson_id,booked_at",
        limit: 100,
      }).catch(() => []),
      client.rpc
        ? client.rpc("tn_member_released_makeup_slots", {}).catch(() => [])
        : Promise.resolve([]),
      client.rpc
        ? client.rpc("tn_member_one_day_schedule_slots", {}).catch(() => [])
        : Promise.resolve([]),
      loadMemberOwnOneDayBookingIds(client, profileId),
    ]);
    const loadedLessonIds = new Set((scheduleRows || []).map((lesson) => lesson.id));
    const missingOwnLessonIds = [...ownLessonIds].filter((lessonId) => !loadedLessonIds.has(lessonId));
    const missingOwnLessonRows = missingOwnLessonIds.length
      ? await Promise.all(missingOwnLessonIds.map((lessonId) =>
        client.selectRows("tn_lessons", {
          select: "id,member_ticket_id,coach_role_id,lesson_date,start_time,duration_minutes,status,lesson_source",
          filters: { id: lessonId },
          limit: 1,
        }).catch(() => [])))
      : [];
    const rows = [...(scheduleRows || []), ...missingOwnLessonRows.flat()]
      .filter((lesson, index, items) => items.findIndex((candidate) => candidate.id === lesson.id) === index);
    const coachNames = new Map((coachRoles || []).map((coach) => [coach.id, coach.display_name]));
    const lessonsById = new Map((rows || []).map((lesson) => [lesson.id, lesson]));
    const memberName = currentMemberName();
    state.liveMakeupEntitlements = (makeupEntitlementRows || [])
      .filter((entitlement) => ownLessonIds.has(entitlement.source_lesson_id))
      .map((entitlement) => {
        const sourceLesson = lessonsById.get(entitlement.source_lesson_id) || {};
        const lessonDate = sourceLesson.lesson_date || "";
        const date = lessonDate ? new Date(`${lessonDate}T00:00:00`) : null;
        return {
          id: entitlement.id,
          sourceLessonId: entitlement.source_lesson_id,
          ticketId: entitlement.ticket_id,
          coachRoleId: entitlement.coach_role_id,
          coach: coachNames.get(entitlement.coach_role_id) || "담당 코치",
          lessonDate,
          day: date ? days[date.getDay() === 0 ? 6 : date.getDay() - 1] : "",
          time: String(sourceLesson.start_time || "").slice(0, 5),
          durationMinutes: Number(entitlement.duration_minutes) || Number(sourceLesson.duration_minutes) || 20,
          status: entitlement.status,
          reason: entitlement.reason || "회원 불참",
          markedAt: entitlement.marked_at || "",
          bookedLessonId: entitlement.booked_lesson_id || "",
          bookedAt: entitlement.booked_at || "",
        };
      });
    state.liveReleasedMakeupSlots = (releasedMakeupSlots || []).map((slot) => ({
      id: slot.slot_id,
      coachRoleId: slot.coach_role_id,
      lessonDate: slot.lesson_date,
      time: String(slot.start_time || "").slice(0, 5),
      durationMinutes: Number(slot.duration_minutes) || 20,
    }));
    const mappedLessons = (rows || [])
      .filter((lesson) => lesson.status !== "cancelled")
      .map((lesson) => {
        const isOwnLesson = ownLessonIds.has(lesson.id);
        const ticket = (state.liveTickets || []).find((item) => item.id === lesson.member_ticket_id) || {};
        const lessonSource = lesson.lesson_source === "makeup"
          ? "보강"
          : lesson.lesson_source === "coupon"
            ? "쿠폰"
            : lesson.lesson_source === "coach_change"
              ? "코치변경"
              : "정규";
        const visibleStatus = isOwnLesson
          ? lesson.status === "pending_change" ? "requested" : lesson.status
          : "occupied";
        return {
          ...lesson,
          serverStatus: lesson.status,
          serverLessonId: lesson.id,
          lessonDate: lesson.lesson_date,
          day: days[new Date(`${lesson.lesson_date}T00:00:00`).getDay() === 0 ? 6 : new Date(`${lesson.lesson_date}T00:00:00`).getDay() - 1],
          time: String(lesson.start_time || "").slice(0, 5),
          coach: coachNames.get(lesson.coach_role_id) || "담당 코치",
          originalCoachRoleId: lesson.original_coach_role_id || "",
          member: isOwnLesson ? memberName : "",
          type: `${lessonSource} ${lesson.duration_minutes}분`,
          lessonSource: lesson.lesson_source || "regular",
          durationMinutes: Number(lesson.duration_minutes) || 20,
          ticketTotalSessions: Number(ticket.total) || 0,
          ticketUsedSessions: Number(ticket.used) || 0,
          ticketRemainingSessions: Number(ticket.remaining) || 0,
          ticketLessonMinutes: Number(ticket.lessonMinutes) || Number(lesson.duration_minutes) || 20,
          status: visibleStatus,
          isOwnLesson,
        };
      });
    const oneDayOccupancy = (oneDaySlots || []).map((slot) => memberOneDayLessonFromSlot(
      slot,
      coachNames.get(slot.coach_role_id) || "담당 코치",
      ownOneDayBookingIds,
      memberName,
    ));
    state.liveLessons = [...mappedLessons, ...oneDayOccupancy];
    state.liveLessonsLoaded = true;
    return true;
  } catch {
    state.liveLessons = [];
    state.liveMakeupEntitlements = [];
    state.liveReleasedMakeupSlots = [];
    state.renewalPrioritySlots = [];
    state.liveLessonsLoaded = state.dataMode === "live";
    return false;
  }
}

async function syncMemberChangeRequestsFromServer(profile = null) {
  const client = window.TennisNoteDataClient;
  const profileId = profile?.id || state.member?.profileId || "";
  if (!client?.selectRows || !profileId) return false;
  try {
    let rows;
    try {
      rows = await client.selectRows("tn_lesson_change_requests", {
        select: "id,lesson_id,requester_user_id,requested_lesson_date,requested_start_time,reason,policy_window,policy_snapshot,policy_revision,status,original_lesson_date,original_start_time,reviewed_note,deducted_sessions,decided_at,created_at",
        filters: { requester_user_id: profileId },
        limit: 100,
      });
    } catch {
      rows = await client.selectRows("tn_lesson_change_requests", {
        select: "id,lesson_id,requester_user_id,requested_lesson_date,requested_start_time,reason,policy_window,status,decided_at,created_at",
        filters: { requester_user_id: profileId },
        limit: 100,
      });
    }
    const statusLabel = {
      pending: "변경 확인 중",
      approved: "변경 완료",
      rejected: "변경되지 않았습니다",
      auto_approved: "변경 완료",
      cancelled: "변경 요청 취소",
    };
    state.makeupRequests = (rows || [])
      .sort((left, right) => String(right.created_at || "").localeCompare(String(left.created_at || "")))
      .map((row) => {
        const sourceLesson = state.liveLessons.find((lesson) => lesson.serverLessonId === row.lesson_id) || {};
        const originalDate = row.original_lesson_date || sourceLesson.lessonDate || "";
        const originalTime = String(row.original_start_time || sourceLesson.time || "").slice(0, 5);
        const targetDate = row.requested_lesson_date || "";
        const targetTime = String(row.requested_start_time || "").slice(0, 5);
        const policySnapshot = row.policy_snapshot && typeof row.policy_snapshot === "object" ? row.policy_snapshot : null;
        return {
          id: row.id,
          serverRequestId: row.id,
          lessonId: row.lesson_id,
          originalDate,
          originalTime,
          targetDate,
          targetTime,
          absence: `${compactLessonDateLabel(originalDate)} ${originalTime}`.trim(),
          makeup: `${compactLessonDateLabel(targetDate)} ${targetTime}`.trim(),
          reason: row.reason === "정책상 사유 없음" ? "사유 없음" : row.reason || "이유 미입력",
          policy: policyDetail(
            policySnapshot?.outcome === "auto" || row.policy_window === "auto_before_24h" ? "auto" : "coach",
            policySnapshot,
          ),
          policySnapshot,
          status: statusLabel[row.status] || row.status,
          rawStatus: row.status,
          editable: row.status === "pending",
          cancelable: ["pending", "approved", "auto_approved"].includes(row.status),
          cancelKind: "change",
          createdAt: row.created_at || "",
          source: "server",
        };
      });
    return true;
  } catch {
    return false;
  }
}

let memberGroupReadSerial = 0;
function memberGroupActor() {
  const client = window.TennisNoteDataClient;
  const member = state.member;
  const profile = member?.profileId;
  const session = client?.getSession?.();
  const authId = client?.sessionSubject?.(session) || session?.user?.id;
  const branch = () => state.member?.branchId || currentLiveTicket()?.branchId || "";
  const selected = () => document.getElementById("branchLinkSelection")?.value || "";
  const oldBranch = branch(), oldChoice = selected();
  if (!profile || !authId || !session?.access_token || state.dataMode !== "live" || profile !== state.liveProfileId
      || authId !== member.authUserId) return null;
  return () => {
    const now = client.getSession?.();
    return window.TennisNoteDataClient === client && !!now?.access_token && state.dataMode === "live"
      && (client.sessionSubject?.(now) || now.user?.id) === authId
      && member === state.member && state.member.profileId === profile && state.liveProfileId === profile
      && state.member.authUserId === authId && branch() === oldBranch && selected() === oldChoice;
  };
}

function memberPairTicketReady(ticket, group = state.groupAccount) {
  if (!ticket?.id || !ticket.groupAccountId || group?.id !== ticket.groupAccountId || group.demoOnly
      || group.branchId !== ticket.branchId || !ticket.branchId || group.status !== "active"
      || (state.member?.branchId && state.member.branchId !== ticket.branchId)
      || !memberGroupActor() || group.profileId !== state.member.profileId
      || (group.coachRoleId && group.coachRoleId !== ticket.coachRoleId)
      || !Array.isArray(group.members) || group.members.length !== 2
      || !group.members.every(item => item.userId) || group.members[0].userId === group.members[1].userId
      || !group.members.some(item => item.userId === state.member.profileId && item.canPay === true)) return false;
  return group.paymentMode === "separate" || (group.paymentMode === "representative" && group.members.every(item => item.canPay === true));
}

function pairRenewalGroupReady(product) {
  const flow = purchaseFlowState();
  if (state.dataMode !== "live" || flow.purchasePurpose !== "renew_same" || Number(product?.groupSize) !== 2) return true;
  const ticket = purchaseFlowSourceTicket();
  return ticket?.id === flow.renewalTicketId && ticket?.branchId === product.branchId && memberPairTicketReady(ticket);
}

function replaceMemberGroup(group) {
  const was = state.groupAccount;
  state.groupAccount = group;
  if (!group || !was || was.id !== group.id || was.paymentMode !== group.paymentMode || was.profileId !== group.profileId
      || was.branchId !== group.branchId || JSON.stringify(was.members) !== JSON.stringify(group.members)) {
    state.membershipPricingQuotes = Object.fromEntries(Object.entries(state.membershipPricingQuotes || {})
      .filter(([, value]) => !value?.groupAccountId && value?.groupCollectionContractVersion !== 1));
  }
}

async function syncMemberGroupAccountFromServer(profile = null, exactTicket = null, accepts = null, setupGroupId = "") {
  const client = window.TennisNoteDataClient;
  const profileId = profile?.id || state.member?.profileId || "";
  const actor = memberGroupActor();
  if (!actor || profileId !== state.member.profileId || !client?.readiness?.().ready || !client.selectRows) return false;
  const flowTicket = () => state.purchaseFlow?.open && state.purchaseFlow.purchasePurpose === "renew_same" ? purchaseFlowSourceTicket() : null;
  const defaultGroup = () => flowTicket()?.groupAccountId || currentLiveTickets().find(ticket => ticket.groupAccountId)?.groupAccountId || "";
  const requested = exactTicket?.groupAccountId || setupGroupId || defaultGroup();
  if (exactTicket && !exactTicket.groupAccountId) return false;
  const generation = ++memberGroupReadSerial;
  const current = () => generation === memberGroupReadSerial && actor() && (!accepts || accepts())
    && (exactTicket ? (state.liveTickets || []).includes(exactTicket) && exactTicket.groupAccountId === requested
      : !!setupGroupId || defaultGroup() === requested);


  try {
    const ownRows = await client.selectRows("tn_group_account_members", {
      select: "id,group_account_id,user_id,display_name,participant_order,app_status,can_manage_schedule,can_pay",
      filters: { user_id: profileId, ...(requested ? { group_account_id: requested } : {}) },
      limit: requested ? 2 : 20,
    });
    if (!current()) return false;
    const matching = (ownRows || []).filter(row => row.user_id === profileId && (!requested || row.group_account_id === requested));
    const ownMembership = matching.length === 1 ? matching[0] : null;
    if (!ownMembership?.group_account_id) {
      replaceMemberGroup(null);
      return !requested;
    }
    const [accountRows, memberRows] = await Promise.all([
      client.selectRows("tn_group_accounts", {
        select: "id,branch_id,coach_role_id,display_name,status,payment_mode,next_payer_user_id,schedule_sync_required",
        filters: { id: ownMembership.group_account_id },
        limit: 1,
      }),
      client.selectRows("tn_group_account_members", {
        select: "id,group_account_id,user_id,display_name,participant_order,app_status,can_manage_schedule,can_pay",
        filters: { group_account_id: ownMembership.group_account_id },
        limit: 3,
      }),
    ]);
    const account = accountRows?.[0];
    if (!current()) return false;
    if (!account || account.id !== ownMembership.group_account_id || (state.member.branchId && state.member.branchId !== account.branch_id)
        || !Array.isArray(memberRows) || !memberRows.some(row => row.user_id === profileId)
        || memberRows.some(row => row.group_account_id !== account.id)) {
      replaceMemberGroup(null);
      return false;
    }
    let coachName = "담당 코치";
    if (account.coach_role_id) {
      const coachRows = await client.selectRows("tn_coach_roles", {
        select: "id,display_name",
        filters: { id: account.coach_role_id },
        limit: 1,
      }).catch(() => []);
      coachName = coachRows?.[0]?.display_name || coachName;
    }
    const members = [...(memberRows || [])]
      .sort((a, b) => Number(a.participant_order) - Number(b.participant_order))
      .map((member, index) => ({
        userId: member.user_id,
        name: member.display_name || `회원 ${index + 1}`,
        appStatus: member.app_status || "not_joined",
        canManageSchedule: member.can_manage_schedule === true,
        canPay: member.can_pay === true,
      }));
    if (!current()) return false;
    const next = {
      id: account.id,
      branchId: account.branch_id,
      coachRoleId: account.coach_role_id || "",
      status: account.status,
      profileId,
      demoOnly: false,
      name: account.display_name || members.map((member) => member.name).join(" · "),
      schedule: "공동 시간표",
      coach: coachName,
      paymentMode: account.payment_mode || "representative",
      nextPayerUserId: account.next_payer_user_id || "",
      nextPayer: members.find((member) => member.userId === account.next_payer_user_id)?.name || members[0]?.name || "대표회원",
      scheduleSyncRequired: account.schedule_sync_required !== false,
      members,
    };
    if (exactTicket && (!memberPairTicketReady(exactTicket, next)
        || !["representative", "separate"].includes(account.payment_mode) || ownMembership.can_pay !== true)) {
      replaceMemberGroup(null);
      return false;
    }
    replaceMemberGroup(next);
    return true;
  } catch {
    if (current()) replaceMemberGroup(null);
    return false;
  }
}

async function syncMemberHoldingRequestsFromServer(profile = null) {
  const client = window.TennisNoteDataClient;
  const profileId = profile?.id || state.member?.profileId || "";
  if (!client?.readiness?.().ready || !client.selectRows || !profileId) return false;
  try {
    const rows = await client.selectRows("tn_holding_requests", {
      select: "id,ticket_id,request_type,requested_start_on,requested_end_on,reason_summary,evidence_object_path,evidence_status,status,reviewed_at,created_at",
      filters: { user_id: profileId },
      limit: 20,
    });
    const shared = loadSharedData();
    const otherMembers = (shared.holdingRequests || []).filter((request) => request.member !== (state.member?.name || state.profile.name));
    const ownRequests = (rows || []).map((row) => ({
      id: row.id,
      member: state.member?.name || state.profile.name,
      ticketId: row.ticket_id,
      ticketTitle: state.profile.ticket || "회원권",
      type: row.request_type,
      typeLabel: row.request_type === "injury" ? "부상·입원" : "개인 사유",
      startDate: row.requested_start_on,
      endDate: row.requested_end_on,
      days: holdingRequestDays(row.requested_start_on, row.requested_end_on),
      reason: row.reason_summary || "",
      evidencePath: row.evidence_object_path || "",
      evidenceLabel: row.request_type === "injury" ? "증빙 첨부" : "증빙 없음",
      status: row.status || "pending",
      source: "server",
      reviewedAt: row.reviewed_at || "",
      createdAt: row.created_at || "",
    }));
    shared.holdingRequests = [...ownRequests, ...otherMembers];
    saveSharedData(shared);
    return true;
  } catch {
    return false;
  }
}

async function syncMemberAccountDeletionRequestFromServer(profile = null) {
  const client = window.TennisNoteDataClient;
  const profileId = profile?.id || state.member?.profileId || "";
  if (!client?.readiness?.().ready || !client.selectRows || !profileId) return false;
  try {
    const rows = await client.selectRows("tn_account_deletion_requests", {
      select: "*",
      filters: { user_id: profileId },
      limit: 20,
    });
    state.accountDeletionRequest = (rows || [])
      .sort((left, right) => new Date(right.created_at || 0) - new Date(left.created_at || 0))[0] || null;
    renderAccountDeletionSettings();
    return true;
  } catch {
    state.accountDeletionRequest = null;
    renderAccountDeletionSettings();
    return false;
  }
}

async function syncMemberHoldingPolicyFromServer() {
  const client = window.TennisNoteDataClient;
  if (!client?.readiness?.().ready || !client.selectRows) return false;
  try {
    const rows = await client.selectRows("tn_admin_settings", {
      select: "key,value,updated_at",
      filters: { key: holdingPolicyKey },
      limit: 1,
    });
    if (rows?.[0]?.value) state.holdingPolicySettings = { ...state.holdingPolicySettings, ...rows[0].value };
    return true;
  } catch {
    return false;
  }
}

async function syncLiveMembershipProductsFromServer() {
  const client = window.TennisNoteDataClient;
  if (!client?.readiness?.().ready || !client.selectRows) {
    if (state.dataMode === "live" && Array.isArray(state.liveMembershipProducts)) failedPurchaseCatalogues.add(state.liveMembershipProducts);
    return false;
  }
  try {
    const rows = await client.selectRows("tn_membership_products", {
      select: "id,branch_id,product_code,name,lesson_minutes,machine_minutes,frequency_per_week,total_sessions,group_size,schedule_scope,term_weeks,card_price,cash_price,settlement_base_price,validity_days,grace_days,product_kind,discount_enabled,coach_discount_allowed,max_sessions_per_day,max_sessions_per_week,max_booking_days_per_week,makeup_anchor_minutes,is_active,policy_settings,display_order",
      filters: { is_active: true },
      limit: 500,
    });
    if (!Array.isArray(rows)) throw new Error("product_list_unavailable");
    const products = rows
      .filter((row) => numericValue(row.card_price) > 0)
      .sort((left, right) => numericValue(left.display_order, 999) - numericValue(right.display_order, 999))
      .map(membershipProductFromServer);
    state.liveMembershipProducts = products;
    await syncMembershipPricingQuotesFromServer(products);
    return products.length > 0;
  } catch {
    if (state.dataMode === "live") {
      state.liveMembershipProducts = [];
      failedPurchaseCatalogues.add(state.liveMembershipProducts);
      state.membershipPricingQuotes = {};
    }
    return false;
  }
}

// M03 · keep only a short read-only count, never a second source of booking rights.
let recordsTicketRead = null;
let recordsTicketSummary = null;
function recordsBranch() {
  const selected = typeof selectedBranch06 !== "undefined" && selectedBranch06?.id && selectedBranch06.owner === state.member?.profileId
    ? selectedBranch06.id : "";
  const branch = state.member?.branchId || "";
  return branch && selected && branch !== selected ? "" : branch || selected;
}

// Display only. Never treat a cached snapshot or another role's read as current.
function recordsReadNoticeM03() {
  const read = recordsTicketRead;
  if (!read?.notice || read.result !== state.ticketSyncStatus || read.tickets !== state.liveTickets
      || read.member !== state.member || read.role !== state.member?.role || read.branch !== state.member?.branchId
      || state.member?.status !== "active" || read.scope !== recordsBranch() || !memberOwnsSessionProfile(read.owner)) return null;
  return read.notice;
}

function recordsPreviousCount() {
  const saved = recordsTicketSummary;
  if (!saved || saved.member !== state.member || saved.branch !== recordsBranch()
      || saved.role !== state.member?.role || state.member?.status !== "active"
      || !memberOwnsSessionProfile(saved.owner) || document.hidden || Date.now() - saved.at > 300000) {
    recordsTicketSummary = null;
    return "";
  }
  const time = new Date(saved.at).toLocaleTimeString("ko-KR", {hour:"2-digit", minute:"2-digit"});
  return `${time} 확인 당시 잔여 ${saved.remaining}회 · 참고용`;
}

function recordsFailure(stage, attempt, error) {
  if (!transientReadM03(error)) recordsTicketSummary = null;
  state.liveTickets = [];
  state.remaining = null;
  state.profile.ticket = "회원권 확인 필요";
  state.ticketSyncStatus = { tone: "alert", text: "서버 회원권 확인 실패 · 다시 확인해 주세요.", stage, attempt };
  return false;
}

function recordsActivityAllowed() {
  return state.member?.status === "active" && ["member", "coach"].includes(state.member.role);
}


async function syncMemberTicketsFromServer(profile = null) {
  const client = window.TennisNoteDataClient;
  const readOwner = phoneVerificationOwner();
  const memberAtStart = state.member;
  const readProfile = String(state.member?.profileId || "");
  const branch = state.member?.branchId;
  const role = state.member?.role;
  const request = { member: memberAtStart, branch, role, scope: recordsBranch() };
  const attempt = recordsTicketRead && recordsTicketRead.member === memberAtStart && recordsTicketRead.branch === branch ? "refresh" : "initial";
  const stillMine = () => Boolean(readOwner.authId && readProfile && memberAtStart === state.member
    && branch === state.member?.branchId && role === state.member?.role && state.member?.status === "active"
    && memberOwnsSessionProfile(readOwner)
    && (!request.started || recordsTicketRead === request)
    && readProfile === String(state.member?.profileId || "") && readOwner.profileId === readProfile
    && phoneVerificationOwnerCurrent(readOwner) && String(profile?.id || readProfile) === readProfile);
  if (!stillMine()) return false;
  recordsTicketRead = request;
  const profileId = readProfile;
  if (!client?.readiness?.().ready || !client.selectRows) return recordsFailure("connection", attempt);
  let stage = "tickets";
  request.started = true;
  state.ticketSyncStatus = { tone: "wait", text: "서버 회원권 확인 중", attempt };
  try {
    let rows;
    try {
      rows = await selectAllMemberTicketRows(client, "tn_member_tickets", {
        select: "id,branch_id,user_id,product_id,coach_role_id,status,total_sessions,used_sessions,remaining_sessions,starts_on,expires_on,policy_snapshot,source_payment_id,refund_hold_refund_id,refund_hold_at,created_at,tn_membership_products(product_code,name,lesson_minutes,product_kind,total_sessions,frequency_per_week,group_size,schedule_scope,max_sessions_per_day,max_sessions_per_week,max_booking_days_per_week,makeup_anchor_minutes,validity_days,grace_days)",
        filters: { user_id: profileId },
        paginationKey: "id",
      });
    } catch (error) {
      if (!stillMine()) return false;
      // Only fall back for a known legacy projection. Never retry a denied or interrupted read.
      if (!recordsLegacyProjection(error)) throw error;
      stage = "legacy";
      rows = await selectAllMemberTicketRows(client, "tn_member_tickets", {
        select: "id,branch_id,user_id,product_id,coach_role_id,status,total_sessions,used_sessions,remaining_sessions,starts_on,expires_on,source_payment_id,created_at",
        filters: { user_id: profileId },
        paginationKey: "id",
      });
    }

    if (!stillMine()) return false;
    if (rows.some(row => row.user_id !== profileId)) throw new Error("ticket_owner_mismatch");
    stage = "participants";
    const [sharedLinks, participantLinks] = await Promise.all([
      selectAllMemberTicketRows(client, "tn_group_ticket_links", {
        select: "group_account_id,ticket_id,status",
        filters: { user_id: profileId },
        paginationKey: "ticket_id",
      }),
      selectAllMemberTicketRows(client, "tn_ticket_participants", {
        select: "ticket_id,user_id,participant_order",
        filters: { user_id: profileId },
        paginationKey: "ticket_id",
      }),
    ]);
    if (!stillMine()) return false;
    const activeSharedLinks = sharedLinks || [];
    const linkedTicketIds = [...new Set([
      ...activeSharedLinks.map((link) => link.ticket_id),
      ...(participantLinks || []).map((link) => link.ticket_id),
    ].filter(Boolean))];
    const sharedTicketIds = new Set(linkedTicketIds);
    const sharedAccountIdByTicketId = new Map(activeSharedLinks
      .filter((link) => link.ticket_id && link.group_account_id)
      .map((link) => [link.ticket_id, link.group_account_id]));
    const ownedTicketIds = new Set((rows || []).map((row) => row.id));
    stage = "shared";
    const sharedTicketRows = await Promise.all(linkedTicketIds
      .filter((ticketId) => !ownedTicketIds.has(ticketId))
      .map(async (ticketId) => {
        try {
          return await client.selectRows("tn_member_tickets", {
            select: "id,branch_id,user_id,product_id,coach_role_id,status,total_sessions,used_sessions,remaining_sessions,starts_on,expires_on,policy_snapshot,source_payment_id,refund_hold_refund_id,refund_hold_at,created_at,tn_membership_products(product_code,name,lesson_minutes,product_kind,total_sessions,frequency_per_week,group_size,schedule_scope,max_sessions_per_day,max_sessions_per_week,max_booking_days_per_week,makeup_anchor_minutes,validity_days,grace_days)",
            filters: { id: ticketId },
            limit: 1, requireFresh: true, requireCurrentSession: true, retryAuth: false,
          });
        } catch (error) {
          if (!stillMine() || !recordsLegacyProjection(error)) throw error;
          return client.selectRows("tn_member_tickets", {
            select: "id,branch_id,user_id,product_id,coach_role_id,status,total_sessions,used_sessions,remaining_sessions,starts_on,expires_on,source_payment_id,created_at",
            filters: { id: ticketId },
            limit: 1, requireFresh: true, requireCurrentSession: true, retryAuth: false,
          });
        }
      }));
    if (!stillMine()) return false;
    const allTicketRows = distinctTicketsByExactId([...(rows || []), ...sharedTicketRows.flat()]);
    const resolvedTicketIds = new Set(allTicketRows.map((row) => String(row.id || "")));
    if (linkedTicketIds.some((ticketId) => !resolvedTicketIds.has(String(ticketId)))) {
      throw new Error("member_ticket_link_unresolved");
    }
    rows = allTicketRows
      .filter((row) => String(row.status || "").toLowerCase() !== "pending_payment")
      .map((row) => ({
        ...row,
        shared_group_ticket: sharedTicketIds.has(row.id),
        shared_group_account_id: sharedAccountIdByTicketId.get(row.id) || "",
      }));

    if (branch) rows = rows.filter(row => row.branch_id === branch);
    stage = "products";
    rows = await attachLiveTicketProducts(client, rows || []);
    if (!stillMine()) return false;
    stage = "payment_details";
    rows = await attachLiveTicketPayments(client, rows || [], profileId, activeSharedLinks);
    if (!stillMine()) return false;
    stage = "normalize";
    if (!Array.isArray(rows) || rows.some(row => !["expired","cancelled","canceled","voided","refunded","deleted"].includes(row.status)
        && (!["number","string"].includes(typeof row.remaining_sessions) || !String(row.remaining_sessions).trim()
        || !Number.isInteger(Number(row.remaining_sessions)) || Number(row.remaining_sessions) < 0))) {
      throw new Error("ticket_balance_unavailable");
    }
    // Keep the candidate private until the last async read confirms this request is still current.
    const nextTickets = rows.map(normalizeLiveTicket);
    const currentTickets = distinctTicketsByExactId(rawCurrentLiveTickets(nextTickets));
    const lowTickets = currentTickets.filter(isMemberRenewalNoticeTicket);
    if (lowTickets.length && client.rpc) {
      try {
        const renewalStates = await client.rpc("tn_member_renewal_notice_states", {
          target_ticket_ids: lowTickets.slice(0, 100).map((ticket) => ticket.id),
        });
        if (!stillMine()) return false;
        const byTicket = new Map((renewalStates || []).map((row) => [row.ticket_id, row.renewal_state]));
        lowTickets.forEach((ticket) => { ticket.renewalNoticeState = byTicket.get(ticket.id) || ""; });
      } catch {
        // 구버전 서버에서도 다른 회원권과 일정은 계속 표시한다.
      }
    }
    if (!stillMine()) return false;
    state.liveTickets = nextTickets;
    recordsTicketSummary = null;
    const paymentRequestsChanged = reconcileVerifiedPaymentRequests();
    const ticket = currentTickets[0] || upcomingLiveTickets()[0] || null;
    if (!ticket) {
      state.remaining = 0;
      state.profile.ticket = "현재 이용권 없음";
      state.ticketSyncStatus = { tone: "wait", text: "현재 이용 가능한 회원권 없음", attempt };
      if (!nextTickets.length && ["coach", "admin"].includes(role)) {
        Object.assign(request, { owner:readOwner, result:state.ticketSyncStatus, tickets:nextTickets,
          notice:{ title:"현재 이용 가능한 회원권 없음", reason:"회원권 화면에서 이용 내역을 확인할 수 있습니다.", check:true } });
      }
      return true;
    }

    const aggregate = liveTicketAggregate(currentTickets.length ? currentTickets : [ticket]);
    const scope = recordsBranch();
    if (scope && scope === request.scope && currentTickets.length && currentTickets.every(item => item.branchId === scope)) {
      recordsTicketSummary = { member: memberAtStart, owner: readOwner, role, branch: scope,
        remaining: aggregate.remaining, at: Date.now() };
    }
    state.remaining = aggregate.remaining;
    state.profile.ticket = currentTickets.length > 1
      ? `현재 회원권 ${aggregate.count}개 · 총 ${aggregate.total}회`
      : `${ticket.title} · 총 ${ticket.total || 0}회`;
    if (currentTickets.length && state.member) state.member.memberKind = "lesson_member";
    const derivedStatusLabel = window.TennisNoteTicketState?.label?.(ticket) || ticket.statusLabel;
    state.ticketSyncStatus = {
      tone: ticket.tone, attempt,
      text: currentTickets.length > 1
        ? `회원권 ${aggregate.count}개 적용 · 총 ${aggregate.total} / 소진 ${aggregate.used} / 잔여 ${aggregate.remaining}`
        : `${derivedStatusLabel} · 총 ${ticket.total || 0} / 소진 ${ticket.used || 0} / 잔여 ${ticket.remaining || 0}`,
    };
    if (ticket.tone === "alert" && ticket.statusLabel === "주당 횟수 확인 필요") {
      Object.assign(request, { owner:readOwner, result:state.ticketSyncStatus, tickets:nextTickets,
        notice:{ title:ticket.statusLabel, reason:(recordsTicketSummary ? `잔여 ${aggregate.remaining}회 · ` : "") + "주당 수업 횟수는 지점에 문의해 주세요.",
          check:true, policyReview:true } });
    }
    const syncKey = currentTickets.length > 1
      ? currentTickets.map((item) => `${item.id}:${item.status}:${item.remaining}:${item.total}`).join("|")
      : `${ticket.id}:${ticket.status}:${ticket.remaining}:${ticket.total}`;
    if (syncKey !== state.lastLiveTicketKey) {
      state.lastLiveTicketKey = syncKey;
      state.ticketHistory.unshift({
        text: currentTickets.length > 1
          ? `회원권 ${aggregate.count}개 · 총 ${aggregate.total} / 소진 ${aggregate.used} / 잔여 ${aggregate.remaining}`
          : `${ticket.title} · ${derivedStatusLabel} · 총 ${ticket.total || 0} / 소진 ${ticket.used || 0} / 잔여 ${ticket.remaining || 0}`,
        tone: ticket.tone,
      });
    }
    if (paymentRequestsChanged) saveSnapshot();
    return true;
  } catch (error) {
    if (!stillMine()) return false;
    return recordsFailure(stage, attempt, error);
  }
}

function recordsLegacyProjection(error) {
  return Number(error?.status) === 400 && ["42703", "PGRST200", "PGRST204"].includes(error?.payload?.code);
}

async function refreshMemberLiveSchedule(options = {}) {
  const client = window.TennisNoteDataClient;
  const force = options.force === true;
  const home = activeMemberViewId() === "homeView";
  const profileId = String(state.member?.profileId || "");
  const epoch = memberHomeScheduleEpoch;
  const key = `${memberHomeScheduleReadKey()}:${home ? "home" : memberScheduleV2Context().key}`;
  if (
    document.hidden
    || state.dataMode !== "live"
    || !state.member?.profileId
    || !client?.readiness?.().ready
    || !client?.getSession?.()?.access_token
  ) return false;
  const pending = memberLiveScheduleRefreshInFlight;
  if (pending) {
    if (pending.key === key) return pending.promise;
    // A changed actor/day/ticket/revision waits, then starts exactly one new read.
    await pending.promise.catch(() => false);
    return refreshMemberLiveSchedule(options);
  }
  if (!force && (home ? Boolean(memberHomeScheduleAuthority())
    : key === memberLiveScheduleLastRefreshKey && Date.now() - memberLiveScheduleLastRefreshAt < MEMBER_LIVE_REFRESH_STALE_MS)) return true;
  if (force) memberHomeScheduleSnapshot = null;
  const flight = { key, promise: null };
  memberLiveScheduleRefreshInFlight = flight;
  flight.promise = (async () => {
    await Promise.all([syncMemberTicketsFromServer(), syncMemberRefundRequests(), syncMemberPendingPurchaseSchedulesFromServer()]);
    if (String(state.member?.profileId || "") !== profileId || memberHomeScheduleEpoch !== epoch) return false;
    showCompletedPreparedPaymentIfKnown(preparedPaymentContext);
    flight.key = `${memberHomeScheduleReadKey()}:${home ? "home" : memberScheduleV2Context().key}`;
    const [lessonsSynced, requestsSynced, notificationResult] = await Promise.all([
      syncMemberLessonsFromServer(null, { force }),
      syncMemberChangeRequestsFromServer(),
      syncMemberNotificationsFromServer(),
      syncMemberPaymentOptionsFromServer(),
      syncMemberDiscountCouponsFromServer(),
    ]);
    if (String(state.member?.profileId || "") !== profileId || memberHomeScheduleEpoch !== epoch) return false;
    if (options.render !== false) renderActiveMemberView();
    if (notificationResult?.newNotification) {
      showToast(`${notificationResult.newNotification.title} · 시간표에서 확인해 주세요.`);
    }
    memberLiveScheduleLastRefreshAt = Date.now();
    memberLiveScheduleLastRefreshKey = key;
    return Boolean(lessonsSynced || requestsSynced || notificationResult?.ok);
  })();
  try { return await flight.promise; }
  finally {
    if (memberLiveScheduleRefreshInFlight === flight) memberLiveScheduleRefreshInFlight = null;
  }
}

async function selectAllMemberTicketRows(client, table, options) {
  const pageSize = 200;
  const maxRows = 20000;
  const paginationKey = String(options?.paginationKey || "id");
  const queryOptions = { ...(options || {}) };
  delete queryOptions.paginationKey;
  const rows = [];
  let previousPageSignature = "";
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const page = await client.selectRows(table, {
      ...queryOptions,
      requireFresh: true, requireCurrentSession: true, retryAuth: false,
      order: queryOptions.order || `${paginationKey}.asc`,
      offset,
      limit: pageSize,
    });
    if (!Array.isArray(page) || page.length > pageSize || page.some((row) => !row?.[paginationKey])) {
      throw new Error("member_ticket_pagination_invalid_page");
    }
    const pageSignature = page.map((row) => String(row?.[paginationKey] || "")).join("\u001f");
    if (page.length && pageSignature === previousPageSignature) {
      throw new Error("member_ticket_pagination_repeated_page");
    }
    previousPageSignature = pageSignature;
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
  throw new Error("member_ticket_pagination_limit_exceeded");
}

let recordsActivityMember = null;
// Runtime identity only. A restored loading flag must not suppress a fresh read.
let memberActivityRead = null;

// Detect navigation away and back, including changes in one task.
const memberViewEpoch819 = (() => {
  let epoch = 0, observer;
  const changed = (changes) => {
    if (changes.some(entry => entry.oldValue !== document.body.dataset.activeMemberView)) ++epoch;
  };
  return () => {
    if (!observer) {
      observer = new MutationObserver(changed);
      observer.observe(document.body,{attributes:true,attributeOldValue:true,attributeFilter:["data-active-member-view"]});
    }
    changed(observer.takeRecords());
    return epoch;
  };
})();

function discardMemberPayments819() {
  clearMemberPaymentActivity();
  clearOrderHistory819();
  $("#memberPaymentAlerts")?.replaceChildren();
}

function clearMemberPaymentActivity() {
  memberActivityRead = null;
  recordsActivityMember = null;
  state.paymentActivity = null;
  state.paymentActivityOwner = "";
  state.paymentActivityLoading = "";
  renderMemberPaymentAlerts();
}

async function syncMemberPaymentActivity(force = false) {
  const member = state.member;
  const owner = String(member?.profileId || "");
  const role = member?.role;
  const client = window.TennisNoteDataClient;
  const feature = window.TennisNotePaymentActivity;
  const identity = phoneVerificationOwner();
  const branch = member?.branchId, scope = recordsBranch();
  const view = memberViewEpoch819();
  const owns = () => state.dataMode === "live" && state.member === member && member?.role === role &&
    branch === member?.branchId && scope === recordsBranch() &&
    memberOwnsSessionProfile(identity) && recordsActivityAllowed();
  if (!owner || !feature?.read || !owns()) {
    clearMemberPaymentActivity();
    return false;
  }
  const same = memberActivityRead?.owns() && recordsActivityMember === member;
  if (same && !force && memberActivityRead.pending && memberActivityRead.view === view) return false;

  const previous = same ? memberActivityRead : null;
  const request = { owns, pending: true, view, checkedAt: previous?.checkedAt };
  memberActivityRead = request;
  recordsActivityMember = member;
  state.paymentActivity = null;
  state.paymentActivityOwner = "";
  state.paymentActivityLoading = owner;
  renderMemberPaymentAlerts();
  const current = () => memberActivityRead === request && recordsActivityMember === member && owns()
    && !document.hidden && view === memberViewEpoch819();
  try {
    const payload = await feature.read(client, {
      role: "member", actorKey: owner, ownerKey: owner, branchId: null,
      force: force || !same, isCurrent: current,
    });
    if (!current() || !payload || payload.unavailable) return false;
    // A shared 60-second cache hit must not advance the last check.
    if (previous?.payload !== payload) request.checkedAt = Date.now();
    request.payload = payload;
    state.paymentActivity = payload;
    state.paymentActivityOwner = owner;
    request.pending = false;
    state.paymentActivityLoading = "";
    renderMemberPaymentAlerts();
    return true;
  } catch {
    return false;
  } finally {
    if (memberActivityRead === request && request.pending) {
      if (!owns() || recordsActivityMember !== member) discardMemberPayments819();
      else if (!current()) clearMemberPaymentActivity();
      else {
        request.pending = false;
        request.failed = true;
        state.paymentActivityLoading = "";
        renderMemberPaymentAlerts();
      }
    }
  }
}

for (const event of ["pagehide", "tennisnote:access-invalidated"]) {
  window.addEventListener(event, () => {
    discardMemberPayments819();
  });
}
