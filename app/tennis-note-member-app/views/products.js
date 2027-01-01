// 회원권 상품과 구매 화면을 그리는 함수들.
//
// 전역과 DOM 을 참조한다. app.js 보다 먼저 로드되지만 호출은 그 뒤에
// 일어나므로 이름은 호출 시점에 해석된다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function renderMembershipProductPresets() {
  const target = $("#membershipProductPresets");
  if (!target) return;
  if (!membershipProductFamilyLabelsReady()) {
    target.innerHTML = membershipProductFamilyLabelsUnavailableHtml();
    return;
  }
  const activePresetId = activeMembershipPresetId();
  const products = membershipProducts();
  target.innerHTML = `
    <div class="membership-product-presets-heading"><strong>수업 형태 ${membershipPresetDefinitions.length}가지</strong><small>원하는 이용 방식부터 고르세요.</small></div>
    <div class="membership-product-presets-grid" role="group" aria-label="회원권 수업 형태 선택">
      ${membershipPresetDefinitions.map((preset) => `
        <button class="membership-preset-chip ${preset.id === activePresetId ? "is-selected" : ""}" type="button"
          data-membership-preset="${preset.id}" aria-pressed="${preset.id === activePresetId}">
          <strong>${escapeHtml(membershipProductFamilyDisplayLabel(preset.id))}</strong><small>${preset.description}</small><b>${distinctMembershipProductsForFamily(preset.id, products).length}개</b>
        </button>`).join("")}
    </div>`;
}

function renderMembershipProductFilters(products, visibleProducts) {
  const target = $("#membershipProductFilters");
  if (!target) return;
  renderMembershipProductPresets();
  const visibleProductCount = activeMembershipPresetId() === "coupon"
    ? distinctMembershipProductsForFamily("coupon", visibleProducts).length
    : visibleProducts.length;
  const summary = $("#membershipProductFilterSummary");
  if (summary) summary.textContent = `${visibleProductCount}개 상품`;
  const availableByKey = Object.fromEntries(membershipFilterDefinitions.map(({ key }) => [
    key,
    new Set(products
      .filter((product) => matchesMembershipFilters(product, key))
      .map((product) => membershipProductFacet(product, key))),
  ]));
  const filterDefinitions = activeMembershipPresetId() === "coupon"
    ? membershipFilterDefinitions.filter(({ key }) => key !== "scheduleScope")
    : membershipFilterDefinitions;
  const filterRows = filterDefinitions.map(({ key, label, options }) => {
    const selected = state.membershipFilters[key] || "all";
    const optionButtons = options
      .filter(([value]) => value === "all" || availableByKey[key].has(value))
      .map(([value, optionLabel]) => `
        <button class="membership-filter-chip ${selected === value ? "is-selected" : ""}" type="button"
          data-membership-filter="${key}" data-membership-filter-value="${value}"
          aria-pressed="${selected === value}">${optionLabel}</button>`)
      .join("");
    return `
      <div class="membership-filter-row">
        <strong>${label}</strong>
        <div class="membership-filter-options" role="group" aria-label="${label} 선택">${optionButtons}</div>
      </div>`;
  }).join("");
  target.innerHTML = `
    <div class="membership-filter-heading">
      <div>
        <strong>상세 조건</strong>
        <span>${visibleProductCount}개 상품</span>
      </div>
      <button class="small-button membership-filter-reset" type="button" data-membership-filter-reset>조건 지우기</button>
    </div>
    ${filterRows}`;
  const disclosure = $("#membershipProductFilterDetails");
  if (disclosure) disclosure.hidden = !products.length || !target.querySelector("button[data-membership-filter]");
}

function renderMemberPaymentAlerts() {
  const target = $("#memberPaymentAlerts");
  if (!target) return;
  target.hidden = Boolean(purchaseFlowState().open);
  if (state.dataMode === "live" || state.liveProfileId) {
    // This feed is independent of the order and pass cards below.
    const read = memberActivityRead;
    const current = read?.owns() && recordsActivityMember === state.member;
    target.replaceChildren();
    if (read && !current) clearOrderHistory819();
    if (!recordsActivityAllowed() || !memberOwnsSessionProfile(phoneVerificationOwner())
        || state.dataMode !== "live" || !window.TennisNotePaymentActivity?.read) return;
    const section = document.createElement("section");
    section.className = "tn-payment-activity";
    const title = document.createElement("h3");
    title.textContent = "최근 결제 요약";
    const message = document.createElement("p");
    message.setAttribute("role","status");
    section.append(title, message);
    if (current && read.pending) {
      message.textContent = "최근 결제 요약을 확인하고 있습니다.";
      target.append(section);
      return;
    }
    const ok = current && read.payload && read.payload === state.paymentActivity
      && state.paymentActivityOwner === String(state.member.profileId);
    if (ok) {
      target.innerHTML = window.TennisNotePaymentActivity.markup(read.payload,"member");
      const panel = target.querySelector(".tn-payment-activity");
      panel.querySelector("h3").textContent = title.textContent;
      panel.setAttribute("aria-label",title.textContent);
      panel.append(message);
    } else {
      target.append(section);
      if (current && read.failed) message.textContent = "최근 결제 요약을 불러오지 못했습니다.";
    }
    if (current && read.checkedAt) {
      const stamp = new Date(read.checkedAt).toLocaleString("ko-KR",{
        month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"
      });
      message.append(document.createTextNode(` 마지막 확인 ${stamp}`));
    }
    if (!message.textContent) message.hidden = true;
    const retry = document.createElement("button");
    retry.className = "small-button";
    retry.type = "button";
    retry.style.minHeight = "44px";
    retry.textContent = current ? "요약 다시 조회" : "요약 조회";
    retry.addEventListener("click", () => {
      if (retry.isConnected && !retry.disabled) {
        retry.disabled = true;
        void syncMemberPaymentActivity(true);
      }
    });
    target.firstElementChild.append(retry);
    return;
  }
  const alerts = (state.liveNotifications || [])
    .filter((item) => item.status === "sent" && ["payment_verified", "bank_transfer_confirmed", "payment_cancelled", "payment_request_cancelled", "payment_refunded", "payment_refund_pending", "payment_refund_request_cancelled"].includes(item.templateKey))
    .slice(0, 3);
  if (!alerts.length) {
    target.innerHTML = "";
    return;
  }
  target.innerHTML = `
    <details class="member-alert-list"><summary>최근 결제 알림 ${alerts.length}건</summary>
      ${alerts
        .map((alert) => `
          <article class="member-alert-card ${alert.tone || "wait"}">
            <div>
              <strong>${escapeHtml(alert.title)}</strong>
              <span>${escapeHtml(alert.body)}</span>
              <small>${escapeHtml(formatDateTimeLabel(alert.createdAt))}</small>
            </div>
            <b>${alert.status === "sent" ? "확인 가능" : "처리중"}</b>
          </article>`)
        .join("")}
    </details>`;
}

function renderRegistrationFlow() {
  const target = $("#registrationFlow");
  if (!target) return;
  const lifecycle = memberPurchaseLifecycle();
  const groupAccount = state.groupAccount?.members?.length ? state.groupAccount : null;
  if (lifecycle !== "new" && !groupAccount) {
    target.innerHTML = "";
    return;
  }
  const status = memberEnrollmentStatusInfo();
  const relevantFlows = registrationFlows.filter((flow) => (
    (lifecycle === "new" && /첫 회원권/.test(flow.title))
    || (groupAccount && /2대1/.test(flow.title))
  ));
  target.innerHTML = `
    ${lifecycle === "new" ? `<article class="member-enrollment-status ${status.tone}">
      <span>현재 계정</span>
      <strong>${escapeHtml(status.title)}</strong>
      <p>${escapeHtml(status.detail)}</p>
    </article>` : ""}
    ${relevantFlows
      .map(
        (flow) => `
          <article class="flow-card">
            <strong>${flow.title}</strong>
            <p>${flow.detail}</p>
            <div>${flow.steps.map((step) => `<span>${step}</span>`).join("")}</div>
          </article>`,
      )
      .join("")}`;
}

function renderPurchasePaymentMethodSheet() {
  const options = $("#purchasePaymentMethodSheetOptions");
  if (options) options.innerHTML = purchasePaymentMethodOptionsHtml();
}

const recordsProductBrowsers = new WeakSet();
function renderMembershipPurchaseFlow() {
  const flow = purchaseFlowState();
  const container = $("#membershipPurchaseFlow");
  const browser = $("#membershipProductBrowser");
  const currentMembershipDetails = $("#currentMembershipDetails");
  const supportDetails = $("#membershipSupportDetails");
  if (!container) return;
  const purchaseFlowVisible = Boolean(flow.open && activeMemberViewId() === "shopView");
  document.body.classList.toggle("purchase-flow-open", purchaseFlowVisible);
  container.hidden = !flow.open;
  if (browser) {
    browser.hidden = flow.open || browser.hasAttribute("data-records-review");
    if (!recordsProductBrowsers.has(browser)) {
      recordsProductBrowsers.add(browser);
      new MutationObserver(() => {
        browser.hidden = purchaseFlowState().open || browser.hasAttribute("data-records-review");
      }).observe(browser, {attributes:true, attributeFilter:["data-records-review"]});
    }
  }
  if (currentMembershipDetails) currentMembershipDetails.hidden = flow.open;
  const paymentActivityPanel = $("#memberPaymentAlerts");
  if (paymentActivityPanel) paymentActivityPanel.hidden = flow.open;
  if (supportDetails) supportDetails.hidden = flow.open || supportDetails.dataset.hasContent !== "true";
  if (!flow.open) return;
  const eyebrow = $("#membershipPurchaseFlowEyebrow");
  if (eyebrow) {
    switch (flow.purchasePurpose) {
      case "renew_same": eyebrow.textContent = "회원권 연장"; break;
      case "new_purchase": eyebrow.textContent = "새 회원권 구매"; break;
      case "add_coach": eyebrow.textContent = "다른 코치·이용권 추가"; break;
      case "one_day": eyebrow.textContent = "원데이 구매"; break;
      default: eyebrow.textContent = "회원권 등록";
    }
  }
  if ($("#membershipPurchaseFlowTitle")) $("#membershipPurchaseFlowTitle").textContent = flow.step === 4 ? "신청이 접수되었습니다" : "선택 내용을 확인하세요";
  if ($("#membershipPurchaseProgress")) {
    $("#membershipPurchaseProgress").hidden = true;
    $("#membershipPurchaseProgress").innerHTML = "";
  }
  const stepHtml = flow.step === 4 ? purchaseStepFourHtml() : purchaseSinglePageHtml();
  const canPay = purchaseStepCanContinue();
  const selectedProduct = purchaseFlowProduct();
  const stage = purchasePairStage(selectedProduct);
  const method = normalizeSelectedPaymentMethod();
  const amountReady = selectedProduct && confirmedGatewayMethod(method) && purchasePricePreview(selectedProduct,method).valid;
  const payButtonLabel = membershipPurchasePaymentInFlight
    ? "처리 중"
    : stage === "coach" ? "코치 선택 필요"
    : stage === "partner" ? "파트너 확인"
    : stage === "blocked" || purchaseSplitNeedsLink(selectedProduct) ? "권한 확인 필요"
    : amountReady ? `${formatWon(purchasePaymentAmount(selectedProduct, method))} 결제` : "결제";
  const reason = failedPurchaseCatalogues.has(state.liveMembershipProducts) ? "상품 조회에 실패했습니다. 구매 화면을 다시 열어 주세요."
    : purchaseSplitNeedsLink(selectedProduct) ? "각자 결제는 두 분 모두 앱 연결과 결제 권한이 필요합니다."
    : selectedProduct && !amountReady ? "사용 가능한 결제 방법과 금액을 확인해 주세요."
    : ((!canPay && stage !== "coach" && stage !== "blocked") || membershipPurchasePaymentInFlight) ? purchaseContinueReason() : "";
  const controls = flow.step === 4 ? "" : `
    <div class="purchase-step-actions">
      <button class="small-button" type="button" data-close-purchase-flow>취소</button>
      <div class="purchase-pay-action">
        <button class="primary-button" type="button" data-purchase-pay aria-describedby="purchasePayReason" ${canPay && !membershipPurchasePaymentInFlight ? "" : "disabled"}>${escapeHtml(payButtonLabel)}</button>
        <small id="purchasePayReason" role="status">${escapeHtml(reason)}</small>
      </div>
    </div>`;
  if ($("#membershipPurchaseStep")) $("#membershipPurchaseStep").innerHTML = `${stepHtml}${controls}`;
  renderPurchasePaymentMethodSheet();
  if (!$("#purchaseProductSheet")?.hidden) renderPurchaseProductSheet();
  if (flow.step !== 4 && normalizeSelectedPaymentMethod() !== "bank_transfer") preloadPortOneSdk();
}

const renderedMemberPaymentHistory = new WeakMap();
const orderSourceOwners819 = new WeakMap();

function clearOrderHistory819() {
  const list = $("#paymentRequests");
  if (list) {
    renderedMemberPaymentHistory.delete(list);
    list.replaceChildren();
  }
  $("#paymentRequestsPager")?.replaceChildren();
}

function orderHistoryCurrent819() {
  if (state.dataMode !== "live" && !state.liveProfileId) return true;
  const owner = phoneVerificationOwner();
  if (!memberOwnsSessionProfile(owner) || state.member?.status !== "active") return false;
  const tag = JSON.stringify([owner.authId,owner.profileId,state.member.role,state.member.branchId,recordsBranch()]);
  const rows = [...(state.liveTickets || []), ...(state.paymentRequests || [])];
  if (rows.some(row => orderSourceOwners819.has(row) && orderSourceOwners819.get(row) !== tag)) return false;
  for (const row of rows) if (row && typeof row === "object") orderSourceOwners819.set(row,tag);
  return true;
}

function renderProducts() {
  renderPaymentGatewayStatus();
  renderCurrentTicketPanel();
  renderGroupAccountPanel();
  renderMemberPaymentAlerts();
  renderRegistrationFlow();

  const canShowHistory = orderHistoryCurrent819();
  if (!canShowHistory) clearOrderHistory819();
  const passItems = canShowHistory ? membershipPassRecords() : [];
  const passPage = normalizePage("expired", passItems.length);
  const visiblePassItems = paginateItems(passItems, passPage);
  const paymentRequests = $("#paymentRequests");
  const heading = paymentRequests.closest(".membership-pending-records")?.querySelector("h3");
  if (heading) heading.textContent = canShowHistory ? "주문별 결제 및 이용권 상태" : "로그인 정보와 이용 지점을 다시 확인해 주세요.";
  const paymentHistoryMarkup =
    visiblePassItems
      .map(
        (pass) => `
          <article class="history-card pass-history-card ${pass.tone || "done"}">
            <div>
              <strong>${escapeHtml(pass.title)}</strong>
              <span>${escapeHtml(pass.period)}</span>
              <small>${escapeHtml(pass.paid)}</small>
            </div>
            <b>${escapeHtml(pass.status)}</b>
            ${pass.note || pass.coach || !pass.isPaymentRequest ? `<details class="payment-history-detail">
              <summary>상세 이력</summary>
              ${pass.coach ? `<small>${escapeHtml(pass.coach)}</small>` : ""}
              ${!pass.isPaymentRequest ? `<small>총 ${Number(pass.total) || 0}회 · 사용 ${Number(pass.used) || 0}회 · 잔여 ${pass.unavailable ? 0 : Number(pass.remaining) || 0}회</small>` : ""}
              ${pass.note ? `<small>${escapeHtml(pass.note)}</small>` : ""}
              ${pass.receiptPaymentId ? `<button class="small-button" type="button" data-member-receipt="${escapeHtml(pass.receiptPaymentId)}">영수증 확인</button><small role="status"></small>` : ""}
            </details>` : ""}
            ${pass.isPaymentRequest && pass.bankReportId ? bankReportButton793(pass.bankReportId,pass.reported793) : ""}
            ${pass.cancellable ? `<button class="small-button danger-button" type="button" data-cancel-pending-purchase="${escapeHtml(pass.paymentId)}" data-pending-purchase-title="${escapeHtml(pass.title || "회원권")}" ${pendingPaymentCancelInFlight.has(pass.paymentId) ? "disabled" : ""}>${pendingPaymentCancelInFlight.has(pass.paymentId) ? "취소 중" : "대기 취소"}</button>` : ""}
          </article>`,
      )
      .join("");
  // 같은 내역을 갱신할 때 열린 상세와 영수증 링크를 유지합니다.
  if (renderedMemberPaymentHistory.get(paymentRequests) !== paymentHistoryMarkup) {
    paymentRequests.innerHTML = paymentHistoryMarkup;
    renderedMemberPaymentHistory.set(paymentRequests, paymentHistoryMarkup);
  }
  renderListPager("paymentRequestsPager", "expired", passPage, passItems.length);
  const supportDetails = $("#membershipSupportDetails");
  if (supportDetails) {
    const hasSupportContent = Boolean(
      $("#groupAccountPanel")?.textContent.trim()
      || $("#registrationFlow")?.textContent.trim()
      || passItems.length
    );
    supportDetails.dataset.hasContent = String(hasSupportContent);
    supportDetails.hidden = purchaseFlowState().open || !hasSupportContent;
  }
  renderMembershipPurchaseFlow();
}

function renderPaymentGatewayStatus() {
  const target = $("#paymentGatewayStatus");
  if (!target) return;
  const flow = purchaseFlowState();
  if (!flow.open && !flow.paymentErrorMessage) {
    target.innerHTML = "";
    return;
  }
  const selectedMethodId = normalizeSelectedPaymentMethod();
  const config = paymentGatewayConfig();
  const readyMethods = paymentMethodDefinitions
    .map((method) => paymentMethodDefinition(method.id))
    .filter((method) => isPaymentGatewayReady(method.id, config))
    .sort((left, right) => Number(left.displayOrder || 999) - Number(right.displayOrder || 999));
  const readyCount = readyMethods.length;
  const ready = readyCount > 0;
  const developmentBlocked = config.enabled === false;
  const methodButtons = readyMethods.map((method) => {
    const selected = method.id === selectedMethodId;
    return `
      <button class="payment-method-option ${selected ? "is-selected" : ""}" type="button" data-select-payment-method="${method.id}" aria-pressed="${selected}">
        <strong>${method.label}</strong>
        <small>${method.detail}</small>
      </button>`;
  }).join("");
  target.innerHTML = `
    <article class="payment-status-card ${ready ? "ready" : "setup"}">
      <div>
        <strong>${ready ? "안전결제 연결됨" : developmentBlocked ? "개발계 결제 차단" : "결제 연결 설정 필요"}</strong>
        <span>${ready ? `${readyMethods.map((method) => method.label).join("·")} 결제를 사용할 수 있습니다.` : developmentBlocked ? "화면 검증만 가능하며 실제 결제는 운영 앱에서 진행합니다." : "결제 채널 연결 후 회원권을 구매할 수 있습니다."}</span>
      </div>
      <b>${ready ? paymentMethodDefinition(selectedMethodId).shortLabel : "설정 대기"}</b>
    </article>
    <section class="payment-method-selector" aria-label="결제수단 선택">
      <div class="payment-method-selector-title">
        <strong>결제수단</strong>
        <span>${config.mode === "multi" ? "승인된 결제수단만 표시됩니다." : "현재 토스페이로 안전하게 결제합니다."}</span>
      </div>
      <div class="payment-method-segments" role="group" aria-label="결제수단">${methodButtons}</div>
    </section>`;
}

function purchaseFlexibleCouponCoachSelectionHtml(product = purchaseFlowProduct()) {
  const flow = purchaseFlowState();
  const status = purchaseScheduleAvailabilityState();
  if (status === "loading") return '<p class="purchase-availability-state" role="status">담당 코치를 확인하고 있습니다.</p>';
  if (status === "error" || status === "coach_error") return '<p class="purchase-availability-state is-error" role="status">담당 코치 정보를 불러오지 못했습니다. 다시 확인해 주세요.</p>';
  const sourceTicket = purchaseFlowSourceTicket();
  const sourceCoachId = flow.purchasePurpose === "renew_same" ? String(sourceTicket?.coachRoleId || "") : "";
  const coaches = purchaseCoachOptions().filter((coach) => {
    const roleId = String(coach.serverRoleId || coach.roleId || coach.id || "");
    return purchaseProductAllowsCoach(product, roleId) && (!sourceCoachId || roleId === sourceCoachId);
  });
  const selectedCoach = coaches.find((coach) => (
    String(coach.serverRoleId || coach.roleId || coach.id || "") === String(flow.coachRoleId || sourceCoachId)
  ));
  if (selectedCoach) {
    const hasWorkSchedule = Array.isArray(selectedCoach.workBlocks) && selectedCoach.workBlocks.length > 0;
    return `<article class="purchase-selected-coach">
      <div><span>담당 코치</span><strong>${escapeHtml(memberCoachShortName(selectedCoach.name || flow.coachName || "담당 코치"))} 코치</strong><small>${hasWorkSchedule ? "결제 후 시간표에서 원하는 시간을 예약합니다." : "예약 가능 시간은 코치 시간표가 등록되면 표시됩니다."}</small></div>
      ${sourceCoachId ? "" : '<button class="small-button" type="button" data-clear-purchase-coach>다시 선택</button>'}
    </article>`;
  }
  if (!coaches.length) {
    return '<p class="purchase-availability-state is-error" role="status">현재 이 쿠폰을 담당할 수 있는 코치가 없습니다.</p>';
  }
  return `<div class="purchase-coach-filter-grid" role="group" aria-label="담당 코치 선택">
    ${coaches.map((coach) => {
    const roleId = String(coach.serverRoleId || coach.roleId || coach.id || "");
    const hasWorkSchedule = Array.isArray(coach.workBlocks) && coach.workBlocks.length > 0;
    return `<button class="purchase-coach-filter" type="button"
      data-purchase-coach-filter="${escapeHtml(roleId)}" data-purchase-coach-filter-name="${escapeHtml(coach.name || "담당 코치")}" aria-pressed="false"><strong>${escapeHtml(memberCoachShortName(coach.name || "담당 코치"))} 코치</strong><small>${hasWorkSchedule ? "결제 후 자유 예약" : "시간표 등록 대기"}</small></button>`;
  }).join("")}
  </div>`;
}
