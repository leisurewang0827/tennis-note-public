// Existing DEV scoped purchase-booking receipt; current financial/identity handlers remain.
async function executeMemberPurchaseWrite(client, name, args, form, scoped) {
  if (scoped && form.dataset.purchaseWriteAttempted === "true") throw new Error("purchase_booking_attempt_already_sent");
  if (scoped) form.dataset.purchaseWriteAttempted = "true";
  return client.rpc(name, args, { requireCurrentSession: true, retryAuth: false });
}

function memberPurchaseBookingActor() {
  if (window.TennisNoteDevelopmentPreservation?.allowed?.("admin") !== true || operationsRole() !== "admin") return "";
  return window.TennisNoteDataClient?.sessionSubject?.() || "";
}

async function memberPurchaseBookingScope(branchId) {
  const actor = memberPurchaseBookingActor();
  if (!actor) return false;
  const cfg = window.TENNISNOTE_CONFIG || {};
  const scopes = {
    development: ["63350140ffe50d07136f3e5a27f66a20266c84ebf02987f536949c9a400ebcba", "a3411af2d9fd111fe98a592a8a4624a2e16fcb643a53d3a5a466c77534918a9d"],
    production: ["3b5646933760625e785b2bffbb463032add55c53f7ae85a98eb58ba9550e0a9a", "2fbcef11278dd22dde135fa72341cd5710a24003e0c70d7aed6b76e207259363"],
  };
  const expected = scopes[cfg.environment];
  if (!branchId || !expected || cfg.projectFingerprint !== expected[0] || operationsRole() !== "admin") return false;
  const digest = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(branchId)));
  const hash = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
  if (hash !== expected[1] || actor !== memberPurchaseBookingActor()) return false;
  if (memberManagementModalState.purchaseBookingActor !== actor) {
    memberManagementModalState.purchaseBookingActor = actor;
    memberManagementModalState.purchaseBookingBranches = new Set();
    memberManagementModalState.purchaseBookingStatus = new Map();
  }
  memberManagementModalState.purchaseBookingBranches ||= new Set();
  memberManagementModalState.purchaseBookingBranches.add(String(branchId));
  return true;
}

function memberPurchaseBookingSummary(raw, ticket, expectedUnits = null) {
  if (!raw || raw.contract !== "purchase-booking/1" || raw.ticketId !== ticket.serverTicketId
    || raw.userId !== ticket.serverUserId || raw.branchId !== ticket.branchId
    || raw.coachRoleId !== ticket.coachRoleId || raw.productId !== ticket.productId
    || raw.startsOn !== ticket.purchased || raw.expiresOn !== ticket.expires
    || raw.productKind !== ticket.productKind || raw.paymentVerified !== true) {
    throw new Error("purchase_booking_readback_scope");
  }
  for (const key of ["scheduledLessons", "plannedUnits", "invalidLessons", "duplicateSlots"]) {
    if (!Number.isSafeInteger(raw[key]) || raw[key] < 0) throw new Error("purchase_booking_readback_shape");
  }
  if (raw.invalidLessons || raw.duplicateSlots) throw new Error("purchase_booking_readback_integrity");
  const required = expectedUnits === null ? Number(ticket.remaining) : expectedUnits;
  if (!Number.isSafeInteger(required) || required < 0) throw new Error("purchase_booking_required_units");
  if (raw.plannedUnits > required || raw.scheduledLessons > raw.plannedUnits
    || (raw.scheduledLessons === 0 && raw.plannedUnits !== 0)) throw new Error("purchase_booking_readback_integrity");
  const missing = Math.max(0, required - raw.plannedUnits);
  return {
    ticketId: raw.ticketId,
    scheduledLessons: raw.scheduledLessons,
    plannedUnits: raw.plannedUnits,
    missingUnits: missing,
    complete: expectedUnits !== null && missing === 0,
    label: missing ? `예약 ${raw.scheduledLessons}건 · ${missing}회 미배정` : `예약 ${raw.scheduledLessons}건 확인`,
  };
}

async function loadMemberPurchaseBookingStatus(client, ticket, expectedUnits = null) {
  if (!ticket || !["regular", "group"].includes(ticket.productKind)
    || !(await memberPurchaseBookingScope(ticket.branchId))) return null;
  const actor = memberPurchaseBookingActor();
  memberManagementModalState.purchaseBookingStatus ||= new Map();
  const cache = memberManagementModalState.purchaseBookingStatus;
  cache.set(ticket.serverTicketId, { label: "예약 확인 중", complete: false });
  try {
    const raw = normalizedRpcResult(await client.rpc("tn_admin_purchase_booking_status", {
      target_ticket_id: ticket.serverTicketId,
    }, { requireCurrentSession: true, retryAuth: false }));
    if (!actor || actor !== memberPurchaseBookingActor() || memberManagementModalState.purchaseBookingActor !== actor) {
      throw new Error("purchase_booking_context_changed");
    }
    const summary = memberPurchaseBookingSummary(raw, ticket, expectedUnits);
    cache.set(ticket.serverTicketId, summary);
    return summary;
  } catch (error) {
    if (actor && actor === memberPurchaseBookingActor() && memberManagementModalState.purchaseBookingActor === actor) {
      cache.set(ticket.serverTicketId, { label: "예약 확인 필요", complete: false });
    }
    throw error;
  }
}

async function verifyMemberPurchaseBookingResult(client, payload, result, product) {
  if (!memberManagementProductSupportsRegularSchedule(product)) return null;
  const actor = memberPurchaseBookingActor();
  if (!actor) throw new Error("purchase_booking_context_changed");
  const normalized = normalizedRpcResult(result);
  const ticket = (adminLiveDataState.tickets || []).find((item) => item.serverTicketId === normalized.ticketId);
  if (!ticket || ticket.serverUserId !== normalized.userId) throw new Error("purchase_booking_readback_ticket");
  const scoped = await memberPurchaseBookingScope(ticket.branchId);
  if (actor !== memberPurchaseBookingActor()) throw new Error("purchase_booking_context_changed");
  if (!scoped) return null;
  const expectedUnits = Number(payload?.remainingSessions);
  const summary = await loadMemberPurchaseBookingStatus(client, ticket, expectedUnits);
  if (!summary || actor !== memberPurchaseBookingActor()) throw new Error("purchase_booking_context_changed");
  const deferred = payload?.createWithoutSchedule === true;
  if (normalized.scheduleCreated !== !deferred || normalized.scheduleDeferred !== deferred) {
    throw new Error("purchase_booking_readback_intent");
  }
  return { ...summary, deferred, ticket };
}

function memberPurchaseBookingStage(ticket) {
  const actor = memberPurchaseBookingActor();
  if (!actor || memberManagementModalState.purchaseBookingActor !== actor) return null;
  if (!ticket || !["regular", "group"].includes(ticket.productKind)
    || !memberManagementModalState.purchaseBookingBranches?.has(String(ticket.branchId))) return null;
  const coverage = memberManagementModalState.purchaseBookingStatus?.get(ticket.serverTicketId);
  return {
    code: "pending",
    label: coverage?.complete ? "수납·발급·예약 확인됨" : coverage?.label || "회원권 발급 · 예약 미확인",
    detail: Number.isSafeInteger(coverage?.plannedUnits)
      ? "현재 회원권에 연결된 실제 예약을 확인한 결과입니다."
      : "회원권 발급과 실제 예약은 별도로 확인합니다. 회원 상세를 새로고침해 예약 결과를 확인해 주세요.",
    action: "",
    actionLabel: "",
  };
}

async function refreshMemberPurchaseBookingCard(member, target) {
  const actor = memberPurchaseBookingActor();
  if (!actor) return;
  const host = target.querySelector("[data-purchase-booking-card]");
  const current = () => actor === memberPurchaseBookingActor() && host?.isConnected && target.querySelector("[data-purchase-booking-card]") === host
    && memberManagementModalState.action === "profile" && memberManagementModalState.memberId === member.id;
  const eligible = memberManagementTickets(member).filter((ticket) => ["regular", "group"].includes(ticket.productKind)
    && ["active", "paused"].includes(ticket.status) && Number(ticket.remaining) > 0
    && String(ticket.expires || "") >= adminLocalDateKey(new Date()));
  if (!host || !eligible.length) return;
  const scoped = await Promise.all(eligible.map((ticket) => memberPurchaseBookingScope(ticket.branchId)));
  if (!scoped.some(Boolean) || !current()) return;
  host.hidden = false;
  host.textContent = "예약 확인 중";
  const loaded = await loadAdminMemberDetail(member, { force: true, renderResult: false });
  if (!current()) return;
  const items = memberManagementTickets(member).filter((ticket) => ["regular", "group"].includes(ticket.productKind)
    && ["active", "paused"].includes(ticket.status) && Number(ticket.remaining) > 0
    && String(ticket.expires || "") >= adminLocalDateKey(new Date())
    && memberManagementModalState.purchaseBookingBranches?.has(String(ticket.branchId)));
  const rows = loaded ? items.map((ticket) => {
    const stage = memberPurchaseBookingStage(ticket);
    return `<strong>${escapeHtml(getTicketDisplayProduct(ticket) || "회원권")} · ${escapeHtml(stage.label)}</strong>
      <span>${escapeHtml(memberDetailDateLabel(ticket.purchased))}~${escapeHtml(memberDetailDateLabel(ticket.expires))}</span>`;
  }).join("") : "<strong>예약 확인 필요</strong>";
  host.innerHTML = `<section class="member-approval-card registration-stage-card is-pending tn-r4-purchase-booking-card"><div>
    <small>회원권별 예약 확인</small>${rows}
    <span>미배정·미확인 수업은 회원권을 다시 발급하지 말고 시간표와 조회 결과를 확인해 주세요.</span>
  </div></section>`;
}
