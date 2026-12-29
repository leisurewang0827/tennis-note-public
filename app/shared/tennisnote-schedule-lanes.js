(function installTennisNoteScheduleLanes(globalScope) {
  "use strict";

  function coachIdentity(coach = {}) {
    coach = coach || {};
    return String(coach.roleId || coach.serverRoleId || coach.id || coach.name || "").trim();
  }

  function laneOrderValue(coach = {}, fallbackIndex = 0) {
    const candidates = [coach.laneOrder, coach.scheduleLaneOrder, coach.sortIndex];
    for (const candidate of candidates) {
      const value = Number(candidate);
      if (Number.isFinite(value)) return value;
    }
    return 1000 + Number(fallbackIndex || 0);
  }

  function sortByLaneOrder(coaches = []) {
    return [...coaches]
      .map((coach, index) => ({ coach, index }))
      .sort((left, right) => {
        const order = laneOrderValue(left.coach, left.index) - laneOrderValue(right.coach, right.index);
        if (order) return order;
        // The workspace array is the server contract. Preserve it when two
        // coaches share the default order so a shift change cannot swap lanes.
        if (left.index !== right.index) return left.index - right.index;
        const nameOrder = String(left.coach?.name || "").localeCompare(String(right.coach?.name || ""), "ko");
        if (nameOrder) return nameOrder;
        return coachIdentity(left.coach).localeCompare(coachIdentity(right.coach));
      })
      .map((item) => item.coach);
  }

  function assignStableLanes(groups = []) {
    const preferredLane = new Map();
    let laneCount = 0;
    const rows = groups.map((group = []) => {
      const active = sortByLaneOrder(group)
        .filter((coach, index, values) => (
          coachIdentity(coach)
          && values.findIndex((item) => coachIdentity(item) === coachIdentity(coach)) === index
        ));
      const lanes = Array(Math.max(active.length, laneCount)).fill(null);

      active
        .filter((coach) => preferredLane.has(coachIdentity(coach)))
        .sort((left, right) => preferredLane.get(coachIdentity(left)) - preferredLane.get(coachIdentity(right)))
        .forEach((coach) => {
          const lane = preferredLane.get(coachIdentity(coach));
          if (lane < lanes.length && !lanes[lane]) lanes[lane] = coach;
        });

      active.filter((coach) => !lanes.includes(coach)).forEach((coach) => {
        let lane = lanes.findIndex((item) => !item);
        if (lane < 0) {
          lane = lanes.length;
          lanes.push(null);
        }
        lanes[lane] = coach;
      });

      const occupiedLaneCount = lanes.reduce((max, coach, lane) => (coach ? Math.max(max, lane + 1) : max), 0);
      laneCount = Math.max(laneCount, occupiedLaneCount);
      if (active.length > 1) {
        active.forEach((coach) => {
          const identity = coachIdentity(coach);
          const lane = lanes.findIndex((item) => coachIdentity(item) === identity);
          preferredLane.set(identity, lane);
        });
      }

      return lanes;
    });

    return {
      laneCount: Math.max(1, laneCount),
      preferredLane,
      rows: rows.map((row) => Array.from({ length: Math.max(1, laneCount) }, (_, lane) => row[lane] || null)),
    };
  }

  // 이동 이력에는 이름이 없다. 원래 칸에는 최종 수업의 표시명만 붙이고 수업 목록은 합치지 않는다.
  async function resolveMoveOrigins(moves, workspace, { branchId, from, to, coachRoleId, readDay }) {
    const rows = moves.map((move) => ({ ...move, originLabel: "" }));
    if (!branchId || workspace?.branchId !== branchId || (coachRoleId
      && (!workspace.actor?.userId || workspace.actor.coachRoleId !== coachRoleId))) return rows;
    const missing = new Map();
    const match = (move, source) => {
      if (source?.branchId !== branchId || !Array.isArray(source.lessons)) return;
      if (coachRoleId && (source.actor?.coachRoleId !== coachRoleId
        || source.actor?.userId !== workspace.actor?.userId)) return;
      const matches = source.lessons.filter((lesson) => lesson.id === move.lesson_id
        && lesson.coachRoleId === move.coach_role_id
        && lesson.lessonDate === move.current_lesson_date
        && String(lesson.startTime || "").slice(0, 5) === move.current_start_time.slice(0, 5)
        && ["scheduled", "pending_change", "completed"].includes(lesson.status));
      if (matches.length !== 1) return;
      const lesson = matches[0];
      if (coachRoleId && (lesson.permissions?.canProcess === false
        || (lesson.substitute?.coachRoleId || lesson.coachRoleId) !== coachRoleId)) return;
      if (!Array.isArray(lesson.participants)) return;
      const names = lesson.participants.map((item) => String(item?.name || "").trim()).filter(Boolean);
      if (names.length === 1 && lesson.participants.length === 1) move.originLabel = names.join(" · ") + " · 이동";
    };
    for (const move of rows) {
      const date = move.current_lesson_date;
      if (!move.lesson_id || !move.coach_role_id || !["approved", "auto_approved"].includes(move.status)
        || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}/.test(move.current_start_time)
        || !(move.original_lesson_date >= from && move.original_lesson_date <= to)) continue;
      match(move, workspace);
      if (move.originLabel || (date >= from && date <= to)) continue;
      if (!missing.has(date)) missing.set(date, []);
      missing.get(date).push(move);
    }
    await Promise.all([...missing].map(async ([date, group]) => {
      let result;
      try { result = await readDay(date); } catch { return; }
      for (const move of group) match(move, Array.isArray(result) ? result[0] : result);
    }));
    return rows;
  }

  // Scoped to the active staff calendar. Reasons are fetched only after a tap.
  const originTypes = { auto_approved: "회원 자동 변경", approved: "회원 요청 승인", coach: "코치 변경", admin: "관리자 변경", absence: "불참", cancelled: "취소" };
  let activeOrigins;
  let originDialog;
  const originTime = (date, time) => date && time ? date.slice(5).replace("-", "/") + " " + time.slice(0, 5) : "일정 없음";
  const cancellationDeduction = count => count === 0 ? "차감 없음" : Number.isFinite(count) ? `${count}회 차감` : "차감 내역 미확인";
  const originTimestamp = value => new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "short", timeStyle: "short", timeZone: "Asia/Seoul",
  }).format(new Date(value));
  const sameOrigin = (row, day, time, role) => row.original_lesson_date === day
    && row.original_start_time.slice(0, 5) === time && row.coach_role_id === role;

  async function readOriginRows(read, valid) {
    if (!valid()) return null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const rows = await read();
        return valid() && Array.isArray(rows) ? rows : null;
      } catch (error) {
        const temporary = [408, 429, 500, 502, 503, 504].includes(error?.status)
          || ["server_request_timeout", "server_connection_failed", "server_response_invalid", "57014"].includes(error?.code);
        if (!temporary || !valid()) return null;
      }
    }
    return null;
  }

  function useOrigins(rows, read, valid, staff = {}) {
    if (typeof document === "undefined") return;
    if (activeOrigins) document.removeEventListener("click", activeOrigins.open, true);
    originDialog?.close();
    // An event may be repeated by a read, but distinct participants and moves must survive.
    const seen = new Set();
    const records = (Array.isArray(rows) ? rows : []).filter(r => {
      if (!r?.event || !r.name || !r.original_start_time || !originTypes[r.kind]) return false;
      const key = JSON.stringify([r.event, r.lesson_id, r.kind, r.coach_role_id, r.original_lesson_date, r.original_start_time, r.name]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    // A week can render thousands of cells. Recheck the session once per synchronous render,
    // and independently on every detail request and response.
    let checked;
    const validForRender = () => {
      if (!records.length) return false;
      if (checked === undefined) {
        checked = Boolean(valid());
        queueMicrotask(() => { checked = undefined; });
      }
      return checked;
    };
    const scope = { records, validForRender, open: async (event) => {
      const button = event.target.closest?.("[data-tn-origin]");
      if (!button) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const row = records[Number(button.dataset.tnOrigin)];
      if (!row || row.event !== button.dataset.originEvent || !valid()) return;
      const dialog = document.createElement("dialog");
      dialog.className = "tn-origin-dialog";
      dialog.setAttribute("aria-label", "수업 이력");
      const line = (tag, text, parent = dialog) => {
        const el = document.createElement(tag);
        el.textContent = text;
        parent.append(el);
        return el;
      };
      const close = line("button", "닫기");
      close.type = "button";
      close.onclick = () => dialog.close();
      const current = () => valid() && scope === activeOrigins && dialog.open && button.isConnected;
      const cell = button.closest(".tn-origin-cell");
      const group = button.dataset.originIndexes.split(",").map(i => records[Number(i)]).filter(Boolean);
      const name = line("h2", row.name);
      const body = line("div", "");
      const status = line("p", "변경 내역을 확인하고 있습니다.");
      status.setAttribute("role", "status");
      let saving = false;
      let sequence = 0;
      dialog.oncancel = event => { if (saving) event.preventDefault(); };
      const leave = run => {
        if (!current() || saving) return;
        returnFocus = false;
        dialog.close();
        run();
      };
      const action = (parent, label, run, primary = false) => {
        const el = line("button", label, parent);
        el.type = "button";
        if (primary) el.className = "tn-primary";
        el.onclick = () => { if (current() && !saving) run(); };
        return el;
      };
      const messages = {
        occupied: "원래 시간에 다른 수업, 원데이 또는 예정된 정규 수업이 있습니다.",
        closed: "휴무 또는 근무 시간 외에는 복원할 수 없습니다.",
        past: "복원할 시간이 이미 지났습니다.",
        latest_member_move_required: "직전 변경 상태가 달라졌어요. 시간표를 새로 열어 주세요.",
        lesson_locked: "이미 시작했거나 완료된 수업 또는 변경 대기 중인 수업입니다.",
        ticket: "회원권 상태와 기간을 확인해 주세요.",
        linked_lesson: "연결된 수업이나 대체 코치 배정을 먼저 확인해 주세요.",
        absence_locked: "현재 불참 처리 상태에서는 참석으로 되돌릴 수 없습니다.",
        makeup_booked: "보강 예약을 먼저 취소해야 이 수업의 불참을 되돌릴 수 있습니다.",
        forbidden: "담당 코치 또는 관리자만 복원할 수 있습니다.",
        stale: "일정이 달라졌습니다. 시간표를 새로고침해 주세요.",
      };
      const errorMessage = error => {
        const code = String(error?.payload?.message || error?.message || "");
        return messages[code.replace(/^origin_/, "")] || "저장 상태를 확인할 수 없습니다. 시간표를 새로고침해 주세요.";
      };
      const display = async selected => {
        const seq = ++sequence;
        const fresh = () => current() && seq === sequence;
        body.replaceChildren();
        name.textContent = selected.name;
        status.textContent = "변경 내역을 확인하고 있습니다.";
        const absence = selected.kind === "absence";
        const cancelled = selected.kind === "cancelled";
        const original = originTime(selected.original_lesson_date, selected.original_start_time);
        const latest = absence && !selected.current_lesson_date ? "불참" : originTime(selected.current_lesson_date, selected.current_start_time);
        const request = (method, proof) => staff.rpc(method, {
          target_lesson_id: selected.lesson_id, target_event: selected.event,
          target_origin_date: selected.original_lesson_date, target_admin_view: staff.admin === true, expected_proof: proof,
        });
        const field = (list, label, value) => { line("dt", label, list); line("dd", value, list); };
        try {
          const result = await read(selected.event);
          if (!fresh()) return;
          const match = result?.find(item => ["event","lesson_id","kind","name","coach_role_id","original_lesson_date",
            "original_start_time","current_lesson_date","current_start_time"].every(key => item[key] === selected[key]));
          const step = match?.history?.find(item => item.selected);
          if (!step) throw Error("origin_stale");
          const destinationAbsence = match.destination_absence === true;
          const lastStep = match.history[match.history.length - 1];
          const undoLast = !absence && !cancelled && match.history.length > 1 && lastStep === step
            && match.history.every(({ kind }) => kind === "approved" || kind === "auto_approved");
          const method = undoLast ? "tn_schedule_v2_undo_last_move" : "tn_schedule_v2_restore_origin";
          const restoreTarget = undoLast ? lastStep : match.history[0];
          const requestedTime = originTime(restoreTarget.date, restoreTarget.time);
          status.textContent = "";
          if (group.length > 1) {
            const choices = line("div", "", body);
            choices.className = "tn-origin-choices";
            for (const entry of group) action(choices, entry.name + " · " + originTypes[entry.kind], () => display(entry)).disabled = entry === selected;
          }
          line("strong", cancelled ? "취소" : absence ? "불참" : "변경 확정", body);
          const info = line("dl", "", body);
          field(info, absence || cancelled ? "수업 시간" : "선택한 이전 시간", original);
          if (cancelled) {
            if (match.cancelled_at && Number.isFinite(Date.parse(match.cancelled_at))) {
              field(info, "취소 시각", originTimestamp(match.cancelled_at));
            }
            field(info, "차감", cancellationDeduction(match.deducted_sessions));
          } else {
            field(info, destinationAbsence ? "이동한 시간" : "현재 일정", latest);
            if (destinationAbsence) field(info, "이동한 수업 상태", "불참 처리됨");
            if (!absence && !destinationAbsence) field(info, "복원 대상", requestedTime);
          }
          field(info, "사유", step.reason?.trim() || "미입력");
          if (match.linked) field(info, "함께 이동", match.linked);
          const restorations = Array.isArray(match.restore_history) ? match.restore_history : [];
          if (!cancelled) {
            const history = line("details", "", body);
            line("summary", "전체 이력 보기", history);
            for (const h of [...restorations, ...match.history]) {
              const block = line("article", "", history);
              if (h.selected) block.className = "is-selected";
              const action = h.kind === "restored" ? "최초 시간으로 복원 완료"
                : h.kind === "last_move_undone" ? "직전 변경 취소 완료" : originTypes[h.kind] || "변경";
              line("strong", action, block);
              line("p", originTime(h.date,h.time) + (h.toDate ? " → " + originTime(h.toDate,h.toTime) : ""), block);
              if (h.selected || h.reason) line("p", "사유 · " + (h.reason?.trim() || "미입력"), block);
            }
          }
          const actions = line("div", "", body);
          actions.className = "tn-history-actions";
          const target = cell.querySelector("[data-v2-origin-add], [data-coach-add-lesson]");
          const options = staff.actions?.(selected, cell, button) || {};
          const add = "add" in options ? options.add : (target && !target.disabled ? () => target.click() : null);
          const addButton = action(actions, "다른 회원 수업 등록", () => leave(add), true);
          addButton.disabled = !add;
          if (!cancelled && options.move) action(actions, "다른 날짜로 변경", () => leave(options.move));
          if (!cancelled && options.record) action(actions, "수업 기록 보기", () => leave(options.record));
          if (!add) line("p", "이 시간에는 새 수업을 등록할 수 없습니다.", body);
          if (cancelled || destinationAbsence) return;
          const restore = action(actions, undoLast ? "직전 변경 취소" : absence ? "불참 취소" : "최초 시간으로 복원", () => confirmRestore());
          restore.disabled = true;
          if (!staff.rpc) { status.textContent = messages.forbidden; return; }
          const preview = await request(method, null);
          if (!fresh()) return;
          if (!preview || preview.event !== selected.event || (preview.currentDate || "") !== (selected.current_lesson_date || "")
            || (preview.currentTime || "") !== (selected.current_start_time || "")) throw Error("origin_stale");
          const destination = originTime(preview.date, preview.time);
          if (preview.date !== restoreTarget.date || preview.time?.slice(0, 5) !== restoreTarget.time?.slice(0, 5)) throw Error("origin_stale");
          if (!preview.allowed || !preview.proof) {
            if (preview.reason === "past" && absence) {
              restore.remove();
              status.textContent = `${destination}은 이미 지났어요.`
                + (match.makeup_available ? " 보강 1회가 남아 있어요. 미래의 빈 시간에 보강을 등록할 수 있습니다." : "");
            } else {
              status.textContent = messages[preview.reason] || messages.stale;
            }
            return;
          }
          const returnsSession = absence && preview.reversedSessions === 1;
          if (returnsSession) status.textContent = "불참을 취소하면 차감한 1회가 돌아갑니다.";

          function confirmRestore() {
            if (!fresh() || !preview?.allowed || !preview.proof) return;
            status.textContent = "";
            body.replaceChildren();
            name.textContent = "복원 내용 확인";
            line("strong", selected.name, body);
            const info = line("dl", "", body);
            field(info, "현재 일정", latest);
            field(info, "복원할 시간", destination);
            const absenceMessage = preview.booked
              ? "예약한 보강을 취소하고 원래 수업에 참석합니다."
              : returnsSession
                ? "원래 수업을 되살리고 차감한 1회를 돌려줍니다."
                : `${destination} 수업을 다시 잡고 보강 대기를 취소합니다.`;
            line("p", absence ? absenceMessage
              : undoLast ? "마지막 변경을 취소하고 직전 시간으로 돌아갑니다." : "최초 시간으로 돌아갑니다.", body);
            const bar = line("div", "", body);
            bar.className = "tn-history-actions";
            const submit = action(bar, "복원 확인", async () => {
              if (!fresh()) return;
              saving = close.disabled = submit.disabled = back.disabled = true;
              status.textContent = "복원 중입니다.";
              try {
                const result = await request(method, preview.proof);
                if (!fresh()) return;
                if (result?.ok !== true || result.lessonId !== selected.lesson_id || result.date !== preview.date || result.time?.slice(0, 5) !== preview.time?.slice(0, 5)) throw Error("origin_stale");
                returnFocus = false;
                dialog.close();
                await staff.refresh();
              } catch (error) {
                if (fresh()) status.textContent = errorMessage(error);
              } finally {
                saving = close.disabled = back.disabled = false;
              }
            }, true);
            const back = action(bar, "상세로 돌아가기", () => display(selected));
            dialog.scrollTop = 0;
            back.focus({ preventScroll: true });
          }
          restore.disabled = false;
        } catch (error) {
          if (fresh()) status.textContent = errorMessage(error);
        }
      };



      document.body.append(dialog);
      originDialog = dialog;
      const guard = () => { if (!button.isConnected || !valid()) dialog.close(); };
      window.addEventListener("storage", guard);
      window.addEventListener("focus", guard);
      const watch = new MutationObserver(() => { if (!button.isConnected) dialog.close(); });
      watch.observe(document.body, { childList: true, subtree: true });
      const viewport = window.visualViewport;
      const fitVisibleViewport = () => {
        if (!viewport || viewport.scale <= 1) {
          dialog.style.removeProperty("inset");
          dialog.style.removeProperty("width");
          dialog.style.removeProperty("max-height");
          dialog.style.removeProperty("margin");
          return;
        }
        const width = Math.min(380, viewport.width - 24);
        dialog.style.inset = `${viewport.offsetTop + 12}px auto auto ${viewport.offsetLeft + (viewport.width - width) / 2}px`;
        dialog.style.width = `${width}px`;
        dialog.style.maxHeight = `${viewport.height - 24}px`;
        dialog.style.margin = "0";
      };
      viewport?.addEventListener("resize", fitVisibleViewport);
      viewport?.addEventListener("scroll", fitVisibleViewport);
      let returnFocus = true;
      dialog.onclose = () => {
        watch.disconnect();
        viewport?.removeEventListener("resize", fitVisibleViewport);
        viewport?.removeEventListener("scroll", fitVisibleViewport);
        window.removeEventListener("storage", guard);
        window.removeEventListener("focus", guard);
        dialog.remove();
        if (originDialog === dialog) originDialog = null;
        if (returnFocus && button.isConnected) button.focus({ preventScroll: true });
      };
      dialog.showModal();
      fitVisibleViewport();
      await display(row);
    } };
    activeOrigins = scope;
    if (records.length) document.addEventListener("click", scope.open, true);
  }

  function originsAt(day, time, role, lessonId) {
    if (!activeOrigins?.validForRender()) return [];
    return activeOrigins.records.filter(row => sameOrigin(row, day, time, role)
      && (!lessonId || (row.lesson_id === lessonId && (row.kind === "absence" || row.kind === "cancelled"))));
  }

  function originTracks(times, dates, normal, visible) {
    if (!activeOrigins?.validForRender()) return "";
    // A minute must have one scale across the rail, every lane and weekly hit testing.
    const present = activeOrigins.records.some(r => dates.includes(r.original_lesson_date)
      && times.includes(r.original_start_time.slice(0, 5)) && visible(r));
    return present ? times.map(() => normal).join(" ") : "";
  }

  function originSlot(rows, style, control, escape, occupied = false, group = false, restorable = false) {
    if (!rows.length) return control;
    const row = rows[0];
    const indexes = rows.map(item => activeOrigins.records.indexOf(item));
    const names = [...new Set(rows.map(item => item.name))].join(" · ");
    const absence = row.kind === "absence";
    const cancelled = row.kind === "cancelled";
    const final = originTime(row.current_lesson_date, row.current_start_time);
    const availability = restorable || control.includes("data-restore-absence-id=") || control.includes("data-coach-add-lesson") || control.includes("data-v2-origin-add");
    const caption = cancelled ? "취소 · " + cancellationDeduction(row.deducted_sessions)
      : absence ? (row.current_lesson_date ? "불참 · 보강 예약" : (row.makeup_available ?? availability) ? "불참 · 보강 확인 필요" : "불참")
      : row.original_start_time.slice(0, 5) + " → " + final + (row.destination_absence ? " · 불참" : "");
    const detail = names + " · " + (absence || cancelled ? caption : originTypes[row.kind] + " · " + caption);
    // 표시용 구분점에서만 줄바꿈한다. 신청자·참가자 관계는 서버에서만 판단한다.
    const wrap = rows.length === 1 && ["approved", "auto_approved"].includes(row.kind) && names.includes("·");
    const heading = wrap
      ? `<strong class="tn-move-names">${names.split("·").map(part => escape(part)).join("·<wbr>")}</strong>`
      : `<strong>${escape(names)}</strong>`;
    return `<div class="tn-origin-cell tn-history-cell${occupied ? " with-lesson" : ""}${restorable ? " is-restorable" : ""}" style="${style}">
      <div hidden inert class="tn-history-source">${control}</div>
      <button type="button" class="tn-history-trigger" data-tn-origin="${indexes[0]}" data-origin-indexes="${indexes.join(",")}" data-origin-event="${escape(row.event)}" aria-haspopup="dialog" aria-label="${escape(detail)}">${heading}<span>${escape(caption)}</span></button>
    </div>`;
  }



  const api = {
    readOriginRows, useOrigins, originsAt, originTracks, originSlot,
    resolveMoveOrigins,
    assignStableLanes,
    coachIdentity,
    laneOrderValue,
    sortByLaneOrder,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  globalScope.TennisNoteScheduleLanes = api;
})(typeof window !== "undefined" ? window : globalThis);
