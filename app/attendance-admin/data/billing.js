const r3SubstituteDecisionUi = { preview: null, context: null, scope: null, recipient: "", operationKey: "", busy: false, message: "" };

function r3SubstituteDecisionCandidate(context, decision, scope = r3SubstituteDecisionUi.scope) {
  if (!decision || effectiveSettlementPreview.context !== context
    || !effectiveSettlementPreviewContextIsCurrent(context) || effectiveSettlementPreview.loading
    || !scope || scope.branchId !== activeOperationBranchId()
    || String(scope.settlementMonth || "").slice(0, 7) !== state.billingMonth
    || ![decision.originalCoachRoleId, decision.actualCoachRoleId].includes(scope.coachRoleId)) return null;
  const matches = effectiveSettlementPreview.results
    .filter((entry) => entry.coach.serverRoleId === scope.coachRoleId)
    .flatMap((entry) => (entry.candidates || [])
    .filter((candidate) => entry.coach.serverRoleId === candidate.coachRoleId
      && candidate.coachRoleId === scope.coachRoleId && candidate.settlementMonth === scope.settlementMonth
      && candidate.id === decision.assignmentId && candidate.branchId === decision.branchId
      && candidate.branchId === scope.branchId
      && candidate.branchId === activeOperationBranchId()
      && String(candidate.serviceDate || "").slice(0, 7) === state.billingMonth
      && candidate.lessonId === decision.lessonId
      && Number(candidate.lessonRevision) === Number(decision.lessonRevision)
      && candidate.sourceFingerprint === decision.sourceFingerprint
      && candidate.originalCoachRoleId === decision.originalCoachRoleId
      && candidate.actualCoachRoleId === decision.actualCoachRoleId));
  return matches.length === 1 ? matches[0] : null;
}

function r3SubstituteDecisionCandidates(coach) {
  const entries = effectiveSettlementPreview.results.filter((item) => item.coach.serverRoleId === coach.serverRoleId);
  return entries.length === 1 && entries[0].errorCode === "settlement_hold_substitute_manual_approval_required"
    && effectiveSettlementPreviewContextIsCurrent(effectiveSettlementPreview.context)
    ? entries[0].candidates || [] : [];
}

function validatedR3SubstituteDecisionCandidates(value, scope) {
  if (value?.branchId !== scope.branchId || value?.coachRoleId !== scope.coachRoleId
    || String(value?.settlementMonth || "").slice(0, 10) !== scope.settlementMonth
    || !Array.isArray(value?.candidates) || value.candidates.length > 500) {
    throw new Error("settlement_substitute_candidate_scope_mismatch");
  }
  const seen = new Set();
  for (const item of value.candidates) {
    if (!/^[0-9a-f-]{36}$/i.test(String(item?.id || "")) || seen.has(item.id)
      || item.branchId !== scope.branchId
      || !/^[0-9a-f-]{36}$/i.test(String(item.lessonId || ""))
      || !Number.isSafeInteger(Number(item.lessonRevision))
      || (item.coachRoleId != null && item.coachRoleId !== scope.coachRoleId)
      || (item.settlementMonth != null && item.settlementMonth !== scope.settlementMonth)
      || String(item.serviceDate || "").slice(0, 7) !== scope.settlementMonth.slice(0, 7)
      || ![item.originalCoachRoleId, item.actualCoachRoleId].includes(scope.coachRoleId)
      || !/^[0-9a-f]{64}$/.test(String(item.sourceFingerprint || ""))) {
      throw new Error("settlement_substitute_candidate_scope_mismatch");
    }
    seen.add(item.id);
  }
  return value.candidates.map((item) => ({ ...item,
    coachRoleId: scope.coachRoleId, settlementMonth: scope.settlementMonth,
  }));
}

// 서버(Supabase)에서 결제·정산 데이터를 가져오는 함수들.
//
// 서버에 붙는다. 권한은 여기가 아니라 RLS 정책이 책임진다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

async function loadBranchPaymentAccountFromServer() {
  const client = window.TennisNoteDataClient;
  const branchId = activeOperationBranchId();
  if (!client?.selectRows || !branchId || !adminApprovalReady()) return false;
  branchPaymentAccountStatus = "loading";
  try {
    const rows = await client.selectRows("tn_branch_payment_accounts", {
      select: "branch_id,bank_name,account_number,account_holder,transfer_instructions,deposit_deadline_hours,revision,is_enabled,retired_at,updated_at",
      filters: { branch_id: branchId },
      limit: 1,
    });
    branchPaymentAccount = rows?.[0] || { branch_id: branchId, is_enabled: false };
    branchPaymentAccountStatus = "loaded";
    if (state.view === "settings") {
      renderPaymentSetup();
      renderBranchSalesSetup();
    }
    return true;
  } catch (error) {
    branchPaymentAccount = null;
    branchPaymentAccountStatus = "failed";
    if (state.view === "settings") {
      renderPaymentSetup();
      renderBranchSalesSetup();
    }
    console.warn("[Tennis Note] branch payment account unavailable", error?.message || error);
    return false;
  }
}

async function loadBankNotificationStatusFromServer() {
  const client = window.TennisNoteDataClient;
  const branchId = activeOperationBranchId();
  if (!client?.rpc || !client?.selectRows || !branchId || !adminApprovalReady()) return false;
  bankNotificationStatusState.status = "loading";
  bankNotificationStatusState.message = "";
  try {
    const [statusResponse, accountHistory] = await Promise.all([
      client.rpc("tn_admin_bank_notification_status", { target_branch_id: branchId }),
      client.selectRows("tn_branch_payment_account_history", {
        select: "id,branch_id,revision,action,bank_name,account_number,account_holder,deposit_deadline_hours,is_enabled,created_at",
        filters: { branch_id: branchId },
        order: "revision.desc",
        limit: 8,
      }),
    ]);
    const status = Array.isArray(statusResponse) ? statusResponse[0] || {} : statusResponse || {};
    bankNotificationStatusState.status = "loaded";
    bankNotificationStatusState.devices = Array.isArray(status.devices) ? status.devices : [];
    bankNotificationStatusState.reviewEvents = Array.isArray(status.reviewEvents) ? status.reviewEvents : [];
    bankNotificationStatusState.accountHistory = Array.isArray(accountHistory) ? accountHistory : [];
    if (state.view === "settings") {
      renderPaymentSetup();
      renderBranchSalesSetup();
    }
    return true;
  } catch (error) {
    bankNotificationStatusState.status = "failed";
    bankNotificationStatusState.message = error?.payload?.code || error?.message || "server_error";
    bankNotificationStatusState.devices = [];
    bankNotificationStatusState.reviewEvents = [];
    bankNotificationStatusState.accountHistory = [];
    if (state.view === "settings") {
      renderPaymentSetup();
      renderBranchSalesSetup();
    }
    return false;
  }
}

// UI scope only. Existing server auth/financial execution guards remain authoritative.
const adminReviewOnlyReplyReasons = Object.freeze([
  "결제 내역을 다시 확인해 주세요.",
  "상품과 수업 구분을 확인해 주세요.",
  "회원권 발급 상태를 확인해 주세요.",
  "추가 확인을 위해 지점에 문의해 주세요."
]);
const adminReviewOnlyPaymentScopes = new Set();
let adminRefundListOwner = null;
let adminRefundListSequence = 0;

function adminRefundScopeUnclear(item) {
  if (item.status !== "paid" || item.ticketId || item.oneDayBookingId || item.method === "bank_transfer"
      || isHistoricalImportedPayment(item)) return false;
  if (!item.providerPaymentId || !item.branchId || item.branchId !== activeOperationBranchId()
      || !adminRefundListOwner?.() || adminMemberRefundRequests.length >= 500) return true;
  if (adminMemberRefundRequests.some(r => !r?.providerPaymentId)) return true;
  return adminMemberRefundRequests.filter(r => r.providerPaymentId === item.providerPaymentId).length > 1;
}

function adminRefundReviewActor() {
  const client = window.TennisNoteDataClient;
  const profile = adminImportAuthState.profile;
  const session = client?.getSession?.();
  const subject = client?.sessionSubject?.(session) || session?.user?.id;
  const branch = activeOperationBranchId();
  const token = session?.access_token, profileId = profile?.id, view = state.view;
  if (!client?.invokeFunction || !session?.access_token || !subject || !profile?.id || profile.role !== "admin"
      || !adminApprovalReady() || (profile.auth_user_id && profile.auth_user_id !== subject)) return null;
  return () => {
    const now = client.getSession?.();
    return client === window.TennisNoteDataClient && now?.access_token === token
      && (client.sessionSubject?.(now) || now?.user?.id) === subject
      && adminImportAuthState.profile === profile && profile.id === profileId && profile.role === "admin" && adminApprovalReady()
      && activeOperationBranchId() === branch && state.view === view;
  };
}

function adminReviewOnlyRefundItem(item = {}) {
  if (adminRefundScopeUnclear(item)) return true;
  const key = String(item.providerPaymentId || "");
  if (!key) return false;
  const session=window.TennisNoteDataClient?.getSession?.();
  const subject=window.TennisNoteDataClient?.sessionSubject?.(session) || session?.user?.id || "";
  const scope=JSON.stringify([adminImportAuthState.profile?.id || "",subject,activeOperationBranchId(),item.branchId || "",key]);
  const known=adminMemberRefundRequests.some(r => r.providerPaymentId === key && r.reviewOnly === true);
  if (known && subject && adminImportAuthState.profile?.role === "admin") adminReviewOnlyPaymentScopes.add(scope);
  return known || adminReviewOnlyPaymentScopes.has(scope);
}

function adminReviewOnlyStatusLabel(status) {
  return ({ submitted:"접수 · 검토 대기", reviewing:"검토 중 · 금액 미확정", rejected:"검토 종료 · 사유 안내" })[status] || "상태 확인 필요";
}

async function loadAdminMemberRefundRequests() {
  const sequence = ++adminRefundListSequence;
  adminRefundListOwner = null;
  const client = window.TennisNoteDataClient;
  const owns = adminRefundReviewActor();
  if (!owns) { adminMemberRefundRequests = []; return false; }
  try {
    const result = await client.invokeFunction("portone-payment/refund-request-admin-list", {
      requireCurrentSession:true, retryAuth:false, body:{}
    });
    if (!owns() || sequence !== adminRefundListSequence) return false;
    if (result?.ok !== true || !Array.isArray(result.requests)) throw new Error("review_list_unavailable");
    adminMemberRefundRequests = result.requests;
    adminRefundListOwner = owns;
    return true;
  } catch {
    if (owns() && sequence === adminRefundListSequence) adminMemberRefundRequests = [];
    return false;
  }
}

function memberRefundRequestForBilling(item = {}) {
  const key = String(item.providerPaymentId || "");
  if (!key) return null;
  const matches = adminMemberRefundRequests.filter(request => request.providerPaymentId === key);
  return matches.length === 1 ? matches[0] : null;
}




// Never infer first-entry permission from zero ledger rows.
// Only a unique server projection and the current matching individual ticket may qualify.
const firstReads811 = new WeakMap();
const firstBlocked811 = new Set();
let firstSequence811 = 0;
function rememberPrior811(projections = [], rows = []) {
  for (const row of projections || []) {
    if (row?.ticket_id && (row.payment_protected || row.payment_id || row.source_payment_id ||
        row.payment_record_state !== "unentered" || row.projection_source !== "unentered"))
      firstBlocked811.add(row.ticket_id);
  }
  for (const row of rows || []) {
    const id = row?.ticket_id || row?.ticketId;
    if (id) firstBlocked811.add(id);
  }
}

function firstReadStart811() {
  return { time:Date.now(), tick:performance.now(), load:paymentLoad807, revision:deskReadRevision807,
    proof:adminImportAuthState.deskProof };
}

function retainFirstReads811(owner, start, projections) {
  if (start.load !== paymentLoad807 || start.revision !== deskReadRevision807 ||
      start.proof !== adminImportAuthState.deskProof) return;
  const items = new Map();
  for (const row of projections) {
    const id = row.ticket_id;
    if (items.has(id) || !completeProjection807(row,owner.branch) ||
        row.projection_source !== "unentered" || firstBlocked811.has(id)) {
      items.set(id,null);
      continue;
    }
    const when = row.projection_updated_at;
    const iso = /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(when);
    if (!iso || Date.parse(when)>Date.now() || new Date(iso[1]).toISOString().slice(0,10)!==iso[1]) {
      items.set(id,null);
      continue;
    }
    items.set(id,{row,original:JSON.stringify(row),stamp:++firstSequence811});
  }
  firstReads811.set(owner,{...start,items});
}

function firstEntryProjection811(member,ticket) {
  try {
    const owner = paymentOwner807, read = firstReads811.get(owner);
    if (!read || paymentReadState807() !== "empty" || !deskCan("payment.collect") ||
        !deskReadable("members") || !state.liveScheduleLoaded || state.liveScheduleLoading ||
        read.proof !== adminImportAuthState.deskProof || read.load !== paymentLoad807 ||
        read.revision !== deskReadRevision807 || !Number.isFinite(SERVER_PAYMENT_REFRESH_STALE_MS) ||
        [Date.now()-read.time,performance.now()-read.tick].some(ms =>
          !Number.isFinite(ms) || ms < 0 || ms >= SERVER_PAYMENT_REFRESH_STALE_MS) ||
        adminLiveDataState.payments.length || adminLiveDataState.memberPaymentProjections.length ||
        billings.length || !member || !ticket) return null;
    const id = ticket.serverTicketId, item = read.items.get(id);
    if (!item || firstBlocked811.has(id) || item.original !== JSON.stringify(item.row)) return null;
    const row = item.row, payer = row.user_id;
    const users = adminLiveDataState.users.filter(user=>user.id===payer);
    const products = adminLiveDataState.products.filter(product=>product.id===ticket.productId);
    if (users.length !== 1 || users[0].status !== "active" || users[0].merged_into_user_id ||
        users[0].permanently_deleted_at || products.length !== 1 || products[0].group_size !== 1 ||
        products[0].branch_id !== owner.branch) return null;
    if (ticket.id !== id || ticket.serverUserId !== payer || member.serverUserId !== payer ||
        ticket.status !== "active" || member.status !== "active" || member.serverStatus !== "active" ||
        member.branchId !== owner.branch || ticket.branchId !== owner.branch ||
        ticket.explicitSourceNull811 !== true || ticket.sourcePaymentId !== null || ticket.source_payment_id != null ||
        ticket.memberRecord !== null || member.memberRecord !== null || member.unlinkedVerifiedPayment ||
        adminLiveDataState.tickets.filter(t=>t.serverTicketId===id).length !== 1 ||
        !adminLiveDataState.tickets.includes(ticket) ||
        ticket.serverUpdatedAt !== row.projection_updated_at || ticket.groupSize !== 1 ||
        ticket.lessonTypeCode !== "one_on_one" || !Array.isArray(ticket.participantUserIds) ||
        ticket.participantUserIds.length !== 1 || ticket.participantUserIds[0] !== payer ||
        memberServerUserIds(member).length !== 1 || memberServerUserIds(member)[0] !== payer ||
        members.find(m=>m.id===member.id) !== member || tickets.find(t=>t.serverTicketId===id) !== ticket ||
        tickets.filter(t=>t.serverTicketId===id).length !== 1 ||
        expiredTickets.some(t=>t.serverTicketId===id) ||
        members.filter(m=>memberServerUserIds(m).includes(payer)).length !== 1) return null;
    for (const source of [adminLiveDataState.memberMembershipRecords,adminLiveDataState.memberDatabaseRecords]) {
      if (!Array.isArray(source) || source.some(r=>r.ticket_id===id || r.current_ticket_id===id)) return null;
    }
    if (adminLiveDataState.groupTicketLinks?.some(r=>r.ticket_id===id)) return null;
    if (item.target && (item.target !== ticket || item.member !== member)) return null;
    item.target=ticket;
    item.member=member;
    return { ...row, payment_amount:null, protected:false, payment:null, firstEntry811:item.stamp };
  } catch { return null; }
}

let paymentProjectionLease807 = null;

function revokePaymentLease807() {
  firstReads811.delete(paymentOwner807);
  rememberPrior811(adminLiveDataState.memberPaymentProjections,adminLiveDataState.payments);
  rememberPrior811([],billings);
  paymentProjectionLease807 = null;
  window.dispatchEvent(new CustomEvent("tennisnote:payment-read-invalidated"));
}

// Public read helpers expose only state, never credentials or payment details.
function paymentReadState807() {
  try {
    if (serverPaymentSyncState.loading || serverPaymentSyncState.readState807 === "loading") return "loading";
    if (!serverPaymentSyncState.loaded || !paymentOwner807?.valid(adminLiveDataState.branches) ||
        !deskReadable("billing")) return "unknown";
    const value = serverPaymentSyncState.readState807;
    if (value === "empty") return "empty";
    return value === "rows" && serverPaymentSyncState.tone === "good" ? "rows" : "unknown";
  } catch { return "unknown"; }
}

function completeProjection807(row, branch) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return false;
  if (!["ticket_id","user_id","payment_id","source_payment_id","payment_status",
       "payment_record_state","payment_recorded_on","payment_method","payment_amount",
       "payment_protected","projection_source","projection_updated_at"].every(key => Object.hasOwn(row,key))) return false;
  if (!isUuid(row.ticket_id) || !isUuid(row.user_id) ||
      (row.branch_id !== undefined && row.branch_id !== branch) ||
      (row.source_payment_id !== null && !isUuid(row.source_payment_id)) ||
      !Number.isSafeInteger(row.payment_amount) || row.payment_amount < 0 ||
      !(row.payment_method === null || typeof row.payment_method === "string") ||
      !(row.payment_recorded_on === null || /^\d{4}-\d\d-\d\d$/.test(row.payment_recorded_on)) ||
      typeof row.projection_updated_at !== "string" || !Number.isFinite(Date.parse(row.projection_updated_at)) ||
      typeof row.payment_protected !== "boolean" ||
      !["complete","incomplete","transfer_zero","unentered"].includes(row.payment_record_state)) return false;
  if (row.payment_id !== null) {
    if (!isUuid(row.payment_id) || typeof row.payment_status !== "string" || !row.payment_status ||
        !["exact_ticket_payment","source_payment"].includes(row.projection_source) ||
        (row.projection_source === "source_payment" && row.payment_id !== row.source_payment_id)) return false;
    // A linked payment without a verified lock is not permission to edit.
    return row.payment_status === "verified" && row.payment_protected && row.payment_record_state === "complete";
  }
  if (row.payment_status !== null || row.payment_protected || row.source_payment_id !== null ||
      !["membership_record","database_record","unentered"].includes(row.projection_source)) return false;
  if (row.payment_record_state === "unentered" && (row.payment_amount || row.payment_method || row.payment_recorded_on)) return false;
  if (row.projection_source === "unentered" &&
      (row.payment_record_state !== "unentered" || row.payment_amount !== 0 ||
       row.payment_recorded_on !== null || row.payment_method !== null)) return false;
  if (row.payment_record_state === "complete" &&
      (!row.payment_recorded_on || !row.payment_method?.trim() || !row.payment_amount)) return false;
  return row.payment_record_state !== "transfer_zero" ||
    (row.payment_amount === 0 && row.payment_method === "membership_transfer");
}

function bindPaymentProjection807(owner, projections, payments) {
  if (!Array.isArray(projections) || !Array.isArray(payments)) return;
  // Keep the original response identities. Replaced, duplicated or mutated rows cannot supply edit permission.
  const copies = new WeakMap();
  for (const row of projections) {
    if (completeProjection807(row, owner.branch)) copies.set(row, JSON.stringify(row));
  }
  paymentProjectionLease807 = { owner, projections, payments, copies };
}

function paymentProjectionReady807(member, ticket) {
  try {
    if (paymentReadState807() === "empty") return !!firstEntryProjection811(member,ticket);
    const lease = paymentProjectionLease807;
    const read = paymentReadState807();
    if (!lease || read !== "rows" || !dashboardSummaryPaymentReady() ||
        lease.owner !== paymentOwner807 || !deskReadable("members") ||
        lease.projections !== adminLiveDataState.memberPaymentProjections ||
        lease.payments !== adminLiveDataState.payments ||
        (ticket?.branchId || ticket?.branch_id) !== lease.owner.branch) return false;
    const ticketId = ticket.serverTicketId || ticket.id;
    if (!isUuid(ticketId)) return false;
    const users = new Set(memberServerUserIds(member).map(String));
    const matches = lease.projections.filter(row => row.ticket_id === ticketId && users.has(row.user_id));
    if (matches.length !== 1) return false;
    const row = matches[0];
    if (!lease.copies.has(row) || lease.copies.get(row) !== JSON.stringify(row) ||
        memberPaymentProjectionRow(member,ticket) !== row) return false;
    if (ticket.sourcePaymentId && ticket.sourcePaymentId !== row.source_payment_id) return false;
    const linked = lease.payments.filter(item => item.ticket_id === ticketId && users.has(item.user_id));
    if (!row.payment_protected && (linked.length || ticket.source_payment_id || ticket.sourcePaymentId)) return false;
    return true;
  } catch { return false; }
}
// Local 807 read adapter. Server entitlement is still required.
let paymentEpoch807 = 0;
let paymentLoad807 = 0;
let paymentOwner807 = null;
const paymentUnknown807 = "지점 또는 결제 내역 확인 필요";

function forgetPaymentRead807() {
  if (adminLocalPreviewMode) return;
  rememberPrior811(adminLiveDataState.memberPaymentProjections,adminLiveDataState.payments);
  rememberPrior811([],billings);
  ++paymentEpoch807;
  paymentOwner807 = null;
  ++adminRefundListSequence;
  adminRefundListOwner = null;
  adminMemberRefundRequests = [];
  replaceArray(billings, []);
  replaceArray(billingLogs, []);
  adminLiveDataState.payments = [];
  adminLiveDataState.memberPaymentProjections = [];
  for (const member of members) {
    if (member?.unlinkedVerifiedPayment) member.unlinkedVerifiedPayment = null;
  }
  Object.assign(serverPaymentSyncState, {
    loaded:false, loading:false, directLoaded:false, summaryVerified:false,
    lastLoadedAt:0, readState807:"unknown", message:paymentUnknown807, tone:"danger",
  });
  adminViewRenderCache.delete("billing");
  adminViewRenderCache.delete("dashboard");
  revokePaymentLease807();
}

function capturePaymentOwner807(client) {
  const identity = adminImportAuthState;
  const profile = identity.profile, id = profile?.id, serial = adminProfileReadSerial;
  const subject = adminOperationsSubject(), token = client?.getSession?.()?.access_token;
  const branch = activeOperationBranchId(), epoch = paymentEpoch807;
  const same = () => Boolean(client && client === window.TennisNoteDataClient &&
    subject && subject === adminOperationsSubject() && subject === identity.user?.id &&
    token && token === client.getSession?.()?.access_token && profile === identity.profile &&
    id && profile.id === id && serial === adminProfileReadSerial);
  const valid = branches => {
    const proof = identity.deskProof;
    return same() && epoch === paymentEpoch807 && isUuid(branch) && activeOperationBranchId() === branch &&
      profile.status === "active" && profile.role === "admin" &&
      (!profile.auth_user_id || profile.auth_user_id === subject) &&
      serial && serial === identity.deskVerifiedSerial && proof?.serial === serial &&
      proof.client === client && proof.profile === profile && proof.subject === subject && proof.branch === branch &&
      identity.loaded && !identity.loading && operationsAccessReady() && adminApprovalReady() &&
      operationsRole() === "admin" && Array.isArray(branches) &&
      branches.filter(site => site?.id === branch && site.status === "active").length === 1;
  };
  return { branch, same, valid, epoch };
}

function confirmPaymentRows807(rows, branch, ids) {
  if (!Array.isArray(rows) || rows.length > 500) throw new Error(paymentUnknown807);
  for (const row of rows) {
    if (!isUuid(row?.id) || row.branch_id !== branch || ids.has(row.id) ||
        !isUuid(row.user_id) || typeof row.status !== "string" || !row.status ||
        !Object.hasOwn(row,"ticket_id") || !Object.hasOwn(row,"final_amount") ||
        !Number.isSafeInteger(row.amount) || row.amount < 0 ||
        (row.final_amount !== null && (!Number.isSafeInteger(row.final_amount) || row.final_amount < 0)) ||
        !Object.hasOwn(row,"refund_status") || !Object.hasOwn(row,"refund_breakdown")) throw new Error(paymentUnknown807);
    ids.add(row.id);
  }
  return rows;
}

async function paymentProjections807(client,branch,current) {
  if (!current()) throw new Error(paymentUnknown807);
  const rows = await client.rpc("tn_admin_member_payment_projections",
    {target_branch_id:branch},{requireCurrentSession:true,retryAuth:false});
  if (!current() || !Array.isArray(rows) || rows.some(row =>
      !row?.ticket_id || !row.user_id || typeof row.payment_protected !== "boolean" ||
      (row.branch_id !== undefined && row.branch_id !== branch))) throw new Error(paymentUnknown807);
  rememberPrior811(rows,[]);
  return rows;
}

async function readStartupPayments807(client, owner, branches, settings) {
  try {
    const allowed = () => owner.valid(branches);
    if (settings?.[2] !== true || !allowed()) return null;
    const branch = owner.branch;
    const firstRead = firstReadStart811();
    const projections = await paymentProjections807(client,branch,allowed);
    const rows = await client.selectRows("tn_payments", {
      select:"id,user_id,branch_id,provider,provider_payment_id,product_id,ticket_id,one_day_booking_id,amount,original_amount,settlement_base_amount,discount_amount,final_amount,method,status,created_at,paid_at,verified_at,bank_account_snapshot,depositor_name_snapshot,deposit_due_at,refunded_amount,refund_status,refund_reason,refund_breakdown,refunded_at", filters:{branch_id:branch}, order:"created_at.desc,id.desc",
      limit:500, requireFresh:true, requireCurrentSession:true, retryAuth:false,
    });
    if (!allowed()) return null;
    confirmPaymentRows807(rows,branch,new Set());
    if (rows.length === 0) retainFirstReads811(owner,firstRead,projections);
    return {rows,projections};
  } catch {
    return null;
  }
}

async function readBillingPages807(client, branch, valid) {
  const rows = [], ids = new Set();
  for (let offset=0; offset<5000; offset+=500) {
    if (!valid()) throw new Error(paymentUnknown807);
    const part = await client.selectRows("tn_payments", {
      select:"settlement_snapshot,staff_notice_state,id,user_id,branch_id,provider,provider_payment_id,purchase_intent_key,purchase_group_key,product_id,ticket_id,one_day_booking_id,revenue_month,revenue_month_source,revenue_attribution_status,revenue_exclusion_reason,amount,original_amount,settlement_base_amount,discount_amount,final_amount,method,status,created_at,paid_at,verified_at,bank_account_snapshot,depositor_name_snapshot,deposit_due_at,bank_transfer_state,bank_transfer_error_code,refunded_amount,refund_status,refund_reason,refund_breakdown,refunded_at,tn_users(name)", filters:{branch_id:branch}, order:"created_at.desc,id.desc",
      limit:500, offset, requireCurrentSession:true, retryAuth:false, requireFresh:true,
    });
    if (!valid()) throw new Error(paymentUnknown807);
    rows.push(...confirmPaymentRows807(part,branch,ids));
    if (part.length < 500) return rows;
  }
  throw new Error(paymentUnknown807);
}

async function loadServerPaymentsIntoBilling(options = {}) {
  if (window.attendanceEntry?.deposit) return window.attendanceEntry.reload(options);
  const bankInboxActor = window.TennisNoteBankInbox?.capture();
  const inboxOwns = options.inboxOwns;
  if (inboxOwns && (!bankInboxActor || !inboxOwns() || serverPaymentSyncState.loading)) return false;
  const client = window.TennisNoteDataClient, silent = Boolean(options.silent);
  const owner = capturePaymentOwner807(client);
  const valid = () => owner.valid(adminLiveDataState.branches) && deskReadable("billing") &&
    (!inboxOwns || inboxOwns());
  if (!client?.selectRows || !valid()) {
    forgetPaymentRead807();
    renderBilling();
    return false;
  }
  if (!options.force && serverPaymentSyncState.directLoaded && serverPaymentSyncState.loaded &&
      !serverPaymentSyncState.loading && paymentOwner807?.valid(adminLiveDataState.branches) &&
      Date.now() - serverPaymentSyncState.lastLoadedAt < SERVER_PAYMENT_REFRESH_STALE_MS) return true;
  const load = ++paymentLoad807;
  const current = () => load === paymentLoad807 && owner.epoch === paymentEpoch807;
  const owns = () => current() && valid();
  let committed = false;
  Object.assign(serverPaymentSyncState, {
    loading:true, directLoaded:false, summaryVerified:false, tone:"neutral", message:"결제 내역 확인 중",
  });
  try {
    revokePaymentLease807();
    renderBilling();
    const firstRead = firstReadStart811();
    const projections = await paymentProjections807(client,owner.branch,owns);
    const rows = await readBillingPages807(client,owner.branch,owns);
    if (!owns()) return false;
    const refunds = await loadAdminMemberRefundRequests();
    if (!owns() || !refunds) return false;
    window.TennisNoteBankInbox?.feed(rows,bankInboxActor);
    if (!owns()) return false;
    if (!rows.length) {
      if (!inboxOwns && !adminMemberRefundRequests.length) retainFirstReads811(owner,firstRead,projections);
      adminMemberRefundRequests = [];
      adminRefundListOwner = null;
      adminLiveDataState.payments = [];
      adminLiveDataState.memberPaymentProjections = [];
      replaceArray(billings, []);
      replaceArray(billingLogs, []);
      for (const member of members) if (member?.unlinkedVerifiedPayment) member.unlinkedVerifiedPayment = null;
      paymentOwner807 = owner;
      committed = true;
      Object.assign(serverPaymentSyncState, {
        loaded:true, readState807:"empty", tone:"neutral", message:paymentUnknown807,
      });
      renderAll();
      return true;
    }
    adminLiveDataState.payments = rows;
    adminLiveDataState.memberPaymentProjections = projections;
    replaceServerPaymentRows(rows);
    bindPaymentProjection807(owner,projections,rows);
    paymentOwner807 = owner;
    committed = true;
    Object.assign(serverPaymentSyncState, {
      loaded:true, directLoaded:true, lastLoadedAt:Date.now(),
      readState807:"rows",
      tone:"good",
      message:"결제 내역 조회 완료",
    });
    billingLogs.unshift("결제 내역 조회 완료");
    renderAll();
    if (!silent) showToast(serverPaymentSyncState.message);
    return true;
  } catch {
    committed = false;
    if (!silent && owns()) showToast(paymentUnknown807);
    return false;
  } finally {
    if (current()) {
      if (!committed || !valid()) forgetPaymentRead807();
      else serverPaymentSyncState.loading = false;
      if (state.view === "dashboard") renderDashboardFrontDesk();
      renderBilling();
      if (committed && paymentOwner807 === owner) saveSnapshot();
    }
  }
}

function reportAdminPaymentGuard(stage, code, operationKey = "") {
  window.TennisNoteIssueReporter?.captureClientError?.({
    category: "runtime",
    stage: `admin_payment_${stage}`,
    code: String(code || "unknown_error"),
    message: `${String(code || "unknown_error")}${operationKey ? ` operation_key=${operationKey}` : ""}`,
    provider: "admin_payment",
  });
}

async function syncRefundPolicySettingsToServer() {
  const client = window.TennisNoteDataClient;
  if (!client?.readiness?.().ready || !client.getSession?.()?.access_token || adminImportAuthState.profile?.role !== "admin") {
    return "local";
  }
  const value = {
    ...normalizeRefundPolicySettings(refundPolicySettings),
    updatedAt: new Date().toISOString(),
  };
  try {
    const updated = await client.updateRows("tn_admin_settings", { key: "refund_policy" }, {
      value,
      updated_at: new Date().toISOString(),
    });
    if (!updated?.length) {
      await client.insertRows("tn_admin_settings", { key: "refund_policy", value });
    }
    return "server";
  } catch {
    return "blocked";
  }
}

async function loadRefundPolicySettingsFromServer() {
  const client = window.TennisNoteDataClient;
  if (!client?.readiness?.().ready || !client.selectRows || !client.getSession?.()?.access_token) return false;
  try {
    const rows = await client.selectRows("tn_admin_settings", {
      select: "key,value,updated_at",
      filters: { key: "refund_policy" },
      limit: 1,
    });
    if (!rows?.[0]?.value) return false;
    Object.assign(refundPolicySettings, normalizeRefundPolicySettings(rows[0].value));
    reflectRefundPolicyInActiveVersion();
    saveSnapshot();
    renderRefundPolicySettings();
    renderPolicyVersionSettings();
    return true;
  } catch {
    return false;
  }
}

async function loadDiscountPoliciesFromServer() {
  const client = window.TennisNoteDataClient;
  const branchId = activeOperationBranchId();
  if (!client?.selectRows || !branchId || !adminApprovalReady()) return false;
  const [rows, issues] = await Promise.all([
    client.selectRows("tn_discount_policies", {
      select: "id,branch_id,name,target_label,product_scope,campaign_type,discount_type,discount_value,payment_scope,coach_permission,coach_issue_quota,expires_days,burden_party,status,updated_at",
      filters: { branch_id: branchId },
      order: "created_at.desc",
      limit: 200,
    }),
    client.selectRows("tn_discount_issues", {
      select: "policy_id,status,expires_at",
      filters: { branch_id: branchId },
      limit: 1000,
    }).catch(() => []),
  ]);
  replaceArray(discountPolicies, (rows || []).map((row) => discountPolicyFromServer(row, issues || [])));
  saveSnapshot();
  if (state.view === "settings" && state.settingsTab === "membership") renderServiceReadiness();
  return true;
}

let discountIssueRead = 0;

async function loadDiscountMemberIssues() {
  const wallet = $("#discountMemberIssues");
  const list = $("#discountMemberIssueList");
  const statusLine = $("#discountMemberIssueStatus");
  const history = $("#discountMemberIssueHistory");
  const historyList = $("#discountMemberIssueHistoryList");
  if (!wallet || !list || !statusLine || !history || !historyList || state.discountView !== "members") return false;
  const client = window.TennisNoteDataClient;
  const context = discountMemberIssueContext();
  const [branchId, memberId] = context.split("/");
  const read = ++discountIssueRead;
  wallet.dataset.context = context;
  if (!adminApprovalReady() || !client?.selectRows || !branchId || !memberId) {
    list.textContent = "할인권을 확인할 회원을 선택해 주세요.";
    return false;
  }
  list.textContent = "";
  historyList.textContent = "";
  history.hidden = true;
  statusLine.textContent = "할인권을 불러오는 중입니다.";
  try {
    const rows = await client.selectRows("tn_discount_issues", {
      select: "id,status,issued_at,expires_at,used_payment_id,used_at,tn_discount_policies(name)",
      filters: { branch_id: branchId, issued_to_user_id: memberId, issued_to_coach_role_id: { is: "null" } },
      order: "issued_at.desc,id.desc",
      limit: 101,
      requireFresh: true,
      requireCurrentSession: true,
    });
    if (read !== discountIssueRead || context !== discountMemberIssueContext() || !adminApprovalReady()) return false;
    statusLine.textContent = rows?.length > 100 ? "최근 100건을 표시합니다." : "";
    const labels = { issued: "사용 가능", reserved: "결제 진행 중", used: "사용 완료", expired: "기간 만료", cancelled: "회수됨" };
    const current = [];
    const previous = [];
    for (const issue of (rows || []).slice(0, 100)) {
      const expired = issue.expires_at && Date.parse(issue.expires_at) <= Date.now();
      const status = issue.status === "issued" && expired ? "expired" : issue.status;
      const revocable = status === "issued" && !issue.used_payment_id && !issue.used_at;
      const name = issue.tn_discount_policies?.name || "할인권";
      const date = status === "used" && issue.used_at ? `사용 ${memberDetailDateLabel(issue.used_at)}`
        : (status === "issued" || status === "expired") && issue.expires_at ? `만료 ${memberDetailDateLabel(issue.expires_at)}`
        : `발급 ${memberDetailDateLabel(issue.issued_at)}`;
      const row = `<div class="discount-member-issue"><div><strong>${escapeHtml(name)}</strong><small>${escapeHtml(labels[status] || "확인 필요")} · ${escapeHtml(date)}</small></div>
        ${revocable ? `<button type="button" class="ghost-button danger-button" data-revoke-discount-issue="${escapeHtml(issue.id)}" data-discount-issue-name="${escapeHtml(name)}" data-discount-issue-context="${escapeHtml(context)}">회수</button>` : ""}</div>`;
      (status === "issued" || status === "reserved" ? current : previous).push(row);
    }
    list.innerHTML = '<h3>보유 할인권</h3>' + (current.join("") || '<p class="empty-text">보유 할인권이 없습니다.</p>');
    history.hidden = previous.length === 0;
    history.querySelector("summary").textContent = `사용 이력 ${previous.length}건`;
    historyList.innerHTML = previous.join("");
    return true;
  } catch {
    if (read === discountIssueRead && context === discountMemberIssueContext()) {
      statusLine.innerHTML = '할인권을 불러오지 못했습니다. <button type="button" class="ghost-button" data-reload-discount-issues>다시 불러오기</button>';
    }
    return false;
  }
}

// Reconcile a bank approval against this exact row after an authenticated reload.
async function receiptMessage795(result, item, owns) {
  const unknown = "입금 처리 결과를 확인할 수 없습니다. 다시 승인하지 말고 수납 내역을 새로 확인하세요.";
  if (!owns()) return;
  let fresh = false;
  try { fresh = await loadServerPaymentsIntoBilling({silent:true,force:true,inboxOwns:owns}); } catch {}
  if (!owns()) return;
  const rows = billings.filter(x=>x.serverPaymentId===item.serverPaymentId && x.providerPaymentId===item.providerPaymentId);
  const row = rows[0];
  if (!fresh || rows.length !== 1 || row.branchId!==item.branchId || row.serverUserId!==item.serverUserId ||
      row.method!=="bank_transfer" || row.provider!=="bank_transfer" || row.serverStatus!=="verified" ||
      result?.status!=="verified" || result.paymentId!==item.providerPaymentId || result.localPaymentId!==item.serverPaymentId)
    return showToast(unknown);
  if (!row.ticketId && !result.ticketId && result.bankOutcome==="partner")
    return showToast("입금 확인 완료 · 상대 회원 입금 대기 중입니다. 두 분 모두 납부하면 공동권과 시간표가 등록됩니다.");
  if (result.bankOutcome==="one_day" && result.oneDayBookingId && result.oneDayBookingId===row.oneDayBookingId)
    return showToast("입금 확인 · 원데이 예약 연결 완료");
  if (!result.ticketId || row.ticketId!==result.ticketId || result.bankOutcome==="review")
    return showToast("입금 확인 완료 · 회원권 또는 일정 확인이 필요합니다. 다시 승인하지 마세요.");
  if (result.bankOutcome==="scheduled" && [1,2].includes(result.participants) &&
      Number.isSafeInteger(result.scheduledLessons) && result.scheduledLessons>0)
    return showToast("입금 확인 · "+(result.participants===2?"공동권":"회원권")+" 활성화 · 시간표 "+result.scheduledLessons+"건 등록 확인");
  if (result.bankOutcome==="active") return showToast("입금 확인 · 회원권 활성화 완료. 자동 등록 대상 일정이 없습니다.");
  if (result.bankOutcome==="schedule_review") return showToast("입금 확인 · 회원권 활성화 완료. 시간표를 확인해 주세요.");
  showToast(unknown);
}


async function verifyBillingPaymentItem(item) {
  const ticketRepairRetry = paymentRequiresTicketRepair(item);
  if (!item?.providerPaymentId) {
    billingLogs.unshift(`${item?.member || "회원"} ${item?.item || "결제"} 서버검증 실패: paymentId 없음`);
    reportAdminPaymentGuard("reconcile_validation", "missing_payment_id");
    if (!window.attendanceEntry?.deposit) renderAll();
    showToast("서버 결제번호가 없어 다시 처리할 수 없습니다.");
    return;
  }
  const client = window.TennisNoteDataClient;
  if (!client?.invokeFunction || !client.readiness?.().ready) {
    billingLogs.unshift(`${item.member} ${item.item} 서버검증 실패: Supabase 연결값 없음`);
    reportAdminPaymentGuard("reconcile_validation", "data_client_not_ready");
    if (!window.attendanceEntry?.deposit) renderAll();
    showToast("서버 연결 상태를 확인해 주세요.");
    return;
  }

  if (item.approvalPending) return;
  const bankTransfer = String(item.method || "") === "bank_transfer";
  const inbox795 = window.TennisNoteBankInbox;
  const actor795 = bankTransfer && inbox795?.capture?.();
  const owns795 = () => !!actor795 && inbox795.current(actor795) && actor795.branch===item.branchId;
  if (bankTransfer && (!owns795() || !item.serverPaymentId || !item.serverUserId || item.provider!=="bank_transfer"))
    return showToast("지점과 관리자 로그인 상태를 다시 확인해 주세요.");
  let confirmedAmount;
  if (bankTransfer) {
    const typed = window.prompt("은행 거래내역에서 직접 확인한 실제 입금액을 원 단위 숫자로 입력하세요.", "");
    if (typed === null) return;
    confirmedAmount = Number(typed.trim());
    if (!/^[1-9][0-9]{0,15}$/.test(typed.trim()) || !Number.isSafeInteger(confirmedAmount)
      || confirmedAmount !== Number(item.finalAmount ?? item.amount)) {
      showToast("입금액을 확인할 수 없습니다. 주문 금액과 실제 입금액을 다시 대조하세요.");
      return;
    }
  }
  const lateDeposit = bankTransfer && Number.isFinite(Date.parse(item.depositDueAt || "")) && Date.now() > Date.parse(item.depositDueAt);
  if (bankTransfer && !ticketRepairRetry && !window.confirm(
    (lateDeposit ? "입금기한이 지났습니다.\n" : "") +
    `${item.member} 회원의 실제 입금 ${money.format(confirmedAmount)}원을 확인하고 승인하시겠습니까?`
  )) return;
  if (bankTransfer && !owns795()) return;
  item.approvalPending = true;
  item.statusLabel = "승인처리중";
  billingLogs.unshift(`${item.member} ${item.item} 결제 확인·승인 실행: ${item.providerPaymentId}`);
  if (!window.attendanceEntry?.deposit) renderAll();

  try {
    const result = await client.invokeFunction("portone-payment/admin-approve", {
      ...(bankTransfer ? {requireCurrentSession:true,retryAuth:false} : {}),
      body: {
        paymentId: item.providerPaymentId,
        ...(bankTransfer ? {
          confirmedAmount,
          acceptLateDeposit: lateDeposit,
        } : {}),
      },
    });
    if (bankTransfer && !owns795()) return;
    if (bankTransfer && result?.ok) {
      await receiptMessage795(result,item,owns795);
      return;
    }
    if (result?.ok) {
      item.status = result.status === "verified" || result.status === "already_verified" ? "paid" : "check";
      item.statusLabel = result.ticketId || result.chargedTicket ? "승인/회원권연결완료" : "승인완료";
      billingLogs.unshift(`${item.member} ${item.item} 결제 승인 완료: ${result.status}`);
      await loadServerPaymentsIntoBilling({ silent: true, force: true });
      const refreshed = billings.find((billing) => (
        String(billing.serverPaymentId || "") === String(item.serverPaymentId || "")
        || String(billing.providerPaymentId || "") === String(item.providerPaymentId || "")
      ));
      const linked = Boolean(result.ticketId || refreshed?.ticketId || refreshed?.oneDayBookingId);
      if (!linked && (!refreshed || paymentRequiresTicketRepair(refreshed))) {
        item.status = "paid";
        item.statusLabel = "회원권처리실패";
        billingLogs.unshift(`${item.member} ${item.item} 결제 확인 완료 · 회원권 처리 실패`);
        showToast("결제는 확인됐지만 회원권 처리가 끝나지 않았습니다. 다시 처리해 주세요.");
      } else {
        showToast(bankTransfer ? "입금 승인·회원권 연결·정산 반영 완료" : "결제 승인·회원권 연결·정산 반영 완료");
      }
    } else if (result?.code === "payment_not_paid") {
      item.status = "server_ready";
      item.statusLabel = "결제대기";
      billingLogs.unshift(`${item.member} ${item.item} 아직 Toss 결제 완료 전: ${result.portoneStatus || "pending"}`);
      showToast("아직 결제 완료 전입니다");
    } else {
      const rawCode = result?.code || "unknown";
      const safeCode = ticketRepairRetry ? paymentTicketFinalizeRecoveryCode(rawCode) : rawCode;
      item.status = ticketRepairRetry ? "paid" : "check";
      item.statusLabel = ticketRepairRetry ? "회원권처리실패" : "검증확인필요";
      billingLogs.unshift(`${item.member} ${item.item} ${ticketRepairRetry ? "회원권 재처리" : "결제 승인"} 실패: ${safeCode}`);
      reportAdminPaymentGuard("reconcile_failed", safeCode);
      showToast(ticketRepairRetry ? paymentTicketFinalizeRecoveryMessage(rawCode) : "결제 승인 확인이 필요합니다.");
    }
  } catch (error) {
    if (bankTransfer) {
      if (owns795()) showToast("입금 처리 결과를 확인할 수 없습니다. 수납 내역을 다시 조회하세요.");
      return;
    }
    const code = error?.payload?.code || error?.message || "server_error";
    if (code === "payment_not_paid") {
      item.status = "server_ready";
      item.statusLabel = "결제대기";
      billingLogs.unshift(`${item.member} ${item.item} 아직 Toss 결제 완료 전`);
      showToast("아직 결제 완료 전입니다");
    } else {
      const safeCode = ticketRepairRetry ? paymentTicketFinalizeRecoveryCode(code) : code;
      item.status = ticketRepairRetry ? "paid" : "check";
      item.statusLabel = ticketRepairRetry ? "회원권처리실패" : "검증실패";
      billingLogs.unshift(`${item.member} ${item.item} ${ticketRepairRetry ? "회원권 재처리" : "결제 승인"} 실패: ${safeCode}`);
      reportAdminPaymentGuard("reconcile_failed", safeCode);
      showToast(ticketRepairRetry ? paymentTicketFinalizeRecoveryMessage(code) : "결제 승인에 실패했습니다.");
    }
  } finally {
    item.approvalPending = false;
    if (bankTransfer && owns795()) {
      if(item.statusLabel==="승인처리중") item.statusLabel="수납 결과 재조회 필요";
      if (!window.attendanceEntry?.deposit) renderAll();
    }
  }
  if (!window.attendanceEntry?.deposit) renderAll();
}

async function ensureAdminPaymentCancelReady(item = {}) {
  const client = window.TennisNoteDataClient;
  if (!client?.invokeFunction || !client.readiness?.().ready) {
    billingLogs.unshift(`${item.member || "회원"} ${item.item || "결제"} 취소 차단: Supabase 연결값 없음`);
    renderAll();
    showToast("Supabase 연결 후 결제취소 가능");
    return false;
  }
  if (!client.getSession?.()?.access_token) {
    billingLogs.unshift(`${item.member || "회원"} ${item.item || "결제"} 취소 차단: 관리자 로그인 필요`);
    renderAll();
    showToast("관리자 로그인 후 결제취소 가능");
    return false;
  }
  if (!adminPaymentCancelReady()) {
    await refreshAdminImportAuthState();
  }
  if (!adminPaymentCancelReady()) {
    billingLogs.unshift(`${item.member || "회원"} ${item.item || "결제"} 취소 차단: 관리자 권한 확인 필요`);
    renderAll();
    showToast("관리자 권한 계정만 결제취소 가능");
    return false;
  }
  return true;
}

async function loadAdminSettlementSupportData() {
  const client = window.TennisNoteDataClient;
  if (!client?.selectRows) return false;
  const readAll = (table, options) => (client.selectAllRows || client.selectRows).call(client, table, {
    limit: 500,
    pageSize: 500,
    maxRows: 20000,
    ...options,
  });
  const [lessonRecords, substituteAssignments, settlementTicketRows] = await Promise.all([
    readAll("tn_lesson_records", {
      select: "id,lesson_id,coach_role_id,coach_comment,next_curriculum_ref_id,deducted_ticket_id,deducted_sessions,completed_at,tn_lessons(member_ticket_id,duration_minutes)",
      order: "id.asc",
    }).catch(() => client.selectRows("tn_lesson_records", {
      select: "id,lesson_id,coach_role_id,coach_comment,next_curriculum_ref_id,deducted_sessions,completed_at",
      limit: 500,
    }).catch(() => adminLiveDataState.lessonRecords || [])),
    readAll("tn_lesson_substitute_assignments", {
      select: "id,lesson_id,branch_id,original_coach_role_id,substitute_coach_role_id,settlement_mode,hourly_amount,status,reason,assigned_at,ended_at",
      order: "assigned_at.desc",
    }).catch(() => adminLiveDataState.substituteAssignments || []),
    readAll("tn_member_tickets", {
      select: "id,user_id,product_id,branch_id,coach_role_id,total_sessions,used_sessions,remaining_sessions,starts_on,expires_on,status,purchased_price,updated_at",
      order: "id.asc",
    }).catch(() => []),
  ]);
  Object.assign(adminLiveDataState, {
    lessonRecords,
    substituteAssignments,
    settlementTickets: settlementTicketRows.length
      ? mapAdminSettlementTicketRows(settlementTicketRows)
      : adminLiveDataState.settlementTickets || [],
  });
  return true;
}

const effectiveSettlementPreview = { signature: "", loading: false, results: [], requestId: 0, context: null, error: "" };

async function refreshEffectiveSettlementPreview(signature) {
  const branchId = activeOperationBranchId();
  const settlementMonth = `${state.billingMonth}-01`;
  const client = window.TennisNoteDataClient;
  const entries = adminLiveSettlementCoaches();
  const context = effectiveSettlementPreviewContext(signature);
  effectiveSettlementPreview.signature = signature;
  if (!effectiveSettlementPreviewContextIsCurrent(context)) {
    invalidateEffectiveSettlementPreview("관리자 로그인과 서버 연결을 확인한 뒤 다시 불러와 주세요.");
    renderEffectiveSettlementPreview();
    return;
  }
  const requestId = ++effectiveSettlementPreview.requestId;
  const requestIsCurrent = () => requestId === effectiveSettlementPreview.requestId
    && effectiveSettlementPreviewContextIsCurrent(context);
  effectiveSettlementPreview.context = context;
  effectiveSettlementPreview.results = [];
  effectiveSettlementPreview.error = "";
  effectiveSettlementPreview.loading = true;
  renderEffectiveSettlementPreview();
  const results = await Promise.all(entries.map(async (coach) => {
    const scope = { branchId, coachRoleId: coach.serverRoleId, settlementMonth };
    try {
      if (!requestIsCurrent()) return null;
      const result = await window.TennisNoteSettlementPolicy.readProjection(client, scope);
      if (!requestIsCurrent()) return null;
      return { coach, value: result };
    } catch (error) {
      if (!requestIsCurrent()) return null;
      const code = String(error?.payload?.message || error?.message || "");
      const errorCode = code.includes("settlement_hold_substitute_manual_approval_required")
        ? "settlement_hold_substitute_manual_approval_required" : "";
      if (!errorCode) return { coach, error: window.TennisNoteSettlementAdjustment.effectiveError(error), errorCode: "" };
      try {
        const listed = await client.rpc("tn_admin_list_substitute_manual_candidates", {
          target_branch_id: branchId, target_coach_role_id: coach.serverRoleId, target_month: settlementMonth,
        });
        if (!requestIsCurrent()) return null;
        const candidates = validatedR3SubstituteDecisionCandidates(listed, scope);
        return { coach, error: window.TennisNoteSettlementAdjustment.effectiveError(error), errorCode,
          candidates, candidateLoadError: candidates.length ? "" : "정확한 대타 귀속 근거를 찾지 못했습니다." };
      } catch (_) {
        if (!requestIsCurrent()) return null;
        return { coach, error: window.TennisNoteSettlementAdjustment.effectiveError(error), errorCode,
          candidates: [], candidateLoadError: "대타 귀속 근거를 불러오지 못했습니다. 저장은 차단됐습니다." };
      }
    }
  }));
  if (requestId !== effectiveSettlementPreview.requestId) return;
  if (!requestIsCurrent()) {
    invalidateEffectiveSettlementPreview();
    renderEffectiveSettlementPreview();
    return;
  }
  effectiveSettlementPreview.results = results.filter(Boolean);
  effectiveSettlementPreview.loading = false;
  renderEffectiveSettlementPreview();
}
const adminSettlementHistory = { coachRoleId: "", key: "", request: 0, loading: false, value: null, message: "코치를 선택한 뒤 확정 이력을 조회해 주세요.", sessionToken: "", profileId: "" };
const adminMonthlySettlementWrite = {
  requestId: 0, status: "EMPTY", loading: false, submitting: false, message: "계산 결과를 먼저 확인해 주세요.",
  preview: null, scopeState: null, signature: "", snapshotOperationKey: "", confirmationOperationKey: "",
  payoutState: null, payoutReadValid: false, payoutLoading: false, payoutSubmitting: false,
  payoutRequestId: 0, payoutOperationSignature: "", payoutOperationKey: "",
  payoutReverseOperationSignature: "", payoutReverseOperationKey: "", payoutMessage: "", payoutUncertain: false,
};

function resetAdminMonthlySettlementWrite() {
  adminMonthlySettlementWrite.requestId += 1;
  adminMonthlySettlementWrite.status = "EMPTY";
  adminMonthlySettlementWrite.loading = false;
  adminMonthlySettlementWrite.submitting = false;
  adminMonthlySettlementWrite.message = "계산 결과를 먼저 확인해 주세요.";
  adminMonthlySettlementWrite.preview = null;
  adminMonthlySettlementWrite.scopeState = null;
  adminMonthlySettlementWrite.signature = "";
  adminMonthlySettlementWrite.snapshotOperationKey = "";
  adminMonthlySettlementWrite.confirmationOperationKey = "";
  adminMonthlySettlementWrite.payoutState = null;
  adminMonthlySettlementWrite.payoutReadValid = false;
  adminMonthlySettlementWrite.payoutLoading = false;
  adminMonthlySettlementWrite.payoutSubmitting = false;
  adminMonthlySettlementWrite.payoutRequestId += 1;
  adminMonthlySettlementWrite.payoutOperationSignature = "";
  adminMonthlySettlementWrite.payoutOperationKey = "";
  adminMonthlySettlementWrite.payoutReverseOperationSignature = "";
  adminMonthlySettlementWrite.payoutReverseOperationKey = "";
  adminMonthlySettlementWrite.payoutMessage = "";
  adminMonthlySettlementWrite.payoutUncertain = false;
}

function resetAdminSettlementHistory() {
  adminSettlementHistory.request += 1;
  adminSettlementHistory.loading = false;
  adminSettlementHistory.value = null;
  adminSettlementHistory.key = "";
  adminSettlementHistory.sessionToken = "";
  adminSettlementHistory.profileId = "";
  adminSettlementHistory.message = "코치를 선택한 뒤 확정 이력을 조회해 주세요.";
  resetAdminMonthlySettlementWrite();
}
function adminSettlementHistoryAccessReady() {
  return operationsRole() === "admin" && operationsAccessReady() && adminApprovalReady() && !adminPinNeedsSetup() && (!isAdminViewLocked("billing") || isAdminUnlocked()) && !adminDemoMode;
}
async function readMonthlySettlementConfirmation(scope, expectedSourceFingerprint = "") {
  return window.TennisNoteDataClient.rpc("tn_admin_monthly_settlement_scope_state", {
    target_branch_id: scope.branchId,
    target_coach_role_id: scope.coachRoleId,
    target_month: scope.settlementMonth,
    expected_source_fingerprint: expectedSourceFingerprint,
  });
}
async function refreshAdminSettlementHistory() {
  const scope = adminSettlementHistoryScope();
  const client = window.TennisNoteDataClient;
  const token = client?.getSession?.()?.access_token || "";
  const profileId = String(adminImportAuthState.profile?.id || "");
  const eligible = adminSettlementHistoryCoaches().filter((coach) => String(coach.serverRoleId) === scope.coachRoleId);
  if (!adminSettlementHistoryAccessReady() || !profileId || !token || !client?.rpc || eligible.length !== 1 || !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(scope.settlementMonth)) {
    resetAdminSettlementHistory();
    adminSettlementHistory.message = "관리자 권한·잠금·지점과 정확한 코치를 먼저 확인해 주세요.";
    renderAdminSettlementHistory();
    return false;
  }
  const key = adminSettlementHistoryScopeKey(scope);
  if (adminSettlementHistory.loading && adminSettlementHistory.key === key && adminSettlementHistory.sessionToken === token && adminSettlementHistory.profileId === profileId) return false;
  const request = ++adminSettlementHistory.request;
  Object.assign(adminSettlementHistory, { key, loading: true, value: null, message: "확정 이력을 확인하고 있습니다.", sessionToken: token, profileId });
  renderAdminSettlementHistory();
  const current = () => request === adminSettlementHistory.request && key === adminSettlementHistoryScopeKey() && token === client.getSession?.()?.access_token && profileId === String(adminImportAuthState.profile?.id || "") && adminSettlementHistoryAccessReady() && adminSettlementHistoryCoaches().filter((coach) => String(coach.serverRoleId) === scope.coachRoleId).length === 1;
  try {
    const value = await readMonthlySettlementConfirmation(scope);
    if (!current()) return false;
    if (!adminSettlementHistoryPayloadIsExact(value, scope)) throw Error("history_scope_invalid");
    adminSettlementHistory.value = value.state === "CONFIRMED" ? value : null;
    adminSettlementHistory.message = value.state === "CONFIRMED" ? "확정 당시 계산본입니다. 이 화면에서 계산본 확정과 수동 지급 기록은 가능하지만 실제 송금은 하지 않습니다." : value.state === "CALCULATED" ? "계산본은 있으나 아직 확정되지 않았습니다." : "선택한 월의 확정 이력이 없습니다.";
    return true;
  } catch (error) {
    if (current()) { adminSettlementHistory.value = null; adminSettlementHistory.message = "확정 이력을 불러오지 못했습니다. 권한·네트워크와 대상 범위를 확인한 뒤 다시 조회해 주세요."; }
    return false;
  } finally {
    if (request === adminSettlementHistory.request) {
      if (!current()) resetAdminSettlementHistory();
      adminSettlementHistory.loading = false;
      renderAdminSettlementHistory();
    }
  }
}
function effectiveSettlementPreviewContext(signature = effectiveSettlementPreviewSignature()) {
  const client = window.TennisNoteDataClient;
  // Credential comparison is memory-only, never part of a serialized signature.
  return {
    signature,
    client,
    sessionToken: client?.getSession?.()?.access_token || "",
    profileId: String(adminImportAuthState.profile?.id || ""),
    authUserId: String(adminImportAuthState.user?.id || ""),
  };
}
function effectiveSettlementPreviewContextIsCurrent(context, includeScope = true) {
  return Boolean(context?.client?.rpc && context.sessionToken && context.profileId && context.authUserId
    && (!includeScope || context.signature === effectiveSettlementPreviewSignature())
    && context.client === window.TennisNoteDataClient
    && context.sessionToken === (context.client.getSession?.()?.access_token || "")
    && context.profileId === String(adminImportAuthState.profile?.id || "")
    && context.authUserId === String(adminImportAuthState.user?.id || "")
    && operationsRole() === "admin" && adminApprovalReady());
}
function invalidateEffectiveSettlementPreview(message = "로그인 또는 조회 범위가 변경되었습니다. 현재 권한으로 다시 불러와 주세요.") {
  effectiveSettlementPreview.requestId += 1;
  effectiveSettlementPreview.signature = effectiveSettlementPreviewSignature();
  effectiveSettlementPreview.loading = false;
  effectiveSettlementPreview.results = [];
  effectiveSettlementPreview.context = null;
  effectiveSettlementPreview.error = message;
}

const adminSettlementPolicyWatchers = new Map();
function stopAdminSettlementPolicyWatchers() {
  for (const w of adminSettlementPolicyWatchers.values()) w.dispose();
  adminSettlementPolicyWatchers.clear();
}
function ensureAdminSettlementPolicyWatchers() {
  if (state.view !== "billing" || !adminApprovalReady() || operationsRole() !== "admin") { stopAdminSettlementPolicyWatchers(); return; }
  const roles = adminLiveSettlementCoaches();
  for (const [role, w] of adminSettlementPolicyWatchers) {
    if (!roles.some((c) => c.serverRoleId === role)) { w.dispose(); adminSettlementPolicyWatchers.delete(role); }
  }
  for (const coach of roles) {
    if (adminSettlementPolicyWatchers.has(coach.serverRoleId)) continue;
    const eligible = () => adminLiveSettlementCoaches().some((c) => c.serverRoleId === coach.serverRoleId);
    const scope = () => ({ branchId: activeOperationBranchId(), coachRoleId: coach.serverRoleId,
      settlementMonth: `${state.billingMonth}-01`, contextKey: JSON.stringify([adminImportAuthState.profile?.id,
        adminImportAuthState.user?.id, window.TennisNoteDataClient?.getSession?.()?.access_token]) });
    const w = window.TennisNoteSettlementPolicy.watch({ scope, client: () => window.TennisNoteDataClient,
      visible: () => !document.hidden && state.view === "billing" && operationsRole() === "admin" && adminApprovalReady()
        && eligible(),
      stale(message) {
        if (!eligible()) return;
        // Invalidate earlier ordinary reads before accepting a newer watcher response.
        effectiveSettlementPreview.requestId += 1;
        effectiveSettlementPreview.loading = false;
        effectiveSettlementPreview.context = effectiveSettlementPreviewContext(effectiveSettlementPreviewSignature());
        // Clear the whole current revision set, so a new label cannot accompany a cached amount.
        const old = effectiveSettlementPreview.results.find((r) => r.coach.serverRoleId === coach.serverRoleId);
        if (old) { delete old.value; old.error = message; old.errorCode = ""; renderEffectiveSettlementPreview(); }
      },
      accept(view, s) {
        if (!eligible() || s.branchId !== activeOperationBranchId() || s.settlementMonth !== `${state.billingMonth}-01`) return;
        const row = { coach, policy: view.policy };
        if (["UNCONFIRMED", "LOCKED"].includes(view.state)) row.value = window.TennisNoteSettlementPolicy.project(view, s);
        else row.error = view.state === "LOCKED" ? "이미 확정된 월 · 원래 금액은 확정 이력에서 확인해 주세요."
          : "정산 기준 확인 필요 · 결제·기간 근거를 확인해 주세요.";
        const index = effectiveSettlementPreview.results.findIndex((r) => r.coach.serverRoleId === coach.serverRoleId);
        if (index < 0) effectiveSettlementPreview.results.push(row); else effectiveSettlementPreview.results[index] = row;
        renderEffectiveSettlementPreview();
      },
    });
    adminSettlementPolicyWatchers.set(coach.serverRoleId, w);
  }
}
window.addEventListener("pagehide", stopAdminSettlementPolicyWatchers);
