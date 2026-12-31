(function (root) {
  "use strict";
  const cache = new Map();
  const validAmount = (n) => typeof n === "number" && Number.isFinite(n) && n >= 0;
  const escape = (value) => (root.escapeHtml || root.escapeHtmlText)(String(value ?? ""));
  const money = (n) => validAmount(n) ? `${Math.round(n).toLocaleString("ko-KR")}원` : "확인 필요";
  const method = (id) => ({ tosspay: "토스페이", kakaopay: "카카오페이", naverpay: "네이버페이", card: "카드", bank_transfer: "계좌이체" }[id] || "결제수단 확인 필요");

  function orderLabel(applicationDiscount) {
    if (!validAmount(applicationDiscount)) return "쿠폰 여부 미확인 주문금액";
    return applicationDiscount > 0 ? "쿠폰 적용 후 주문금액" : "쿠폰 미적용 주문금액";
  }

  function details(row, role) {
    const lines = role === "coach"
        ? `<dt>결제 당시 기준</dt><dd>${row.settlementState === "confirmed" && validAmount(row.settlementGross) ? money(row.settlementGross * 10 / 11) + " · 부가세 제외 (현재 정산과 별도)" : "결제 당시 정산 근거 확인 필요"}</dd>`
        : `<dt>적용된 앱 할인쿠폰</dt><dd>${validAmount(row.applicationDiscount) ? (row.applicationDiscount > 0 ? money(row.applicationDiscount) + " · 주문에 반영" : "적용 없음") : "할인 정보 확인 필요"}</dd>
          <dt>${orderLabel(row.applicationDiscount)}</dt><dd>${money(row.orderAmount)}</dd>
          <dt>결제사 할인</dt><dd>${validAmount(row.providerDiscount) ? (row.providerDiscount > 0 ? "−" + money(row.providerDiscount) : "적용 없음") : "PG 확인 미확인"}</dd>
          <dt>PG 확인 실결제</dt><dd>${validAmount(row.actualPaid) ? money(row.actualPaid) : "PG 확인 미확인"}</dd>`;
    const notice = role === "admin" ? `<dt>담당 코치 알림</dt><dd>${escape(({queued:"알림 생성됨 · 전달 상태 별도 확인",disabled:"생성 시 지점 설정 꺼짐",pending:"회원권 연결 후 담당 확인",recipient_review:"수신 담당 확인 필요",queue_review:"알림 생성 확인 필요"})[row.staffNoticeState] || "알림 상태 별도 확인")}</dd>` : "";
    return `<dl class="tn-payment-pricing">${lines}${notice}</dl>`;
  }

  function markup(payload, role) {
    if (!["admin", "coach", "member"].includes(role)) return "";
    if (!payload || payload.role !== role || !Array.isArray(payload.rows)) {
      return '<section class="tn-payment-activity"><h3>결제 내역</h3><p role="status">결제 정보를 확인하고 있습니다.</p></section>';
    }
    if (payload.unavailable) return '<section class="tn-payment-activity"><h3>결제 내역</h3><p role="status">결제 정보를 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.</p></section>';
    const rows = payload.rows.slice(0, 100);
    const title = role === "coach" ? "담당 회원 결제 내역" : role === "member" ? "내 결제 내역" : "결제·할인 내역";
    return `<section class="tn-payment-activity" aria-label="${title}">${role === "coach" ? "" : `<h3>${title}</h3>`}${rows.length ? rows.map((row) => {
      const confirmed = row.status === "verified";
      const linked = confirmed && row.ticketLinked;
      const statusText = linked ? "결제 확인 · 회원권 연결 완료" : confirmed ? "결제 확인 · 회원권 연결 확인 중"
        : ({ ready: "결제 진행 중", failed: "결제 실패", cancelled: "결제 취소", refunded: "환불 완료" }[row.status] || "결제 상태 확인 필요");
      if (role === "coach") {
        const short = linked ? "연결 완료" : confirmed ? "연결 확인 중" : ({ready:"결제 진행 중",failed:"결제 실패",cancelled:"결제 취소",refunded:"환불 완료"}[row.status] || "확인 필요");
        return `<details class="tn-payment-entry"><summary><strong>${escape(row.member || "담당 회원")}</strong><span>${escape(short)} · ${escape(method(row.method))}</span></summary>${details(row, role)}</details>`;
      }
      return `<article class="tn-payment-entry"><strong>${escape(role === "member" ? method(row.method) : row.member || "담당 회원")}</strong>
        <p>${escape(method(row.method))} · ${escape(statusText)}</p>
        ${details(row, role)}${role === "admin" ? `<small>${escape(row.settlementState === "confirmed" ? "결제 당시 증거 확인됨 · 미확정 정산은 현재 설정 적용 · 확정 내역 보존" : "결제 당시 정산 근거 확인 필요")}</small>` : ""}</article>`;
    }).join("") : '<p role="status">표시할 결제 내역이 없습니다.</p>'}</section>`;
  }

  let cacheClient = null;
  let cacheScope = "";
  let sequence = 0;

  function resetActivityCache() {
    cache.clear();
    cacheClient = null;
    cacheScope = "";
  }

  root.addEventListener?.("pagehide", resetActivityCache);

  async function read(client, context) {
    const { role, actorKey, ownerKey } = context || {};
    const branchId = context?.branchId || null;
    const paymentId = context?.paymentId || null;
    const current = () => actorKey && ownerKey && typeof context.isCurrent === "function"
      && context.isCurrent() && context.role === role && context.actorKey === actorKey
      && context.ownerKey === ownerKey && (context.branchId || null) === branchId
      && (context.paymentId || null) === paymentId;
    try {
      if (!current()) {
        resetActivityCache();
        return null;
      }
    } catch (error) {
      resetActivityCache();
      throw error;
    }
    const scope = JSON.stringify([role, actorKey, ownerKey, branchId]);
    if (cacheClient !== client || cacheScope !== scope) {
      cache.clear();
      cacheClient = client;
      cacheScope = scope;
    }
    const previous = cache.get(paymentId);
    const age = previous?.value ? Date.now() - previous.at : -1;
    if (age >= 0 && age < 60_000 && !context.force) return previous.value;

    // Replace the old value before dispatch. Only the latest request for this key may publish.
    const request = { order: ++sequence };
    cache.set(paymentId, request);
    const ownsKey = () => cache.get(paymentId) === request;
    const discardOlder = () => {
      for (const [key, entry] of cache) {
        if (entry.order <= request.order) cache.delete(key);
      }
    };
    try {
      const value = await client.rpc("tn_payment_activity", {
        target_branch_id: branchId,
        target_payment_id: paymentId,
        target_coach_role_id: role === "coach" ? ownerKey : null,
      }, { requireFresh: true, requireCurrentSession: true, retryAuth: false });
      if (!ownsKey()) return null;
      if (!current()) {
        discardOlder();
        return null;
      }
      const data = Array.isArray(value) ? value[0] : value;
      if (!data || data.actorId !== actorKey || (role === "coach" && data.coachRoleId !== ownerKey) || data.role !== role || data.branchId !== branchId || !Array.isArray(data.rows)) {
        throw new Error("payment_activity_scope_mismatch");
      }
      if (data.unavailable) {
        discardOlder();
        return data;
      }
      request.at = Date.now();
      request.value = data;
      return data;
    } catch (error) {
      if (!ownsKey()) return null;
      discardOlder();
      if (!current()) return null;
      throw error;
    }
  }

  root.TennisNotePaymentActivity = { markup, details, read, orderLabel };
})(globalThis);
