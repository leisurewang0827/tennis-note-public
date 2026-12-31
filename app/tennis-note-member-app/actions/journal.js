// 운동노트와 수업 기록을 저장하는 함수들.
//
// 사용자가 누른 것을 처리한다. 화면을 읽고 서버를 부르고 상태를 바꾼다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

async function savePracticeLog(draft) {
  const memoInput = $("#practiceMemo");
  if (!memoInput.value.trim()) {
    personalJournalStatus("오늘 운동 기록을 입력해 주세요.");
    memoInput.setAttribute("aria-invalid", "true");
    memoInput.setAttribute("aria-describedby", "personalJournalStatus");
    memoInput.focus({ preventScroll: true });
    memoInput.scrollIntoView({ block: "center", behavior: "smooth" });
    return false;
  }
  memoInput.removeAttribute("aria-invalid");
  const existing = state.practiceLogs.find((log) => log.id === (state.personalEditingId || state.personalDraftId));
  const selectedFiles = [...($("#practiceMedia")?.files || [])];
  const recoverySourceId = state.personalRecoverySourceId || "";
  const priorMedia = existing?.mediaItems || [];
  const sameSelection = (item, file) => {
    if (item.uploadSelectionKey && item.uploadSelectionKey === window.TennisNotePersonalJournal.selectionKey(file)) return true;
    const receipt = window.TennisNotePersonalJournal.completedReceipt(file, existing?.serverJournalId);
    return Boolean(receipt && item.serverMediaId === receipt.mediaId && item.storagePath === receipt.storagePath);
  };
  const mediaItems = selectedFiles.map((file) => {
    const prior = priorMedia.find((item) => sameSelection(item, file));
    return prior || mediaItemsFromInput({ files: [file] })[0];
  });
  const combinedMedia = [...priorMedia.filter((item) => !selectedFiles.some((file) => sameSelection(item, file))), ...mediaItems];
  const requestFeedback = $("#requestCoachFeedback")?.checked;
  const journalDate = $("#journalDate")?.value || localDateKey();
  const log = {
    ...(existing || {}),
    id: existing?.id || state.personalDraftId || window.TennisNotePersonalJournal.key(),
    date: new Date(`${journalDate}T00:00:00`).toLocaleDateString("ko-KR"),
    journalDate,
    type: $("#practiceType").value,
    memo: $("#practiceMemo").value.trim(),
    next: $("#practiceNext").value.trim(),
    mediaNames: combinedMedia.map((item) => item.name),
    mediaItems: combinedMedia,
    feedbackQuestion: $("#feedbackQuestion")?.value.trim() || "",
    feedbackStatus: requestFeedback ? "코치 피드백 요청" : "개인 기록",
    coachFeedback: "",
    submittedAt: existing?.submittedAt || new Date().toISOString(),
  };
  state.personalDraftId = log.id;
  const hasLiveSession = Boolean(state.member?.profileId && window.TennisNoteDataClient?.getSession?.()?.access_token);
  if (!hasLiveSession && state.dataMode === "live") {
    personalJournalStatus("로그인이 필요합니다. 입력 내용은 유지됩니다.");
    return false;
  }
  if (hasLiveSession) {
    if (existing?.personalOwnerId && existing.personalOwnerId !== state.member.profileId) {
      personalJournalStatus("다른 계정의 기록은 변경할 수 없습니다."); return false;
    }
    log.personalOwnerId = state.member.profileId;
    log.personalClientKey ||= log.id;
    const checkpoint = (pendingLog) => {
      if (!draft.sameOwner()) return;
      const index = state.practiceLogs.findIndex((item) => item.id === pendingLog.id);
      if (index < 0) state.practiceLogs.unshift(pendingLog);
      else state.practiceLogs[index] = pendingLog;
      if (draft.sameSheet()) state.personalEditingId = pendingLog.id;
      saveSnapshot();
    };
    try {
      await window.TennisNotePersonalJournal.save(log, selectedFiles, checkpoint);
      if (!draft.sameOwner()) return false;
      if (recoverySourceId) {
        state.practiceLogs = state.practiceLogs.filter((item) => item.id !== recoverySourceId);
      }
      const refreshed = await syncPersonalJournalFromServer();
      if (!draft.sameOwner()) return false;
      if (!refreshed) {
        showToast("기록과 첨부는 서버에 저장됐습니다. 목록 확인이 지연되어 다시 열 때 확인합니다.");
      }
    } catch (error) {
      if (draft.sameSheet()) personalJournalStatus(window.TennisNotePersonalJournal.errorMessage(error));
      return false;
    }
  } else {
    const index = state.practiceLogs.findIndex((item) => item.id === log.id);
    if (index < 0) state.practiceLogs.unshift(log); else state.practiceLogs[index] = log;
    if (requestFeedback) pushPracticeFeedbackToShared(log);
  }
  // If the user continued typing, keep the editing key so a retry updates this entry.
  if (!draft.unchanged()) return true;
  state.selectedJournalDate = journalDate;
  state.activeJournalMonth = journalDate.slice(0, 7);
  state.personalEditingId = null;
  state.personalDraftId = null;
  state.personalRecoverySourceId = null;
  if ($("#practiceMedia")) $("#practiceMedia").value = "";
  personalJournalStatus();
  renderJournalCalendar();
  saveSnapshot();
  return true;
}

let recordsJournalSaving = false;
async function saveJournal() {
  if (recordsJournalSaving || $("#journalComposerSheet")?.hidden) return;
  const sheet = $("#journalComposerSheet");
  if (!sheet || sheet.dataset.tnSheetState === "closing") return;
  const member = state.member;
  const profileId = member?.profileId;
  const branch = member?.branchId;
  const mode = state.dataMode;
  const sameOwner = () => state.dataMode === mode && state.member === member
    && member?.profileId === profileId && member?.branchId === branch;
  let reopened = false;
  let changed = false;
  const invalidate = () => { reopened = true; };
  const edit = () => { changed = true; };
  const sameSheet = () => sameOwner() && !reopened && !sheet.hidden && sheet.dataset.tnSheetState !== "closing";
  const unchanged = () => sameSheet() && !changed;
  const lifecycle = ["tennisnote:sheet-closed", "tennisnote:sheet-opened"];
  const edits = ["input", "change"];
  lifecycle.forEach(type => sheet.addEventListener(type, invalidate));
  edits.forEach(type => sheet.addEventListener(type, edit, true));
  recordsJournalSaving = true;
  try { return await saveRecordsJournalOnce({ sameOwner, sameSheet, unchanged }); }
  finally {
    lifecycle.forEach(type => sheet.removeEventListener(type, invalidate));
    edits.forEach(type => sheet.removeEventListener(type, edit, true));
    recordsJournalSaving = false;
  }
}

async function saveRecordsJournalOnce(draft) {
  const button = $("#saveJournal");
  if (button?.disabled || button?.dataset.personalSaving === "true") return;
  if (button) {
    button.disabled = true;
    button.textContent = "서버에 저장 중";
  }
  if (($("#journalMode")?.value || "lesson") === "lesson") {
    let saved = false;
    try {
      saved = await submitLessonLog(draft);
    } finally {
      if (button) button.disabled = false;
      renderJournalMode();
    }
    if (saved && draft.unchanged()) {
      window.TennisNoteInputGuard?.markSaved?.("#journalComposerSheet");
      closeAppSheet("journalComposerSheet");
    }
    return;
  }
  let saved = false;
  if (button) button.dataset.personalSaving = "true";
  try { saved = await savePracticeLog(draft); }
  finally {
    if (button) { button.disabled = false; delete button.dataset.personalSaving; }
    renderJournalMode();
  }
  if (saved && draft.unchanged()) {
    window.TennisNoteInputGuard?.markSaved?.("#journalComposerSheet");
    closeAppSheet("journalComposerSheet");
  }
}

async function submitLessonLog(draft) {
  const lesson = memberScheduleLessons().find((item) => item.id === $("#logLesson").value);
  if (!lesson) return false;

  const curriculum = curriculumSteps[state.lessonLogs.length % curriculumSteps.length];
  const mediaInput = $("#lessonMedia");
  const files = [...(mediaInput?.files || [])];
  const mediaItems = mediaItemsFromInput(mediaInput);
  const mediaNames = mediaItems.map((file) => file.name);
  const journalDate = $("#journalDate")?.value || localDateKey();
  const hasLiveSession = Boolean(state.member?.profileId && window.TennisNoteDataClient?.getSession?.()?.access_token);
  const log = {
    id: `member-log-${Date.now()}`,
    lessonId: lesson.id,
    lessonLabel: `${lesson.day} ${lesson.time} · ${lesson.coach}`,
    round: lessonRound(),
    journalDate,
    content: $("#todayLessonContent").value.trim() || "수업 내용 미입력",
    selfMemo: $("#selfWorkoutMemo").value.trim() || "자기 운동 일지 미입력",
    mediaNames,
    mediaItems,
    status: hasLiveSession ? "uploading" : "coach_pending",
    curriculum,
    nextCurriculumId: curriculum.id,
    coachComment: "",
    memberVisibleSummary: "",
    ticketDeducted: false,
    submittedAt: new Date().toISOString(),
  };
  state.lessonLogs.unshift(log);
  state.selectedJournalDate = journalDate;
  state.activeJournalMonth = journalDate.slice(0, 7);
  renderAll();

  if (hasLiveSession) {
    try {
      await persistLessonJournalToServer(log, files);
      if (!draft.sameOwner()) return false;
      log.status = "coach_pending";
      state.ticketHistory.unshift({ text: `${dayName(lesson.day)} ${lessonRound()}회차 운동일지 · 서버 저장 완료`, tone: "done" });
    } catch {
      if (!draft.sameOwner()) return false;
      log.status = "server_error";
      state.ticketHistory.unshift({ text: "운동일지 서버 저장 실패 · 네트워크와 저장공간을 확인해 주세요.", tone: "alert" });
      renderAll();
      return false;
    }
  }

  pushLessonLogToShared(log);
  state.ticketHistory.unshift({ text: `${dayName(lesson.day)} ${lessonRound()}회차 수업기록 제출 · 코멘트/커리큘럼 작성 대기`, tone: "wait" });
  if (mediaInput && draft.unchanged()) mediaInput.value = "";
  renderAll();
  return true;
}

function prepareJournalWriteDate(dateValue) {
  openJournalComposer(dateValue);
}

function editPersonalJournal(id) {
  const log = state.practiceLogs.find((item) => item.id === id);
  if (!log || !log.personalOwnerVerified || log.personalOwnerId !== state.member?.profileId) {
    showToast("서버에서 확인된 본인의 개인운동만 수정할 수 있습니다."); return;
  }
  closeJournalDetail();
  state.personalRecoverySourceId = null;
  state.personalEditingId = log.id;
  $("#journalMode").value = "practice";
  $("#practiceType").value = log.type;
  $("#practiceMemo").value = log.memo;
  $("#practiceNext").value = log.next;
  $("#feedbackQuestion").value = log.feedbackQuestion || "";
  $("#requestCoachFeedback").checked = false;
  $("#practiceMedia").value = "";
  openJournalComposer(log.journalDate, { edit: true });
}

function recoverLocalPersonalJournal(id) {
  const log = state.practiceLogs.find((item) => item.id === id);
  const api = window.TennisNotePersonalJournal;
  const hasLiveSession = Boolean(state.member?.profileId && window.TennisNoteDataClient?.getSession?.()?.access_token);
  if (!log || log.serverJournalId || !api || !hasLiveSession) {
    showToast("로그인 후 이 기기의 기록을 복구할 수 있습니다.");
    return;
  }
  closeJournalDetail();
  state.personalEditingId = null;
  state.personalDraftId = api.key();
  state.personalRecoverySourceId = log.id;
  $("#journalMode").value = "practice";
  $("#practiceType").value = log.type || "기타";
  $("#practiceMemo").value = log.memo || "";
  $("#practiceNext").value = log.next || "";
  $("#feedbackQuestion").value = log.feedbackQuestion || "";
  $("#requestCoachFeedback").checked = false;
  $("#practiceMedia").value = "";
  openJournalComposer(log.journalDate || log.date || localDateKey(), { edit: true, recovery: true });
  personalJournalStatus("기존 글과 날짜를 불러왔습니다. 사진·영상만 다시 선택한 뒤 저장해 주세요.");
}

async function deletePersonalJournal(id, button) {
  const log = state.practiceLogs.find((item) => item.id === id);
  if (!log || !log.personalOwnerVerified || log.personalOwnerId !== state.member?.profileId || button?.disabled) return;
  if (!window.confirm("이 개인운동과 첨부만 삭제합니다. 수업 결과·회차·코치 피드백은 바뀌지 않습니다.")) return;
  if (button) button.disabled = true;
  try {
    const removed = await window.TennisNotePersonalJournal.remove(log);
    await syncPersonalJournalFromServer();
    closeJournalDetail();
    renderJournalCalendar();
    if (removed.cleanupPending) showToast("기록은 삭제됐습니다. 첨부 정리는 연결 복구 후 다시 확인합니다.");
  } catch (error) { showToast(window.TennisNotePersonalJournal.errorMessage(error)); }
  finally { if (button) button.disabled = false; }
}
