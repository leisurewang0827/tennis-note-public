(function (root) {
  "use strict";

  const origin = "https://tennisnote-admin.pages.dev";
  const endpoint = "https://cnympiwrwgouuvhaivbc.supabase.co";
  const fingerprint = "3b5646933760625e785b2bffbb463032add55c53f7ae85a98eb58ba9550e0a9a";
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const dateFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
  const holdLabels = {
    inactive_or_incomplete: "회원권 상태 또는 구성 확인",
    member_unavailable: "활동 중인 회원 확인 필요",
    protected_attribution: "결제·과거 수업·정산 귀속 확인 필요",
    earlier_or_other_schedule: "적용일 전 일정 또는 기존 담당 확인",
    shared_participants: "공유권 참가자 확인 필요",
    pending_or_substitute: "미결 요청·대타 또는 수업 기록 확인",
    outside_work_hours: "받는 코치의 근무시간 밖",
    closed_time: "휴무 또는 브레이크",
    coach_conflict: "받는 코치의 일정과 겹침",
    member_conflict: "회원의 다른 일정과 겹침",
    court_review: "코트 배정 확인 필요",
    no_schedule: "인계할 예정 또는 반복 일정 없음",
    selection_conflict: "선택한 일정끼리 겹침",
  };
  const errorLabels = {
    handover_scope_forbidden: "현재 계정에 이 코치의 인계 검증 권한이 없습니다.",
    handover_destination_forbidden: "받는 코치의 근무 상태를 다시 확인해 주세요.",
    handover_scope_changed: "회원권 담당이 바뀌었습니다. 창을 다시 열어 주세요.",
    handover_preview_changed: "미리보기 이후 일정이나 회원권이 바뀌었습니다. 다시 미리보기를 열어 주세요.",
    handover_busy: "다른 일정 작업이 진행 중입니다. 상태를 먼저 확인해 주세요.",
    handover_input_invalid: "적용일과 회원권 선택을 다시 확인해 주세요.",
  };
  const rpcOptions = { requireCurrentSession: true, retryAuth: false };
  let active = null;

  function context(draft) {
    const client = root.TennisNoteDataClient;
    const config = client?.loadConfig?.();
    const actor = adminImportAuthState.profile?.id;
    const branch = activeOperationBranchId();
    const session = client?.getSession?.()?.access_token;
    if (root.location.origin !== origin || config?.environment !== "production"
      || config?.supabaseUrl !== endpoint || config.projectFingerprint !== fingerprint
      || !client.rpc || !session || !uuid.test(actor || "") || !uuid.test(branch || "")
      || draft?.branchId !== branch || !uuid.test(draft?.coachRoleId || "")
      || operationsRole() !== "admin" || !adminApprovalReady()) return null;
    return { client, actor, branch, source: draft.coachRoleId, session, name: draft.name };
  }

  function isCurrent(view) {
    const current = context({ branchId: view.branch, coachRoleId: view.source });
    return view === active && view.dialog.open && current?.client === view.client
      && current?.actor === view.actor && current?.session === view.session;
  }

  function storageKey(view) {
    return ["tennis-note-coach-handover-v1", view.branch, view.actor, view.source].join("/");
  }

  function remember(view, operation) {
    try {
      if (operation) root.sessionStorage.setItem(storageKey(view), operation);
      else root.sessionStorage.removeItem(storageKey(view));
    } catch (_) { /* 작업 키는 열린 창에서도 복구할 수 있습니다. */ }
  }

  function restoredOperation(view) {
    try {
      const value = root.sessionStorage.getItem(storageKey(view));
      return uuid.test(value || "") ? value : null;
    } catch (_) { return null; }
  }

  function rpc(view, action, args = {}) {
    return view.client.rpc("tn_admin_coach_handover_" + action, {
      target_actor_id: view.actor,
      target_branch_id: view.branch,
      target_source_coach_id: view.source,
      ...args,
    }, rpcOptions);
  }

  let scopeProbe = 0;

  function entry(draft) {
    const view = context(draft);
    if (!view) return "";
    const token = String(++scopeProbe);
    // The per-branch remaining-ticket contract authorizes both roles on the server.
    // The legacy unused-ticket operation still separately requires its own timed grant.
    const remainingEntry = '<button type="button" data-remaining-coach-open>잔여 회원권 인계</button>';
    const selector = '[data-coach-handover-scope="' + token + '"]';
    queueMicrotask(async () => {
      const slot = document.querySelector(selector);
      if (!slot?.isConnected || coachStaffEditorState.draft !== draft) return;
      const current = () => {
        const live = context(coachStaffEditorState.draft);
        return slot.isConnected && coachStaffEditorState.draft === draft && live?.session === view.session
          && live?.actor === view.actor && live?.branch === view.branch && live?.source === view.source
          && live?.client === view.client;
      };
      if (!current()) return;
      try {
        const available = await rpc(view, "ready");
        if (available !== true || !current()) return;
        const action = document.createElement("button");
        action.type = "button";
        action.dataset.coachHandoverOpen = "";
        action.textContent = "담당 회원 넘기기";
        slot.replaceWith(action);
      } catch {
        // 서버 적용 전이나 승인되지 않은 범위에서는 작업 입구를 닫습니다.
      }
    });
    return remainingEntry + '<span hidden data-coach-handover-scope="' + token + '"></span>';
  }

  function button(view, action, label, primary = true) {
    return '<button type="button" class="' + (primary ? "primary-button" : "ghost-button")
      + '" data-coach-handover-action="' + action + '"' + (view.busy ? " disabled" : "") + ">"
      + escapeHtml(label) + "</button>";
  }

  // Remaining tickets are scoped by the server, independently of the unused-ticket checkboxes.
  const remainingWrites = new Set();
  function remainingScope(view) {
    const draft = coachStaffEditorState.draft;
    return view.remainingReady === true && isCurrent(view) && !document.hidden && !view.operation
      && draft?.branchId === view.branch && draft.coachRoleId === view.source
      && adminLiveDataState.branches?.some(branch => branch.id === view.branch && branch.status === "active");
  }
  function activeShiftCoach(view, id) {
    return uuid.test(id) && operationBranchCoaches().some(coach => coach.branchId === view.branch && coach.serverRoleId === id
      && coach.status === "active" && coach.coachMode === "approved" && coach.employmentStatus === "active");
  }
  function remainingTarget(view) {
    const { branch, source, destination, effectiveOn } = view;
    if (!remainingScope(view) || source === destination || !uuid.test(destination)
      || !view.roster.coaches.some(item => item.id === destination)
      || !activeShiftCoach(view, source) || !activeShiftCoach(view, destination)
      || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveOn) || !Number.isFinite(Date.parse(effectiveOn))
      || new Date(effectiveOn).toISOString().slice(0, 10) !== effectiveOn || effectiveOn < dateFormat.format()) return null;
    return { target_branch_id: branch, target_source_coach_id: source,
      target_destination_coach_id: destination, target_effective_on: effectiveOn };
  }
  function readinessTarget(view) {
    if (!remainingScope(view) || !view.remainingMode || view.remainingEnd || view.destination !== ""
      || !activeShiftCoach(view, view.source) || !validDay(view.effectiveOn)
      || view.effectiveOn < dateFormat.format() || Date.parse(view.effectiveOn) > Date.parse(dateFormat.format()) + 1095 * 86400000) return null;
    return { target_branch_id: view.branch, target_source_coach_id: view.source, target_effective_on: view.effectiveOn };
  }
  function readinessPlan(result, args) {
    if (!remainingCounts(result) || result.eligible !== false || !validReport(result.report)) throw Error();
    return { ticketCount: result.ticketCount, lessonCount: result.lessonCount, remaining: result.remaining,
      report: result.report, eligible: false, readiness: true, scope: JSON.stringify(args) };
  }
  async function inspectReadiness(view) {
    const args = readinessTarget(view);
    if (!args || view.busy || view.remainingPlan || remainingWrites.has(view.branch + "/" + view.source)) return;
    const epoch = view.remainingEpoch;
    const current = () => epoch === view.remainingEpoch && JSON.stringify(readinessTarget(view)) === JSON.stringify(args);
    view.message = "출결 대기와 초과 횟수를 확인하고 있습니다.";
    await run(view, async () => {
      if (!current()) return;
      try {
        const result = await view.client.rpc("tn_admin_remaining_shift_readiness", args, rpcOptions);
        if (!current()) { if (view.dialog.open) view.dialog.close(); return; }
        view.remainingPlan = readinessPlan(result, args);
        view.message = "받는 코치의 일정과 근무 시간은 코치를 선택한 뒤 확인합니다.";
      } catch {
        if (current()) view.message = "인계 전 확인을 불러오지 못했습니다. 지점과 권한을 확인해 주세요.";
        else if (view.dialog.open) view.dialog.close();
      }
    });
  }
  function remainingCounts(result) {
    return ["ticketCount", "lessonCount", "remaining"].every(key => Number.isSafeInteger(result?.[key]) && result[key] >= 0);
  }
  function remainingSummary(result) {
    return "회원권 " + result.ticketCount + "건 · 예정 수업 " + result.lessonCount + "건 · 잔여 " + result.remaining + "회";
  }
  const cutoffWrites = new Set();
  const cutoffTargets = new WeakMap();
  function validDay(d) {
    return typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)
      && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
  }
  function validReport(report) {
    const count = n => Number.isSafeInteger(n) && n >= 0;
    if (!count(report?.pendingPast) || !count(report?.excessCount) || !Array.isArray(report.conflicts)) return false;
    const seen = new Set();
    let pending = 0, excess = 0;
    for (const item of report.conflicts) {
      if (!uuid.test(item?.ticketId) || seen.has(item.ticketId) || !count(item.excess) || !count(item.pendingPast)
        || !Array.isArray(item.dates) || !item.dates.every(validDay)
        || !(item.importedUsed === null || count(item.importedUsed))
        || !(item.usedThrough === null || validDay(item.usedThrough))) return false;
      pending += item.pendingPast;
      excess += item.excess;
      seen.add(item.ticketId);
    }
    return pending === report.pendingPast && excess === report.excessCount;
  }
  function cutoffTicket(view, row) {
    const matches = (adminLiveDataState.tickets || []).filter(t =>
      t.serverTicketId === row.ticketId && t.branchId === view.branch && t.coachRoleId === view.source);
    return matches.length === 1 ? matches[0] : null;
  }
  function cutoffRange(ticket, row) {
    if (!ticket || !ticket.member || ticket.member === "회원 확인 필요" || !ticket.productId || !ticket.serverUserId
      || ticket.status !== "active" || ticket.policySnapshot?.source !== "excel_single_sheet"
      || !Number.isSafeInteger(ticket.policySnapshot.importedUsed)
      || !Number.isSafeInteger(ticket.used) || ticket.used < row.importedUsed
      || row.usedThrough !== null || !(row.importedUsed > 0) || ticket.policySnapshot?.usedThrough
      || !validDay(ticket.purchased) || !validDay(ticket.expires)) return null;
    const max = [dateFormat.format(), ticket.expires].sort()[0];
    return ticket.purchased <= max ? { min: ticket.purchased, max } : null;
  }
  function reportMarkup(view, report) {
    if (!validReport(report)) return "<p>출결과 초과 횟수를 확인할 수 없어 인계를 보류합니다. 다시 조회하세요.</p>";
    const summary = "<p><strong>출결 확인 대기 " + report.pendingPast + "건 · 잔여 초과 " + report.excessCount + "회</strong></p>";
    if (!report.conflicts.length) return summary;
    return summary + "<p>지난 예정 수업은 차감으로 계산하지 않습니다. 수업별로 출결을 확인해 주세요.</p>"
      + report.conflicts.map((row, index) => {
        const ticket = cutoffTicket(view, row);
        const title = ticket ? [ticket.member, ticket.product, ticket.purchased].filter(Boolean).join(" · ") : "회원권 정보 확인 필요";
        const days = [...new Set(row.dates)].sort();
        const range = cutoffRange(ticket, row);
        return '<div class="coach-handover-fields"><div><strong>' + escapeHtml(title) + "</strong>"
          + "<p>출결 확인 대기 " + row.pendingPast + "건 · 잔여 초과 " + row.excess + "회</p>"
          + (days.length ? "<p>초과 수업일 " + days.join(", ") + "</p>" : "<p>대기 수업은 시간표에서 확인하세요.</p>")
          + (row.importedUsed !== null ? "<p>엑셀 사용 " + row.importedUsed + "회" + (row.usedThrough ? " · " + row.usedThrough + " 포함" : "") + "</p>" : "")
          + (range ? '<fieldset class="coach-handover-fields" data-cutoff-row="' + index + '">'
            + '<label>사용 횟수 기준일 (당일 포함)<input type="date" required min="' + range.min + '" max="' + range.max + '"></label>'
            + button(view, "remaining-cutoff", "기준일 저장", false) + "</fieldset>" : "")
          + "</div></div>";
      }).join("");
  }
  async function saveCutoff(view, field) {
    const plan = view.remainingPlan;
    const target = plan?.readiness === true ? readinessTarget : remainingTarget;
    const args = target(view);
    if (!args || !view.remainingMode || !validReport(plan?.report) || plan.scope !== JSON.stringify(args)
      || !field || !view.dialog.contains(field)) return;
    const row = cutoffTargets.get(field);
    if (row !== plan.report.conflicts[Number(field.dataset.cutoffRow)]) return;
    if (!row || cutoffWrites.has(row.ticketId)) return;
    const ticket = cutoffTicket(view, row);
    const range = cutoffRange(ticket, row);
    const input = field.querySelector('input[type="date"]');
    if (!range || !input?.reportValidity()) return;
    const day = input.value;
    const epoch = view.remainingEpoch;
    const current = () => remainingScope(view) && epoch === view.remainingEpoch && view.remainingMode
      && JSON.stringify(target(view)) === plan.scope;
    if (!current() || !validDay(day) || day < range.min || day > range.max
      || !root.confirm([ticket.member, ticket.product, ticket.purchased].filter(Boolean).join(" · ")
        + "\n엑셀 사용 " + row.importedUsed + "회에 " + day + " 당일까지 반영됐는지 확인하셨나요?"
        + "\n기준일만 한 번 저장합니다. 출결·잔여 횟수는 바뀌지 않습니다.")
      || !current() || view.busy || view.remainingPlan !== plan || !field.isConnected || input.value !== day
      || cutoffTicket(view, row) !== ticket || !cutoffRange(ticket, row) || cutoffWrites.has(row.ticketId)) return;
    cutoffWrites.add(row.ticketId);
    view.remainingPlan = null;
    view.message = "사용 횟수 기준일을 확인하고 있습니다.";
    try {
      await run(view, async () => {
        if (!current()) return;
        const receipt = await view.client.rpc("tn_admin_sheet_set_used_through", {
          target_branch_id: view.branch, target_ticket_id: row.ticketId,
          target_imported_used: row.importedUsed, target_used_through: day,
        }, rpcOptions);
        if (!current()) return;
        const fresh = await view.client.rpc(plan.readiness === true
          ? "tn_admin_remaining_shift_readiness" : "tn_admin_remaining_shift_preview", args, rpcOptions);
        if (!current()) return;
        if (receipt?.saved !== true || receipt.usedThrough !== day || !validReport(fresh?.report)
          || !fresh.report.conflicts.some(item => item.ticketId === row.ticketId
            && item.usedThrough === day && item.importedUsed === row.importedUsed)) throw Error();
        if (plan.readiness === true) {
          view.remainingPlan = readinessPlan(fresh, args);
          view.message = "기준일 " + day + " 포함으로 저장을 확인했습니다. 수업별 출결을 확인하세요.";
          return;
        }
        if (!remainingCounts(fresh) || !Number.isSafeInteger(fresh.blocked) || fresh.blocked < 0
          || typeof fresh.eligible !== "boolean" || typeof fresh.version !== "string" || !fresh.version.trim() || fresh.version.length > 512) throw Error();
        view.remainingPlan = { ...fresh, scope: JSON.stringify(args) };
        view.message = "기준일 " + day + " 포함으로 저장을 확인했습니다. 인계 전 수량을 다시 확인하세요.";
      });
    } catch {
      if (current()) view.message = "저장 여부가 미확인입니다. 재입력 전에 잔여 수량을 다시 확인하세요.";
    } finally {
      cutoffWrites.delete(row.ticketId);
      if (current()) render(view);
    }
  }
  function remainingAllowed(result) {
    if (result.readiness === true || !validReport(result.report) || result.report.pendingPast || result.report.excessCount || result.report.conflicts.length) return false;
    return result.eligible === true && result.blocked === 0 && result.ticketCount > 0 && result.remaining > 0;
  }
  function renderRemaining(view, content, controls) {
    const plan = view.remainingPlan;
    if (!remainingScope(view)) {
      content.textContent = "지점과 권한을 다시 확인하세요.";
      controls.innerHTML = button(view, "close", "닫기", false);
      return;
    }
    if (view.remainingEnd) {
      content.textContent = view.remainingEnd;
      controls.innerHTML = button(view, "close", "닫기", false);
      return;
    }
    const back = view.onlyRemaining ? button(view, "close", "닫기", false) : button(view, "remaining-back", "기존 인계로 돌아가기", false);
    const coach = view.roster.coaches.find(c => c.id === view.destination);
    if (plan?.readiness === true) {
      if (plan.scope !== JSON.stringify(readinessTarget(view))) {
        view.remainingPlan = null;
        content.textContent = "조건이 바뀌었습니다. 다시 확인하세요.";
      } else {
        content.innerHTML = "<h3>인계 전 확인</h3><p>적용일 " + escapeHtml(view.effectiveOn)
          + " · 받는 코치 미선택</p><p><strong>" + remainingSummary(plan) + "</strong></p>"
          + reportMarkup(view, plan.report);
        for (const field of content.querySelectorAll("[data-cutoff-row]")) {
          cutoffTargets.set(field, plan.report.conflicts[Number(field.dataset.cutoffRow)]);
        }
      }
      controls.innerHTML = button(view, "remaining-edit", "조건 다시 선택", false);
      return;
    }
    if (plan) {
      content.innerHTML = "<h3>잔여 회원권 인계 확인</h3><p>" + escapeHtml(view.effectiveOn) + "부터 "
        + escapeHtml(coach?.name || "선택 코치") + "에게 인계</p><p><strong>" + remainingSummary(plan) + "</strong></p>"
        + reportMarkup(view, plan.report)
        + "<p>보류 " + plan.blocked + "건</p>"
        + (remainingAllowed(plan) ? "<p>표시된 수량을 확인한 뒤 저장하세요.</p>" : (plan.blocked > 0 ? "<p>받는 코치의 적용 기간과 근무 시간, 예약 충돌, 회원권 상태를 확인하세요. 보류 건이 있으면 전체가 유지됩니다.</p>" :
          view.effectiveOn > dateFormat.format() ? "<p>적용일 당일 다시 조회하고 인계하세요.</p>" : "<p>인계할 잔여 회원권을 확인하세요.</p>"));
      for (const field of content.querySelectorAll("[data-cutoff-row]")) {
        cutoffTargets.set(field, plan.report.conflicts[Number(field.dataset.cutoffRow)]);
      }
      controls.innerHTML = button(view, "remaining-edit", "조건 다시 선택", false)
        + (remainingAllowed(plan) ? button(view, "remaining-apply", "수량 확인 후 인계") : "");
      return;
    }
    content.innerHTML = '<h3>잔여 회원권 인계</h3><p>코치를 선택하기 전에도 출결 대기와 초과 횟수를 확인할 수 있습니다. 인계하려면 받는 코치를 선택하고 적용일 당일에 수량을 다시 확인하세요. 적용일 전 수업은 유지됩니다.</p>'
      + '<fieldset class="coach-handover-fields"' + (view.busy ? " disabled" : "") + '>'
      + '<label>받는 코치<select name="destination"><option value="">미선택 · 확인만</option>'
      + view.roster.coaches.filter(c => c.id !== view.source && activeShiftCoach(view, c.id)).map(c =>
        '<option value="' + escapeHtml(c.id) + '"' + (c.id === view.destination ? " selected" : "") + ">"
        + escapeHtml(c.name) + "</option>").join("")
      + '</select></label><label>적용일<input type="date" name="effectiveOn" min="' + dateFormat.format()
      + '" value="' + escapeHtml(view.effectiveOn) + '"></label></fieldset>';
    if (view.destination === "") {
      controls.innerHTML = back + button(view, "remaining-readiness", "인계 전 확인");
      controls.querySelector('[data-coach-handover-action="remaining-readiness"]').disabled = view.busy || !readinessTarget(view);
      return;
    }
    controls.innerHTML = back + button(view, "remaining-preview", "잔여 수량 확인");
    controls.querySelector('[data-coach-handover-action="remaining-preview"]').disabled = view.busy || !remainingTarget(view);
  }
  async function remainingRequest(view, apply) {
    const args = remainingTarget(view);
    const plan = view.remainingPlan;
    const key = view.branch + "/" + view.source;
    if (!args || remainingWrites.has(key) || view.remainingEnd || !view.remainingMode) return;
    if (apply) {
      if (!plan || !remainingAllowed(plan) || plan.scope !== JSON.stringify(args)) return;
      const coach = view.roster.coaches.find(c => c.id === view.destination);
      if (!root.confirm(view.effectiveOn + "부터 " + coach.name + "에게 인계합니다.\n" + remainingSummary(plan)
        + "\n위 수량을 확인했으며 잔여 회원권을 인계할까요?")) return;
      args.target_version = plan.version;
    }
    if (!remainingScope(view) || view.busy || remainingWrites.has(key)
      || (apply && view.remainingPlan !== plan) || !remainingTarget(view)) return;
    const epoch = view.remainingEpoch;
    view.remainingPlan = null;
    view.message = apply ? "인계 처리 중입니다." : "잔여 수량을 확인하고 있습니다.";
    await run(view, async () => {
      if (apply) remainingWrites.add(key);
      try {
        const result = await view.client.rpc(apply ? "tn_admin_remaining_shift_apply" : "tn_admin_remaining_shift_preview", args, rpcOptions);
        if (!remainingScope(view) || epoch !== view.remainingEpoch) {
          if (view.dialog.open) view.dialog.close();
          return;
        }
        if (!remainingCounts(result)) throw Error();
        if (apply) {
          if (result.applied !== true || ["ticketCount", "lessonCount", "remaining"].some(k => result[k] !== plan[k])) throw Error();
          view.remainingEnd = "인계 결과를 확인했습니다. " + remainingSummary(result);
          view.message = "";
          return;
        }
        if (JSON.stringify(remainingTarget(view)) !== JSON.stringify(args)
          || !Number.isSafeInteger(result.blocked) || result.blocked < 0 || typeof result.eligible !== "boolean"
          || typeof result.version !== "string" || !result.version.trim() || result.version.length > 512) throw Error();
        view.remainingPlan = { ...result, scope: JSON.stringify(args) };
        view.message = remainingAllowed(result) ? "인계 전 수량을 확인하세요." : "인계를 보류했습니다.";
      } catch (error) {
        if (!isCurrent(view)) return;
        if (apply) view.remainingEnd = "처리 결과를 확인할 수 없습니다. 다시 저장하기 전에 회원권과 수업 내역을 확인하세요.";
        if (/forbidden|unauthorized|permission denied|42501|not_admin/i.test(String(error?.message) + " " + error?.code)) {
          view.remainingReady = false;
          view.remainingMode = false;
        }
        view.message = apply ? "인계 결과 확인이 필요합니다." : "인계 권한과 적용 조건을 확인하세요.";
      } finally {
        if (apply) remainingWrites.delete(key);
      }
    });
  }

  function formFields(view) {
    const ticketRows = view.roster.tickets.map(ticket => {
      const isSelected = view.mode === "all" || view.selected.includes(ticket.id);
      return '<label class="coach-handover-choice"><input type="' + (view.mode === "one" ? "radio" : "checkbox")
        + '" name="ticket" value="' + escapeHtml(ticket.id) + '"' + (isSelected ? " checked" : "")
        + (view.mode === "all" ? " disabled" : "") + '> <span>'
        + escapeHtml(ticket.members.join(" · ")) + (ticket.members.length === 2 ? " <small>1:2 공유권</small>" : "")
        + "</span></label>";
    }).join("");
    const modes = [["one", "한 단위"], ["selected", "선택"], ["all", "전체"]];
    return '<p>신규 결제 시 담당 코치를 확인하세요. 인계 전 받는 코치의 근무시간과 정산 적용일을 확인하고, 미리보기에서 이동할 수업과 보류 사유를 검토하세요.</p>'
      + '<fieldset class="coach-handover-fields"' + (view.busy ? " disabled" : "") + '>'
      + '<label>받는 코치<select name="destination"><option value="">선택해 주세요</option>'
      + view.roster.coaches.map(c => '<option value="' + escapeHtml(c.id) + '"'
        + (c.id === view.destination ? " selected" : "") + ">" + escapeHtml(c.name) + "</option>").join("")
      + '</select></label><label>적용일<input type="date" name="effectiveOn" min="' + dateFormat.format()
      + '" value="' + escapeHtml(view.effectiveOn) + '"></label></fieldset>'
      + '<fieldset class="coach-handover-selection"' + (view.busy ? " disabled" : "") + '><legend>넘길 회원권</legend>'
      + '<div class="coach-handover-modes">' + modes.map(([mode, label]) =>
        '<label><input type="radio" name="mode" value="' + mode + '"' + (view.mode === mode ? " checked" : "") + "> "
        + label + '</label>').join("") + "</div>" + ticketRows + "</fieldset>";
  }

  function renderPlan(view) {
    const names = new Map(view.roster.tickets.map(ticket => [ticket.id, ticket.members.join(" · ")]));
    const destination = view.roster.coaches.find(coach => coach.id === view.destination)?.name || "";
    const summary = escapeHtml(view.effectiveOn + "부터 " + destination + "에게 인계");
    return "<p><strong>" + summary + "</strong></p><p>" + view.plan.readyIds.length + "건 이동 가능 · "
      + (view.plan.units.length - view.plan.readyIds.length) + "건 보류</p>"
      + view.plan.units.map(unit => {
        const reasons = unit.reasons.map(code => holdLabels[code] || "관리자 확인 필요");
        return '<article class="coach-handover-unit">'
          + "<strong>" + escapeHtml(names.get(unit.ticketId) || "회원권") + "</strong>"
          + "<small>" + escapeHtml((reasons.length ? "보류 · " + reasons.join(" · ") : "이동 가능")
            + " / 잔여 " + unit.remaining + "회 / " + unit.expiresOn + "까지") + "</small>"
          + "<details><summary>예정 " + unit.lessons.length + "회 · 반복 규칙 " + unit.ruleCount + "개</summary>"
          + (unit.lessons.length ? "<ul>" + unit.lessons.map(lesson => "<li>"
            + escapeHtml(lesson.day + " " + lesson.starts.slice(0, 5) + " · " + lesson.minutes + "분") + "</li>").join("") + "</ul>" : "")
          + "</details></article>";
      }).join("");
  }

  function render(view, focusName = "") {
    const content = view.dialog.querySelector("[data-coach-handover-content]");
    const controls = view.dialog.querySelector("[data-coach-handover-controls]");
    const status = view.dialog.querySelector("[data-coach-handover-status]");
    status.textContent = view.message;
    if (view.onlyRemaining && !view.remainingMode) {
      content.textContent = "화면이 변경됐습니다. 다시 열어 주세요.";
      controls.innerHTML = button(view, "close", "닫기", false);
    } else if (view.operation) {
      content.textContent = view.verified ? "서버에서 인계 결과를 확인했습니다." : "같은 작업의 처리 결과를 조회할 수 있습니다.";
      controls.innerHTML = view.verified
        ? button(view, "close", "닫기")
        : (view.unrecorded ? button(view, "restart", "최신 대상으로 다시 시작", false) : "")
          + button(view, "readback", "처리 결과 확인");
    } else if (view.remainingMode) {
      renderRemaining(view, content, controls);
    } else if (view.plan) {
      content.innerHTML = renderPlan(view);
      controls.innerHTML = button(view, "edit", "선택 다시 하기", false)
        + (view.plan.readyIds.length ? button(view, "apply", "이동 가능 " + view.plan.readyIds.length + "건 저장") : "");
    } else if (view.roster?.coaches.length && view.roster?.tickets.length) {
      content.innerHTML = formFields(view);
      controls.innerHTML = button(view, "preview", "인계 미리보기");
    } else {
      content.textContent = view.roster ? "인계 가능한 코치나 조회 대상 회원권이 없습니다." : "";
      controls.innerHTML = button(view, "close", "닫기", false);
    }
    if (!view.operation && !view.plan && !view.remainingMode && Array.isArray(view.roster?.coaches) && remainingScope(view)) {
      if (!activeShiftCoach(view, view.source)) {
        content.insertAdjacentHTML("beforeend", "<p>잔여 회원권 인계는 근무 중인 승인 코치만 가능합니다.</p>");
      } else {
        controls.insertAdjacentHTML("beforeend", button(view, "remaining-open", "잔여 회원권 인계", false));
      }
    }
    if (focusName) {
      const target = [...view.dialog.querySelectorAll("input,select,button")].find(element =>
        !element.disabled && (element.name === focusName && (element.type !== "radio" || element.checked)
          || element.dataset.coachHandoverAction === focusName));
      if (target) target.focus();
      else status.focus();
    }
  }

  async function run(view, work) {
    if (!isCurrent(view) || view.busy) return;
    view.busy = true;
    render(view);
    try { await work(); }
    finally {
      view.busy = false;
      if (isCurrent(view)) render(view, view.operation ? "readback" : view.plan ? "apply" : "preview");
      else if (view.dialog.open) view.dialog.close();
    }
  }

  function contextMessage(error, fallback) {
    const code = String(error?.message || "");
    return errorLabels[code] || fallback;
  }

  function request(view) {
    return {
      target_destination_coach_id: view.destination,
      target_effective_on: view.effectiveOn,
      target_ticket_ids: view.mode === "all" ? [] : view.selected.slice(),
    };
  }

  async function preview(view) {
    if (!view.destination || !view.effectiveOn || view.effectiveOn < dateFormat.format()
      || (view.mode !== "all" && !view.selected.length)) {
      view.message = "받는 코치, 적용일, 넘길 회원권을 선택해 주세요.";
      render(view, !view.destination ? "destination" : "ticket");
      return;
    }
    await run(view, async () => {
      try {
        const result = await rpc(view, "preview", request(view));
        if (!isCurrent(view)) return;
        if (result?.branchId !== view.branch || result.sourceCoachId !== view.source
          || result.destinationCoachId !== view.destination || result.effectiveOn !== view.effectiveOn
          || !/^[a-f0-9]{64}$/.test(result.version) || !Array.isArray(result.units) || !Array.isArray(result.readyIds)) {
          throw new Error("handover_preview_response");
        }
        view.plan = result;
        view.message = result.readyIds.length ? "보류된 회원권은 이번 저장에서 제외됩니다." : "지금 저장할 수 있는 회원권이 없습니다.";
      } catch (error) {
        if (isCurrent(view)) view.message = contextMessage(error, "미리보기를 불러오지 못했습니다.");
      }
    });
  }

  async function readback(view) {
    if (!isCurrent(view) || !view.operation) return;
    try {
      const result = await rpc(view, "readback", { target_operation_id: view.operation });
      if (!isCurrent(view) || result?.operationId !== view.operation) return;
      view.unrecorded = false;
      if (result.state === "verified" && Array.isArray(result.appliedIds) && result.appliedIds.length > 0) {
        view.verified = true;
        remember(view, null);
        view.message = result.appliedIds.length + "건 이동 · " + result.holdCount + "건 보류";
      } else if (result.state === "drifted") {
        view.message = "저장 기록 이후 일정 또는 회원권이 바뀌었습니다. 현재 시간표에서 확인해 주세요.";
      } else if (result.state === "unrecorded") {
        view.message = "저장 기록이 아직 없습니다. 처리 결과를 다시 조회하거나 이 창을 닫고 최신 일정에서 확인해 주세요.";
        view.unrecorded = true;
      } else {
        view.message = "처리 중이거나 결과를 확인할 수 없습니다. 잠시 후 다시 조회해 주세요.";
      }
    } catch (error) {
      if (isCurrent(view)) view.message = contextMessage(error, "결과 조회에 실패했습니다. 같은 작업의 결과를 다시 확인해 주세요.");
    }
  }

  async function apply(view) {
    if (!view.plan?.readyIds.length) return;
    await run(view, async () => {
      view.operation = root.crypto.randomUUID();
      remember(view, view.operation);
      try {
        await rpc(view, "apply", { ...request(view),
          target_preview_version: view.plan.version, target_operation_id: view.operation });
      } catch (error) {
        if (!isCurrent(view)) return;
        const code = String(error?.message || "");
        if (["handover_preview_changed", "handover_scope_changed", "handover_busy", "handover_destination_forbidden",
          "handover_scope_forbidden", "handover_input_invalid"].includes(code)) {
          view.operation = null;
          view.plan = null;
          remember(view, null);
          view.message = contextMessage(error, "저장 상태를 확인해 주세요.");
          return;
        }
      }
      await readback(view);
    });
  }

  async function open(remainingOnly = false) {
    const value = context(coachStaffEditorState.draft);
    if (!value || active) return;
    const dialog = document.createElement("dialog");
    dialog.className = "coach-handover-dialog";
    dialog.setAttribute("aria-labelledby", "coachHandoverTitle");
    dialog.innerHTML = '<div class="modal-heading"><div><h2 id="coachHandoverTitle">담당 회원 넘기기</h2>'
      + "<p>" + escapeHtml(value.name || "기존 코치") + '</p></div>'
      + '<button class="ghost-button icon-close-button" type="button" data-coach-handover-action="close" aria-label="닫기">×</button></div>'
      + '<div class="coach-handover-body" data-coach-handover-content></div>'
      + '<p class="form-message" data-coach-handover-status role="status" tabindex="-1"></p>'
      + '<div class="modal-actions" data-coach-handover-controls></div>';
    const view = { ...value, dialog, mode: "one", selected: [], effectiveOn: dateFormat.format(),
      destination: "", plan: null, busy: false, message: "대상을 확인하는 중입니다." };
    view.remainingEpoch = 0;
    const clearRemaining = () => {
      view.remainingEpoch++;
      view.remainingPlan = null;
      if (view.remainingMode && dialog.open) {
        if (view.busy) view.remainingEnd = "화면이 변경되었습니다. 처리 상태를 확인한 뒤 다시 열어 주세요.";
        view.message = "잔여 수량을 다시 확인하세요.";
        render(view);
      }
    };
    document.addEventListener("visibilitychange", clearRemaining);
    active = view;
    const previous = document.activeElement;
    document.body.append(dialog);
    dialog.addEventListener("close", () => {
      document.removeEventListener("visibilitychange", clearRemaining);
      active = null;
      dialog.remove();
      if (previous?.isConnected) previous.focus();
      if (view.restart && context(coachStaffEditorState.draft)?.source === view.source) void open();
    }, { once: true });
    dialog.addEventListener("cancel", event => {
      if (view.busy) event.preventDefault();
    });
    dialog.addEventListener("change", event => {
      if (!isCurrent(view) || view.busy) return;
      const { name, value: selected, checked } = event.target;
      if (name === "destination" || name === "effectiveOn") {
        view[name] = selected;
        if (view.remainingMode) {
          view.remainingPlan = null;
          view.message = "";
          render(view, name);
          return;
        }
      }
      if (name === "mode") {
        view.mode = selected;
        view.selected = [];
        render(view, "mode");
      }
      if (name === "ticket") {
        if (view.mode === "one") view.selected = [selected];
        if (view.mode === "selected") view.selected = checked ? [...view.selected, selected] : view.selected.filter(id => id !== selected);
      }
    });
    dialog.addEventListener("click", async event => {
      const action = event.target.closest("[data-coach-handover-action]")?.dataset.coachHandoverAction;
      if (view.onlyRemaining && !["remaining-readiness","remaining-preview","remaining-edit","remaining-apply","remaining-cutoff","close"].includes(action)) return;
      if (!action || view.busy) return;
      if (!isCurrent(view) || action === "close") { dialog.close(); return; }
      if (action === "remaining-open" && remainingScope(view) && !view.operation && !view.plan) {
        view.originalChoice = { destination: view.destination, effectiveOn: view.effectiveOn };
        view.destination = "";
        view.effectiveOn = dateFormat.format();
        view.remainingMode = true;
        view.message = "";
        render(view, "destination");
        return;
      }
      if (view.remainingMode) {
        if (!remainingScope(view)) { dialog.close(); return; }
        if (action === "remaining-back" || action === "remaining-edit") {
          if (action === "remaining-back") {
            Object.assign(view, view.originalChoice);
            view.remainingMode = false;
          }
          view.remainingPlan = null;
          view.message = "";
          render(view, "destination");
        }
        if (action === "remaining-readiness" && event.isTrusted) await inspectReadiness(view);
        if (action === "remaining-cutoff" && event.isTrusted) await saveCutoff(view, event.target.closest("[data-cutoff-row]"));
        if (action === "remaining-preview") await remainingRequest(view, false);
        if (action === "remaining-apply") await remainingRequest(view, true);
        return;
      }
      if (action === "preview") await preview(view);
      if (action === "edit") { view.plan = null; view.message = ""; render(view, "destination"); }
      if (action === "apply") await apply(view);
      if (action === "readback") await run(view, () => readback(view));
      if (action === "restart" && view.unrecorded) {
        remember(view, null);
        view.restart = true;
        dialog.close();
      }
    });
    dialog.showModal();
    if (remainingOnly) {
      view.onlyRemaining = true;
      view.remainingMode = true;
      view.remainingReady = true;
      view.roster = { coaches: [], tickets: [] };
      if (!remainingScope(view) || !activeShiftCoach(view, view.source) || restoredOperation(view)) {
        view.remainingEnd = "지점과 재직 상태, 진행 중인 인계를 먼저 확인하세요.";
        view.message = "";
        render(view);
        return;
      }
      view.roster.coaches = operationBranchCoaches().filter(c => c.serverRoleId !== view.source && activeShiftCoach(view, c.serverRoleId))
        .map(c => ({ id: c.serverRoleId, name: c.name }));
      view.message = view.roster.coaches.length ? "" : "받는 코치가 없어도 인계 전 확인이 가능합니다.";
      render(view);
      return;
    }
    view.operation = restoredOperation(view);
    if (view.operation) {
      await run(view, () => readback(view));
      return;
    }
    await run(view, async () => {
      try {
        const roster = await rpc(view, "roster");
        if (!isCurrent(view)) return;
        if (roster?.branchId !== view.branch || roster.sourceCoachId !== view.source
          || !Array.isArray(roster.coaches) || !Array.isArray(roster.tickets)) throw new Error("handover_roster_response");
        view.roster = roster;
        // Recheck server scope on open. A failed check leaves the original roster usable.
        try { view.remainingReady = await rpc(view, "ready") === true; }
        catch { view.remainingReady = false; }
        if (!isCurrent(view)) return;
        view.message = "";
      } catch (error) {
        if (isCurrent(view)) view.message = contextMessage(error, "인계 대상을 불러오지 못했습니다.");
      }
    });
  }

  root.TennisNoteCoachHandover = { entry };
  document.addEventListener("click", event => {
    if (event.target.closest("[data-remaining-coach-open]")) void open(true);
    else if (event.target.closest("[data-coach-handover-open]")) void open();
  });
})(window);
