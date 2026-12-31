// 결제·정산 값 계산. 순수 함수만 둔다.
// app.js 에서 본문 그대로 옮겨왔다. adminLocalDateKey 는 values.js 에 있다.

function billingEffectiveDate(item = {}) {
  const candidates = [
    item.paidAt,
    item.paid_at,
    item.verifiedAt,
    item.verified_at,
    item.requestedAt,
    item.requested_at,
    item.createdAt,
    item.created_at,
  ];
  for (const value of candidates) {
    const text = String(value || "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
    const parsed = Date.parse(text);
    if (Number.isFinite(parsed)) return adminLocalDateKey(new Date(parsed));
    if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  }
  return "";
}

function billingMatchesMonth(item, month) {
  if (!month) return true;
  return billingIncludedInRevenue(item) && billingEffectiveMonth(item) === month;
}


function billingIncludedInRevenue(item = {}) {
  return String(item.revenueAttributionStatus || item.revenue_attribution_status || "included") === "included";
}

function billingEffectiveMonth(item = {}) {
  const revenueMonth = String(item.revenueMonth || item.revenue_month || "").slice(0, 7);
  return /^\d{4}-\d{2}$/.test(revenueMonth) ? revenueMonth : billingEffectiveDate(item).slice(0, 7);
}
// 비공개 원본의 확정 이력 검증기. 금액 재계산·확정·응답·지급은 하지 않습니다.
function adminHistoryScopeMatches(value, scope = adminSettlementHistoryScope()) {
  const received = value?.scope || {};
  return String(received.branchId || "") === scope.branchId
    && String(received.coachRoleId || "") === scope.coachRoleId
    && String(received.settlementMonth || "").slice(0, 10) === scope.settlementMonth;
}

function adminHistoryPayloadIsExact(value, scope = adminSettlementHistoryScope()) {
  if (!value || typeof value !== "object" || Array.isArray(value) || !adminHistoryScopeMatches(value, scope)) return false;
  const remoteState = String(value.state || "").toUpperCase();
  if (remoteState === "EMPTY") {
    return value.snapshot == null && value.confirmation == null && value.reconciliation == null;
  }
  if (!["PENDING", "ACKNOWLEDGED", "DISPUTED"].includes(remoteState)) return false;
  const snapshot = value.snapshot || {};
  const confirmation = value.confirmation || {};
  const reconciliation = value.reconciliation;
  const totals = snapshot.totals || {};
  const displayedTotalsAreExact = [
    totals.settledSessions,
    totals.settledMinutes,
    totals.totalSettlementAmount,
  ].every((item) => typeof item === "number" && Number.isFinite(item) && item >= 0);
  const exactSnapshot = Boolean(
    snapshot.snapshotId
    && Number.isInteger(snapshot.revision)
    && snapshot.revision > 0
    && String(snapshot.status || "").toLowerCase() === "calculated"
    && ["r3_monthly_settlement_v1", "r3_effective_settlement_v2"].includes(String(snapshot.calculationVersion || ""))
    && /^[0-9a-f]{64}$/i.test(String(snapshot.sourceFingerprint || ""))
    && displayedTotalsAreExact
    && confirmation.confirmationId
    && String(confirmation.status || "").toLowerCase() === "confirmed"
    && String(confirmation.confirmationVersion || "") === "r3_monthly_settlement_confirmation_v1"
    && !Number.isNaN(Date.parse(String(confirmation.confirmedAt || "")))
  );
  if (!exactSnapshot) return false;
  if (remoteState === "PENDING") return reconciliation == null;
  const responseReason = normalizeAdminHistoryReason(reconciliation?.reason || "");
  const responseIsExact = remoteState === "ACKNOWLEDGED"
    ? !responseReason
    : !adminHistoryReasonError(responseReason);
  return Boolean(
    reconciliation?.reconciliationId
    && String(reconciliation.status || "").toUpperCase() === remoteState
    && String(reconciliation.responseVersion || "") === "r3_monthly_settlement_coach_reconciliation_v1"
    && !Number.isNaN(Date.parse(String(reconciliation.respondedAt || "")))
    && responseIsExact
  );
}

function adminHistoryReasonError(value = "") {
  const reason = normalizeAdminHistoryReason(value);
  const length = Array.from(reason).length;
  if (length < 2 || length > 240) return "이의 사유를 2~240자로 입력해 주세요.";
  if (
    /[<>\u0000-\u001F\u007F]/.test(reason)
    || reason.includes("@")
    || /(?:https?:\/\/|www\.|javascript:|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.test(reason)
    || /\d(?:[\s().+\-]*\d){6,}/.test(reason)
  ) return "개인정보나 연락처·링크를 제외하고 확인할 항목만 적어 주세요.";
  return "";
}

function normalizeAdminHistoryReason(value = "") {
  return String(value || "")
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function adminSettlementHistoryScope() {
  return { branchId: String(activeOperationBranchId() || ""), coachRoleId: String(adminSettlementHistory.coachRoleId || ""), settlementMonth: `${state.billingMonth}-01` };
}

// The current policy RPC only accepts approved, employed roles. Historical confirmations keep their own scope.
function adminLiveSettlementRole(coach) {
  return Boolean(coach.serverRoleId && coach.branchId === activeOperationBranchId()
    && coach.status === "active" && coach.approvalStatus === "approved"
    && coach.employmentStatus === "active" && !coach.archivedAt && !coach.deletedAt);
}

function adminLiveSettlementCoaches() {
  return operationBranchCoaches().filter(adminLiveSettlementRole);
}

function adminSettlementHistoryCoaches() {
  const branchId = activeOperationBranchId();
  const entries = operationBranchCoaches().filter((coach) => coach.serverRoleId && coach.branchId === branchId && coach.status !== "inactive");
  if (new Set(entries.map((coach) => String(coach.serverRoleId))).size !== entries.length) return [];
  return entries.map((coach) => !coach.archivedAt && coach.employmentStatus !== "archived" ? coach
    : { ...coach, name: (coach.name || "코치") + " (보관)" });
}

function adminSettlementHistoryScopeKey(scope = adminSettlementHistoryScope()) {
  return [scope.branchId, scope.coachRoleId, scope.settlementMonth].join(":");
}

function adminSettlementHistoryPayloadIsExact(value, scope) {
  if (value?.ok !== true || !adminHistoryScopeMatches(value, scope)) return false;
  if (value.state === "EMPTY") return value.snapshot == null && value.confirmation == null && value.reconciliation == null;
  // 계산만 된 스냅샷은 확정 이력으로 표시하지 않습니다.
  if (value.state === "CALCULATED") return value.confirmation == null && value.reconciliation == null;
  if (value.state !== "CONFIRMED") return false;
  const responseState = value.reconciliation == null ? "PENDING" : String(value.reconciliation.status || "").toUpperCase();
  return adminHistoryPayloadIsExact({ ...value, state: responseState }, scope);
}

// A17. Read model only. Never infer a payer from a name, a ticket, or the group price.
function deskPaymentFacts(item) {
  const amount = deskReceiptAmount(item);
  const returned = Number(item.refundedAmount ?? 0);
  const status = item.status;
  const valid = Number.isSafeInteger(amount) && amount >= 0 && Number.isSafeInteger(returned)
    && returned >= 0 && returned <= amount;
  const pending = ["refund_manual_pending", "refund_processing", "refund_reconcile", "cancel_reconcile"].includes(status)
    || ["processing", "reconcile_required"].includes(item.refundStatus);
  if (status === "cancelled") return { label:"취소 완료", net:0 };
  if (pending) return { label:status === "refund_manual_pending" ? "환불 송금 대기"
    : status.endsWith("reconcile") || item.refundStatus === "reconcile_required" ? "취소·환불 결과 확인" : "환불 처리 중", net:null };
  if (item.refundStatus === "failed") return { label:"환불 결과 확인 필요", net:null };
  if (item.deskRefundUnknown && (status === "paid" || status === "refunded"))
    return { label:"환불액 확인 필요", net:null };
  if (status === "refunded" || (status === "paid" && returned > 0)) {
    if (!valid || !returned) return { label:"환불액 확인 필요", net:null };
    return { label:returned === amount ? "전액 환불" : "부분 환불", net:amount - returned };
  }
  if (status === "paid") return { label:valid ? "수납 완료" : "수납액 확인 필요", net:valid ? amount : null };
  if (item.bankTransferState === "confirmation_failed") return { label:"입금 확인 · 발급 확인 필요", net:null };
  if (item.approvalPending || item.bankTransferState === "confirming" || ["check","unverified"].includes(status))
    return { label:"수납 확인 중", net:null };
  return { label:["draft","server_ready"].includes(status) ? "미수 · 납부 대기" : "수납 미확정", net:null };
}

function deskReceiptAmount(item) {
  if (item.deskOrderUnknown) return null;
  // Before confirmation the desk checks the requested amount, even for a zero placeholder.
  if (item.deskZeroFinalAmount === true && !["server_ready","draft","check","unverified","failed"].includes(item.status)) return 0;
  const raw = item.finalAmount ?? item.amount;
  if (typeof raw !== "number" && !(typeof raw === "string" && /^\d+$/.test(raw.trim()))) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function deskReceiptExportRows(scoped = []) {
  const header = ["회원명","항목","주문금액","수단","상태","확인된 순수납"];
  const read = deskPaymentState807();
  if ((read !== "rows" && read !== "empty") || !deskCan("sales.total")) {
    return [["수납 조회 권한 또는 최신 내역 확인 필요"]];
  }
  if (read === "empty") return [header];
  const rows = deskLedger(scoped).map(({item,label,net,conflict}) => {
    if (conflict) return ["","","","","내역 불일치 · 다시 확인",""];
    return [item.member,item.item,deskReceiptAmount(item) ?? "확인 필요",
      paymentMethodLabel(item.method),label,net ?? ""];
  });
  return [header, ...rows];
}

function deskLedgerKey(item) {
  const id = item.serverPaymentId || item.providerPaymentId;
  return id ? JSON.stringify([item.branchId, item.serverPaymentId ? "local" : "provider", id]) : item;
}

// A paid row can be repeated by multiple projections. A conflicting copy stays unresolved.
function deskLedger(items) {
  const seen = new Map();
  for (const item of items) {
    const key = deskLedgerKey(item);
    const previous = seen.get(key);
    if (!previous) seen.set(key,{ item, ...deskPaymentFacts(item) });
    else if (previous.item.serverUserId !== item.serverUserId || previous.item.purchaseGroupKey !== item.purchaseGroupKey ||
      previous.item.status !== item.status || previous.item.ticketId !== item.ticketId ||
      (item.status === "paid" && (deskReceiptAmount(previous.item) !== deskReceiptAmount(item) ||
        billingIncludedInRevenue(previous.item) !== billingIncludedInRevenue(item) ||
        billingEffectiveMonth(previous.item) !== billingEffectiveMonth(item) ||
        billingEffectiveDate(previous.item).slice(0,7) !== billingEffectiveDate(item).slice(0,7))) ||
      previous.net !== deskPaymentFacts(item).net || previous.label !== deskPaymentFacts(item).label) {
      seen.set(key,{ item, label:"내역 불일치 · 다시 확인", net:null, conflict:true });
    }
  }
  return [...seen.values()];
}

function deskGroupSummary(item, ledger) {
  if (!item.purchaseGroupKey || !item.branchId) return "";
  const payments = ledger.filter(row => row.item.branchId === item.branchId &&
    row.item.purchaseGroupKey === item.purchaseGroupKey);
  const paid = new Set(payments.filter(row => row.item.serverUserId && row.net > 0)
    .map(row => row.item.serverUserId));
  return "공동 주문 · 조회된 납부자 " + paid.size + "명" +
    (payments.some(row => row.net === null) ? " · 미확정 내역 있음" : "");
}
