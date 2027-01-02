// 결제 수단·상태·오류 문구를 정하는 함수들.
//
// 화면(DOM)을 직접 만지지 않고 서버도 부르지 않는다. 값을 받아 판정해 돌려준다.
// 일부는 app.js 에 남은 읽기 도우미를 부른다. 그 이름은 호출 시점에 해석되므로
// 동작에는 문제가 없다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function paymentRequestDisplay(request = {}) {
  const paymentState = String(request.serverStatus || request.status || "").trim().toLowerCase();
  if (paymentState === "cancelled" || paymentState === "refunded") {
    const label = paymentState === "refunded" ? "환불 완료" : "결제 취소";
    return { period: label, status: label, note: "", tone: "wait" };
  }
  const safeStatus = safePaymentHistoryStatus(request.status);
  const groupStatus = groupPaymentStatusText(request.fulfillmentState);
  if (groupStatus) return { period: "결제 완료", status: groupStatus, note: "결제 금액은 확인되었습니다. 다시 결제하지 마세요.", tone: request.fulfillmentState === "fulfilled" ? "done" : "wait" };
  const text = `${request.method || ""} ${safeStatus}`;
  const oneDayPurchase = request.purchasePurpose === "one_day";
  if (text.includes("설정")) {
    return {
      period: "결제창 연결 전 요청",
      status: "설정 필요",
      note: "관리자 결제 설정 후 실제 결제창을 다시 연결합니다.",
      tone: "alert",
    };
  }
  if (text.includes("실패") || text.includes("오류")) {
    return {
      period: "결제 재확인 필요",
      status: "확인 필요",
      note: safeStatus || "결제가 끝나지 않아 관리자 확인이 필요합니다.",
      tone: "alert",
    };
  }
  if (text.includes("결제 완료") && text.includes("서버 검증")) {
    return {
      period: oneDayPurchase ? "결제 완료 · 원데이 예약 확인 중" : "결제 완료 · 회원권 발급 확인 중",
      status: oneDayPurchase ? "예약 확인 중" : "발급 확인 중",
      note: oneDayPurchase ? "원데이 예약 상태를 확인하고 있어요. 다시 결제하지 마세요." : "회원권 상태를 확인하고 있어요. 다시 결제하지 마세요.",
      tone: "wait",
    };
  }
  if (text.includes("서버 검증") || text.includes("PortOne 결제창")) {
    return {
      period: "결제 결과 확인 중",
      status: "확인 대기",
      note: "결제 내역이 확인되면 상태가 갱신됩니다.",
      tone: "wait",
    };
  }
  if (text.includes("상담")) {
    return {
      period: "상담 후 이용권 확정",
      status: "상담 대기",
      note: safeStatus || "관리자가 시간과 코치를 확인합니다.",
      tone: "wait",
    };
  }
  return {
    period: oneDayPurchase ? "관리자 확인 후 원데이 예약 확정" : "관리자 확인 후 이용권 시작",
    status: "확인 대기",
    note: safeStatus || (oneDayPurchase ? "결제 확인 후 원데이 예약이 확정됩니다." : "결제 확인 후 이용권이 충전됩니다."),
    tone: "wait",
  };
}

function preloadPortOneSdk() {
  if (!isPaymentGatewayReady(normalizeSelectedPaymentMethod())) return;
  loadPortOneSdk().catch(() => {});
}

function paymentMethodIdList(value) {
  const values = Array.isArray(value) ? value : String(value || "").split(",");
  return [...new Set(values
    .map((item) => String(item || "").trim().toLowerCase())
    .filter((item) => paymentMethodDefinitions.some((method) => method.id === item)))];
}

function discountCouponStatus(coupon = {}) {
  const status = String(coupon.status || "issued").toLowerCase();
  if (status === "issued") return { label: "사용 가능", tone: "done" };
  if (status === "reserved") return { label: "결제 진행 중", tone: "wait" };
  if (status === "used") return { label: "사용 완료", tone: "muted" };
  if (status === "expired") return { label: "기간 만료", tone: "muted" };
  return { label: "사용 불가", tone: "muted" };
}

function discountCouponValueLabel(coupon = {}) {
  return coupon.discountType === "amount"
    ? `${Number(coupon.discountValue || 0).toLocaleString("ko-KR")}원 할인`
    : `${Number(coupon.discountValue || 0)}% 할인`;
}

function allowedPaymentMethodIds(config = paymentGatewayConfig()) {
  if (config.enabled === false) return [];
  if (config.mode !== "multi") {
    return config.bankTransfer?.enabled ? [...defaultAllowedPaymentMethods, "bank_transfer"] : [...defaultAllowedPaymentMethods];
  }
  const configured = paymentMethodIdList(config.allowedMethods);
  return configured.length ? configured : [...defaultAllowedPaymentMethods];
}

function isPaymentMethodAllowed(methodId, config = paymentGatewayConfig()) {
  return allowedPaymentMethodIds(config).includes(String(methodId || "").toLowerCase());
}

function paymentMethodIdForRequest(methodId = state.selectedPaymentMethod, config = paymentGatewayConfig()) {
  if (config.mode !== "multi") {
    return methodId === "bank_transfer" && config.bankTransfer?.enabled ? "bank_transfer" : "tosspay";
  }
  const allowedMethods = allowedPaymentMethodIds(config);
  return allowedMethods.includes(methodId) ? methodId : allowedMethods[0] || "tosspay";
}

function isPaymentGatewayReady(methodId = state.selectedPaymentMethod, config = paymentGatewayConfig()) {
  if (!isPaymentMethodAllowed(methodId, config)) return false;
  if (methodId === "bank_transfer") return config.bankTransfer?.enabled === true;
  const channelReady = Boolean(config.storeId && config.channels?.[methodId]);
  if (methodId !== "naverpay") return channelReady;
  return channelReady && Boolean(config.naverPayCategoryType && config.naverPayCategoryId);
}

function createProviderPaymentId(productId = "") {
  const timestamp = Date.now().toString(36);
  const productToken = String(productId || "product").replace(/[^a-zA-Z0-9]/g, "").slice(0, 12) || "product";
  const randomToken = String(globalThis.crypto?.randomUUID?.() || `${Date.now()}${Math.random().toString(36).slice(2)}`)
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 12);
  return `tn_${timestamp}_${productToken}_${randomToken}`.slice(0, 50);
}

function additionalCoachPreparationNotice(error, product) {
  if (error?.status !== 409 || error.code !== "add_coach_requires_different_coach"
      || error.payload?.ok !== false || error.payload.code !== error.code
      || state.dataMode !== "live" || Number(product?.groupSize) !== 1) return "";
  const flow = purchaseFlowState();
  if (flow.purchasePurpose !== "add_coach" || !product.id || flow.productId !== product.id || !flow.coachRoleId) return "";
  return "이미 선택한 코치의 회원권이 있어 추가 구매가 중단됐습니다. 연장은 현재 회원권에서 확인해 주세요. 연장이 안 되면 관리자 확인 전에는 새로 구매하거나 다시 결제하지 마세요.";
}

function paymentServerErrorMessage(error) {
  const code = paymentServerErrorCode(error);
  const labels = {
    group_separate_payment_only: "이 주문은 결제 방식 확인이 필요합니다. 다시 결제하기 전에 결제 내역을 확인해 주세요.", group_next_payer_required: "이번 결제 담당 회원의 로그인이 필요합니다.",
    group_partner_required: "2대1 동반 회원 정보를 확인해주세요.",
    group_enrollment_required: "2대1 수강 가입서와 동반 회원 연결을 먼저 확인해 주세요.",
    group_partner_must_be_different: "본인과 다른 동반 회원을 연결해 주세요.",
    existing_ticket_requires_explicit_renewal: "같은 코치·상품의 기존 회원권이 있습니다. 현재 회원권·연장에서 해당 회원권을 선택해 재등록해 주세요. 이번 요청은 결제되지 않았습니다.",
    group_partner_duplicate_phone_review: "동반 회원 연락처를 관리자가 확인해야 합니다.",
    group_partner_identity_review: "동반 회원의 이름과 연락처 연결을 관리자가 확인해야 합니다.",
    group_account_duplicate_review: "같은 동반 회원의 공동 계정이 여러 개입니다. 관리자 확인이 필요합니다.",
    group_payment_review_required: "결제된 금액의 공동 회원권 연결을 먼저 확인해야 합니다. 다시 결제하지 마세요.",
    group_collection_checkout_conflict: "진행 중인 공동 결제가 있습니다. 파트너와 같은 코치·상품·일정을 확인해 주세요. 이미 결제한 금액은 다시 결제하지 마세요.",
    group_share_already_reserved: "이 회원의 결제가 이미 진행 중입니다. 새로 결제하지 말고 기존 결제 상태를 확인해 주세요.",
    group_collection_mode_change_requires_close: "진행 중인 공동 결제를 먼저 확인해야 결제 방식을 변경할 수 있습니다.",
    group_collection_quote_failed: "공동 결제 금액을 확인하지 못했습니다. 결제 내역을 확인한 뒤 다시 열어 주세요.",
    group_renewal_source_changed: "기존 회원권이 변경되었습니다. 현재 회원권·연장에서 다시 확인해 주세요.",
    group_payment_product_not_supported: "이 공동 상품은 온라인 결제 전 관리자 확인이 필요합니다.",
    group_collection_refund_requires_review: "공동 회원권의 상대방 결제와 사용 이력을 확인한 뒤 환불해야 합니다.",
    group_payment_not_allowed: "이 계정은 공동 회원권 결제 권한이 없습니다.",
    group_account_not_available: "선택한 2대1 공동 회원권을 확인할 수 없습니다. 회원권을 다시 선택해 주세요.",
    membership_enrollment_required: "수강 가입서를 먼저 확인해 주세요.",
    first_lesson_offer_not_available: "신규 첫 수업 혜택 대상이 아닙니다. 현재 정상가를 다시 확인해 주세요.",
    first_lesson_offer_reserved: "이전에 준비한 첫 수업 결제를 다시 열어 주세요.",
    product_price_mismatch: "상품 가격이 변경되었습니다. 회원권 화면을 새로고침한 뒤 다시 확인해 주세요.",
    active_product_not_found: "선택한 상품의 판매가 종료되었습니다. 상품만 다시 선택해 주세요.",
    product_sale_feature_disabled: "현재 판매하지 않는 상품입니다. 상품만 다시 선택해 주세요.",
    product_price_not_ready: "상품 가격을 확인 중입니다. 잠시 후 다시 시도해 주세요.",
    payment_method_not_available: "선택한 결제 방법을 현재 사용할 수 없습니다. 결제 방법만 다시 확인해 주세요.",
    approved_branch_coach_required: "선택한 코치의 예약이 중지되었습니다. 다른 코치의 시간을 선택해 주세요.",
    product_coach_sale_disabled: "선택한 코치에게는 이 상품을 예약할 수 없습니다. 다른 코치의 시간을 선택해 주세요.",
    purchase_coach_required: "담당 코치와 시간을 다시 선택해 주세요.",
    payment_not_found: "결제 기록을 찾지 못했습니다. 화면을 새로고침한 뒤 다시 확인해 주세요.",
    payment_not_owned: "본인의 결제 대기건만 취소할 수 있습니다.",
    payment_already_processed: "이미 결제 처리된 건은 회원이 직접 취소할 수 없습니다. 관리자에게 문의해 주세요.",
    bank_transfer_confirmation_in_progress: "입금과 회원권을 서버에서 처리 중입니다. 잠시 후 결제 내역을 다시 확인해 주세요.",
    bank_transfer_amount_mismatch: "신청 금액과 입금 확인 금액이 다릅니다. 관리자에게 확인해 주세요.",
    bank_transfer_deposit_late_confirmation_required: "입금기한이 지나 관리자 확인이 필요합니다.",
    provider_status_check_failed: "결제 상태를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.",
    pending_payment_cancel_failed: "결제 대기건을 취소하지 못했습니다. 잠시 후 다시 시도해 주세요.",
    bank_transfer_account_not_ready: "센터의 입금 계좌가 아직 준비되지 않았습니다. 관리자에게 문의해 주세요.",
    bank_transfer_account_lookup_failed: "입금 계좌를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.",
    discount_coupon_not_available: "이 쿠폰은 이미 사용되었거나 사용할 수 없습니다.",
    discount_coupon_member_ineligible: "신규회원 전용 쿠폰 대상이 아닙니다. 쿠폰함을 새로고침해 주세요.",
    discount_coupon_expired: "쿠폰 사용기간이 만료되었습니다.",
    discount_coupon_branch_mismatch: "선택한 지점에서 사용할 수 없는 쿠폰입니다.",
    discount_coupon_product_mismatch: "선택한 상품에는 사용할 수 없는 쿠폰입니다.",
    discount_coupon_payment_method_mismatch: "선택한 결제 방법에는 이 쿠폰을 사용할 수 없습니다.",
    discount_coupon_not_stackable_with_first_lesson: "신규 첫 수업 혜택과 할인 쿠폰은 함께 사용할 수 없습니다.",
    discount_coupon_already_reserved: "다른 결제에서 사용 중인 쿠폰입니다. 쿠폰함을 새로고침해 주세요.",
    discount_coupon_zero_amount_not_supported: "전액 할인 쿠폰은 관리자 확인 결제가 필요합니다.",
    purchase_flexible_coupon_schedule_not_allowed: "쿠폰은 결제할 때 시간을 정하지 않습니다. 담당 코치만 확인한 뒤 다시 결제해 주세요.",
    purchase_flexible_schedule_mode_invalid: "선택한 상품의 예약 방식을 다시 확인해 주세요.",
    purchase_schedule_count_mismatch: "상품의 주당 횟수만큼 수업 시간을 선택해 주세요.",
    purchase_schedule_single_coach_required: "한 회원권은 같은 선생님의 시간으로 선택해 주세요.",
    purchase_schedule_duplicate: "같은 수업 시간이 중복 선택되었습니다.",
    purchase_schedule_weekly_duplicate: "같은 요일과 시간은 한 번만 선택할 수 있습니다.",
    purchase_schedule_same_week_required: "주 1·2·3회 수업은 같은 주 안에서 선택해 주세요.",
    purchase_weekend_30m_not_available: "30분 수업은 평일 시간표에서 선택해 주세요.",
    purchase_slot_anchor_required: "선택한 선생님의 기존 수업과 가까운 시간만 신청할 수 있습니다.",
    purchase_slot_outside_anchor_window: "기존 수업 전후 40분 안의 시간을 선택해 주세요.",
    purchase_slot_outside_adjacent_anchor: "기존 수업과 실제 빈 시간이 40분 이내인 시간을 선택해 주세요.",
    purchase_slot_temporarily_held: "방금 다른 결제에서 선택한 시간입니다. 가능한 시간을 다시 선택해 주세요.",
    purchase_slot_occupied: "이미 예약된 시간입니다. 최신 가능한 시간을 다시 선택해 주세요.",
    regular_renewal_priority_reserved: "재등록 우선 시간이니 다른 시간을 선택해 주세요.",
    regular_renewal_time_unavailable: "기존 시간에 다른 예약이 있습니다. 다른 시간을 선택해 주세요.",
    purchase_slot_must_be_future: "지난 날짜는 선택할 수 없습니다. 가능한 시간을 다시 선택해 주세요.",
    purchase_slot_blocked: "선택한 시간에는 현재 수업을 신청할 수 없습니다.",
    coach_not_working: "선택한 시간은 담당 코치의 근무시간이 아닙니다.",
    lesson_time_grid_invalid: "수업은 정각·20분·40분 시작 시간에서 선택해 주세요.",
    exact_renewal_source_ticket_required: "재등록할 기존 회원권을 다시 확인해 주세요.",
    renewal_coach_mismatch: "기존 회원권의 담당 코치 정보를 다시 확인해 주세요.",
    payment_hold_expired: "선택 시간의 보관 시간이 끝났습니다. 가능한 시간을 다시 선택해 주세요.",
    purchase_slot_hold_failed: "선택 시간을 안전하게 보관하지 못했습니다. 잠시 후 다시 선택해 주세요.",
    payment_channel_not_ready: "현재 결제 연결을 준비 중입니다. 계좌이체를 이용하거나 잠시 후 다시 시도해 주세요.",
    portone_store_config_invalid: "현재 토스페이 연결을 확인 중입니다. 계좌이체를 이용하거나 잠시 후 다시 시도해 주세요.",
    portone_channel_config_invalid: "현재 토스페이 채널을 확인 중입니다. 계좌이체를 이용하거나 잠시 후 다시 시도해 주세요.",
    payment_provider_error: "결제 요청을 처리하지 못했습니다. 계좌이체를 이용하거나 잠시 후 다시 시도해 주세요.",
    server_error: "결제 서버를 확인 중입니다. 잠시 후 다시 시도해 주세요.",
  };
  return labels[code] || "결제 요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.";
}

// ── 아래는 2차 정리에서 app.js 에서 더 옮겨온 것들 ──

function pushPaymentRequestToShared(request) {
  const shared = loadSharedData();
  const paymentId = request.paymentId || `local_${Date.now()}_${request.productId}`;
  const nextRequest = {
    ...request,
    paymentId,
    member: state.profile.name,
    phone: state.profile.phone,
    requestedAt: new Date().toISOString(),
    source: "member-app",
  };
  shared.paymentRequests = [
    nextRequest,
    ...(shared.paymentRequests || []).filter((item) => item.paymentId !== paymentId),
  ].slice(0, 30);
  saveSharedData(shared);
}

async function refreshBankNotificationBridge() {
  if (!bankNotificationAdminAllowed()) {
    bankNotificationBridgeState = null;
    renderBankNotificationBridge();
    return false;
  }
  const plugin = nativeBankNotificationBridgePlugin();
  if (!plugin?.getStatus) {
    bankNotificationBridgeState = { configured: false, permissionGranted: false, lastError: "plugin_unavailable" };
    renderBankNotificationBridge();
    return false;
  }
  try {
    bankNotificationBridgeState = await plugin.getStatus();
  } catch (error) {
    bankNotificationBridgeState = { configured: false, permissionGranted: false, lastError: error?.message || "status_failed" };
  }
  renderBankNotificationBridge();
  return bankNotificationBridgeState?.configured === true;
}

function memberHasPendingPaymentOnly() {
  const hasPendingTicket = (state.liveTickets || []).some((ticket) =>
    String(ticket?.status || "").toLowerCase() === "pending_payment");
  const hasPendingSchedule = (state.pendingPurchaseSchedules || []).some((schedule) => schedule.active !== false);
  return state.dataMode === "live"
    && (hasPendingTicket || hasPendingSchedule)
    && !memberHasActiveLiveTicket()
    && memberOpenMakeupEntitlements().length === 0;
}

async function copyBankTransferAccountNumber() {
  if (!bankTransferAccountNumberForCopy) {
    showToast("복사할 계좌번호를 찾지 못했습니다.");
    return;
  }
  try {
    await navigator.clipboard.writeText(bankTransferAccountNumberForCopy);
    showToast("계좌번호를 복사했습니다.");
  } catch {
    showToast("계좌번호를 길게 눌러 복사해 주세요.");
  }
}

function normalizeSelectedPaymentMethod() {
  const config = paymentGatewayConfig();
  const enforcedMethodId = paymentMethodIdForRequest(state.selectedPaymentMethod, config);
  if (isPaymentGatewayReady(enforcedMethodId, config)) {
    state.selectedPaymentMethod = enforcedMethodId;
    return state.selectedPaymentMethod;
  }
  const readyMethodId = allowedPaymentMethodIds(config).find((methodId) => isPaymentGatewayReady(methodId, config));
  state.selectedPaymentMethod = readyMethodId || enforcedMethodId || "tosspay";
  return state.selectedPaymentMethod;
}

function selectPaymentMethod(methodId) {
  if (!paymentMethodDefinitions.some((method) => method.id === methodId)
    || !confirmedGatewayMethod(methodId)
    || !isPaymentGatewayReady(methodId)) return;
  const flow = purchaseFlowState();
  const product = purchaseFlowProduct();
  if (state.selectedPaymentMethod !== methodId
      && !(typeof purchaseCouponDeclined === "function" && purchaseCouponDeclined(flow, product))) {
    flow.discountIssueId = "";
    flow.discountSelectionMode = "auto";
  }
  state.selectedPaymentMethod = methodId;
  if (product) ensureBestPurchaseDiscountCoupon(product, methodId);
  clearPurchasePaymentError();
  saveSnapshot();
  if (purchaseFlowState().open) renderMembershipPurchaseFlow();
  else renderProducts();
}

// An explicit live list takes priority over bootstrap defaults at the payment boundary.
function confirmedGatewayMethod(methodId, config = paymentGatewayConfig()) {
  const live = state.livePaymentOptions;
  if (state.dataMode === "live" && live && Object.hasOwn(live, "allowedMethods")
    && !paymentMethodIdList(live.allowedMethods).includes(methodId)) return false;
  return paymentMethodIdForRequest(methodId, config) === methodId && isPaymentGatewayReady(methodId, config);
}

function portOnePaymentRequest({ paymentId, productId, orderName, totalAmount, methodId = state.selectedPaymentMethod }) {
  const config = paymentGatewayConfig();
  const enforcedMethodId = paymentMethodIdForRequest(methodId, config);
  const method = paymentMethodDefinition(enforcedMethodId);
  const channelKey = config.channels?.[method.id] || "";
  if (method.id !== methodId || !confirmedGatewayMethod(methodId, config) || !config.storeId || !channelKey) {
    throw new Error("payment_channel_not_ready");
  }
  const request = {
    storeId: config.storeId,
    channelKey,
    paymentId,
    orderName,
    totalAmount,
    currency: "CURRENCY_KRW",
    payMethod: method.payMethod,
    locale: "KO_KR",
    customer: {
      fullName: state.profile.name,
      phoneNumber: state.profile.phone,
    },
    redirectUrl: paymentRedirectUrl(),
  };
  if (method.id === "naverpay") {
    request.windowType = { pc: "POPUP", mobile: "REDIRECTION" };
    request.bypass = {
      naverpay: {
        productItems: [{
          categoryType: config.naverPayCategoryType,
          categoryId: config.naverPayCategoryId,
          uid: String(productId || paymentId),
          name: orderName,
          count: 1,
        }],
      },
    };
  }
  if (method.id === "kakaopay") request.windowType = { pc: "IFRAME", mobile: "REDIRECTION" };
  if (nativeAppPlatform() !== "web") request.appScheme = "com.tennisclubhouse.tennisnote://";
  return request;
}

function reconcileVerifiedPaymentRequests() {
  const completedPaymentIds = new Set();
  (state.liveTickets || [])
    .filter((ticket) => String(ticket.status || "").toLowerCase() === "active" && ticket.paymentStatus === "verified")
    .forEach((ticket) => {
      [ticket.paymentId, ticket.providerPaymentId, ticket.sourcePaymentId].filter(Boolean).forEach((id) => completedPaymentIds.add(String(id)));
    });
  if (!completedPaymentIds.size) return false;

  const isCompletedRequest = (request = {}) => [request.paymentId, request.serverPaymentId]
    .filter(Boolean)
    .some((id) => completedPaymentIds.has(String(id)));
  const beforeCount = state.paymentRequests.length;
  state.paymentRequests = state.paymentRequests.filter((request) => !isCompletedRequest(request));

  const shared = loadSharedData();
  const sharedRequests = Array.isArray(shared.paymentRequests) ? shared.paymentRequests : [];
  const nextSharedRequests = sharedRequests.filter((request) => !isCompletedRequest(request));
  if (nextSharedRequests.length !== sharedRequests.length) {
    shared.paymentRequests = nextSharedRequests;
    saveSharedData(shared);
  }
  return beforeCount !== state.paymentRequests.length;
}

function paymentServerErrorCode(error) {
  const payload = error?.payload || {};
  const nested = payload?.error || {};
  const raw = [payload.code, nested.code, error?.code, error?.message, nested.message, payload.message]
    .filter(Boolean)
    .map(String);
  const combined = raw.join(" ");
  if (/RECORD_NOT_FOUND|storeId\s+is\s+not\s+correct|store[_ ]?id.*(incorrect|invalid|not found)/i.test(combined)) {
    return "portone_store_config_invalid";
  }
  if (/channel.*(not found|incorrect|invalid)|CHANNEL_NOT_FOUND/i.test(combined)) {
    return "portone_channel_config_invalid";
  }
  const directCode = raw.find((value) => /^[a-z][a-z0-9_]{2,119}$/i.test(value));
  return directCode ? directCode.toLowerCase() : "payment_provider_error";
}

function safePaymentHistoryStatus(value = "") {
  const text = String(value || "").trim();
  if (!text) return "";
  if (/^[{[]|RECORD_NOT_FOUND|storeId\s+is\s+not\s+correct|CHANNEL_NOT_FOUND/i.test(text)) {
    return paymentServerErrorMessage({ message: text });
  }
  return text.slice(0, 240);
}

function paymentFailureBucket(error, stage) {
  if (stage === "payment_window_response") return "payment_window_unclassified_response";
  if (stage === "payment_sdk_load") return "payment_sdk_import_failed";
  if (stage !== "payment_window_open") return "payment_provider_error";
  if (error?.name === "AbortError") return "payment_entry_interrupted";
  if (error?.name === "TimeoutError") return "payment_entry_timeout";
  if (error?.name === "TypeError") return "payment_entry_type_error";
  if (Number(error?.status) >= 500 && Number(error?.status) < 600) return "payment_entry_server_failure";
  if (Number(error?.status) >= 400 && Number(error?.status) < 500) return "payment_entry_request_rejected";
  return "payment_entry_unclassified";
}

function reportPaymentProviderError(error, stage = "payment_provider") {
  const original = paymentServerErrorCode(error);
  // Send fixed, nonidentifying codes only. Keep the original decision and UI text.
  const code = original === "payment_provider_error"
    ? paymentFailureBucket(error, stage) : original;
  window.dispatchEvent(new CustomEvent("tennisnote:client-error", {
    detail: {
      category: "runtime",
      stage,
      code,
      message: code === original ? paymentServerErrorMessage({ payload: { code } })
        : paymentServerErrorMessage({ payload: { code: original } }) + " [" + code + "]",
      provider: "portone",
      native: nativeAppPlatform() !== "web",
    },
  }));
  return original;
}


function groupPaymentStatusText(value = "") {
  return ({ group_setup_required: "결제 완료 · 파트너 연결 필요",
    group_payment_review_required: "결제 완료 · 공동 회원권 확인 필요",
    partner_payment_required: "본인 결제 완료 · 파트너 결제 대기",
    schedule_review_required: "결제 완료 · 시간표 확인 필요",
    fulfilled: "결제와 공동 회원권 처리가 완료되었습니다" })[String(value)] || "";
}
