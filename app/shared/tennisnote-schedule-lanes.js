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
  const originTypes = { auto_approved: "회원 자동 변경", approved: "회원 요청 승인", coach: "코치 변경", admin: "관리자 변경", absence: "불참" };
  let activeOrigins;
  let originDialog;
  const originTime = (date, time) => date && time ? date.slice(5).replace("-", "/") + " " + time.slice(0, 5) : "일정 없음";
  const sameOrigin = (row, day, time, role) => row.original_lesson_date === day
    && row.original_start_time.slice(0, 5) === time && row.coach_role_id === role;

  function useOrigins(rows, read, valid, detailActions) {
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
      dialog.setAttribute("aria-label", "일정 변경 내역");
      const line = (tag, text, parent = dialog) => {
        const el = document.createElement(tag);
        el.textContent = text;
        parent.append(el);
        return el;
      };
      const close = line("button", "닫기");
      close.type = "button";
      close.onclick = () => dialog.close();
      line("h2", row.name + " · " + originTypes[row.kind]);
      line("p", "원래 시간 " + originTime(row.original_lesson_date, row.original_start_time));
      line("p", "최종 시간 " + originTime(row.current_lesson_date, row.current_start_time));
      // Only the original, still-authorized card may supply actions.
      const actions = detailActions?.(row, button) || [];
      if (actions.length) {
        const bar = line("div", "");
        bar.className = "tn-origin-actions";
        for (const { label, target } of actions) {
          const action = line("button", label, bar);
          action.type = "button";
          action.disabled = target.disabled;
          action.onclick = () => {
            if (!dialog.open || !button.isConnected || !target.isConnected || target.disabled
              || scope !== activeOrigins || !valid()) return dialog.close();
            returnFocus = false;
            dialog.close();
            target.click();
          };
        }
      }
      const status = line("p", "변경 내역을 확인하고 있습니다.");
      status.setAttribute("role", "status");
      document.body.append(dialog);
      originDialog = dialog;
      const guard = () => { if (!button.isConnected || !valid()) dialog.close(); };
      window.addEventListener("storage", guard);
      window.addEventListener("focus", guard);
      const watch = new MutationObserver(() => { if (!button.isConnected) dialog.close(); });
      watch.observe(document.body, { childList: true, subtree: true });
      let returnFocus = true;
      dialog.onclose = () => {
        watch.disconnect();
        window.removeEventListener("storage", guard);
        window.removeEventListener("focus", guard);
        dialog.remove();
        if (originDialog === dialog) originDialog = null;
        if (returnFocus && button.isConnected) button.focus({ preventScroll: true });
      };
      dialog.showModal();
      try {
        const result = await read(row.event);
        if (!valid() || scope !== activeOrigins || !dialog.open) return dialog.close();
        const match = result?.find(item => item.event === row.event && item.lesson_id === row.lesson_id
          && item.kind === row.kind && item.name === row.name && item.coach_role_id === row.coach_role_id
          && item.original_lesson_date === row.original_lesson_date && item.original_start_time === row.original_start_time
          && item.current_lesson_date === row.current_lesson_date && item.current_start_time === row.current_start_time);
        if (!match?.history?.some(step => step.selected)) throw Error("stale");
        status.textContent = match.linked ? "같은 요청으로 함께 이동 · " + match.linked : "확인된 이력";
        for (const step of match.history) {
          const block = line("article", "");
          if (step.selected) block.className = "is-selected";
          line("strong", (step.selected ? "선택한 기록 · " : "") + originTypes[step.kind], block);
          line("p", originTime(step.date, step.time) + (step.toDate ? " → " + originTime(step.toDate, step.toTime) : ""), block);
          line("p", step.reason?.trim() ? "사유 · " + step.reason.trim() : "사유 미입력", block);
        }
      } catch {
        status.textContent = "변경 내역을 확인할 수 없습니다. 시간표를 새로고침해 주세요.";
      }
    } };
    activeOrigins = scope;
    if (records.length) document.addEventListener("click", scope.open, true);
  }

  function originsAt(day, time, role, lessonId) {
    if (!activeOrigins?.validForRender()) return [];
    return activeOrigins.records.filter(row => sameOrigin(row, day, time, role)
      && (!lessonId || (row.lesson_id === lessonId && row.kind === "absence")));
  }

  function originTracks(times, dates, normal, visible) {
    if (!activeOrigins?.validForRender()) return "";
    // A minute must have one scale across the rail, every lane and weekly hit testing.
    const present = activeOrigins.records.some(r => dates.includes(r.original_lesson_date)
      && times.includes(r.original_start_time.slice(0, 5)) && visible(r));
    return present ? times.map(() => normal).join(" ") : "";
  }

  function originReasons(rows, escape, group = false, restorable = false) {
    return rows.map(row => {
      const label = row.name + (restorable ? " · 불참 사유 및 원래 수업 복원" : " · 불참 사유 및 내역");
      return `<button type="button" class="tn-origin-reason" data-tn-origin="${activeOrigins.records.indexOf(row)}" data-origin-event="${escape(row.event)}" aria-haspopup="dialog" aria-label="${escape(label)}">${group || rows.length > 1 ? escape(row.name) + " " : ""}${restorable ? "사유<br>복원" : "사유"}</button>`;
    }).join("");
  }

  function originSlot(rows, style, control, escape, occupied = false, group = false, restorable = false) {
    if (!rows.length) return control;
    if (occupied) return `<div class="tn-origin-cell with-lesson${restorable ? " is-restorable" : ""}" style="${style}">${control}<div class="tn-origin-list">${originReasons(rows, escape, group, restorable)}</div></div>`;
    const cards = rows.map(row => {
      const label = originTypes[row.kind];
      const final = originTime(row.current_lesson_date, row.current_start_time);
      const detail = escape(row.name + " · " + label + " · " + final);
      const action = control ? "+ 등록" : label;
      return `<div class="tn-origin-card" title="${detail}"><div class="tn-origin-summary"><strong>${escape(row.name)}</strong><span>${escape(action)}</span><small>${control ? (row.kind === "absence" ? "불참" : "변경") : ""}</small><time>${escape(final)}</time></div><button type="button" class="tn-origin-reason" data-tn-origin="${activeOrigins.records.indexOf(row)}" data-origin-event="${escape(row.event)}" aria-haspopup="dialog" aria-label="${detail} · 사유 및 내역">사유</button></div>`;
    }).join("");
    return `<div class="tn-origin-cell${control ? " is-bookable" : ""}" style="${style}">${control}<div class="tn-origin-list">${cards}</div></div>`;
  }


  const api = {
    useOrigins, originsAt, originTracks, originSlot,
    resolveMoveOrigins,
    assignStableLanes,
    coachIdentity,
    laneOrderValue,
    sortByLaneOrder,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  globalScope.TennisNoteScheduleLanes = api;
})(typeof window !== "undefined" ? window : globalThis);
