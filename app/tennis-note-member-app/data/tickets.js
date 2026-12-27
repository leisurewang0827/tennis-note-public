// 서버에서 이용권에 붙일 것을 받아오는 함수들.
//
// domain/tickets.js 에 있었는데 판정이 아니라 서버 호출이라 여기로 옮겼다.
// layer-boundaries 검사가 잡았다.

async function attachLiveTicketProducts(client, rows = []) {
  const productIds = [...new Set(rows.map((row) => row.product_id).filter(Boolean))];
  if (!productIds.length) return rows;
  const productMap = {};
  await Promise.all(productIds.map(async (productId) => {
    try {
      const productRows = await client.selectRows("tn_membership_products", {
        select: "id,product_code,name,lesson_minutes,product_kind,total_sessions,frequency_per_week,group_size,schedule_scope,max_sessions_per_day,max_sessions_per_week,max_booking_days_per_week,makeup_anchor_minutes,validity_days,grace_days",
        filters: { id: productId },
        limit: 1,
      });
      if (productRows?.[0]) productMap[productId] = productRows[0];
    } catch {
      // Product names are a display enhancement; ticket counts still render without them.
    }
  }));
  return rows.map((row) => ({
    ...row,
    tn_membership_products: row.tn_membership_products || productMap[row.product_id] || null,
  }));
}

async function attachLiveTicketPayments(client, rows = [], actorId = "", ownLinks = []) {
  return Promise.all(rows.map(async row => {
    if (!row.id) return row;
    const fundedGroup = row.policy_snapshot?.groupCollectionContractVersion === 1 && row.policy_snapshot?.groupCollectionCycleId;
    const links = fundedGroup && actorId ? ownLinks.filter(link => link.ticket_id === row.id && link.group_account_id) : [];
    if (links.length === 1 && links[0].status === "refunded") {
      return { ...row, status: "refunded", tn_payments: null, sourcePaymentUnavailable: true };
    }
    if (fundedGroup && actorId && row.user_id !== actorId) {
      const hidden = { ...row, tn_payments: null, sourcePaymentUnavailable: true };
      if (links.length !== 1 || links[0].status !== "active" || !row.branch_id) return hidden;
      const groupId = links[0].group_account_id;
      try {
        const allocations = await client.selectRows("tn_payment_allocations", {
          select: "payment_id,group_account_id,ticket_id,beneficiary_user_id,allocated_amount",
          filters: { group_account_id: groupId, ticket_id: row.id, beneficiary_user_id: actorId }, limit: 2,
        });
        const share = allocations?.[0];
        if (!Array.isArray(allocations) || allocations.length !== 1 || !share?.payment_id
          || share.group_account_id !== groupId || share.ticket_id !== row.id || share.beneficiary_user_id !== actorId
          || !Number.isSafeInteger(share.allocated_amount) || share.allocated_amount <= 0) return hidden;
        const own = await client.selectRows("tn_payments", {
          select: "id,user_id,ticket_id,branch_id,provider_payment_id,method,status,amount,final_amount,refund_status,revenue_attribution_status",
          filters: { id: share.payment_id, ticket_id: row.id, branch_id: row.branch_id, user_id: actorId, status: "verified" }, limit: 2,
        });
        const paid = own?.[0];
        if (!Array.isArray(own) || own.length !== 1 || paid?.id !== share.payment_id
          || paid.user_id !== actorId || paid.ticket_id !== row.id || paid.branch_id !== row.branch_id
          || paid.status !== "verified" || !paid.provider_payment_id || paid.refund_status !== "none"
          || paid.amount !== share.allocated_amount || (paid.final_amount ?? paid.amount) !== share.allocated_amount
          || paid.revenue_attribution_status === "misconfirmation_excluded") return hidden;
        return { ...row, tn_payments: paid, sourcePaymentUnavailable: false };
      } catch {
        return hidden;
      }
    }
    const sourceId = row.source_payment_id;
    const existing = Array.isArray(row.tn_payments) ? row.tn_payments[0] : row.tn_payments;
    const filters = sourceId ? { id: sourceId } : { ticket_id: row.id, revenue_attribution_status: { neq: "misconfirmation_excluded" } };
    if (!sourceId && usable(existing)) filters.id = existing.id;
    const core = "id,ticket_id,user_id,branch_id,provider_payment_id,amount,final_amount,method,status,created_at,revenue_attribution_status";
    const refund = "refunded_amount,refund_status,refund_reason,refund_breakdown,refunded_at";
    async function read(select) {
      return client.selectRows("tn_payments", { select, filters, limit: 1 });
    }
    function usable(payment) {
      return Boolean(payment?.id
        && (!sourceId || payment.id === sourceId)
        && (payment.ticket_id === row.id || (sourceId && payment.ticket_id == null))
        && (!row.branch_id || payment.branch_id === row.branch_id)
        && (!row.user_id || payment.user_id === row.user_id)
        && payment.revenue_attribution_status !== "misconfirmation_excluded");
    }
    try {
      let payments;
      try {
        payments = await read(core + "," + refund);
      } catch (error) {
        if (error?.status !== 400 || !["42703","PGRST204"].includes(error?.payload?.code || error?.code)) throw error;
        payments = await read(core);
      }
      const payment = payments?.[0];
      const selected = !sourceId && usable(existing) && usable(payment) && existing.id === payment.id
        ? { ...existing, ...payment }
        : usable(payment) ? payment : null;
      return { ...row, tn_payments: selected, sourcePaymentUnavailable: !selected };
    } catch {
      return { ...row, tn_payments: null, sourcePaymentUnavailable: true };
    }
  }));
}

async function refreshPurchaseScheduleAvailability(options = {}) {
  if (state.dataMode !== "live" || !state.member?.profileId) return true;
  const client = window.TennisNoteDataClient;
  const product = purchaseFlowProduct();
  const context = purchaseDirectoryContext(product);
  if (!client?.rpc || !client.getSession?.()?.access_token || !context.branchId) {
    memberPurchaseDirectoryLoad = {
      key: context.key,
      status: "error",
      error: "member_purchase_directory_unavailable",
    };
    renderMembershipPurchaseFlow();
    return false;
  }

  const cached = memberPurchaseDirectoryCache;
  if (!options.force && cached?.key === context.key && Date.now() - cached.loadedAt < 10_000) {
    memberPurchaseDirectoryLoad = { key: context.key, status: "ready", error: "" };
    const removedCount = reconcilePurchaseSchedulesAfterRefresh(product);
    const weekChanged = alignPurchaseScheduleWeekToAvailability(product);
    if (weekChanged) saveSnapshot();
    if (removedCount) showToast("마감되거나 변경된 시간을 해제했습니다. 가능한 시간을 다시 선택해 주세요.");
    const flow = purchaseFlowState();
    if (flow.open && flow.step !== 4) renderMembershipPurchaseFlow();
    if (!$("#purchaseScheduleSheet")?.hidden) renderPurchaseScheduleSheet();
    return true;
  }

  const requestId = ++memberPurchaseDirectoryRequestSequence;
  memberPurchaseDirectoryLoad = { key: context.key, status: "loading", error: "" };
  if (purchaseFlowState().open && purchaseFlowState().step !== 4) renderMembershipPurchaseFlow();
  if (!$("#purchaseScheduleSheet")?.hidden) renderPurchaseScheduleSheet();
  try {
    const directory = await client.rpc("tn_member_purchase_coach_directory", {
      target_branch_id: context.branchId,
      target_from: context.from,
      target_to: context.to,
    });
    if (requestId !== memberPurchaseDirectoryRequestSequence
      || purchaseDirectoryContext(purchaseFlowProduct()).key !== context.key) return false;
    if (!directory
      || String(directory.branchId || "") !== context.branchId
      || !Array.isArray(directory.coaches)
      || !Array.isArray(directory.occupancy)
      || !Array.isArray(directory.operationDays)
      || !Array.isArray(directory.breakRules)) {
      throw new Error("member_purchase_directory_response_invalid");
    }
    memberPurchaseDirectoryCache = {
      key: context.key,
      loadedAt: Date.now(),
      directory,
    };
    memberPurchaseDirectoryLoad = { key: context.key, status: "ready", error: "" };
    const removedCount = reconcilePurchaseSchedulesAfterRefresh(product);
    const weekChanged = alignPurchaseScheduleWeekToAvailability(product);
    if (weekChanged) saveSnapshot();
    if (removedCount) showToast("마감되거나 변경된 시간을 해제했습니다. 가능한 시간을 다시 선택해 주세요.");
  } catch (error) {
    if (requestId !== memberPurchaseDirectoryRequestSequence) return false;
    memberPurchaseDirectoryLoad = {
      key: context.key,
      status: "error",
      error: error?.payload?.code || error?.message || "member_purchase_directory_failed",
    };
    console.warn("Tennis Note purchase directory failed", memberPurchaseDirectoryLoad.error);
  }
  const flow = purchaseFlowState();
  if (flow.open && flow.step !== 4) renderMembershipPurchaseFlow();
  if (!$("#purchaseScheduleSheet")?.hidden) renderPurchaseScheduleSheet();
  return purchaseScheduleAvailabilityState() === "ready";
}
