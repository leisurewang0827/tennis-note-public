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
  if (window.__TENNIS_NOTE_PORTONE_TEST_SDK__?.requestPayment) {
    return Promise.resolve(window.__TENNIS_NOTE_PORTONE_TEST_SDK__);
  }
  if (!portOneSdkPromise) {
    portOneSdkPromise = import("https://cdn.portone.io/v2/browser-sdk.esm.js")
      .then((sdk) => {
        if (!sdk?.requestPayment) throw new Error("portone_sdk_invalid");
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

function showCompletedPreparedPaymentIfKnown(context) {
  if (!context || preparedPaymentContext !== context) return false;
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

async function completePreparedPayment() {
  const context = preparedPaymentContext;
  if (!context || showCompletedPreparedPaymentIfKnown(context)) return;
  const { product, sdk } = context;
  const requestedPaymentId = context.paymentId;
  const methodId = paymentMethodIdForRequest(context.methodId);
  let preparedPayment = context.preparedPayment || null;
  const method = paymentMethodDefinition(methodId);
  const paymentAmount = purchasePaymentAmount(product, methodId);
  const button = $("#openPreparedPaymentButton");
  const message = $("#paymentConfirmationMessage");
  if (button) button.disabled = true;
  if (message) message.textContent = "결제 요청을 준비하는 중입니다.";

  try {
    if (state.dataMode === "live" && preparedPayment?.localPaymentId) {
      await syncMemberTicketsFromServer();
      if (preparedPaymentContext !== context || showCompletedPreparedPaymentIfKnown(context)) return;
    }
    if (!preparedPayment) {
      preparedPayment = await prepareServerPayment(product, requestedPaymentId, methodId);
      context.preparedPayment = preparedPayment;
    }
    const effectivePaymentId = String(preparedPayment?.paymentId || requestedPaymentId);
    context.paymentId = effectivePaymentId;
    if (["verified", "already_verified"].includes(String(preparedPayment.status))) {
      const receiptState = String(preparedPayment.fulfillmentState || "group_payment_review_required");
      closePaymentConfirmationModal();
      createPaymentRecord(product, { paymentId: effectivePaymentId, serverPaymentId: preparedPayment.localPaymentId,
        paidAmount: Number(preparedPayment.amount), method: paymentMethodDefinition(preparedPayment.method || methodId).label,
        fulfillmentState: receiptState, status: groupPaymentStatusText(receiptState) });
      const flow = purchaseFlowState(); flow.open = true; flow.step = 4;
      flow.completionStatus = groupPaymentStatusText(receiptState);
      await syncMemberPendingPaymentsFromServer();
      saveSnapshot(); renderAll(); setView("shopView");
      return;
    }
    if (!Number.isSafeInteger(preparedPayment.amount) || preparedPayment.amount !== paymentAmount) throw new Error("product_price_mismatch");
    if (message) message.textContent = "결제창을 여는 중입니다.";
    const response = await sdk.requestPayment(portOnePaymentRequest({
      paymentId: effectivePaymentId,
      productId: product.id,
      orderName: product.title,
      totalAmount: paymentAmount,
      methodId,
    }));

    if (response?.code) {
      await reconcileRejectedServerPayment(response?.paymentId || effectivePaymentId);
      await syncMemberTicketsFromServer();
      const providerError = { payload: { code: response.code, message: response.message }, message: response.message };
      const detail = paymentServerErrorMessage(providerError);
      const diagnosticCode = reportPaymentProviderError(providerError, "payment_window_response");
      createPaymentRecord(product, {
        paymentId: effectivePaymentId,
        serverPaymentId: preparedPayment?.localPaymentId || "",
        method: `${method.label} 결제 실패`,
        status: detail,
      });
      await syncMemberPendingPaymentsFromServer();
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
      let verifiedStatus = oneDayPurchase ? "결제 완료 · 서버 검증 후 원데이 예약 확인" : "결제 완료 · 서버 검증 후 회원권 충전 대기";
      try {
        const verification = await verifyServerPayment(paidPaymentId);
        if (verification?.ok) {
          context.fulfillmentState = String(verification.fulfillmentState || "");
          verifiedStatus = verification.status === "verified"
            ? oneDayPurchase ? "서버 검증 완료 · 원데이 예약 확인" : "서버 검증 완료 · 이용권 충전 확인 필요"
            : "서버 검증 확인 · 관리자 확인 필요";
        }
      } catch (error) {
        verifiedStatus = `결제 완료 · 서버 검증 대기 · ${paymentServerErrorMessage(error)}`;
      }
      verifiedStatus = groupPaymentStatusText(context.fulfillmentState) || verifiedStatus;
      createPaymentRecord(product, {
        fulfillmentState: context.fulfillmentState || "",
        paymentId: paidPaymentId,
        serverPaymentId: preparedPayment?.localPaymentId || "",
        method: method.label,
        status: verifiedStatus,
      });
      state.ticketHistory.unshift({ text: oneDayPurchase ? `${product.title} 결제 완료 접수 · 원데이 예약 확인 중` : `${product.title} 결제 완료 접수 · 검증 후 회원권 충전`, tone: "wait" });
      const flow = purchaseFlowState();
      flow.open = true;
      flow.step = 4;
      flow.completionStatus = groupPaymentStatusText(context.fulfillmentState) || (oneDayPurchase ? "원데이 예약이 완료되었습니다" : "결제가 접수되었습니다");
    }
  } catch (error) {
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
      await reconcileRejectedServerPayment(context.paymentId || requestedPaymentId).catch(() => undefined);
      await syncMemberDiscountCouponsFromServer().catch(() => false);
    }
    const serverCode = paymentServerErrorCode(error);
    if (["membership_enrollment_required", "group_enrollment_required", "group_partner_required"].includes(serverCode)) {
      closePaymentConfirmationModal();
      await syncMemberEnrollmentFromServer();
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
    const detail = paymentServerErrorMessage(error);
    const diagnosticCode = reportPaymentProviderError(error, "payment_window_open");
    createPaymentRecord(product, {
      paymentId: context.paymentId || requestedPaymentId,
      serverPaymentId: preparedPayment?.localPaymentId || "",
      method: "결제창 오류",
      status: `결제창을 열지 못했습니다. ${detail}`,
    });
    await syncMemberPendingPaymentsFromServer();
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
  await Promise.allSettled([
    syncMemberTicketsFromServer(),
    syncMemberLessonsFromServer(null, { force: true }),
    syncMemberPendingPurchaseSchedulesFromServer(),
    syncMemberPendingPaymentsFromServer(),
    syncMemberDiscountCouponsFromServer(),
  ]);
  renderAll();
  setView("shopView");
}
