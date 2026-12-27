// 회원권 구매 흐름의 단계·시간 선택을 다루는 함수들.
//
// 화면(DOM)을 직접 만지지 않고 서버도 부르지 않는다. 값을 받아 판정해 돌려준다.
// 일부는 app.js 에 남은 읽기 도우미를 부른다. 그 이름은 호출 시점에 해석되므로
// 동작에는 문제가 없다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function memberGroupPaymentModeLabel(mode = "representative") {
  if (mode === "alternate") return "결제자를 번갈아 지정";
  if (mode === "separate") return "각자 회원권 결제";
  return "한 명이 두 사람 몫 결제";
}

function isGroupMembershipProduct(product = {}) {
  return Number(product.groupSize || 1) === 2
    || product.productKind === "group"
    || product.mode === "group"
    || `${product.title || ""} ${product.detail || ""}`.includes("2대1");
}

function purchaseFlowProduct() {
  const flow = purchaseFlowState();
  return membershipProducts().find((product) => (
    String(product.id || "") === String(flow.productId || "")
    && isDirectPurchaseMembershipProduct(product)
  )) || null;
}

function purchaseProductDisplayTitle(product = {}) {
  const title = String(product.title || "회원권");
  if (membershipProductFamilyId(product) !== "coupon") return title;
  return title.replace(/(^|\s)(평일|주말)(?=\s|$)/g, " ").replace(/\s{2,}/g, " ").trim() || "쿠폰 레슨";
}

function couponEquivalentProducts(product = {}) {
  if (membershipProductFamilyId(product) !== "coupon") return [product];
  const offerKey = couponProductOfferKey(product);
  return membershipProductsForFamily("coupon").filter((candidate) => couponProductOfferKey(candidate) === offerKey);
}

function purchaseProductScheduleScopes(product = {}) {
  const products = membershipProductFamilyId(product) === "coupon" ? couponEquivalentProducts(product) : [product];
  const scopes = new Set();
  products.forEach((candidate) => {
    const scope = membershipProductFacet(candidate, "scheduleScope");
    if (scope === "mixed") {
      scopes.add("weekday");
      scopes.add("weekend");
    } else {
      scopes.add(scope);
    }
  });
  return scopes;
}

function purchaseProductForScheduleSlot(product = {}, slot = {}) {
  if (membershipProductFamilyId(product) !== "coupon") return product;
  const targetScope = ["토", "일"].includes(slot.day) ? "weekend" : "weekday";
  const equivalents = couponEquivalentProducts(product);
  return equivalents.find((candidate) => membershipProductFacet(candidate, "scheduleScope") === "mixed")
    || equivalents.find((candidate) => membershipProductFacet(candidate, "scheduleScope") === targetScope)
    || null;
}

function purchaseDateDay(dateKey = "") {
  const value = new Date(`${dateKey}T12:00:00`);
  if (Number.isNaN(value.getTime())) return "";
  return days[value.getDay() === 0 ? 6 : value.getDay() - 1] || "";
}

function purchaseDateLabel(dateKey = "") {
  const [, month, date] = String(dateKey).split("-");
  const day = purchaseDateDay(dateKey);
  return month && date ? `${Number(month)}/${Number(date)}(${day})` : day;
}

function purchaseEffectiveStartDate() {
  const sourceTicket = purchaseFlowSourceTicket();
  if (purchaseFlowState().purchasePurpose !== "renew_same" || !sourceTicket?.expiresOn) return localDateKey();
  const nextDate = new Date(`${sourceTicket.expiresOn}T12:00:00`);
  if (Number.isNaN(nextDate.getTime())) return localDateKey();
  nextDate.setDate(nextDate.getDate() + 1);
  return [localDateKey(), localDateKey(nextDate)].sort().slice(-1)[0] || localDateKey();
}

function purchaseScheduleWeek() {
  return memberScheduleWeekForOffset(memberWeekOffsetForDate(purchaseEffectiveStartDate()));
}

function purchaseOperationAllowsSlot(operation, time, durationMinutes) {
  if (!operation) return true;
  const mode = String(operation.mode || "normal");
  if (mode === "closed") return false;
  if (mode !== "shortened") return true;
  const start = String(operation.startTime || operation.start_time || "").slice(0, 5);
  const end = String(operation.endTime || operation.end_time || "").slice(0, 5);
  if (!start || !end) return false;
  return minutesFromTime(time) >= minutesFromTime(start)
    && minutesFromTime(time) + durationMinutes <= minutesFromTime(end);
}

function purchaseHasCoachLessonAtDate(scheduleLessons, lessonDate, time, coach, durationMinutes, policy) {
  const slotStart = minutesFromTime(time);
  const slotEnd = slotStart + durationMinutes;
  return scheduleLessons.some((lesson) => {
    if (lesson.status === "available" || String(lesson.lessonDate || "") !== lessonDate) return false;
    const lessonStatus = String(lesson.serverStatus || lesson.status || "").toLowerCase();
    if (["cancelled", "canceled", "absence", "absent", "makeup_due"].includes(lessonStatus)) return false;
    const lessonCoachRoleId = String(lesson.coachRoleId || lesson.coach_role_id || memberLessonCoach(lesson, policy).id || "");
    const coachRoleId = String(coach.serverRoleId || coach.roleId || coach.id || "");
    if (lessonCoachRoleId !== coachRoleId) return false;
    const lessonStart = minutesFromTime(lesson.time);
    const lessonEnd = lessonStart + lessonDuration(lesson);
    return slotStart < lessonEnd && slotEnd > lessonStart;
  });
}

function purchaseRequiredScheduleCount(product = purchaseFlowProduct()) {
  if (!product) return 1;
  if (purchaseUsesFlexibleCouponSchedule(product)) return 0;
  if (membershipProductFacet(product, "productKind") === "coupon") return 1;
  return Math.max(1, Number(product.frequencyPerWeek) || 1);
}

function purchaseSelectedSchedules(product = purchaseFlowProduct()) {
  const flow = purchaseFlowState();
  const durationMinutes = Math.max(10, Number(product?.lessonMinutes) || 20);
  const coachRoleId = String(flow.coachRoleId || "");
  return flow.preferredSchedules
    .filter((schedule) => !coachRoleId || String(schedule.coachRoleId) === coachRoleId)
    .map((schedule) => ({ ...schedule, durationMinutes }));
}

function clearPurchaseSchedules() {
  const flow = purchaseFlowState();
  flow.preferredSchedules = [];
  flow.preferredDate = "";
  flow.preferredDay = "";
  flow.preferredTime = "";
}

function syncLegacyPurchaseScheduleFields() {
  const flow = purchaseFlowState();
  const first = flow.preferredSchedules[0] || null;
  flow.preferredDate = first?.lessonDate || "";
  flow.preferredDay = first?.day || purchaseDateDay(first?.lessonDate || "");
  flow.preferredTime = first?.startTime || "";
}

function purchaseProductCard(product = {}, selected = false) {
  const family = membershipProductFamilyDefinition(product);
  const paymentMethod = paymentMethodDefinition(normalizeSelectedPaymentMethod());
  const amount = purchasePaymentAmount(product, paymentMethod.id);
  const validityLabel = Number(product.validityDays || 0) > 0 ? `사용 ${Number(product.validityDays)}일` : "";
  const lessonFormat = Number(product.groupSize || 1) > 1 ? `${Number(product.groupSize)}대1` : "1대1";
  return `
    <button class="purchase-product-option ${selected ? "is-selected" : ""}" type="button" data-purchase-product="${escapeHtml(product.id || "")}" aria-pressed="${selected}">
      <span>${escapeHtml(membershipProductFamilyDisplayLabel(family.id))} · ${escapeHtml(lessonFormat)} · ${escapeHtml(product.badge || `${product.tickets || 0}회`)}</span>
      <strong>${escapeHtml(purchaseProductDisplayTitle(product))}</strong>
      ${validityLabel ? `<small>${escapeHtml(validityLabel)}</small>` : ""}
      <b>${escapeHtml(paymentMethod.shortLabel)} ${escapeHtml(formatWon(amount))}</b>
    </button>`;
}

function purchaseFamilyOptionsHtml(products = membershipProducts(), selectedFamilyId = purchaseFlowState().familyId) {
  const flow = purchaseFlowState();
  const sourceTicket = purchaseFlowSourceTicket();
  const sourceFamilyId = sourceTicket ? membershipProductFamilyId(sourceTicket) : "";
  const visibleFamilies = flow.purchasePurpose === "renew_same" && sourceTicket
    ? membershipPresetDefinitions.filter((family) => (
      sourceFamilyId === "coupon" ? family.id === "coupon" : ["four-week", "three-month"].includes(family.id)
    ))
    : membershipPresetDefinitions;
  return visibleFamilies.map((family) => {
    const count = distinctMembershipProductsForFamily(family.id, products).length;
    const selected = family.id === selectedFamilyId;
    return `
      <button class="purchase-family-option ${selected ? "is-selected" : ""} ${count ? "" : "is-unavailable"}" type="button" data-purchase-family="${family.id}" aria-pressed="${selected}" ${count ? "" : 'disabled aria-disabled="true" title="현재 판매 가능한 상품이 없습니다"'}>
        <strong>${escapeHtml(membershipProductFamilyDisplayLabel(family.id))}</strong><b>${count ? `${count}개` : "준비 중"}</b>
      </button>`;
  }).join("");
}

function purchaseStepOneHtml() {
  if (!membershipProductFamilyLabelsReady()) return membershipProductFamilyLabelsUnavailableHtml();
  const flow = purchaseFlowState();
  const products = membershipProducts();
  const sourceTicket = purchaseFlowSourceTicket();
  const matchingProducts = purchaseMatchingProducts(products, sourceTicket)
    .sort((left, right) => Number(left.displayOrder || 999) - Number(right.displayOrder || 999)
      || purchaseProductDisplayTitle(left).localeCompare(purchaseProductDisplayTitle(right), "ko"));
  const visibleProducts = matchingProducts;
  const renewing = flow.purchasePurpose === "renew_same" && Boolean(sourceTicket);
  return `
    <div class="purchase-family-grid" role="group" aria-label="수업 형태">${purchaseFamilyOptionsHtml(products, flow.familyId)}</div>
    ${purchaseSimpleProductFiltersHtml()}
    <div class="purchase-product-options">
      <div><strong>${renewing ? "조건 일치 상품" : "상품"}</strong><span>${visibleProducts.length}개</span></div>
      ${visibleProducts.length
    ? visibleProducts.map((product) => purchaseProductCard(product, String(product.id) === String(flow.productId))).join("")
    : distinctMembershipProductsForFamily(flow.familyId, products).length
      ? memberEmptyState({ title: "선택한 조건의 상품이 없습니다", reason: "주 횟수 또는 평일·주말 조건을 바꿔 주세요.", compact: true })
      : purchaseEmptyFamilyHtml(flow.familyId)}
    </div>`;
}

function purchasePaymentMethodOptionsHtml() {
  const selectedMethodId = normalizeSelectedPaymentMethod();
  const readyMethods = paymentMethodDefinitions
    .map((method) => paymentMethodDefinition(method.id))
    .filter((method) => isPaymentGatewayReady(method.id))
    .sort((left, right) => Number(left.displayOrder || 999) - Number(right.displayOrder || 999));
  const methodOptionHtml = (method) => {
    const selected = method.id === selectedMethodId;
    const amount = purchasePaymentAmount(purchaseFlowProduct() || {}, method.id);
    return `<button class="payment-method-option ${selected ? "is-selected" : ""}" type="button" data-select-payment-method="${method.id}" aria-pressed="${selected}"><span class="payment-method-choice-marker" aria-hidden="true"></span><span class="payment-method-option-copy"><strong>${escapeHtml(method.label)}</strong><small>${escapeHtml(method.detail)}</small></span><b class="payment-method-option-price">${escapeHtml(formatWon(amount))}</b></button>`;
  };
  const bankAvailability = (state.livePaymentOptions?.methodAvailability || [])
    .find((method) => String(method.id) === "bank_transfer");
  const bankUnavailableMessages = {
    branch_disabled: "현재 지점은 계좌이체를 사용하지 않습니다.",
    server_not_allowed: "계좌이체 운영 설정을 준비하고 있습니다.",
    bank_account_not_ready: "입금 계좌 설정이 완료되지 않았습니다.",
  };
  const bankUnavailable = !readyMethods.some((method) => method.id === "bank_transfer")
    ? `<p class="payment-method-unavailable-note" role="status">${escapeHtml(bankUnavailableMessages[bankAvailability?.reason] || "현재 계좌이체를 사용할 수 없습니다.")}</p>`
    : "";
  if (readyMethods.length) {
    const groupDefinitions = [
      { id: "easy_pay", label: "간편결제", methodIds: ["kakaopay", "tosspay", "naverpay"] },
      { id: "bank_transfer", label: "계좌이체", methodIds: ["bank_transfer"] },
      { id: "card", label: "카드 결제", methodIds: ["card"] },
    ];
    const groupedIds = new Set(groupDefinitions.flatMap((group) => group.methodIds));
    const groups = groupDefinitions.map((group) => ({
      ...group,
      methods: readyMethods.filter((method) => group.methodIds.includes(method.id)),
    }));
    const otherMethods = readyMethods.filter((method) => !groupedIds.has(method.id));
    if (otherMethods.length) groups.push({ id: "other", label: "기타 결제", methods: otherMethods });
    return groups
      .filter((group) => group.methods.length || (group.id === "bank_transfer" && bankUnavailable))
      .map((group) => `
        <section class="payment-method-group" data-payment-method-group="${group.id}" aria-labelledby="paymentMethodGroup-${group.id}">
          <h4 class="payment-method-group-title" id="paymentMethodGroup-${group.id}">${group.label}</h4>
          <div class="payment-method-group-options">${group.methods.map(methodOptionHtml).join("")}${group.id === "bank_transfer" ? bankUnavailable : ""}</div>
        </section>`)
      .join("");
  }
  return '<p class="payment-method-unavailable" role="status">온라인 결제를 준비하고 있습니다. 지금은 센터에 문의해 주세요.</p>';
}

function pairOrderSnapshot(product, method) {
  if (Number(product?.groupSize) !== 2 || isOneDayMembershipProduct(product)) return "";
  const account = state.groupAccount;
  if (!account?.id || !Array.isArray(account.members) || account.members.length !== 2) return "";
  const ids = account.members.map(m => String(m.userId || "")).sort();
  if (!ids[0] || ids[0] === ids[1]) return "";
  return {mode: membershipPricingQuote(product)?.mode || account.paymentMode,
    key: JSON.stringify([state.member?.profileId, account.id, ...ids, product.id, method, purchasePaymentAmount(product, method)])};
}
function purchaseStepThreeHtml() {
  const product = purchaseFlowProduct();
  const fullPair = Number(product?.groupSize) === 2 && !isOneDayMembershipProduct(product)
    && (membershipPricingQuote(product)?.mode || state.groupAccount?.paymentMode) === "representative";
  if (!product) return memberEmptyState({ title: "선택한 상품을 찾을 수 없습니다", reason: "상품 단계로 돌아가 다시 선택해 주세요.", compact: true });
  const method = paymentMethodDefinition(normalizeSelectedPaymentMethod());
  const flow = purchaseFlowState();
  const coupons = purchaseDiscountCoupons(product, method.id);
  if (flow.discountIssueId && !coupons.some((coupon) => String(coupon.id) === String(flow.discountIssueId))) {
    flow.discountIssueId = "";
    flow.discountSelectionMode = "auto";
  }
  const discountQuote = ensureBestPurchaseDiscountCoupon(product, method.id);
  const amount = purchasePaymentAmount(product, method.id);
  const automaticOffer = membershipPricingQuote(product)?.eligible === true;
  const groupCoupon = Number(product.groupSize) === 2 && ["coupon", "pass"].includes(String(product.productKind || product.mode));
  const paymentError = flow.paymentErrorMessage
    ? `<div class="purchase-payment-error" role="alert"><span>${escapeHtml(flow.paymentErrorMessage)}</span>${flow.paymentErrorCode === "existing_ticket_requires_explicit_renewal" ? '<button class="small-button" type="button" data-open-current-membership>현재 회원권·연장</button>' : flow.paymentErrorCode === "bank_transfer_account_lookup_failed" ? '<button class="small-button" type="button" data-retry-bank-transfer>다시 확인</button>' : ""}</div>`
    : "";
  const couponControl = automaticOffer
    ? '<p class="purchase-coupon-note">신규 첫 수업 15,000원 혜택이 자동 적용되어 다른 쿠폰과 중복되지 않습니다.</p>'
    : coupons.length
      ? `<label class="purchase-coupon-select"><span>할인 쿠폰${flow.discountSelectionMode === "auto" && discountQuote ? " · 최대 할인 자동 적용" : ""}</span><select data-select-discount-coupon><option value="">적용 안 함</option>${coupons.map((coupon) => `<option value="${escapeHtml(coupon.id)}" ${String(coupon.id) === String(flow.discountIssueId) ? "selected" : ""}>${escapeHtml(coupon.name)} · ${escapeHtml(discountCouponValueLabel(coupon))}</option>`).join("")}</select></label>`
      : "";
  return `
    <button class="purchase-payment-summary" type="button" data-open-purchase-payment-method aria-haspopup="dialog">
      <span><small>결제 방법</small><strong>${escapeHtml(method.label)}</strong></span>
      <b>${escapeHtml(formatWon(amount))}</b>
      <em>변경</em>
    </button>
    ${Number(product.groupSize) === 2 && !isOneDayMembershipProduct(product) ? `
      <section class="purchase-choice-section" aria-label="2대1 결제 범위">
        <strong>1인 ${escapeHtml(formatWon(purchasePaymentBaseAmount(product, method.id)))} · 두 사람 기본 합계 ${escapeHtml(formatWon(purchasePaymentBaseAmount(product, method.id) * 2))}</strong>
        <p>${fullPair ? "두 분 중 결제 권한이 있는 한 분이 두 사람 몫을 냅니다. 파트너의 앱 가입은 필요 없습니다." : groupPurchasePayerCount(product) === 2 ? "결제 방식을 다시 확인해 주세요." : groupCoupon ? "두 사람의 결제 확인 후 공동 쿠폰을 사용할 수 있습니다." : "두 사람의 결제 확인 후 공동 회원권과 시간표가 확정됩니다."}</p>
        ${fullPair ? '<strong>두 사람 전액 결제</strong>' : state.groupAccount?.id ? `<div class="member-group-actions">
          <button class="small-button purchase-choice ${groupPurchasePayerCount(product) === 1 ? "is-selected" : ""}" type="button" data-member-group-mode="separate" aria-pressed="${groupPurchasePayerCount(product) === 1}" ${state.groupAccount.members?.filter(m => m.appStatus === "linked").length < 2 || membershipPurchasePaymentInFlight ? "disabled" : ""}>각자 결제</button>

        </div>${state.groupAccount.members?.filter(m => m.appStatus === "linked").length < 2 ? "<p>파트너 앱 연결 전에는 각자 결제를 완료할 수 없습니다.</p>" : ""}` : "<p>결제 전에 수강 가입서와 두 사람의 회원 정보를 확인합니다.</p>"}
      </section>` : ""}
    ${couponControl}
    ${discountQuote ? `<p class="purchase-discount-result"><span>쿠폰 할인</span><strong>-${escapeHtml(formatWon(discountQuote.discountAmount))}</strong></p>` : ""}
    ${paymentError}
    <p class="purchase-policy-note">${groupCoupon ? "두 사람 몫이 확인되면 공동 쿠폰을 사용할 수 있습니다. 고정 시간은 배정되지 않으며 담당 코치의 빈 시간을 예약합니다." : Number(product.groupSize) === 2 ? "두 사람 몫이 모두 확인된 뒤 공동 회원권과 시간표를 한 번만 처리합니다. 먼저 결제한 금액은 유지됩니다." : "결제가 확인된 뒤 회원권이 생성됩니다."}</p>`;
}

function purchaseStepFourHtml() {
  const flow = purchaseFlowState();
  const product = purchaseFlowProduct();
  return `
    <article class="purchase-complete-card" role="status">
      <span aria-hidden="true">✓</span>
      <strong>${escapeHtml(flow.completionStatus || "결제 결과를 확인하고 있습니다")}</strong>
      <p>${escapeHtml(product ? purchaseProductDisplayTitle(product) : "선택 회원권")} · 회원권은 결제 검증 뒤 한 번만 생성되거나 연장됩니다.</p>
      <div>
        <button class="primary-button" type="button" data-open-current-membership>내 회원권 확인</button>
        <button class="small-button" type="button" data-view="scheduleView">시간표 보기</button>
      </div>
    </article>`;
}

function purchaseStepCanContinue() {
  const flow = purchaseFlowState();
  const product = purchaseFlowProduct();
  const purposeReady = ["renew_same", "add_coach", "new_purchase", "one_day"].includes(flow.purchasePurpose);
  if (!purposeReady || !product || !isPaymentGatewayReady(normalizeSelectedPaymentMethod())) return false;
  if (!pairRenewalGroupReady(product)) return false;
  const limited = pairKeepScopes.get(flow);
  if (limited) return samePairKeepFlow(flow, product, limited);
  const origin = purchaseFlowSourceTicket();
  if (flow.purchasePurpose === "renew_same" && origin?.productKind === "regular"
      && origin.groupSize === 2 && origin.weeklyFrequencyStatus === "snapshot_missing") return false;
  if (flow.purchasePurpose === "renew_same" && purchaseFlowSourceTicket() && flow.scheduleMode === "keep") return true;
  if (purchaseUsesFlexibleCouponSchedule(product, flow)) return purchaseFlexibleCouponCoachIsReady(product);
  const schedules = purchaseSelectedSchedules(product);
  const requiredCount = purchaseRequiredScheduleCount(product);
  const selectedWeeks = new Set(schedules.map((schedule) => purchaseWeekStartDate(schedule.lessonDate)));
  return Boolean(
    flow.coachRoleId
    && schedules.length === requiredCount
    && selectedWeeks.size === 1
    && purchaseSchedulesAvailableNow(product)
    && schedules.every((schedule) => (
      schedule.lessonDate
      && schedule.day
      && schedule.startTime
      && String(schedule.coachRoleId) === String(flow.coachRoleId)
    ))
  );
}

function purchaseSinglePageHtml() {
  const flow = purchaseFlowState();
  const product = purchaseFlowProduct();
  const sourceTicket = purchaseFlowSourceTicket();
  const keepRenewalSchedule = Boolean(
    product
    && sourceTicket
    && flow.purchasePurpose === "renew_same"
    && flow.scheduleMode === "keep"
    && membershipProductFacet(product, "productKind") !== "coupon"
  );
  const flexibleCoupon = purchaseUsesFlexibleCouponSchedule(product, flow);
  const lesson = sourceTicket ? purchaseTicketLesson(sourceTicket) : null;
  const selectedSchedules = purchaseSelectedSchedules(product);
  const selectedCoachName = flow.coachName || sourceTicket?.coach || memberScheduleTicketCoachName(sourceTicket || {}) || "";
  const scheduleSummary = keepRenewalSchedule
    ? `${memberCoachShortName(selectedCoachName || "담당 코치")} 코치 · ${lesson ? `${lesson.day || ""} ${lesson.time || ""}`.trim() : "현재 시간"} · 기존 시간 유지`
    : flexibleCoupon
      ? selectedCoachName ? `${memberCoachShortName(selectedCoachName)} 코치 · 결제 후 자유 예약` : "담당 코치를 선택해 주세요"
      : selectedSchedules.length
      ? `${memberCoachShortName(selectedCoachName || "선택한 코치")} 코치 · ${selectedSchedules.map((schedule) => `${purchaseDateLabel(schedule.lessonDate)} ${schedule.startTime}`).join(" · ")}`
      : "선생님과 시간을 선택해 주세요";
  return `
    ${purchasePurposeOptionsHtml()}
    <section class="purchase-selection-summary" aria-label="결제 선택 내용">
      <button class="purchase-selection-row" type="button" data-open-purchase-product aria-haspopup="dialog">
        <span><small>상품</small><strong>${escapeHtml(product ? purchaseProductDisplayTitle(product) : "상품을 선택해 주세요")}</strong></span><em>다시 선택</em>
      </button>
      ${product ? `<button class="purchase-selection-row" type="button" ${keepRenewalSchedule ? "data-edit-purchase-renewal-schedule" : "data-open-purchase-schedule"} aria-haspopup="dialog">
        <span><small>${flexibleCoupon ? "담당 코치" : "선생님·시간"}</small><strong>${escapeHtml(scheduleSummary)}</strong></span><em>변경</em>
      </button>
      <div class="purchase-selection-payment">${purchaseStepThreeHtml()}</div>` : ""}
    </section>`;
}

function selectPurchaseRenewalTicket(ticketId = "") {
  const flow = purchaseFlowState();
  flow.renewalTicketId = ticketId;
  selectPurchasePurpose("renew_same");
}

function restorePurchaseDataAfterFailedRefresh(previous = {}) {
  state.liveMembershipProducts = previous.products || [];
  state.livePaymentOptions = previous.paymentOptions || state.livePaymentOptions;
  state.discountCoupons = previous.discountCoupons || [];
  state.memberEnrollment = previous.memberEnrollment ?? state.memberEnrollment;
  state.membershipPricingQuotes = previous.pricingQuotes || {};
  memberPurchaseDataLoaded = previous.loaded === true;
}

async function revalidatePurchaseBeforePrepare(productId = "") {
  const flow = purchaseFlowState();
  const previousProduct = purchaseFlowProduct();
  const previousMethodId = normalizeSelectedPaymentMethod();
  const previousAmount = previousProduct ? purchasePaymentAmount(previousProduct, previousMethodId) : 0;
  const previousCouponId = String(flow.discountIssueId || "");
  const previousScheduleKeys = new Set(purchaseSelectedSchedules(previousProduct).map(purchaseScheduleKey));
  const previousData = {
    products: state.liveMembershipProducts,
    paymentOptions: state.livePaymentOptions,
    discountCoupons: state.discountCoupons,
    memberEnrollment: state.memberEnrollment,
    pricingQuotes: state.membershipPricingQuotes,
    loaded: memberPurchaseDataLoaded,
  };
  const dataReady = await ensureMembershipPurchaseData({ force: true });
  if (!dataReady) {
    restorePurchaseDataAfterFailedRefresh(previousData);
    setPurchaseRevalidationNotice("purchase_revalidation_network_failed", "상품과 가격을 다시 확인하지 못했습니다. 선택은 보존했으며 연결 후 다시 시도할 수 있습니다.");
    return false;
  }

  const currentProduct = membershipProducts().find((product) => (
    String(product.id || "") === String(productId || "")
    && isDirectPurchaseMembershipProduct(product)
  )) || null;
  if (!currentProduct) {
    flow.productId = "";
    flow.coachRoleId = "";
    flow.coachName = "";
    flow.discountIssueId = "";
    clearPurchaseSchedules();
    setPurchaseRevalidationNotice("active_product_not_found", "선택한 상품의 판매가 종료되었습니다. 상품만 다시 선택해 주세요.");
    return false;
  }

  const currentMethodId = normalizeSelectedPaymentMethod();
  if (currentMethodId !== previousMethodId) {
    flow.discountIssueId = "";
    flow.discountSelectionMode = "auto";
    setPurchaseRevalidationNotice("payment_method_not_available", "선택한 결제 방법을 현재 사용할 수 없습니다. 결제 방법만 다시 확인해 주세요.");
    return false;
  }

  if (previousCouponId && !purchaseDiscountCoupons(currentProduct, currentMethodId).some((coupon) => String(coupon.id || "") === previousCouponId)) {
    flow.discountIssueId = "";
    flow.discountSelectionMode = "manual";
    setPurchaseRevalidationNotice("discount_coupon_not_available", "선택한 쿠폰을 더 이상 사용할 수 없습니다. 쿠폰만 해제했으며 나머지 선택은 유지했습니다.");
    return false;
  }

  const currentAmount = purchasePaymentAmount(currentProduct, currentMethodId);
  if (Number(previousAmount) > 0 && Number(currentAmount) !== Number(previousAmount)) {
    setPurchaseRevalidationNotice("product_price_mismatch", `상품 가격 또는 할인이 변경되었습니다. 새 결제금액 ${formatWon(currentAmount)}을 확인한 뒤 다시 결제해 주세요.`);
    return false;
  }

  const directoryReady = await refreshPurchaseScheduleAvailability({ force: true });
  if (!directoryReady) {
    setPurchaseRevalidationNotice("purchase_directory_refresh_failed", "선생님과 시간을 다시 확인하지 못했습니다. 선택은 보존했으며 연결 후 다시 시도할 수 있습니다.");
    return false;
  }
  const sourceTicket = purchaseFlowSourceTicket();
  const keepsExistingSchedule = flow.purchasePurpose === "renew_same" && sourceTicket && flow.scheduleMode === "keep";
  const coachStillAvailable = keepsExistingSchedule || purchaseCoachOptions().some((coach) => {
    const roleId = String(coach.serverRoleId || coach.roleId || coach.id || "");
    return roleId === String(flow.coachRoleId || "") && purchaseProductAllowsCoach(currentProduct, roleId);
  });
  if (!coachStillAvailable) {
    flow.coachRoleId = "";
    flow.coachName = "";
    clearPurchaseSchedules();
    setPurchaseRevalidationNotice("approved_branch_coach_required", "선택한 코치의 예약이 중지되었습니다. 다른 코치의 시간만 다시 선택해 주세요.");
    return false;
  }

  if (!keepsExistingSchedule && !purchaseUsesFlexibleCouponSchedule(currentProduct, flow)) {
    const currentScheduleKeys = new Set(purchaseSelectedSchedules(currentProduct).map(purchaseScheduleKey));
    const removedSchedule = [...previousScheduleKeys].some((key) => !currentScheduleKeys.has(key));
    if (removedSchedule || !purchaseSchedulesAvailableNow(currentProduct)) {
      setPurchaseRevalidationNotice("purchase_slot_occupied", "선택한 시간 중 마감된 시간이 있습니다. 선택한 시간만 다시 골라 주세요.");
      return false;
    }
  }
  clearPurchasePaymentError();
  saveSnapshot();
  renderMembershipPurchaseFlow();
  return true;
}

async function applyPaymentPreparationFailure(error) {
  const code = paymentServerErrorCode(error);
  const flow = purchaseFlowState();
  const scheduleCodes = new Set([
    "purchase_slot_temporarily_held",
    "purchase_slot_outside_adjacent_anchor",
    "purchase_slot_outside_anchor_window",
    "purchase_slot_anchor_required",
    "purchase_slot_occupied",
    "purchase_slot_must_be_future",
    "purchase_slot_blocked",
    "coach_not_working",
    "lesson_time_grid_invalid",
    "purchase_slot_hold_failed",
  ]);
  if (["approved_branch_coach_required", "product_coach_sale_disabled", "purchase_coach_required"].includes(code)) {
    flow.coachRoleId = "";
    flow.coachName = "";
    clearPurchaseSchedules();
  } else if (scheduleCodes.has(code)) {
    clearPurchaseSchedules();
    await refreshPurchaseScheduleAvailability({ force: true }).catch(() => false);
  } else if (["active_product_not_found", "product_sale_feature_disabled", "product_price_not_ready"].includes(code)) {
    flow.productId = "";
    flow.coachRoleId = "";
    flow.coachName = "";
    flow.discountIssueId = "";
    clearPurchaseSchedules();
  } else if (code === "product_price_mismatch") {
    await ensureMembershipPurchaseData({ force: true }).catch(() => false);
  } else if (code.startsWith("discount_coupon_")) {
    flow.discountIssueId = "";
    flow.discountSelectionMode = "manual";
  }
  saveSnapshot();
  return code;
}

async function submitMembershipPurchaseFlow() {
  if (membershipPurchasePaymentInFlight) return;
  const product = purchaseFlowProduct();
  if (!product || !purchaseStepCanContinue()) return;
  const reviewedPair = pairOrderSnapshot(product, normalizeSelectedPaymentMethod());
  const ownsReview = state.dataMode === "live" ? memberPaymentOwner(product) : null;
  if (state.dataMode === "live" && !ownsReview?.()) return;
  membershipPurchasePaymentInFlight = true;
  renderMembershipPurchaseFlow();
  try {
    if (state.dataMode === "live") {
      const ready = await revalidatePurchaseBeforePrepare(product.id);
      if (!ownsReview()) return;
      if (!ready || !purchaseStepCanContinue()) {
        if (!purchaseFlowState().paymentErrorMessage) showToast("결제 전 최신 선택 내용을 다시 확인해 주세요.");
        return;
      }
    }
    const flow = purchaseFlowState();
    const limited = pairKeepScopes.get(flow);
    if (limited) {
      const ok = await confirmPairKeepScope(limited);
      if ((typeof ownsReview === "function" && !ownsReview()) || flow !== purchaseFlowState() || pairKeepScopes.get(flow) !== limited) return;
      if (!ok || !samePairKeepFlow(flow, purchaseFlowProduct(), limited) || !purchaseStepCanContinue()) {
        showToast("두 분의 정규 시간과 연장 조건을 다시 확인해 주세요.");
        return;
      }
    }
    await startProductPayment(product.id, { confirmedPair: reviewedPair });
  } finally {
    membershipPurchasePaymentInFlight = false;
    if ((!ownsReview || ownsReview()) && purchaseFlowState().open) renderMembershipPurchaseFlow();
  }
}

function currentWeekPendingPurchaseSchedules() {
  const week = activeMemberWeek();
  return (state.pendingPurchaseSchedules || [])
    .filter((schedule) => !schedule.lessonDate || (schedule.lessonDate >= week.startDate && schedule.lessonDate <= week.endDate))
    .sort((left, right) => `${left.lessonDate || ""} ${left.startTime || ""}`.localeCompare(`${right.lessonDate || ""} ${right.startTime || ""}`));
}

function pendingPurchaseScheduleLabel(schedule = {}) {
  const date = String(schedule.lessonDate || "");
  const time = String(schedule.startTime || "").slice(0, 5);
  const day = date ? `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일` : "선택한 날짜";
  return `${day} ${time}`.trim();
}

function publicOnboardingVisibleSlots(product = publicOnboardingProduct(), coachRoleId = "", required = 1) {
  const available = publicOnboardingAvailableSlots(product, coachRoleId);
  if (required <= 1 || available.length <= 12) return available.slice(0, 12);
  const weeks = new Map();
  available.forEach((slot) => {
    const week = purchaseWeekStartDate(slot.lessonDate);
    if (!weeks.has(week)) weeks.set(week, []);
    weeks.get(week).push(slot);
  });
  const weekSlots = [...weeks.values()].find((items) => new Set(items.map((item) => item.lessonDate)).size >= required)
    || [...weeks.values()][0]
    || [];
  const dates = new Map();
  weekSlots.forEach((slot) => {
    if (!dates.has(slot.lessonDate)) dates.set(slot.lessonDate, []);
    dates.get(slot.lessonDate).push(slot);
  });
  const visible = [];
  while (visible.length < 12 && [...dates.values()].some((items) => items.length)) {
    dates.forEach((items) => {
      if (visible.length < 12 && items.length) visible.push(items.shift());
    });
  }
  return visible;
}

function purchaseUsesFlexibleCouponSchedule(product = purchaseFlowProduct(), flow = purchaseFlowState()) {
  return Boolean(
    product
    && membershipProductFacet(product, "productKind") === "coupon"
    && flow.purchasePurpose !== "one_day"
  );
}

function purchaseFlexibleCouponCoachIsReady(product = purchaseFlowProduct()) {
  const flow = purchaseFlowState();
  const selectedRoleId = String(flow.coachRoleId || "");
  if (!selectedRoleId || !purchaseProductAllowsCoach(product, selectedRoleId)) return false;
  return purchaseCoachOptions().some((coach) => (
    String(coach.serverRoleId || coach.roleId || coach.id || "") === selectedRoleId
  ));
}
