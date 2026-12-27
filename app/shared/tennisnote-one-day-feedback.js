(() => {
  "use strict";
  const mounted = new WeakMap();
  const drafts = new Map();
  let draftScope = null;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function unmount(target) {
    mounted.get(target)?.();
    mounted.delete(target);
    target?.querySelectorAll(".tn-feedback-history").forEach((history) => history.remove());
  }

  const rpcOptions = { requireCurrentSession: true, retryAuth: false };
  function sessionScope(client) {
    const session = client?.getSession?.();
    const actor = client?.sessionSubject?.(session);
    const token = session?.access_token;
    if (!actor || !token) return null;
    try {
      const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const id = JSON.parse(atob(payload)).session_id;
      if (uuid.test(id || "")) return `${actor}:${id}`;
    } catch {
      // Older sessions may lack a session_id. Bind those to the current token.
    }
    return token;
  }

  const element = (tag, value) => {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    return node;
  };

  function lessonHistoryRecord(item) {
    const row = element("article");
    const kinds = new Map([["regular", "정규"], ["makeup", "보강"], ["coupon", "쿠폰"], ["one_day", "원데이"]]);
    const title = element("strong", [item.lessonDate, kinds.get(item.scheduleKind) || "수업"].filter(Boolean).join(" · "));
    const text = element("p", item.coachComment || "저장된 피드백이 없습니다.");
    Object.assign(text.style, { whiteSpace: "pre-wrap", overflowWrap: "anywhere" });
    row.append(title, text);
    return row;
  }

  function historyDisclosure(target) {
    const details = element("details");
    details.className = "tn-feedback-history";
    Object.assign(details.style, {
      gridColumn: "1 / -1", paddingInline: "10px", background: "var(--paper, Canvas)",
      color: "var(--ink, CanvasText)", border: "1px solid var(--line, currentColor)", borderRadius: "6px",
    });
    const summary = element("summary", "지난 기록 보기");
    Object.assign(summary.style, { minHeight: "44px", paddingBlock: "12px", boxSizing: "border-box", cursor: "pointer", color: "inherit" });
    details.addEventListener("toggle", () => { summary.textContent = details.open ? "지난 기록 닫기" : "지난 기록 보기"; });
    const body = element("div");
    details.append(summary, body);
    target.append(details);
    return { details, body };
  }

  function mount({ target, bookingId, lessonDate = "", client, isCurrent, onSaved = () => {}, onClose = null }) {
    unmount(target);
    const dataClient = window.TennisNoteDataClient;
    const scope = sessionScope(dataClient);
    if (scope !== draftScope) {
      drafts.clear();
      draftScope = scope;
    }
    let alive = true;
    const host = target.closest(".modal-card, .schedule-v2-editor-sheet");
    host?.classList.add("tn-one-day-feedback-host");
    const current = () => alive && target.isConnected && isCurrent()
      && scope && sessionScope(dataClient) === scope;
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
    if (!uuid.test(bookingId || "") || !scope || !client?.rpc) {
      note.textContent = "현재 담당 권한을 확인할 수 없습니다. 화면을 다시 열어 주세요.";
      return;
    }
    const key = bookingId;
    const valid = (value) => value?.bookingId === bookingId
      && /^[a-f0-9]{64}$/.test(value.bookingHash || "")
      && Number.isSafeInteger(value.revision) && value.revision >= 0
      && typeof value.coachComment === "string" && typeof value.nextGoal === "string"
      && value.memberPublished === false && value.deductedSessions === 0;
    void (async () => {
      try {
        // The existing editor completes opening in the same event turn.
        await Promise.resolve();
        if (!current()) return;
        const record = await client.rpc("tn_one_day_feedback", { target_booking_id: bookingId }, rpcOptions);
        if (!current()) return;
        if (!valid(record)) throw new Error("unconfirmed");
        const draft = drafts.get(key) || {
          comment: record.coachComment,
          bookingHash: record.bookingHash, revision: record.revision,
        };
        drafts.set(key, draft);
        const { details: history, body: historyBody } = historyDisclosure(content);
        const currentLabel = element("strong", "이번 수업");
        function showRecord(value) {
          historyBody.replaceChildren(currentLabel, lessonHistoryRecord({
            lessonDate, scheduleKind: "one_day", coachComment: value.coachComment,
          }));
          if (value.nextGoal) {
            const goal = element("p", `이전에 저장된 다음 연습 · ${value.nextGoal}`);
            goal.style.overflowWrap = "anywhere";
            historyBody.append(goal);
          }
          historyBody.append(element("p", "확인할 수 있는 지난 회원 기록이 없습니다."));
        }
        showRecord(record);
        history.addEventListener("toggle", () => { if (history.open && !current()) historyBody.replaceChildren(); });
        note.textContent = "직원용 원데이 기록 · 회원 공개와 회원권 차감 없음";
        const label = element("label", "수업 피드백");
        label.className = "lesson-required-field wide";
        Object.assign(label.style, { display: "grid", gap: "8px", minWidth: "0" });
        const comment = element("textarea");
        comment.value = draft.comment || "";
        comment.maxLength = 500;
        comment.rows = 5;
        comment.required = true;
        Object.assign(comment.style, { width: "100%", minHeight: "44px", boxSizing: "border-box", font: "inherit" });
        label.append(comment);
        content.append(label);
        const button = element("button", "저장하고 완료");
        button.type = "button";
        button.className = "primary-button approve-button wide";
        button.style.minHeight = "44px";
        const check = element("button", "저장 결과 확인");
        check.type = "button";
        check.className = "ghost-button wide";
        check.style.minHeight = "44px";
        const reload = element("button", "최신 기록 불러오기");
        reload.type = "button";
        reload.className = "ghost-button wide";
        reload.style.minHeight = "44px";
        const alreadySaved = record.revision > 0 && Boolean(record.finalizedAt);
        let busy = false;
        let finished = false;
        let conflict = draft.bookingHash !== record.bookingHash || draft.revision !== record.revision;
        const blocked = record.readOnly || !record.canComplete;
        const updateSaveState = () => {
          const unchanged = alreadySaved && draft.comment.trim() === record.coachComment.trim();
          comment.readOnly = record.readOnly || busy || finished || Boolean(draft.pending);
          button.disabled = blocked || conflict || busy || finished || Boolean(draft.pending) || unchanged;
          button.textContent = finished || unchanged ? "저장 완료" : alreadySaved ? "수정사항 저장" : "저장하고 완료";
          check.hidden = !draft.pending || busy || finished;
          reload.hidden = !conflict || Boolean(draft.pending) || busy || finished;
        };
        if (record.readOnly) note.textContent = "종료된 예약은 수정할 수 없습니다.";
        else if (!record.canComplete) note.textContent = "수업이 끝난 뒤 저장할 수 있습니다.";
        else if (draft.pending) note.textContent = "이전 저장 결과를 먼저 확인해 주세요.";
        else if (conflict) note.textContent = "다른 변경이 확인됐습니다. 작성 내용은 그대로 있습니다.";
        comment.addEventListener("input", () => {
          draft.comment = comment.value;
          updateSaveState();
        });
        reload.addEventListener("click", () => {
          if (!current() || !window.confirm("작성 중인 내용을 지우고 최신 원데이 기록을 불러올까요?") || !current()) return;
          drafts.delete(key);
          mount({ target, bookingId, lessonDate, client, isCurrent, onSaved, onClose });
        });
        const persist = async (confirmOnly) => {
          busy = true;
          updateSaveState();
          const request = draft.pending;
          const read = () => client.rpc("tn_one_day_feedback", { target_booking_id: bookingId }, rpcOptions);
          try {
            if (confirmOnly) {
              const latest = await read();
              if (!current()) return;
              if (!valid(latest)) throw new Error("unconfirmed");
            }
            let saved = request.saved;
            if (!saved) {
              saved = await client.rpc("tn_save_one_day_feedback", request.parameters, rpcOptions);
              if (!valid(saved) || saved.saved !== true || saved.revision !== draft.revision + 1
                || saved.coachComment !== request.parameters.target_coach_comment.trim()
                || saved.nextGoal !== request.nextGoal) throw new Error("unconfirmed");
              request.saved = saved;
            }
            if (!current()) return;
            const after = await read();
            if (!current()) return;
            if (!valid(after)) throw new Error("unconfirmed");
            if (after.revision !== saved.revision || after.bookingHash !== saved.bookingHash
              || after.coachComment !== saved.coachComment || after.nextGoal !== saved.nextGoal) {
              if (after.revision >= saved.revision) {
                draft.pending = null;
                conflict = true;
                note.textContent = "저장 이후 다른 변경이 확인됐습니다. 최신 기록을 확인해 주세요.";
                return;
              }
              throw new Error("unconfirmed");
            }
            drafts.delete(key);
            draft.pending = null;
            finished = true;
            showRecord(after);
            note.textContent = "원데이 피드백 저장 완료 · 회원권 차감 없음";
            onSaved(after);
          } catch (error) {
            if (!current()) return;
            const code = error?.payload?.message || error?.message;
            if (!request.saved && ["one_day_feedback_revision_conflict", "one_day_feedback_booking_closed", "one_day_feedback_lesson_not_ended"].includes(code)) {
              draft.pending = null;
              conflict = true;
              note.textContent = "예약이나 기록이 바뀌었습니다. 작성 내용을 보관하거나 최신 기록을 확인해 주세요.";
            } else if (!request.saved && code === "one_day_feedback_detail_required") {
              draft.pending = null;
              note.textContent = "서버가 피드백을 받지 못했습니다. 작성 내용은 그대로 있습니다.";
            } else if (code === "one_day_feedback_staff_required" || error?.status === 401 || error?.status === 403) {
              note.textContent = "저장 결과를 확인할 수 없습니다. 담당 권한과 로그인을 확인해 주세요.";
            } else {
              note.textContent = "저장 결과를 확인하지 못했습니다. 저장 결과 확인을 눌러 주세요.";
            }
          } finally {
            busy = false;
            if (current()) updateSaveState();
          }
        };
        button.addEventListener("click", () => {
          if (button.disabled || !current()) return;
          draft.comment = comment.value;
          if (!draft.comment.trim() || [...draft.comment].length > 500) {
            note.textContent = "수업에서 관찰한 내용을 500자 이내로 입력해 주세요.";
            comment.focus();
            return;
          }
          draft.pending = {
            nextGoal: record.nextGoal,
            parameters: {
              target_booking_id: bookingId, target_expected_booking_hash: draft.bookingHash,
              target_expected_revision: draft.revision, target_coach_comment: draft.comment,
              target_next_goal: null, target_operation_key: `one-day-feedback:${crypto.randomUUID()}`,
            },
          };
          void persist(false);
        });
        check.addEventListener("click", () => {
          if (current() && draft.pending && !busy) void persist(true);
        });
        updateSaveState();
        content.append(button, check, reload);
      } catch {
        if (current()) note.textContent = "원데이 피드백을 불러오지 못했습니다. 담당 권한과 연결 상태를 확인해 주세요.";
      }
    })();
  }
  window.TennisNoteOneDayFeedback = Object.freeze({ mount, unmount });
})();
