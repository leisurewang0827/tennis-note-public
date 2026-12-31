// 운동일지와 수업 상세.
//
// bindEvents() 에서 본문 그대로 잘라 옮겼다. app.js 의 bindEvents() 가
// 이 함수들을 순서대로 부른다.

function bindJournalEvents() {
  $("#lessonLogs")?.addEventListener("click", event => {
    const trigger = event.target.closest("[data-records-next]");
    if (trigger) void openRecordsNextLesson(trigger);
  });
  const composer = $("#journalComposerSheet");
  // The sheet already tracks visualViewport.height. Subtracting keyboard
  // space twice moves the close button on blur, between press and release.
  composer?.style.setProperty("--tn-sheet-keyboard-offset", "0px");
  // The shared draft prompt is a body child. Keep it inside the same
  // visual viewport until the keyboard finishes dismissing.
  if (composer && !composer.querySelector("style[data-journal-prompt]")) {
    const style = document.createElement("style");
    style.dataset.journalPrompt = "";
    style.textContent = `
      body:has(#journalComposerSheet:not([hidden])) > .tn-unsaved-prompt {
        top: var(--tn-visual-viewport-offset-top, 0px);
        bottom: auto;
        height: var(--tn-visual-viewport-height, 100dvh);
        box-sizing: border-box;
        grid-template-rows: minmax(0, 1fr);
      }
      body:has(#journalComposerSheet:not([hidden])) > .tn-unsaved-prompt article {
        max-height: 100%;
        box-sizing: border-box;
        overflow-y: auto;
      }
      @media (orientation: landscape) and (max-height: 500px) {
        body:has(#journalComposerSheet:not([hidden])) > .tn-unsaved-prompt article {
          padding: 8px;
          gap: 4px;
        }
      }`;
    composer.append(style);
  }
  composer?.querySelector("[data-close-journal-composer]:not([data-tn-sheet-backdrop])")
    ?.addEventListener("mousedown", event => {
      // Keep focus through mouseup. The existing click guard owns draft confirmation.
      const field = document.activeElement;
      if (event.button === 0 && composer.contains(field) && field.matches("input,textarea,select")) {
        event.preventDefault();
      }
    });
  const revealField = () => {
    const field = document.activeElement;
    if (!composer || composer.hidden || !composer.contains(field) || !field.matches("input,textarea,select")) return;
    requestAnimationFrame(() => {
      if (document.activeElement === field && !composer.hidden) field.scrollIntoView({block:"nearest"});
    });
  };
  composer?.addEventListener("focusin", revealField);
  window.visualViewport?.addEventListener("resize", revealField);
  $("#journalDate")?.addEventListener("change", event => {
    const label = $("#journalComposerDateLabel");
    if (label) label.textContent = event.target.value ? journalDateLabel(event.target.value) : "날짜 선택";
  });
  $("#saveJournal").addEventListener("click", saveJournal);
  $("#journalMode").addEventListener("change", renderJournalMode);
  $("#openJournalComposer")?.addEventListener("click", () => openJournalComposer(localDateKey()));
  $("#lessonDetailSheet")?.addEventListener("click", (event) => {
    if (event.target.closest("[data-close-lesson-detail]")) {
      closeAppSheet("lessonDetailSheet");
      return;
    }
    const actionButton = event.target.closest("[data-lesson-detail-action]");
    if (actionButton) handleLessonDetailAction(actionButton.dataset.lessonDetailAction);
  });
  $("#sameDayAbsenceSheet")?.addEventListener("click", (event) => {
    if (event.target.closest("[data-close-same-day-absence]")) closeAppSheet("sameDayAbsenceSheet");
  });
  $("#submitSameDayAbsenceButton")?.addEventListener("click", () => void submitSameDayAbsence());
  $("#journalComposerSheet")?.addEventListener("click", (event) => {
    if (event.target.closest("[data-close-journal-composer]")) closeAppSheet("journalComposerSheet");
  });
  $("#journalPrevMonth")?.addEventListener("click", () => changeJournalCalendarPeriod(-1));
  $("#journalNextMonth")?.addEventListener("click", () => changeJournalCalendarPeriod(1));
  $("#journalTodayButton")?.addEventListener("click", returnJournalToToday);
  $$('[data-journal-calendar-view]').forEach((button) => {
    button.addEventListener("click", () => setJournalCalendarViewMode(button.dataset.journalCalendarView));
  });
  $("#journalMonthPickerButton")?.addEventListener("click", openJournalMonthPicker);
  $("#journalMonthPickerApply")?.addEventListener("click", applyJournalMonthPicker);
  $("#journalMonthPickerSheet")?.addEventListener("click", (event) => {
    if (event.target.closest("[data-close-journal-month-picker]")) closeJournalMonthPicker();
  });
  $("#journalMonthPickerSheet")?.addEventListener("change", () => setJournalMonthPickerStatus());
  $("#journalMonthPickerSheet")?.addEventListener("tennisnote:sheet-opened", () => {
    $("#journalMonthPickerButton")?.setAttribute("aria-expanded", "true");
  });
  $("#journalMonthPickerSheet")?.addEventListener("tennisnote:sheet-closed", () => {
    $("#journalMonthPickerButton")?.setAttribute("aria-expanded", "false");
  });
  $("#journalCalendarDisclosure")?.addEventListener("toggle", (event) => {
    if (event.isTrusted) event.currentTarget.dataset.userToggled = "true";
  });
  $("#journalSearch")?.addEventListener("input", (event) => {
    state.journalSearchQuery = event.target.value;
    renderJournalCalendar();
    saveSnapshot();
  });
  $("#journalJumpDate")?.addEventListener("change", (event) => selectJournalDate(event.target.value));
  $("#journalCalendar")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-select-journal-date]");
    if (button) selectJournalDate(button.dataset.selectJournalDate);
  });
  $("#journalActivitySummary")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-journal-activity-status]");
    if (button && !button.disabled) focusJournalActivity(button.dataset.journalActivityStatus);
  });
  $("#journalSelectedDayPanel")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-journal-write-date]");
    if (button) prepareJournalWriteDate(button.dataset.journalWriteDate);
  });
}

// M07: navigate to the existing read-only projection. Never create a live lesson from it.
function showLinkedScheduleM07(member, owner, branch, selection, stamp, report) {
  const panel = $('#scheduleView [data-joined-panel="schedule"]');
  const own = () => state.dataMode === "live" && state.member === member && member?.branchId === branch
    && !document.hidden && navigator.onLine !== false && memberOwnsSessionProfile(owner) && joinViewer769(owner);
  const matches = () => selection?.owner === owner.profileId && !!selection.id
    && selectedBranch06?.owner === owner.profileId && selectedBranch06.id === selection.id
    && recordsBranch() === selection.id;
  const saved = lastLinkedViewM03;
  const detailsFor = view => view?.panels?.find(([node]) => node === panel)?.[1];
  const sameView = view => view?.member === member && view.branch === branch && view.id === selection.id
    && view.owner?.authId === owner.authId && view.owner.profileId === owner.profileId
    && view.owner.client === owner.client;
  if (!panel || !own() || !matches() || selection !== selectedBranch06 || stamp !== joinRevision769
      || !sameView(saved) || !state.profile?.profileCompletedAt || purchaseFlowState().open
      || memberLinkedRecordStateM03() !== "linked") {
    report("연결된 수업을 다시 확인해 주세요.");
    return;
  }
  const previous = detailsFor(saved);
  const top = window.scrollY;
  const expected = stamp + 1;
  let done = false;
  const stop = () => {
    done = true;
    clearTimeout(timeout);
    observer.disconnect();
    document.removeEventListener("visibilitychange", stop);
    window.removeEventListener("pagehide", stop);
    window.removeEventListener("offline", stop);
  };
  const check = () => {
    if (done) return;
    if (!own() || activeMemberViewId() !== "scheduleView" || !panel.isConnected ||
        joinRevision769 !== expected || joinPaint769?.stamp !== expected) return stop();
    if (joinPaint769.loading) return;
    stop();
    // setView queued exactly one refreshJoin769. A transient failure may have restored the old node.
    const view = lastLinkedViewM03;
    const details = detailsFor(view);
    if (memberLinkedRecordStateM03() !== "linked" || !matches() || !sameView(view)
        || view === saved || !details || details === previous || panel.hidden || !panel.contains(details)) {
      if (details && panel.contains(details)) details.open = false;
      showToast("선택한 지점의 연결된 수업을 다시 확인해 주세요.");
      return;
    }
    details.open = true;
    details.querySelector("summary")?.focus({preventScroll:true});
    details.scrollIntoView({block:"nearest"});
    showToast("연결된 지점의 수업 기록을 펼쳤습니다.");
  };
  const observer = new MutationObserver(check);
  const timeout = setTimeout(stop, 15000);
  observer.observe(panel,{childList:true});
  document.addEventListener("visibilitychange", stop, {once:true});
  window.addEventListener("pagehide", stop, {once:true});
  window.addEventListener("offline", stop, {once:true});
  // Keep a restored read-only snapshot collapsed while the live link is rechecked.
  if (previous) previous.open = false;
  report("");
  try { navigateMemberView("scheduleView"); }
  catch (error) { stop(); throw error; }
  if (activeMemberViewId() !== "scheduleView") return stop();
  const clearBack = () => {
    back.disconnect();
    window.removeEventListener("pagehide",clearBack);
  };
  const back = new MutationObserver(() => {
    clearBack();
    stop();
    if (activeMemberViewId() !== "lessonLogView" || !own() || !matches()) return;
    requestAnimationFrame(() => {
      if (activeMemberViewId() !== "lessonLogView" || !own() || !matches()) return;
      $("#lessonLogs [data-records-next]")?.focus({preventScroll:true});
      window.scrollTo({top,behavior:"instant"});
    });
  });
  back.observe(document.body,{attributes:true,attributeFilter:["data-active-member-view"]});
  window.addEventListener("pagehide",clearBack,{once:true});
  queueMicrotask(check);
}

let recordsNextReading = false;
async function openRecordsNextLesson(trigger) {
  if (recordsNextReading) return;
  const member = state.member;
  const branch = member?.branchId;
  const live = state.dataMode === "live";
  const owner = live ? phoneVerificationOwner() : null;
  const current = () => member === state.member && branch === state.member?.branchId
    && activeMemberViewId() === "lessonLogView" && (!live || memberOwnsSessionProfile(owner));
  const report = text => {
    const out = $("#lessonLogs [data-records-next-status]");
    if (current() && out) { out.textContent = text; out.hidden = !text; }
  };
  if (!current()) return;
  const linkedStart = live && memberLinkedRecordStateM03() === "linked"
    ? {selection:selectedBranch06, stamp:joinRevision769} : null;
  recordsNextReading = trigger.disabled = true;
  try {
    report("다음 수업을 확인하고 있습니다.");
    if (live && (!await syncMemberLessonsFromServer(null, {recordsNext:true}) || !memberHomeScheduleAuthority())) {
      report("일정을 불러오지 못했습니다. 다시 확인해 주세요.");
      return;
    }
    if (!current()) return;
    const lesson = upcomingMemberLessons(1)[0];
    if (!lesson) {
      if (live && linkedStart) {
        showLinkedScheduleM07(member,owner,branch,linkedStart.selection,linkedStart.stamp,report);
        return;
      }
      if (live && ["linked","loading","error"].includes(memberLinkedRecordStateM03())) {
        report("연결된 수업을 다시 확인해 주세요.");
        return;
      }
      report("조회한 기간에 예정된 수업이 없습니다.");
      return;
    }
    if (!isOwnMemberScheduleLesson(lesson) || !lesson.id) {
      report("수업 정보를 다시 확인해 주세요.");
      return;
    }
    report("");
    const top = window.scrollY;
    const sheet = $("#lessonDetailSheet");
    openLessonDetailSheet(lesson.id, lesson.displaySegmentIds);
    if (!sheet || sheet.hidden) {
      report("수업 상세 정보를 불러오지 못했습니다.");
      return;
    }
    sheet.addEventListener("tennisnote:sheet-closed", () => requestAnimationFrame(() => {
      if (!current()) return;
      $("#lessonLogs [data-records-next]")?.focus({preventScroll:true});
      window.scrollTo({top,behavior:"instant"});
    }), {once:true});
  } catch {
    report("일정을 불러오지 못했습니다. 다시 확인해 주세요.");
  } finally {
    recordsNextReading = trigger.disabled = false;
  }
}
