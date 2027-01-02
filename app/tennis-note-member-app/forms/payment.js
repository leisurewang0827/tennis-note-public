// payment 관련 함수들.
//
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function nativeBankNotificationBridgePlugin() {
  if (nativeAppPlatform() !== "android") return null;
  if (bankNotificationBridgePluginCache) return bankNotificationBridgePluginCache;
  bankNotificationBridgePluginCache = window.Capacitor?.Plugins?.BankNotificationBridge
    || window.Capacitor?.registerPlugin?.("BankNotificationBridge")
    || null;
  return bankNotificationBridgePluginCache;
}

function loadPortOneSdk() {
  if (typeof window.__TENNIS_NOTE_PORTONE_TEST_SDK__?.requestPayment === "function") {
    return Promise.resolve(window.__TENNIS_NOTE_PORTONE_TEST_SDK__);
  }
  if (!portOneSdkPromise) {
    portOneSdkPromise = import("https://cdn.portone.io/v2/browser-sdk.esm.js")
      .then((sdk) => {
        if (typeof sdk?.requestPayment !== "function") throw new Error("portone_sdk_invalid");
        return sdk;
      })
      .catch((error) => {
        portOneSdkPromise = null;
        throw error;
      });
  }
  return portOneSdkPromise;
}

function clearPaymentRedirectParams() {
  const url = new URL(window.location.href);
  ["paymentId", "code", "message", "pgCode", "pgMessage"].forEach((key) => url.searchParams.delete(key));
  window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
}

function memberPaymentScreenCurrent(context) {
  return Boolean(context && preparedPaymentContext === context && context.ownsPurchase?.()
    && activeAppSheetId === "paymentConfirmationModal"
    && document.getElementById("paymentConfirmationModal")?.hidden === false);
}

function showCompletedPreparedPaymentIfKnown(context) {
  if (!memberPaymentScreenCurrent(context)) return false;
  const paymentIds = new Set([context.paymentId, context.preparedPayment?.localPaymentId].filter(Boolean).map(String));
  if (!paymentIds.size) return false;
  const issued = (state.liveTickets || []).find((ticket) => (
    ticket.paymentStatus === "verified"
    && [ticket.providerPaymentId, ticket.paymentId, ticket.sourcePaymentId].some((id) => paymentIds.has(String(id || "")))
  ));
  if (!issued) return false;
  closePaymentConfirmationModal();
  if (window.TennisNoteTicketState?.classify(issued).canUse) {
    ensureMemberScheduleTicketSelection(issued.id);
  }
  const flow = purchaseFlowState();
  if (flow.open) {
    flow.step = 4;
    flow.completionStatus = "결제와 회원권 발급이 완료되었습니다";
  }
  renderProducts();
  return true;
}

// In-memory only. Changing payment method or closing the sheet cannot mint a replacement order.
const unresolvedPairOrders = new Map();

function pairAttemptScope(product) {
  if (state.dataMode !== "live" || Number(product?.groupSize) !== 2 || isOneDayMembershipProduct(product)) return "";
  return JSON.stringify([state.member?.authUserId, state.member?.profileId, product.branchId, product.id]);
}

function knownPairReceiptState(value) {
  return ["group_setup_required", "group_payment_review_required", "partner_payment_required",
    "schedule_review_required", "fulfilled"].includes(value);
}

function pairReceiptConfirmed(reply, order) {
  return reply?.ok === true && ["verified", "already_verified"].includes(reply.status)
    && knownPairReceiptState(reply.fulfillmentState)
    && (reply.paymentId === undefined || reply.paymentId === order.paymentId)
    && (reply.localPaymentId === undefined || reply.localPaymentId === order.localPaymentId)
    && (reply.branchId === undefined || reply.branchId === order.branchId)
    && (reply.productId === undefined || reply.productId === order.productId)
    && (reply.amount === undefined || reply.amount === order.amount)
    && (reply.method === undefined || reply.method === order.methodId);
}

function pairPrepareBound(order, reply) {
  if (reply?.ok !== true || !["prepared", "already_prepared", "verified", "already_verified"].includes(reply.status)
    || typeof reply.paymentId !== "string" || !reply.paymentId.trim()
    || typeof reply.localPaymentId !== "string" || !reply.localPaymentId.trim()
    || !Number.isSafeInteger(reply.amount) || reply.amount !== order.amount
    || (reply.method !== undefined && reply.method !== order.methodId)
    || (reply.productId !== undefined && reply.productId !== order.productId)
    || (reply.branchId !== undefined && reply.branchId !== order.branchId)) return false;
  return reply.paymentId === order.paymentId ||
    (reply.status === "already_prepared" && reply.reusedPurchaseIntent === true) ||
    (reply.status === "already_verified" && knownPairReceiptState(reply.fulfillmentState));
}

// The witness lives only in this page. A receipt, URL or saved order by itself never proves pre-SDK loss.
function pairRecoveryContract(product, method) {
  try {
    const flow = purchaseFlowState();
    const snapshot = pairOrderSnapshot(product, method);
    const client = window.TennisNoteDataClient;
    const session = client?.getSession?.();
    const actor = client?.sessionSubject?.(session) || session?.user?.id;
    if (!snapshot?.key || !["representative", "separate"].includes(snapshot.mode)
      || !isDirectPurchaseMembershipProduct(product) || !isPaymentGatewayReady(method)
      || flow.productId !== product.id || !product.id || !product.branchId
      || !session?.access_token || !actor || actor !== state.member?.authUserId
      || !state.member?.profileId || state.member.profileId !== state.liveProfileId
      || !state.groupAccount?.members?.some(item => item.userId === state.member.profileId)
      || (state.groupAccount.branchId && state.groupAccount.branchId !== product.branchId)
      || paymentMethodIdForRequest(state.selectedPaymentMethod || method) !== method
      || method === "bank_transfer") return "";
    const keep = flow.purchasePurpose === "renew_same" && flow.scheduleMode === "keep";
    const flex = purchaseUsesFlexibleCouponSchedule(product, flow);
    const slots = flex || keep ? [] : purchaseSelectedSchedules(product).map(slot => [
      slot.lessonDate, slot.day, slot.startTime, slot.durationMinutes, slot.coachRoleId,
    ]);
    return JSON.stringify([actor, state.member.profileId, 1, snapshot.mode, snapshot.key, product.branchId,
      product.id, product.groupSize, method, purchasePaymentAmount(product, method), product.tickets,
      product.productKind, product.mode, product.lessonMinutes, product.validityDays, product.graceDays,
      flow.purchasePurpose, flow.renewalTicketId, flow.discountIssueId, flow.scheduleMode, flow.coachRoleId,
      flow.preferredDate, flow.preferredDay, flow.preferredTime, slots]);
  } catch {
    return "";
  }
}

function pairResumeCurrent(order, product) {
  if (!order?.intent || order.member !== state.member || order.client !== window.TennisNoteDataClient
    || order.originalKey !== order.paymentId || unresolvedPairOrders.get(order.scope) !== order
    || order.scope !== pairAttemptScope(product) || order.sdkEntered || order.lostBeforeSdk !== true
    || order.sdk?.requestPayment !== order.requestPayment || typeof order.requestPayment !== "function") return false;
  const exp = Number(order.client.getSession?.()?.expires_at);
  if (!Number.isFinite(exp) || (exp < 1e12 ? exp * 1000 : exp) <= Date.now()) return false;
  const matches = membershipProducts().filter(item => item.id === order.productId);
  return matches.length === 1 && matches[0].branchId === order.branchId
    && pairRecoveryContract(product, order.methodId) === order.intent
    && pairRecoveryContract(matches[0], order.methodId) === order.intent;
}

function offerSamePairWindow(context, order, row) {
  if (!memberPaymentScreenCurrent(context) || context.pairAttempt !== order || context.sdk !== order.sdk
    || context.paymentId !== order.originalKey || order.recoveryUsed || order.reading
    || !pairResumeCurrent(order, context.product) || row.status !== "ready"
    || row.fulfillmentState !== "payment_pending" || row.ticketId !== null) return;
  order.localPaymentId = row.localPaymentId;
  context.readyForSameOrder = row.localPaymentId;
  const button = $("#openPreparedPaymentButton");
  const message = $("#paymentConfirmationMessage");
  const bank = $("#switchPaymentToBankTransferButton");
  if (bank) bank.hidden = true;
  if (message) message.textContent = "기존 주문이 준비됐습니다. 결제창을 열기 전에 같은 주문과 금액을 다시 확인해 주세요.";
  if (button) { button.disabled = false; button.textContent = "같은 주문으로 결제창 열기"; }
  return true;
}

function confirmSamePairWindow(context, order, current) {
  const valid = () => current() && context.pairAttempt === order && !order.reading && !order.recoveryUsed
    && context.readyForSameOrder && context.readyForSameOrder === order.localPaymentId
    && context.paymentId === order.originalKey && context.sdk === order.sdk
    && paymentMethodIdForRequest(context.methodId) === order.methodId && !context.awaitingGateway
    && pairResumeCurrent(order, context.product);
  if (!valid() || order.confirming || typeof window.confirm !== "function") return false;
  order.confirming = true;
  try {
    if (!window.confirm("새 주문을 만들지 않고 기존 주문 그대로 결제창을 엽니다. 상품과 금액을 확인하셨나요?")) return false;
    if (!valid()) return false;
    order.recoveryUsed = true;
    context.readyForSameOrder = "";
    context.unresolvedPair = false;
    context.preparingPair = true;
    return true;
  } finally {
    order.confirming = false;
  }
}

async function lookupPairOrder(order, current) {
  if (!current() || order.reading || unresolvedPairOrders.get(order.scope) !== order) return null;
  const memberAtStart = state.member;
  const client = window.TennisNoteDataClient;
  const hasTime = () => {
    const exp = Number(client?.getSession?.()?.expires_at);
    return Number.isFinite(exp) && (exp < 1e12 ? exp * 1000 : exp) > Date.now();
  };
  const ownsRead = () => current() && state.member === memberAtStart
    && memberAtStart?.profileId === state.liveProfileId && unresolvedPairOrders.get(order.scope) === order
    && window.TennisNoteDataClient === client && hasTime();
  order.reading = true;
  try {
    if (!order.paymentId || !order.branchId || !ownsRead()) return null;
    const response = await client.invokeFunction("portone-payment/member-receipt", {
      body: { paymentId: order.paymentId, purpose: "pair_status_v1" },
      requireCurrentSession: true, retryAuth: false,
    });
    if (!ownsRead() || response?.ok !== true || !response.payment || Array.isArray(response.payment)) return null;
    const row = response.payment;
    const uuid = value => typeof value === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
    const products = membershipProducts().filter(item => item.id === order.productId);
    if (products.length !== 1 || products[0].branchId !== order.branchId
      || !uuid(row.productId) || !uuid(row.branchId) || !uuid(row.localPaymentId)
      || row.paymentId !== order.paymentId || row.branchId !== order.branchId
      || (row.branch_id !== undefined && row.branch_id !== order.branchId)
      || row.productId !== order.productId || !Number.isSafeInteger(row.amount) || row.amount !== order.amount
      || row.method !== order.methodId || row.amount <= 0
      || (order.localPaymentId && row.localPaymentId !== order.localPaymentId)) return null;
    if (row.status === "ready" && row.fulfillmentState === "payment_pending" && row.ticketId === null) {
      if (order.recoveryUsed || order.sdkEntered || !order.lostBeforeSdk || !ownsRead()) return null;
      return row;
    }
    if (row.status !== "verified" || row.fulfillmentState !== "fulfilled" || !uuid(row.ticketId)) return null;
    return ownsRead() ? row : null;
  } catch {
    return null;
  } finally {
    order.reading = false;
  }
}

function finishPairReceipt(context, order, result, current) {
  if (!current() || unresolvedPairOrders.get(order.scope) !== order) return;
  const receipt = groupPaymentStatusText(result.fulfillmentState);
  if (!receipt) return;
  unresolvedPairOrders.delete(order.scope);
  closePaymentConfirmationModal();
  createPaymentRecord(context.product, { paymentId: order.paymentId,
    serverPaymentId: result.localPaymentId || order.localPaymentId, paidAmount: order.amount,
    method: paymentMethodDefinition(order.methodId).label, fulfillmentState: result.fulfillmentState,
    status: receipt, cancellable: false });
  const flow = purchaseFlowState();
  flow.open = true;
  flow.step = 4;
  flow.completionStatus = receipt;
  state.pendingPaymentCheckStatus = null;
  saveSnapshot(); renderAll(); setView("shopView");
}

async function readPairOrderOnce(context, ownsScreen) {
  const order = context.pairAttempt;
  const memberAtStart = state.member;
  const current = () => ownsScreen() && state.member === memberAtStart && context.pairAttempt === order
    && unresolvedPairOrders.get(order.scope) === order && pairAttemptScope(context.product) === order.scope;
  if (!current() || order.reading) return;
  context.unresolvedPair = true;
  context.preparingPair = false;
  context.awaitingGateway = false;
  const message = $("#paymentConfirmationMessage");
  const button = $("#openPreparedPaymentButton");
  const bank = $("#switchPaymentToBankTransferButton");
  if (bank) bank.hidden = true;
  if (button) button.disabled = true;
  if (message) message.textContent = "기존 주문의 결제 상태를 확인하고 있습니다.";
  const receipt = await lookupPairOrder(order, current);
  if (!current()) return;
  if (receipt?.status === "ready" && offerSamePairWindow(context, order, receipt)) return;
  if (receipt?.status === "verified") return finishPairReceipt(context, order, receipt, current);
  const text = "아직 결제 결과를 확인할 수 없습니다. 다시 결제하지 마세요. 결제 내역을 확인해 주세요.";
  state.pendingPaymentCheckStatus = { tone: "wait", text };
  if (message) message.textContent = text;
  if (button) {
    button.textContent = "결제 상태만 다시 확인";
    button.disabled = false;
  }
}

// The same confirmation sheet can dispatch again while the first prepare is awaiting a result.
const activePurchaseConfirmations = new WeakSet();
// A replacement dialog has a new object identity even when the order is the same.
const pendingPurchaseOrders = new Set();

function purchaseConfirmationOrder(context) {
  if (!context.paymentId) return "";
  return JSON.stringify([state.member?.authUserId, state.member?.profileId,
    context.product?.branchId, context.paymentId]);
}

// A verified payment by itself is not evidence of ticket issuance.
function stopVerifiedPurchase(context) {
  if (!context.paymentId || !memberPaymentScreenCurrent(context)) return false;
  const confirmed = (state.paymentRequests || []).some(row => row?.serverSynced === true
    && row.serverStatus === "verified" && row.paymentId === context.paymentId
    && row.productId === context.product?.id
    && (!row.branchId || row.branchId === context.product?.branchId));
  const returned = !pairAttemptScope(context.product) && verifiedPaymentReturns.has(paymentReturnKey(context.paymentId));
  if (!confirmed && !returned) return false;
  const message = $("#paymentConfirmationMessage");
  if (message) message.textContent = "이미 결제가 확인된 주문입니다. 결제 내역에서 회원권 처리 상태를 확인해 주세요.";
  const pay = $("#openPreparedPaymentButton");
  const bank = $("#switchPaymentToBankTransferButton");
  if (pay) {
    pay.disabled = true;
    pay.textContent = "결제 확인됨";
  }
  if (bank) bank.hidden = true;
  message?.scrollIntoView?.({ block: "nearest" });
  return true;
}

async function completePreparedPayment() {
  const context = preparedPaymentContext;
  if (!context || activePurchaseConfirmations.has(context)) return;
  if (!memberPaymentScreenCurrent(context)) return;
  const orderKey = purchaseConfirmationOrder(context);
  const personal = state.dataMode === "live" && Number(context.product?.groupSize) === 1;
  // A reopened sheet can have a newly generated order ID while its original prepare is still pending.
  const intentKey = personal && context.reviewKey
    ? JSON.stringify(["review", paymentReturnMember(), context.reviewKey]) : "";
  if (personal && checkingPaymentReturns.has(paymentReturnMember())) {
    const message = $("#paymentConfirmationMessage");
    if (message) {
      message.textContent = "이전 주문을 확인하고 있습니다. 결제 결과를 먼저 확인해 주세요.";
      message.scrollIntoView?.({ block: "nearest" });
    }
    return;
  }
  if ((orderKey && pendingPurchaseOrders.has(orderKey)) || (intentKey && pendingPurchaseOrders.has(intentKey))) {
    const message = $("#paymentConfirmationMessage");
    if (message) message.textContent = "같은 주문을 처리 중입니다. 다시 결제하지 말고 결제 내역을 확인해 주세요.";
    return;
  }
  if (orderKey) pendingPurchaseOrders.add(orderKey);
  if (intentKey) pendingPurchaseOrders.add(intentKey);
  activePurchaseConfirmations.add(context);
  try {
    return await completePurchaseConfirmationOnce(context);
  } finally {
    activePurchaseConfirmations.delete(context);
    if (orderKey) pendingPurchaseOrders.delete(orderKey);
    if (intentKey) pendingPurchaseOrders.delete(intentKey);
  }
}

async function completePurchaseConfirmationOnce(context) {
  let ownedPaymentId = context?.paymentId;
  const ownsScreen = () => memberPaymentScreenCurrent(context) && context.paymentId === ownedPaymentId;
  if (!ownsScreen() || context.awaitingGateway || context.preparingPair) return;
  const reviewCurrent = () => {
    const product = context.product;
    if (pairAttemptScope(product)) {
      const group = state.groupAccount;
      if (!pairCheckoutAllowed(group, product) || !pairRenewalGroupReady(product)
          || (group.paymentMode === "separate" && !groupModeAvailable791(group, "separate"))) return false;
    }
    return !context.reviewKey || (state.selectedPaymentMethod === context.methodId
      && context.reviewKey === purchaseReviewKey(purchaseFlowProduct(), context.methodId));
  };
  const stopChangedReview = () => {
    if (reviewCurrent()) return false;
    const alert = $("#paymentConfirmationMessage");
    if (alert) alert.textContent = "선택이 변경되어 결제창을 열지 않았습니다. 결제 내역과 금액을 확인해 주세요.";
    return true;
  };
  if (!context.unresolvedPair && stopChangedReview()) return;
  const resume = context.unresolvedPair && context.readyForSameOrder ? context.pairAttempt : null;
  if (resume) {
    if (stopChangedReview() || stopVerifiedPurchase(context)) return;
    if (!confirmSamePairWindow(context, resume, ownsScreen)) return;
  } else if (context.unresolvedPair) return readPairOrderOnce(context, ownsScreen);
  if (!resume && (showCompletedPreparedPaymentIfKnown(context) || stopVerifiedPurchase(context))) return;
  // A successful close may advance the original flow from review to completed.
  const closedOwner = () => {
    const ownsResult = memberPaymentOwner(context.product);
    return () => !preparedPaymentContext && !activeAppSheetId && Boolean(ownsResult?.());
  };
  const { product, sdk } = context;
  const requestedPaymentId = context.paymentId;
  const pairScope = pairAttemptScope(product);
  const methodId = paymentMethodIdForRequest(context.methodId);
  if (methodId !== context.methodId || !confirmedGatewayMethod(methodId)) {
    const alert = $("#paymentConfirmationMessage");
    if (alert) alert.textContent = "결제수단 설정이 변경되었습니다. 창을 닫고 결제수단을 다시 확인해 주세요.";
    return;
  }
  let preparedPayment = context.preparedPayment || null;
  const method = paymentMethodDefinition(methodId);
  const paymentAmount = purchasePaymentAmount(product, methodId);
  const button = $("#openPreparedPaymentButton");
  const message = $("#paymentConfirmationMessage");
  if (resume && (!pairScope || pairScope !== resume.scope || !pairResumeCurrent(resume, product))) return;
  if (pairScope && !resume) {
    if (unresolvedPairOrders.has(pairScope)) return;
    context.preparingPair = true;
    context.pairAttempt = { scope: pairScope, paymentId: requestedPaymentId, methodId, amount: paymentAmount,
      branchId: product.branchId, productId: product.id, originalKey: requestedPaymentId,
      intent: pairRecoveryContract(product, methodId), member: state.member, client: window.TennisNoteDataClient,
      sdk, requestPayment: sdk?.requestPayment, sdkEntered: false, recoveryUsed: false, lostBeforeSdk: false };
    // Record the requested key before the first await, including a close during prepare.
    unresolvedPairOrders.set(pairScope, context.pairAttempt);
  }
  if (button) button.disabled = true;
  if (message) message.textContent = "결제 요청을 준비하는 중입니다.";

  try {
    if (state.dataMode === "live" && preparedPayment?.localPaymentId) {
      await syncMemberTicketsFromServer();
      if (!ownsScreen() || showCompletedPreparedPaymentIfKnown(context)) return;
    }
    if (!preparedPayment) {
      if (resume && (!ownsScreen() || !pairResumeCurrent(resume, product))) return;
      try {
        preparedPayment = await prepareServerPayment(product, requestedPaymentId, methodId);
      } catch (error) {
        if (!pairScope && !resume && !context.awaitingGateway && ownsScreen() && reviewCurrent()) {
          const notice = additionalCoachPreparationNotice(error, product);
          if (notice) {
            closePaymentConfirmationModal();
            const flow = purchaseFlowState();
            flow.open = true;
            flow.paymentErrorCode = error.code;
            flow.paymentErrorMessage = notice;
            renderMembershipPurchaseFlow();
            return;
          }
        }
        if (pairScope && !resume && ownsScreen() && !context.awaitingGateway) {
          const code = String(error?.payload?.code || error?.code || error?.message || "");
          context.pairAttempt.lostBeforeSdk = ["group_prepare_unconfirmed", "server_connection_failed",
            "server_request_timeout", "request_timeout"].includes(code)
            || error?.name === "TypeError" || error?.name === "AbortError";
        }
        throw error;
      }
      if (!ownsScreen()) return;
      if (resume && (!pairResumeCurrent(resume, product) || requestedPaymentId !== resume.originalKey
        || preparedPayment?.status !== "already_prepared" || preparedPayment.paymentId !== resume.originalKey
        || preparedPayment.localPaymentId !== resume.localPaymentId || preparedPayment.reusedPurchaseIntent === true
        || preparedPayment.ticketId !== null)) return readPairOrderOnce(context, ownsScreen);
      if (pairScope && !pairPrepareBound(context.pairAttempt, preparedPayment)) {
        return readPairOrderOnce(context, ownsScreen);
      }
      if (stopChangedReview()) return;
      context.preparedPayment = preparedPayment;
    }
    const effectivePaymentId = String(preparedPayment?.paymentId || requestedPaymentId);
    if (!pairScope && ((preparedPayment.productId && preparedPayment.productId !== product.id)
      || (preparedPayment.branchId && preparedPayment.branchId !== product.branchId)
      || (effectivePaymentId !== requestedPaymentId && preparedPayment.reusedPurchaseIntent !== true)
      || (preparedPayment.reusedPurchaseIntent === true && (preparedPayment.ok !== true
        || !preparedPayment.paymentId || preparedPayment.amount !== paymentAmount
        || (preparedPayment.method && preparedPayment.method !== methodId))))) {
      if (button) button.textContent = "결제 보류";
      if (message) {
        message.textContent = "이전 주문과 현재 주문이 다릅니다. 결제 내역을 확인해 주세요.";
        message.scrollIntoView?.({ block: "nearest" });
      }
      return;
    }
    context.paymentId = effectivePaymentId;
    ownedPaymentId = effectivePaymentId;
    if (pairScope) {
      context.pairAttempt.paymentId = effectivePaymentId;
      context.pairAttempt.localPaymentId = preparedPayment.localPaymentId;
      if (pairReceiptConfirmed(preparedPayment, context.pairAttempt)) {
        return finishPairReceipt(context, context.pairAttempt, preparedPayment, ownsScreen);
      }
      if (!["prepared", "already_prepared"].includes(preparedPayment.status)) {
        return readPairOrderOnce(context, ownsScreen);
      }
    }
    if (["verified", "already_verified"].includes(String(preparedPayment.status))) {
      if (!pairScope && (preparedPayment.ok !== true || !preparedPayment.paymentId || preparedPayment.amount !== paymentAmount
        || (preparedPayment.method && preparedPayment.method !== methodId))) {
        if (button) button.textContent = "결제 보류";
        if (message) {
          message.textContent = "기존 주문의 상품과 금액을 확인해 주세요. 결제창은 열리지 않았습니다.";
          message.scrollIntoView?.({ block: "nearest" });
        }
        return;
      }
      const receiptState = String(preparedPayment.fulfillmentState || "");
      const receiptLabel = pairScope ? groupPaymentStatusText(receiptState) : "결제 확인 · 처리 상태는 결제 내역에서 확인해 주세요.";
      closePaymentConfirmationModal();
      createPaymentRecord(product, { paymentId: effectivePaymentId, serverPaymentId: preparedPayment.localPaymentId,
        paidAmount: Number(preparedPayment.amount), method: paymentMethodDefinition(preparedPayment.method || methodId).label,
        fulfillmentState: pairScope ? receiptState : "", status: receiptLabel });
      const flow = purchaseFlowState(); flow.open = true; flow.step = 4;
      flow.completionStatus = receiptLabel;
      const ownsClosedScreen = closedOwner();
      await syncMemberPendingPaymentsFromServer(ownsClosedScreen);
      if (!ownsClosedScreen()) return;
      saveSnapshot(); renderAll(); setView("shopView");
      return;
    }
    if (!Number.isSafeInteger(preparedPayment.amount) || preparedPayment.amount !== paymentAmount) throw new Error("product_price_mismatch");
    if ((preparedPayment.method && preparedPayment.method !== methodId)
      || !confirmedGatewayMethod(methodId)) {
      if (pairScope) return readPairOrderOnce(context, ownsScreen);
      if (button) button.disabled = true;
      if (message) message.textContent = "결제수단이 일치하지 않아 결제창을 열지 않았습니다. 결제 내역에서 대기 주문을 확인해 주세요.";
      return;
    }
    if (stopChangedReview()) return;
    // A ticket or a verified receipt can arrive while prepare resolves to an existing order.
    if ((!pairScope && showCompletedPreparedPaymentIfKnown(context)) || stopVerifiedPurchase(context)) return;
    if (message) message.textContent = "결제창을 여는 중입니다.";
    if (!ownsScreen() || context.awaitingGateway) return;
    if (resume && (!pairResumeCurrent(resume, product) || effectivePaymentId !== resume.originalKey
      || preparedPayment.localPaymentId !== resume.localPaymentId)) return readPairOrderOnce(context, ownsScreen);
    if (pairScope) context.pairAttempt.sdkEntered = true;
    context.awaitingGateway = true;
    const response = await sdk.requestPayment(portOnePaymentRequest({
      paymentId: effectivePaymentId,
      productId: product.id,
      orderName: product.title,
      totalAmount: paymentAmount,
      methodId,
    }));

    if (!ownsScreen()) return;
    if (response?.paymentId && response.paymentId !== effectivePaymentId) throw new Error("payment_identity_conflict");
    if (pairScope) {
      // A gateway reply, including a decline, cannot authorize cleanup or completion on its own.
      let checked;
      try {
        checked = await verifyServerPayment(effectivePaymentId, ownsScreen);
      } catch {
        if (!ownsScreen()) return;
      }
      if (!ownsScreen()) return;
      if (!pairReceiptConfirmed(checked, context.pairAttempt)) return readPairOrderOnce(context, ownsScreen);
      return finishPairReceipt(context, context.pairAttempt, checked, ownsScreen);
    }
    if (response?.code) {
      const confirmed = await reconcileRejectedServerPayment(effectivePaymentId, ownsScreen);
      if (!ownsScreen()) return;
      if (confirmed) {
        await syncMemberTicketsFromServer();
        if (ownsScreen() && !showCompletedPreparedPaymentIfKnown(context)) {
          closePaymentConfirmationModal();
          state.pendingPaymentCheckStatus = { tone: "wait", text: "결제 내역에서 회원권 발급 상태를 확인해 주세요." };
          renderAll();
        }
        return;
      }
      await syncMemberTicketsFromServer();
      if (!ownsScreen()) return;
      context.awaitingGateway = false;
      const providerError = { payload: { code: response.code, message: response.message }, message: response.message };
      const detail = paymentServerErrorMessage(providerError);
      const diagnosticCode = reportPaymentProviderError(providerError, "payment_window_response");
      createPaymentRecord(product, {
        paymentId: effectivePaymentId,
        paidAmount: paymentAmount,
        methodId,
        serverPaymentId: preparedPayment?.localPaymentId || "",
        method: `${method.label} 결제 실패`,
        status: detail,
      });
      await syncMemberPendingPaymentsFromServer(ownsScreen);
      if (!ownsScreen()) return;
      state.ticketHistory.unshift({ text: `${product.title} 결제 실패 · 다시 시도 필요`, tone: "alert" });
      const flow = purchaseFlowState();
      flow.paymentErrorCode = diagnosticCode;
      flow.paymentErrorMessage = detail;
      state.pendingPaymentCheckStatus = { tone: "alert", text: detail };
      if (message) message.textContent = `${detail} 선택한 상품·시간·쿠폰은 유지됩니다.`;
      const bankButton = $("#switchPaymentToBankTransferButton");
      if (bankButton) bankButton.hidden = !isPaymentGatewayReady("bank_transfer");
      if (button) {
        button.disabled = false;
        button.textContent = "다시 시도";
      }
      saveSnapshot();
      return;
    } else {
      const paidPaymentId = response?.paymentId || effectivePaymentId;
      const oneDayPurchase = purchaseFlowState().purchasePurpose === "one_day";
      let verifiedPayment = false;
      let verifiedStatus = "서버 검증 대기 · 결제 내역 확인 필요";
      try {
        const verification = await verifyServerPayment(paidPaymentId, ownsScreen);
        if (!ownsScreen()) return;
        if (verification?.ok === true && ["verified", "already_verified"].includes(verification.status)
          && (verification.paymentId === undefined || verification.paymentId === paidPaymentId)) {
          verifiedPayment = true;
          context.fulfillmentState = verification.fulfillmentState === "schedule_review_required" ? verification.fulfillmentState : "";
          verifiedStatus = verification.status === "verified"
            ? oneDayPurchase ? "서버 검증 완료 · 원데이 예약 확인" : "서버 검증 완료 · 이용권 충전 확인 필요"
            : "서버 검증 확인 · 관리자 확인 필요";
        }
      } catch {
        if (!ownsScreen()) return;
      }
      verifiedStatus = groupPaymentStatusText(context.fulfillmentState) || verifiedStatus;
      createPaymentRecord(product, {
        fulfillmentState: context.fulfillmentState || "",
        paymentId: paidPaymentId,
        paidAmount: paymentAmount,
        methodId,
        serverPaymentId: preparedPayment?.localPaymentId || "",
        method: method.label,
        status: verifiedStatus,
      });
      state.ticketHistory.unshift({ text: `${product.title} · ${verifiedStatus}`, tone: "wait" });
      const flow = purchaseFlowState();
      flow.open = true;
      flow.step = 4;
      flow.completionStatus = groupPaymentStatusText(context.fulfillmentState)
        || (!verifiedPayment ? "결제 결과 확인 중 · 다시 결제하기 전에 결제 내역을 확인해 주세요."
          : oneDayPurchase ? "결제 확인 · 원데이 예약 상태를 확인해 주세요." : "결제가 확인되었습니다");
    }
  } catch (error) {
    if (!ownsScreen()) return;
    if (!context.awaitingGateway && stopChangedReview()) return;
    if (pairScope) {
      const code = String(error?.payload?.code || error?.code || error?.message || "");
      const refusedBeforeOrder = !preparedPayment && !context.awaitingGateway &&
        ["existing_ticket_requires_explicit_renewal", "membership_enrollment_required",
          "group_enrollment_required", "group_partner_required", "login_required"].includes(code);
      if (context.pairAttempt.recoveryUsed || !refusedBeforeOrder) return readPairOrderOnce(context, ownsScreen);
      if (unresolvedPairOrders.get(pairScope) === context.pairAttempt) unresolvedPairOrders.delete(pairScope);
    }
    if (error?.code === "request_context_changed") return;
    if (context.awaitingGateway) {
      const detail = "결제 결과를 확인 중입니다. 결제 내역 확인 전에는 다시 결제하지 마세요.";
      state.pendingPaymentCheckStatus = { tone: "wait", text: detail };
      if (message) message.textContent = detail;
      if (button) button.disabled = true;
      const other = $("#switchPaymentToBankTransferButton");
      if (other) other.hidden = true;
      reportPaymentProviderError({ code: "payment_response_unconfirmed" }, "payment_window_response");
      await Promise.allSettled([syncMemberTicketsFromServer(),syncMemberPendingPaymentsFromServer(ownsScreen)]);
      showCompletedPreparedPaymentIfKnown(context);
      return;
    }
    if (paymentServerErrorCode(error) === "existing_ticket_requires_explicit_renewal") {
      closePaymentConfirmationModal();
      const flow = purchaseFlowState();
      flow.open = true;
      flow.paymentErrorCode = "existing_ticket_requires_explicit_renewal";
      flow.paymentErrorMessage = paymentServerErrorMessage(error);
      renderMembershipPurchaseFlow();
      return;
    }
    if (preparedPayment?.localPaymentId) {
      await reconcileRejectedServerPayment(context.paymentId || requestedPaymentId, ownsScreen).catch(() => undefined);
      if (!ownsScreen()) return;
      await syncMemberDiscountCouponsFromServer().catch(() => false);
      if (!ownsScreen()) return;
    }
    const serverCode = paymentServerErrorCode(error);
    if (["membership_enrollment_required", "group_enrollment_required", "group_partner_required"].includes(serverCode)) {
      closePaymentConfirmationModal();
      const ownsClosedScreen = closedOwner();
      await syncMemberEnrollmentFromServer();
      if (!ownsClosedScreen()) return;
      openMemberEnrollmentModal(product.id, "2대1 동반 회원 정보를 포함해 수강 가입서를 확인해 주세요.");
      return;
    }
    if (serverCode === "login_required") {
      closePaymentConfirmationModal();
      markTicketSyncLoginNeeded();
      state.pendingPaymentCheckStatus = { tone: "alert", text: "서버 로그인 후 결제할 수 있습니다. 간편 로그인으로 다시 접속해 주세요." };
      state.ticketHistory.unshift({ text: `${product.title} 결제 전 서버 로그인 필요`, tone: "alert" });
      renderAll();
      setView("shopView");
      return;
    }
    await applyPaymentPreparationFailure(error);
    if (!ownsScreen()) return;
    const detail = paymentServerErrorMessage(error);
    const diagnosticCode = reportPaymentProviderError(error, "payment_window_open");
    createPaymentRecord(product, {
      paymentId: context.paymentId || requestedPaymentId,
      serverPaymentId: preparedPayment?.localPaymentId || "",
      method: "결제창 오류",
      status: `결제창을 열지 못했습니다. ${detail}`,
    });
    await syncMemberPendingPaymentsFromServer(ownsScreen);
    if (!ownsScreen()) return;
    state.pendingPaymentCheckStatus = { tone: "alert", text: `결제창을 열지 못했습니다. ${detail}` };
    state.ticketHistory.unshift({ text: `${product.title} 결제창 오류 · ${detail}`, tone: "alert" });
    purchaseFlowState().paymentErrorCode = diagnosticCode;
    purchaseFlowState().paymentErrorMessage = detail;
    const bankButton = $("#switchPaymentToBankTransferButton");
    if (bankButton) bankButton.hidden = !isPaymentGatewayReady("bank_transfer");
    context.preparedPayment = null;
    context.paymentId = createProviderPaymentId(product.id);
    if (message) message.textContent = `${detail} 선택 내용은 유지됩니다. 다시 시도해 주세요.`;
    if (button) {
      button.disabled = false;
      button.textContent = "다시 시도";
    }
    return;
  }

  closePaymentConfirmationModal();
  const ownsClosedScreen = closedOwner();
  await Promise.allSettled([
    syncMemberTicketsFromServer(),
    syncMemberLessonsFromServer(null, { force: true }),
    syncMemberPendingPurchaseSchedulesFromServer(),
    syncMemberPendingPaymentsFromServer(ownsClosedScreen),
    syncMemberDiscountCouponsFromServer(),
  ]);
  if (!ownsClosedScreen()) return;
  renderAll();
  setView("shopView");
}
