// 운동노트와 수업 기록 화면을 그리는 함수들.
//
// 전역과 DOM 을 참조한다. app.js 보다 먼저 로드되지만 호출은 그 뒤에
// 일어나므로 이름은 호출 시점에 해석된다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function renderMediaPreview(mediaItems = [], compact = false) {
  if (!mediaItems.length) return "";
  return `
    <div class="journal-media-grid ${compact ? "compact" : ""}">
      ${mediaItems
        .map((item, index) => {
          if (item.error) return `<p role="status">${escapeHtml(item.error)}</p>`;
          const url = journalMediaPreviewUrl(item.url);
          const isVideo = item.type?.startsWith("video") || /\.(mp4|mov|webm|m4v)$/i.test(item.name || "");
          const isImage = item.type?.startsWith("image") || /\.(jpg|jpeg|png|gif|webp)$/i.test(item.name || "");
          if (url && isVideo) {
            return `
              <figure class="journal-media-item video">
                <video data-journal-media-preview data-journal-media-index="${index}" src="${escapeHtml(url)}" controls playsinline preload="metadata"></video>
                <figcaption>${escapeHtml(item.name)}</figcaption>
              </figure>`;
          }
          if (url && isImage) {
            return `
              <figure class="journal-media-item image">
                <img data-journal-media-preview data-journal-media-index="${index}" src="${escapeHtml(url)}" alt="${escapeHtml(item.name)}" loading="lazy" />
                <figcaption>${escapeHtml(item.name)}</figcaption>
              </figure>`;
          }
          return `<div class="journal-media-item"><b class="media-chip">${escapeHtml(item.name)}</b><p role="status">${item.serverMediaId ? "저장된 첨부를 다시 확인하는 중입니다." : journalMediaUnavailableMessage()}</p></div>`;
        })
        .join("")}
    </div>`;
}

function renderJournalMode() {
  const modeSelect = $("#journalMode");
  const lessonOption = modeSelect?.querySelector('option[value="lesson"]');
  const hasLesson = memberLessons().length > 0;
  if (lessonOption) lessonOption.disabled = !hasLesson;
  if (!hasLesson && modeSelect?.value === "lesson") modeSelect.value = "practice";
  const mode = modeSelect?.value || "practice";
  const isLesson = mode === "lesson";
  if ($("#journalDate") && !$("#journalDate").value) $("#journalDate").value = localDateKey();
  $("#lessonJournalFields").hidden = !isLesson;
  $("#practiceJournalFields").hidden = isLesson;
  $("#saveJournal").textContent = isLesson ? "레슨 운동일지 저장" : "개인 운동일지 저장";
}

function renderLessonLogs() {
  syncConfirmationsFromCoach();
  syncPracticeFeedbackFromCoach();
  const pendingCount = state.lessonLogs.filter((log) => ["coach_pending", "uploading", "server_error"].includes(log.status)).length;
  const confirmedCount = state.lessonLogs.filter((log) => log.status === "confirmed").length;
  const latestLog = state.lessonLogs[0];
  if ($("#pendingNoteCount")) {
    $("#pendingNoteCount").textContent = pendingCount ? `대기 ${pendingCount}건` : confirmedCount ? `${confirmedCount}건` : "없음";
  }
  if ($("#lessonRecordNote")) {
    const latestDate = latestLog?.journalDate || (latestLog?.submittedAt ? latestLog.submittedAt.slice(0, 10) : "");
    $("#lessonRecordNote").textContent = latestLog ? latestDate : "";
  }
  const lessonItems = [...state.lessonLogs].sort((left, right) => {
    const leftKey = `${left.journalDate || ""} ${left.submittedAt || ""}`;
    const rightKey = `${right.journalDate || ""} ${right.submittedAt || ""}`;
    return rightKey.localeCompare(leftKey);
  });
  const lessonPage = normalizePage("lesson", lessonItems.length);
  const visibleLessonItems = paginateItems(lessonItems, lessonPage);
  $("#lessonLogs").innerHTML =
    visibleLessonItems
      .map(
        (log) => {
          const statusLabel = log.status === "confirmed"
            ? "피드백 완료"
            : log.status === "uploading"
              ? memberStatusLabel("coachRecord", "sync_pending", "동기화 대기")
              : log.status === "server_error"
                ? memberStatusLabel("coachRecord", "sync_failed", "동기화 실패")
                : memberStatusLabel("coachRecord", "writing", "작성 전");
          const dateLabel = log.journalDate || new Date(log.submittedAt || Date.now()).toISOString().slice(0, 10);
          const outcomeLabel = {
            completed: "수업 완료",
            no_show: "노쇼",
            absence: "불참",
            cancelled: "취소",
            holiday: "휴무",
          }[String(log.participantOutcome || "").toLowerCase()] || "수업";
          const deductionLabel = Number(log.deductedSessions) > 0 || log.ticketDeducted
            ? `${Math.max(1, Number(log.deductedSessions) || 1)}회 차감`
            : "차감 없음";
          const roundLabel = log.sessionRoundLabel || memberTicketSessionSnapshot(log).label;
          return `
            <button class="history-card compact-log summary-log ${log.status === "confirmed" ? "done" : "wait"}" type="button" data-open-journal-detail="${log.id}">
              <span class="summary-log-main">
                <strong>${lessonReviewTitle(log)}</strong>
                <small>${dateLabel} · ${log.lessonLabel} · ${roundLabel} · ${outcomeLabel} · ${deductionLabel}</small>
              </span>
              <span class="summary-log-status">${statusLabel}${log.feedbackRevised ? " · 수정됨" : ""}</span>
            </button>`;
        },
      )
      .join("") || memberEmptyState({
        title: "수업 피드백이 없습니다",
        reason: "수업이 완료되면 코치의 코멘트와 다음 커리큘럼이 여기에 표시됩니다.",
        action: { label: "다음 수업 확인", homeAction: "makeup", primary: false },
        compact: true,
      });
  renderListPager("lessonLogsPager", "lesson", lessonPage, lessonItems.length);
}

function renderPracticeLogs() {
  syncPracticeFeedbackFromCoach();
  if (!$("#practiceLogs")) return;
  const practiceItems = state.practiceLogs;
  const practicePage = normalizePage("practice", practiceItems.length);
  const visiblePracticeItems = paginateItems(practiceItems, practicePage);
  const readError = personalJournalListErrorMarkup();
  $("#practiceLogs").innerHTML = readError + (
    visiblePracticeItems
      .map((log) => {
        const mediaCount = normalizeMediaItems(log).length;
        const dateLabel = log.journalDate || log.date;
        const statusLabel = log.coachFeedback ? "코치 코멘트 있음" : log.feedbackStatus || "개인 기록";
        return `
          <button class="history-card compact-log summary-log done" type="button" data-open-journal-detail="${escapeHtml(log.id)}">
            <span class="summary-log-main">
              <strong>${escapeHtml(log.type)}</strong>
              <small>${escapeHtml(dateLabel)} · ${escapeHtml(statusLabel)}${mediaCount ? ` · 첨부 ${mediaCount}개` : ""}</small>
            </span>
            <span class="summary-log-status">상세 보기</span>
          </button>`;
      })
      .join("") || (readError ? "" : memberEmptyState({
        title: "개인 운동일지가 없습니다",
        reason: "운동한 날짜를 선택해 첫 기록을 남겨 보세요.",
        action: { label: "운동일지 작성", openJournal: state.selectedJournalDate || localDateKey() },
        compact: true,
      })));
  renderListPager("practiceLogsPager", "practice", practicePage, practiceItems.length);
}

function journalCalendarEntryLabel(dayEntries = [], hasLesson = false) {
  if (dayEntries.length > 1) return `${dayEntries.length}건`;
  return dayEntries[0]?.kind || (hasLesson ? "수업" : "");
}

function renderJournalCalendar() {
  clubSchedule.refresh();
  const target = $("#journalCalendar");
  if (!target) return;
  const todayValue = localDateKey();
  const selectedDate = normalizeJournalNavigationDate(state.selectedJournalDate) || todayValue;
  const monthValue = state.activeJournalMonth || selectedDate.slice(0, 7);
  const viewMode = normalizeJournalCalendarViewMode(state.journalCalendarViewMode);
  state.journalCalendarViewMode = viewMode;
  const [yearText, monthText] = monthValue.split("-");
  const year = Number(yearText);
  const monthIndex = Number(monthText) - 1;
  const dayCount = new Date(year, monthIndex + 1, 0).getDate();
  const firstWeekday = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const dateValues = viewMode === "week"
    ? journalWeekDateValues(selectedDate)
    : Array.from({ length: dayCount }, (_, index) => `${monthValue}-${String(index + 1).padStart(2, "0")}`);
  const visibleDates = new Set(dateValues);
  const query = (state.journalSearchQuery || "").trim();
  const entries = journalEntries();
  const lessonDates = new Set(entries.filter((entry) => entry.kind === "레슨" && visibleDates.has(entry.dateValue)).map((entry) => entry.dateValue));
  const entriesByDate = entries.reduce((map, entry) => {
    if (!visibleDates.has(entry.dateValue) || !journalMatchesSearch(entry, query)) return map;
    if (!map.has(entry.dateValue)) map.set(entry.dateValue, []);
    map.get(entry.dateValue).push(entry);
    return map;
  }, new Map());
  const weekdays = journalCalendarWeekdays.map((day) => `<b>${day}</b>`).join("");
  const emptyMarkup = viewMode === "month"
    ? Array.from({ length: firstWeekday }, () => `<span class="calendar-empty"></span>`).join("")
    : "";
  const daysMarkup = dateValues.map((dateValue) => {
    const [, dateMonth, dateDay] = dateValue.split("-").map(Number);
    const dayEntries = entriesByDate.get(dateValue) || [];
    const hasRecord = dayEntries.length > 0;
    const hasLesson = lessonDates.has(dateValue);
    const label = journalCalendarEntryLabel(dayEntries, hasLesson);
    const accessibleLabel = label || "기록 없음";
    const dayLabel = viewMode === "week" ? `${dateMonth}/${dateDay}` : String(dateDay);
    return `
      <button class="journal-day ${hasRecord ? "has-record" : ""} ${hasLesson ? "has-lesson" : ""} ${selectedDate === dateValue ? "is-selected" : ""} ${query && hasRecord ? "matches-search" : ""}" type="button" data-select-journal-date="${dateValue}" aria-label="${dateValue} ${accessibleLabel}">
        <strong>${dayLabel}</strong>
        ${label ? `<span>${label}</span>` : ""}
      </button>`;
  }).join("");
  target.classList.toggle("is-week-view", viewMode === "week");
  target.innerHTML = `<div class="calendar-weekdays">${weekdays}</div><div class="calendar-days ${viewMode === "week" ? "is-week-view" : ""}">${emptyMarkup}${daysMarkup}</div>`;
  const weekLabel = journalWeekRangeLabel(dateValues);
  const visiblePeriodLabel = viewMode === "week" ? weekLabel : `${year}년 ${monthIndex + 1}월`;
  const monthLabel = $("#journalMonthLabel");
  if (monthLabel) monthLabel.textContent = visiblePeriodLabel;
  const controlLabel = $("#journalCalendarControlLabel");
  if (controlLabel) controlLabel.textContent = visiblePeriodLabel;
  const monthPickerButton = $("#journalMonthPickerButton");
  if (monthPickerButton) monthPickerButton.setAttribute("aria-label", `${visiblePeriodLabel}, 연·월 선택`);
  const previousButton = $("#journalPrevMonth");
  const nextButton = $("#journalNextMonth");
  const periodUnit = viewMode === "week" ? "주" : "달";
  if (previousButton) {
    previousButton.setAttribute("aria-label", `이전 ${periodUnit}`);
    previousButton.title = `이전 ${periodUnit}`;
  }
  if (nextButton) {
    nextButton.setAttribute("aria-label", `다음 ${periodUnit}`);
    nextButton.title = `다음 ${periodUnit}`;
  }
  $$('[data-journal-calendar-view]').forEach((button) => {
    const active = button.dataset.journalCalendarView === viewMode;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  const jumpInput = $("#journalJumpDate");
  if (jumpInput && jumpInput.value !== selectedDate) jumpInput.value = selectedDate;
  const searchInput = $("#journalSearch");
  if (searchInput && searchInput.value !== query) searchInput.value = query;
  renderSelectedJournalDayPanel();
}

function renderJournalActivitySummary() {
  const target = $("#journalActivitySummary");
  if (!target) return;
  const items = journalActivityItems();
  target.innerHTML = journalActivityStatuses.map((definition) => {
    const matches = items.filter((item) => item.status === definition.key);
    return `
      <button class="journal-activity-chip" type="button" data-journal-activity-status="${definition.key}" ${matches.length ? "" : "disabled"}>
        <span>${definition.label()}</span>
        <strong>${matches.length}</strong>
      </button>`;
  }).join("");
}

function renderSelectedJournalCard(entry) {
  const statusText = entry.note && entry.note !== "개인 기록" ? entry.note : entry.kind === "레슨" ? "수업 기록" : "개인 기록";
  return `
    <article class="journal-selected-card ${entry.kind === "레슨" ? "lesson" : "practice"}">
      <div class="journal-selected-card-head">
        <span>${entry.kind}</span>
        <strong>${escapeHtml(entry.title)}</strong>
        <small>${escapeHtml(entry.subtitle || entry.dateLabel)}</small>
      </div>
      <div class="journal-selected-card-action">
        <span>${escapeHtml(statusText)}${entry.mediaNames?.length ? ` · 첨부 ${entry.mediaNames.length}개` : ""}</span>
        <button class="small-button" type="button" data-open-journal-detail="${escapeHtml(entry.id)}">내용 보기</button>
      </div>
    </article>`;
}

function personalJournalListErrorMarkup() {
  const owner = state.member?.profileId;
  if (!owner || !personalJournalReadError || personalJournalReadError.owner !== owner) return "";
  return `<p class="form-hint" role="alert" data-personal-journal-read-error>${escapeHtml(personalJournalReadError.message)}</p>`;
}

function renderPersonalJournalReadStatus() {
  const calendar = $("#journalCalendarDisclosure");
  if (!calendar) return;
  let node = $("#personalJournalReadStatus");
  if (!node) {
    node = document.createElement("p");
    node.id = "personalJournalReadStatus";
    node.className = "form-hint";
    node.setAttribute("role", "alert");
    calendar.before(node);
  }
  const owner = state.member?.profileId;
  const message = owner && personalJournalReadError && personalJournalReadError.owner === owner
    ? personalJournalReadError.message : "";
  node.textContent = message;
  node.hidden = !message;
}

function renderSelectedJournalDayPanel() {
  const target = $("#journalSelectedDayPanel");
  if (!target) return;
  renderPersonalJournalReadStatus();
  const selectedDate = state.selectedJournalDate || localDateKey();
  const dateLabel = new Date(`${selectedDate}T00:00:00`).toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "short" });
  const query = (state.journalSearchQuery || "").trim();
  const entries = selectedJournalEntries();
  const readError = personalJournalListErrorMarkup();
  target.innerHTML = `
    <div class="journal-selected-heading">
      <div>
        <strong>${dateLabel}</strong>
        <span>${query ? `"${query}" 검색 결과` : "선택한 날짜 기록"}</span>
      </div>
      <button class="small-button" type="button" data-journal-write-date="${selectedDate}">기록 추가</button>
    </div>
    <div class="journal-selected-list">
      ${entries.length ? entries.map(renderSelectedJournalCard).join("") : readError || clubSchedule.hasJournalEvent() ? "" : memberEmptyState({
        title: "이 날짜의 운동 기록이 없습니다",
        reason: "레슨 또는 개인운동 내용을 사진·영상과 함께 남길 수 있습니다.",
        compact: true,
      })}
    </div>`;
}

function personalJournalActionsMarkup(id) {
  const log = state.practiceLogs.find((item) => item.id === id);
  const owned = log?.personalOwnerVerified && log.personalOwnerId === state.member?.profileId;
  return owned ? `<div class="actions"><button type="button" class="small-button" data-edit-personal-journal="${escapeHtml(id)}">수정</button><button type="button" class="small-button" data-share-personal-journal="${escapeHtml(id)}">운동 종류 공유</button><button type="button" class="small-button" data-delete-personal-journal="${escapeHtml(id)}">삭제</button></div><p class="form-hint">공유에는 운동 종류만 포함됩니다. 본문·첨부·개인정보는 보내지 않습니다.</p>${log.mediaPending ? '<p>첨부 업로드가 완료되지 않았습니다. 수정에서 같은 파일을 다시 선택해 주세요.</p>' : ''}`
    : `<p>이전 앱에서 이 기기에만 저장된 기록입니다. 글과 날짜는 그대로 복구되며, 사진·영상 원본만 다시 선택해야 합니다.</p><div class="actions"><button type="button" class="small-button" data-recover-personal-journal="${escapeHtml(id)}">기록 복구</button></div>`;
}
