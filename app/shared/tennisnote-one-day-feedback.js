(() => {
  "use strict";
  const mounted = new WeakMap();
  const drafts = new Map();
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function unmount(target) {
    mounted.get(target)?.();
    mounted.delete(target);
  }

  function mount({ target, bookingId, client, isCurrent, onSaved = () => {}, onClose = null }) {
    unmount(target);
    const actor = window.TennisNoteDataClient?.sessionSubject?.();
    let alive = true;
    const host = target.closest(".modal-card, .schedule-v2-editor-sheet");
    host?.classList.add("tn-one-day-feedback-host");
    const current = () => alive && target.isConnected && isCurrent()
      && actor && window.TennisNoteDataClient?.sessionSubject?.() === actor;
    mounted.set(target, () => { alive = false; host?.classList.remove("tn-one-day-feedback-host"); });
    target.innerHTML = "";
    const content = document.createElement("section");
    content.className = "schedule-edit-panel lesson-action-panel tn-one-day-feedback-panel";
    Object.assign(content.style, { display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "12px", minWidth: "0" });
    target.append(content);
    if (onClose) {
      const header = document.createElement("header");
      header.className = "wide lesson-detail-sheet-header";
      const title = document.createElement("strong"); title.textContent = "원데이 피드백";
      const close = document.createElement("button");
      close.type = "button"; close.className = "lesson-detail-sheet-close";
      close.style.minHeight = close.style.minWidth = "44px";
      close.textContent = "×"; close.setAttribute("aria-label", "수업 상세 닫기");
      close.addEventListener("click", (event) => { event.stopPropagation(); onClose(); });
      header.append(title, close); content.append(header);
    }
    const note = document.createElement("p");
    note.className = "wide";
    note.setAttribute("role", "status");
    note.textContent = "원데이 피드백을 확인하고 있습니다.";
    content.append(note);
    if (!uuid.test(bookingId || "") || !actor || !client?.rpc) {
      note.textContent = "현재 담당 권한을 확인할 수 없습니다. 화면을 다시 열어 주세요.";
      return;
    }
    const key = `${actor}:${bookingId}`;
    const valid = (value) => value?.bookingId === bookingId
      && /^[a-f0-9]{64}$/.test(value.bookingHash || "")
      && Number.isSafeInteger(value.revision) && value.revision >= 0
      && value.memberPublished === false && value.deductedSessions === 0;
    void (async () => {
      try {
        // The existing editor completes opening in the same event turn.
        await Promise.resolve();
        if (!current()) return;
        const record = await client.rpc("tn_one_day_feedback", { target_booking_id: bookingId });
        if (!current()) return;
        if (!valid(record)) throw new Error("unconfirmed");
        const draft = drafts.get(key) || {
          comment: record.coachComment, goal: record.nextGoal,
          operation: `one-day-feedback:${crypto.randomUUID()}`,
          bookingHash: record.bookingHash, revision: record.revision,
        };
        drafts.set(key, draft);
        const field = (labelText, value, maxLength, rows) => {
          const label = document.createElement("label");
          label.className = "lesson-required-field wide";
          Object.assign(label.style, { display: "grid", gap: "8px", minWidth: "0" });
          const title = document.createElement("span");
          title.textContent = labelText;
          const input = document.createElement("textarea");
          input.value = value || ""; input.maxLength = maxLength; input.rows = rows;
          Object.assign(input.style, { width: "100%", minHeight: "44px", boxSizing: "border-box", font: "inherit" });
          label.append(title, input); content.append(label);
          return input;
        };
        note.textContent = "직원용 원데이 기록 · 회원 공개와 회원권 차감 없음";
        const comment = field("수업 피드백 (공백 제외 20자 이상)", draft.comment, 500, 5);
        const goal = field("다음 연습", draft.goal, 200, 2);
        const button = document.createElement("button");
        button.type = "button"; button.className = "primary-button approve-button wide";
        button.style.minHeight = "44px";
        button.textContent = "저장하고 완료";
        const blocked = record.readOnly || !record.canComplete
          || draft.bookingHash !== record.bookingHash || draft.revision !== record.revision;
        button.disabled = blocked;
        comment.disabled = goal.disabled = record.readOnly;
        if (blocked) note.textContent = record.readOnly ? "종료된 예약은 수정할 수 없습니다."
          : !record.canComplete ? "수업이 끝난 뒤 저장할 수 있습니다."
          : "다른 변경이 확인됐습니다. 작성 내용을 보관하거나 최신 기록을 확인해 주세요.";
        if (blocked && !record.readOnly && record.canComplete) {
          const reload = document.createElement("button");
          reload.type = "button"; reload.style.minHeight = "44px";
          reload.textContent = "최신 기록 확인";
          reload.addEventListener("click", () => {
            if (!current() || !window.confirm("작성 중인 내용을 지우고 최신 원데이 기록을 불러올까요?") || !current()) return;
            drafts.delete(key);
            mount({ target, bookingId, client, isCurrent, onSaved, onClose });
          });
          content.append(reload);
        }
        // A finalized feedback revision is already saved; status is not inferred from the UI label.
        const alreadySaved = record.revision > 0 && Boolean(record.finalizedAt);
        let saveLocked = false;
        const updateSaveState = () => {
          const unchanged = String(draft.comment || "") === String(record.coachComment || "")
            && String(draft.goal || "") === String(record.nextGoal || "");
          button.disabled = blocked || saveLocked || (alreadySaved && unchanged);
          if (saveLocked) return;
          button.textContent = alreadySaved ? (unchanged ? "저장 완료" : "수정사항 저장") : "저장하고 완료";
          if (!blocked) note.textContent = alreadySaved && unchanged
            ? "이미 저장된 원데이 기록입니다 · 회원권 차감 없음"
            : "직원용 원데이 기록 · 회원 공개와 회원권 차감 없음";
        };
        const capture = () => { draft.comment = comment.value; draft.goal = goal.value; updateSaveState(); };
        updateSaveState();
        comment.addEventListener("input", capture); goal.addEventListener("input", capture);
        button.addEventListener("click", async () => {
          if (button.disabled || !current()) return;
          capture();
          if (button.disabled) return;
          if (draft.comment.replace(/\s/g, "").length < 20 || !draft.goal.trim()) {
            note.textContent = "피드백 20자 이상과 다음 연습을 입력해 주세요.";
            return;
          }
          saveLocked = true;
          button.disabled = comment.disabled = goal.disabled = true;
          try {
            const saved = await client.rpc("tn_save_one_day_feedback", {
              target_booking_id: bookingId, target_expected_booking_hash: draft.bookingHash,
              target_expected_revision: draft.revision, target_coach_comment: draft.comment,
              target_next_goal: draft.goal, target_operation_key: draft.operation,
            });
            if (!current()) return;
            if (!valid(saved) || saved.saved !== true) throw new Error("unconfirmed");
            const after = await client.rpc("tn_one_day_feedback", { target_booking_id: bookingId });
            if (!current()) return;
            if (!valid(after) || after.revision !== saved.revision || after.bookingHash !== saved.bookingHash
              || after.coachComment !== draft.comment.trim() || after.nextGoal !== draft.goal.trim()) throw new Error("unconfirmed");
            drafts.delete(key);
            note.textContent = "원데이 피드백 저장 완료 · 회원권 차감 없음";
            button.textContent = "저장 완료";
            onSaved(after);
          } catch {
            if (current()) note.textContent = "저장 결과를 확인하지 못했습니다. 다시 제출하지 말고 기록을 확인해 주세요.";
          }
        });
        content.append(button);
      } catch {
        if (current()) note.textContent = "원데이 피드백을 불러오지 못했습니다. 담당 권한과 연결 상태를 확인해 주세요.";
      }
    })();
  }
  window.TennisNoteOneDayFeedback = Object.freeze({ mount, unmount });
})();
