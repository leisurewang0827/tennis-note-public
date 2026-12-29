(function (root) {
  "use strict";

  function open({ trigger, showMove = false, read, add, restore, move, notify, refreshModal, minDate }) {
    const start = read();
    if (start.message) {
      notify(start.message);
      return;
    }
    if (document.getElementById("coachReleasedAbsenceActions")?.open) return;

    const dialog = document.createElement("dialog");
    if (typeof dialog.showModal !== "function") {
      notify("이 앱에서 불참 상세를 열 수 없습니다.");
      return;
    }
    dialog.id = "coachReleasedAbsenceActions";
    dialog.setAttribute("aria-labelledby", "coachReleasedAbsenceTitle");
    dialog.style.cssText = "width:min(100%,28rem);border:1px solid var(--line,GrayText);box-sizing:border-box;padding:16px 16px calc(12px + env(safe-area-inset-bottom));margin:auto auto 0;border-radius:16px 16px 0 0;color:var(--ink,CanvasText);background:var(--paper,Canvas);color-scheme:inherit;max-height:85vh;overflow:auto";
    dialog.innerHTML = `<header style="display:flex;justify-content:space-between;align-items:center;gap:8px">
      <h2 id="coachReleasedAbsenceTitle" style="margin:0;font-size:1.2rem">불참 수업 상세</h2>
      <button type="button" data-absence-close>닫기</button></header>
      <p><strong data-absence-member></strong><br><span data-absence-when></span></p>
      ${start.canAdd
        ? '<button type="button" class="approve-button" data-absence-new style="min-height:44px;width:100%">다른 회원 수업 등록</button>'
        : '<p role="status">이 시간에는 다른 회원의 수업을 등록할 수 없습니다.</p>'}
      <details class="coach-absence-manage"><summary>참석으로 되돌리기</summary>
        <p class="coach-absence-restore-note">원래 날짜와 시간에 다시 참석 처리합니다.</p>
        <button type="button" class="small-button" data-absence-restore style="min-height:44px;width:100%">다시 참석으로 변경</button></details>
      ${start.canMove ? `<details class="coach-absence-manage"><summary>다른 날짜로 변경</summary>
        <form class="lesson-edit-grid" data-move-open-absence>
          <label><span>변경할 날짜</span><input name="date" type="date" required></label>
          <label><span>변경할 시간</span><input name="time" type="time" step="600" required></label>
          <label class="wide"><span>변경 사유</span><input name="reason" minlength="2" maxlength="200" required></label>
          <button type="submit" class="small-button wide">변경 내용 확인</button>
        </form></details>` : ""}<p data-absence-status role="status"></p>`;
    dialog.querySelector("[data-absence-member]").textContent = start.slot.member || "회원";
    dialog.querySelector("[data-absence-when]").textContent = `${start.date} · ${start.time} · 불참`;
    const message = dialog.querySelector("[data-absence-status]");
    const form = dialog.querySelector("[data-move-open-absence]");
    if (form) {
      form.elements.date.min = minDate;
      form.onsubmit = async (event) => {
        event.preventDefault();
        const submit = form.querySelector("[type=submit]");
        if (submit.disabled) return;
        const current = read();
        if (current.message || !current.canMove) {
          message.textContent = current.message || "보강 상태를 다시 확인해 주세요.";
          return;
        }
        const { date, time, reason } = form.elements;
        const reasonText = reason.value.trim();
        if (reasonText.length < 2) {
          message.textContent = "변경 사유를 2자 이상 입력해 주세요.";
          return;
        }
        if (!root.confirm(`${current.date} ${current.time} → ${date.value} ${time.value}로 변경할까요?\n대기 중인 보강권은 같은 처리에서 종료됩니다.`)) return;
        submit.disabled = true;
        try {
          const saved = await move({
            target_entitlement_id: current.entitlement.id,
            expected_lesson_date: current.date,
            expected_start_time: current.time,
            target_lesson_date: date.value,
            target_start_time: time.value,
            target_reason: reasonText,
          });
          if (!saved?.ok) throw new Error("coach_absence_move_not_confirmed");
          dialog.close();
          notify(saved.refreshed ? "변경한 일정이 반영되었습니다." : "변경을 저장했습니다. 시간표를 새로고침해 확인해 주세요.");
        } catch (error) {
          const code = String(error?.payload?.message || error?.message || "");
          message.textContent = code.includes("target_time_occupied") || code.includes("absence_original_slot_occupied")
            ? "기존 시간이나 변경할 시간에 다른 수업이 있습니다."
            : code.includes("target_date_outside_ticket")
              ? "회원권 이용기간 밖의 날짜입니다."
              : "일정 변경을 완료하지 못했습니다. 보강 상태와 날짜를 확인해 주세요.";
        } finally {
          submit.disabled = false;
        }
      };
    }
    dialog.addEventListener("close", () => {
      dialog.remove();
      refreshModal();
      if (trigger?.isConnected) trigger.focus();
    }, { once: true });
    dialog.querySelector("[data-absence-close]").onclick = () => dialog.close();
    dialog.querySelector("[data-absence-restore]").onclick = () => {
      const current = read();
      if (current.message) {
        message.textContent = current.message;
        return;
      }
      dialog.close();
      void restore();
    };
    const addButton = dialog.querySelector("[data-absence-new]");
    if (addButton) addButton.onclick = () => {
      const current = read();
      if (current.message || !current.canAdd) {
        message.textContent = current.message || "이 시간에는 수업을 등록할 수 없습니다.";
        return;
      }
      dialog.close();
      add(current);
    };
    (trigger?.closest?.("#r4ScopedCoachApp, .coach-shell") || document.body).append(dialog);
    dialog.showModal();
    if (showMove && form) {
      form.closest("details").open = true;
      form.querySelector("input")?.focus();
    }
    refreshModal();
  }

  root.TennisNoteCoachAbsenceDialog = Object.freeze({ open });
})(window);
