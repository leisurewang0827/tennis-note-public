function memberRefundRequestStatus(status = "") {
  const labels = {
    submitted: ["접수 완료", "관리자가 결제와 이용 횟수를 확인합니다."],
    reviewing: ["검토 중", "관리자가 환불 정책과 계산값을 확인하고 있습니다."],
    approved: ["승인됨", "관리자가 결제수단에 맞는 환불 처리를 준비합니다."],
    executing: ["처리 중", "PG 취소 또는 계좌이체 송금 확인을 진행하고 있습니다."],
    completed: ["환불 완료", "환불과 회원권 반영이 완료되었습니다."],
    rejected: ["요청 반려", "관리자 안내를 확인해 주세요."],
    failed: ["처리 확인 필요", "환불은 자동 재실행되지 않습니다. 관리자 확인이 필요합니다."],
  };
  const [label, detail] = labels[String(status || "")] || ["상태 확인", "최신 요청 상태를 확인해 주세요."];
  return { label, detail };
}

function memberRefundErrorText(code = "") {
  const labels = {
    member_login_required: "회원 로그인 후 이용해 주세요.",
    payment_not_owned: "내 결제와 회원권 연결을 확인하지 못했습니다.",
    payment_not_refundable: "현재 환불을 요청할 수 없는 결제 상태입니다.",
    refund_reason_required: "환불 요청 사유를 2자 이상 입력해 주세요.",
    refund_preview_changed: "이용 횟수 또는 계산 금액이 바뀌었습니다. 최신 계산값을 다시 확인해 주세요.",
    ticket_usage_changed: "회원권 이용 횟수가 바뀌었습니다. 최신 계산값을 다시 확인해 주세요.",
    policy_fallback_confirmation_required: "현재 정책 기준 계산 확인이 필요합니다.",
    nothing_to_refund: "계산된 환불 예상액이 없어 요청할 수 없습니다.",
    refund_request_submit_failed: "환불 요청을 접수하지 못했습니다. 결제 상태를 다시 확인해 주세요.",
  };
  return labels[code] || "환불 요청 상태를 확인하지 못했습니다. 잠시 후 다시 확인해 주세요.";
}

function newMemberRefundOperationKey() {
  const value = window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `member-refund:${value}`;
}

// 환불 신청의 주체·화면·결제를 고정한다. 기존 발급권 신청과 발급 전 검토는 서로 다른 경로다.
const memberRefundActions = (() => {
  const sheetId = "memberRefundRequestSheet";
  const strict = { requireCurrentSession: true, retryAuth: false };
  const unknown = new Set();
  const active = new Set();
  let current = null;
  function requireMatch(ok) {
    if (!ok) throw new Error("refund_context_changed");
  }
  function ticketKey(t) {
    return JSON.stringify([t.id, t.branchId, t.productId, t.status, t.total, t.used, t.remaining, t.coachRoleId,
      t.startsOn, t.expiresOn, t.lastRenewalPaymentId, t.sourcePaymentId, t.paymentId, t.refundHoldId, t.groupAccountId]);
  }
  function valid(f) {
    return current === f && activeAppSheetId === sheetId && !$("#memberRefundRequestSheet")?.hidden
      && document.body.dataset.activeMemberView === f.view && f.owns()
      && (!f.ticket || (state.liveTickets || []).filter(t => t.id === f.ticket.id).length === 1
        && state.liveTickets.some(t => t === f.ticket && ticketKey(t) === f.ticketKey));
  }
  function guard(f) {
    requireMatch(valid(f));
  }
  async function rows(f, table, fields, filters, order = "") {
    guard(f);
    const list = await f.client.selectRows(table, { ...strict, requireFresh: true, select: fields, filters, order, limit: 2 });
    guard(f);
    requireMatch(Array.isArray(list));
    return list;
  }
  async function invoke(f, route, body) {
    guard(f);
    const result = await f.client.invokeFunction("portone-payment/refund-request-" + route, { ...strict, body });
    guard(f);
    requireMatch(result?.ok === true);
    return result;
  }
  function message(text, danger = false) {
    const line = $("#memberRefundRequestMessage");
    line.textContent = text;
    line.className = "form-message" + (danger ? " danger" : "");
  }
  function form(edit, review = false, fallback = false) {
    const input = $("#memberRefundRequestReason");
    const policy = $("#memberRefundPolicyFallback");
    const submit = $("#submitMemberRefundRequest");
    input.closest("label").hidden = !edit;
    input.disabled = !edit;
    input.maxLength = review ? 450 : 500;
    policy.closest("label").hidden = !(edit && fallback);
    policy.disabled = !(edit && fallback);
    submit.hidden = !edit;
    submit.disabled = !edit;
    submit.textContent = "환불 신청";
  }
  function content(text) {
    $("#memberRefundRequestContent").textContent = text;
  }
  function paidDate(value) {
    const date = new Date(value);
    requireMatch(Boolean(value) && Number.isFinite(date.getTime()));
    return date.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" });
  }
  function cash(n) {
    requireMatch(Number.isSafeInteger(n) && n >= 0);
    return n.toLocaleString("ko-KR") + "원";
  }
  function display(f, p) {
    const review = !f.ticket;
    const t = f.ticket;
    const rows = review
      ? [["지점", p.branchName], ["담당", p.coachName], ["수업 유형", "주말 · 2인 수업"]]
      : [["현재 담당", memberScheduleTicketCoachName(t)], ["이용 기간", [t.startsOn, t.expiresOn].filter(Boolean).join(" ~ ") || "기간 확인 필요"]];
    rows.push(["결제일", paidDate(f.paidAt)], ["본인 결제금액", cash(p.paidAmount)]);
    if (!review) rows.push(["사용 회차", p.totalSessions + "회 중 " + p.usedSessions + "회"],
      ["사용분 차감", cash(p.usedAmount)], ["위약금", cash(p.penaltyAmount)], ["예약금 차감", cash(p.reservationFee)]);
    const title = review ? "회원권 발급 전" : "예상 환불액 " + cash(p.refundAmount);
    const note = review ? "지점 검토 후 금액이 정해집니다. 상품이 다르면 지점에 문의해 주세요."
      : "신청 후 관리자가 결제와 이용 내역을 확인합니다.";
    $("#memberRefundRequestContent").innerHTML = '<article class="member-refund-preview"><div><span>' +
      escapeHtml(p.productName || t?.title || "회원권") + "</span><strong>" + escapeHtml(title) + "</strong></div><dl>" +
      rows.map(([k,v]) => "<div><dt>" + escapeHtml(k) + "</dt><dd>" + escapeHtml(v) + "</dd></div>").join("") +
      "</dl><p>" + escapeHtml(note) + '</p></article><label><input type="checkbox" id="confirmOwnRefundPayment" data-tn-draft-ignore> 내 상품과 결제 금액을 확인했습니다.</label>';
    form(true, review, p.requiresPolicyFallbackConfirmation);
    message("");
  }
  const memberReviewReasons = ["결제 내역을 다시 확인해 주세요.", "상품과 수업 구분을 확인해 주세요.", "회원권 발급 상태를 확인해 주세요.", "추가 확인을 위해 지점에 문의해 주세요."];
  function validReview(request) {
    return request?.reviewOnly === true && ["submitted","reviewing","rejected"].includes(request.status)
      && typeof request.requestId === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(request.requestId)
      && Number.isSafeInteger(request.revision) && request.revision > 0;
  }
  function status(f, request) {
    guard(f);
    if (!f.ticket) requireMatch(validReview(request));
    const label = memberRefundRequestStatus(request.status);
    f.preview = null;
    unknown.delete(f.key);
    $("#memberRefundRequestReason").value = "";
    form(false);
    content((f.ticket ? "회원 환불 신청" : "2인 수업 · 회원권 발급 전 환불 검토") + " · " + label.label);
    if (!f.ticket && request.status === "rejected") {
      const reason = memberReviewReasons.includes(request.rejectionReason) ? request.rejectionReason : memberReviewReasons[3];
      message("검토가 종료되었습니다. 환불이 실행되지 않았습니다. 안내 사유 · " + reason);
      return;
    }
    message(!f.ticket && ["submitted","reviewing"].includes(request.status)
      ? "검토 요청을 접수했습니다. 환불 여부와 금액은 아직 정해지지 않았습니다." : label.detail);
  }
  async function history(f) {
    const filters = { member_user_id: f.profile, branch_id: f.branch, payment_id: f.payment, ticket_id: f.ticket.id };
    const requests = await rows(f, "tn_member_refund_requests",
      "id,member_user_id,branch_id,payment_id,ticket_id,status,revision,submitted_at", filters, "submitted_at.desc,id.desc");
    requireMatch(requests.every(r => r.id && r.status && Object.entries(filters).every(([k,v]) => r[k] === v)));
    return requests[0] || null;
  }
  async function payment(f) {
    const t = f.ticket;
    const rights = await rows(f, "tn_member_tickets",
      "id,user_id,branch_id,product_id,status,total_sessions,used_sessions,expires_on,policy_snapshot,source_payment_id",
      { id: t.id, branch_id: f.branch });
    const r = rights[0];
    requireMatch(rights.length === 1 && r.id === t.id && r.branch_id === f.branch && r.product_id === t.productId
      && r.status === t.status && r.total_sessions === t.total && r.used_sessions === t.used
      && (r.expires_on || "") === (t.expiresOn || "") && !t.refundHoldId);
    const renewal = r.policy_snapshot?.latestRenewalPaymentId || "";
    requireMatch(renewal === (t.lastRenewalPaymentId || "") && (!t.sourcePaymentId || t.sourcePaymentId === r.source_payment_id));
    if (r.user_id !== f.profile) {
      requireMatch(t.sharedGroupTicket && t.groupAccountId);
      const links = await rows(f, "tn_group_ticket_links", "user_id,ticket_id,group_account_id,status",
        { user_id: f.profile, ticket_id: t.id, group_account_id: t.groupAccountId });
      requireMatch(links.length === 1 && links[0].user_id === f.profile && links[0].ticket_id === t.id
        && links[0].group_account_id === t.groupAccountId && links[0].status === "active");
    }
    const match = { user_id: f.profile, branch_id: f.branch, ticket_id: t.id, product_id: t.productId };
    if (renewal) match.id = renewal;
    const items = await rows(f, "tn_payments",
      "id,user_id,branch_id,ticket_id,product_id,method,status,amount,final_amount,verified_at,refunded_amount,refund_status,revenue_attribution_status",
      match, "verified_at.desc,id.desc");
    const p = items[0];
    requireMatch(items.length === 1 && p.id && Object.entries(match).every(([k,v]) => p[k] === v)
      && (!f.payment || f.payment === p.id) && p.revenue_attribution_status !== "misconfirmation_excluded"
      && (renewal || r.user_id !== f.profile || !r.source_payment_id || t.sharedGroupTicket || r.source_payment_id === p.id));
    f.payment = p.id;
    f.key = [f.profile, f.branch, f.payment].join("/");
    const past = await history(f);
    if (past) return { past };
    const money = p.final_amount ?? p.amount;
    requireMatch(p.status === "verified" && Number.isSafeInteger(money) && money > 0 && (p.refunded_amount ?? 0) === 0
      && (p.refund_status ?? "none") === "none" && ["active","paused"].includes(r.status)
      && (["card","kakaopay","tosspay","naverpay"].includes(p.method)
        || (p.method === "bank_transfer" && t.paymentId === p.id && t.providerPaymentId && t.paymentStatus === "verified")));
    requireMatch(!unknown.has(f.key) && !active.has(f.key));
    const pay = await rows(f, "tn_payments", "id,user_id,ticket_id,branch_id,product_id,provider_payment_id,status,final_amount,amount,method,verified_at",
      { ...match, id:p.id, status:"verified" });
    const one = pay[0];
    requireMatch(pay.length === 1 && one.provider_payment_id && one.id === p.id && one.status === "verified"
      && Object.entries(match).every(([k,v]) => one[k] === v) && one.method === p.method && one.verified_at === p.verified_at
      && (one.final_amount ?? one.amount) === money);
    const result = await invoke(f, "preview", { paymentId:one.provider_payment_id });
    const preview = result.preview;
    requireMatch(preview?.ticketId === t.id && preview.paidAmount === money && preview.usedSessions === r.used_sessions
      && preview.totalSessions === r.total_sessions && Number.isSafeInteger(preview.refundAmount)
      && preview.refundAmount > 0 && preview.refundAmount <= money);
    return { preview, paidAt:p.verified_at, method:p.method, id:one.provider_payment_id };
  }
  function unissued(f, extra = {}) {
    return invoke(f, "unissued", { action:"preview", branchId:f.branch, profileId:f.profile, ...extra });
  }
  async function prepare(f) {
    if (f.ticket) return payment(f);
    if (!f.branch) {
      const list = await rows(f, "tn_payments", "branch_id,user_id,ticket_id,status",
        { user_id:f.profile, status:"verified", ticket_id:{ is:"null" }, method:{ in:["card","tosspay","kakaopay","naverpay"] } });
      requireMatch(list.length === 1 && list[0].user_id === f.profile && list[0].ticket_id === null && list[0].branch_id);
      f.branch = list[0].branch_id;
    }
    f.key = [f.profile, f.branch, "preissue"].join("/");
    const data = await unissued(f);
    requireMatch(data.reviewOnly === true);
    if (data.status) return { past:data };
    const p = data.preview;
    requireMatch(p?.scope === "weekend" && p.productName && p.branchName && p.coachName && p.paidAmount > 0
      && /^[0-9a-f]{64}$/.test(data.proof) && !unknown.has(f.key) && !active.has(f.key));
    return { preview:p, proof:data.proof, paidAt:p.paidAt };
  }
  function stop(f, e) {
    if (current !== f) return;
    f.preview = null;
    form(false);
    $("#memberRefundRequestReason").value = "";
    content("결제 내역 확인 필요");
    message(unknown.has(f.key) || active.has(f.key) ? "접수 결과를 확인 중입니다. 다시 보내지 말고 신청 내역을 확인해 주세요."
      : !f.ticket ? "발급 전 결제를 확인할 수 없습니다. 결제한 지점에 문의해 주세요."
      : e?.payload?.code ? memberRefundErrorText(e.payload.code) : "본인 결제와 회원권 상태를 확인할 수 없습니다. 지점에 문의해 주세요.", true);
  }

  // A cancelled, unissued payment has no ticket or application. Read its ledger state only.
  async function closedPreissue(f) {
    if (!valid(f) || !f.profile || f.ticket || f.busy || active.has(f.key) || unknown.has(f.key)) return false;
    // An expired ticket no longer supplies a branch. Never derive submission context from a cancellation.
    const scope = f.branch ? { branch_id:f.branch } : {};
    const list = await f.client.selectRows("tn_payments", { ...strict, requireFresh:true,
      select:
      "user_id,branch_id,ticket_id,one_day_booking_id,status,refund_status,amount,refunded_amount,verified_at,provider,refunded_at",
      filters:{ user_id:f.profile, ...scope, ticket_id:{is:"null"}, one_day_booking_id:{is:"null"},
        provider:"portone", status:"cancelled", refund_status:"full" },
      order:"verified_at.desc.nullslast,id.desc", limit:f.branch ? 20 : 21 });
    guard(f);
    if (!Array.isArray(list) || !list.length || list.length > 20) return false;
    const branch = f.branch || list[0]?.branch_id;
    if (!branch || list.some(p => !p || p.user_id !== f.profile || p.branch_id !== branch)) return false;
    const readKey = [f.profile, branch, "preissue"].join("/");
    if (active.has(readKey) || unknown.has(readKey)) return false;
    const completed = [];
    for (const p of list) {
      if (p.provider !== "portone" || p.ticket_id !== null || p.one_day_booking_id !== null
        || p.status !== "cancelled" || p.refund_status !== "full"
        || !Number.isSafeInteger(p.amount) || p.amount <= 0 || p.amount !== p.refunded_amount
        || !p.verified_at || !p.refunded_at || !(Date.parse(p.refunded_at) >= Date.parse(p.verified_at))) continue;
      completed.push("결제일 " + paidDate(p.verified_at) + " · 전액 취소 완료 · " + cash(p.refunded_amount));
    }
    if (!completed.length) return false;
    guard(f);
    f.preview = null;
    form(false);
    const area = $("#memberRefundRequestContent");
    area.replaceChildren();
    for (const line of completed) {
      const item = document.createElement("p");
      item.textContent = line;
      area.append(item);
    }
    message("이미 취소된 결제는 다시 신청하지 않아도 됩니다. 목록에 없는 결제는 지점에 문의해 주세요.");
    return true;
  }
  async function open(id = null) {
    const owns = memberGroupActor();
    const ticket = id && (state.liveTickets || []).find(t => t.id === id);
    const branch = state.member?.branchId || ticket?.branchId || currentLiveTicket()?.branchId || "";
    if (!owns?.() || (id !== null && (!ticket || !branch || ticket.branchId !== branch))) {
      showToast("로그인 계정과 지점을 확인해 주세요.");
      return;
    }
    const f = { ticket, ticketKey: ticket && ticketKey(ticket), owns, branch, profile:state.member.profileId,
      client:window.TennisNoteDataClient, view:document.body.dataset.activeMemberView };
    current = f;
    $("#memberRefundRequestReason").value = "";
    $("#memberRefundPolicyFallback").checked = false;
    form(false);
    content("본인 결제와 신청 내역을 확인하고 있습니다.");
    message("");
    openAppSheet(sheetId, { initialFocus: ".sheet-head [data-close-member-refund-request]" });
    try {
      const item = await prepare(f);
      guard(f);
      if (item.past) return status(f, item.past);
      f.preview = item.preview;
      f.paidAt = item.paidAt;
      f.binding = JSON.stringify([item.preview, item.paidAt, item.method, item.proof]);
      display(f, item.preview);
    } catch (e) {
      if (!f.ticket && !f.preview && valid(f) && (f.key || !f.branch)) {
        const done = await closedPreissue(f).catch(() => false);
        if (done || !valid(f)) return;
      }
      stop(f, e);
    }
  }
  async function submit() {
    const f = current;
    if (!f?.preview || f.busy) return;
    const reason = $("#memberRefundRequestReason").value.trim();
    const agreed = () => $("#confirmOwnRefundPayment")?.checked
      && (!f.preview.requiresPolicyFallbackConfirmation || $("#memberRefundPolicyFallback").checked);
    if (!valid(f)) return stop(f);
    if (!agreed() || [...reason].length < 2 || reason.length > (f.ticket ? 500 : 450)) {
      return message("본인 결제와 적용 정책을 확인하고 사유를 2자 이상 입력해 주세요.", true);
    }
    if (!window.confirm(f.ticket ? "이 결제의 환불 신청을 접수할까요?" : "환불을 신청할까요? 지점 검토 후 처리됩니다.")) return;
    f.busy = true;
    $("#submitMemberRefundRequest").disabled = true;
    $("#memberRefundRequestReason").disabled = true;
    message("신청 내용을 다시 확인하고 있습니다.");
    let sent = false;
    try {
      const fresh = await prepare(f);
      guard(f);
      if (fresh.past) return status(f, fresh.past);
      requireMatch(agreed() && reason === $("#memberRefundRequestReason").value.trim()
        && f.binding === JSON.stringify([fresh.preview, fresh.paidAt, fresh.method, fresh.proof])
        && !unknown.has(f.key) && !active.has(f.key));
      const body = f.ticket ? { paymentId:fresh.id, operationKey:newMemberRefundOperationKey(), reason,
        expectedRefundAmount:f.preview.refundAmount, expectedUsedSessions:f.preview.usedSessions,
        acceptPolicyFallback:$("#memberRefundPolicyFallback").checked } : { action:"submit", proof:fresh.proof, confirmed:true, reason };
      active.add(f.key);
      unknown.add(f.key);
      sent = true;
      const response = await (f.ticket ? invoke(f, "submit", body) : unissued(f, body)).catch(() => null);
      guard(f);
      const actual = await (f.ticket ? history(f) : unissued(f));
      guard(f);
      requireMatch(actual?.status && (f.ticket ? !response?.request?.requestId || actual.id === response.request.requestId : validReview(actual) &&
        (!response || (validReview(response) && actual.requestId === response.requestId &&
          (actual.revision > response.revision || (actual.revision === response.revision && actual.status === response.status))))));
      status(f, actual);
    } catch (e) { stop(f,e); }
    finally {
      if (sent) active.delete(f.key);
      f.busy = false;
    }
  }
  document.addEventListener("click", event => {
    if (event.target.closest?.("#currentTicketPanel [data-open-member-refund-payments]")) void open();
  });
  return { open, submit };
})();

function openMemberRefundRequest(ticketId) {
  if (ticketId) return memberRefundActions.open(ticketId);
}

function submitMemberRefundRequest() {
  return memberRefundActions.submit();
}


// 각 결제를 열 때 본인의 신청 이력을 직접 확인한다.
async function syncMemberRefundRequests() {
  state.refundRequests = [];
  return Boolean(memberGroupActor());
}
