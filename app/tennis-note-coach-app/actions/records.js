// 수업 기록·피드백·코멘트를 저장하는 함수들.
//
// 코치가 누른 것을 처리한다. 화면을 읽고 서버를 부르고 상태를 바꾼다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function renderCoachFeedbackProgress(status, entries, selectedEntry) {
  if (!status) return;
  const remaining = entries.filter(({ missing }) => missing);
  const progress = entries.length > 1 ? `${entries.length - remaining.length}/${entries.length}명 작성 · ` : "";
  const focus = selectedEntry === undefined ? remaining[0] : selectedEntry;
  const message = remaining.length
    ? focus?.missing || "다른 회원의 입력을 확인해 주세요."
    : "저장할 수 있어요.";
  status.textContent = progress + message;
}

function updateLessonCompletionUi(id) {
  const lesson = ensureCoachLessonRecord(id);
  const participantRows = $$('[data-modal-participant-row]').filter((row) => row.dataset.modalParticipantRow === id);
  const submit = activeViewField(`[data-complete-lesson-from-modal="${id}"]`);
  const entries = participantRows.map((row) => {
    const comment = row.querySelector("[data-modal-coach-comment]")?.value.trim() || "";
    const curriculumId = coachCurriculumForRow(row, id, "modal");
    const count = row.querySelector("[data-modal-comment-count]");
    if (count) {
      count.textContent = `${comment.length}/5자`;
      count.classList.toggle("is-ready", comment.length >= 5);
    }
    row.classList.toggle("is-ready", comment.length >= 5 && Boolean(curriculumId));
    const name = participantRows.length > 1 ? `${row.dataset.participantName || "회원"} 님의 ` : "";
    const missing = comment.length < 5 ? name + "피드백을 입력해 주세요."
      : !curriculumId ? name + "다음 목표를 골라 주세요." : "";
    return { missing };
  });
  const rowsReady = entries.length > 0 && entries.every(({ missing }) => !missing);
  const activeTab = participantRows[0]?.closest(".lesson-action-panel")
    ?.querySelector('[data-lesson-participant-tab][aria-selected="true"]');
  const selectedIndex = activeTab ? participantRows.findIndex(
    (row) => row.dataset.lessonParticipantPanel === activeTab.dataset.lessonParticipantTab,
  ) : -1;
  const selectedEntry = activeTab ? entries[selectedIndex] || null : undefined;
  renderCoachFeedbackProgress(activeViewField(`[data-lesson-feedback-progress="${id}"]`), entries, selectedEntry);
  const ready = Boolean(lesson && canProcessLesson(lesson) && lessonOutcomeWindowOpen(lesson) && rowsReady);
  if (submit) submit.disabled = !ready;
}

function saveLessonRecord() {
  const selectedId = String($("#recordLessonSelect")?.value || "");
  const lesson = selectedId && selectedId === String(state.writingLessonId || "") ? coachRecordWriterLesson(selectedId) : null;
  if (!lesson) {
    showToast("선택한 수업을 다시 확인해 주세요. 다른 수업에는 저장하지 않습니다.");
    return;
  }
  const nextCurriculumId = $("#recordNextCurriculum")?.value || "";
  const log = {
    id: `coach-record-${Date.now()}`,
    serverLessonId: lesson.serverLessonId || "",
    serverJournalId: "",
    member: lesson.member,
    lesson: `${lesson.day} ${lesson.time} ${lesson.type}`,
    content: $("#recordLessonContent")?.value.trim() || `${lesson.member} ${lesson.type} 수업 진행`,
    selfMemo: $("#recordSelfMemo")?.value.trim() || "회원 운동노트 미작성 · 코치가 수업 후 기록을 먼저 작성했습니다.",
    curriculumId: nextCurriculumId,
    nextCurriculumId,
    coachComment: $("#recordCoachComment")?.value.trim() || "",
    validationMessage: "",
    status: "확인 대기",
  };
  state.lessonLogs.unshift(log);
  state.focusedLogId = log.id;
  state.todayTaskTab = "records";
  window.TennisNoteInputGuard?.markSaved?.("#lessonEditModal");
  closeLessonEditor();
  renderAll();
  setView("todayView");
  requestAnimationFrame(() => {
    document.querySelector(`#todayRecordPanel [data-log-card="${log.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  });
}

function applyCoachCommentDraft(keywordSource, commentSource) {
  const keywordInput = typeof keywordSource === "string" ? activeViewField(keywordSource) : keywordSource;
  const commentInput = typeof commentSource === "string" ? activeViewField(commentSource) : commentSource;
  const generator = window.TennisNoteCommentDraft;
  if (!keywordInput || !commentInput || !generator?.generate) {
    showToast("코멘트 초안 기능을 불러오지 못했습니다.");
    return;
  }
  const scope = keywordInput.closest("[data-modal-participant-row], [data-log-participant-row], [data-log-card], .lesson-action-panel, .view")
    || commentInput.parentElement;
  const curriculumSearch = scope?.querySelector("[data-curriculum-option-search]");
  const curriculumSelect = curriculumSearch?.closest("label")?.querySelector("select");
  const curriculum = exactCoachCurriculum(curriculumSearch?.value || "")
    || exactCoachCurriculum(curriculumSelect?.value || "")
    || coachCurriculumSearchResults(curriculumSearch?.value || keywordInput.value)[0]
    || null;
  const result = generator.generateCoach
    ? generator.generateCoach(keywordInput.value, { curriculum })
    : generator.generate(keywordInput.value, { curriculum });
  if (!result.ok) {
    showToast(result.message);
    keywordInput.focus();
    return;
  }
  const currentComment = String(commentInput.value || "").trim();
  if (currentComment && currentComment !== result.comment
    && currentComment !== commentInput.dataset.generatedCommentDraft) {
    const replaceConfirmed = window.confirm("작성 중인 내용을 새 초안으로 바꿀까요? 현재 문장은 자동으로 저장되지 않습니다.");
    if (!replaceConfirmed) {
      showToast("작성 중인 내용을 유지했습니다.");
      commentInput.focus();
      return;
    }
  }
  commentInput.value = result.comment;
  commentInput.dataset.generatedCommentDraft = result.comment;
  commentInput.dataset.feedbackDraftIncomplete = result.complete === false ? "true" : "false";
  commentInput.dispatchEvent(new Event("input", { bubbles: true }));
  keywordInput.blur();
  showToast("피드백 문장을 만들었습니다.");
}

function updateFeedbackDraft(id) {
  const request = state.feedbackRequests.find((item) => item.id === id);
  if (!request || request.status === "코치 답변 완료") return request;
  const input = activeViewField(`[data-feedback-comment="${id}"]`);
  request.coachFeedback = input?.value.trim() || "";
  request.validationMessage = "";
  return request;
}

function confirmFeedback(id) {
  const request = updateFeedbackDraft(id);
  if (!request || request.status === "코치 답변 완료") return;
  if (!request.coachFeedback) {
    request.validationMessage = "운동노트 코멘트를 입력해야 회원에게 보낼 수 있습니다.";
    renderAll();
    return;
  }
  request.status = "코치 답변 완료";
  request.answeredAt = new Date().toISOString();
  exportPracticeFeedback(request);
  renderAll();
}

function updateLogDraft(id) {
  const log = state.lessonLogs.find((item) => item.id === id);
  if (!log || log.status === "확인 완료") return log;
  const logCard = document.querySelector(`#todayRecordPanel [data-log-card="${id}"]`);
  const participantRows = [...(logCard?.querySelectorAll(`[data-log-participant-row="${id}"]`) || [])];
  if (participantRows.length) {
    const existingByPair = new Map(completionDraftResultsForLog(log).map((result) => [
      `${result.userId || ""}:${result.ticketId || ""}`,
      result,
    ]));
    log.participantResults = participantRows.map((row) => {
      const userId = row.dataset.userId || "";
      const ticketId = row.dataset.ticketId || "";
      const existing = existingByPair.get(`${userId}:${ticketId}`) || {};
      const coachComment = row.querySelector("[data-log-participant-comment]")?.value.trim() || "";
      const nextCurriculumId = coachCurriculumForRow(row, log.id, "log");
      return {
        ...existing,
        userId,
        ticketId,
        name: row.dataset.participantName || existing.name || "회원",
        coachComment,
        nextCurriculumId,
        localCoachCommentDirty: coachComment !== (existing.serverCoachComment || ""),
        localNextCurriculumDirty: nextCurriculumId !== (existing.serverNextCurriculumId || ""),
      };
    });
    const primaryResult = log.participantResults[0] || {};
    log.coachComment = primaryResult.coachComment || "";
    log.nextCurriculumId = primaryResult.nextCurriculumId || "";
    log.validationMessage = "";
    updateLogCompletionUi(log);
    return log;
  }
  const commentInput = activeViewField(`[data-coach-comment="${id}"]`);
  const curriculumSelect = activeViewField(`[data-next-curriculum="${id}"]`);
  log.coachComment = commentInput?.value.trim() || "";
  log.nextCurriculumId = curriculumSelect?.value || log.nextCurriculumId || log.curriculumId;
  log.localCoachCommentDirty = log.coachComment !== (log.serverCoachComment || "");
  log.localNextCurriculumDirty = log.nextCurriculumId !== (log.serverNextCurriculumId || "");
  log.validationMessage = "";
  updateLogCompletionUi(log);
  return log;
}

function updateLogCompletionUi(log) {
  if (!log) return;
  const logCard = document.querySelector(`#todayRecordPanel [data-log-card="${log.id}"]`);
  const participantRows = [...(logCard?.querySelectorAll(`[data-log-participant-row="${log.id}"]`) || [])];
  const submit = activeViewField(`[data-confirm-log="${log.id}"]`);
  const status = logCard?.querySelector("[data-log-feedback-progress]");
  if (participantRows.length) {
    const entries = participantRows.map((row) => {
      const length = String(row.querySelector("[data-log-participant-comment]")?.value || "").trim().length;
      const curriculumId = coachCurriculumForRow(row, log.id, "log");
      const count = row.querySelector("[data-log-participant-comment-count]");
      if (count) {
        count.textContent = `${length}/5자`;
        count.classList.toggle("is-ready", length >= 5);
      }
      const name = participantRows.length > 1 ? `${row.dataset.participantName || "회원"} 님의 ` : "";
      const missing = length < 5 ? name + "피드백을 입력해 주세요."
        : !curriculumId ? name + "다음 목표를 골라 주세요." : "";
      return { missing };
    });
    renderCoachFeedbackProgress(status, entries);
    const ready = entries.every(({ missing }) => !missing);
    if (submit) submit.disabled = log.status === "서버 처리 중" || log.status === "확인 완료" || !ready;
    return;
  }
  const count = activeViewField(`[data-log-comment-count="${log.id}"]`);
  const length = String(log.coachComment || "").trim().length;
  if (count) {
    count.textContent = `${length}/5자`;
    count.classList.toggle("is-ready", length >= 5);
  }
  renderCoachFeedbackProgress(status, [{ missing: length < 5 ? "피드백을 입력해 주세요."
    : !log.nextCurriculumId ? "다음 목표를 골라 주세요." : "" }]);
  if (submit) submit.disabled = log.status === "서버 처리 중" || log.status === "확인 완료" || length < 5 || !log.nextCurriculumId;
}

async function confirmLog(id, options = {}) {
  const log = state.lessonLogs.find(item => item.id === id);
  if (!log) return false;
  if (log.status === "확인 완료") return true;
  return coachWithLessonWrite(log.serverLessonId || id, () => coachConfirmLogOnce(id, options));
}

async function coachConfirmLogOnce(id, options) {
  const log = options.skipDraft
    ? state.lessonLogs.find((item) => item.id === id)
    : updateLogDraft(id);
  if (!log) return false;
  if (log.status === "확인 완료") return true;
  let linkedScheduleV2Lesson = state.liveLessons.find((item) => (
    item.serverLessonId === log.serverLessonId
    && Array.isArray(item.v2Participants)
    && item.v2Participants.length
  ));
  let linkedLesson = linkedScheduleV2Lesson || lessonForRecord(log);
  if (linkedLesson && !lessonOutcomeWindowOpen(linkedLesson)) {
    log.validationMessage = lessonOutcomeGuardMessage();
    renderAll();
    return false;
  }
  let completionClient = null;
  if (log.serverLessonId) {
    completionClient = window.TennisNoteDataClient;
    if (!completionClient?.rpc || !completionClient.getSession?.()?.access_token) {
      log.validationMessage = "서버 로그인 상태를 확인한 뒤 다시 처리해 주세요.";
      renderAll();
      return false;
    }
    if (completionClient.isOnline?.() === false) {
      log.status = "동기화 대기";
      log.validationMessage = "인터넷 연결 후 자동 처리됩니다. 서버 확인 전에는 횟수가 차감되지 않습니다.";
      saveSnapshot();
      renderAll();
      return false;
    }
    log.validationMessage = "최신 수업·회원권 상태를 확인하고 있습니다.";
    renderAll();
    const preflight = await refreshLessonCompletionState({ log });
    if (!preflight.ok) {
      log.status = "확인 대기";
      log.validationMessage = preflight.message;
      saveSnapshot();
      renderAll();
      return false;
    }
    if (preflight.alreadyFinal) {
      saveSnapshot();
      renderAll();
      return true;
    }
    linkedScheduleV2Lesson = preflight.lesson;
    linkedLesson = preflight.lesson || linkedLesson;
  }
  const participantResults = Array.isArray(log.participantResults) && log.participantResults.length
    ? log.participantResults
    : linkedScheduleV2Lesson
      ? linkedScheduleV2Lesson.v2Participants.map((participant) => ({
          userId: participant.userId,
          ticketId: participant.ticketId,
          name: participant.name || log.member,
          ticketName: participant.ticketName || "회원권",
          totalSessions: Number(participant.totalSessions) || 0,
          usedSessions: Number(participant.usedSessions) || 0,
          remainingSessions: Number(participant.remainingSessions) || 0,
          coachComment: log.coachComment,
          nextCurriculumId: log.nextCurriculumId,
        }))
      : [{
          userId: "",
          ticketId: "",
          name: log.member,
          coachComment: log.coachComment,
          nextCurriculumId: log.nextCurriculumId,
        }];
  if ((!Array.isArray(log.participantResults) || !log.participantResults.length) && linkedScheduleV2Lesson) {
    log.participantResults = participantResults;
  }
  const participantResultsHaveAnyPair = participantResults.some((result) => result.userId || result.ticketId);
  const participantResultsHaveExactPairs = participantResults.length > 0
    && participantResults.every((result) => result.userId && result.ticketId);
  const requiresExactParticipantPairs = Boolean(linkedScheduleV2Lesson || participantResultsHaveAnyPair);
  const missingParticipant = participantResults.find((result) => (
    !result.coachComment
    || !result.nextCurriculumId
    || (requiresExactParticipantPairs && (!result.userId || !result.ticketId))
  ));
  if (missingParticipant) {
    log.validationMessage = "코치 코멘트, 다음 커리큘럼과 정확한 회원권 연결을 확인해 주세요.";
    renderAll();
    return false;
  }
  const invalidParticipant = participantResults
    .map((result) => ({
      name: result.name,
      message: coachCommentValidationMessage({
        id: `${log.id}:${result.userId}:${result.ticketId}`,
        member: result.name,
        coachComment: result.coachComment,
      }),
    }))
    .find((result) => result.message);
  if (invalidParticipant) {
    log.validationMessage = `${invalidParticipant.name}: ${invalidParticipant.message}`;
    renderAll();
    return false;
  }
  const nextStep = selectedCurriculum(participantResults[0].nextCurriculumId);
  let serverResult = null;
  if (log.serverLessonId) {
    const client = completionClient;
    log.status = "서버 처리 중";
    renderAll();
    try {
      const scheduleV2Lesson = linkedScheduleV2Lesson || state.liveLessons.find((item) => (
        item.serverLessonId === log.serverLessonId
        && Array.isArray(item.v2Participants)
        && item.v2Participants.length
      ));
      const scheduleV2Participants = scheduleV2Lesson?.v2Participants?.length
        ? scheduleV2Lesson.v2Participants
        : participantResultsHaveExactPairs
          ? participantResults
          : null;
      if (scheduleV2Participants) {
        log.v2OperationKey ||= `schedule-v2-coach:${log.serverLessonId}:${globalThis.crypto?.randomUUID?.() || Date.now()}`;
        const participantCount = scheduleV2Participants.length;
        const draftByTicketAndUser = new Map(participantResults.map((result) => [
          `${result.userId}:${result.ticketId}`,
          result,
        ]));
        const resolvedCurriculumRefs = new Map();
        const serverParticipantResults = await Promise.all(scheduleV2Participants.map(async (participant) => {
          const draft = draftByTicketAndUser.get(`${participant.userId}:${participant.ticketId}`);
          if (!draft) throw new Error("schedule_v2_participant_input_missing");
          const participantNextStep = selectedCurriculum(draft.nextCurriculumId);
          const key = String(participantNextStep?.id || draft.nextCurriculumId || "");
          if (!resolvedCurriculumRefs.has(key)) resolvedCurriculumRefs.set(key, liveCurriculumRefId(participantNextStep));
          const participantCurriculumRefId = await resolvedCurriculumRefs.get(key);
          return {
            userId: participant.userId,
            ticketId: participant.ticketId,
            outcome: "completed",
            deduct: true,
            technique: "",
            strength: "",
            improvement: "",
            nextGoal: participantNextStep?.title || "",
            coachComment: draft.coachComment,
            keywords: [],
            nextCurriculumRefId: participantCurriculumRefId || null,
            memberJournalId: participantCount === 1 ? (log.serverJournalId || null) : null,
          };
        }));
        serverResult = await client.rpc("tn_schedule_v2_process_lesson", {
          target_lesson_id: log.serverLessonId,
          target_participant_results: serverParticipantResults,
          target_finalize: true,
          target_operation_key: log.v2OperationKey,
        });
      } else {
        const curriculumRefId = await liveCurriculumRefId(nextStep);
        serverResult = await client.rpc("tn_complete_lesson_and_deduct", {
          target_lesson_id: log.serverLessonId,
          target_coach_comment: log.coachComment,
          target_next_curriculum_ref_id: curriculumRefId,
          target_member_journal_id: log.serverJournalId || null,
        });
      }
      if (!serverResult || serverResult.ok === false) throw new Error("lesson_result_unconfirmed");
    } catch (error) {
      if (client.isOfflineError?.(error)) {
        log.status = "동기화 대기";
        log.validationMessage = "인터넷 연결 후 자동 처리됩니다. 서버 확인 전에는 횟수가 차감되지 않습니다.";
        saveSnapshot();
        renderAll();
        return false;
      }
      const code = normalizedLessonCompletionErrorCode(error);
      log.status = options.fromOfflineQueue ? "동기화 실패" : "확인 대기";
      log.validationMessage = lessonCompletionErrorMessage(code, options);
      captureLessonCompletionFailure(code, linkedLesson, Boolean(options.fromOfflineQueue));
      saveSnapshot();
      renderAll();
      return false;
    }
  }
  // A replay acknowledgement may describe only the current delta (zero).
  // Reconcile by lesson identity before reporting completion or a balance.
  if (log.serverLessonId && serverResult?.idempotent) {
    const scope = [state.liveProfileId, state.coach?.branchId, currentCoachRoleId()];
    const synced = await syncCoachScheduleV2({ force: true }).catch(() => false);
    if (scope[0] !== state.liveProfileId || scope[1] !== state.coach?.branchId || scope[2] !== currentCoachRoleId()) return false;
    const fresh = synced && state.liveLessons.find(row => row.serverLessonId === log.serverLessonId);
    const current = state.lessonLogs.find(row => row.id === log.id && row.serverLessonId === log.serverLessonId) || log;
    current.serverDeductionIdempotent = true;
    const confirmed = fresh && canProcessLesson(fresh) && fresh.serverStatus === "completed"
      && fresh.v2Participants?.length && fresh.v2Participants.every(row => row.recordStatus === "final");
    if (confirmed) {
      const amounts = fresh.v2Participants.map(row => Number(row.deductedSessions));
      if (amounts.every(units => Number.isFinite(units) && units >= 0)) {
        current.deductedSessions = amounts.reduce((sum, units) => sum + units, 0);
        current.serverDeducted = current.deductedSessions > 0;
      }
    }
    current.status = confirmed ? "확인 완료" : "확인 대기";
    current.validationMessage = confirmed ? "" : "저장 결과 확인 필요 · 다시 처리하기 전에 레슨표를 새로고침하세요.";
    if (current !== log) log.validationMessage = current.validationMessage;
    saveSnapshot();
    renderAll();
    return Boolean(confirmed);
  }
  log.status = "확인 완료";
  log.completedAt = new Date().toISOString();
  log.memberVisibleSummary = participantResults.length > 1
    ? `${participantResults.length}명 다음 커리큘럼 등록 완료`
    : `다음 수업 등록 완료: ${nextStep.id} · ${nextStep.title}`;
  log.curriculumRegistered = true;
  log.serverDeductionIdempotent = Boolean(serverResult?.idempotent);
  const lesson = state.liveLessons.find((item) => (
    log.serverLessonId
      ? item.serverLessonId === log.serverLessonId
      : item.member === log.member
  )) || state.todayLessons.find((item) => (
    log.serverLessonId
      ? item.serverLessonId === log.serverLessonId
      : item.member === log.member
  ));
  const v2ParticipantResults = Array.isArray(serverResult?.participants) ? serverResult.participants : [];
  const v2DeductedSessions = v2ParticipantResults.reduce((total, participant) => total + (Number(participant.deductedSessions) || 0), 0);
  const explicitUnits = serverResult?.deductedSessions;
  const deductedSessions = v2ParticipantResults.length ? v2DeductedSessions
    : explicitUnits != null && Number.isFinite(Number(explicitUnits)) ? Math.max(0, Number(explicitUnits))
    : log.serverLessonId ? null : Math.max(1, Math.ceil(Number(lesson?.durationMinutes || 20) / Number(lesson?.ticketLessonMinutes || lesson?.durationMinutes || 20)));
  log.deductedSessions = deductedSessions;
  log.serverDeducted = Boolean(log.serverLessonId && deductedSessions > 0);
  exportConfirmedLog(log);
  if (lesson && v2ParticipantResults.length) {
    const resultsByUserId = new Map(v2ParticipantResults.map((participant) => [participant.userId, participant]));
    lesson.v2Participants = (lesson.v2Participants || []).map((participant) => ({
      ...participant,
      ...(resultsByUserId.get(participant.userId) || {}),
    }));
    const primaryResult = v2ParticipantResults.find((participant) => participant.ticketId === lesson.ticketId) || v2ParticipantResults[0];
    if (primaryResult?.remainingSessions != null && Number.isFinite(Number(primaryResult.remainingSessions))) {
      lesson.remaining = Number(primaryResult.remainingSessions);
      lesson.usedSessions = Math.max(0, Number(lesson.totalSessions || 0) - lesson.remaining);
    }
    lesson.deductedSessions = Math.max(0, ...v2ParticipantResults.map((participant) => Number(participant.deductedSessions) || 0));
  } else if (lesson && serverResult?.remainingSessions != null && Number.isFinite(Number(serverResult.remainingSessions))) {
    lesson.remaining = Number(serverResult.remainingSessions);
    lesson.usedSessions = Number(serverResult.usedSessions) || lesson.usedSessions || 0;
  } else if (lesson && !log.serverLessonId && lesson.remaining > 0) {
    lesson.remaining = Math.max(0, lesson.remaining - deductedSessions);
  }
  if (lesson) {
    lesson.status = "완료";
    lesson.serverStatus = "completed";
    lesson.task = "기록/차감 완료";
  }
  saveSnapshot();
  renderAll();
  return true;
}

async function refreshLessonCompletionFromUi({ logId = "", lessonId = "" } = {}) {
  const log = state.lessonLogs.find((item) => item.id === logId) || null;
  const result = await refreshLessonCompletionState({ log, lessonId });
  if (log && !result.ok) log.validationMessage = result.message;
  const lesson = lessonId ? ensureCoachLessonRecord(lessonId) : null;
  if (lesson && !result.ok) lesson.validationMessage = result.message;
  saveSnapshot();
  renderAll();
  if (state.editingLessonId) renderLessonEditModal();
  return result;
}

async function reviewMemberSameDayAbsence(requestId, approve, button) {
  if (!requestId || !window.TennisNoteDataClient?.rpc || button?.disabled) return;
  const originalLabel = button?.textContent || "처리";
  if (button) {
    button.disabled = true;
    button.textContent = "처리 중";
  }
  try {
    await window.TennisNoteDataClient.rpc("tn_review_member_same_day_absence", {
      target_request_id: requestId,
      target_approve: approve === true,
      target_note: "",
      target_operation_key: `coach_absence_review:${requestId}:${approve ? "approve" : "reject"}`,
    });
    coachScheduleV2WorkspaceCache = null;
    await syncCoachLessonsFromServer();
    renderAll();
    saveSnapshot();
    showToast(approve ? "회원 불참 신청을 승인했습니다." : "회원 불참 신청을 거절했습니다.");
  } catch (error) {
    const code = String(error?.payload?.message || error?.payload?.code || error?.message || "");
    const messages = {
      same_day_absence_review_forbidden: "이 수업의 담당 코치 또는 관리자만 처리할 수 있습니다.",
      same_day_absence_request_not_actionable: "이미 다른 기기에서 처리된 요청입니다. 최신 상태를 다시 확인해 주세요.",
      same_day_absence_lesson_started: "이미 시작한 수업은 불참 승인으로 처리할 수 없습니다.",
      same_day_absence_ticket_units_unavailable: "회원권 잔여 횟수가 부족합니다. 관리자에게 확인해 주세요.",
    };
    showToast(messages[code] || "불참 요청을 처리하지 못했습니다. 최신 상태를 다시 확인해 주세요.");
  } finally {
    if (button?.isConnected) {
      button.disabled = false;
      button.textContent = originalLabel;
    }
  }
}
