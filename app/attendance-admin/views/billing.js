function renderAdminReviewOnlyRefund() {
  if (deskPaymentState807() !== "rows") return clearDeskPaymentDialogs807();
  const r=refundFlowState.memberRequest, context=refundFlowState.reviewContext;
  const exact=Boolean(r?.reviewOnly && context && adminReviewOnlyContextCurrent(context));
  $("#refundModalTitle").textContent="회원권 발급 전 환불 검토";
  $("#refundModalContent").innerHTML='<div class="refund-target-summary"><div><strong>2인 수업 · 미발급 검토</strong>'
    + '<span>'+escapeHtml(exact ? adminReviewOnlyStatusLabel(r.status) : "상태 확인 필요")+'</span>'
    + '<small>금액 미확정 · 검토만 가능</small></div></div>'
    + (exact ? '<p><strong>회원 신청 사유</strong><br>'+escapeHtml(r.reason || "사유 확인 필요")+'</p>'
      + (r.rejectionReason ? '<p><strong>회원에게 안내한 사유</strong><br>'+escapeHtml(r.rejectionReason)+'</p>' : '') : '');
  for (const id of ['confirmRefundButton','retryRefundReconcile','cancelManualRefundRequest']) {
    const el=$("#"+id);if(el){el.hidden=true;el.disabled=true;}
  }
  $("#refundFallbackConfirmation").hidden=true;$("#refundTransferReferenceField").hidden=true;
  $("#refundAdminPin").closest("label").hidden=true;
  const edit=exact && ["submitted","reviewing"].includes(r.status) && !adminReviewOnlyUnknownRequests.has(r.requestId);
  let choice=$("#refundReviewReasonChoice");
  if (!choice) {
    choice=document.createElement("select");choice.id="refundReviewReasonChoice";
    choice.setAttribute("aria-label","회원에게 안내할 표준 사유");choice.style.minHeight="44px";
    for (const reason of ["",...adminReviewOnlyReplyReasons]) {
      const option=document.createElement("option");option.value=reason;option.textContent=reason || "안내 사유를 선택해 주세요";choice.append(option);
    }
    choice.addEventListener("change",()=>{
      const valid=adminReviewOnlyReplyReasons.includes(choice.value);
      $("#refundReason").value=valid ? choice.value : "";
      if (valid && !choice.disabled) {
        refundFlowState.message="선택한 사유로 검토를 종료할 수 있습니다. 환불은 실행되지 않습니다.";
        $("#refundFormMessage").textContent=refundFlowState.message;
      }
    });
    $("#refundReason").after(choice);
  }
  choice.hidden=!edit;choice.disabled=!edit || refundFlowState.submitting;
  $("#refundReason").hidden=true;
  $("#refundReasonField").hidden=!edit;
  $("#refundReasonField span").textContent="회원에게 안내할 사유";
  $("#refundReason").disabled=!edit || refundFlowState.submitting;
  const reject=$("#rejectMemberRefundRequest");reject.hidden=!edit;reject.disabled=refundFlowState.loading || refundFlowState.submitting;
  reject.textContent="검토 종료·사유 안내";
  $("#refundFormMessage").textContent=refundFlowState.loading ? "검토 내역을 확인하고 있습니다." : refundFlowState.message;
}


// 정산 화면을 그리는 함수들.
//
// app.js 에서 본문 그대로 옮겨왔다. 전역 함수 선언이라 호출부는 예전과 같고
// renderAll() 도 그대로 이 함수들을 부른다.
// DOM 을 만지므로 domain/ 과 달리 단위 테스트 대상은 아니다.

function renderCoachSettlementPreview() {
  if (deskPaymentState807() !== "rows" || !deskCan("settlement.read")) return clearDeskSettlement807();
  retireBillingColumns("coachSettlementPreviewRows");
  if (!deskCan("settlement.read")) {
    $("#coachSettlementPreviewRows")?.replaceChildren();
    $("#adminSettlementHistory")?.setAttribute("hidden","");
    return;
  }
  $("#adminSettlementHistory")?.removeAttribute("hidden");
  renderAdminSettlementHistory();
  if (!["billing", "settings"].includes(state.view)) return;
  if (!adminDemoMode) {
    const signature = effectiveSettlementPreviewSignature();
    if (effectiveSettlementPreview.context && !effectiveSettlementPreviewContextIsCurrent(effectiveSettlementPreview.context, false)) {
      invalidateEffectiveSettlementPreview();
      renderEffectiveSettlementPreview();
      return;
    }
    // 원본 신원 검증을 재사용합니다. 일반 서버 오류는 context가 있어 자동 재조회하지 않습니다.
    const identityRecovered = !effectiveSettlementPreview.loading && effectiveSettlementPreview.context === null
      && Boolean(effectiveSettlementPreview.error)
      && effectiveSettlementPreviewContextIsCurrent(effectiveSettlementPreviewContext(signature));
    if (effectiveSettlementPreview.signature !== signature || identityRecovered) void refreshEffectiveSettlementPreview(signature);
    else renderEffectiveSettlementPreview();
    return;
  }
  const previewRows = $("#coachSettlementPreviewRows");
  if (previewRows) {
    const ticketById = new Map();
    [...tickets, ...expiredTickets, ...(adminLiveDataState.settlementTickets || [])].forEach((ticket) => {
      if (ticket.id) ticketById.set(String(ticket.id), ticket);
      if (ticket.serverTicketId) ticketById.set(String(ticket.serverTicketId), ticket);
    });
    const completedLessonsByTicket = new Map();
    (adminLiveDataState.lessons || []).forEach((lesson) => {
      if (lesson.serverStatus !== "completed" || !lesson.ticketId) return;
      const key = String(lesson.ticketId);
      const rows = completedLessonsByTicket.get(key) || [];
      rows.push(lesson);
      completedLessonsByTicket.set(key, rows);
    });
    const assignmentByLesson = new Map();
    (adminLiveDataState.substituteAssignments || []).forEach((assignment) => {
      if (!assignment.lesson_id || !["assigned", "completed"].includes(assignment.status)) return;
      assignmentByLesson.set(String(assignment.lesson_id), assignment);
    });
    const recordProgressByTicket = settlementRecordProgressByTicket({ ticketById, assignmentByLesson });
    const monthBillings = billings
      .filter((billing) => billing.status === "paid" && billingMatchesMonth(billing, state.billingMonth));
    const settlementIndexes = {
        ticketById,
        completedLessonsByTicket,
        assignmentByLesson,
        recordProgressByTicket,
      };
    const billedTicketIds = new Set(monthBillings.map((billing) => String(billing.ticketId || "")).filter(Boolean));
    const liveSettlementRows = monthBillings
      .flatMap((billing) => settlementRowsForBilling(billing, settlementIndexes));
    liveSettlementRows.push(...settlementOrphanSubstituteRows(settlementIndexes, billedTicketIds));
    const previewItems = adminDemoMode ? coachSettlementPreview : liveSettlementRows;
    const settlementSummary = $("#coachSettlementSummary");
    if (settlementSummary) {
      const summaries = new Map();
      const countedSessionKeys = new Set();
      previewItems.forEach((item) => {
        const coach = item.linkedTicket === false ? "회원권 미연결" : settlementCoachNameFor(item);
        const current = summaries.get(coach) || {
          coach,
          paidAmount: 0,
          completedLessons: 0,
          settlementAmount: 0,
          issueCount: 0,
        };
        current.paidAmount += Number(item.summaryPaidAmount ?? item.paidAmount) || 0;
        if (!item.sessionKey || !countedSessionKeys.has(item.sessionKey)) {
          current.completedLessons += Number(item.lessonCount) || 0;
          if (item.sessionKey) countedSessionKeys.add(item.sessionKey);
        }
        current.settlementAmount += settlementAmountFor(item);
        if (item.linkedTicket === false) current.issueCount += 1;
        summaries.set(coach, current);
      });
      settlementSummary.innerHTML = [...summaries.values()]
        .sort((left, right) => left.coach === "회원권 미연결" ? -1 : right.settlementAmount - left.settlementAmount)
        .map((item) => `
          <article>
            <span>${escapeHtml(item.coach)}</span>
            <strong>${money.format(item.settlementAmount)}원</strong>
            <small>완료 ${item.completedLessons}회 · 결제 ${money.format(item.paidAmount)}원${item.issueCount ? ` · 연결 확인 ${item.issueCount}건` : ""}</small>
          </article>`)
        .join("") || '<article><span>정산 내역</span><strong>0원</strong><small>선택한 달의 결제 내역이 없습니다.</small></article>';
    }
    state.settlementPage = normalizeDashboardPage(previewItems.length, state.settlementPage, billingPageSize);
    const visiblePreviewItems = previewItems.slice(
      state.settlementPage * billingPageSize,
      (state.settlementPage + 1) * billingPageSize,
    );
    previewRows.innerHTML = visiblePreviewItems
      .map((item) => {
        const settlementCoach = settlementCoachNameFor(item);
        const rule = settlementRuleFor(settlementCoach);
        const transferred = item.coach !== item.actualCoach;
        const ruleLabel = item.substituteSettlementMode === "none"
          ? "정산 없음"
          : item.substituteHourlyRate
          ? `대타 시급 ${money.format(item.substituteHourlyRate)}원`
          : rule.method === "hourly" ? `시급 ${money.format(rule.hourly)}원` : `${Math.round(rule.ratio * 10)}:${10 - Math.round(rule.ratio * 10)}`;
        return `
          <tr>
            <td><strong>${escapeHtml(item.member)}</strong><br><small>${Number(item.lessonCount) || 0}/${Number(item.totalLessons || item.lessonCount) || 0}회 완료</small></td>
            <td class="${item.linkedTicket === false ? "payment-link-warning" : ""}">${escapeHtml(item.coach)}${item.linkedTicket === false ? "<br><small>회원권 연결 후 정산 가능</small>" : transferred ? `<br><small>대타 ${escapeHtml(item.actualCoach)} · 정산 ${escapeHtml(settlementCoach)}</small>` : "<br><small>담당 코치 진행</small>"}</td>
            <td>${money.format(item.paidAmount)}원<br><small>${escapeHtml(item.paymentMethod)} · ${escapeHtml(item.discount)}</small></td>
            <td><strong>${money.format(item.settlementBase)}원</strong><br><small>${item.paymentMethod === "카드" ? "부가세 제외 현금가" : "실결제 기준"}</small></td>
            <td>${escapeHtml(ruleLabel)}<br><small>${transferred ? "대타 이관 적용" : "기본 정산"}</small></td>
            <td><strong>${money.format(settlementAmountFor(item))}원</strong></td>
          </tr>`;
      })
      .join("") || '<tr><td colspan="6" class="empty-text">실제 결제 내역이 없습니다.</td></tr>';
    renderDashboardPager(
      "#coachSettlementPreviewPager",
      previewItems.length,
      state.settlementPage,
      "settlement",
      billingPageSize,
    );
  }

}

function renderPaymentAdminGateStatus() {
  const target = $("#paymentAdminGateStatus");
  if (!target) return;
  const ready = deskCan("refund.approve") && adminPaymentCancelReady();
  const pinSetupRequired = adminPinNeedsSetup();
  const tone = ready ? "good" : adminImportAuthState.loading ? "neutral" : "warn";
  target.innerHTML = `
    <article class="payment-admin-gate-card ${tone}">
      <div>
        <strong>${ready ? "결제취소·환불 가능" : pinSetupRequired ? "위험 작업 잠금 · PIN 설정 필요" : "결제취소·환불 잠금"}</strong>
        <span>${escapeHtml(ready ? "관리자 로그인과 권한이 확인되어 결제취소와 환불 계산을 진행할 수 있습니다." : !deskCan("refund.approve") ? "환불 승인 권한이 필요합니다." : adminPaymentCancelBlockedMessage())}</span>
        ${pinSetupRequired ? '<button class="ghost-button small-button" type="button" data-jump="settings" data-settings-tab="security">보안 설정 열기</button>' : ""}
      </div>
      ${badge(tone, ready ? "관리자 확인됨" : pinSetupRequired ? "PIN 설정 필요" : "관리자 확인 필요")}
    </article>`;
}

function billingSafeUiTone(value = "", fallback = "neutral") {
  const tone = String(value || "").toLowerCase();
  return ["good", "ready", "warn", "danger", "neutral", "pending", "setup"].includes(tone) ? tone : fallback;
}

function billingCoachLabel(item = {}) {
  if (item.oneDayBookingId) {
    const booking = oneDayBookingForBilling(item);
    return getCoachName(booking?.coachId || "") || "코치 확인 필요";
  }
  const ticket = linkedTicketForBilling(item);
  return getCoachName(ticket?.coachId || "") || "코치 미지정";
}

function billingNeedsProcessingDetail(item = {}) {
  return item.status !== "paid"
    || paymentRequiresTicketRepair(item)
    || ["confirming", "confirmation_failed"].includes(String(item.bankTransferState || ""));
}

function billingDangerActionsMarkup(item, index) {
  if (!deskCan("refund.approve")) return "";
  if (["check", "unverified", "failed", "server_ready"].includes(item.status)) return paymentPendingMoreActions(item, index);
  if (item.status === "paid") return paymentApprovedMoreActions(item, index);
  return "";
}

function billingInlineReviewMarkup(item, index, inlineContext, inlineOpen) {
  if (paymentRequiresTicketRepair(item)) return "";
  if (adminPinNeedsSetup()) {
    return `<div class="billing-pin-lock" role="note">
      ${badge("warn", "잠금 · PIN 설정 필요")}
      <span>회원권 수정 전에 운영 PIN을 설정해 주세요.</span>
      <button class="ghost-button small-button" type="button" data-jump="settings" data-settings-tab="security">보안 설정 열기</button>
    </div>`;
  }
  const label = inlineContext.ticket ? (inlineOpen ? "수정 닫기" : "회원권 확인·수정") : "회원권 연결";
  return `<button class="small-button ghost-button billing-inline-open" type="button" data-billing-member-review="${index}" aria-expanded="${inlineOpen ? "true" : "false"}">${label}</button>`;
}

function billingRowDetailMarkup(item, index, entry, inlineContext, inlineOpen) {
  const receiptReview = deskReceiptReview(item);
  const approval = receiptReview ? {detail:receiptReview.label}
    : item.status === "paid" && !item.ticketId && item.purchaseGroupKey
    ? {detail:"공동 주문의 납부와 발급 내역을 확인하세요."} : paymentApprovalDisplay(item);
  const processing = billingNeedsProcessingDetail(item);
  const sourceDetail = `${escapeHtml(item.item || "결제")}${item.providerPaymentId ? ` · ${escapeHtml(item.providerPaymentId)}` : ""}${item.source ? ` · ${escapeHtml(paymentSourceText(item))}` : ""}`;
  const review = billingInlineReviewMarkup(item, index, inlineContext, inlineOpen);
  const memberRefundRequest = memberRefundRequestForBilling(item);
  const reviewOnly = adminReviewOnlyRefundItem(item);
  const danger = reviewOnly ? "" : billingDangerActionsMarkup(item, index);
  // The list can be missing booking fields. Only the server preview decides.
  const mayReview = deskCan("refund.approve");
  const linkNote = mayReview && !reviewOnly && paymentRequiresTicketRepair(item)
    ? '<small role="note">목록에서 회원권 연결이 확인되지 않습니다. 환불 계산으로 서버 기록을 먼저 확인하세요.</small>'
    : "";
  const refund = !mayReview ? "" : reviewOnly ? `<button type="button" class="small-button" data-refund-payment="${index}">미발급 검토·내역</button>` : item.status === "paid" ? paymentRefundButtonFor(item, index) : "";
  return `${linkNote}${refund}<details class="payment-row-detail ${processing ? "is-processing" : "is-complete"}">
    <summary>${processing ? "처리 상세" : "상세·위험 작업"}</summary>
    ${approval.detail ? `<p>${escapeHtml(approval.detail)}</p>` : ""}
    ${billingPriceDetails(item)}
    ${review}
    ${reviewOnly ? `<p class="billing-member-refund-request"><strong>회원권 발급 전 검토 · 금액 미확정</strong><span>${escapeHtml(memberRefundRequest ? adminReviewOnlyStatusLabel(memberRefundRequest.status) : "동일 결제의 신청 내역 확인 필요")}</span></p>` : memberRefundRequest ? `<p class="billing-member-refund-request"><strong>회원 환불 요청 · ${escapeHtml(memberRefundRequest.status || "submitted")}</strong><span>${escapeHtml(memberRefundRequest.reason || "사유 확인")}</span></p>` : ""}
    ${danger}
    <details class="payment-source-details"><summary>원본·시도 이력</summary><span>${sourceDetail}</span>${billingAttemptHistoryMarkup(entry)}</details>
  </details>`;
}

function currentBillingMonthKst() {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

// Resolve the entire branch first. A later refund or a different month can contradict a paid copy.
function deskSalesForPeriod(items, ledger, matches) {
  const eligible = item => item.status === "paid" && billingIncludedInRevenue(item) && matches(item);
  const keys = new Set(items.filter(eligible).map(deskLedgerKey));
  const paid = [];
  let total = 0;
  for (const row of ledger) {
    if (row.conflict || row.net === null || !keys.has(deskLedgerKey(row.item))) continue;
    const amount = deskReceiptAmount(row.item);
    if (amount === null) continue;
    paid.push(row.item);
    total += amount;
  }
  return { paid, total:Number.isSafeInteger(total) ? total : null, excluded:keys.size - paid.length };
}

function billingMonthSales(items, month, ledger = deskLedger(items)) {
  const result = deskSalesForPeriod(items,ledger,item => billingEffectiveMonth(item) === month);
  return { monthPaidBillings:result.paid, monthPaidAmount:result.total, excluded:result.excluded };
}

function deskSalesAmountLabel(amount,excluded) {
  if (amount === null || excluded) return "확인 필요";
  return money.format(amount) + "원";
}

function deskSalesExclusion(count) {
  return count ? " · 금액·상태 등 미확정 " + count + "건 제외" : "";
}

function isFrontDeskDeposit(item) {
  return String(item.method || "").toLowerCase() === "bank_transfer"
    && item.status === "server_ready"
    && !item.approvalPending
    && !["confirming", "confirmation_failed", "cancelled", "expired"].includes(String(item.bankTransferState || ""));
}

function deskReceiptReview(item) {
  if (!deskManualReceipt(item) || !["paid","refunded"].includes(item.status)) return null;
  const facts = deskPaymentFacts(item);
  const refund = item.status === "refunded" || item.refundedAmount > 0 || item.refundedAt ||
    (item.refundStatus && item.refundStatus !== "none");
  if (!refund && facts.net !== null) return null;
  return { ...facts, group:refund ? "refund" : "action" };
}

function billingGroupsForMonth(items) {
  const all = groupedBillingAttempts(items);
  const groups = {
    deposit: groupedBillingAttempts(items.filter(isFrontDeskDeposit)),
    all, action: [], verifying: [], done: [], refund: [],
  };
  groups.pending = [];
  for (const entry of all) {
    const item = entry.primary;
    const group = deskReceiptReview(item)?.group || billingFilterGroup(item);
    groups[group]?.push(entry);
    if (group === "action" || group === "verifying") groups.pending.push(entry);
  }
  groups.refundPending = groups.refund.filter(({primary}) => deskManualReceipt(primary)
    ? deskPaymentFacts(primary).net === null : !["cancelled","refunded"].includes(primary.status));
  return groups;
}

function billingPreviousMonthOptions(items, today, excludedMonth) {
  const options = new Map();
  const months = new Map();
  for (const item of items) {
    const month = billingEffectiveDate(item).slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month >= today || month === excludedMonth) continue;
    if (!months.has(month)) months.set(month, []);
    months.get(month).push(item);
  }
  for (const month of [...months.keys()].sort().reverse()) {
    const groups = billingGroupsForMonth(months.get(month));
    for (const [key, label] of Object.entries({ deposit: "입금 확인", action: "확인 필요", verifying: "결제 대기", refundPending: "취소·환불 미처리" })) {
      const entries = groups[key];

      if (entries.length) options.set(month + "|" + key, month + " " + label + " " + entries.length + "건");
    }
  }
  return options;
}

function renderBillingMonthNavigation(items) {
  const host = $("#billingMonthNavigation");
  if (!host) return;
  host.replaceChildren();
  host.hidden = Boolean(adminBillingRepairContext);
  if (host.hidden) return;
  const today = currentBillingMonthKst();
  const options = new Map();
  if (adminBankTransferOrder) {
    const note = document.createElement("span");
    note.textContent = "알림에서 지정한 결제만 조회 중";
    host.append(note);
    options.set(state.billingMonth + "|" + state.billingFilter, "선택 월 목록으로");
  }
  if (state.billingMonth !== today) options.set(today + "|deposit", "이번 달 입금 보기");
  const initialOptions = options.size;
  for (const [key, label] of billingPreviousMonthOptions(items, today, state.billingMonth)) options.set(key, label);
  host.hidden = !options.size;
  if (!options.size) return;
  const select = document.createElement("select");
  select.setAttribute("aria-label", "지난 미처리 내역과 월 이동");
  select.title = "월과 처리할 내역 선택";
  select.add(new Option(options.size > initialOptions
    ? "지난 미처리" : "목록 이동", ""));
  for (const [value, label] of options) select.add(new Option(label, value));
  host.append(select);
}

function deskPaymentNotice807(read) {
  return read === "loading" ? "결제 내역 확인 중" :
    read === "empty" ? "조회된 내역 없음 · 지점과 조회 권한 확인 필요" :
    "결제 내역 확인 필요 · 지점과 권한을 확인한 뒤 새로고침하세요.";
}

function clearDeskSettlement807() {
  retireBillingColumns("coachSettlementPreviewRows");
  for (const id of ["coachSettlementPreviewRows","coachSettlementSummary","coachSettlementPreviewPager",
    "adminSettlementHistoryMessage","adminSettlementHistoryDetails","adminR3SettlementPreviewDetails",
    "adminR3SettlementWriterMessage","adminR3PayoutMessage","adminR3PayoutReadback"]) {
    document.getElementById(id)?.replaceChildren();
  }
  const coach = $("#adminSettlementHistoryCoach");
  if (coach) { coach.replaceChildren(); delete coach.dataset.options; }
  $("#adminR3PayoutDetails")?.setAttribute("hidden","");
  $("#adminSettlementHistory")?.setAttribute("hidden","");
}

function clearDeskPaymentDialogs807() {
  // Detach the presentation only. Never reset an in-flight request or its operation key.
  for (const id of ["refundModal","paymentCancelModal"]) {
    const modal = document.getElementById(id);
    if (!modal) continue;
    modal.hidden = true;
    for (const field of modal.querySelectorAll("input,textarea")) {
      if (field.type === "checkbox") field.checked = false;
      else field.value = "";
    }
  }
  for (const id of ["refundModalContent","refundFormMessage","paymentCancelModalContent","paymentCancelFormMessage"]) {
    document.getElementById(id)?.replaceChildren();
  }
  if (!refundFlowState.submitting && !refundFlowState.loading) closeRefundModal();
  if (!paymentCancelFlowState.submitting) {
    closePaymentCancelModal();
    paymentCancelFlowState.memberRequest = null;
  }
}

// Local only. Search inside the authorised visible status, before paging.
const deskNameFilter84 = (() => {
  let scope = "", filter = "", month = "";
  function reset() {
    const input = $("#deskNameInput84");
    if (input) input.value = "";
    const label = $("#deskNameFilter84");
    if (label) label.hidden = true;
    const note = $("#deskNameCount84");
    if (note) note.textContent = "";
    scope = filter = month = "";
  }
  const key = text => String(text || "").normalize("NFC").replace(/\s+/g,"").toLowerCase();
  function select(rows,ready) {
    const input = $("#deskNameInput84");
    const label = $("#deskNameFilter84");
    const note = $("#deskNameCount84");
    const current = state.view === "billing" && ready && !adminBillingRepairContext && !adminBankTransferOrder
      && ["action","verifying","pending","deposit","done","refund","refundPending","sales"].includes(state.billingFilter)
      && deskScope();
    if (!input || !label || !note || !current) { reset(); return rows; }
    if (current !== scope || state.billingFilter !== filter || state.billingMonth !== month) reset();
    scope = current;
    filter = state.billingFilter;
    month = state.billingMonth;
    label.hidden = false;
    input.oninput = () => {
      if (!scope || state.view !== "billing" || scope !== deskScope()) { reset(); return; }
      if (input.disabled || document.querySelector("#billingRows [data-billing-inline-index]")) return;
      state.billingPage = 0;
      renderBilling();
    };
    const query = key(input.value);
    const result = query ? rows.filter(entry => key(entry.primary.member || "회원").includes(query)) : rows;
    note.textContent = query ? "이름 검색 " + result.length + "건 · 아래 합계는 검색 전 기준" : "";
    return result;
  }
  window.addEventListener("pagehide", reset);
  return {reset,select};
})();

function clearDeskPaymentSurfaces807(read) {
  deskNameFilter84.reset();
  retireBillingColumns("billingRows");
  state.billingInlineIndex = null;
  const notice = deskPaymentNotice807(read);
  for (const id of ["billingRows","billingPager","billingMonthNavigation","billingLog","paymentChargeAudit",
    "paymentAdminGateStatus","billingActualPaidSummary","billingMonthPaidCount","deskBillingScope",
    "rechargeRows","rechargePager"]) document.getElementById(id)?.replaceChildren();
  for (const key of ["#billingRequestCount","#billingCheckCount","#ticketRechargeCount","#billingMonthPaidAmount","#metricBilling","[data-billing-count]"]) {
    for (const element of document.querySelectorAll(key)) element.textContent = "—";
  }
  const status = $("#serverPaymentSyncStatus");
  if (status) status.textContent = notice;
  const sales = $("#dashboardSalesAmount");
  if (sales) sales.textContent = read === "loading" ? "확인 중" : "확인 필요";
  const metric = $("#metricBilling")?.parentElement;
  if (metric) {
    metric.onclick = null;
    const detail = metric.querySelector("small");
    if (detail) detail.textContent = "결제 내역 확인 필요";
  }
  if ($("#dashboardSales")) $("#dashboardSales").onclick = null;
  // The record summary includes payment-related tasks even when billing is not the active view.
  const recordDetail = $("#dashboardReportSummary [data-desk-record-detail]");
  if (recordDetail) recordDetail.textContent = "기록과 요청 확인 필요";
  for (const entry of deskNav) if (entry.target === "billing") delete entry.expected;
  const queue = $("#dashboardFrontDesk .front-desk-queue");
  if (queue) {
    queue.renderedContent = "";
    queue.querySelector("[data-desk-deposit]")?.remove();
    queue.querySelector("select")?.closest("label")?.remove();
  }
  for (const jump of document.querySelectorAll('#adminTaskList [data-jump="billing"], #adminTaskList [data-desk-task^="결제"]')) jump.closest("article")?.remove();
  if (deskList?.view === "billing" || deskList?.key === "records") deskClearList();
  clearDeskPaymentDialogs807();
  clearDeskSettlement807();
}


const deskAriaOwner810 = new WeakMap();
function syncOnsitePermission810() {
  const onsite = $("#openOnsitePaymentButton");
  if (!onsite) return;
  const denied = !deskCan("payment.collect");
  onsite.toggleAttribute("data-desk-no-collect", denied);
  if (denied) {
    if (!deskAriaOwner810.has(onsite)) deskAriaOwner810.set(onsite, onsite.getAttribute("aria-disabled"));
    onsite.setAttribute("aria-disabled", "true");
    onsite.dataset.deskDenied = "1";
  } else {
    if (deskAriaOwner810.has(onsite) && onsite.getAttribute("aria-disabled") === "true") {
      const prior = deskAriaOwner810.get(onsite);
      if (prior === null) onsite.removeAttribute("aria-disabled");
      else onsite.setAttribute("aria-disabled", prior);
    }
    deskAriaOwner810.delete(onsite);
    delete onsite.dataset.deskDenied;
  }
}

function renderBilling() {
  syncOnsitePermission810();
  const read = deskPaymentState807();
  if (read !== "rows") return clearDeskPaymentSurfaces807(read);
  retireBillingColumns("billingRows");
  syncSharedPaymentRequests();
  state.billingFilter = ["pending", "sales", "refundPending", "undated", "deposit", "action", "verifying", "done", "refund"].includes(state.billingFilter) ? state.billingFilter : "action";
  state.billingMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(state.billingMonth)
    ? state.billingMonth
    : currentBillingMonthKst();
  const branchBillings = deskBranchPayments();
  const ledger = deskLedger(branchBillings);
  const operationalMonthBillings = branchBillings.filter((item) => billingOperationalMonthMatches(item, state.billingMonth));
  const billingGroups = billingGroupsForMonth(operationalMonthBillings);
  billingGroups.undated = groupedBillingAttempts(branchBillings.filter((item) => isFrontDeskDeposit(item)
    && !/^\d{4}-(0[1-9]|1[0-2])$/.test(billingEffectiveDate(item).slice(0, 7))));
  const rechargeTargets = operationBranchTickets().filter((ticket) => ticket.remaining <= 1);
  const { monthPaidBillings, monthPaidAmount, excluded } = billingMonthSales(branchBillings, state.billingMonth, ledger);
  if (state.billingFilter === "sales" && !deskCan("sales.total")) state.billingFilter = "pending";
  billingGroups.sales = deskCan("sales.total") ? groupedBillingAttempts(monthPaidBillings) : [];
  for (const key of ["sales","refundPending"]) {
    const tab = document.querySelector('[data-billing-filter="' + key + '"]');
    if (tab) tab.hidden = state.billingFilter !== key;
  }
  const undated = $('[data-billing-filter="undated"]');
  if (undated) undated.hidden = !billingGroups.undated.length;
  if (state.billingFilter === "undated" && !billingGroups.undated.length) state.billingFilter = "deposit";
  renderBillingMonthNavigation(branchBillings);
  const actual = deskSalesForPeriod(branchBillings,ledger,item => billingEffectiveDate(item).slice(0,7) === state.billingMonth);
  const excludedDuplicateBillings = branchBillings.filter((item) => (
    String(item.revenueAttributionStatus || "") === "duplicate_excluded"
    && (billingEffectiveMonth(item) === state.billingMonth || billingEffectiveDate(item).slice(0, 7) === state.billingMonth)
  ));
  const excludedCohortBillings = branchBillings.filter((item) => (
    String(item.revenueAttributionStatus || "") === "cohort_excluded"
    && (billingEffectiveMonth(item) === state.billingMonth || billingEffectiveDate(item).slice(0, 7) === state.billingMonth)
  ));

  $("#billingRequestCount").textContent = `${billingGroups.action.length}건`;
  $("#billingCheckCount").textContent = `${billingGroups.verifying.length}건`;
  $("#ticketRechargeCount").textContent = `${rechargeTargets.length}개 회원권`;
  if ($("#billingMonthFilter")) $("#billingMonthFilter").value = state.billingMonth;
  if ($("#billingMonthTotalLabel")) $("#billingMonthTotalLabel").textContent = billingMonthLabel(state.billingMonth);
  const listReady = deskReadable("billing") && !serverPaymentSyncState.loading && dashboardSummaryPaymentReady();
  const salesReady = listReady && deskCan("sales.total");
  if ($("#billingMonthPaidAmount")) $("#billingMonthPaidAmount").textContent = !salesReady ? "확인 중" : deskSalesAmountLabel(monthPaidAmount,excluded);
  if ($("#billingMonthPaidCount")) $("#billingMonthPaidCount").textContent = !salesReady ? "매출 자료 확인 필요" : `매출 귀속 ${monthPaidBillings.length}건` + deskSalesExclusion(excluded);
  if ($("#billingActualPaidSummary")) {
    const exclusionLabels = [
      excludedDuplicateBillings.length ? `중복 근거 ${excludedDuplicateBillings.length}건` : "",
      excludedCohortBillings.length ? `확정 코호트 외 ${excludedCohortBillings.length}건` : "",
    ].filter(Boolean);
    $("#billingActualPaidSummary").textContent = !salesReady ? "" : `실제 결제일 기준 ${actual.paid.length}건 · ${deskSalesAmountLabel(actual.total,actual.excluded)}${deskSalesExclusion(actual.excluded)}${exclusionLabels.length ? ` · ${exclusionLabels.join(" · ")} 제외` : ""}`;
  }
  const unconfirmedSettlementCount = operationalMonthBillings.filter((item) => item.settlementSnapshot && settlementBaseAmountForBilling(item) === null).length;
  if (salesReady && deskCan("settlement.read") && unconfirmedSettlementCount && $("#billingActualPaidSummary")) {
    $("#billingActualPaidSummary").textContent += ` · 정산 미확정 ${unconfirmedSettlementCount}건은 예상 정산 합계에서 제외`;
  }
  renderPaymentAdminGateStatus();
  renderPaymentChargeAudit();
  $$('[data-billing-count]').forEach((count) => {
    count.textContent = String(billingGroups[count.dataset.billingCount]?.length || 0);
  });
  $$('[data-billing-filter]').forEach((button) => button.classList.toggle("is-active", !adminBillingRepairContext && button.dataset.billingFilter === state.billingFilter));

  const syncTarget = $("#serverPaymentSyncStatus");
  if (syncTarget) {
    const syncTone = billingSafeUiTone(serverPaymentSyncState.tone);
    syncTarget.innerHTML = `
      <div class="payment-sync-card ${syncTone}">
        <span role="status">${escapeHtml(deskSyncLabel(serverPaymentSyncState,listReady))}</span>
        ${salesReady && !adminDemoMode ? `<details><summary>조회 상세</summary>${escapeHtml(serverPaymentSyncState.message)}</details>` : ""}
      </div>${adminBillingRepairContext ? '<p role="status">회원권 연결 확인 · 전체기간 · 읽기 전용 목록입니다. 기존 월 또는 상태를 선택하면 원래 목록으로 돌아갑니다.</p>' : ""}`;
  }

  const repairPaymentKey = adminBillingRepairContext?.paymentKey || "";
  const scopedBillings = repairPaymentKey
    ? groupedBillingAttempts(branchBillings.filter((item) => billingRecordPaymentKey(item) === repairPaymentKey))
    : adminBillingRepairContext
      ? groupedBillingAttempts(branchBillings).filter((entry) => paymentRequiresTicketRepair(entry.primary))
      : adminBankTransferOrder
        ? groupedBillingAttempts(branchBillings.filter((item) => String(item.serverPaymentId || "") === adminBankTransferOrder))
        : (billingGroups[state.billingFilter] || []);
  deskBillingSummary(scopedBillings,state.billingFilter,state.billingMonth,listReady,ledger);
  const filteredBillings = deskNameFilter84.select(scopedBillings,listReady);
  state.billingPage = normalizeDashboardPage(filteredBillings.length, state.billingPage, billingPageSize);
  const visibleBillings = filteredBillings.slice(
    state.billingPage * billingPageSize,
    (state.billingPage + 1) * billingPageSize,
  );
  $("#billingRows").innerHTML = visibleBillings.length ? visibleBillings
    .map(
      (entry) => {
        const item = entry.primary;
        const index = billings.indexOf(item);
        const orderAmount = deskReceiptAmount(item);
        const review = deskReceiptReview(item);
        const approval = review ? {tone:review.net === null ? "warn" : "neutral",label:review.group === "refund" ? "환불 내역" : "확인 필요"}
          : item.status === "paid" && !item.ticketId && !item.oneDayBookingId && item.purchaseGroupKey
          ? {tone:"neutral",label:"납부 확인 · 공동권 확인",detail:"상대 납부와 발급 여부를 확인하세요."}
          : paymentApprovalDisplay(item);
        const requested = isFrontDeskDeposit(item)
          ? billingEffectiveDate({ requestedAt: item.requestedAt || item.requested_at, createdAt: item.createdAt || item.created_at }) : "";
        const depositDeadline = String(item.method || "").toLowerCase() === "bank_transfer" && item.status === "server_ready" && item.depositDueAt
          ? notificationDateTimeLabel(item.depositDueAt) : "";
        const inlineContext = deskReadable("members") ? billingMemberTicketContext(item) : {};
        const inlineOpen = !adminBillingRepairContext && state.billingInlineIndex === index
          && Boolean(inlineContext.member && inlineContext.ticket);
        const inlineTicketCount = inlineContext.member
          ? memberOperationalTickets(inlineContext.member).length
          : 0;
        return `
        <tr class="payment-sheet-row ${billingSafeUiTone(approval.tone)}" ${isFrontDeskDeposit(item) ? "data-deposit-row" : ""}>
          <td>${badge(billingSafeUiTone(approval.tone), approval.label)}${approval.detail && billingNeedsProcessingDetail(item) ? `<br><small>${escapeHtml(approval.detail)}</small>` : ""}</td>
          <td><strong>${escapeHtml(item.member || "회원")}</strong><br><small>${["cash","bank_transfer"].includes(item.method) ? badge("neutral",item.environment === "테스트" || paymentEnvironment(item) === "테스트" ? "테스트 표기" : "환경 미확인") : paymentEnvironmentBadge(item)}</small></td>
          <td>${billingProduct94(item)}${entry.attemptCount > 1 ? `<br><small>${escapeHtml(billingAttemptSummary(entry))}</small>` : ""}</td>
          <td>${billingPrice94(item,orderAmount,requested,ledger)}</td>
          <td>${isFrontDeskDeposit(item) && window.TennisNoteBankInbox?.reported?.(item.serverPaymentId) ? "<strong>회원 신고 · 입금 미확정</strong><br>" : ""}${paymentConfirmationMarkup(item)}${deskPaymentDetail(item,ledger)}${depositDeadline ? `<br><small>입금 기한 ${escapeHtml(depositDeadline)}</small>` : ""}${review?.net !== null && paymentCancellationAuditDetail(item) ? `<br><small>${item.status === "refunded" ? "환불 완료 · " : "취소 완료 · "}${escapeHtml(paymentCancellationAuditDetail(item))}</small>` : ""}</td>
          <td class="payment-sheet-approval">${adminBillingRepairContext ? "기존 목록에서 상세 확인" : `${deskPaymentAction(item, index)}${billingRowDetailMarkup(item, index, entry, inlineContext, inlineOpen)}`}</td>
          <td class="billing-settlement-cell"><strong>${deskCan("settlement.read") ? escapeHtml(billingCoachLabel(item)) : ""}</strong><br>${deskCan("settlement.read") ? billingSettlementApprovalMarkup(item) : ""}</td>
        </tr>
        ${inlineOpen ? `<tr class="member-inline-editor-row member-inline-sheet-row billing-inline-editor-row" data-billing-inline-index="${index}">
          <td colspan="7">${memberQuickEditorMarkup(inlineContext.member, inlineContext.ticket, {
            embedded: true,
            context: "billing",
            hideSchedule: true,
            ticketPosition: 0,
            ticketCount: inlineTicketCount,
          })}</td>
        </tr>` : ""}`;
      },
    )
    .join("") : `<tr><td colspan="7" class="empty-text">${serverPaymentSyncState.loading
      ? "결제 내역을 불러오는 중입니다."
      : filteredBillings.length < scopedBillings.length ? "선택한 월과 상태에서 일치하는 회원이 없습니다."
      : repairPaymentKey ? "이 결제를 현재 지점에서 찾지 못했습니다. 결제 목록을 새로고침한 뒤 다시 확인해 주세요."
      : adminBillingRepairContext ? "현재 지점에 확인할 연결 대상이 없습니다."
      : !adminBankTransferOrder && state.billingFilter === "sales" && salesReady && excluded
        ? "매출로 확인된 내역이 없습니다. 제외된 결제 내역을 새로고침해 주세요."
      : "선택한 달과 상태의 결제 내역이 없습니다."}</td></tr>`;
  const deskNameInput = $("#deskNameInput84");
  if (deskNameInput) deskNameInput.disabled = !!$("#billingRows [data-billing-inline-index]");
  renderDashboardPager("#billingPager", filteredBillings.length, state.billingPage, "billing", billingPageSize);
  if (listReady) mountBillingColumns("billingRows", visibleBillings);

  state.rechargePage = normalizeDashboardPage(rechargeTargets.length, state.rechargePage, billingPageSize);
  const visibleRechargeTargets = rechargeTargets.slice(
    state.rechargePage * billingPageSize,
    (state.rechargePage + 1) * billingPageSize,
  );
  $("#rechargeRows").innerHTML = visibleRechargeTargets.length ? visibleRechargeTargets
    .map(
      (ticket, index) => `
        <tr>
          <td>${escapeHtml(ticket.member)}</td>
          <td>${escapeHtml(ticket.product)}</td>
          <td><strong>${Number(ticket.remaining) || 0}회</strong></td>
          <td>${ticket.remaining === 0 ? "즉시 충전 필요" : "다음 수업 전 안내"}</td>
          <td><button class="small-button" type="button" data-renew-ticket="${escapeHtml(ticket.serverTicketId || "")}" data-renew-member="${escapeHtml(ticket.member)}">연장 등록</button></td>
        </tr>`,
    )
    .join("") : '<tr><td colspan="5" class="empty-text">연장 확인이 필요한 회원권이 없습니다.</td></tr>';
  renderDashboardPager("#rechargePager", rechargeTargets.length, state.rechargePage, "recharge", billingPageSize);

  const serverCancellationLogs = operationalMonthBillings
    .map(item => item.status === "refunded" && deskReceiptReview(item)?.net === null
      ? (item.member || "회원") + " · " + (item.item || "결제") + " · 환불액 확인 필요"
      : paymentCancellationAuditLog(item))
    .filter(Boolean);
  $("#billingLog").innerHTML = [...new Set([...serverCancellationLogs, ...billingLogs])]
    .slice(0, 20)
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join("");
}

function renderPaymentChargeAudit() {
  if (deskPaymentState807() !== "rows") return $("#paymentChargeAudit")?.replaceChildren();
  const target = $("#paymentChargeAudit");
  if (!target) return;
  const tracked = groupedBillingAttempts(deskBranchPayments()
    .filter((item) => item.providerPaymentId || item.source === "Supabase 결제"))
    .slice(0, 6);
  target.innerHTML = tracked.length
    ? tracked.map((entry) => {
        const item = entry.primary;
        const review = deskReceiptReview(item);
        const status = review ? {tone:review.net === null ? "warn" : "neutral",label:review.label,
          detail:review.net === null ? "수납 내역을 다시 확인하세요." : "환불 후 " + money.format(review.net) + "원"}
          : chargeStatusForPayment(item);
        return `
          <article class="payment-charge-card ${status.tone}">
            <div>
              <span>${escapeHtml(item.member)}</span>
              <strong>${escapeHtml(item.item)}</strong>
              <small>${escapeHtml(status.detail)}</small>
              ${entry.attemptCount > 1 ? `<small class="payment-attempt-summary">${escapeHtml(billingAttemptSummary(entry))}</small>` : ""}
              ${item.ticketId ? `<small>회원권 ${escapeHtml(String(item.ticketId).slice(0, 8))}</small>` : ""}
            </div>
            ${badge(status.tone, status.label)}
          </article>`;
      }).join("")
    : "<p class='empty-text'>결제 내역을 불러오면 회원권 충전 상태가 표시됩니다.</p>";
}

function renderRefundModal() {
  if (deskPaymentState807() !== "rows") return clearDeskPaymentDialogs807();
  if (refundFlowState.reviewOnly) return renderAdminReviewOnlyRefund();
  if ($("#refundModalTitle")) $("#refundModalTitle").textContent="환불 계산 및 확정";
  if ($("#refundAdminPin")) $("#refundAdminPin").closest("label").hidden=false;
  if ($("#refundReason")) $("#refundReason").disabled=false;
  if ($("#refundReason")) $("#refundReason").hidden=false;
  if ($("#refundReviewReasonChoice")) $("#refundReviewReasonChoice").hidden=true;
  if ($("#refundReasonField span")) $("#refundReasonField span").textContent="환불 사유";
  if ($("#rejectMemberRefundRequest")) $("#rejectMemberRefundRequest").textContent="요청 반려";
  const target = $("#refundModalContent");
  const fallback = $("#refundFallbackConfirmation");
  const message = $("#refundFormMessage");
  const confirmButton = $("#confirmRefundButton");
  const reconcileButton = $("#retryRefundReconcile");
  const cancelManualRequestButton = $("#cancelManualRefundRequest");
  const reasonField = $("#refundReasonField");
  const transferReferenceField = $("#refundTransferReferenceField");
  const rejectMemberRequestButton = $("#rejectMemberRefundRequest");
  const item = refundFlowPaymentItem() || {};
  const manualCashRefund = isManualCashRefundItem(item);
  if (!target) return;
  if (refundFlowState.loading) {
    target.innerHTML = `<div class="refund-loading">결제와 이용권 기록을 확인하고 있습니다.</div>`;
  } else if (!refundFlowState.preview) {
    target.innerHTML = `<div class="refund-loading">${escapeHtml(refundFlowState.message || "환불 계산값을 불러오지 못했습니다.")}</div>`;
  } else {
    const preview = refundFlowState.preview;
    const policySource = preview.policySnapshotSource === "current_policy_fallback" ? "현재 정책 기준" : "구매 당시 정책";
    target.innerHTML = `
      ${refundFlowState.memberRequest ? `<div class="refund-fallback-confirmation"><strong>회원 환불 요청</strong><span>${escapeHtml(refundFlowState.memberRequest.reason || "요청 사유 확인")}</span><small>접수 당시 예상 ${money.format(numericValue(refundFlowState.memberRequest.expectedRefundAmount))}원 · 현재 계산과 다시 비교합니다.</small></div>` : ""}
      <div class="refund-target-summary">
        <div>
          <strong>${escapeHtml(preview.memberName || "회원")} · ${escapeHtml(preview.productName || "회원권")}</strong>
          <span>총 ${numericValue(preview.totalSessions)}회 중 ${numericValue(preview.usedSessions)}회 사용 · 잔여 ${numericValue(preview.remainingSessions)}회</span>
          <small>결제번호 ${escapeHtml(preview.paymentId || "확인 필요")} · ${escapeHtml(policySource)}</small>
        </div>
        ${badge(preview.requiresPolicyFallbackConfirmation ? "warn" : "good", policySource)}
      </div>
      <div class="refund-amount-grid">
        <div><span>실제 결제금액</span><strong>${money.format(numericValue(preview.paidAmount))}원</strong></div>
        <div><span>할인 전 기준금액</span><strong>${money.format(numericValue(preview.originalAmount, preview.paidAmount))}원</strong></div>
        <div><span>사용 회차 차감</span><strong>-${money.format(numericValue(preview.usedAmount))}원</strong></div>
        <div><span>위약금 ${numericValue(preview.penaltyRate)}%</span><strong>-${money.format(numericValue(preview.penaltyAmount))}원</strong></div>
        ${numericValue(preview.reservationFee) ? `<div><span>첫 수업 월 예약금</span><strong>-${money.format(numericValue(preview.reservationFee))}원</strong></div>` : ""}
        <div class="refund-total"><span>예상 환불액</span><strong>${money.format(numericValue(preview.refundAmount))}원</strong></div>
      </div>
      <p class="refund-policy-line">실납부액 - 할인 전 사용 회차 - 할인 전 원가의 위약금 - 첫 수업 월 예약금 · 환불 완료 시 연결 이용권의 잔여 횟수는 0회가 됩니다.</p>
      ${manualCashRefund ? `<div class="refund-fallback-confirmation"><strong>${refundFlowState.manualTransferPending ? "환불 접수됨" : "현금·계좌이체 환불"}</strong><span>${refundFlowState.manualTransferPending ? "실제 송금을 완료한 뒤에만 송금완료를 확인하세요. 그 전에는 이용권 사용이 잠시 정지되고 원데이 자리는 반환됩니다." : "이 버튼은 돈을 자동 송금하지 않습니다. 접수 즉시 이용권 사용을 잠그고, 직접 송금 후 별도로 완료 확인해야 합니다."}</span></div>` : ""}`;
  }
  if (fallback) {
    fallback.hidden = !refundFlowState.preview?.requiresPolicyFallbackConfirmation;
  }
  if (message) {
    message.textContent = refundFlowState.message || "";
    message.className = `form-message ${refundFlowState.tone === "danger" ? "danger" : refundFlowState.tone === "good" ? "good" : ""}`;
  }
  if (confirmButton) {
    confirmButton.disabled = refundFlowState.loading || refundFlowState.submitting || !refundFlowState.preview || refundFlowState.reconcileRequired || refundFlowState.manualPreviewChanged;
    confirmButton.hidden = refundFlowState.reconcileRequired;
    if (message && confirmButton.disabled && !message.textContent) message.textContent =
      refundFlowState.submitting || refundFlowState.loading ? "처리 중입니다." :
      refundFlowState.reconcileRequired ? "기존 환불 결과를 확인하세요." : "대상과 최신 환불액을 먼저 확인하세요.";
    confirmButton.textContent = refundFlowState.submitting
      ? "처리중"
      : refundFlowState.previewNeedsConfirmation
        ? `${money.format(numericValue(refundFlowState.preview?.refundAmount))}원으로 다시 접수`
      : refundFlowState.manualTransferPending
        ? "송금 완료 확인"
        : manualCashRefund
          ? "환불 접수"
          : "환불 확정";
  }
  if (reconcileButton) {
    reconcileButton.hidden = !refundFlowState.reconcileRequired;
    reconcileButton.disabled = refundFlowState.submitting;
  }
  if (cancelManualRequestButton) {
    cancelManualRequestButton.hidden = !refundFlowState.manualTransferPending || refundFlowState.reconcileRequired;
    cancelManualRequestButton.disabled = refundFlowState.submitting;
  }
  if (reasonField) reasonField.hidden = refundFlowState.manualTransferPending;
  if (transferReferenceField) transferReferenceField.hidden = !refundFlowState.manualTransferPending;
  if (rejectMemberRequestButton) {
    rejectMemberRequestButton.hidden = !refundFlowState.memberRequest || !["submitted", "reviewing", "approved"].includes(refundFlowState.memberRequest.status);
    rejectMemberRequestButton.disabled = refundFlowState.submitting;
  }
}

function findBillingPaymentForCancellation(providerPaymentId, serverPaymentId) {
  if (!providerPaymentId) return null;
  const matches = operationBranchBillings().filter((item) => (
    String(item.providerPaymentId || "") === providerPaymentId
    && String(item.serverPaymentId || "") === serverPaymentId
  ));
  return matches.length === 1 ? matches[0] : null;
}

function currentPaymentCancelTarget(target) {
  if (!target || activeOperationBranchId() !== target.operationBranchId) return null;
  const snapshot = target.item;
  const item = findBillingPaymentForCancellation(snapshot.providerPaymentId, snapshot.serverPaymentId);
  if (!item || String(item.branchId || "") !== String(snapshot.branchId || "")
    || String(item.method || "") !== String(snapshot.method || "")
    || String(item.status || "") !== String(snapshot.status || "")
    || paymentFullCancelAmount(item) !== paymentFullCancelAmount(snapshot)) return null;
  return item;
}

function renderPaymentCancelModal() {
  if (deskPaymentState807() !== "rows") return clearDeskPaymentDialogs807();
  const item = paymentCancelFlowState.target?.item;
  const target = $("#paymentCancelModalContent");
  const message = $("#paymentCancelFormMessage");
  const submitButton = $("#confirmPaymentCancelButton");
  const help = $("#paymentCancelConfirmationHelp");
  const title = $("#paymentCancelModalTitle");
  if (!target || !item) return;
  const isPaid = ["paid", "cancel_reconcile"].includes(item.status);
  const amount = paymentFullCancelAmount(item);
  const phrase = paymentCancelConfirmationPhrase(item);
  if (title) title.textContent = isPaid ? "PG 전액 결제취소" : "결제 대기건 취소";
  target.innerHTML = `
    <div class="refund-target-summary">
      <div>
        <strong>${escapeHtml(item.member || "회원")} · ${escapeHtml(item.item || "결제")}</strong>
        <span>${escapeHtml(paymentMethodLabel(item.method))} · ${escapeHtml(item.statusLabel || item.status || "상태 확인")}</span>
        <small>취소 대상 금액 ${money.format(amount)}원</small>
      </div>
      ${badge(isPaid ? "danger" : "warn", isPaid ? "실제 PG 승인" : "결제 전 대기")}
    </div>
    <p class="payment-cancel-warning">${isPaid ? "일반 환불 계산과 별도로 PG 승인금액 전체를 취소하고 연결 회원권을 비활성화합니다." : "결제가 완료되지 않은 대기 기록을 취소합니다. 실제 결제 여부가 불명확하면 먼저 상태 확인을 실행하세요."}</p>`;
  if (help) help.textContent = `${isPaid ? "실제 PG 승인 전체를 취소" : "결제 대기 기록을 취소"}하려면 ${phrase}를 입력하세요.`;
  if ($("#paymentCancelConfirmationText")) $("#paymentCancelConfirmationText").placeholder = phrase;
  if (message) {
    message.textContent = paymentCancelFlowState.message || "";
    message.className = `form-message ${paymentCancelFlowState.tone === "danger" ? "danger" : paymentCancelFlowState.tone === "good" ? "good" : ""}`;
  }
  if (submitButton) {
    submitButton.disabled = paymentCancelFlowState.submitting;
    submitButton.textContent = paymentCancelFlowState.submitting ? "취소 처리 중" : `${phrase} 실행`;
  }
  [$("#closePaymentCancelModal"), $("#dismissPaymentCancelModal")].forEach((button) => {
    if (button) button.disabled = paymentCancelFlowState.submitting;
  });
}

function renderRefundPolicySettings() {
  if (state.view !== "settings") return;
  const target = $("#refundPolicySettings");
  if (!target) return;
  const settings = normalizeRefundPolicySettings(refundPolicySettings);
  target.innerHTML = `
    <article class="refund-policy-summary">
      <div>
        <strong>기존 운영 환불 기준</strong>
        <span>할인 전 사용 회차 · 위약금 ${settings.penaltyRate}% · 첫 수업 월 예약금 차감</span>
      </div>
      ${badge("ready", `위약금 ${settings.penaltyRate}%`)}
    </article>
    <div class="refund-policy-grid">
      <label>
        <small>회원 사유 위약금</small>
        <input id="refundPenaltyRate" type="number" min="0" max="10" step="1" value="${settings.penaltyRate}" />
        <small>할인 전 원가의 비율(최대 10%)</small>
      </label>
      <label>
        <small>첫 수업 월 예약금</small>
        <input id="refundReservationFee" type="number" min="0" step="1000" value="${settings.reservationFee}" />
        <small>첫 수업이 속한 달에만 차감</small>
      </label>
      <label class="refund-policy-memo">
        <small>관리자 메모</small>
        <textarea id="refundPolicyMemo" rows="2">${escapeHtml(settings.memo)}</textarea>
      </label>
    </div>
    <div class="discount-action-row">
      <button class="small-button" type="button" id="saveRefundPolicyButton">환불정책 저장</button>
      <button class="ghost-button" type="button" id="resetRefundPolicyButton">기본값 복원</button>
    </div>
    <details class="policy-history-disclosure">
      <summary>분쟁 발생 시 관리자 검토 기준</summary>
      <p class="setting-help">일반 환불 화면에는 노출하지 않고, 분쟁이 생긴 경우에만 관련 법령과 소비자분쟁해결기준을 확인합니다.</p>
    </details>`;
}

function renderPaymentSetup() {
  const target = $("#paymentSetupPanel");
  if (!target) return;
  const config = paymentGatewayConfig();
  const ready = isPaymentGatewayReady();
  const bankAccount = branchPaymentAccount || {};
  const bankReady = branchPaymentAccountStatus === "loaded"
    && bankAccount.is_enabled === true
    && Boolean(bankAccount.bank_name && bankAccount.account_number && bankAccount.account_holder);
  target.innerHTML = `
    <article class="payment-setup-card ${ready ? "ready" : "setup"}">
      <div class="payment-setup-summary">
        <div>
          <strong>${ready ? "결제창 연결값 준비됨" : "결제창 연결값 대기"}</strong>
          <span>${ready ? "회원앱 결제 버튼이 PortOne 결제창을 열 수 있습니다. 서버 검증과 웹훅은 다음 단계입니다." : "Store ID와 Channel Key를 입력하면 같은 브라우저의 회원앱 결제 버튼이 연결됩니다."}</span>
        </div>
        ${badge(ready ? "ready" : "pending", ready ? "결제창 준비" : "설정 대기")}
      </div>
      <div class="product-setting-fields payment-setting-fields">
        <label>
          <small>PortOne Store ID</small>
          <input id="paymentStoreId" type="text" autocomplete="off" placeholder="store-..." value="${escapeHtml(config.storeId || "")}" />
        </label>
        <label>
          <small>Channel Key</small>
          <input id="paymentChannelKey" type="text" autocomplete="off" placeholder="channel-key" value="${escapeHtml(config.channelKey || "")}" />
        </label>
      </div>
      <div class="payment-server-checklist">
        <div>
          <b>관리자 화면에 입력</b>
          <span>Store ID, Channel Key</span>
        </div>
        <div>
          <b>서버 환경값으로만 보관</b>
          <span>API Secret, Webhook Secret</span>
        </div>
        <div>
          <b>다음 검증</b>
          <span>결제창 열기 → 서버 검증 → 웹훅으로 회원권 충전</span>
        </div>
      </div>
      <div class="payment-setup-actions">
        <button class="small-button" type="button" id="savePaymentConfigButton">저장</button>
        <button class="ghost-button" type="button" id="clearPaymentConfigButton">삭제</button>
      </div>
      <small>이 값은 이 브라우저의 로컬 저장소에만 저장됩니다. Git 커밋에는 포함되지 않습니다.</small>
    </article>
    <article class="payment-setup-card branch-bank-account-card ${bankReady ? "ready" : "setup"}">
      <div class="payment-setup-summary">
        <div>
          <strong>계좌이체 입금 계좌</strong>
          <span>${branchPaymentAccountStatus === "loading"
            ? "서버 설정을 불러오는 중입니다."
            : branchPaymentAccountStatus === "failed"
              ? "계좌 설정 테이블 또는 관리자 권한을 확인해 주세요."
              : bankReady
                ? "결제 대기건을 정상 생성한 회원에게만 이 계좌가 표시됩니다."
                : "계좌를 저장하고 사용을 켜야 회원앱에서 계좌이체를 선택할 수 있습니다."}</span>
        </div>
        ${badge(bankReady ? "ready" : "pending", bankReady ? "사용 중" : "사용 전")}
      </div>
      <div class="product-setting-fields payment-setting-fields branch-bank-account-fields">
        <label><small>은행명</small><input id="branchBankName" type="text" maxlength="40" autocomplete="off" value="${escapeHtml(bankAccount.bank_name || "")}" placeholder="예: 우리은행" /></label>
        <label><small>계좌번호</small><input id="branchBankAccountNumber" type="text" maxlength="32" inputmode="numeric" autocomplete="off" value="${escapeHtml(bankAccount.account_number || "")}" placeholder="숫자와 하이픈만 입력" /></label>
        <label><small>예금주</small><input id="branchBankAccountHolder" type="text" maxlength="60" autocomplete="off" value="${escapeHtml(bankAccount.account_holder || "")}" /></label>
        <label><small>입금기한</small><select id="branchBankDepositDeadlineHours"><option value="12" ${Number(bankAccount.deposit_deadline_hours || 24) === 12 ? "selected" : ""}>12시간</option><option value="24" ${Number(bankAccount.deposit_deadline_hours || 24) === 24 ? "selected" : ""}>24시간</option><option value="48" ${Number(bankAccount.deposit_deadline_hours || 24) === 48 ? "selected" : ""}>48시간</option><option value="72" ${Number(bankAccount.deposit_deadline_hours || 24) === 72 ? "selected" : ""}>72시간</option></select></label>
        <label class="branch-bank-account-toggle"><small>회원앱 사용</small><span><input id="branchBankTransferEnabled" type="checkbox" ${bankAccount.is_enabled === true ? "checked" : ""} /> 계좌이체 선택 허용</span></label>
        <label class="branch-bank-account-instructions"><small>입금 안내</small><textarea id="branchBankTransferInstructions" rows="2" maxlength="300" placeholder="예: 신청자 이름으로 입금해 주세요.">${escapeHtml(bankAccount.transfer_instructions || "")}</textarea></label>
      </div>
      ${bankNotificationStatusMarkup()}
      <div class="payment-setup-actions">
        <small>금액·입금자·기한이 한 주문과 정확히 일치할 때만 자동 확인합니다. 일부·초과·지연·중복 후보는 관리자 확인 후 회원권을 1회만 발급합니다.</small>
        <button class="small-button" type="button" id="saveBranchPaymentAccountButton">계좌 저장</button>
      </div>
    </article>`;
}

function billingAttemptHistoryMarkup(entry = {}) {
  if (Number(entry.attemptCount || 0) <= 1) return "";
  const rows = (entry.attempts || []).map((attempt) => {
    const display = paymentDisplayStatus(attempt);
    const date = paymentAuditDateTimeLabel(attempt.requestedAt || attempt.createdAt) || "시각 확인 필요";
    return `<li>${escapeHtml(date)} · ${escapeHtml(paymentMethodLabel(attempt.method))} · ${escapeHtml(display.label)}</li>`;
  }).join("");
  return `<details class="payment-attempt-details"><summary>${escapeHtml(billingAttemptSummary(entry))}</summary><ul>${rows}</ul></details>`;
}

function paymentPendingMoreActions(item, index) {
  const action = paymentCancelButtonFor(index, "대기취소");
  return action ? `<details class="payment-row-more" data-admin-floating-menu><summary>기타</summary><div class="admin-floating-panel payment-row-options">${action}</div></details>` : "";
}

function paymentApprovedMoreActions(item, index) {
  if (adminReviewOnlyRefundItem(item)) return "";
  const actions = paymentFullCancelButtonFor(item);
  return actions ? `<details class="payment-row-more" data-admin-floating-menu><summary>PG 전액 취소</summary><div class="admin-floating-panel payment-row-options">${actions}</div></details>` : "";
}

function paymentConfirmationMarkup(item = {}) {
  const facts = deskPaymentFacts(item);
  if (item.status === "paid" ? facts.label !== "수납 완료" : !isFrontDeskDeposit(item))
    return badge("neutral",facts.label);
  const paidAt = paymentAuditDateTimeLabel(item.verifiedAt || item.paidAt);
  if (item.status === "paid" && item.ticketId && !item.approvalPending && paidAt)
    return `<small>${escapeHtml(paidAt)}</small>`;
  if (item.status === "paid") return `${badge("good", "결제 확인됨")}${paidAt ? `<br><small>${escapeHtml(paidAt)}</small>` : ""}`;
  if (item.status === "server_ready" && String(item.method || "").toLowerCase() === "bank_transfer") {
    const depositor = item.depositorName ? ` · ${escapeHtml(item.depositorName)}` : "";
    return `${badge("warn", "직접 입금 확인")}${depositor ? `<br><small>${depositor}</small>` : ""}`;
  }
  return badge("neutral",facts.label);
}

function billingSettlementApprovalMarkup(item = {}) {
  if (["cancelled","refunded"].includes(item.status) || item.refundedAmount > 0 || item.refundStatus === "failed" ||
      ["refund_manual_pending","refund_processing","refund_reconcile","cancel_reconcile"].includes(item.status))
    return '<span class="billing-settlement-pending">취소·환불 반영은 월 정산에서 확인</span>';
  if (item.settlementSnapshot && settlementBaseAmountForBilling(item) === null) {
    return '<span role="status">정산 기준 확인 필요 · 예상 정산 합계에서 제외</span>';
  }
  if (item.status !== "paid") return '<span class="billing-settlement-pending">승인 후 자동계산</span>';
  if (paymentRequiresTicketRepair(item)) return '<span class="payment-link-warning">회원권 연결 후 계산</span>';
  // A payment-row total cannot stand in for lesson-month settlement. Keep the
  // existing monthly preview as authority instead of a second name-based sum.
  if (!adminDemoMode) return '<span class="billing-settlement-pending">월 정산에서 적용일별 계산 확인</span>';
  const rows = settlementRowsForBilling(item);
  const amount = rows.reduce((sum, row) => sum + settlementAmountFor(row), 0);
  const coachNames = [...new Set(rows.map((row) => settlementCoachNameFor(row)).filter(Boolean))];
  const summaries = [...new Set(rows.map((row) => settlementRuleSummary(settlementRuleFor(settlementCoachNameFor(row)))))]
    .filter(Boolean);
  return `<strong>${money.format(amount)}원</strong><br><small>${escapeHtml(coachNames.join(" · ") || "코치 확인 필요")}${summaries.length ? ` · ${escapeHtml(summaries.join(" / "))}` : ""}</small>`;
}

function memberTicketPaymentStatusMarkup(paymentGrid) {
  return `<span class="member-payment-status is-${escapeHtml(paymentGrid.tone || "neutral")}" title="${escapeHtml(paymentGrid.detail || "")}">
    <strong>${escapeHtml(paymentGrid.label || "결제 확인")}</strong>
    <small>${escapeHtml(paymentGrid.method || "미입력")}</small>
  </span>`;
}

// The existing policy reader has already validated the server projection or frozen snapshot.
function monthlySettlementBasisText(entry,current) {
  const value = entry.value;
  if (value.sourceHoldLabel) return " · " + value.sourceHoldLabel;
  try {
    if (adminLocalPreviewMode || adminDemoMode || state.view !== "billing" ||
        !deskScope() || !deskReadable("billing") || !deskCan("settlement.read") ||
        current !== effectiveSettlementPreview || current.error || current.loading ||
        !effectiveSettlementPreviewContextIsCurrent(current.context) || !current.results.includes(entry) ||
        !adminLiveSettlementRole(entry.coach) || !value.ok || value.branchId !== activeOperationBranchId() ||
        value.coachRoleId !== entry.coach.serverRoleId || value.month !== state.billingMonth ||
        value.scope?.branchId !== value.branchId || value.scope.coachRoleId !== value.coachRoleId ||
        value.scope.settlementMonth !== state.billingMonth + "-01" ||
        !/^[0-9a-f]{64}$/.test(value.sourceFingerprint || "") ||
        !Number.isSafeInteger(value.estimatedSettlement) || value.estimatedSettlement < 0 ||
        value.totals?.totalSettlementAmount !== value.estimatedSettlement ||
        value.totals.ownSettlementAmount !== value.ownSettlement ||
        value.totals.substituteSettlementAmount !== value.substituteSettlement ||
        ![value.ownSettlement, value.substituteSettlement].every(n => Number.isSafeInteger(n) && n >= 0) ||
        value.ownSettlement + value.substituteSettlement !== value.estimatedSettlement) return "";
    if (value.ruleType === "frozen_confirmation" && value.locked === true &&
        value.snapshotId && Number.isSafeInteger(value.revision) && value.revision > 0)
      return " · 월 확정액";
    if (value.ruleType === "effective_periods" && value.calculationVersion === "r3_effective_settlement_v2" &&
        !value.locked && Array.isArray(value.lines))
      return value.confirmationReady ? " · 예상 정산액" : " · 예상 정산액 · 확정 전 확인 필요";
  } catch { return ""; }
  return "";
}

function renderEffectiveSettlementPreview() {
  if (deskPaymentState807() !== "rows" || !deskCan("settlement.read")) return clearDeskSettlement807();
  retireBillingColumns("coachSettlementPreviewRows");
  ensureAdminSettlementPolicyWatchers();
  const rows = $("#coachSettlementPreviewRows");
  const summary = $("#coachSettlementSummary");
  if (!rows) return;
  const current = effectiveSettlementPreview;
  if ((current.context || current.results.length) && !effectiveSettlementPreviewContextIsCurrent(current.context)) {
    Object.assign(r3SubstituteDecisionUi, { preview: null, context: null, scope: null, recipient: "", operationKey: "", message: "" });
    invalidateEffectiveSettlementPreview();
  }
  if (current.error) {
    rows.innerHTML = `<tr><td colspan="6">${escapeHtml(current.error)}</td></tr>`;
    if (summary) summary.textContent = "정산 조회 권한과 범위를 다시 확인해 주세요.";
    renderDashboardPager("#coachSettlementPreviewPager", 0, 0, "settlement", billingPageSize);
    return;
  }
  if (current.loading) {
    rows.innerHTML = '<tr><td colspan="6">적용일별 계산을 확인하고 있습니다.</td></tr>';
    if (summary) summary.textContent = "정산 확인 중";
    return;
  }
  if (summary) summary.innerHTML = current.results.map((entry) => `<article>
    <span>${escapeHtml(entry.coach.name)}</span>
    <strong>${entry.error ? "확인 필요" : `${money.format(entry.value.estimatedSettlement)}원`}</strong>
<small>${escapeHtml(entry.error || `${entry.value.sourceEvidenceLabel && entry.value.settledMinutes === 0 ? "수업 횟수·분은 금액 계산에 사용하지 않음" : `실제 진행 ${entry.value.settledMinutes}분`} · 결제 ${entry.value.paymentCount}건 · 본수업 ${money.format(entry.value.ownSettlement)}원 / 대타 ${money.format(entry.value.substituteSettlement)}원${entry.value.branchSubstituteExpense ? ` · 지점 대타비 ${money.format(entry.value.branchSubstituteExpense)}원` : ""}${entry.value.policyLabel ? ` · ${entry.value.policyLabel}` : ""}${entry.value.sourceEvidenceLabel ? ` · ${entry.value.sourceEvidenceLabel}` : ""}${monthlySettlementBasisText(entry,current)}`)}</small>
  </article>`).join("") || "계산할 코치가 없습니다.";
  const items = current.results.flatMap((entry) => entry.error ? [{ ...entry, row: null }]
    : entry.value.rows.map((row) => ({ ...entry, row })));
  state.settlementPage = normalizeDashboardPage(items.length, state.settlementPage, billingPageSize);
  rows.innerHTML = items.slice(state.settlementPage * billingPageSize, (state.settlementPage + 1) * billingPageSize)
    .map(({ coach, row, error, errorCode, candidateLoadError }) => {
      if (error) {
        const candidates = errorCode === "settlement_hold_substitute_manual_approval_required"
          ? r3SubstituteDecisionCandidates(coach) : [];
        const actions = candidates.map((assignment, index) =>
          `<button type="button" data-r3-policy-preview="${escapeHtml(assignment.id)}" data-r3-policy-coach="${escapeHtml(coach.serverRoleId)}" ${r3SubstituteDecisionUi.busy ? "disabled" : ""}>대타 귀속 근거 ${index + 1} 확인</button>`).join(" ");
        const decision = r3SubstituteDecisionUi.preview;
        const chooser = decision && r3SubstituteDecisionUi.scope?.coachRoleId === coach.serverRoleId
          && r3SubstituteDecisionCandidate(current.context, decision)
          && candidates.some((assignment) => assignment.id === decision.assignmentId)
          ? `<label>대타 정산 귀속 <select data-r3-policy-recipient data-r3-policy-coach="${escapeHtml(coach.serverRoleId)}" data-r3-policy-assignment="${escapeHtml(decision.assignmentId)}" ${decision.decisionEnabled && !decision.chosenRecipient && !r3SubstituteDecisionUi.busy ? "" : "disabled"}>
              <option value="">선택</option><option value="originalCoach" ${r3SubstituteDecisionUi.recipient === "originalCoach" ? "selected" : ""}>A 원 담당 코치</option>
              <option value="actualCoach" ${r3SubstituteDecisionUi.recipient === "actualCoach" ? "selected" : ""}>B 실제 대타 코치</option></select></label>
              <button type="button" data-r3-policy-confirm data-r3-policy-coach="${escapeHtml(coach.serverRoleId)}" data-r3-policy-assignment="${escapeHtml(decision.assignmentId)}" ${decision.decisionEnabled && !decision.chosenRecipient && r3SubstituteDecisionUi.recipient && !r3SubstituteDecisionUi.busy ? "" : "disabled"}>귀속 확인 저장</button>` : "";
        return `<tr><td colspan="6">${escapeHtml(coach.name)} · ${escapeHtml(error)} ${actions} ${chooser}
          ${candidateLoadError ? `<small>${escapeHtml(candidateLoadError)}</small>` : ""}
          <small role="status">${escapeHtml(r3SubstituteDecisionUi.message)}</small></td></tr>`;
      }
      const exactTicket = [...tickets, ...expiredTickets, ...(adminLiveDataState.settlementTickets || [])]
        .find((ticket) => String(ticket.serverTicketId || ticket.id) === row.ticketId);
      return `<tr><td>${escapeHtml(exactTicket?.member || "회원권 근거 확인")}</td>
        <td>${escapeHtml(coach.name)}</td><td>${money.format(row.amount)}원</td>
        <td>${escapeHtml(row.method)}<br><small>${Number(row.settledSessions)}회 · 실제 ${Number(row.settledMinutes)}분</small></td>
        <td>날짜별 조건 · 월 최종 반올림</td><td>${money.format(row.estimatedSettlement)}원</td></tr>`;
    }).join("") || (current.results.length && current.results.every(e => !e.error && e.value?.locked === true && !e.value?.sourceHoldLabel &&
      monthlySettlementBasisText(e,current))
      ? '<tr><td colspan="6">상세 내역은 확정 이력에서 확인하세요.</td></tr>'
      : '<tr><td colspan="6">선택한 달의 계산 근거가 없습니다.</td></tr>');
  mountBillingColumns("coachSettlementPreviewRows");
  rows.querySelectorAll("[data-r3-policy-preview]").forEach((button) => button.addEventListener("click", () => {
    if (button.isConnected === false) return;
    void previewR3SubstituteDecision(button.dataset.r3PolicyPreview, button.dataset.r3PolicyCoach);
  }));
  rows.querySelectorAll("[data-r3-policy-recipient]").forEach((select) => select.addEventListener("change", (event) => {
    const scope = r3SubstituteDecisionUi.scope;
    if (select.isConnected === false || r3SubstituteDecisionUi.busy || !scope
      || select.dataset.r3PolicyCoach !== scope.coachRoleId
      || select.dataset.r3PolicyAssignment !== r3SubstituteDecisionUi.preview?.assignmentId
      || !r3SubstituteDecisionCandidate(r3SubstituteDecisionUi.context, r3SubstituteDecisionUi.preview)
      || !["", "originalCoach", "actualCoach"].includes(event.target.value)
      || r3SubstituteDecisionUi.recipient === event.target.value) return;
    r3SubstituteDecisionUi.recipient = event.target.value;
    r3SubstituteDecisionUi.operationKey = "";
    renderEffectiveSettlementPreview();
  }));
  rows.querySelectorAll("[data-r3-policy-confirm]").forEach((button) => button.addEventListener("click", () => {
    if (button.isConnected === false) return;
    void confirmR3SubstituteDecision(button.dataset.r3PolicyCoach, button.dataset.r3PolicyAssignment);
  }));
  renderDashboardPager("#coachSettlementPreviewPager", items.length, state.settlementPage, "settlement", billingPageSize);
}
function renderAdminSettlementHistory() {
  if (deskPaymentState807() !== "rows" || !deskCan("settlement.read")) return clearDeskSettlement807();
  const section = $("#adminSettlementHistory");
  if (!section) return;
  const scope = adminSettlementHistoryScope();
  const token = window.TennisNoteDataClient?.getSession?.()?.access_token || "";
  const eligible = adminSettlementHistoryCoaches();
  const ready = adminSettlementHistoryAccessReady() && Boolean(token) && Boolean(adminImportAuthState.profile?.id);
  if (!ready || (adminSettlementHistory.key && (adminSettlementHistory.key !== adminSettlementHistoryScopeKey(scope) || adminSettlementHistory.sessionToken !== token || adminSettlementHistory.profileId !== String(adminImportAuthState.profile?.id || ""))) || (scope.coachRoleId && eligible.filter((coach) => String(coach.serverRoleId) === scope.coachRoleId).length !== 1)) resetAdminSettlementHistory();
  const select = $("#adminSettlementHistoryCoach");
  const options = [{ serverRoleId: "", name: eligible.length ? "코치 선택" : "조회 가능한 코치 없음" }, ...eligible];
  const optionKey = JSON.stringify(options.map((coach) => [String(coach.serverRoleId), String(coach.name || "코치")]));
  if (select.dataset.options !== optionKey) {
    select.replaceChildren(...options.map((coach) => {
      const option = document.createElement("option"); option.value = String(coach.serverRoleId); option.textContent = String(coach.name || "코치"); return option;
    }));
    select.dataset.options = optionKey;
  }
  select.value = scope.coachRoleId;
  select.disabled = !ready || adminSettlementHistory.loading;
  const button = $("#adminSettlementHistoryRead");
  button.disabled = !ready || !select.value || adminSettlementHistory.loading;
  button.textContent = adminSettlementHistory.loading ? "조회 중" : "확정 이력 조회";
  section.setAttribute("aria-busy", String(adminSettlementHistory.loading));
  $("#adminSettlementHistoryMessage").textContent = !ready ? "관리자 로그인과 잠금 해제 후 조회할 수 있습니다." : adminSettlementHistory.message;
  const details = $("#adminSettlementHistoryDetails");
  details.replaceChildren();
  const value = adminSettlementHistory.value;
  details.hidden = !value;
  if (!value) { renderAdminR3SettlementWriter(); return; }
  const snapshot = value.snapshot;
  const totals = snapshot.totals;
  const rows = [
    ["확정 정산", `${money.format(totals.totalSettlementAmount)}원`],
    ["진행 수업", `${totals.settledSessions}회 · ${totals.settledMinutes}분`],
    ["계산 계약", snapshot.calculationVersion === "r3_monthly_settlement_v1" ? "기존 v1 계산본" : "적용일별 v2 계산본"],
    ["계산본", `revision ${snapshot.revision} · ${snapshot.sourceFingerprint.slice(0, 8)}`],
    ["확정 시각", new Intl.DateTimeFormat("ko-KR", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Seoul" }).format(new Date(value.confirmation.confirmedAt))],
    ["코치 응답", adminSettlementResponseLabel(value.reconciliation)],
  ];
  if (value.reconciliation?.reason) rows.push(["이의 사유", normalizeAdminHistoryReason(value.reconciliation.reason)]);
  for (const [label, content] of rows) {
    const dt = document.createElement("dt"); const dd = document.createElement("dd"); dt.textContent = label; dd.textContent = content; details.append(dt, dd);
  }
  renderAdminR3SettlementWriter();
}

function adminSettlementResponseLabel(reconciliation) {
  if (reconciliation == null) return "응답 대기";
  const status = String(reconciliation.status || "").toLowerCase();
  const disputeResolved = window.TennisNoteSettlementAdjustment.resolvedDispute(
    adminMonthlySettlementWrite.payoutState,adminSettlementHistoryScope(),adminSettlementHistory.value?.snapshot,status);
  return status === "acknowledged" ? "확인 완료" : status === "disputed" ? (disputeResolved ? "이의 해결 · 원본 이력 보존" : "이의 접수") : "상태 확인 필요";
}

function renderAdminR3SettlementWriter() {
  if (deskPaymentState807() !== "rows" || !deskCan("settlement.read")) return clearDeskSettlement807();
  const current = adminMonthlySettlementWrite;
  const scope = adminSettlementHistoryScope();
  const ready = adminSettlementHistoryAccessReady() && Boolean(window.TennisNoteDataClient?.getSession?.()?.access_token)
    && Boolean(adminImportAuthState.profile?.id)
    && adminSettlementHistoryCoaches().filter((coach) => String(coach.serverRoleId) === scope.coachRoleId).length === 1;
  const preview = $("#adminR3SettlementPreview");
  if (preview) preview.disabled = !ready || current.loading || current.submitting || current.payoutSubmitting || !scope.settlementMonth.endsWith("-01");
  const confirm = $("#adminR3SettlementConfirm");
  if (confirm) {
    confirm.hidden = current.status !== "READY";
    confirm.disabled = !ready || current.status !== "READY" || current.loading || current.submitting || current.payoutUncertain;
    confirm.textContent = current.submitting ? "확정 중" : "확정 계산본 저장";
  }
  const message = $("#adminR3SettlementWriterMessage");
  if (message) message.textContent = !ready ? "관리자 로그인·잠금·지점·코치 범위를 확인해 주세요." : current.message;
  const summary = $("#adminR3SettlementPreviewDetails");
  if (summary) {
    summary.replaceChildren();
    const aggregate = current.status === "CONFIRMED" ? adminR3SettlementSnapshot(current.scopeState) : current.preview;
    summary.hidden = !aggregate;
    if (aggregate) {
      const totals = aggregate.totals || {};
      const rows = [["계산 월", String(aggregate.scope?.settlementMonth || scope.settlementMonth).slice(0, 7)],
        ["계산 원천", `${Number(totals.paymentCount || 0)}건 · 회원권 ${Number(totals.ticketCount || 0)}개 · 수업 ${Number(totals.lessonCount || 0)}개`],
        [current.status === "CONFIRMED" ? "확정 계산액" : "예상 계산액", `${money.format(Number(totals.totalSettlementAmount || 0))}원`],
        ["진행 수업", `${Number(totals.settledSessions || 0)}회 · ${Number(totals.settledMinutes || 0)}분`],
        ["계산 원천 지문", String(aggregate.sourceFingerprint || "").slice(0, 8) || "확인 필요"]];
      for (const [label, value] of rows) { const dt = document.createElement("dt"); const dd = document.createElement("dd"); dt.textContent = label; dd.textContent = value; summary.append(dt, dd); }
    }
  }
  const payoutDetails = $("#adminR3PayoutDetails");
  const payout = current.payoutState?.payout || null; const active = payout?.activeRecord || null;
  if (payoutDetails) payoutDetails.hidden = current.status !== "CONFIRMED" || !current.scopeState?.confirmation;
  const payoutMessage = $("#adminR3PayoutMessage");
  if (payoutMessage) payoutMessage.textContent = current.payoutUncertain ? "결과가 불확실합니다. 날짜·방식 변경과 재시도는 최신 결과 확인 전까지 잠겨 있습니다."
    : current.payoutLoading ? "수동 기록 상태를 확인하고 있습니다."
    : current.payoutMessage || (active ? "전액 수동 지급 기록이 있습니다. 실제 송금 여부는 별도로 확인해야 합니다."
      : payout?.recordingEnabled === true ? "전액 수동 기록만 지원합니다. 실제 송금·환불은 실행하지 않습니다."
        : "수동 기록 기능이 잠겨 있습니다. 실제 송금은 실행하지 않습니다.");
  const readback = $("#adminR3PayoutReadback");
  if (readback) {
    readback.replaceChildren();
    const events = Array.isArray(payout?.events) ? payout.events : [];
    if (active) {
      const dt = document.createElement("dt"); const dd = document.createElement("dd");
      dt.textContent = "현재 미정정 기록";
      dd.textContent = `${money.format(Number(active.amount || 0))}원 · ${String(active.paidOn || "날짜 확인 필요")} · ${Number(active.snapshotRevision || 0)}차 계산본${active.sourceMatchesCurrent === false ? " · 이전 계산본" : ""}`;
      readback.append(dt, dd);
    }
    if (events.length) {
      const dt = document.createElement("dt"); const dd = document.createElement("dd"); const list = document.createElement("ul");
      dt.textContent = "월별 보존 이력";
      for (const event of events) {
        const item = document.createElement("li");
        const isReversal = event.eventType === "payout_record_reversed";
        const method = ({ bank_transfer: "계좌이체 기록", cash: "현금 기록", other_manual: "기타 수동" })[event.paymentMethod] || "방식 확인 필요";
        const reason = ({ duplicate_record: "중복 기록", wrong_date: "날짜 오류", wrong_method: "방식 오류", other_recording_error: "기타 기록 오류" })[event.reason] || "";
        const status = isReversal ? `정정 기록${reason ? ` · ${reason}` : ""}` : event.reversed ? "정정 완료" : "미정정 기록";
        item.textContent = `${status} · ${money.format(Number(event.amount || 0))}원 · ${String(event.paidOn || "날짜 해당 없음")} · ${method} · ${Number(event.snapshotRevision || 0)}차 계산본${event.sourceMatchesCurrent === false ? " · 현재 계산본과 다름" : ""}`;
        list.append(item);
      }
      dd.append(list); readback.append(dt, dd);
    }
  }
  const date = $("#adminR3PayoutDate"); if (date && !date.value) date.value = adminLocalDateKey(new Date());
  const snapshot = adminR3SettlementSnapshot(current.scopeState);
  const exactPayoutScope = adminR3PayoutBaseMatches(current.payoutState, scope, snapshot);
  const confirmedAck = current.status === "CONFIRMED" && current.scopeState?.confirmation?.status === "confirmed"
    && current.scopeState?.reconciliation?.status === "acknowledged" && Number(snapshot?.totals?.totalSettlementAmount || 0) > 0;
  const locked = current.payoutLoading || current.payoutSubmitting || current.payoutUncertain || !current.payoutReadValid
    || payout?.recordingEnabled !== true || !ready;
  const record = $("#adminR3PayoutRecord"); if (record) record.disabled = locked || !exactPayoutScope || !confirmedAck || Boolean(active);
  const method = $("#adminR3PayoutMethod"); if (method) method.disabled = locked || !exactPayoutScope || !confirmedAck;
  if (date) date.disabled = locked || !exactPayoutScope || !confirmedAck;
  const reason = $("#adminR3PayoutReverseReason"); if (reason) reason.disabled = locked || !exactPayoutScope || !active;
  const reverse = $("#adminR3PayoutReverse");
  if (reverse) reverse.disabled = locked || !exactPayoutScope || !active || !["duplicate_record", "wrong_date", "wrong_method", "other_recording_error"].includes(String(reason?.value || ""));
  window.TennisNoteSettlementAdjustment.mountUnpaidDetail($("#adminR3PayoutDetails"), () => ({
    role:"admin",client:window.TennisNoteDataClient,scope:adminSettlementHistoryScope(),
    snapshot:adminR3SettlementSnapshot(adminMonthlySettlementWrite.scopeState),payload:adminMonthlySettlementWrite.payoutState,
    actorKey:String(adminImportAuthState.profile?.id||""),authorized:adminSettlementHistoryAccessReady()
      &&adminMonthlySettlementWrite.status==="CONFIRMED"&&adminMonthlySettlementWrite.payoutReadValid
      &&!adminMonthlySettlementWrite.payoutLoading&&!adminMonthlySettlementWrite.payoutSubmitting&&!adminMonthlySettlementWrite.payoutUncertain,
    originalAck:adminMonthlySettlementWrite.scopeState?.reconciliation?.status==="acknowledged",
    originalDisputed:adminMonthlySettlementWrite.scopeState?.reconciliation?.status==="disputed",
    recordButton:$("#adminR3PayoutRecord"),dateInput:$("#adminR3PayoutDate"),methodInput:$("#adminR3PayoutMethod"),
    accept(value){adminMonthlySettlementWrite.payoutState=value;adminMonthlySettlementWrite.payoutReadValid=true;renderAdminSettlementHistory();}
  }));
}

function billingPriceDetails(item = {}) {
  const snapshot = item.settlementSnapshot;
  const provider = snapshot?.provider && typeof snapshot.provider === "object" ? snapshot.provider : {};
  return window.TennisNotePaymentActivity?.details({
    orderAmount: deskReceiptAmount(item),
    applicationDiscount: item.discountKnown ? item.discountAmount : null,
    providerDiscount: provider.discount,
    actualPaid: provider.paid,
    staffNoticeState: item.staffNoticeState,
  }, "admin") || "";
}

function billingProduct94(item) {
  if (item.oneDayBookingId) return billingMembershipDetail(item);
  const readable = deskReadable("members") && item.branchId && item.branchId === activeOperationBranchId();
  const ticket = item.ticketId && linkedTicketForBilling(item);
  const linked = ticket && ticket.branchId === item.branchId;
  const productId = item.productId || (linked && ticket.productId);
  const products = readable && productId && Array.isArray(adminLiveDataState.products)
    ? adminLiveDataState.products.filter(p => p?.id === productId && p.branch_id === item.branchId) : [];
  const product = products.length === 1 && (!linked || !ticket.productId || ticket.productId === productId)
    ? products[0] : null;
  // Product size describes the ticket, not who paid or how the charge was split.
  const kind = product?.group_size === 2 ? "그룹" : product?.group_size === 1 && !item.purchaseGroupKey
    ? "개인" : item.purchaseGroupKey && !product ? "공동 주문" : "유형 확인 필요";
  const title = !linked && product?.name ? "<strong>" + escapeHtml(product.name) + "</strong><br>" : "";
  const body = linked ? billingMembershipDetail(item)
    : ticket || item.ticketId ? '<span class="payment-link-warning">회원권 확인 필요</span>'
    : '<span class="payment-link-warning">회원권 연결 필요</span>';
  return '<small>' + kind + '</small><br>' + title + body;
}

function billingPrice94(item,orderAmount,requested,ledger) {
  const method = paymentMethodLabel(item.method) || "수단 확인 필요";
  const date = requested ? "신청 " + requested : billingEffectiveDate(item) || "일자 미입력";
  const order = orderAmount === null ? "확인 필요" : money.format(orderAmount) + "원";
  const row = ledger.find(r => deskLedgerKey(r.item) === deskLedgerKey(item));
  const paid = item.status === "paid" && row && !row.conflict && row.label === "수납 완료" && !item.approvalPending;
  const manual = deskManualReceipt(item);
  const pg = item.settlementSnapshot?.provider;
  const pgKnown = Number.isSafeInteger(pg?.paid) && pg.paid >= 0 &&
    Number.isSafeInteger(pg?.discount) && pg.discount >= 0;
  // Never substitute list price, order amount or the other payer's receipt for a PG confirmation.
  const confirmed = paid && (manual || pgKnown);
  const amount = manual ? row?.net : pg?.paid;
  const missing = !confirmed && item.status === "paid" && !manual && !item.refundedAmount;
  const primary = missing ? "실결제 미확인" : confirmed ? (manual ? "수납 " : "실결제 ") + money.format(amount) + "원" : "주문 " + order;
  const notes = [escapeHtml(method) + (paid && item.verifiedAt && !requested ? "" : " · " + escapeHtml(date))];
  if (row?.conflict) notes.push("내역 불일치 · 다시 확인");
  if (missing || (confirmed && amount !== orderAmount)) notes.push("주문 " + order);
  if (!missing && !manual && !confirmed && ["paid","refunded"].includes(item.status)) {
    notes.push(pgKnown && !row?.conflict && (item.status === "refunded" || item.refundedAmount > 0)
      ? "환불 전 실결제 " + money.format(pg.paid) + "원" : "PG 실결제 확인 필요");
  }
  if (item.discountKnown && item.discountAmount > 0)
    notes.push(escapeHtml(item.discountTitle || "앱 할인쿠폰") + " " + money.format(item.discountAmount) + "원 반영");
  if (!item.discountKnown) notes.push("쿠폰 여부 미확인");
  if (!manual && pgKnown && pg.discount > 0) notes.push("결제사 할인 " + money.format(pg.discount) + "원");
  return "<strong>" + primary + "</strong><br><small>" + notes.join("<br>") + "</small>";
}

function deskTicketProgress(item) {
  if (item.status !== "paid" || item.refundedAmount > 0 || item.refundStatus === "failed") return "";
  if (item.oneDayBookingId) return "원데이 예약 연결";
  if (!item.ticketId) return paymentRequiresTicketRepair(item)
    ? (item.purchaseGroupKey ? "공동권 발급 전 · 상대 납부 확인" : "발급 여부 확인") : "이관 기록";
  const matches = operationBranchTickets().filter(t => t.branchId === item.branchId && t.serverTicketId === item.ticketId);
  if (!item.branchId || matches.length !== 1 || !state.liveScheduleLoaded || state.liveScheduleLoading ||
    String(state.liveScheduleMessage || "").includes("실패") || !operationsViewAllowed("schedule"))
    return "회원권 연결 · 시간표 확인 필요";
  const ticket = matches[0];
  if (isCouponLessonTicket(ticket)) return "회원권 연결 · 개별 예약";
  if (!ticket.id || !isRegularScheduleTicket(ticket)) return "회원권 연결 · 배정 대상 확인";
  const remaining = Math.min(getTicketWeeklyCount(ticket), Math.max(0,Number(ticket.remaining || 0)));
  const scheduled = ticketFutureRegularScheduleCoverage(ticket,adminLocalDateKey(),
    operationBranchLessons().filter(lesson => lesson.branchId === item.branchId));
  return "회원권 연결 · " + (remaining > 0 && scheduled >= remaining ? "정규 배정 확인"
    : remaining > scheduled ? "조회 기간 배정 대기 " + (remaining - scheduled) + "회" : "시간표 확인 필요");
}

function deskPaymentDetail(item,ledger) {
  const facts = deskPaymentFacts(item);
  const label = [deskReceiptReview(item) ? "" : deskTicketProgress(item),deskGroupSummary(item,ledger),
    facts.net !== null && item.refundedAmount > 0 ? "환불 후 " + money.format(facts.net) + "원" : ""]
    .filter(Boolean).map(value => escapeHtml(value));
  return label.length ? "<br><small>" + label.join("<br>") + "</small>" : "";
}

function deskBillingSummary(items,filter,month,ready,branchLedger) {
  const target = $("#deskBillingScope");
  if (!target) return;
  const selected = new Set(items.map(entry => deskLedgerKey(entry.primary)));
  const ledger = branchLedger.filter(row => selected.has(deskLedgerKey(row.item)));
  const text = adminBillingRepairContext ? "회원권 연결 확인 · 전체 기간" : adminBankTransferOrder ? "알림에서 선택한 주문"
    : filter === "undated" ? "날짜 미확인 입금" : month + " · " + ({
      pending:"확인 필요·대기", deposit:"입금 확인", action:"확인 필요", verifying:"결제 대기",
      done:"완료", refund:"취소·환불", refundPending:"취소·환불 미처리", sales:"매출 귀속"
    }[filter] || "조회 목록");
  const origin = deskNav.at(-1);
  const expected = !adminBillingRepairContext && !adminBankTransferOrder && origin?.target === "billing" &&
    origin.scope && origin.scope === deskScope() ? origin.expected : null;
  const updated = expected && expected.filter === filter && expected.month === month &&
    expected.count !== null && ready && (expected.count !== items.length || expected.at !== serverPaymentSyncState.lastLoadedAt);
  const settled = ledger.filter(row => row.net !== null);
  const unresolved = ledger.length - settled.length;
  const sum = settled.reduce((total,row) => total + row.net,0);
  target.textContent = activeOperationBranchName() + " · " + text + " · " +
    (ready ? "전체 " + items.length + "건" : "조회 중이거나 일부 자료만 확인됨") +
    (ready && deskCan("sales.total") && settled.length && Number.isSafeInteger(sum) ? " · 확인된 순수납 " + money.format(sum) + "원" : "") +
    (ready && unresolved ? " · 미확정 " + unresolved + "건 제외" : "") +
    (updated ? " · 대시보드 조회 후 새로 확인한 내역입니다" : "");
}

function deskSyncLabel(sync,ready) {
  const checked = sync.lastLoadedAt ? new Date(sync.lastLoadedAt) : null;
  const time = checked && Number.isFinite(checked.getTime()) ? checked.toLocaleString("ko-KR",{ timeZone:"Asia/Seoul",
    month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false }) : "";
  return (time ? "마지막 확인 " + time + " · " : "") + (sync.loading ? "확인 중" : ready ? "확인 완료"
    : sync.tone === "danger" ? "확인 실패 · 결제 내역을 새로고침하세요" : "전체 내역을 확인하려면 새로고침하세요");
}

function deskPaymentAction(item,index) {
  if (!deskCan("payment.collect") && ["check","unverified","draft","server_ready","failed","paid"].includes(item.status))
    return '<small>조회 전용 · 수납 권한 필요</small>';
  if (["refund_manual_pending","refund_processing","refund_reconcile","cancel_reconcile"].includes(item.status) && !deskCan("refund.approve"))
    return '<small>조회 전용 · 환불 승인 권한 필요</small>';
  if (item.status === "server_ready" && item.method === "bank_transfer" && !isFrontDeskDeposit(item))
    return '<small role="status">입금 상태 확인 중 · 다시 승인하지 마세요.</small>';
  if (item.status === "paid" && !item.ticketId && !item.oneDayBookingId && item.purchaseGroupKey)
    return '<small role="status">공동권 발급 상태를 확인하세요. 다시 승인하지 마세요.</small>';
  // Keep every actionable control. Replace only the completion text on unresolved receipts.
  const review = deskReceiptReview(item);
  if (review?.net === null && !item.approvalPending) {
    if (item.status === "refunded") return '<button class="small-button" type="button" disabled>환불 확인 필요</button>';
    if (!paymentRequiresTicketRepair(item)) return '<small role="status">내역 확인 필요</small>';
  }
  const action = paymentActionFor(item,index);
  // The linked status is already in the first column. Keep all actionable controls.
  return item.status === "paid" && item.ticketId && !review && action === '<span class="payment-row-complete">처리 완료</span>' ? "" : action;
}

// A06: presentation only. Retire only this picker's markers before an existing redraw.
const billingColumnPickers = new Map();
function retireBillingColumns(id) {
  const cleanup = billingColumnPickers.get(id);
  if (cleanup) cleanup();
}

function mountBillingColumns(id, entries) {
  try {
    const body = document.getElementById(id);
    const table = body?.closest("table");
    const head = table?.tHead?.rows[0];
    const payment = id === "billingRows";
    const labels = payment ? ["상태","회원","상품·회원권","결제","확인","처리","코치·정산"]
      : ["회원","담당/진행 코치","실결제","정산 기준","방식","최종 정산"];
    const at = payment ? 2 : 4;
    const optional = payment ? "product" : "method";
    if (!head || table.tHead.rows.length !== 1 || table.tBodies.length !== 1 ||
        head.cells.length !== labels.length || labels.some((label,i) => head.cells[i].textContent.trim() !== label) ||
        !body.rows.length || !window.TNRosterTable?.mount) return;
    const rows = Array.from(body.rows);
    const cells = [head, ...rows].map(row => row.cells[at]);
    if ([head,...rows].some(row => row.cells.length !== labels.length ||
        Array.from(row.cells).some(cell => cell.colSpan !== 1 || cell.rowSpan !== 1)) ||
        cells.some(cell => cell.hidden || cell.hasAttribute("data-ledger-off") ||
          getComputedStyle(cell).display === "none" || cell.querySelector("button,input,a,select,[role],.payment-link-warning"))) return;
    if (payment) {
      if (entries.length !== rows.length || entries.some(({primary:item,attemptCount},i) =>
          attemptCount !== 1 || item.status !== "paid" || !item.ticketId || item.approvalPending ||
          item.oneDayBookingId || item.purchaseGroupKey || item.method === "bank_transfer" ||
          item.refundedAmount > 0 || (item.refundStatus && item.refundStatus !== "none") ||
          billingNeedsProcessingDetail(item) || !rows[i].querySelector(".billing-settlement-cell strong") ||
          !cells[i+1].querySelector("strong"))) return;
    } else if (cells.slice(1).some(cell => cell.children.length || cell.textContent.trim() !== "날짜별 조건 · 월 최종 반올림")) return;

    const current = () => {
      try {
        if (adminDemoMode || adminLocalPreviewMode || state.view !== "billing" || deskPaymentState807() !== "rows" ||
            !deskCan("settlement.read") || rows.length !== body.rows.length ||
            rows.some((row,i) => row !== body.rows[i] || row.cells[at] !== cells[i+1])) return null;
        if (payment) {
          if (state.billingFilter !== "done" || adminBillingRepairContext || adminBankTransferOrder ||
              !dashboardSummaryPaymentReady() || entries.some(e => e.primary.branchId !== activeOperationBranchId())) return null;
        } else if (!effectiveSettlementPreviewContextIsCurrent(effectiveSettlementPreview.context)) return null;
        const user = deskScope();
        return user ? {user,branch:activeOperationBranchId(),role:operationsRole(),table:"a06-safe-v1-" + id} : null;
      } catch { return null; }
    };
    const scope = current();
    if (!scope) return;
    const host = document.createElement("div");
    const unfold = () => cells.forEach(cell => cell.removeAttribute("data-ledger-off"));
    const cleanup = () => {
      if (billingColumnPickers.get(id) !== cleanup) return;
      billingColumnPickers.delete(id);
      host.remove();
      unfold();
    };
    retireBillingColumns(id);
    billingColumnPickers.set(id,cleanup);
    table.before(host);
    const check = () => { if (current()?.user !== scope.user) cleanup(); };
    for (const type of ["click","focusin","change"]) host.addEventListener(type,check,true);
    const columns = [
      {id:"amount",label:payment ? "결제" : "최종 정산",initial:true,fixed:true},
      {id:optional,label:labels[at],initial:true},
    ];
    const result = window.TNRosterTable.mount(host, {
      scope, current, columns, allowed:["amount",optional],
      apply(selected) {
        if (billingColumnPickers.get(id) !== cleanup) return;
        if (current()?.user !== scope.user) return cleanup();
        cells.forEach(cell => cell.toggleAttribute("data-ledger-off", !selected.includes(optional)));
      },
    });
    result?.catch(cleanup);
  } catch { retireBillingColumns(id); }
}
