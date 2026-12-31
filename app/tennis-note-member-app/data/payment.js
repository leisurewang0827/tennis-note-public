// 결제 준비·검증과 결제 관련 서버 조회 함수들.
//
// 서버(Supabase)에 붙는다. 권한은 여기가 아니라 RLS 정책이 책임진다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function groupModeAvailable791(account, mode) {
  const members = account?.members, me = state.member?.profileId;
  if (!["representative","separate"].includes(mode) || !me || !account?.id ||
      account.status !== "active" || account.profileId !== me || account.demoOnly ||
      account.branchId !== (state.member?.branchId || currentLiveTicket()?.branchId) ||
      !Array.isArray(members) || members.length !== 2 || members[0]?.userId === members[1]?.userId ||
      !members.every(m => m?.userId && m.canPay === true) ||
      !members.some(m => m.userId === me && m.appStatus === "linked")) return false;
  return mode === "representative" || members.every(m => m.appStatus === "linked");
}

async function setMemberGroupPaymentMode(mode) { if (mode !== "separate") return;
  const account = state.groupAccount;
  if (!account || preparedPaymentContext || membershipPurchasePaymentInFlight) return;
  const linkedMembers = account.members.filter((member) => member.appStatus === "linked");
  if (mode !== "representative" && linkedMembers.length < 2) return;
  let nextPayer = linkedMembers.find((member) => member.userId === (mode === "representative" ? state.member?.profileId : account.nextPayerUserId)) || linkedMembers[0];
  if (mode === "alternate") {
    const currentIndex = linkedMembers.findIndex((member) => member.userId === account.nextPayerUserId);
    nextPayer = linkedMembers[(currentIndex + 1) % linkedMembers.length] || nextPayer;
  }
  const client = window.TennisNoteDataClient;
  if (!account.demoOnly && client?.rpc) {
    try {
      await client.rpc("tn_set_group_payment_mode", {
        target_group_account_id: account.id,
        target_payment_mode: mode,
        target_next_payer_user_id: mode === "separate" ? null : nextPayer?.userId || null,
      });
    } catch (error) {
      const flow = purchaseFlowState();
      flow.paymentErrorMessage = paymentServerErrorMessage(error);
      state.ticketHistory.unshift({ text: "2대1 결제방식 변경 실패 · 진행 중인 결제 확인 필요", tone: "alert" });
      renderMembershipPurchaseFlow();
      renderGroupAccountPanel();
      return;
    }
  }
  account.paymentMode = mode;
  account.nextPayer = nextPayer?.name || account.nextPayer;
  account.nextPayerUserId = nextPayer?.userId || account.nextPayerUserId;
  state.ticketHistory.unshift({ text: `2대1 결제방식 변경 · ${memberGroupPaymentModeLabel(mode)}`, tone: "done" });
  saveSnapshot();
  renderGroupAccountPanel();
  const product = purchaseFlowProduct();
  if (Number(product?.groupSize) === 2) {
    try { await refreshMemberGroupCheckoutQuote(product); }
    catch (error) { purchaseFlowState().paymentErrorMessage = paymentServerErrorMessage(error); }
    renderMembershipPurchaseFlow();
  }
}

// Pending options and discounts belong to the member and branch that started the read.
let purchaseOptionsRead = 0;
let purchaseWalletRead = 0;

function purchaseReadOwner(client) {
  const scope = () => {
    const session = client.getSession?.();
    if (!session?.access_token) return "";
    return JSON.stringify([client.sessionSubject?.(session) || session.user?.id, state.dataMode,
      state.member?.authUserId, state.member?.profileId, state.liveProfileId,
      state.member?.branchId || (state.member && currentLiveTicket()?.branchId) || "",
      document.getElementById("branchLinkSelection")?.value || ""]);
  };
  const original = scope();
  return () => Boolean(original && window.TennisNoteDataClient === client && original === scope());
}

async function syncMemberPaymentOptionsFromServer(targetBranchId = "") {
  const client = window.TennisNoteDataClient;
  if (!client?.invokeFunction || !client.getSession?.()?.access_token) return false;
  const request = ++purchaseOptionsRead;
  const ownsRead = purchaseReadOwner(client);
  const branchId = targetBranchId || currentLiveTicket()?.branchId || upcomingLiveTickets()[0]?.branchId || null;
  try {
    const options = await client.invokeFunction("portone-payment/options", { body: { branchId } });
    if (request !== purchaseOptionsRead || !ownsRead()) return false;
    state.livePaymentOptions = {
      allowedMethods: paymentMethodIdList(options?.allowedMethods || ["tosspay"]),
      bankTransferEnabled: options?.bankTransferEnabled === true,
      paymentMethods: Array.isArray(options?.paymentMethods) ? options.paymentMethods : [],
      settingsVersion: Math.max(0, Number(options?.settingsVersion) || 0),
      settingsAppliedAt: String(options?.settingsAppliedAt || ""),
      methodAvailability: Array.isArray(options?.methodAvailability) ? options.methodAvailability : [],
      features: { threeMonth: true, oneDay: true, coupons: true, ...(options?.features || {}) },
      productFamilyLabels: normalizeMembershipProductFamilyLabels(options?.productFamilyLabels),
    };
    normalizeSelectedPaymentMethod();
    return true;
  } catch {
    if (request !== purchaseOptionsRead || !ownsRead()) return false;
    state.livePaymentOptions = { allowedMethods: ["tosspay"], bankTransferEnabled: false, paymentMethods: [], settingsVersion: 0, settingsAppliedAt: "", methodAvailability: [], features: { threeMonth: true, oneDay: true, coupons: true }, productFamilyLabels: {} };
    normalizeSelectedPaymentMethod();
    return false;
  }
}

async function syncMemberDiscountCouponsFromServer() {
  const client = window.TennisNoteDataClient;
  if (!client?.invokeFunction || !client.getSession?.()?.access_token) return false;
  const request = ++purchaseWalletRead;
  const ownsRead = purchaseReadOwner(client);
  const branchId = currentLiveTicket()?.branchId || upcomingLiveTickets()[0]?.branchId || state.liveMembershipProducts?.[0]?.branchId || null;
  try {
    const response = await client.invokeFunction("portone-payment/coupon-wallet", { body: { branchId } });
    if (request !== purchaseWalletRead || !ownsRead()) return false;
    state.discountCoupons = Array.isArray(response?.coupons) ? response.coupons : [];
    renderDiscountCouponWallet();
    return true;
  } catch {
    if (request !== purchaseWalletRead || !ownsRead()) return false;
    state.discountCoupons = [];
    renderDiscountCouponWallet();
    return false;
  }
}

let purchaseQuoteRead = 0;
async function syncMembershipPricingQuotesFromServer(products = state.liveMembershipProducts) {
  const client = window.TennisNoteDataClient;
  const request = ++purchaseQuoteRead;
  if (!client?.invokeFunction || !client.getSession?.()?.access_token) {
    state.membershipPricingQuotes = {};
    return false;
  }
  const member = state.member;
  const ownsQuotes = purchaseReadOwner(client);
  const targets = (products || []).filter((product) => (
    isOneDayMembershipProduct(product) && product.firstLessonOfferEnabled === true
  ));
  const entries = await Promise.all(targets.map(async (product) => {
    try {
      const quote = await client.invokeFunction("portone-payment/quote", {
        body: {
          branchId: product.branchId || null,
          productId: product.id,
          productKey: product.productCode || product.id,
        },
      });
      return [String(product.id), quote?.ok ? quote : null];
    } catch {
      return [String(product.id), null];
    }
  }));
  if (request !== purchaseQuoteRead || member !== state.member || !ownsQuotes()) return false;
  // Keep the reviewed price book until the existing mandatory group quote is refreshed at checkout.
  const retained = (products || []).flatMap(product => {
    const q = membershipPricingQuote(product);
    return q?.groupCollectionContractVersion === 1 && q.groupAccountId === state.groupAccount?.id
      && q.mode === state.groupAccount?.paymentMode && pairCheckoutAllowed(state.groupAccount,product)
      ? [[String(product.id),q]] : [];
  });
  state.membershipPricingQuotes = Object.fromEntries([...retained, ...entries.filter(([, quote]) => quote)]);
  return true;
}

async function prepareServerPayment(product, paymentId, methodId = state.selectedPaymentMethod) {
  const client = window.TennisNoteDataClient;
  if (!client?.invokeFunction || !client.getSession?.()?.access_token) {
    throw new Error("login_required");
  }
  if (!pairRenewalGroupReady(product)) throw new Error("group_account_not_available");
  const paymentAmount = purchasePaymentAmount(product, methodId);
  if (methodId !== state.selectedPaymentMethod || !confirmedGatewayMethod(methodId)
      || !Number.isSafeInteger(paymentAmount) || paymentAmount <= 0) throw new Error("payment_channel_not_ready");
  const enforcedMethodId = paymentMethodIdForRequest(methodId);
  if (!isPaymentGatewayReady(enforcedMethodId)) throw new Error("payment_channel_not_ready");
  const purchaseFlow = purchaseFlowState();
  const flexibleCoupon = purchaseFlow.productId === product.id && purchaseUsesFlexibleCouponSchedule(product, purchaseFlow);
  const keepsExistingRenewalSchedule = purchaseFlow.productId === product.id
    && purchaseFlow.purchasePurpose === "renew_same"
    && purchaseFlow.scheduleMode === "keep";
  return client.invokeFunction("portone-payment/prepare", {
    body: {
      paymentId,
      branchId: product.branchId || null,
      productKey: product.id,
      productTitle: product.title,
      amount: paymentAmount,
      originalAmount: product.cardAmount || product.listAmount || paymentAmount,
      cashPrice: product.cashAmount || product.settlementBase || paymentAmount,
      settlementBaseAmount: product.settlementBase || product.cashAmount || paymentAmount,
      finalAmount: paymentAmount,
      priceType: enforcedMethodId === "bank_transfer" ? "cash" : "card",
      totalSessions: product.tickets || 1,
      lessonMinutes: Number(product.lessonMinutes) || (product.title.includes("30") || product.detail.includes("30") ? 30 : 20),
      machineMinutes: Number(product.lessonMinutes) || (product.title.includes("30") || product.detail.includes("30") ? 30 : 20),
      productKind: product.productKind === "pass" || product.mode === "coupon" || product.mode === "pass" ? "coupon" : product.mode === "add" ? "add" : product.mode === "renewal" ? "renewal" : "regular",
      groupSize: Number(product.groupSize) || (product.title.includes("2대1") || product.detail.includes("2대1") || product.detail.includes("2:1") ? 2 : 1),
      validityDays: Number(product.validityDays) || 35,
      graceDays: Number(product.graceDays) || 0,
      method: enforcedMethodId,
      ...(Number(product.groupSize) === 2 ? { groupReceiptResponseVersion: 1 } : {}),
      groupAccountId: Number(product.groupSize) === 2 ? state.groupAccount?.id || null : null,
      coachRoleId: purchaseFlow.productId === product.id ? purchaseFlow.coachRoleId || null : null,
      preferredDate: purchaseFlow.productId === product.id && !flexibleCoupon && !keepsExistingRenewalSchedule ? purchaseFlow.preferredDate || null : null,
      preferredDay: purchaseFlow.productId === product.id && !flexibleCoupon && !keepsExistingRenewalSchedule ? purchaseFlow.preferredDay || null : null,
      preferredTime: purchaseFlow.productId === product.id && !flexibleCoupon && !keepsExistingRenewalSchedule ? purchaseFlow.preferredTime || null : null,
      preferredSchedules: purchaseFlow.productId === product.id && !flexibleCoupon && !keepsExistingRenewalSchedule
        ? purchaseSelectedSchedules(product).map((schedule) => ({
          lessonDate: schedule.lessonDate,
          day: schedule.day,
          startTime: schedule.startTime,
          durationMinutes: schedule.durationMinutes,
          coachRoleId: schedule.coachRoleId,
        }))
        : [],
      scheduleMode: purchaseFlow.productId === product.id ? flexibleCoupon ? "flex" : purchaseFlow.scheduleMode || "change" : "change",
      renewalSourceTicketId: purchaseFlow.productId === product.id && purchaseFlow.purchasePurpose === "renew_same"
        ? purchaseFlow.renewalTicketId || null
        : null,
      purchasePurpose: purchaseFlow.productId === product.id ? purchaseFlow.purchasePurpose || "new_purchase" : "new_purchase",
      discountIssueId: purchaseFlow.productId === product.id ? purchaseFlow.discountIssueId || null : null,
    },
  });
}

// Pin the initiating identity and purchase surface without retaining access or refresh tokens.
function memberPaymentOwner(product = null) {
  const client = window.TennisNoteDataClient;
  const session = client?.getSession?.();
  const subject = client?.sessionSubject?.(session) || session?.user?.id;
  const profile = state.member?.profileId;
  const flow = product ? purchaseFlowState() : state.purchaseFlow;
  const view = document.body.dataset.activeMemberView;
  const selected = flow?.productId;
  const open = flow?.open;
  const step = flow?.step;
  const branch = () => state.member?.branchId || (state.member && currentLiveTicket()?.branchId) || "";
  const memberBranch = branch();
  const branchChoice = () => document.getElementById("branchLinkSelection")?.value || "";
  const selection = branchChoice();
  const productId = product?.id;
  const productBranch = product?.branchId;
  if (!session?.access_token || !subject || !profile || state.dataMode !== "live"
    || (product && (!productId || !productBranch || !view))) return null;
  return () => {
    const current = client.getSession?.();
    if (window.TennisNoteDataClient !== client || state.dataMode !== "live" || !current?.access_token
      || (client.sessionSubject?.(current) || current.user?.id) !== subject
      || state.member?.authUserId !== subject || state.member?.profileId !== profile
      || state.liveProfileId !== profile || branch() !== memberBranch || branchChoice() !== selection) return false;
    if (document.body.dataset.activeMemberView !== view) return false;
    if (!product) return true;
    return state.purchaseFlow === flow
      && flow?.productId === selected && flow?.open === open && flow?.step === step
      && product.id === productId && product.branchId === productBranch
      && membershipProducts().some(item => item.id === productId && item.branchId === productBranch);
  };
}

async function verifyServerPayment(paymentId, isCurrent = null) {
  const client = window.TennisNoteDataClient;
  if (!client?.invokeFunction || !client.getSession?.()?.access_token) {
    throw new Error("login_required");
  }
  if (isCurrent && !isCurrent()) throw new Error("payment_owner_changed");
  return client.invokeFunction("portone-payment/verify", {
    ...(isCurrent ? { requireCurrentSession: true, retryAuth: false } : {}),
    body: { paymentId },
  });
}

async function reconcileRejectedServerPayment(paymentId, isCurrent = null) {
  if (!paymentId || (isCurrent && !isCurrent())) return;
  const client = window.TennisNoteDataClient;
  try {
    const checked = await verifyServerPayment(paymentId, isCurrent);
    if (isCurrent && !isCurrent()) return;
    if (checked?.ok && ["verified", "already_verified"].includes(checked.status)) return checked;
  } catch (error) {
    if (isCurrent && (error?.code === "request_context_changed" || !isCurrent())) throw error;
    // Terminal provider states are persisted before the server returns a verification error.
  }
  if (isCurrent && !isCurrent()) return;
  try {
    await client?.invokeFunction?.("portone-payment/cancel-pending", {
      ...(isCurrent ? { requireCurrentSession: true, retryAuth: false } : {}),
      body: { paymentId, reason: "결제창 미완료 자동 정리" },
    });
  } catch {
    // Paid or concurrently verified orders are intentionally not cancelled by this endpoint.
  }
}

async function syncMemberPendingPurchaseSchedulesFromServer() {
  const client = window.TennisNoteDataClient;
  if (!client?.readiness?.().ready || !client.rpc || !state.member?.profileId) {
    state.pendingPurchaseSchedules = [];
    return false;
  }
  try {
    const result = await client.rpc("tn_member_pending_purchase_schedules", {});
    const rows = Array.isArray(result) ? result : Array.isArray(result?.schedules) ? result.schedules : [];
    state.pendingPurchaseSchedules = rows.map((row) => ({
      id: String(row.id || ""),
      paymentId: String(row.paymentId || row.payment_id || ""),
      providerPaymentId: String(row.providerPaymentId || row.provider_payment_id || ""),
      paymentStatus: String(row.paymentStatus || row.payment_status || "ready"),
      paymentMethod: String(row.paymentMethod || row.payment_method || ""),
      lessonDate: String(row.lessonDate || row.lesson_date || ""),
      startTime: String(row.startTime || row.start_time || "").slice(0, 5),
      durationMinutes: Number(row.durationMinutes || row.duration_minutes) || 20,
      coachName: String(row.coachName || row.coach_name || "담당 코치"),
      productName: String(row.productName || row.product_name || "회원권"),
      expiresAt: String(row.expiresAt || row.expires_at || ""),
      active: row.active !== false,
    }));
    return true;
  } catch {
    return false;
  }
}

async function syncMemberPendingPaymentsFromServer(isCurrent = memberPaymentOwner()) {
  if (!isCurrent?.()) return false;
  const client = window.TennisNoteDataClient;
  if (!client?.invokeFunction || !client.getSession?.()?.access_token || !state.member?.profileId) return false;
  try {
    const result = await client.invokeFunction("portone-payment/member-pending", {
      body: {}, requireCurrentSession: true, retryAuth: false,
    });
    if (!isCurrent()) return false;
    const rows = Array.isArray(result?.payments) ? result.payments : [];
    const reported793 = await memberReports793(rows,isCurrent);
    if (!isCurrent() || (typeof stillMine === "function" && !stillMine())) return false;
    const serverRequests = rows
      .filter((row) => row?.paymentId)
      .map((row) => {
        const methodId = String(row.method || "").toLowerCase();
        const methodLabel = paymentMethodDefinitions.find((method) => method.id === methodId)?.label
          || (methodId === "bank_transfer" ? "계좌이체" : "결제");
        const status = String(row.status || "ready").toLowerCase();
        const bankState = String(row.bankTransferState || "").toLowerCase();
        const dueAtMillis = Date.parse(String(row.depositDueAt || ""));
        const expired = methodId === "bank_transfer" && Number.isFinite(dueAtMillis) && Date.now() > dueAtMillis;
        return {
          paymentId: String(row.paymentId || ""),
          serverPaymentId: String(row.localPaymentId || ""),
          canReport793: methodId === "bank_transfer" && status === "ready" && bankState === "awaiting_deposit" && dueAtMillis > Date.now(),
          reported793: reported793.has(row.localPaymentId),
          productId: String(row.productId || ""),
          productTitle: String(row.productTitle || "회원권"),
          amountLabel: Number(row.amount || 0) > 0 ? `${Number(row.amount).toLocaleString("ko-KR")}원` : "금액 확인",
          coach: "담당 코치 확인",
          method: methodLabel,
          status: groupPaymentStatusText(row.fulfillmentState) || (bankState === "confirmation_failed"
            ? "입금 확인 · 회원권 처리 확인 필요"
            : bankState === "confirming"
              ? "입금·회원권 처리 중"
              : status === "verified"
                ? "결제 확인 · 회원권 처리 확인 필요"
            : expired
              ? "입금기한 지남 · 입금했다면 관리자 문의"
              : status === "failed" ? "결제 실패 · 취소 후 다시 시도"
                : methodId === "bank_transfer" ? "입금 확인 대기 · 취소 가능" : "결제 대기 · 취소 가능"),
          serverStatus: status,
          fulfillmentState: String(row.fulfillmentState || ""),
          serverSynced: true,
          cancellable: ["ready", "failed"].includes(status) && !["confirming", "confirmed", "confirmation_failed"].includes(bankState),
          createdAt: String(row.createdAt || ""),
          depositDueAt: String(row.depositDueAt || ""),
        };
      });
    const pendingIds = new Set(serverRequests.map((request) => request.paymentId));
    const localRequests = (state.paymentRequests || []).filter((request) => (
      request.serverSynced !== true && !pendingIds.has(String(request.paymentId || ""))
    ));
    const shared = loadSharedData();
    const sharedLocalRequests = (shared.paymentRequests || []).filter((request) => (
      request.serverSynced !== true && !pendingIds.has(String(request.paymentId || ""))
    ));
    if (!isCurrent()) return false;
    state.paymentRequests = [...serverRequests, ...localRequests];
    shared.paymentRequests = [...serverRequests, ...sharedLocalRequests];
    saveSharedData(shared);
    return true;
  } catch {
    return false;
  }
}

async function loadMemberPaymentReceipt(button) {
  const client = window.TennisNoteDataClient;
  const token = client?.getSession?.()?.access_token;
  const status = button.nextElementSibling;
  if (!status || button.disabled) return;
  if (!token) {
    status.textContent = "로그인 후 다시 확인해 주세요.";
    return;
  }
  const hadButtonFocus = button === document.activeElement;
  button.disabled = true;
  status.textContent = "영수증을 확인하고 있습니다.";
  try {
    const result = await client.invokeFunction("portone-payment/member-receipt", {
      body: { paymentId: button.dataset.memberReceipt },
    });
    if (!button.isConnected) return;
    if (client.getSession?.()?.access_token !== token) {
      status.textContent = "로그인 상태가 바뀌었습니다. 다시 확인해 주세요.";
      return;
    }
    if (!result?.receiptUrl) {
      status.textContent = "온라인 영수증이 제공되지 않는 결제입니다.";
      return;
    }
    const url = new URL(result.receiptUrl);
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("invalid_receipt_url");
    const link = document.createElement("a");
    link.href = url.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "영수증 열기";
    status.replaceChildren(link);
    if (hadButtonFocus && (document.activeElement === button || document.activeElement === document.body)) {
      link.focus();
    }
    button.hidden = true;
  } catch {
    if (button.isConnected) status.textContent = "영수증을 불러오지 못했습니다. 다시 확인해 주세요.";
  } finally {
    button.disabled = false;
  }
}

async function cancelPendingPurchasePayment(paymentId = "", productTitle = "회원권") {
  if (!paymentId || pendingPaymentCancelInFlight.has(paymentId)) return;
  if (!window.confirm(`${productTitle} 결제 대기를 취소할까요?\n실제 결제가 완료된 건은 취소되지 않으며, 보관 중인 시간은 다시 예약 가능 상태로 돌아갑니다.`)) return;
  const client = window.TennisNoteDataClient;
  if (!client?.invokeFunction || !client.getSession?.()?.access_token) {
    showToast("로그인 상태를 확인한 뒤 다시 시도해 주세요.");
    return;
  }
  pendingPaymentCancelInFlight.add(paymentId);
  renderProducts();
  try {
    const result = await client.invokeFunction("portone-payment/cancel-pending", {
      body: { paymentId, reason: "회원 결제 대기 취소" },
    });
    if (!result?.ok) throw Object.assign(new Error(result?.code || "pending_payment_cancel_failed"), { payload: result });
    state.pendingPaymentCheckStatus = { tone: "done", text: "결제 대기와 선택 시간 보관을 취소했습니다. 같은 상품은 다시 결제할 수 있습니다." };
    state.paymentRequests = (state.paymentRequests || []).filter((request) => String(request.paymentId || "") !== String(paymentId));
    const shared = loadSharedData();
    shared.paymentRequests = (shared.paymentRequests || []).filter((request) => String(request.paymentId || "") !== String(paymentId));
    saveSharedData(shared);
    await Promise.allSettled([
      syncMemberPendingPurchaseSchedulesFromServer(),
      syncMemberPendingPaymentsFromServer(),
      syncMemberDiscountCouponsFromServer(),
      refreshPurchaseScheduleAvailability(),
    ]);
    renderAll();
    showToast("결제 대기를 취소했습니다.");
  } catch (error) {
    state.pendingPaymentCheckStatus = { tone: "alert", text: paymentServerErrorMessage(error) };
    renderAll();
  } finally {
    pendingPaymentCancelInFlight.delete(paymentId);
  }
}


const latestPairQuoteRequests = new Map();

function pairCheckoutAllowed(group, product) {
  const profile = state.member?.profileId;
  const members = group?.members;
  if (!profile || !product.branchId || !group?.id || group.demoOnly || group.status !== "active"
      || group.branchId !== product.branchId || group.profileId !== profile
      || !Array.isArray(members) || members.length !== 2
      || !members.every(member => member?.userId) || members[0].userId === members[1].userId
      || !members.some(member => member.userId === profile && member.canPay === true)) return false;
  if (group.paymentMode === "representative") return members.every(member => member.canPay === true);
  return group.paymentMode === "separate";
}

async function refreshMemberGroupCheckoutQuote(product, options = {}) {
  if (Number(product.groupSize) !== 2 || isOneDayMembershipProduct(product)) return null;
  const client = window.TennisNoteDataClient;
  if (!hasLiveMemberSession() || !client?.invokeFunction) throw new Error("login_required");
  const ownsGroupRead = memberGroupActor();
  if (!ownsGroupRead || !pairRenewalGroupReady(product)) throw new Error("group_account_not_available");
  if (!state.groupAccount?.id) {
    if (!options.setup) throw new Error("group_enrollment_required");
    const setup = await client.invokeFunction("portone-payment/group-setup", { body: {
      branchId: product.branchId || null, productId: product.id, productKey: product.productCode || product.id,
    } });
    if (!ownsGroupRead() || !setup?.groupAccountId) throw new Error("group_account_not_available");
    await syncMemberGroupAccountFromServer(null, null, ownsGroupRead, setup.groupAccountId);
    if (!setup?.groupAccountId || state.groupAccount?.id !== setup.groupAccountId) throw new Error("group_account_not_available");
  }
  if (!pairCheckoutAllowed(state.groupAccount, product)) throw new Error("group_account_not_available");
  const quotedGroup = state.groupAccount;
  const reviewedTicket = purchaseFlowState().renewalTicketId;
  const key = String(product.id);
  const request = {};
  latestPairQuoteRequests.set(key, request);
  try {
    const quote = await client.invokeFunction("portone-payment/quote", { body: {
      branchId: product.branchId || null, productId: product.id, productKey: product.productCode || product.id,
      groupAccountId: state.groupAccount.id,
    } });
    if (latestPairQuoteRequests.get(key) !== request || !pairCheckoutAllowed(quotedGroup, product)
        || !ownsGroupRead() || state.groupAccount !== quotedGroup || reviewedTicket !== purchaseFlowState().renewalTicketId
        || !pairRenewalGroupReady(product)) throw new Error("group_account_not_available");
    if (!quote?.ok || quote.groupCollectionContractVersion !== 1 || quote.groupAccountId !== state.groupAccount.id
        || quote.mode !== quotedGroup.paymentMode) throw new Error("group_collection_quote_failed");
    state.membershipPricingQuotes = { ...state.membershipPricingQuotes, [String(product.id)]: quote };
    return quote;
  } finally {
    if (latestPairQuoteRequests.get(key) === request) latestPairQuoteRequests.delete(key);
  }
}
