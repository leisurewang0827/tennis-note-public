// 시간표 화면을 그리는 함수들.
//
// 전역과 DOM 을 참조한다. app.js 보다 먼저 로드되지만 호출은 그 뒤에
// 일어나므로 이름은 호출 시점에 해석된다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function coachPairCanShareCurriculum(results) {
  return results.length === 2 && new Set(results.map(r=>String(r.userId || ""))).size === 2
    && results.every(r=>r.userId && r.ticketId && !r.sameDayAbsence?.status);
}

function coachSharedCurriculumValue(results) {
  return results[0] && results[0] === results[1] ? results[0] : "";
}

function coachSharedCurriculumMarkup(id, value, context) {
  return `<label class="lesson-required-field wide">
    <span>공통 다음 커리큘럼</span>
    <input data-curriculum-option-search type="search" aria-label="공통 다음 커리큘럼 검색" placeholder="동작·목표·코드 검색" />
    <div class="tn-curriculum-suggestions" data-curriculum-option-suggestions role="listbox" hidden></div>
    <select data-coach-common-curriculum="${escapeHtml(context)}" data-coach-common-lesson="${escapeHtml(id)}" aria-label="공통 다음 커리큘럼 선택">
      <option value="">검색·선택</option>${curriculumOptions(value)}
    </select></label>`;
}

function coachCurriculumForRow(row, id, context) {
  const selector = context === "log" ? "[data-log-participant-curriculum]" : "[data-modal-next-curriculum]";
  const own = row.querySelector(selector);
  if (own) return own.value || "";
  const parent = row.closest(context === "log" ? "[data-log-card]" : "[data-lesson-tab-panel=feedback]");
  const field = parent?.querySelector(`[data-coach-common-curriculum="${context}"]`);
  return field?.dataset.coachCommonLesson === String(id) ? field.value : "";
}

function renderScheduleEditPanel() {
  const lesson = ensureCoachLessonRecord(state.editingLessonId);
  if (!lesson) {
    return `<section class="schedule-edit-panel is-empty"><strong>레슨 카드를 누르면 오늘 레슨을 바로 수정할 수 있습니다.</strong></section>`;
  }
  const canProcess = canProcessLesson(lesson);
  const canFinalize = canProcess && lessonOutcomeWindowOpen(lesson);
  const canReschedule = canRescheduleLesson(lesson);
  const finalized = lessonChartFinalized(lesson);
  const processingState = coachLessonCardState(lesson);
  const needsStateRefresh = processingState.id === "confirmation_needed";
  const completionParticipants = completionParticipantsForLesson(lesson);
  const shareCurriculum = canProcess && !finalized && coachPairCanShareCurriculum(completionParticipants)
    && completionParticipants.every(p => !p.sameDayAbsence?.status);
  const sharedValue = shareCurriculum ? coachSharedCurriculumValue(completionParticipants.map((p,i)=>lessonChartParticipantDefaults(lesson,p,i).nextCurriculumId)) : "";
  const participantTabs = completionParticipants.length > 1
    ? `<div class="lesson-chart-member-tabs" role="tablist" aria-label="그룹 회원 선택">${completionParticipants.map((participant, index) => `<button type="button" role="tab" class="${index === 0 ? "is-active" : ""}" aria-selected="${index === 0}" data-lesson-participant-tab="${escapeHtml(lessonChartParticipantKey(participant, index))}">${escapeHtml(participant.name || `회원 ${index + 1}`)}${!finalized && participant.remainingSessions != null ? ` · 잔여 ${coachParticipantRemaining(participant, lesson)}회` : ""}</button>`).join("")}</div>`
    : "";
  const participantCompletionFields = completionParticipants.map((participant, index) => {
    const key = lessonChartParticipantKey(participant, index);
    const defaults = lessonChartParticipantDefaults(lesson, participant, index);
    const total = Number(participant.totalSessions) || Number(lesson.totalSessions) || 0;
    const used = Number(participant.usedSessions) || Math.max(0, total - (coachParticipantRemaining(participant, lesson)));
    const remaining = coachParticipantRemaining(participant, lesson);
    const finalComment = participant.coachComment || participant.coach_comment || "";
    const finalCurriculumId = participant.nextCurriculumId || participant.nextCurriculumSkillLabel || participant.next_curriculum_skill_label || "";
    const finalCurriculumTitle = participant.nextCurriculumTitle || participant.next_curriculum_title || (finalCurriculumId ? exactCoachCurriculum(finalCurriculumId)?.title || "교재 확인 필요" : "");
    const sameDayAbsence = participant.sameDayAbsence || null;
    if (sameDayAbsence?.status === "pending_approval") {
      return `
        <section class="lesson-participant-completion-card lesson-chart-participant is-same-day-absence" data-lesson-participant-panel="${escapeHtml(key)}" ${index === 0 ? "" : "hidden"}>
          ${completionParticipants.length > 1 ? `<strong class="lesson-chart-participant-name">${escapeHtml(participant.name || "회원")}</strong>` : ""}
          <div class="lesson-chart-result-line"><b>불참 승인 대기</b><span>승인 전 수업·횟수 유지</span></div>
          <p class="lesson-chart-readonly">${escapeHtml(sameDayAbsence.reason || "사유 없음")}</p>
          <div class="actions lesson-same-day-absence-actions">
            <button class="small-button" type="button" data-review-same-day-absence="${escapeHtml(sameDayAbsence.id)}" data-approve="false">거절</button>
            <button class="approve-button" type="button" data-review-same-day-absence="${escapeHtml(sameDayAbsence.id)}" data-approve="true">불참 승인</button>
          </div>
        </section>`;
    }
    if (sameDayAbsence?.status === "announced") {
      const absenceDeducted = Math.max(0, Number(sameDayAbsence.deductedSessions) || 0);
      return `
        <section class="lesson-participant-completion-card lesson-chart-participant is-final is-same-day-absence" data-lesson-participant-panel="${escapeHtml(key)}" ${index === 0 ? "" : "hidden"}>
          ${completionParticipants.length > 1 ? `<strong class="lesson-chart-participant-name">${escapeHtml(participant.name || "회원")}</strong>` : ""}
          <div class="lesson-chart-result-line"><b>불참 예정</b><span>${absenceDeducted ? `${absenceDeducted}회 차감` : "차감 없음"}</span></div>
          <p class="lesson-chart-readonly">회원이 앱에서 당일 불참을 알렸습니다. 피드백 작성 대상에서 제외됩니다.</p>
        </section>`;
    }
    if (finalized) {
      const outcome = String(participant.outcome || (lesson.serverLessonId ? "" : "completed")).toLowerCase();
      const outcomeLabel = outcome === "no_show" ? "노쇼" : outcome === "absence" ? "불참"
        : outcome === "completed" ? "완료" : "출결 확인 필요";
      const debitLabel = coachCardDebitLabel([participant]);
      const feedbackEditing = outcome === "completed" && lesson.feedbackRevisionKey === key;
      return `
        <section class="lesson-participant-completion-card lesson-chart-participant is-final ${feedbackEditing ? "is-feedback-editing" : ""}" data-lesson-participant-panel="${escapeHtml(key)}" data-feedback-revision-row="${escapeHtml(key)}" data-user-id="${escapeHtml(participant.userId)}" data-record-updated-at="${escapeHtml(participant.updatedAt || "")}" ${index === 0 ? "" : "hidden"}>
          ${completionParticipants.length > 1 ? `<strong class="lesson-chart-participant-name">${escapeHtml(participant.name || "회원")}</strong>` : ""}
          <div class="lesson-chart-result-line"><b>${escapeHtml(outcomeLabel)}</b><span>${completionParticipants.length > 1 ? `잔여 ${remaining}회` : `${escapeHtml(debitLabel)} · 잔여 ${remaining}회`}</span></div>
          ${outcome === "completed" && feedbackEditing ? `
            <label class="lesson-required-field">
              <span>코치 피드백 <small>횟수는 변경되지 않음</small></span>
              <textarea data-feedback-revision-comment rows="5" maxlength="500">${escapeHtml(finalComment)}</textarea>
              <small class="lesson-comment-count">5자 이상</small>
            </label>
            <label class="lesson-required-field">
              <span>다음 목표 <small>필수</small></span>
              <input data-curriculum-option-search type="search" value="${escapeHtml(finalCurriculumId && finalCurriculumTitle ? `${finalCurriculumId} · ${finalCurriculumTitle}` : "")}" placeholder="동작·증상·목표·코드 검색" aria-label="${escapeHtml(participant.name || "회원")} 다음 목표 검색" />
              <div class="tn-curriculum-suggestions" data-curriculum-option-suggestions role="listbox" hidden></div>
              <select data-feedback-revision-curriculum>
                <option value="">검색·선택</option>
                ${curriculumOptions(finalCurriculumId)}
              </select>
            </label>
            <div class="actions lesson-feedback-revision-actions"><button class="approve-button" type="button" data-save-final-feedback="${escapeHtml(lesson.id)}">피드백 저장</button><button class="small-button" type="button" data-cancel-final-feedback="${escapeHtml(lesson.id)}">취소</button></div>
          ` : outcome === "completed" ? `<div class="lesson-chart-readonly"><span>코치 피드백</span><p>${escapeHtml(finalComment || "등록된 피드백이 없습니다.")}</p></div><div class="lesson-chart-readonly"><span>다음 목표</span><strong>${escapeHtml(finalCurriculumTitle || "선택 안 됨")}</strong>${finalCurriculumId ? `<small>${escapeHtml(finalCurriculumId)}</small>` : ""}</div><button class="small-button" type="button" data-edit-final-feedback="${escapeHtml(key)}">피드백 수정</button>` : ""}
          <button class="small-button lesson-chart-history-toggle" type="button" data-toggle-lesson-history="${escapeHtml(key)}">지난 기록 보기</button>
          <div class="lesson-chart-history" data-lesson-history-panel="${escapeHtml(key)}" hidden>${participant.userId ? coachMemberChartPanelMarkup(participant.userId, participant.name || "회원", 5) : '<p class="member-chart-state">연결된 회원 기록이 없습니다.</p>'}</div>
        </section>`;
    }
    return `
      <section class="lesson-participant-completion-card lesson-chart-participant" data-modal-participant-row="${escapeHtml(lesson.id)}" data-lesson-participant-panel="${escapeHtml(key)}" data-user-id="${escapeHtml(participant.userId)}" data-ticket-id="${escapeHtml(participant.ticketId)}" data-participant-name="${escapeHtml(participant.name || "회원")}" data-ticket-name="${escapeHtml(participant.ticketName || lesson.ticket || "회원권")}" data-total-sessions="${total}" data-used-sessions="${used}" data-remaining-sessions="${remaining}" ${index === 0 ? "" : "hidden"}>
        ${completionParticipants.length > 1 ? `<strong class="lesson-chart-participant-name">${escapeHtml(participant.name || "회원")}</strong>` : ""}
        <div class="lesson-chart-goal"><span>오늘 목표</span><strong>${escapeHtml(defaults.todayGoal)}</strong></div>
        <button class="small-button lesson-chart-history-toggle" type="button" data-toggle-lesson-history="${escapeHtml(key)}">지난 기록 보기</button>
        <div class="lesson-chart-history" data-lesson-history-panel="${escapeHtml(key)}" hidden>${participant.userId ? coachMemberChartPanelMarkup(participant.userId, participant.name || "회원", 5, defaults.todayGoal === "선택 안 됨" ? "" : defaults.todayGoal) : '<p class="member-chart-state">연결된 회원 기록이 없습니다.</p>'}</div>
        <label class="lesson-required-field">
          <span>메모 <small>${canFinalize ? "완료 시 회원에게 공개" : "코치만 보는 임시 메모"}</small></span>
          <textarea data-modal-coach-comment="${escapeHtml(lesson.id)}" rows="5" placeholder="수업 내용이나 피드백을 입력하세요" ${canProcess ? "" : "disabled"}>${escapeHtml(defaults.comment)}</textarea>
          <details class="lesson-ai-draft">
            <summary>초안 도우미</summary>
            <div class="tn-comment-draft-tools">
              <input data-modal-comment-keywords="${escapeHtml(lesson.id)}" type="text" maxlength="240" placeholder="예: 포핸드 스윙 안정됨, 타점 조금 늦음" ${canProcess ? "" : "disabled"} />
              <button type="button" data-generate-modal-comment="${escapeHtml(lesson.id)}" ${canProcess ? "" : "disabled"}>문장 만들기</button>
            </div>
          </details>
          <small class="lesson-comment-count" data-modal-comment-count="${escapeHtml(lesson.id)}">0/5자</small>
        </label>
        ${shareCurriculum ? "" : `<label class="lesson-required-field">
          <span>다음 목표 <small>${canFinalize ? "필수" : "미리 선택 가능"}</small></span>
          <input data-curriculum-option-search type="search" placeholder="동작·증상·목표·코드 검색" aria-label="${escapeHtml(participant.name || "회원")} 다음 목표 검색" ${canProcess ? "" : "disabled"} />
          <div class="tn-curriculum-suggestions" data-curriculum-option-suggestions role="listbox" hidden></div>
          <select data-modal-next-curriculum="${escapeHtml(lesson.id)}" ${canProcess ? "" : "disabled"}>
            <option value="">검색·선택</option>
            ${curriculumOptions(defaults.nextCurriculumId)}
          </select>
        </label>`}
      </section>`;
  }).join("");
  const scheduleEditDraft = lesson.scheduleEditDraft || {};
  const selectedEditDate = coachScheduleEditDate(lesson);
  const selectedEditTime = scheduleEditDraft.time || lesson.time;
  const schedulePolicy = loadCoachSchedulePolicy();
  const latestStartMinutes = Math.max(
    minutesFromTime(schedulePolicy.openStart),
    minutesFromTime(schedulePolicy.openEnd) - lessonDuration(lesson),
  );
  const latestStart = `${String(Math.floor(latestStartMinutes / 60)).padStart(2, "0")}:${String(latestStartMinutes % 60).padStart(2, "0")}`;
  const availableTimes = makeCoachTimeRange(schedulePolicy.openStart, latestStart);
  if (!availableTimes.includes(selectedEditTime)) availableTimes.push(selectedEditTime);
  availableTimes.sort((left, right) => minutesFromTime(left) - minutesFromTime(right));
  const timeOptions = availableTimes
    .map((time) => `<option value="${time}" ${selectedEditTime === time ? "selected" : ""}>${time}</option>`)
    .join("");
  const selectedLessonAction = String(lesson.selectedSecondaryAction || "");
  const activeLessonTab = lesson.detailTab === "processing" ? "processing" : "feedback";
  const feedbackPrimaryAction = !finalized && canProcess && canFinalize
    ? `<button class="approve-button" type="button" data-complete-lesson-from-modal="${lesson.id}" disabled>저장하고 완료</button>`
    : "";
  return `
    <section class="schedule-edit-panel lesson-action-panel">
      <header class="wide lesson-detail-sheet-header" data-tn-feedback-exit-contract="lesson-editor-v1">
        <strong id="lessonDetailSheetTitle">수업 상세</strong>
        <button class="lesson-detail-sheet-close" type="button" data-close-lesson-modal aria-label="수업 상세 닫기"><span aria-hidden="true">×</span></button>
      </header>
      <div class="wide lesson-detail-scroll-region">
      <div class="wide lesson-modal-head">
        <div>
          <strong>${lesson.member}</strong>
          <span>${lesson.day} ${lesson.time} · ${lessonDuration(lesson)}분${completionParticipants.length === 1 ? ` · 잔여 ${coachParticipantRemaining(completionParticipants[0], lesson)}회` : ""}</span>
        </div>
        <b class="${processingState.id === "confirmation_needed" ? "read-only" : finalized || canFinalize ? "can-process" : "read-only"}">${canProcess ? escapeHtml(processingState.label) : "보기 전용"}</b>
      </div>
      <div class="lesson-detail-tabs wide" role="tablist" aria-label="수업 상세">
        ${[["feedback", "피드백"], ["processing", "수업처리"]].map(([tab, label]) => `<button type="button" role="tab" aria-selected="${activeLessonTab === tab}" data-lesson-detail-tab="${tab}" data-lesson-id="${escapeHtml(lesson.id)}" ${lesson.attendanceInFlight || lesson.completionSubmitting || lesson.scheduleEditInFlight ? "disabled" : ""}>${label}</button>`).join("")}
      </div>
      <fieldset class="lesson-detail-tab-panel wide" data-lesson-tab-panel="feedback" ${activeLessonTab === "feedback" ? "" : "hidden disabled"}>
      ${canFinalize && !finalized && completionParticipants.length === 1 ? `<p class="lesson-chart-deduction-preview wide">완료 시 잔여 ${coachParticipantRemaining(completionParticipants[0], lesson)}회 → ${Math.max(0, (coachParticipantRemaining(completionParticipants[0], lesson)) - 1)}회</p>` : ""}
      ${lessonGroupDeductionSummary(lesson, completionParticipants) ? `<p class="lesson-chart-deduction-preview wide">${escapeHtml(lessonGroupDeductionSummary(lesson, completionParticipants))}</p>` : ""}
      ${shareCurriculum ? coachSharedCurriculumMarkup(lesson.id, sharedValue, "modal") : ""}
      ${participantTabs}
      <div class="lesson-participant-completion-list wide">${participantCompletionFields}</div>
      </fieldset>
      ${coachPastReviewHint(lesson) ? `<p class="permission-note wide" role="status"><strong>${escapeHtml(coachPastReviewHint(lesson))}</strong> · 출석부와 기존 사용 횟수를 대조해 주세요.</p>` : ""}
      ${lesson.scheduleChange ? `<p class="permission-note wide">${escapeHtml([lesson.scheduleChange.label, lesson.scheduleChange.previous ? `${lesson.scheduleChange.previous} → ${lesson.lessonDate} ${lesson.time}` : ""].filter(Boolean).join(" · "))}</p>` : ""}
      ${lesson.validationMessage || needsStateRefresh ? `<div class="wide"><p class="validation-text">${escapeHtml(lesson.validationMessage || "피드백 기록과 회원권 차감 결과가 일치하지 않습니다.")}</p><button class="small-button" type="button" data-refresh-lesson-completion="${escapeHtml(lesson.id)}">최신 상태 다시 확인</button></div>` : ""}
      <fieldset class="lesson-detail-tab-panel wide" data-lesson-tab-panel="processing" ${activeLessonTab === "processing" ? "" : "hidden disabled"}>
      ${!finalized && (canReschedule || coachCarryEligible(lesson) || (canProcess && lesson.serverLessonId))
        ? `<section class="lesson-secondary-panel lesson-other-actions wide">
            ${selectedLessonAction ? "" : `<div class="lesson-action-choice-list" role="list" aria-label="수업 처리 선택">
              ${canReschedule ? `<button class="small-button" type="button" data-select-lesson-action="schedule" data-lesson-id="${escapeHtml(lesson.id)}">일정 변경</button>` : ""}
              ${coachCarryEligible(lesson) ? `<button type="button" class="small-button" style="min-height:44px" data-coach-carry759="${escapeHtml(lesson.id)}">코치 취소 · 수업 이월</button><small class="wide" data-carry-notice role="status">마지막 수업 다음 주부터 같은 요일·시간의 첫 빈자리를 확인합니다. 회원권은 취소한 주마다 한 번, 7일 연장합니다.</small>` : ""}
              ${canProcess && lesson.serverLessonId ? `<button class="small-button" type="button" data-select-lesson-action="attendance" data-lesson-id="${escapeHtml(lesson.id)}">불참·노쇼</button>` : ""}
            </div>`}
            ${selectedLessonAction === "schedule" && canReschedule ? `
            <div class="lesson-edit-mini" data-lesson-action-form="schedule">
              <strong>일정 변경</strong>
              <p class="permission-note">현재 수업 ${escapeHtml(lesson.lessonDate || coachWeekDateForDay(lesson.day))} ${escapeHtml(lesson.time)}</p>
              <div class="lesson-edit-grid">
                <label>
                  <span>변경할 날짜</span>
                  <input id="editLessonDate" type="date" min="${escapeHtml(localDateKey())}" value="${escapeHtml(selectedEditDate)}" required />
                </label>
                <label>
                  <span>시간</span>
                  <select id="editLessonTime">${timeOptions}</select>
                </label>
                <label class="wide">
                  <span>변경 사유</span>
                  <input id="editLessonReason" type="text" maxlength="200" value="${escapeHtml(scheduleEditDraft.reason || "")}" placeholder="회원에게 안내할 변경 사유" />
                </label>
              </div>
              <p class="permission-note">근무시간 안의 브레이크 시간은 코치가 직접 변경할 수 있습니다. 회원 직접 신청은 계속 제한됩니다.</p>
              ${lesson.scheduleEditReview ? `<p class="permission-note" role="status">변경할 수업 ${escapeHtml(lesson.scheduleEditReview.date)} ${escapeHtml(lesson.scheduleEditReview.time)}</p>` : ""}
              <p class="permission-note" data-lesson-action-result>선택한 날짜와 시간의 가능 여부는 저장할 때 확인합니다.</p>
              <div class="actions"><button class="small-button" type="button" data-back-lesson-actions="${escapeHtml(lesson.id)}" ${lesson.scheduleEditInFlight ? "disabled" : ""}>돌아가기</button><button class="approve-button" type="button" data-save-schedule-edit="${escapeHtml(lesson.id)}" ${lesson.scheduleEditInFlight ? "disabled" : ""}>${lesson.scheduleEditInFlight ? "변경 중" : lesson.scheduleEditReview ? "일정 변경 저장" : "변경 내용 확인"}</button></div>
            </div>
            ` : ""}
            ${selectedLessonAction === "attendance" && canProcess && lesson.serverLessonId ? coachAttendanceChoiceMarkup(lesson) : ""}
          </section>`
        : '<p class="permission-note">완료된 수업의 출결 정정은 기존 관리자 경로에서 확인해 주세요. 피드백 수정은 횟수를 다시 차감하지 않습니다.</p>'}
      </fieldset>
      ${canProcess
        ? canFinalize ? "" : `<p class="permission-note wide">${lessonOutcomeGuardMessage()}</p>`
        : `<p class="permission-note wide">${lessonPermissionText(lesson)}</p>`}
      </div>
      <div class="actions lesson-completion-actions wide${activeLessonTab === "feedback" && feedbackPrimaryAction ? "" : " is-close-only"}" data-tn-feedback-footer-contract="v1-0-428-pair">
        <button class="small-button lesson-completion-close" type="button" data-cancel-schedule-edit>닫기</button>
        ${activeLessonTab === "feedback" && feedbackPrimaryAction && canFinalize
          ? `<p class="lesson-feedback-progress" data-lesson-feedback-progress="${escapeHtml(lesson.id)}" role="status"></p>` : ""}
        ${activeLessonTab === "feedback" ? feedbackPrimaryAction : ""}
      </div>
    </section>`;
}

function renderCoachScheduleOperationNotice(day) {
  const operation = coachScheduleOperationDay(day);
  if (!operation) return "";
  const mode = String(operation.mode || "");
  const label = operation.label || "운영 안내";
  const detail = mode === "closed"
    ? "수업 등록은 관리자만 가능합니다."
    : mode === "shortened"
      ? `${operation.startTime || "-"}~${operation.endTime || "-"}만 운영합니다.`
      : "공휴일에도 정상 운영합니다.";
  const title = mode === "closed" ? "휴무" : mode === "shortened" ? "단축 운영" : "정상 운영";
  return `<p class="coach-operation-notice is-${escapeHtml(mode || "normal")}" role="status"><strong>${title}</strong><span>${escapeHtml(label)} · ${escapeHtml(detail)}</span></p>`;
}

function renderCoachMobileLockedTimeControl(day, policy) {
  const times = coachLockedTimesForDay(day, policy);
  if (!times.length) return "";
  const currentRoleId = currentCoachRoleId();
  return `
    <div class="coach-mobile-locked-add">
      <label>
        <span>브레이크·상담 시간</span>
        <select data-coach-locked-time-select aria-label="브레이크·상담 시간 선택">
          ${times.map((item) => `<option value="${item.time}">${item.time} · ${escapeHtml(item.label)}</option>`).join("")}
        </select>
      </label>
      <button class="small-button" type="button" data-coach-add-locked-time data-date="${coachWeekDateForDay(day)}" data-day="${day}" data-coach-role-id="${escapeHtml(currentRoleId)}">+ 수동 등록</button>
    </div>`;
}

function coachPastReviewHint(lesson, now = Date.now()) {
  if (!lesson?.serverLessonId || lesson.releasedMakeupSlot || lesson.pastReadOnlyHistory || lesson.historicalReleasedSlot
    || lesson.pastAbsenceGroup || lesson.completedAt || lesson.hasAttendanceRecord || Number(lesson.deductedSessions) > 0
    || !["scheduled", "pending_change"].includes(lesson.serverStatus)
    || !/^\d{4}-\d{2}-\d{2}$/.test(lesson.lessonDate) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(lesson.time)) return "";
  const start = Date.parse(lesson.lessonDate + "T" + lesson.time + ":00+09:00");
  const minutes = lesson.sourceDuration;
  if (!Number.isInteger(minutes) || minutes <= 0 || minutes > 1440 || !Number.isFinite(start)
    || new Date(start + 32400000).toISOString().slice(0, 10) !== lesson.lessonDate
    || !Number.isFinite(now) || start + minutes * 60000 > now) return "";
  const day = lesson.usedThrough;
  const status = lesson.serverStatus === "pending_change" ? "변경 승인 확인" : "출결 확인 대기";
  if (lesson.hasImportedUsage && (!day || lesson.lessonDate <= day)) {
    return status + (day ? " · 사용 기준일 이내" : " · 기준일 미상") + " · 중복 차감 주의";
  }
  return status;
}

function coachScheduleMemberCardMarkup(lesson, fallbackName) {
  const participants = lesson.v2Participants || [];
  if (!lessonAssignedToCurrentCoachForTasks(lesson)
    || !participants.length || participants.some((participant) => !participant.name)) {
    return formatScheduleMemberName(fallbackName);
  }
  return participants.map((participant) => {
    const balance = coachScheduleParticipantBalance(participant);
    return `<span class="coach-slot-participant"><b>${escapeHtml(participant.name)}</b>${balance ? `<em>${escapeHtml(balance)}</em>` : ""}</span>`;
  }).join("");
}

function coachTimelineCard(lesson, coach, policy, dayDate, lanes, short) {
  const mine = lessonAssignedToCurrentCoachForTasks(lesson);
  const attrs = mine ? coachScheduleLessonActionAttrs(lesson)
    : 'disabled aria-label="다른 코치 수업 읽기 전용"';
  const label = String(lesson.member || "회원").trim() || "회원";
  const coachName = shortCoachName(coach.name);
  const heading = state.scheduleFilter === "all"
    ? `<span class="ct-coach">${escapeHtml(coachName)} 코치</span>` : "";
  // Keep the original lane for substitutes and the original action for a released lesson.
  const sourceId = lesson.sourceLessonId || lesson.serverLessonId || lesson.id;
  const history = mine && sourceId && (!lesson.lessonDate || lesson.lessonDate === dayDate)
    && lanes?.originsAt?.(dayDate, lesson.time, String(coach.roleId || coach.id), sourceId);
  const released = lesson.releasedMakeupSlot;
  const primary = !mine ? "수업" : released ? escapeHtml(label) : coachScheduleMemberCardMarkup(lesson, label);
  const pendingLabel = mine && !released ? coachPastReviewHint(lesson) : "";
  const round = mine && !released && !pendingLabel && (lesson.v2Participants?.length || 0) <= 1
    ? coachScheduleRoundLabel(lesson) : "";
  const note = !mine ? "" : released
    ? (lesson.historicalReleasedSlot ? "불참 · 과거 빈자리" : "불참 · 보강 가능")
    : [pendingLabel, coachScheduleExceptionLabel(lesson)].filter(Boolean).join(" · ");
  const caption = [lesson.displayTimeRange || lesson.time, round, note].filter(Boolean).join(" · ");
  const card = `<button class="coach-mobile-lesson ct-card ${mine ? "" : "ct-other"} ${short ? "ct-short" : ""} ${lesson.pastReadOnlyHistory || lesson.pastAbsenceGroup ? "is-origin-history" : ""} lesson-kind-${coachLessonVisualKind(lesson)} ${released ? "released-makeup-slot" : ""} ${coachLessonStateClass(lesson)}"
    type="button" ${attrs} title="${escapeHtml(caption)}" style="${coachLessonColorStyle(lesson, policy)}">
    ${heading}<strong>${primary}</strong>
    <span class="ct-range">${escapeHtml(lesson.displayTimeRange || lesson.time)}</span>
    ${round ? `<span class="ct-round">${escapeHtml(round)}</span>` : ""}
    ${note ? `<small class="ct-note">${escapeHtml(note)}</small>` : ""}</button>`;
  return history?.length ? lanes.originSlot(history, "", card, escapeHtml, true,
    lesson.pastAbsenceGroup || lesson.v2Participants?.length > 1) : card;
}

// Pack half-open intervals. A change in staffing is not a new time axis.
function coachTimelineGroups(entries) {
  const groups = [];
  for (const item of entries.sort((a, b) => a.start - b.start || b.end - a.end)) {
    let group = groups[groups.length - 1];
    if (!group || item.start >= group.end) {
      group = {start:item.start, end:item.end, until:[], items:[]};
      groups.push(group);
    }
    const free = group.until.findIndex(end => end <= item.start);
    item.lane = free < 0 ? group.until.length : free;
    group.until[item.lane] = item.end;
    group.items.push(item);
    group.end = Math.max(group.end, item.end);
  }
  return groups;
}

function coachColumnSchedule84(segment, times, coaches, own, entries, blanks, markers, starts) {
  const cells = ['<div class="ct-head ct-corner" style="grid-row:1;grid-column:1">시간</div>'];
  let column = 2;
  for (const coach of coaches) {
    const list = entries.filter(item => item.coach === coach.id);
    const groups = coachTimelineGroups(list);
    const count = Math.max(1, ...groups.map(group => group.until.length));
    const isOwn = coach === own;
    const col = column + " / span " + count;
    cells.push(`<div class="ct-head${isOwn ? " ct-own" : ""}" style="grid-row:1;grid-column:${col}">${escapeHtml(shortCoachName(coach.name))}</div>`);
    cells.push(`<div class="ct-back${isOwn ? " ct-own" : ""}" style="grid-row:2/span ${times.length};grid-column:${col}"></div>`);
    for (const item of list) {
      cells.push(`<div class="ct-item" style="grid-row:${item.start+2}/${item.end+2};grid-column:${column+item.lane}">${item.html}</div>`);
    }
    if (isOwn) {
      blanks.forEach((html, i) => cells.push(`<div class="ct-base" style="grid-row:${i+2};grid-column:${col}">${html}</div>`));
      for (const block of markers) cells.push(`<div class="ct-lock" style="grid-row:${block.start+2}/${block.end+2};grid-column:${col}">${escapeHtml(block.label)}</div>`);
    }
    column += count;
  }
  times.forEach((time,i) => {
    const major = !i || minutesFromTime(time) % 20 === 0 || starts.has(i);
    cells.push(`<div class="ct-line" style="grid-row:${i+2};grid-column:2/-1"></div><time class="ct-time${major ? "" : " ct-minor"}" style="grid-row:${i+2}">${time}</time>`);
  });
  return `<section class="ct-axis ct-columns" aria-label="${segment.start}부터 ${segment.end}까지 코치별 시간표" style="--ct-count:${column-2}">${cells.join("")}</section>`;
}

// Restore the shift headers from 835 without substituting its old access or booking logic.
function coachShiftRows98(day, date, segment, times, coaches, own, entries, blanks, markers, starts) {
  const shifts = [];
  for (let i = 0; i < times.length;) {
    const start = i;
    let until = i + 1;
    const visible = new Set();
    do {
      const time = times[i];
      for (const entry of entries) {
        if (entry.start !== i) continue;
        visible.add(entry.coach);
        until = Math.max(until, entry.end);
      }
      if (own && (blanks[i] || markers.some(m => m.start <= i && i < m.end))) visible.add(own.id);
      if (!coachClosureForSlot(day, time)) {
        for (const coach of coaches) {
          if (isPolicyCoachWorking(coach, day, time, scheduleBlockMinutes, date)) visible.add(coach.id);
        }
      }
      ++i;
    } while (i < times.length && i < until);
    const previous = shifts[shifts.length - 1];
    if (previous && previous.coaches.length === visible.size && previous.coaches.every(c => visible.has(c.id))) {
      previous.end = i;
    } else {
      shifts.push({start, end:i, coaches:coaches.filter(c => visible.has(c.id))});
    }
  }
  return shifts.map(({start, end, coaches:team}) => {
    const range = {start:times[start], end:times[end] || segment.end};
    const caption = escapeHtml(range.start + "~" + range.end);
    if (!team.length) return `<p class="coach-mobile-empty">${caption} · 운영 중인 코치가 없습니다.</p>`;
    const local = entries.filter(e => start <= e.start && e.start < end)
      .map(e => ({...e, start:e.start-start, end:e.end-start}));
    const locks = markers.filter(m => m.start < end && m.end > start)
      .map(m => ({...m, start:Math.max(m.start, start)-start, end:Math.min(m.end, end)-start}));
    const ticks = new Set([...starts].map(i => i-start));
    const board = coachColumnSchedule84(range, times.slice(start,end), team, own, local, blanks.slice(start,end), locks, ticks);
    const count = local.filter(e => e.isLesson).length;
    return `<section class="coach-mobile-segment ct-shift"><div class="coach-mobile-segment-title"><strong>${caption}</strong><span>${team.length}명 · 레슨 ${count}개</span></div>${board}</section>`;
  }).join("");
}

function renderCoachMobileSegment(day, segment, policy, scheduleLessons) {
  const times = makeCoachStartTimes(segment.start, segment.end);
  if (!times.length) return "";
  const lanes = window.TennisNoteScheduleLanes;
  const date = coachWeekDateForDay(day);
  const dayLessons = scheduleLessons.filter(lesson => lesson.day === day);
  const coaches = dayCoachesForSchedule(day, policy, dayLessons);
  const own = coaches.find(coach => String(coach.roleId || coach.id) === currentCoachRoleId());
  const entries = [];
  const ownLessons = [];
  const starts = new Set();
  for (const lesson of dayLessons) {
    const coach = coachFromLesson(lesson, policy);
    if (own && coach.id === own.id) ownLessons.push(lesson);
    const start = times.indexOf(lesson.time);
    if (start < 0) continue;
    const span = Math.max(1, Math.ceil(lessonDuration(lesson) / scheduleBlockMinutes));
    starts.add(start);
    entries.push({coach:coach.id, start, end:start + span, isLesson:!lesson.releasedMakeupSlot, html:coachTimelineCard(lesson, coach, policy, date, lanes, span === 1)});
  }

  // Only the existing own-role slot helper can create a booking action.
  const blanks = [];
  const markers = [];
  const ownRole = own && String(own.roleId || own.id);
  const moves = (state.memberScheduleMoveOrigins || []).filter(row =>
    row.coach_role_id === ownRole && row.original_lesson_date === date);
  for (let i = 0; own && i < times.length; ++i) {
    const time = times[i];
    if (ownLessons.some(lesson => coachLessonOccupiesSlot(lesson, time))) continue;
    const history = lanes?.originsAt?.(date, time, ownRole)?.length
      || moves.some(row => row.original_start_time?.slice(0, 5) === time);
    const lock = coachClosureForSlot(day, time) || coachBlockedRuleForSlot(own, day, time)
      || breakRuleForSlot(policy, day, time);
    const working = isPolicyCoachWorking(own, day, time, scheduleBlockMinutes, date);
    const label = lock?.label || "";
    const cell = coachQuickAddSlotMarkup({
      renderedLessons:ownLessons, coach:own, day, time, policy, label,
      className:`ct-slot ${lock ? "blocked" : working ? "available" : "off"}`
    });
    if (history) {
      entries.push({coach:own.id, start:i, end:i + 1, html:cell});
      starts.add(i);
    } else if (cell.includes("data-coach-add-lesson")) {
      blanks[i] = cell;
    } else if (label) {
      const last = markers[markers.length - 1];
      if (last && last.end === i && last.label === label) last.end++;
      else markers.push({start:i, end:i+1, label});
    }
  }
  if (["mine","all"].includes(state.scheduleFilter) && coaches.length &&
      entries.every(item => coaches.some(c => c.id === item.coach))) {
    return coachShiftRows98(day, date, segment, times, coaches, own, entries, blanks, markers, starts);
  }
  const occupied = new Set();
  const cards = coachTimelineGroups(entries).map(group => {
    const {start, end, items, until} = group;
    for (let i = start; i < end; i++) occupied.add(i);
    const inset = blanks.slice(start,end).some(Boolean) ? " ct-inset" : "";
    if (until.length > 2) {
      return `<details class="ct-many${inset}" style="grid-row:${start+1}/${end+1}">
        <summary>${items.length}건 보기</summary>${items.map(item =>
          `<div class="ct-detail"><time>${times[item.start]}</time>${item.html}</div>`).join("")}</details>`;
    }
    return items.map(item => `<div class="ct-item${until.length === 2 && item.lane === 0 ? "" : inset}" style="grid-row:${item.start+1}/${item.end+1};grid-column:${until.length === 1 ? "2/4" : item.lane+2}">${item.html}</div>`).join("");
  }).join("");
  const labels = markers.filter(({start,end}) =>
    !times.slice(start,end).some((_, i) => occupied.has(start+i))).map(({start,end,label}) =>
    `<div class="ct-lock" style="grid-row:${start+1}/${end+1}">${escapeHtml(label)}</div>`).join("");
  const rows = times.map((time, i) => {
    const major = !i || minutesFromTime(time) % 20 === 0 || starts.has(i);
    const pair = times[i+1] && !starts.has(i+1) && minutesFromTime(times[i+1]) % 20 !== 0;
    const tick = major ? `<time class="ct-time" style="grid-row:${i+1}/span ${pair ? 2 : 1}">${time}</time>` : "";
    return `${tick}<div class="ct-base${major ? " ct-major" : ""}${occupied.has(i) ? " ct-side" : ""}" style="grid-row:${i+1}">${blanks[i] || ""}</div>`;
  }).join("");
  return `<section class="ct-axis" aria-label="${segment.start}부터 ${segment.end}까지">${rows}${labels}${cards}</section>`;
}

function renderCoachMineEmptyState(policy, scheduleLessons) {
  if (state.scheduleFilter !== "mine") return "";
  const selectedDay = selectedCoachScheduleDay();
  const currentRoleId = currentCoachRoleId();
  const currentName = currentCoachName();
  const currentCoach = policy.coaches.find((coach) => (
    String(coach.roleId || coach.id || "") === currentRoleId
    || canonicalCoachName(coach.name) === currentName
  ));
  const worksOnSelectedDay = Boolean(currentCoach?.workBlocks?.some((block) => block.days.includes(selectedDay)));
  const lessonsOnSelectedDay = scheduleLessons.filter((lesson) => lesson.day === selectedDay);
  if (worksOnSelectedDay || lessonsOnSelectedDay.length) return "";

  const nextLessonDay = scheduleDays.find((day) => scheduleLessons.some((lesson) => lesson.day === day));
  const nextLessonCount = nextLessonDay
    ? scheduleLessons.filter((lesson) => lesson.day === nextLessonDay).length
    : 0;
  return `
    <section class="tn-empty-state coach-schedule-filter-empty" role="status">
      <strong>${selectedDay}요일에는 내 수업이 없습니다</strong>
      <p>지점의 다른 코치 수업은 전체 시간표에서 확인할 수 있습니다.</p>
      <div class="actions">
        <button class="primary-button" type="button" data-coach-schedule-show-all>전체 시간표 보기</button>
        ${nextLessonDay ? `<button class="small-button" type="button" data-coach-schedule-jump-day="${nextLessonDay}">${nextLessonDay}요일 내 수업 ${nextLessonCount}건</button>` : ""}
      </div>
    </section>`;
}

// Keep records returned by the existing branch/mine filter separate from the working roster.
function coachScheduleDayView(policy, scheduleLessons, scope) {
  const { day, date, mine, own } = scope;
  // A missing end date cannot make a known future start a working day.
  // Only exclude a lane here. Booking and the missing-data notice use the original bounds.
  const excluded = new Map(policy.coaches.filter(coach => date && (
    (coachShiftDatesKnown(coach) || (coach.employmentEndedOn === undefined
      && coachShiftDatesKnown({ ...coach, employmentEndedOn: null })))
    && ((coach.employmentEndedOn && date > coach.employmentEndedOn)
      || (coach.employmentStartedOn && date < coach.employmentStartedOn))))
    .map(coach => [String(coach.roleId || coach.id), coach]));
  const roster = mine ? (own ? [own] : []) : policy.coaches;
  const dayPolicy = { ...policy, coaches: roster.filter(coach => !excluded.has(String(coach.roleId || coach.id))) };
  const records = new Map();
  const lessons = scheduleLessons.filter(lesson => {
    const coach = excluded.get(String(lesson.originalCoachRoleId || lesson.coachRoleId || lesson.coach_role_id || ""));
    if (lesson.day !== day || !coach) return true;
    records.set(lesson, coach);
    return false;
  });
  const segments = coachMobileScheduleSegments(day, dayPolicy, lessons);
  const oldTimes = excluded.size ? coachOperatingWindows(day, { ...policy, coaches: roster })
    .flatMap(range => makeCoachStartTimes(range.start, range.end)) : [];
  // A move or cancellation marker must not create a bookable column either.
  const history = [];
  for (const coach of roster) {
    const role = String(coach.roleId || coach.id);
    if (!excluded.has(role) || coachScheduleV2WorkspaceCache?.originWeek !== activeScheduleWeek().startDate) continue;
    // The current shift may have moved or been cleared. Use the scoped week's original times.
    const matches = row => row?.coach_role_id === role && row.original_lesson_date === date
      && (!row.branch_id || row.branch_id === state.coach?.branchId)
      && (!row.branchId || row.branchId === state.coach?.branchId);
    const moves = (state.memberScheduleMoveOrigins || []).filter(matches);
    const rows = coachScheduleV2WorkspaceCache.originRows;
    const times = new Set(oldTimes);
    for (const row of [...(Array.isArray(rows) ? rows : []), ...moves]) {
      if (matches(row) && /^([01]\d|2[0-3]):[0-5]\d(:00)?$/.test(row.original_start_time)) {
        times.add(row.original_start_time.slice(0, 5));
      }
    }
    for (const time of [...times].sort()) {
      const origins = window.TennisNoteScheduleLanes?.originsAt?.(date, time, role)
        ?.filter(matches).filter(row => row.kind !== "absence" || ![...records].some(([lesson, owner]) =>
          owner === coach && lesson.time === time && (lesson.sourceLessonId || lesson.serverLessonId || lesson.id) === row.lesson_id));
      const moved = moves.find(row => row.original_start_time?.slice(0, 5) === time);
      if (!origins?.length && !moved) continue;
      const mark = origins?.length ? window.TennisNoteScheduleLanes.originSlot(origins, "min-height:48px", "", escapeHtml)
        : escapeHtml([moved.originLabel || "회원 변경", moved.current_lesson_date || moved.requested_lesson_date,
          (moved.current_start_time || moved.requested_start_time)?.slice(0, 5)].filter(Boolean).join(" "));
      history.push(`<div>${escapeHtml(time + " · " + coach.name)} · 근무기간 외 ${mark}</div>`);
    }
  }
  return { dayPolicy, lessons, segments, records, oldTimes, history };
}

function renderCoachMobileOutsideLessons(day, scheduleLessons, { segments, records, oldTimes, history }) {
  const times = new Set(segments.flatMap(segment => makeCoachStartTimes(segment.start, segment.end)));
  const outside = scheduleLessons.filter(lesson => {
    if (lesson.day !== day) return false;
    if (records.has(lesson)) return true;
    if (times.has(lesson.time)) return false;
    // Removing a shift window must not hide a different role's previously visible lesson.
    if (oldTimes.includes(lesson.time)) return true;
    return (!lesson.releasedMakeupSlot || lesson.historicalReleasedSlot)
      && (lessonBelongsToCurrentCoach(lesson) || lessonAssignedToCurrentCoachForTasks(lesson));
  });
  if (!outside.length && !history.length) return "";
  return `<section class="coach-mobile-outside-lessons" aria-label="운영시간 밖 기존 수업">
    <strong>기존 수업</strong>${outside.map((lesson) => {
      const member = String(lesson.member || "회원").trim() || "회원";
      const coach = records.get(lesson);
      const period = coach ? `${coach.name} · 근무기간 외` : "";
      if (!lessonAssignedToCurrentCoachForTasks(lesson)) {
        const coachLabel = period || coachFromLesson(lesson, {coaches:[]}).name;
        return `<button class="coach-outside-lesson" type="button" disabled><strong>수업</strong> ${escapeHtml([lesson.displayTimeRange || lesson.time, coachLabel, "읽기 전용"].filter(Boolean).join(" · "))}</button>`;
      }
      const memberMarkup = lesson.releasedMakeupSlot ? escapeHtml(`${member} · 불참`) : coachScheduleMemberCardMarkup(lesson, member);
      const detail = lesson.releasedMakeupSlot || (lesson.v2Participants?.length || 0) > 1 ? "" : coachScheduleRoundLabel(lesson);
      const note = lesson.releasedMakeupSlot ? "" : coachScheduleExceptionLabel(lesson);
      return `<button class="coach-outside-lesson" type="button" ${coachScheduleLessonActionAttrs(lesson)} style="display:block;width:100%;min-height:44px;margin:8px 0;padding:10px 12px;text-align:left;white-space:normal;word-break:keep-all;border:1px solid var(--line);border-radius:12px;background:var(--paper);color:var(--ink)"><strong>${memberMarkup}</strong><span style="display:block;margin-top:4px;color:var(--muted)">${escapeHtml([lesson.displayTimeRange || lesson.time, period, coachPastReviewHint(lesson), detail, note].filter(Boolean).join(" · "))}</span></button>`;
    }).join("")}${history.join("")}</section>`;
}

// C05/A11: browsing the branch never expands the set of writable roles.
function coachSlotsScope(policy) {
  const workspace = scheduleV2CoachWorkspace();
  const mine = state.scheduleFilter !== "all";
  const day = selectedCoachScheduleDay();
  const role = currentCoachRoleId();
  const own = policy.coaches.find(item => item.roleId === role);
  return { day, date:coachWeekDateForDay(day), mine, role, own,
    label:`${workspace?.branch?.name || state.coach?.branchName || "소속 지점"} · ${state.slotsFreeOnly ? "내 빈 시간" : mine ? "내 수업" : "전체 시간표"}` };
}

function coachSlotsFree(policy, scope) {
  if (!scope.own || !scope.date || state.scheduleV2SyncError || scheduleV2CoachWorkspace()?.coachOperationReadFailed) {
    return '<p role="status">내 근무 정보를 다시 확인해 주세요.</p>';
  }
  const matches = [];
  for (const day of scheduleDays) {
    const date = coachWeekDateForDay(day);
    if (date < scope.date) continue;
    const times = coachOperatingWindows(day, { ...policy, coaches:[scope.own] })
      .flatMap(range => makeCoachStartTimes(range.start, range.end, 10))
      .filter(time => Date.parse(`${date}T${time}:00+09:00`) > Date.now()
        && coachSlotAccess(scope.own, day, time, 20, policy).allowed);
    if (times.length) matches.push({day,date,times});
  }
  if (!matches.length) return '<p role="status">선택일부터 이번 주에 등록할 수 있는 내 빈 시간이 없습니다.</p>';
  return `<p>다음 가능일 ${matches[0].date} · 20분 기준</p>` + matches.map(({ date, day, times }) =>
    `<section><strong>${coachScheduleDateLabel(day)} ${day}요일</strong>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-block:8px">${times.map(time =>
      `<button type="button" class="small-button" style="min-height:44px" data-coach-add-lesson data-date="${date}" data-day="${day}" data-time="${time}" data-coach-role-id="${escapeHtml(scope.role)}">${time < "12:00" ? "오전" : "오후"} ${time}</button>`
    ).join("")}</div></section>`).join("");
}
function renderCoachMobileSchedule(policy, scheduleLessons, scope = coachSlotsScope(policy)) {
  const selectedDay = scope.day;
  const view = state.slotsFreeOnly ? null : coachScheduleDayView(policy, scheduleLessons, scope);
  const segments = view?.segments || [];
  const outsideLessons = view ? renderCoachMobileOutsideLessons(selectedDay, scheduleLessons, view) : "";
  const mineEmptyState = view && !outsideLessons ? renderCoachMineEmptyState(view.dayPolicy, scheduleLessons) : "";
  return `
    <div class="coach-mobile-schedule">
      <div class="coach-mobile-day-strip" aria-label="날짜 선택">
        ${scheduleDays.map((day) => `<button class="coach-mobile-day ${day === selectedDay ? "is-active" : ""}" type="button" aria-pressed="${day === selectedDay}" data-coach-schedule-day="${day}"><strong>${day}</strong><span>${coachScheduleDateLabel(day)}</span></button>`).join("")}
      </div>
      <div class="slots-coach-scope">
      ${view ? `<span>수업 ${scheduleLessons.filter(lesson => lesson.day === selectedDay && !lesson.releasedMakeupSlot).length}건</span>` : ""}
      <button class="small-button" type="button" style="min-height:44px" data-slots-free aria-pressed="${Boolean(state.slotsFreeOnly)}">${state.slotsFreeOnly ? "시간표로 돌아가기" : "내 빈 시간만 보기"}</button></div>
      ${renderCoachScheduleOperationNotice(selectedDay)}
      ${policy.shiftDataMissing || state.scheduleV2SyncError ? '<p class="coach-operation-notice" role="status">근무 정보를 확인할 수 없습니다. 시간표를 새로고침해 주세요.</p>' : ""}
      ${state.slotsFreeOnly ? coachSlotsFree(policy, scope) : mineEmptyState || (segments.length
        ? segments.map((segment, index) => `${index > 0 ? `<div class="coach-mobile-break"><strong>${segments[index - 1].end}~${segment.start}</strong><span>수업 없음</span></div>` : ""}${renderCoachMobileSegment(selectedDay, segment, view.dayPolicy, view.lessons)}`).join("")
        : outsideLessons ? "" : `<p class="coach-mobile-empty">${selectedDay}요일은 현재 등록된 운영시간이 없습니다.</p>`)}
      ${state.slotsFreeOnly ? "" : outsideLessons}
    </div>`;
}

function renderFullSchedule() {
  if (!$("#fullScheduleBoard")) return;
  if (state.scheduleV2SyncError && !state.scheduleV2WorkspaceLoaded) {
    $("#fullScheduleBoard").innerHTML = `
      <section class="tn-empty-state" role="alert">
        <strong>시간표를 불러오지 못했습니다</strong>
        <p>${escapeHtml(state.scheduleV2SyncError)}</p>
        <button id="retryCoachScheduleV2" class="primary-button" type="button">다시 불러오기</button>
      </section>`;
    $("#retryCoachScheduleV2")?.addEventListener("click", () => {
      state.scheduleV2SyncError = "";
      state.liveLessonsLoaded = false;
      renderFullSchedule();
      void syncCoachLessonsFromServer().then(() => renderAll());
    });
    return;
  }
  const scheduleFilter = state.scheduleFilter || "mine";
  const workspace = scheduleV2CoachWorkspace();
  if ((state.dataMode === "live" || state.liveProfileId)
      && (!state.liveProfileId || !state.coach?.branchId || !currentCoachRoleId()
        || workspace?.branchId !== state.coach.branchId
        || workspace?.actor?.userId !== state.liveProfileId
        || workspace?.actor?.coachRoleId !== currentCoachRoleId())) {
    $("#fullScheduleBoard").innerHTML = '<p class="coach-day-schedule-guide" role="status">현재 지점과 담당 권한을 확인 중입니다.</p>';
    return;
  }
  if (["mine", "all"].includes(scheduleFilter) && !coachSchedulePolicyReady()) {
    $("#fullScheduleBoard").innerHTML = `
      <section class="tn-empty-state coach-schedule-policy-loading" role="status" aria-live="polite">
        <strong>코치 근무시간을 확인하고 있습니다</strong>
        <p>확인되지 않은 기본 시간표는 표시하지 않습니다.</p>
      </section>`;
    return;
  }
  ensureMemberLists();
  const policy = loadCoachSchedulePolicy();
  const weekIndex = activeWeekIndex();
  const week = activeScheduleWeek();
  const scope = ["mine", "all"].includes(scheduleFilter) ? coachSlotsScope(policy) : null;
  const originsUnavailable = coachScheduleV2WorkspaceCache?.originWeek === week.startDate
    && !Array.isArray(coachScheduleV2WorkspaceCache.originRows);
  const sourceLessons = weekLessons();
  const rawLessonsForWeek = filterFullScheduleLessons(
    scheduleFilter === "makeupChange" ? markCoachPendingChangeLessons(sourceLessons) : sourceLessons,
    scheduleFilter,
  );
  const lessonsForWeek = scheduleFilter === "makeupChange" ? rawLessonsForWeek : coachDisplayLessons(rawLessonsForWeek);
  const scheduleContent = scheduleFilter === "makeupChange"
    ? renderCoachRequestTimeline(lessonsForWeek)
    : scheduleFilter === "feedback"
      ? renderCoachFeedbackScheduleList(lessonsForWeek)
      : renderCoachMobileSchedule(policy, lessonsForWeek, scope || undefined);
  const scheduleGuide = scheduleFilter === "makeupChange"
    ? "승인할 요청, 시간을 정할 보강, 처리 완료 내역을 날짜·시간순으로 확인합니다."
    : scheduleFilter === "feedback"
      ? "피드백을 작성해야 하는 내 수업만 날짜·시간순으로 표시합니다."
      : state.slotsFreeOnly ? "선택일부터 이번 주까지 내 근무시간만 표시합니다."
      : scheduleFilter === "all" ? "다른 코치의 수업은 읽기 전용입니다."
      : "내 근무시간의 빈칸에서 수업을 등록할 수 있습니다.";
  $("#fullScheduleBoard").innerHTML = `
    <div class="coach-week-calendar">
      <div class="coach-week-controls">
        <button class="small-button schedule-week-arrow" type="button" data-change-week="-1" ${weekIndex <= coachScheduleMinWeekOffset ? "disabled" : ""} aria-label="이전 주" title="이전 주">&lt;</button>
        <div class="schedule-period-summary">
          <strong>${scope ? escapeHtml(`${scope.date} (${scope.day})`) : week.label}</strong>
          <span>${escapeHtml(scope ? scope.label : `${week.range} · ${fullScheduleFilterLabel(scheduleFilter)}`)}</span>
          <button class="small-button" type="button" data-coach-schedule-today>오늘</button>
        </div>
        <button class="small-button schedule-week-arrow" type="button" data-change-week="1" ${weekIndex >= coachScheduleMaxWeekOffset ? "disabled" : ""} aria-label="다음 주" title="다음 주">&gt;</button>
      </div>
      <div class="schedule-filter-row" aria-label="전체 레슨표 필터">
        ${fullScheduleFilterOptions()
          .map(
            (filter) => `
              <button class="schedule-filter ${scheduleFilter === filter.id ? "is-active" : ""}" type="button" aria-pressed="${scheduleFilter === filter.id}" data-schedule-filter="${filter.id}">
                ${filter.label}
              </button>`,
          )
          .join("")}
      </div>
    </div>
    <p class="coach-day-schedule-guide">${scheduleGuide}</p>
    ${originsUnavailable ? '<p class="coach-day-schedule-guide" role="status">변경·취소 이력을 불러오지 못했습니다. 새로고침해 주세요.</p>' : ""}
    ${scheduleContent}`;
  $("#fullScheduleBoard").querySelector("[data-slots-free]")?.addEventListener("click", () => {
    state.slotsFreeOnly = !state.slotsFreeOnly;
    renderFullSchedule();
    $("#fullScheduleBoard").querySelector("[data-slots-free]")?.focus();
  });
}

function markCoachPendingChangeLessons(lessons) {
  const pendingLessonIds = new Set(
    (state.makeupRequests || [])
      .filter((request) => request.originalLessonId && ["승인 대기", "pending"].includes(request.status))
      .map((request) => String(request.originalLessonId)),
  );
  return lessons.map((lesson) => pendingLessonIds.has(String(lesson.serverLessonId || ""))
    ? { ...lesson, changeNote: "승인 대기" }
    : lesson);
}

function renderCoachRequestTimeline(scheduleLessons = []) {
  const items = [...scheduleLessons]
    .map((lesson) => ({ lesson, state: coachRequestTimelineState(lesson), date: coachRequestTimelineDate(lesson) }))
    .sort((left, right) => (
      left.state.order - right.state.order
      || `${left.date} ${left.lesson.time || ""}`.localeCompare(`${right.date} ${right.lesson.time || ""}`)
    ));
  if (!items.length) {
    return coachEmptyState({
      title: "확인할 변경·보강이 없습니다",
      reason: "새 요청이나 시간을 정할 보강이 생기면 날짜순으로 표시됩니다.",
      compact: true,
    });
  }
  const groups = [
    { id: "approval", title: "승인할 요청" },
    { id: "slot", title: "시간을 정할 보강" },
    { id: "changed", title: "변경 완료" },
    { id: "booked", title: "보강 확정" },
  ];
  return `<div class="coach-request-timeline">
    ${groups.map((group) => {
      const groupItems = items.filter((item) => item.state.id === group.id);
      if (!groupItems.length) return "";
      return `<section class="coach-request-group" aria-label="${group.title}">
        <div class="coach-request-group-title"><strong>${group.title}</strong><span>${groupItems.length}건</span></div>
        <div class="coach-request-list">
          ${groupItems.map(({ lesson, state: itemState, date }) => `
            <button class="coach-request-row ${itemState.id}" type="button" ${coachScheduleLessonActionAttrs(lesson)}>
              <time>${escapeHtml(date || lesson.day || "날짜 확인")} · ${escapeHtml(lesson.time || "시간 확인")}</time>
              <strong>${escapeHtml(lesson.member || "회원")}</strong>
              <span>${escapeHtml(lesson.coach || "담당 코치")} · ${escapeHtml(lesson.type || "수업")}</span>
              <b>${itemState.label}</b>
            </button>`).join("")}
        </div>
      </section>`;
    }).join("")}
  </div>`;
}

function renderLessonEditModal() {
  const target = $("#lessonEditModalContent");
  if (!target) return;
  if (state.coachQuickAdd) {
    const modal = target.closest("#lessonEditModal");
    const oldKind = target.querySelector("[data-coach-add-kind].is-active");
    const sameKind = !modal?.hidden && oldKind?.dataset.coachAddKind === state.coachQuickAdd.kind;
    const scroll = sameKind ? target.querySelector(".coach-quick-body")?.scrollTop : 0;
    const keepFocus = document.activeElement?.matches("[data-coach-add-kind]");
    target.innerHTML = renderCoachQuickAddPanel();
    if (modal) fitCoachQuickAddViewport(modal);
    const body = target.querySelector(".coach-quick-body");
    if (body && scroll) body.scrollTop = scroll;
    if (keepFocus) target.querySelector("[data-coach-add-kind].is-active")?.focus({ preventScroll: true });
    return;
  }
  if (state.viewingCurriculumId) {
    target.innerHTML = renderCurriculumDetailPanel();
    return;
  }
  if (state.editingMakeupId) {
    target.innerHTML = renderMakeupApprovalPanel();
    return;
  }
  if (state.writingLessonId) {
    target.innerHTML = renderLessonRecordWritePanel();
    return;
  }
  window.TennisNoteOneDayFeedback?.unmount(target);
  const guest = ensureCoachLessonRecord(state.editingLessonId);
  if (guest?.oneDayBooking) {
    const roleId = currentCoachRoleId();
    const branchId = state.coach?.branchId;
    window.TennisNoteOneDayFeedback?.mount({
      target, bookingId: guest.serverOneDayBookingId, lessonDate: guest.lessonDate, client: window.TennisNoteDataClient,
      isCurrent: () => state.editingLessonId === guest.id
        && Boolean(roleId) && currentCoachRoleId() === roleId
        && guest.coachRoleId === roleId && state.coach?.branchId === branchId,
      onSaved: () => { guest.status = "completed"; },
      onClose: () => closeLessonEditor(),
    });
    if (!window.TennisNoteOneDayFeedback) target.textContent = "원데이 피드백 화면을 불러오지 못했습니다.";
    return;
  }
  target.innerHTML = renderScheduleEditPanel();
  const tabLesson = ensureCoachLessonRecord(state.editingLessonId);
  if (tabLesson?.feedbackTabInputs && !state.groupFeedbackReviewLessonId) {
    target.querySelectorAll('[data-lesson-tab-panel="feedback"] input,[data-lesson-tab-panel="feedback"] textarea,[data-lesson-tab-panel="feedback"] select').forEach((node, index) => {
      const saved = tabLesson.feedbackTabInputs[index];
      if (saved) { node.value = saved.value; if (typeof saved.checked === "boolean") node.checked = saved.checked; }
    });
  }
  if (state.editingLessonId) updateLessonCompletionUi(state.editingLessonId);
}

function coachQuickAddTicketOptions(tickets, workspace) {
  const { ticketSearch = "", ticketId } = state.coachQuickAdd;
  const memberNames = new Map((workspace?.members || []).map(({ id, name }) => [id, name]));
  const query = ticketSearch.normalize("NFC").toLowerCase().trim().split(/\s+/).filter(Boolean);
  const options = tickets.map((ticket) => {
    const names = coachQuickAddParticipantIds(ticket)
      .map((id) => memberNames.get(id)).filter(Boolean).join(" · ") || "회원";
    const searchableNames = names.normalize("NFC").toLowerCase().replace(/\s/g, "");
    if (!query.every((word) => searchableNames.includes(word))) return "";
    return `<button type="button" data-coach-add-ticket="${escapeHtml(ticket.id)}" aria-pressed="${ticketId === ticket.id}">
      <strong>${escapeHtml(names)}</strong><small>${escapeHtml(ticket.productName || "회원권")} · 잔여 ${Number(ticket.remainingSessions)}회</small>
    </button>`;
  }).join("");
  if (options) return options;
  return `<p role="status">${tickets.length ? "검색 결과가 없습니다." : "선택한 시간에 사용할 수 있는 담당 회원권이 없습니다."}</p>`;
}

// iOS can pan the visual viewport without resizing the layout viewport.
function fitCoachQuickAddViewport(modal) {
  const viewport = window.visualViewport;
  if (!viewport || modal.hasAttribute("data-quick-viewport")) return;
  modal.setAttribute("data-quick-viewport", "");
  const fit = () => {
    if (viewport.scale !== 1 || viewport.height <= 0) return;
    modal.style.setProperty("--quick-top", Math.max(0, viewport.offsetTop) + "px");
    modal.style.setProperty("--quick-height", Math.floor(viewport.height) + "px");
    const input = document.activeElement;
    if (!input?.matches("#coachQuickAddSearch, #coachQuickAddNote")) return;
    const body = input.closest(".coach-quick-body");
    if (!body) return;
    const area = body.getBoundingClientRect();
    const field = input.getBoundingClientRect();
    if (field.bottom > area.bottom) body.scrollTop += field.bottom - area.bottom + 4;
    else if (field.top < area.top) body.scrollTop -= area.top - field.top + 4;
  };
  const observer = new MutationObserver(() => {
    if (!modal.hidden && modal.querySelector("[data-coach-quick-add-form]")) return;
    observer.disconnect();
    viewport.removeEventListener("resize", fit);
    viewport.removeEventListener("scroll", fit);
    modal.removeAttribute("data-quick-viewport");
    modal.style.removeProperty("--quick-top");
    modal.style.removeProperty("--quick-height");
  });
  observer.observe(modal, { attributes: true, attributeFilter: ["hidden"], childList: true, subtree: true });
  viewport.addEventListener("resize", fit, { passive: true });
  viewport.addEventListener("scroll", fit, { passive: true });
  fit();
}

function renderCoachQuickAddPanel() {
  const draft = state.coachQuickAdd;
  if (!draft) return "";
  const policy = loadCoachSchedulePolicy();
  const coach = policy.coaches.find((item) => String(item.roleId || item.id) === String(draft.coachRoleId || ""));
  const canChoose = minutes => Boolean(coach && draft.date === coachWeekDateForDay(draft.day)
    && draft.branchId === scheduleV2CoachWorkspace()?.branchId
    && coachSlotAccess(coach, draft.day, draft.time, minutes, policy).allowed);
  const canSave = canChoose(Number(draft.durationMinutes));

  const workspace = scheduleV2CoachWorkspace();
  const tickets = coachQuickAddTickets(workspace);
  const writeModeLabel = policy.coachSingleAddMode === "immediate"
    ? "저장하면 바로 시간표에 반영됩니다."
    : policy.coachSingleAddMode === "blocked"
      ? "현재 운영 설정에서 코치 수업 추가가 꺼져 있습니다."
      : "저장하면 관리자 승인 대기로 접수됩니다.";
  const durationOptions = [20, 30, 40, 60].map((minutes) => `<button type="button" class="${Number(draft.durationMinutes) === minutes ? "is-active" : ""}" data-coach-add-duration="${minutes}" ${canChoose(minutes) ? "" : "disabled"}>${minutes}분</button>`).join("");
  return `
    <form class="schedule-edit-panel coach-quick-add-panel" data-coach-quick-add-form>
      <div class="wide lesson-modal-head">
        <div><strong>수업 추가</strong><span>${draft.date} · ${draft.time} · ${escapeHtml(shortCoachName(draft.coachName))}</span></div>
        <b class="can-process">${canSave ? "빈 시간" : "등록 불가"}</b>
        <button class="small-button" type="button" data-cancel-schedule-edit>닫기</button>
      </div>
      <div class="wide coach-quick-kind" role="group" aria-label="수업 종류">
        <button type="button" class="${draft.kind === "regular" ? "is-active" : ""}" data-coach-add-kind="regular" aria-pressed="${draft.kind === "regular"}">정규</button>
        <button type="button" class="${draft.kind === "makeup" ? "is-active" : ""}" data-coach-add-kind="makeup" aria-pressed="${draft.kind === "makeup"}">보강</button>
      </div>
      <div class="wide coach-quick-body">
        <label class="wide lesson-required-field" for="coachQuickAddSearch">
          <span>회원 검색</span>
          <input id="coachQuickAddSearch" type="search" placeholder="이름으로 검색" autocomplete="off" value="${escapeHtml(draft.ticketSearch || "")}" />
        </label>
        <div class="wide coach-quick-ticket-results" id="coachQuickAddResults" role="group" aria-label="선택 가능한 회원권">${coachQuickAddTicketOptions(tickets, workspace)}</div>
        <div class="wide coach-quick-duration" role="group" aria-label="수업 시간">${durationOptions}</div>
        <label class="wide">
          <span>메모 <small>선택</small></span>
          <input id="coachQuickAddNote" type="text" maxlength="200" value="${escapeHtml(draft.note || "")}" placeholder="예: 브레이크 시간 협의 등록" />
        </label>
        ${draft.validationMessage ? `<p class="validation-text wide">${escapeHtml(draft.validationMessage)}</p>` : ""}
        <p class="permission-note wide">${canSave ? writeModeLabel : "근무 시간과 수업 길이를 다시 확인해 주세요."}</p>
      </div>
      <div class="actions wide">
        <button class="approve-button" type="button" data-save-coach-quick-add ${canSave && !draft.saving && tickets.some((ticket) => ticket.id === draft.ticketId) ? "" : "disabled"}>시간표에 등록</button>
      </div>
    </form>`;
}

function coachAttendanceChoiceMarkup(lesson) {
  const draft = lesson.attendanceChoice || {};
  const busy = Boolean(lesson.attendanceInFlight);
  const ready = draft.contractReady === true && coachAttendancePreviewMatches(lesson) && !draft.loading;
  const options = (field, values) => `<div class="lesson-attendance-options" role="group" aria-label="${field === "outcome" ? "출결 상태" : "횟수 차감"}">${values.map(([value, label]) => `<button class="small-button" type="button" aria-pressed="${draft[field] === value}" data-attendance-choice="${field}" data-choice-value="${value}" data-lesson-id="${escapeHtml(lesson.id)}" ${busy || draft.contractReady !== true ? "disabled" : ""}>${label}</button>`).join("")}</div>`;
  return `<div class="lesson-edit-mini" data-lesson-action-form="attendance">
    ${coachPastReviewHint(lesson) ? `<p class="permission-note wide">${escapeHtml(coachPastReviewHint(lesson))} · 이미 포함한 수업은 추가로 차감하지 마세요.</p>` : ""}
    <strong>불참·노쇼</strong>
    <span>출결 상태</span>${options("outcome", [["absence", "불참"], ["no_show", "노쇼"]])}
    <span>횟수 차감</span>${options("deduct", [[true, "차감함"], [false, "차감 안 함"]])}
    <label><span>사유 (2자 이상)</span><input id="coachAttendanceReason" type="text" minlength="2" maxlength="200" value="${escapeHtml(draft.reason || "")}" ${busy ? "disabled" : ""} /></label>
    <div class="lesson-attendance-preview" data-lesson-action-result aria-live="polite">${draft.loading ? "서버에서 처리 결과를 확인하고 있습니다." : ready
      ? draft.preview.participants.map((p) => `<p>${escapeHtml(completionParticipantsForLesson(lesson).find((v) => v.userId === p.userId)?.name || "회원")} · ${draft.outcome === "absence" ? "불참" : "노쇼"} · ${p.deductedSessions}회 차감<br>잔여 ${p.remainingBefore}회 → ${p.remainingAfter}회 · ${p.makeupCreated ? "기존 정책에 따라 보강권 생성" : "보강권 생성 없음"}</p>`).join("")
      : escapeHtml(draft.error || "출결과 차감 여부를 각각 선택해 주세요. 서버 계약을 확인하기 전에는 저장할 수 없습니다.")}</div>
    <div class="actions"><button class="small-button" type="button" data-back-lesson-actions="${escapeHtml(lesson.id)}" ${busy ? "disabled" : ""}>처리 선택</button><button class="approve-button" type="button" data-process-attendance="${escapeHtml(lesson.id)}" data-outcome="${escapeHtml(draft.outcome || "")}" data-deduct="${draft.deduct}" ${!ready || busy ? "disabled" : ""}>${busy ? "처리 중" : "저장"}</button></div>
  </div>`;
}
