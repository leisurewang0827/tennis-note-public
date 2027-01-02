async function previewR3SubstituteDecision(assignmentId, coachRoleId) {
  if (r3SubstituteDecisionUi.busy || effectiveSettlementPreview.loading || !adminApprovalReady() || !coachRoleId) return;
  const context = effectiveSettlementPreview.context;
  if (!effectiveSettlementPreviewContextIsCurrent(context)) return;
  const matches = effectiveSettlementPreview.results
    .filter((entry) => entry.coach.serverRoleId === coachRoleId)
    .flatMap((entry) => (entry.candidates || [])
    .filter((item) => item.id === assignmentId && entry.coach.serverRoleId === item.coachRoleId));
  const candidate = matches.length === 1 ? { ...matches[0] } : null;
  if (!candidate || candidate.branchId !== activeOperationBranchId()
    || ![candidate.originalCoachRoleId, candidate.actualCoachRoleId].includes(coachRoleId)
    || String(candidate.settlementMonth || "").slice(0, 7) !== state.billingMonth
    || String(candidate.serviceDate || "").slice(0, 7) !== state.billingMonth) return;
  const scope = Object.freeze({ branchId: candidate.branchId, coachRoleId,
    settlementMonth: candidate.settlementMonth });
  r3SubstituteDecisionUi.preview = null;
  r3SubstituteDecisionUi.context = context;
  r3SubstituteDecisionUi.scope = scope;
  r3SubstituteDecisionUi.recipient = "";
  r3SubstituteDecisionUi.operationKey = "";
  r3SubstituteDecisionUi.busy = true;
  r3SubstituteDecisionUi.message = "대타 귀속 근거를 확인하고 있습니다.";
  renderEffectiveSettlementPreview();
  try {
    if (!adminApprovalReady() || r3SubstituteDecisionUi.scope !== scope
      || effectiveSettlementPreview.context !== context || !effectiveSettlementPreviewContextIsCurrent(context)) return;
    const value = await context.client.rpc("tn_admin_preview_substitute_policy_decision", {
      target_branch_id: candidate.branchId, target_assignment_id: assignmentId,
    });
    if (r3SubstituteDecisionUi.scope !== scope || !adminApprovalReady()
      || effectiveSettlementPreview.context !== context || !effectiveSettlementPreviewContextIsCurrent(context)
      || value.branchId !== candidate.branchId
      || value.assignmentId !== assignmentId || value.lessonId !== candidate.lessonId
      || Number(value.lessonRevision) !== Number(candidate.lessonRevision)
      || value.sourceFingerprint !== candidate.sourceFingerprint
      || value.originalCoachRoleId !== candidate.originalCoachRoleId
      || value.actualCoachRoleId !== candidate.actualCoachRoleId
      || !r3SubstituteDecisionCandidate(context, value, scope)) return;
    r3SubstituteDecisionUi.preview = value;
    r3SubstituteDecisionUi.context = context;
    r3SubstituteDecisionUi.recipient = "";
    r3SubstituteDecisionUi.operationKey = "";
    r3SubstituteDecisionUi.message = value.decisionEnabled ? "원 담당 A와 실제 대타 B 중 귀속을 확인해 주세요."
      : "대타 귀속 승인 기능은 현재 OFF입니다. 운영 게이트 확인 전 저장할 수 없습니다.";
  } catch (error) {
    if (effectiveSettlementPreview.context === context && effectiveSettlementPreviewContextIsCurrent(context))
      r3SubstituteDecisionUi.message = window.TennisNoteSettlementAdjustment.effectiveError(error);
  } finally {
    r3SubstituteDecisionUi.busy = false;
    if (effectiveSettlementPreview.context === context && effectiveSettlementPreviewContextIsCurrent(context))
      renderEffectiveSettlementPreview();
  }
}

async function confirmR3SubstituteDecision(coachRoleId, assignmentId) {
  const decision = r3SubstituteDecisionUi.preview;
  const context = r3SubstituteDecisionUi.context;
  const recipient = r3SubstituteDecisionUi.recipient;
  const scope = r3SubstituteDecisionUi.scope;
  if (r3SubstituteDecisionUi.busy || !adminApprovalReady() || !decision?.decisionEnabled || decision.chosenRecipient
    || !scope || scope.coachRoleId !== coachRoleId || decision.assignmentId !== assignmentId
    || !["originalCoach", "actualCoach"].includes(recipient)
    || !r3SubstituteDecisionCandidate(context, decision)) return;
  const operationKey = r3SubstituteDecisionUi.operationKey || createAdminOperationKey("r3-substitute-decision");
  r3SubstituteDecisionUi.operationKey = operationKey;
  r3SubstituteDecisionUi.busy = true;
  renderEffectiveSettlementPreview();
  try {
    if (!adminApprovalReady() || r3SubstituteDecisionUi.scope !== scope
      || r3SubstituteDecisionUi.preview !== decision || r3SubstituteDecisionUi.context !== context
      || r3SubstituteDecisionUi.recipient !== recipient || r3SubstituteDecisionUi.operationKey !== operationKey
      || !r3SubstituteDecisionCandidate(context, decision)) return;
    const result = await context.client.rpc("tn_admin_confirm_substitute_policy_decision", {
      target_branch_id: decision.branchId, target_assignment_id: decision.assignmentId,
      expected_lesson_revision: decision.lessonRevision, expected_source_fingerprint: decision.sourceFingerprint,
      target_chosen_recipient: recipient,
      target_operation_key: operationKey,
    });
    if (r3SubstituteDecisionUi.scope !== scope
      || effectiveSettlementPreview.context !== context || !effectiveSettlementPreviewContextIsCurrent(context)
      || result?.ok !== true) return;
    r3SubstituteDecisionUi.preview = null;
    r3SubstituteDecisionUi.context = null;
    r3SubstituteDecisionUi.scope = null;
    r3SubstituteDecisionUi.recipient = "";
    r3SubstituteDecisionUi.operationKey = "";
    r3SubstituteDecisionUi.message = "대타 귀속을 기록했습니다. 서버 정산을 다시 확인합니다.";
    void refreshEffectiveSettlementPreview(effectiveSettlementPreviewSignature());
  } catch (error) {
    if (effectiveSettlementPreview.context === context && effectiveSettlementPreviewContextIsCurrent(context))
      r3SubstituteDecisionUi.message = window.TennisNoteSettlementAdjustment.effectiveError(error);
  } finally {
    r3SubstituteDecisionUi.busy = false;
    if (effectiveSettlementPreview.context === context && effectiveSettlementPreviewContextIsCurrent(context))
      renderEffectiveSettlementPreview();
  }
}

// 결제·정산 관련해 관리자가 누른 것을 처리하는 함수들.
//
// 화면을 읽고 서버를 부르고 상태를 바꾼다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

async function saveBranchPaymentAccount(options = {}) {
  const silent = options.silent === true;
  const client = window.TennisNoteDataClient;
  const branchId = activeOperationBranchId();
  const bankName = ($("#salesBranchBankName") || $("#branchBankName"))?.value.trim() || "";
  const accountNumber = ($("#salesBranchBankAccountNumber") || $("#branchBankAccountNumber"))?.value.trim() || "";
  const accountHolder = ($("#salesBranchBankAccountHolder") || $("#branchBankAccountHolder"))?.value.trim() || "";
  const transferInstructions = ($("#salesBranchBankTransferInstructions") || $("#branchBankTransferInstructions"))?.value.trim() || "";
  const enabled = ($("#salesBranchBankTransferEnabled") || $("#branchBankTransferEnabled"))?.checked === true;
  const depositDeadlineHours = Number((
    $("#salesBranchBankDepositDeadlineHours") || $("#branchBankDepositDeadlineHours")
  )?.value || 24);
  const digits = accountNumber.replace(/[^0-9]/g, "");
  if (!client?.rpc || !branchId || !adminApprovalReady()) {
    showToast("관리자 로그인과 운영 지점을 확인해 주세요");
    return false;
  }
  if (bankName.length < 2 || accountHolder.length < 2 || digits.length < 8 || digits.length > 24) {
    showToast("은행명·예금주·계좌번호를 확인해 주세요");
    return false;
  }
  if (!Number.isInteger(depositDeadlineHours) || depositDeadlineHours < 1 || depositDeadlineHours > 168) {
    showToast("입금기한은 1시간부터 168시간 사이로 입력해 주세요");
    return false;
  }
  const payload = {
    bank_name: bankName,
    account_number: accountNumber,
    account_holder: accountHolder,
    transfer_instructions: transferInstructions,
    deposit_deadline_hours: depositDeadlineHours,
    is_enabled: enabled,
    updated_at: new Date().toISOString(),
  };
  const button = $("#saveSalesBranchPaymentAccountButton") || $("#saveBranchPaymentAccountButton");
  if (button) button.disabled = true;
  try {
    const existing = String(branchPaymentAccount?.branch_id || "") === String(branchId);
    const saved = await client.rpc("tn_admin_save_branch_payment_account", {
      target_branch_id: branchId,
      target_bank_name: payload.bank_name,
      target_account_number: payload.account_number,
      target_account_holder: payload.account_holder,
      target_transfer_instructions: payload.transfer_instructions,
      target_deposit_deadline_hours: payload.deposit_deadline_hours,
      target_is_enabled: payload.is_enabled,
      target_expected_revision: existing && Number.isInteger(Number(branchPaymentAccount?.revision))
        ? Number(branchPaymentAccount.revision)
        : null,
    });
    const result = Array.isArray(saved) ? saved[0] || {} : saved || {};
    if (result.ok !== true || String(result.branchId || "") !== String(branchId)) {
      throw new Error("bank_account_write_not_confirmed");
    }
    await loadBranchPaymentAccountFromServer();
    await loadBranchSalesEffectiveOptionsFromServer();
    await loadBankNotificationStatusFromServer();
    if (!silent) {
      showToast(enabled ? "계좌이체 계좌를 서버에 저장하고 회원 결제에 표시했습니다" : "계좌를 저장하고 회원 결제 노출을 껐습니다");
    }
    return true;
  } catch (error) {
    const code = error?.payload?.code || error?.message || "server_error";
    if (String(code).includes("branch_payment_account_revision_conflict")) {
      await loadBranchPaymentAccountFromServer();
      showToast("다른 관리자가 계좌를 먼저 수정했습니다. 최신 내용을 확인하고 다시 저장해 주세요");
    } else {
      showToast(`계좌 저장 실패: ${code}`);
    }
    return false;
  } finally {
    if (button?.isConnected) button.disabled = false;
  }
}

function setProductInlineDirtyState(form, dirty = true) {
  if (!form) return;
  form.dataset.dirty = dirty ? "true" : "false";
  form.classList.toggle("is-dirty", dirty);
  form.classList.remove("is-save-error", "is-save-success");
  const message = form.querySelector(".product-inline-message");
  if (message) message.textContent = dirty ? "변경됨" : "";
  const saveAllButton = $("#saveVisibleProductRows");
  if (saveAllButton) {
    saveAllButton.hidden = !document.querySelector('[data-product-inline-form][data-dirty="true"]');
  }
}

async function saveVisibleProductRows() {
  const forms = [...document.querySelectorAll('[data-product-inline-form][data-dirty="true"]')];
  const button = $("#saveVisibleProductRows");
  if (operationsRole() !== "admin" || !forms.length) {
    showToast(forms.length ? "관리자 로그인 후 저장해 주세요." : "변경된 상품이 없습니다.");
    return;
  }
  if (button) {
    button.disabled = true;
    button.textContent = `저장 중 0/${forms.length}`;
  }
  const results = [];
  let failed = 0;
  for (let index = 0; index < forms.length; index += 1) {
    const form = forms[index];
    const result = await updateMembershipProductSetting(form.dataset.productInlineForm, { refreshAfterSave: false });
    if (result) results.push({ form, result });
    else {
      failed += 1;
      form.classList.add("is-save-error");
      const message = form.querySelector(".product-inline-message");
      if (message) message.textContent = "저장 실패";
    }
    if (button) button.textContent = `저장 중 ${index + 1}/${forms.length}`;
  }
  if (results.length) {
    const synced = await syncAdminLiveData();
    if (!synced) {
      failed += results.length;
      results.forEach(({ form }) => {
        form.classList.add("is-save-error");
        const message = form.querySelector(".product-inline-message");
        if (message) message.textContent = "서버 재확인 실패";
      });
    } else {
      results.forEach(({ form, result }) => {
        if (!savedMembershipProductMatches(result)) {
          failed += 1;
          form.classList.add("is-save-error");
          const message = form.querySelector(".product-inline-message");
          if (message) message.textContent = "저장 확인 필요";
          return;
        }
        setProductInlineDirtyState(form, false);
        form.classList.add("is-save-success");
        const message = form.querySelector(".product-inline-message");
        if (message) message.textContent = "저장 완료";
      });
    }
  }
  if (!failed) {
    renderServiceReadiness();
    showToast(`${forms.length}개 상품 저장·서버 확인 완료`);
  } else {
    showToast(`${forms.length - failed}개 저장 완료 · ${failed}개 확인 필요`);
  }
  if (button?.isConnected) {
    button.disabled = false;
    button.textContent = "현재 페이지 전체 저장";
    button.hidden = !document.querySelector('[data-product-inline-form][data-dirty="true"]');
  }
}

async function runProductBulkAction(forcedAction = "") {
  const selected = membershipProductsForActiveOperationProfile().filter((product) => selectedProductIdSet().has(String(product.id)));
  const action = forcedAction || $("#productBulkAction")?.value || "";
  if (!selected.length || !action) {
    showToast("회원권 상품과 일괄 작업을 선택해 주세요.");
    return;
  }
  const labels = {
    save: "선택 저장",
    delete: "선택 삭제",
    sale: "판매중",
    hidden: "숨김",
    consult: "상담",
  };
  const label = labels[action] || $("#productBulkAction")?.selectedOptions?.[0]?.textContent || "일괄 작업";
  if (action === "save" && operationsRole() === "admin" && operationsAccessReady()) {
    for (const product of selected) {
      const card = document.querySelector(`[data-product-card="${CSS.escape(String(product.id))}"]`);
      const issue = membershipThreeMonthPolicyIssue(card, product, true);
      if (issue) {
        showToast(issue);
        return;
      }
    }
  }
  if (!window.confirm(`${selected.length}개 상품을 '${label}' 처리할까요?`)) return;
  const button = action === "save"
    ? $("#saveSelectedProducts")
    : action === "delete"
      ? $("#deleteSelectedProducts")
      : $("#runProductBulkAction");
  if (button) button.disabled = true;
  try {
    const client = window.TennisNoteDataClient;
    if (!client?.rpc || operationsRole() !== "admin" || !operationsAccessReady()) throw new Error("admin_required");
    const branchId = activeOperationBranchId();
    if (!branchId) throw new Error("active_branch_required");
    const payload = action === "save"
      ? selected.map(membershipProductBulkSavePayload)
      : selected.map((product) => {
        const serverProduct = serverMembershipProductForDraft(product);
        if (!serverProduct?.id || String(serverProduct.branch_id || "") !== branchId) {
          throw new Error("membership_product_server_mapping_required");
        }
        return { id: serverProduct.id };
      });
    await client.rpc("tn_admin_bulk_membership_product_action", {
      target_branch_id: branchId,
      target_action: action,
      target_products: payload,
      target_reason: action === "delete" ? "관리자 회원권 상품 선택 삭제" : `관리자 회원권 상품 ${label}`,
    });
    const synced = await syncAdminLiveData();
    if (!synced) throw new Error("admin_live_refresh_failed_after_write");
    const savedIds = new Set((adminLiveDataState.products || []).map((product) => String(product.id)));
    if (action === "delete" && payload.some((item) => savedIds.has(String(item.id)))) {
      throw new Error("membership_product_delete_not_confirmed");
    }
    if (action === "save") {
      payload.forEach((item) => {
        const saved = (adminLiveDataState.products || []).find((product) => String(product.id) === String(item.id));
        if (!saved
          || saved.name !== item.name
          || Number(saved.cash_price) !== item.cashPrice
          || Number(saved.card_price) !== item.cardPrice
          || Number(saved.total_sessions) !== item.totalSessions
          || Number(saved.lesson_minutes) !== item.lessonMinutes
          || Number(saved.group_size) !== item.groupSize
          || String(saved.policy_settings?.adminSaleStatus || "") !== item.status) {
          throw new Error("membership_product_bulk_save_not_confirmed");
        }
      });
    }
    if (["sale", "hidden", "consult"].includes(action)) {
      payload.forEach((item) => {
        const saved = (adminLiveDataState.products || []).find((product) => String(product.id) === String(item.id));
        if (!saved || String(saved.policy_settings?.adminSaleStatus || "") !== action) {
          throw new Error("membership_product_status_write_not_confirmed");
        }
      });
    }
    state.selectedMembershipProductIds = [];
    saveSnapshot();
    renderServiceReadiness();
    showToast(`${selected.length}개 상품 ${label}·서버 확인 완료`);
  } catch (error) {
    const raw = `${error?.payload?.message || ""} ${error?.message || ""}`;
    showToast(raw.includes("membership_product_invalid")
      ? "선택한 상품의 필수값과 횟수·기간·가격을 확인해 주세요."
      : raw.includes("PGRST202") || raw.includes("tn_admin_bulk_membership_product_action")
        ? "회원권 다중 작업 DB 기능을 먼저 적용해 주세요."
        : "회원권 상품 다중 작업에 실패했습니다. 서버에서 변경되지 않았습니다.");
  } finally {
    if (button?.isConnected) button.disabled = false;
  }
}

async function saveRefundPolicySettings() {
  Object.assign(refundPolicySettings, normalizeRefundPolicySettings({
    penaltyRate: $("#refundPenaltyRate")?.value,
    reservationFee: $("#refundReservationFee")?.value,
    memo: $("#refundPolicyMemo")?.value,
  }));
  reflectRefundPolicyInActiveVersion();
  const syncTarget = await syncRefundPolicySettingsToServer();
  const policySyncTarget = await syncPolicyVersionsToServer();
  billingLogs.unshift(`환불정책 저장: 할인 전 원가 기준 위약금 ${refundPolicySettings.penaltyRate}%`);
  saveSnapshot();
  renderRefundPolicySettings();
  renderPolicyVersionSettings();
  showToast(syncTarget === "server" && policySyncTarget !== "blocked" ? "환불정책 서버 저장 완료" : syncTarget === "blocked" || policySyncTarget === "blocked" ? "로컬 저장 완료 · 서버 저장 확인 필요" : "환불정책 로컬 저장 완료");
}

async function resetRefundPolicySettings() {
  Object.assign(refundPolicySettings, normalizeRefundPolicySettings());
  reflectRefundPolicyInActiveVersion();
  const syncTarget = await syncRefundPolicySettingsToServer();
  const policySyncTarget = await syncPolicyVersionsToServer();
  billingLogs.unshift("환불정책 기본값 복원");
  saveSnapshot();
  renderRefundPolicySettings();
  renderPolicyVersionSettings();
  showToast(syncTarget === "blocked" || policySyncTarget === "blocked" ? "기본값 복원 완료 · 서버 저장 확인 필요" : "환불정책 기본값 복원 완료");
}

async function revokeDiscountCoupon(button) {
  const context = discountMemberIssueContext();
  if (!adminApprovalReady() || button.dataset.discountIssueContext !== context || button.disabled) return;
  const [branchId, memberId] = context.split("/");
  const client = window.TennisNoteDataClient;
  if (!client?.rpc || !branchId || !memberId) return;
  const member = $("#discountSelectedMemberName").textContent;
  if (!window.confirm(`${member}에게 발급된 ‘${button.dataset.discountIssueName}’을 회수할까요?`)) return;
  button.disabled = true;
  try {
    const result = await client.rpc("tn_admin_revoke_discount_coupon", {
      target_branch_id: branchId,
      target_member_id: memberId,
      target_issue_id: button.dataset.revokeDiscountIssue,
    });
    if (result?.status !== "cancelled") throw new Error("discount_coupon_revoke_unconfirmed");
    showToast("할인권을 회수했습니다.");
    await loadDiscountPoliciesFromServer().catch(() => false);
  } catch (error) {
    const raw = `${error?.payload?.message || ""} ${error?.message || ""}`;
    showToast(raw.includes("discount_coupon_not_revocable")
      ? "결제 진행 중이거나 이미 사용·만료된 할인권은 회수할 수 없습니다."
      : "회수 결과를 확인하지 못했습니다. 목록에서 상태를 확인해 주세요.");
  } finally {
    if (context === discountMemberIssueContext()) await loadDiscountMemberIssues();
    if (button.isConnected) button.disabled = false;
  }
}

async function issueDiscountCoupons() {
  const client = window.TennisNoteDataClient;
  const policyId = $("#discountIssuePolicy")?.value || "";
  const memberUserId = $("#discountIssueMember")?.value || "";
  const referralUserId = $("#discountIssueReferralMember")?.value || "";
  const note = $("#discountIssueNote")?.value.trim() || "";
  const status = $("#discountIssueStatus");
  const branchId = activeOperationBranchId();
  const policy = discountPolicies.find((option) => String(option.id) === policyId && option.branchId === branchId && option.status === "사용");
  const isReferral = policy?.campaignType === "referral";
  if (!client?.rpc || !adminApprovalReady() || !branchId || !policy || !memberUserId
    || (isReferral && (!referralUserId || referralUserId === memberUserId))) {
    if (status) status.textContent = "할인 정책과 발급 회원을 선택해 주세요.";
    return false;
  }
  const userIds = isReferral ? [memberUserId, referralUserId] : [memberUserId];
  const button = $("#issueDiscountCouponButton");
  if (button?.dataset.pending === "true") return false;
  if (button) {
    button.dataset.pending = "true";
    button.disabled = true;
  }
  if (status) status.textContent = "서버에 할인권을 발급하는 중입니다.";
  try {
    const response = await client.rpc("tn_admin_issue_discount_coupons", {
      target_policy_id: policyId,
      target_user_ids: userIds,
      target_note: note || null,
    });
    const result = Array.isArray(response) ? response[0] || {} : response || {};
    const issuedCount = Number(result.issuedCount ?? result.issued_count ?? 0);
    const skippedCount = Number(result.skippedCount ?? result.skipped_count ?? 0);
    const ineligibleCount = Number(result.ineligibleCount ?? result.ineligible_count ?? 0);
    const refreshConfirmed = await loadDiscountPoliciesFromServer().catch(() => false);
    await loadDiscountMemberIssues();
    const exclusionSummary = [
      skippedCount ? `중복 ${skippedCount}명 제외` : "",
      ineligibleCount ? `신규회원 아님 ${ineligibleCount}명 제외` : "",
    ].filter(Boolean).join(" · ");
    discountIssueLogs.unshift({
      id: `discount-issue-log-${Date.now()}`,
      text: `${policy?.title || "할인 쿠폰"} ${issuedCount}명 발급${exclusionSummary ? ` · ${exclusionSummary}` : ""}`,
      at: new Date().toLocaleDateString("ko-KR"),
    });
    const message = issuedCount ? `${issuedCount}명에게 발급했습니다.` : "새로 발급된 할인권이 없습니다.";
    const resultMessage = [message, exclusionSummary, !refreshConfirmed ? "정책 목록은 다시 불러와 주세요." : ""].filter(Boolean).join(" ");
    if (status) status.textContent = resultMessage;
    showToast(resultMessage);
    renderServiceReadiness();
    return true;
  } catch (error) {
    const raw = `${error?.payload?.message || ""} ${error?.message || ""}`;
    if (status) status.textContent = raw.includes("discount_coupon_recipient_invalid")
      ? "발급할 수 있는 회원인지 확인해 주세요."
      : "발급 결과를 확인하지 못했습니다. 회원 할인권 목록을 먼저 확인해 주세요.";
    return false;
  } finally {
    if (button) delete button.dataset.pending;
    renderDiscountIssueControls();
  }
}

async function createDiscountPolicy() {
  const title = $("#discountTitleInput")?.value.trim() || "";
  if (!title) {
    showToast("할인권 이름을 입력해주세요");
    return;
  }
  if (!adminApprovalReady() || !window.TennisNoteDataClient?.insertRows || !activeOperationBranchId()) {
    showToast("관리자 로그인과 운영 지점을 확인해 주세요");
    return;
  }
  const policy = normalizeDiscountPolicy({
    title,
    target: $("#discountTargetInput")?.value.trim() || "전체 회원권",
    productScope: $("#discountProductScopeInput")?.value || "all",
    campaignType: $("#discountCampaignTypeInput")?.value || "general",
    type: $("#discountTypeInput")?.value || "percent",
    value: $("#discountValueInput")?.value,
    payment: $("#discountPaymentInput")?.value || "카드/현금",
    coachPermission: $("#discountCoachPermissionInput")?.value || "코치별 지급 수량 안에서 사용",
    coachQuota: $("#discountQuotaInput")?.value,
    expiresDays: $("#discountExpiresInput")?.value,
    burden: $("#discountBurdenInput")?.value || "센터 부담",
    status: "사용",
    branchId: activeOperationBranchId(),
  });
  try {
    const inserted = await window.TennisNoteDataClient.insertRows("tn_discount_policies", discountPolicyServerPayload(policy));
    if (!inserted?.[0]?.id) throw new Error("discount_policy_write_not_confirmed");
    await loadDiscountPoliciesFromServer();
    discountIssueLogs.unshift({ id: `discount-log-${Date.now()}`, text: `${policy.title} 생성`, at: new Date().toLocaleDateString("ko-KR") });
    showToast("할인권을 서버에 생성했습니다");
  } catch (error) {
    showToast(`할인권 생성 실패: ${error?.payload?.code || error?.message || "server_error"}`);
  }
}

async function updateDiscountPolicy(policyId) {
  const card = document.querySelector(`[data-discount-card="${policyId}"]`);
  const policy = discountPolicies.find((item) => item.id === policyId);
  if (!card || !policy) return;
  const readField = (field) => card.querySelector(`[data-discount-field="${field}"]`)?.value.trim() || "";
  const nextPolicy = normalizeDiscountPolicy({
    ...policy,
    title: readField("title") || policy.title,
    target: readField("target") || policy.target,
    productScope: readField("productScope") || policy.productScope,
    campaignType: readField("campaignType") || policy.campaignType,
    type: readField("type") || policy.type,
    value: readField("value") || policy.value,
    payment: readField("payment") || policy.payment,
    coachPermission: readField("coachPermission") || policy.coachPermission,
    coachQuota: readField("coachQuota") || policy.coachQuota,
    expiresDays: readField("expiresDays") || policy.expiresDays,
    burden: readField("burden") || policy.burden,
    status: readField("status") || policy.status,
  });
  if (!adminApprovalReady() || !window.TennisNoteDataClient?.updateRows || !policy.serverUpdatedAt) {
    showToast("할인권 서버 정보를 새로고침한 뒤 다시 저장해 주세요");
    return;
  }
  try {
    const updated = await window.TennisNoteDataClient.updateRows("tn_discount_policies", {
      id: policy.id,
      branch_id: activeOperationBranchId(),
      updated_at: policy.serverUpdatedAt,
    }, discountPolicyServerPayload(nextPolicy));
    if (!updated?.length) throw new Error("discount_policy_revision_conflict");
    await loadDiscountPoliciesFromServer();
    showToast("할인권을 서버에 저장했습니다");
  } catch (error) {
    await loadDiscountPoliciesFromServer().catch(() => false);
    showToast(String(error?.message || "").includes("revision_conflict")
      ? "다른 관리자가 먼저 수정했습니다. 최신 값을 불러왔습니다."
      : `할인권 저장 실패: ${error?.payload?.code || error?.message || "server_error"}`);
  }
}

async function archiveDiscountPolicy(policyId) {
  const policy = discountPolicies.find((item) => item.id === policyId);
  const client = window.TennisNoteDataClient;
  if (!policy || !adminApprovalReady() || !client?.updateRows || !policy.serverUpdatedAt) return;
  if (!window.confirm(`${policy.title} 할인권을 보관할까요?\n기존 발급·사용 이력은 유지됩니다.`)) return;
  try {
    const updated = await client.updateRows("tn_discount_policies", {
      id: policy.id,
      branch_id: activeOperationBranchId(),
      updated_at: policy.serverUpdatedAt,
    }, { status: "archived" });
    if (!updated?.length) throw new Error("discount_policy_revision_conflict");
    await loadDiscountPoliciesFromServer();
    showToast("할인권을 보관했습니다");
  } catch (error) {
    await loadDiscountPoliciesFromServer().catch(() => false);
    showToast(`할인권 보관 실패: ${error?.payload?.code || error?.message || "server_error"}`);
  }
}

async function setGroupPaymentMode(groupAccountId, mode) {
  const account = groupAccounts.find((item) => item.id === groupAccountId);
  if (!account) return;
  const linkedMembers = account.members.filter((member) => member.appStatus === "linked");
  if (mode !== "representative" && linkedMembers.length < 2) {
    showToast("두 회원이 모두 앱에 연결된 뒤 사용할 수 있습니다");
    return;
  }
  if (account.serverAccount && window.TennisNoteDataClient?.rpc) {
    const nextPayer = linkedMembers.find((member) => member.name === account.nextPayer) || linkedMembers[0];
    try {
      await window.TennisNoteDataClient.rpc("tn_set_group_payment_mode", {
        target_group_account_id: account.id,
        target_payment_mode: mode,
        target_next_payer_user_id: mode === "separate" ? null : nextPayer?.userId || account.nextPayerUserId || null,
      });
      await syncAdminLiveData();
      showToast(`${groupPaymentModeLabel(mode)}로 변경 완료`);
    } catch (error) {
      showToast(`결제 방식 변경 실패: ${error?.payload?.code || error?.message || "server_error"}`);
    }
    return;
  }
  account.paymentMode = mode;
  if (mode !== "separate" && !linkedMembers.some((member) => member.name === account.nextPayer)) {
    account.nextPayer = linkedMembers[0]?.name || account.nextPayer;
  }
  saveSnapshot();
  renderMembers();
  showToast(`${groupPaymentModeLabel(mode)}로 변경 완료`);
}

function updateOnsitePaymentAmount() {
  const product = onsitePaymentProducts().find(({ server }) => String(server.id) === String($("#onsitePaymentProduct")?.value));
  const method = $("#onsitePaymentMethod")?.value || "bank_transfer";
  const amount = Number(method === "card" ? product?.server?.card_price : product?.server?.cash_price) || 0;
  const source = $("#onsitePaymentSourceTicket").value;
  const needsPartner = source === "new" && Number(product?.server.group_size) === 2;
  const member = $("#onsitePaymentMember").value;
  const coach = $("#onsitePaymentCoach").value;
  const ready = Boolean(member && source && product && coach && !needsPartner);
  $("#onsitePaymentAmount").value = ready ? String(Math.max(0, Math.round(amount))) : "";
  for (const id of ["Amount", "Method", "Date", "StartDate"]) $("#onsitePayment" + id).disabled = !ready;
  $("#onsitePaymentCoach").disabled = !ready || source !== "new";
  $("#onsitePaymentMessage").textContent = !member ? "수납할 회원을 선택해 주세요."
    : !source ? "첫 등록 또는 연장할 회원권을 선택해 주세요."
    : !product ? "상품 설정에서 판매 중인 회원권을 확인해 주세요."
    : needsPartner ? "2:1 첫 등록은 회원권 목록에서 파트너를 연결해 주세요."
    : !coach ? (source === "new" ? "이 지점의 승인된 담당 코치를 확인해 주세요." : "회원권 목록에서 기존 담당 코치를 확인해 주세요.")
    : "";
  $("#onsitePaymentForm button[type='submit']").disabled = !ready || $("#onsitePaymentForm").dataset.purchaseSubmitting === "true";
}

async function submitOnsitePayment(event) {
  event.preventDefault();
  const form = event.currentTarget || $("#onsitePaymentForm");
  if (!form || form.dataset.purchaseSubmitting === "true") return;
  const userId = $("#onsitePaymentMember")?.value || "";
  const sourceChoice = $("#onsitePaymentSourceTicket")?.value;
  if (!sourceChoice || (sourceChoice === "new" && $("#onsitePaymentProduct").selectedOptions[0]?.dataset.groupSize === "2")) return;
  const sourceTicketId = sourceChoice === "new" ? "" : sourceChoice;
  if (sourceTicketId) {
    const original = onsitePaymentSourceTickets().find((ticket) => ticket.serverTicketId === sourceTicketId);
    if (!original?.coachRoleId || String(original.coachRoleId) !== $("#onsitePaymentCoach").value) {
      $("#onsitePaymentMessage").textContent = "기존 담당 코치가 달라졌습니다. 회원과 회원권을 다시 선택해 주세요.";
      return;
    }
  }
  const productId = $("#onsitePaymentProduct")?.value || "";
  const coachRoleId = $("#onsitePaymentCoach")?.value || "";
  const paymentMethod = $("#onsitePaymentMethod")?.value || "";
  const paymentDate = $("#onsitePaymentDate")?.value || "";
  const paymentAmount = Number($("#onsitePaymentAmount")?.value);
  if (!["bank_transfer", "card"].includes(paymentMethod) || !userId || !productId || !coachRoleId || !paymentDate || !Number.isInteger(paymentAmount) || paymentAmount <= 0) {
    $("#onsitePaymentMessage").textContent = "회원, 회원권 상품, 담당 코치, 결제일, 실제 결제금액을 확인해 주세요.";
    reportAdminPaymentGuard("onsite_validation", "onsite_payment_required_fields");
    return;
  }
  const purchaseFormValues = onsitePurchaseIdentitySnapshot(form);
  const client = window.TennisNoteDataClient;
  const session = client.getSession?.()?.access_token;
  const branch = activeOperationBranchId();
  const current = () => client === window.TennisNoteDataClient && branch === activeOperationBranchId()
    && (!client.getSession || (session && session === client.getSession()?.access_token));
  let pending = form.onsitePending;
  let operationKey = pending?.key || createAdminOperationKey("onsite-payment");
  let recoveryKey;
  const forget = () => {
    if (recoveryKey && localStorage.getItem(recoveryKey) === operationKey) localStorage.removeItem(recoveryKey);
    delete form.onsitePending;
  };
  const submit = event.submitter || $("#onsitePaymentForm button[type='submit']");
  form.dataset.purchaseSubmitting = "true";
  submit.disabled = true;
  $("#onsitePaymentMessage").textContent = "현장결제와 회원권을 서버에 저장하고 있습니다.";
  try {
    if (!current()) throw new Error("admin_session_expired");
    if (pending && (pending.snapshot !== purchaseFormValues || pending.actor !== client.sessionSubject?.())) {
      throw new Error("onsite_payment_pending_changed");
    }
    const exactMembers = members.filter((item) => item.serverUserId === userId);
    if (exactMembers.length !== 1) throw new Error("purchase_identity_selection_changed");
    const targetRecord = {
      userId, name: exactMembers[0].name, phone: exactMembers[0].phone,
      branchId: activeOperationBranchId(), sourceTicketId: sourceTicketId || null,
      productId, coachRoleId, paymentMethod, paymentDate, paymentAmount,
      startsOn: $("#onsitePaymentStartDate")?.value || null,
      keepSchedule: Boolean($("#onsitePaymentKeepSchedule")?.checked),
    };
    // Store only a random operation handle under an opaque digest. Never persist the proof, form or session.
    if (client.getSession) {
      try {
        const actor = client.sessionSubject?.();
        if (!actor || !window.crypto?.subtle) throw new Error("missing recovery scope");
        const encoded = new TextEncoder().encode(JSON.stringify([actor, branch, userId, sourceTicketId,
          productId, coachRoleId, paymentMethod, paymentDate, paymentAmount, targetRecord.startsOn, targetRecord.keepSchedule]));
        const digest = new Uint8Array(await window.crypto.subtle.digest("SHA-256", encoded));
        recoveryKey = "tn.onsite.unresolved." + Array.from(digest, b => b.toString(16).padStart(2, "0")).join("");
        const existing = localStorage.getItem(recoveryKey);
        if (existing) {
          if (!/^[A-Za-z0-9:_-]{8,120}$/.test(existing)) throw new Error("invalid recovery handle");
          operationKey = existing;
          pending = form.onsitePending = { key: existing, snapshot: purchaseFormValues, actor };
        }
      } catch {
        throw new Error("onsite_recovery_unavailable");
      }
    }
    if (!current() || onsitePurchaseIdentitySnapshot(form) !== purchaseFormValues) throw new Error("purchase_identity_selection_changed");
    const options = { requireCurrentSession: true, retryAuth: false };
    const lookup = async () => {
      if (!current()) throw new Error("onsite_payment_write_not_confirmed");
      const receipt = normalizedRpcResult(await client.rpc("tn_admin_onsite_payment_receipt", {
        target_record: targetRecord, target_operation_key: operationKey,
      }, options));
      if (!current() || typeof receipt?.found !== "boolean") throw new Error("onsite_payment_write_not_confirmed");
      return receipt.found ? receipt : null;
    };
    let result = pending ? await lookup() : null;
    if (!result) {
      const request = {
        target_record: await confirmMemberPurchaseIdentity(form, targetRecord, [], operationKey, "onsite", purchaseFormValues),
        target_operation_key: operationKey,
      };
      if (!current() || onsitePurchaseIdentitySnapshot(form) !== purchaseFormValues) throw new Error("purchase_identity_selection_changed");
      if (recoveryKey) {
        try {
          const prior = localStorage.getItem(recoveryKey);
          if (prior && prior !== operationKey) throw new Error("another request");
          localStorage.setItem(recoveryKey, operationKey);
          if (localStorage.getItem(recoveryKey) !== operationKey) throw new Error("storage");
        } catch {
          throw new Error("onsite_recovery_unavailable");
        }
      }
      form.onsitePending = { key: operationKey, snapshot: purchaseFormValues, actor: client.sessionSubject?.() };
      try {
        result = normalizedRpcResult(await client.rpc("tn_admin_record_onsite_payment_with_identity", request, options));
      } catch (error) {
        const reason = String(error?.payload?.message || error?.message || "");
        if (/^(purchase_identity_(stale|client_update_required|proof_required|source_ticket_mismatch|onsite_payload_invalid)|source_ticket_not_found|onsite_payment_(group_partner_required|schedule_incompatible)|member_ticket_overlap_confirmation_required)$/.test(reason)) {
          forget();
          throw error;
        }
      }
      if (!result?.ok || result.operationKey !== operationKey || !result.ticketId || !result.paymentId) result = await lookup();
    }
    if (!current() || !result || (result.userId && result.userId !== userId)) throw new Error("onsite_payment_write_not_confirmed");
    if (!result?.ok) throw new Error(result?.error || "onsite_payment_not_saved");
    if (String(result.operationKey || "") !== operationKey) throw new Error("onsite_payment_operation_key_not_confirmed");
    const synced = await syncAdminLiveData(true);
    const paymentsLoaded = await loadServerPaymentsIntoBilling({ silent: true, force: true });
    const savedTicketId = String(result.ticketId || result.ticket_id || "");
    const savedPaymentId = String(result.paymentId || result.payment_id || "");
    const savedTicket = [...tickets, ...expiredTickets].find((ticket) => String(ticket.serverTicketId || "") === savedTicketId);
    const savedPayment = billings.find((payment) => String(payment.serverPaymentId || "") === savedPaymentId);
    if (!current() || !synced || !paymentsLoaded || !savedTicketId || !savedPaymentId || !savedTicket || !savedPayment
      || savedTicketId === sourceTicketId || (savedPayment.serverUserId && savedPayment.serverUserId !== userId)
      || (savedPayment.finalAmount != null && Number(savedPayment.finalAmount) !== paymentAmount)
      || (savedPayment.productId && savedPayment.productId !== productId)
      || (savedTicket.coachRoleId && savedTicket.coachRoleId !== coachRoleId)
      || String(savedPayment.ticketId || "") !== savedTicketId || savedPayment.status !== "paid") {
      throw new Error("onsite_payment_write_not_confirmed");
    }
    forget();
    if (onsitePurchaseIdentitySnapshot(form) !== purchaseFormValues) {
      $("#onsitePaymentMessage").textContent = "이전 수납의 저장을 확인했습니다. 변경한 입력은 저장하지 않았습니다.";
      return;
    }
    delete form.dataset.onsitePaymentOperationKey;
    delete form.dataset.onsitePaymentRequestFingerprint;
    closeOnsitePaymentModal();
    renderBilling();
    showToast("현장결제 기록과 회원권 발급이 저장됐습니다.");
  } catch (error) {
    const raw = String(error?.message || error?.payload?.message || "");
    if (raw.includes("onsite_recovery_unavailable")) {
      $("#onsitePaymentMessage").textContent = "중복 방지 정보를 확인하지 못했습니다. 저장하지 않았습니다. 브라우저 저장 설정과 기존 수납 내역을 확인해 주세요.";
      return;
    }
    if (form.onsitePending) {
      $("#onsitePaymentMessage").textContent = raw.includes("onsite_payment_pending_changed")
        ? "저장 확인 중인 수납이 있습니다. 이전 입력값으로 돌아가 저장 결과를 먼저 확인해 주세요."
        : "저장 여부를 확인할 수 없습니다. 창을 유지하고 같은 내용으로 다시 눌러 주세요. 기존 수납부터 조회합니다.";
      return;
    }
    if (!raw.includes("confirmation_cancelled")) reportAdminPaymentGuard("onsite_save", "onsite_payment_not_saved");
    $("#onsitePaymentMessage").textContent = raw.includes("onsite_payment_write_not_confirmed")
      ? "저장 요청은 전송됐지만 결과를 다시 확인하지 못했습니다. 입력값을 유지했으니 같은 내용으로 다시 시도해 주세요."
      : raw.includes("purchase_identity_") ? memberManagementErrorText(error)
      : raw.includes("member_ticket_overlap_confirmation_required") ? "기간이 겹치는 회원권이 있습니다. 기존 회원권의 종료일과 새 시작일을 확인해 주세요."
      : raw.includes("source_ticket_not_found")
      ? "선택한 기존 회원권을 찾지 못했습니다. 첫 회원권 등록 또는 다른 회원권을 선택해 주세요."
      : raw.includes("onsite_payment_group_partner_required")
        ? "2대1 첫 등록은 파트너 연결이 필요합니다. 회원관리에서 파트너를 먼저 연결해 주세요."
      : raw.includes("onsite_payment_schedule_incompatible")
        ? "상품 형태가 달라 기존 고정시간을 이어갈 수 없습니다. 고정시간 연장을 끄고 다시 저장해 주세요."
      : raw.includes("operation_key_reused_with_different_payload")
        ? "저장 내용이 변경됐습니다. 결제창을 닫았다가 다시 열어 주세요."
      : "저장하지 못했습니다. 회원·상품·권한을 확인해 주세요.";
  } finally {
    delete form.dataset.purchaseSubmitting;
    if (submit?.isConnected) submit.disabled = $("#onsitePaymentAmount").disabled;
  }
}

function adminPaymentCancelReady() {
  const client = window.TennisNoteDataClient;
  return Boolean(
    !adminPinNeedsSetup()
    && client?.readiness?.().ready
    && client.getSession?.()?.access_token
    && adminImportAuthState.profile?.role === "admin"
  );
}

function adminPaymentCancelBlockedMessage() {
  const client = window.TennisNoteDataClient;
  if (adminPinNeedsSetup()) return "운영 PIN을 먼저 설정해야 결제취소·환불 위험 작업을 사용할 수 있습니다.";
  if (!client?.readiness?.().ready) return "Supabase 연결값 설정 후 결제취소를 사용할 수 있습니다.";
  if (!client.getSession?.()?.access_token) return "관리자 로그인 후 결제취소할 수 있습니다.";
  if (adminImportAuthState.loading) return "관리자 권한을 확인하는 중입니다.";
  if (adminImportAuthState.user && adminImportAuthState.profile?.role !== "admin") return "관리자 권한 계정만 결제취소할 수 있습니다.";
  return "관리자 권한 확인 후 결제취소할 수 있습니다.";
}

async function executeBillingPaymentCancellation(item, reason) {
  const serverBacked = Boolean(item?.serverPaymentId);
  const localPending = item && ["check", "unverified", "failed"].includes(item.status) && !serverBacked;
  const actionLabel = ["paid", "cancel_reconcile"].includes(item.status) ? "실제 결제취소" : "결제 전 대기취소";
  const cancelAmount = paymentFullCancelAmount(item);
  if (paymentCancelInFlight.has(item.providerPaymentId)) {
    paymentCancelFlowState.message = "같은 결제의 취소 요청이 이미 처리 중입니다.";
    paymentCancelFlowState.tone = "danger";
    renderPaymentCancelModal();
    return;
  }
  if (localPending) {
    item.status = "cancelled";
    item.statusLabel = "대기취소";
    item.refundReason = reason;
    item.refundedAt = new Date().toISOString();
    billingLogs.unshift(`${item.member} ${item.item} 대기건 정리: ${reason}`);
    saveSnapshot();
    closePaymentCancelModal();
    renderAll();
    showToast("결제 대기건 정리 완료");
    return;
  }
  const client = window.TennisNoteDataClient;
  if (!client?.invokeFunction || !client.readiness?.().ready) {
    billingLogs.unshift(`${item.member} ${item.item} 취소 실패: Supabase 연결값 없음`);
    paymentCancelFlowState.message = "Supabase 연결값을 확인해 주세요.";
    paymentCancelFlowState.tone = "danger";
    renderPaymentCancelModal();
    return;
  }

  paymentCancelFlowState.submitting = true;
  paymentCancelFlowState.message = "PortOne 결제취소와 연결 회원권 비활성화를 처리하고 있습니다.";
  paymentCancelFlowState.tone = "neutral";
  item.statusLabel = "취소처리중";
  billingLogs.unshift(`${item.member} ${item.item} ${actionLabel} 요청`);
  paymentCancelInFlight.add(item.providerPaymentId);
  renderPaymentCancelModal();
  renderAll();

  try {
    const result = await client.invokeFunction("portone-payment/cancel", {
      body: {
        paymentId: item.providerPaymentId,
        amount: cancelAmount,
        reason,
        idempotencyKey: paymentCancelFlowState.idempotencyKey,
      },
    });
    if (result?.ok) {
      item.status = "cancelled";
      item.statusLabel = result.localOnly ? "대기취소" : "결제취소";
      const alreadyCancelled = result?.status === "already_cancelled";
      billingLogs.unshift(`${item.member} ${item.item} 취소 완료: ${alreadyCancelled ? "이미 취소된 결제" : result.localOnly ? "대기건 정리" : "PortOne 취소"}`);
      await loadServerPaymentsIntoBilling({ silent: true, force: true });
      paymentCancelFlowState.submitting = false;
      closePaymentCancelModal();
      showToast(alreadyCancelled ? "이미 취소 완료된 결제입니다" : result.localOnly ? "대기 결제 정리 완료" : "결제 취소 완료");
    } else {
      item.statusLabel = "취소확인필요";
      billingLogs.unshift(`${item.member} ${item.item} 취소 확인 필요: ${result?.code || "unknown"}`);
      paymentCancelFlowState.message = refundErrorText(result?.code || "provider_cancel_failed");
      paymentCancelFlowState.tone = "danger";
    }
  } catch (error) {
    const code = error?.payload?.code || error?.message || "server_error";
    item.statusLabel = "취소실패";
    billingLogs.unshift(`${item.member} ${item.item} 취소 실패: ${code}`);
    paymentCancelFlowState.message = refundErrorText(code);
    paymentCancelFlowState.tone = "danger";
  } finally {
    paymentCancelInFlight.delete(item.providerPaymentId);
    paymentCancelFlowState.submitting = false;
  }
  renderPaymentCancelModal();
  renderAll();
}


async function revokeBankNotificationDevice(deviceId = "") {
  const client = window.TennisNoteDataClient;
  if (!client?.rpc || !deviceId || !adminApprovalReady()) return false;
  if (!window.confirm("이 기기의 입금 알림 연결을 해제할까요? 다시 사용하려면 Android 앱에서 재연결해야 합니다.")) return false;
  try {
    await client.rpc("tn_admin_revoke_bank_notification_device", { target_device_id: deviceId });
    await loadBankNotificationStatusFromServer();
    showToast("입금 알림 기기 연결을 해제했습니다.");
    return true;
  } catch (error) {
    showToast(`기기 연결 해제 실패: ${error?.payload?.code || error?.message || "server_error"}`);
    return false;
  }
}

// 기존 정산 화면과 서버 계약을 재사용합니다. 실제 송금·환불은 실행하지 않습니다.
function adminR3SettlementScopeMatches(value, scope) {
  const received = value?.scope || {};
  return String(received.branchId || "") === scope.branchId
    && String(received.coachRoleId || "") === scope.coachRoleId
    && String(received.settlementMonth || "").slice(0, 10) === scope.settlementMonth;
}
function adminR3SettlementSnapshot(value = {}) {
  return value?.snapshot && typeof value.snapshot === "object" ? value.snapshot : value?.snapshotId ? value : null;
}
function adminR3SettlementHasSources(value = {}) {
  const totals = value?.totals || {};
  return [totals.paymentCount, totals.ticketCount, totals.lessonCount, totals.sessionCount, value?.lines?.length]
    .some((item) => Number(item || 0) > 0);
}
function adminR3SettlementSnapshotMatches(snapshot, preview, scope) {
  return Boolean(snapshot && preview && adminR3SettlementScopeMatches({ scope: snapshot.scope || preview.scope }, scope)
    && String(snapshot.sourceFingerprint || "") === String(preview.sourceFingerprint || "")
    && Number(snapshot.revision || 0) > 0);
}
function adminR3SettlementCurrent(requestId, signature, client, token, profileId) {
  return requestId === adminMonthlySettlementWrite.requestId
    && signature === adminSettlementHistoryScopeKey()
    && client === window.TennisNoteDataClient
    && token === (client?.getSession?.()?.access_token || "")
    && profileId === String(adminImportAuthState.profile?.id || "")
    && operationsRole() === "admin" && adminApprovalReady();
}
function adminR3SettlementEnsureOperationKeys(scope, preview) {
  const signature = `${adminSettlementHistoryScopeKey(scope)}:${preview?.sourceFingerprint || ""}`;
  const current = adminMonthlySettlementWrite;
  if (current.signature !== signature) {
    current.signature = signature;
    current.snapshotOperationKey = createAdminOperationKey("settlement-snapshot");
    current.confirmationOperationKey = createAdminOperationKey("settlement-confirm");
  }
  return { snapshot: current.snapshotOperationKey, confirmation: current.confirmationOperationKey };
}
function adminR3SettlementConfirmedMatches(value, expected, scope) {
  const snapshot = adminR3SettlementSnapshot(value);
  return String(value?.state || "").toUpperCase() === "CONFIRMED"
    && adminR3SettlementScopeMatches(value, scope)
    && String(snapshot?.snapshotId || "") === String(expected?.snapshotId || "")
    && Number(snapshot?.revision || 0) === Number(expected?.revision || 0)
    && String(snapshot?.sourceFingerprint || "") === String(expected?.sourceFingerprint || "")
    && String(value?.confirmation?.status || "").toLowerCase() === "confirmed";
}

async function previewAdminMonthlySettlement() {
  const current = adminMonthlySettlementWrite;
  const scope = adminSettlementHistoryScope();
  const client = window.TennisNoteDataClient;
  const token = client?.getSession?.()?.access_token || "";
  const profileId = String(adminImportAuthState.profile?.id || "");
  const validMonth = /^\d{4}-(0[1-9]|1[0-2])-01$/.test(scope.settlementMonth);
  const exactCoach = adminSettlementHistoryCoaches().filter((coach) => String(coach.serverRoleId) === scope.coachRoleId).length === 1;
  if (!validMonth || !scope.branchId || !scope.coachRoleId || !exactCoach || !adminSettlementHistoryAccessReady()
    || !client?.rpc || !token || !profileId) {
    current.status = "ERROR"; current.message = "관리자 잠금·지점·월·정확한 코치를 확인해 주세요.";
    renderAdminSettlementHistory(); return false;
  }
  if (current.loading || current.submitting) return false;
  const signature = adminSettlementHistoryScopeKey(scope);
  const requestId = ++current.requestId;
  const contextIsCurrent = () => adminR3SettlementCurrent(requestId, signature, client, token, profileId);
  current.status = "LOADING"; current.loading = true; current.preview = null; current.scopeState = null;
  current.message = "서버 계산 결과와 기존 확정 상태를 확인하고 있습니다.";
  current.payoutState = null; current.payoutReadValid = false;
  renderAdminSettlementHistory();
  try {
    const previewRaw = await client.rpc("tn_admin_preview_monthly_settlement_snapshot", {
      target_branch_id: scope.branchId, target_coach_role_id: scope.coachRoleId, target_month: scope.settlementMonth,
    });
    const preview = Array.isArray(previewRaw) ? previewRaw[0] || null : previewRaw;
    if (!contextIsCurrent()) return false;
    const stateRaw = await client.rpc("tn_admin_monthly_settlement_scope_state", {
      target_branch_id: scope.branchId, target_coach_role_id: scope.coachRoleId, target_month: scope.settlementMonth,
      expected_source_fingerprint: preview?.sourceFingerprint || "",
    });
    const scopeState = Array.isArray(stateRaw) ? stateRaw[0] || null : stateRaw;
    if (!contextIsCurrent()) return false;
    if (!adminR3SettlementScopeMatches(preview, scope) || !adminR3SettlementScopeMatches(scopeState, scope)) throw new Error("settlement_scope_mismatch");
    current.preview = preview; current.scopeState = scopeState;
    const snapshot = adminR3SettlementSnapshot(scopeState);
    if (String(scopeState?.state || "").toUpperCase() === "CONFIRMED" && snapshot && scopeState?.confirmation) {
      if (String(snapshot.sourceFingerprint || "") !== String(preview.sourceFingerprint || "")) {
        current.status = "STALE"; current.message = "확정 뒤 원천이 달라졌습니다. 기존 확정은 보존되며 새 확정은 차단됩니다.";
      } else {
        current.status = "CONFIRMED"; current.message = "현재 원천과 일치하는 확정 계산본입니다.";
        adminSettlementHistory.value = scopeState;
        await refreshAdminMonthlySettlementPayoutState();
      }
    } else if (!adminR3SettlementHasSources(preview)) {
      current.status = "EMPTY"; current.message = "선택한 월에 확인할 정산 원천이 없습니다.";
    } else if (snapshot && !adminR3SettlementSnapshotMatches(snapshot, preview, scope)) {
      current.status = "STALE"; current.message = "기존 계산본과 현재 원천이 다릅니다. 최신 상태를 확인해 주세요.";
    } else if (window.TennisNoteSettlementAdjustment.sourceHold(preview).hold) {
      current.status = "ERROR";
      current.message = window.TennisNoteSettlementAdjustment.sourceHold(preview).label;
    } else {
      current.status = "READY";
      current.message = snapshot ? "기존 계산본과 현재 원천이 일치합니다. 확인 후 확정할 수 있습니다." : "서버 계산 결과입니다. 확정하면 계산 원천과 합계를 보존합니다.";
      adminR3SettlementEnsureOperationKeys(scope, preview);
    }
    return true;
  } catch (_) {
    if (!contextIsCurrent()) return false;
    current.status = "ERROR"; current.message = "정산 계산 결과를 확인하지 못했습니다. 입력은 바뀌지 않았습니다.";
    return false;
  } finally {
    if (requestId === current.requestId) {
      current.loading = false;
      if (!contextIsCurrent()) { current.status = "ERROR"; current.message = "로그인 또는 조회 범위가 바뀌었습니다. 다시 확인해 주세요."; }
      renderAdminSettlementHistory();
    }
  }
}

async function confirmAdminMonthlySettlementSnapshot() {
  const current = adminMonthlySettlementWrite;
  if (current.submitting || current.loading || current.status !== "READY") return false;
  const scope = adminSettlementHistoryScope(); const preview = current.preview;
  if (window.TennisNoteSettlementAdjustment.sourceHold(preview).hold) {
    current.status = "ERROR";
    current.message = window.TennisNoteSettlementAdjustment.sourceHold(preview).label;
    renderAdminSettlementHistory();
    return false;
  }
  const client = window.TennisNoteDataClient; const token = client?.getSession?.()?.access_token || "";
  const profileId = String(adminImportAuthState.profile?.id || "");
  if (!client?.rpc || !token || !profileId || !adminSettlementHistoryAccessReady()
    || !preview || !adminR3SettlementScopeMatches(preview, scope) || !adminR3SettlementHasSources(preview)) return false;
  const keys = adminR3SettlementEnsureOperationKeys(scope, preview);
  const signature = adminSettlementHistoryScopeKey(scope); const requestId = ++current.requestId;
  const isCurrent = () => adminR3SettlementCurrent(requestId, signature, client, token, profileId);
  current.submitting = true; current.message = "월 정산 계산본을 확정하는 중입니다. 실제 송금은 하지 않습니다.";
  renderAdminSettlementHistory();
  let expectedSnapshot = null;
  try {
    const saved = adminR3SettlementSnapshot(current.scopeState);
    expectedSnapshot = adminR3SettlementSnapshotMatches(saved, preview, scope) ? saved : await client.rpc("tn_admin_create_monthly_settlement_snapshot", {
      target_branch_id: scope.branchId, target_coach_role_id: scope.coachRoleId, target_month: scope.settlementMonth,
      target_operation_key: keys.snapshot, expected_source_fingerprint: preview.sourceFingerprint,
    });
    if (!isCurrent() || !adminR3SettlementSnapshotMatches(expectedSnapshot, preview, scope)) throw new Error("snapshot_readback_mismatch");
    const response = await client.rpc("tn_admin_confirm_monthly_settlement_snapshot", {
      target_snapshot_id: expectedSnapshot.snapshotId, target_branch_id: scope.branchId, target_coach_role_id: scope.coachRoleId,
      target_month: scope.settlementMonth, expected_snapshot_revision: Number(expectedSnapshot.revision),
      expected_source_fingerprint: expectedSnapshot.sourceFingerprint, target_operation_key: keys.confirmation,
    });
    if (!isCurrent() || !adminR3SettlementConfirmedMatches(response, expectedSnapshot, scope)) throw new Error("confirmation_response_mismatch");
    const readRaw = await client.rpc("tn_admin_monthly_settlement_scope_state", {
      target_branch_id: scope.branchId, target_coach_role_id: scope.coachRoleId, target_month: scope.settlementMonth,
      expected_source_fingerprint: expectedSnapshot.sourceFingerprint,
    });
    const readback = Array.isArray(readRaw) ? readRaw[0] || null : readRaw;
    if (!isCurrent() || !adminR3SettlementConfirmedMatches(readback, expectedSnapshot, scope)) throw new Error("confirmation_readback_mismatch");
    current.scopeState = readback; current.status = "CONFIRMED"; current.message = "월 정산 확정 계산본을 서버에서 확인했습니다. 실제 송금은 아닙니다.";
    adminSettlementHistory.value = readback;
    await refreshAdminMonthlySettlementPayoutState();
    return true;
  } catch (_) {
    if (!isCurrent()) return false;
    try {
      const raw = await client.rpc("tn_admin_monthly_settlement_scope_state", {
        target_branch_id: scope.branchId, target_coach_role_id: scope.coachRoleId, target_month: scope.settlementMonth,
        expected_source_fingerprint: expectedSnapshot?.sourceFingerprint || preview.sourceFingerprint,
      });
      const recovered = Array.isArray(raw) ? raw[0] || null : raw;
      if (isCurrent() && expectedSnapshot && adminR3SettlementConfirmedMatches(recovered, expectedSnapshot, scope)) {
        current.scopeState = recovered; current.status = "CONFIRMED"; current.message = "응답 후 서버 확정을 재조회했습니다. 실제 송금은 아닙니다.";
        adminSettlementHistory.value = recovered; await refreshAdminMonthlySettlementPayoutState(); return true;
      }
    } catch (_) { /* no write retry; leave the action visibly unresolved */ }
    current.status = "ERROR"; current.message = "확정 결과를 재조회하지 못했습니다. 쓰기 재시도 없이 최신 상태를 다시 확인해 주세요.";
    return false;
  } finally {
    if (requestId === current.requestId) { current.submitting = false; renderAdminSettlementHistory(); }
  }
}

function adminR3PayoutBaseMatches(value, scope, expectedSnapshot) {
  const snapshot = adminR3SettlementSnapshot(value);
  return adminR3SettlementScopeMatches(value, scope)
    && String(snapshot?.snapshotId || "") === String(expectedSnapshot?.snapshotId || "")
    && Number(snapshot?.revision || 0) === Number(expectedSnapshot?.revision || 0)
    && String(snapshot?.sourceFingerprint || "") === String(expectedSnapshot?.sourceFingerprint || "");
}
function adminR3PayoutEvent(value, opHash, type, targetEventId = "", expectedSource = null) {
  return (value?.payout?.events || []).find((event) => event.operationKeyHash === opHash && event.eventType === type
    && (!targetEventId || event.reversalOfEventId === targetEventId)
    && (!expectedSource || (String(event.snapshotId || "") === String(expectedSource.snapshotId || "")
      && Number(event.snapshotRevision || 0) === Number(expectedSource.snapshotRevision || 0)
      && String(event.sourceFingerprint || "") === String(expectedSource.sourceFingerprint || "")
      && Number(event.amount || 0) === Number(expectedSource.amount || 0)))) || null;
}
function adminR3PayoutEventMatchesSnapshot(event, snapshot) {
  return Boolean(event && snapshot
    && String(event.snapshotId || "") === String(snapshot.snapshotId || "")
    && Number(event.snapshotRevision || 0) === Number(snapshot.revision || 0)
    && String(event.sourceFingerprint || "") === String(snapshot.sourceFingerprint || ""));
}
async function adminR3PayoutOperationHash(key) {
  if (!window.crypto?.subtle || !window.TextEncoder) throw new Error("payout_readback_hash_unavailable");
  const digest = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(key || "")));
  return Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, "0")).join("");
}
async function refreshAdminMonthlySettlementPayoutState() {
  const current = adminMonthlySettlementWrite; const scope = adminSettlementHistoryScope();
  const expected = adminR3SettlementSnapshot(current.scopeState); const client = window.TennisNoteDataClient;
  const token = client?.getSession?.()?.access_token || ""; const signature = adminSettlementHistoryScopeKey(scope);
  const profileId = String(adminImportAuthState.profile?.id || "");
  const exactCoachCount = () => adminSettlementHistoryCoaches().filter((coach) => String(coach.serverRoleId) === scope.coachRoleId).length;
  if (!expected || current.status !== "CONFIRMED" || current.payoutLoading || !client?.rpc || !token || !profileId
    || operationsRole() !== "admin" || !adminSettlementHistoryAccessReady() || !adminApprovalReady() || exactCoachCount() !== 1) return false;
  const requestId = ++current.payoutRequestId; current.payoutLoading = true; current.payoutMessage = "수동 기록 상태를 확인하고 있습니다.";
  renderAdminSettlementHistory();
  const expectedSnapshotId = String(expected.snapshotId || "");
  const expectedRevision = Number(expected.revision || 0);
  const expectedFingerprint = String(expected.sourceFingerprint || "");
  const isCurrent = () => requestId === current.payoutRequestId && signature === adminSettlementHistoryScopeKey()
    && client === window.TennisNoteDataClient && token === (client?.getSession?.()?.access_token || "")
    && profileId === String(adminImportAuthState.profile?.id || "") && operationsRole() === "admin"
    && adminSettlementHistoryAccessReady() && adminApprovalReady() && exactCoachCount() === 1
    && current.status === "CONFIRMED"
    && String(adminR3SettlementSnapshot(current.scopeState)?.snapshotId || "") === expectedSnapshotId
    && Number(adminR3SettlementSnapshot(current.scopeState)?.revision || 0) === expectedRevision
    && String(adminR3SettlementSnapshot(current.scopeState)?.sourceFingerprint || "") === expectedFingerprint;
  try {
    const raw = await window.TennisNoteSettlementAdjustment.readUnpaidState(client, scope);
    const result = Array.isArray(raw) ? raw[0] || null : raw;
    if (!isCurrent() || !adminR3PayoutBaseMatches(result, scope, expected)) throw new Error("payout_scope_mismatch");
    current.payoutState = result; current.payoutReadValid = true; current.payoutUncertain = false; current.payoutMessage = "";
    return true;
  } catch (_) {
    if (isCurrent()) { current.payoutReadValid = false; current.payoutMessage = "수동 기록 상태를 확인하지 못했습니다. 기록 상태는 이전 값으로 보존했습니다."; }
    return false;
  } finally { if (requestId === current.payoutRequestId) { current.payoutLoading = false; renderAdminSettlementHistory(); } }
}
function adminR3EnsurePayoutOperation(kind, signature) {
  const current = adminMonthlySettlementWrite; const reverse = kind === "reverse";
  const sigField = reverse ? "payoutReverseOperationSignature" : "payoutOperationSignature";
  const keyField = reverse ? "payoutReverseOperationKey" : "payoutOperationKey";
  const exact = `${kind}:${signature}`;
  if (current[sigField] !== exact || !current[keyField]) {
    current[sigField] = exact; current[keyField] = createAdminOperationKey(reverse ? "settlement-payout-reverse" : "settlement-payout-record");
  }
  return current[keyField];
}
async function recordAdminMonthlySettlementPayout() {
  if (adminMonthlySettlementWrite.payoutState?.adjustment?.head) return false; // Shared adjusted-head handler is authoritative.
  const current = adminMonthlySettlementWrite;
  if (current.payoutSubmitting || current.payoutLoading || current.payoutUncertain) return false;
  const scope = adminSettlementHistoryScope(); const snapshot = adminR3SettlementSnapshot(current.scopeState);
  const payout = current.payoutState?.payout; const date = String($("#adminR3PayoutDate")?.value || "");
  const method = String($("#adminR3PayoutMethod")?.value || ""); const amount = Number(snapshot?.totals?.totalSettlementAmount || 0);
  if (!current.payoutReadValid || current.status !== "CONFIRMED" || !adminR3PayoutBaseMatches(current.payoutState, scope, snapshot)
    || current.scopeState?.confirmation?.status !== "confirmed" || current.scopeState?.reconciliation?.status !== "acknowledged"
    || payout?.recordingEnabled !== true || payout?.activeRecord || !amount || !/^\d{4}-\d{2}-\d{2}$/.test(date)
    || !["bank_transfer", "cash", "other_manual"].includes(method) || operationsRole() !== "admin" || !adminApprovalReady()) return false;
  const opKey = adminR3EnsurePayoutOperation("record", [adminSettlementHistoryScopeKey(scope), snapshot.snapshotId, snapshot.revision, snapshot.sourceFingerprint, date, method, amount].join(":"));
  const client = window.TennisNoteDataClient; const token = client?.getSession?.()?.access_token || "";
  const profileId = String(adminImportAuthState.profile?.id || ""); const signature = adminSettlementHistoryScopeKey(scope);
  const requestId = ++current.payoutRequestId;
  const isCurrent = () => requestId === current.payoutRequestId && signature === adminSettlementHistoryScopeKey()
    && client === window.TennisNoteDataClient && token === (client?.getSession?.()?.access_token || "")
    && profileId === String(adminImportAuthState.profile?.id || "") && operationsRole() === "admin" && adminApprovalReady();
  if (!isCurrent()) return false;
  current.payoutSubmitting = true; current.payoutUncertain = false; current.payoutMessage = "지급 기록 확인 정보를 준비하고 있습니다.";
  renderAdminSettlementHistory();
  let hash = ""; let writeAttempted = false;
  try {
    hash = await adminR3PayoutOperationHash(opKey);
    if (!isCurrent()) return false;
    current.payoutMessage = "지급 기록을 저장합니다. 실제 송금은 하지 않습니다."; renderAdminSettlementHistory();
    writeAttempted = true;
    const responseRaw = await client.rpc("tn_admin_record_monthly_settlement_payout", {
      target_branch_id: scope.branchId, target_coach_role_id: scope.coachRoleId, target_month: scope.settlementMonth,
      target_snapshot_id: snapshot.snapshotId, expected_snapshot_revision: snapshot.revision,
      expected_source_fingerprint: snapshot.sourceFingerprint, target_paid_on: date, target_payment_method: method, target_operation_key: opKey,
    });
    if (!isCurrent()) return false;
    const response = Array.isArray(responseRaw) ? responseRaw[0] || null : responseRaw;
    const raw = await client.rpc("tn_monthly_settlement_payout_state", {
      target_branch_id: scope.branchId, target_coach_role_id: scope.coachRoleId, target_month: scope.settlementMonth,
    });
    const readback = Array.isArray(raw) ? raw[0] || null : raw; const event = adminR3PayoutEvent(readback, hash, "payout_recorded");
    if (!isCurrent() || !adminR3PayoutBaseMatches(readback, scope, snapshot) || !event || !adminR3PayoutEventMatchesSnapshot(event, snapshot) || event.reversed
      || String(response?.payoutEventId || "") !== String(event.eventId || "")
      || String(readback?.payout?.activeRecord?.eventId || "") !== String(event.eventId || "")
      || Number(event.amount || 0) !== amount || String(event.paidOn || "") !== date || String(event.paymentMethod || "") !== method) throw new Error("payout_record_readback_mismatch");
    current.payoutState = readback; current.payoutReadValid = true; current.payoutUncertain = false;
    current.payoutMessage = "전액 수동 기록을 확인했습니다. 실제 송금 완료를 의미하지 않습니다."; return true;
  } catch (_) {
    if (!isCurrent()) return false;
    if (!writeAttempted) { current.payoutMessage = "요청 확인 정보를 준비하지 못해 기록을 보내지 않았습니다."; return false; }
    current.payoutUncertain = true;
    try {
      const raw = await client.rpc("tn_monthly_settlement_payout_state", { target_branch_id: scope.branchId, target_coach_role_id: scope.coachRoleId, target_month: scope.settlementMonth });
      const readback = Array.isArray(raw) ? raw[0] || null : raw; if (!isCurrent() || !adminR3PayoutBaseMatches(readback, scope, snapshot)) throw new Error("payout_uncertain_scope_mismatch");
      current.payoutState = readback; current.payoutReadValid = true; const event = adminR3PayoutEvent(readback, hash, "payout_recorded");
      if (event && adminR3PayoutEventMatchesSnapshot(event, snapshot) && !event.reversed && String(readback?.payout?.activeRecord?.eventId || "") === String(event.eventId || "")
        && Number(event.amount || 0) === amount && String(event.paidOn || "") === date && String(event.paymentMethod || "") === method) {
        current.payoutUncertain = false; current.payoutMessage = "응답 후 서버 기록을 확인했습니다. 실제 송금은 아닙니다."; return true;
      }
      current.payoutUncertain = false; current.payoutMessage = "최신 기록을 확인했습니다. 새 기록 전에 상태를 검토해 주세요.";
    } catch (_) { if (!isCurrent()) return false; current.payoutReadValid = false; current.payoutUncertain = true; current.payoutMessage = "저장 결과를 확인하지 못했습니다. 새 기록은 다시 확인할 때까지 잠겨 있습니다."; }
    return false;
  } finally { if (requestId === current.payoutRequestId) { current.payoutSubmitting = false; renderAdminSettlementHistory(); } }
}
async function reverseAdminMonthlySettlementPayout() {
  const current = adminMonthlySettlementWrite; if (current.payoutSubmitting || current.payoutLoading || current.payoutUncertain) return false;
  const scope = adminSettlementHistoryScope(); const active = current.payoutState?.payout?.activeRecord;
  const snapshot = adminR3SettlementSnapshot(current.scopeState); const reason = String($("#adminR3PayoutReverseReason")?.value || "");
  if (!current.payoutReadValid || !active || !["duplicate_record", "wrong_date", "wrong_method", "other_recording_error"].includes(reason)
    || current.status !== "CONFIRMED" || !snapshot || !adminR3PayoutBaseMatches(current.payoutState, scope, snapshot)
    || current.payoutState?.payout?.recordingEnabled !== true || operationsRole() !== "admin" || !adminApprovalReady()) return false;
  const opKey = adminR3EnsurePayoutOperation("reverse", [adminSettlementHistoryScopeKey(scope), active.snapshotId, active.snapshotRevision, active.sourceFingerprint, active.eventId, reason].join(":"));
  const client = window.TennisNoteDataClient; const token = client?.getSession?.()?.access_token || "";
  const profileId = String(adminImportAuthState.profile?.id || ""); const signature = adminSettlementHistoryScopeKey(scope); const requestId = ++current.payoutRequestId;
  const isCurrent = () => requestId === current.payoutRequestId && signature === adminSettlementHistoryScopeKey() && client === window.TennisNoteDataClient
    && token === (client?.getSession?.()?.access_token || "") && profileId === String(adminImportAuthState.profile?.id || "")
    && operationsRole() === "admin" && adminApprovalReady();
  current.payoutSubmitting = true; current.payoutUncertain = false; current.payoutMessage = "정정 요청 확인 정보를 준비하고 있습니다.";
  renderAdminSettlementHistory(); let hash = ""; let writeAttempted = false;
  try {
    hash = await adminR3PayoutOperationHash(opKey); if (!isCurrent()) return false;
    current.payoutMessage = "지급 기록을 정정하고 있습니다. 금융 거래는 실행하지 않습니다."; renderAdminSettlementHistory(); writeAttempted = true;
    const responseRaw = await client.rpc("tn_admin_reverse_monthly_settlement_payout", {
      target_branch_id: scope.branchId, target_coach_role_id: scope.coachRoleId, target_month: scope.settlementMonth,
      target_snapshot_id: active.snapshotId, expected_snapshot_revision: Number(active.snapshotRevision),
      expected_source_fingerprint: active.sourceFingerprint, target_payout_event_id: active.eventId, target_reason: reason, target_operation_key: opKey,
    });
    if (!isCurrent()) return false;
    const response = Array.isArray(responseRaw) ? responseRaw[0] || null : responseRaw;
    const raw = await window.TennisNoteSettlementAdjustment.readUnpaidState(client, scope);
    const readback = Array.isArray(raw) ? raw[0] || null : raw;
    const event = adminR3PayoutEvent(readback, hash, "payout_record_reversed", active.eventId, active);
    if (!isCurrent() || !adminR3PayoutBaseMatches(readback, scope, snapshot) || !event || String(response?.payoutEventId || "") !== String(event.eventId || "")) throw new Error("payout_reversal_readback_mismatch");
    current.payoutState = readback; current.payoutReadValid = true; current.payoutUncertain = false; current.payoutMessage = "기록 정정을 확인했습니다. 환불·송금은 실행하지 않았습니다.";
    current.payoutOperationSignature = ""; current.payoutOperationKey = ""; return true;
  } catch (_) {
    if (!isCurrent()) return false;
    if (!writeAttempted) { current.payoutMessage = "정정 확인 정보를 준비하지 못해 요청을 보내지 않았습니다."; return false; }
    current.payoutUncertain = true;
    try {
      const raw = await window.TennisNoteSettlementAdjustment.readUnpaidState(client, scope);
      const readback = Array.isArray(raw) ? raw[0] || null : raw; const event = adminR3PayoutEvent(readback, hash, "payout_record_reversed", active.eventId, active);
      if (!isCurrent() || !adminR3PayoutBaseMatches(readback, scope, snapshot)) throw new Error("payout_reversal_uncertain_scope_mismatch");
      current.payoutState = readback; current.payoutReadValid = true;
      if (event) { current.payoutUncertain = false; current.payoutMessage = "응답 후 정정 기록을 확인했습니다. 실제 금융 거래는 아닙니다."; current.payoutOperationSignature = ""; current.payoutOperationKey = ""; return true; }
      current.payoutUncertain = false; current.payoutMessage = "최신 기록을 확인했습니다. 정정 결과를 검토해 주세요.";
    } catch (_) { if (!isCurrent()) return false; current.payoutReadValid = false; current.payoutUncertain = true; current.payoutMessage = "정정 결과를 확인하지 못했습니다. 다시 확인할 때까지 정정은 잠겨 있습니다."; }
    return false;
  } finally { if (requestId === current.payoutRequestId) { current.payoutSubmitting = false; renderAdminSettlementHistory(); } }
}
