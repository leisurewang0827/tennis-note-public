// 결제를 요청하고 취소하는 함수들.
//
// 사용자가 누른 것을 처리한다. 화면을 읽고 서버를 부르고 상태를 바꾼다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

async function cancelBankTransferRequest() {
  const paymentId = bankTransferPaymentIdForCancel;
  const client = window.TennisNoteDataClient;
  if (!paymentId || !client?.invokeFunction || !client.getSession?.()?.access_token) {
    showToast("취소할 입금 신청을 찾지 못했습니다.");
    return;
  }
  if (!window.confirm("입금 전 신청을 취소할까요? 이미 입금했다면 먼저 관리자에게 문의해 주세요.")) return;
  try {
    await client.invokeFunction("portone-payment/cancel-pending", {
      body: { paymentId, reason: "회원 계좌이체 신청 취소" },
    });
    bankTransferPaymentIdForCancel = "";
    await syncMemberDiscountCouponsFromServer();
    closeAppSheet("bankTransferInstructionsSheet");
    state.pendingPaymentCheckStatus = { tone: "done", text: "계좌이체 신청을 취소했습니다." };
    renderAll();
    showToast("입금 신청을 취소했습니다.");
  } catch (error) {
    showToast(paymentServerErrorMessage(error));
  }
}

function requestProduct(productId) {
  const product = membershipProducts().find((item) => item.id === productId);
  if (!product) return;
  const request = {
    productId: product.id,
    productTitle: product.title,
    amountLabel: product.amount ? `${product.amount.toLocaleString("ko-KR")}원` : "무료",
    coach: product.coach,
    method: product.amount ? "결제 링크/입금 확인 대기" : "관리자 상담 필요",
    status: product.amount ? `${product.flow} · 결제 확인 대기` : `${product.flow} · 관리자 확인 필요`,
    discount: product.discount,
    settlementBaseLabel: product.settlementBase ? `${product.settlementBase.toLocaleString("ko-KR")}원` : "관리자 확인",
    paymentId: `local_${Date.now()}_${product.id}`,
  };
  state.paymentRequests.unshift(request);
  pushPaymentRequestToShared(request);
  state.ticketHistory.unshift({ text: `${product.title} 구매 요청 생성 · ${product.coach}`, tone: product.amount ? "wait" : "done" });
  renderAll();
  setView("shopView");
}

function createPaymentRecord(product, overrides = {}) {
  const flow = purchaseFlowState();
  const methodId = overrides.methodId || state.selectedPaymentMethod;
  const paymentAmount = Number.isSafeInteger(overrides.paidAmount) && overrides.paidAmount > 0 ? overrides.paidAmount : purchasePaymentAmount(product, methodId);
  const request = {
    productId: product.id,
    productTitle: product.title,
    amountLabel: paymentAmount ? `${paymentAmount.toLocaleString("ko-KR")}원` : "무료",
    coach: product.coach,
    method: overrides.method || (paymentAmount ? "결제 확인 대기" : "관리자 상담 필요"),
    status: overrides.status || (paymentAmount ? `${product.flow} · 결제 확인 대기` : `${product.flow} · 관리자 확인 필요`),
    discount: product.discount,
    settlementBaseLabel: product.settlementBase ? `${product.settlementBase.toLocaleString("ko-KR")}원` : "관리자 확인",
    paymentId: overrides.paymentId || "",
    serverPaymentId: overrides.serverPaymentId || "",
    bankTransferAccount: overrides.bankTransferAccount || null,
    fulfillmentState: String(overrides.fulfillmentState || ""),
    purchasePurpose: overrides.purchasePurpose || flow.purchasePurpose || "new_purchase",
    serverSynced: overrides.serverSynced === true || Boolean(overrides.serverPaymentId),
    cancellable: overrides.cancellable === true,
  };
  const existingIndex = state.paymentRequests.findIndex((item) => (
    request.paymentId && String(item.paymentId || "") === String(request.paymentId)
  ));
  if (existingIndex >= 0) {
    const existing = state.paymentRequests.splice(existingIndex, 1)[0];
    state.paymentRequests.unshift({ ...existing, ...request });
  } else {
    state.paymentRequests.unshift(request);
  }
  pushPaymentRequestToShared(request);
}

// Redirects identify an order, never the purchase form restored at startup.
const checkingPaymentReturns = new Map();
const verifiedPaymentReturns = new Set();

function paymentReturnMember() {
  return JSON.stringify([state.member?.authUserId, state.member?.profileId, state.member?.branchId]);
}

function paymentReturnKey(paymentId) {
  return JSON.stringify([paymentReturnMember(), paymentId]);
}

// A same-account sign-in can replace the session while verification is pending.
// Compare only for continuity. The server and memberPaymentOwner still decide ownership.
function paymentReturnSessionCurrent(client) {
  const sessionId = token => {
    try {
      const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const id = JSON.parse(atob(payload)).session_id;
      return typeof id === "string" ? id : "";
    } catch {
      return "";
    }
  };
  const initial = client?.getSession?.()?.access_token;
  const id = sessionId(initial);
  // Legacy sessions have no stable ID. Keep the comparison local to this attempt.
  const legacy = id ? null : initial;
  return () => {
    if (client !== window.TennisNoteDataClient) return false;
    const token = client?.getSession?.()?.access_token;
    return Boolean(token && (id ? sessionId(token) === id : token === legacy));
  };
}

async function handlePaymentRedirectResult() {
  const params = new URLSearchParams(window.location.search);
  const paymentId = params.get("paymentId") || "";
  if (!paymentId) return false;
  const errorCode = params.get("code") || "";
  clearPaymentRedirectParams();
  const owner = memberPaymentOwner();
  if (!owner?.() || params.getAll("paymentId").length !== 1) return true;
  const member = paymentReturnMember();
  const key = paymentReturnKey(paymentId);
  const sameSession = paymentReturnSessionCurrent(window.TennisNoteDataClient);
  if (!sameSession()) return true;
  const pending = checkingPaymentReturns.get(member);
  if ((pending?.key === key && pending.sameSession()) || verifiedPaymentReturns.has(key)) return true;
  const attempt = { key, sameSession };
  checkingPaymentReturns.set(member, attempt);
  const current = () => checkingPaymentReturns.get(member) === attempt && sameSession() && owner();
  const flow = state.purchaseFlow;
  const idle = () => current() && state.purchaseFlow === flow && !flow?.open
    && !preparedPaymentContext && !activeAppSheetId;
  const startedIdle = idle();
  try {
    let result;
    try {
      result = errorCode
        ? await reconcileRejectedServerPayment(paymentId, current)
        : await verifyServerPayment(paymentId, current);
    } catch {
      // Neither a redirect nor an interrupted check proves a payment or a booking.
    }
    if (!current()) return true;
    const confirmed = result?.ok === true && ["verified", "already_verified"].includes(result.status)
      && (result.paymentId === undefined || result.paymentId === paymentId);
    const text = confirmed
      ? (result.fulfillmentState === "partner_payment_required"
        ? groupPaymentStatusText(result.fulfillmentState)
        : "복귀한 주문의 결제가 확인되었습니다. 결제 내역에서 처리 상태를 확인해 주세요.")
      : "복귀한 주문의 결제 결과를 확인하지 못했습니다. 다시 결제하기 전에 결제 내역을 확인해 주세요.";
    const tone = confirmed ? "done" : "wait";
    if (errorCode) await Promise.allSettled([syncMemberTicketsFromServer()]);
    else await Promise.allSettled([
      syncMemberTicketsFromServer(),
      syncMemberLessonsFromServer(null, { force: true }),
    ]);
    if (!current()) return true;
    if (confirmed) verifiedPaymentReturns.add(key);
    if (startedIdle && idle()) {
      state.pendingPaymentCheckStatus = { tone, text };
      state.ticketHistory.unshift({ text, tone });
      renderAll();
      setView("shopView");
    }
    showToast(text);
    return true;
  } finally {
    if (checkingPaymentReturns.get(member) === attempt) checkingPaymentReturns.delete(member);
  }
}

async function cancelPendingTicketPayment(ticketId = "") {
  const ticket = state.liveTickets.find((item) => item.id === ticketId) || null;
  const paymentId = ticket?.providerPaymentId || "";
  if (!ticket || !paymentId) {
    state.pendingPaymentCheckStatus = { tone: "alert", text: "취소할 결제 대기 기록을 찾지 못했습니다." };
    renderAll();
    setView("shopView");
    return;
  }
  if (pendingPaymentCancelInFlight.has(paymentId)) return;
  if (!window.confirm(`${ticket.title || "회원권"} 결제 대기를 취소할까요?\n실제 결제가 완료된 회원권은 취소되지 않습니다.`)) return;

  const client = window.TennisNoteDataClient;
  if (!client?.invokeFunction || !client.getSession?.()?.access_token) {
    state.pendingPaymentCheckStatus = { tone: "alert", text: "로그인 상태를 확인한 뒤 다시 시도해 주세요." };
    renderAll();
    return;
  }

  pendingPaymentCancelInFlight.add(paymentId);
  state.pendingPaymentCheckStatus = { tone: "wait", text: "결제 대기건을 취소하는 중입니다." };
  renderAll();
  try {
    const result = await client.invokeFunction("portone-payment/cancel-pending", {
      body: { paymentId, reason: "회원 결제 대기 취소" },
    });
    if (!result?.ok) throw Object.assign(new Error(result?.code || "pending_payment_cancel_failed"), { payload: result });
    state.pendingPaymentCheckStatus = { tone: "done", text: "결제 대기건을 취소했습니다." };
    state.ticketHistory.unshift({ text: `${ticket.title} 결제 대기 취소`, tone: "done" });
  } catch (error) {
    const detail = paymentServerErrorMessage(error);
    state.pendingPaymentCheckStatus = { tone: "alert", text: detail };
    state.ticketHistory.unshift({ text: `${ticket.title} 결제 대기 취소 실패 · ${detail}`, tone: "alert" });
  } finally {
    pendingPaymentCancelInFlight.delete(paymentId);
  }

  await Promise.allSettled([syncMemberTicketsFromServer(), syncMemberPendingPurchaseSchedulesFromServer(), syncMemberPendingPaymentsFromServer(), syncMemberDiscountCouponsFromServer()]);
  renderAll();
  setView("shopView");
}

function applyPurchaseScheduleSlot(selectedSlot = {}) {
  const flow = purchaseFlowState();
  const selectedProduct = purchaseProductForScheduleSlot(purchaseFlowProduct() || {}, selectedSlot);
  if (!selectedProduct) {
    showToast("선택한 날짜에 사용할 수 있는 쿠폰 상품을 확인하지 못했습니다.");
    return false;
  }
  flow.productId = selectedProduct.id;
  const selectedCoachRoleId = String(selectedSlot.coachRoleId || "");
  if (flow.coachRoleId && String(flow.coachRoleId) !== selectedCoachRoleId) clearPurchaseSchedules();
  flow.coachRoleId = selectedCoachRoleId;
  flow.coachName = selectedSlot.coachName || "";
  const nextSchedule = {
    lessonDate: selectedSlot.lessonDate || "",
    day: selectedSlot.day || purchaseDateDay(selectedSlot.lessonDate || ""),
    startTime: selectedSlot.time || "",
    coachRoleId: selectedCoachRoleId,
    coachName: selectedSlot.coachName || "",
    durationMinutes: Math.max(10, Number(selectedProduct.lessonMinutes) || 20),
  };
  reconcilePurchaseSchedulesAfterRefresh(selectedProduct);
  const requiredCount = purchaseRequiredScheduleCount(selectedProduct);
  const selectedWeek = purchaseScheduleSelectionWeek(flow.preferredSchedules);
  const nextWeek = purchaseWeekStartDate(nextSchedule.lessonDate);
  if (requiredCount > 1 && selectedWeek && selectedWeek !== nextWeek) {
    showToast("주 1·2·3회 시간은 같은 시작 주에서 선택해 주세요.");
    return false;
  }
  flow.scheduleWeekStart = nextWeek;
  const existingIndex = flow.preferredSchedules.findIndex((schedule) => purchaseScheduleKey(schedule) === purchaseScheduleKey(nextSchedule));
  if (existingIndex >= 0) {
    flow.preferredSchedules.splice(existingIndex, 1);
  } else {
    if (flow.preferredSchedules.length >= requiredCount) {
      if (requiredCount === 1) flow.preferredSchedules = [nextSchedule];
      else {
        showToast(`주 ${requiredCount}회 상품은 시간 ${requiredCount}개만 선택할 수 있습니다. 선택 초기화 후 다시 골라주세요.`);
        return false;
      }
    } else {
      if (requiredCount > 1 && !slotsDoNotOverlap([...flow.preferredSchedules, nextSchedule])) {
        showToast("시간이 겹치지 않는 수업을 선택해 주세요.");
        return false;
      }
      flow.preferredSchedules.push(nextSchedule);
    }
  }
  syncLegacyPurchaseScheduleFields();
  saveSnapshot();
  renderMembershipPurchaseFlow();
  if (!$("#purchaseScheduleSheet")?.hidden) renderPurchaseScheduleSheet();
  return true;
}

function completeMembershipPurchaseFlow(message = "결제가 접수되었습니다") {
  const flow = purchaseFlowState();
  flow.open = true;
  flow.step = 4;
  flow.completionStatus = message;
  saveSnapshot();
  renderMembershipPurchaseFlow();
}

// PAY-03. A report requests a bank check. It cannot confirm a payment.
const bankReporting793 = new Set();
const bankReceipt793 = new Set();
const bankUuid793 = s => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(String(s || ""));
const bankReportOptions793 = () => ({requireCurrentSession:true,retryAuth:false,timeoutMs:8000});
function bankReportLabel793(done) {
  return done ? "신고 접수 · 입금 확인 대기" : "입금했습니다";
}
function bankReportButton793(id,done) {
  if (!bankUuid793(id)) return "";
  done = done || bankReceipt793.has(state.member?.profileId + ":" + id);
  return '<button class="small-button" style="min-height:44px;white-space:normal;max-width:100%" type="button" data-bank-report="' + id + '" ' +
    (done ? 'disabled' : '') + '>' + bankReportLabel793(done) + '</button>';
}
function installBankReport793(order) {
  const target = document.getElementById("copyBankTransferAccountButton");
  if (!target) return;
  const old = document.querySelector("#bankTransferInstructionsSheet [data-bank-report]");
  old?.remove();
  if (order?.paymentId && Date.parse(order.depositDueAt)>Date.now())
    target.insertAdjacentHTML("afterend",bankReportButton793(order.localPaymentId,false));
}
async function memberReports793(rows,owner) {
  const empty=new Set(), actor=state.member?.profileId;
  if (!actor || !rows.some(x=>x.method==="bank_transfer"&&x.status==="ready")) return empty;
  try {
    const r=await window.TennisNoteDataClient.rpc("tn_read_bank_reports793",{target_actor_id:actor,target_branch_id:null},bankReportOptions793());
    if (!owner()||r?.ok!==true||r.actorId!==actor||r.branchId!==null||!Array.isArray(r.items))return empty;
    return new Set(r.items.map(x=>x.id).filter(bankUuid793));
  } catch {return empty;}
}
async function reportDeposit793(btn) {
  const id=btn.dataset.bankReport,actor=state.member?.profileId,owner=memberPaymentOwner(),client=window.TennisNoteDataClient;
  const live=()=>owner?.()&&state.member?.profileId===actor&&btn.isConnected&&btn.dataset.bankReport===id;
  const key=actor+":"+id;
  if (!bankUuid793(id)||!actor||!live()||btn.disabled||bankReporting793.has(key)||bankReceipt793.has(key))return;
  if (!window.confirm("해당 주문의 금액을 이체하셨나요? 관리자에게 입금 확인을 요청합니다. 실제 입금이 확인되면 회원권이 발급됩니다.")||!live())return;
  bankReporting793.add(key);btn.disabled=true;btn.textContent="요청 중…";
  try {
    const r=await client.rpc("tn_report_bank_deposit793",{target_actor_id:actor,target_payment_id:id},bankReportOptions793());
    if(!owner()||state.member?.profileId!==actor)return;
    if(r?.ok!==true||r.reported!==true||r.actorId!==actor||r.paymentId!==id){
      showToast("입금 신청 상태가 바뀌었습니다. 결제 내역을 다시 확인해 주세요.");return;
    }
    bankReceipt793.add(key);
    document.querySelectorAll("[data-bank-report]").forEach(b=>{
      if (b.dataset.bankReport===id){b.disabled=true;b.textContent=bankReportLabel793(true);}
    });
    showToast("입금 확인을 요청했습니다. 다시 송금하지 마세요.");
  } catch {
    if(live())showToast("접수 여부를 확인하지 못했습니다. 다시 송금하지 말고 결제 내역을 확인해 주세요.");
  } finally {
    bankReporting793.delete(key);
    if(live()&&!bankReceipt793.has(key)){btn.disabled=false;btn.textContent=bankReportLabel793(false);}
  }
}

