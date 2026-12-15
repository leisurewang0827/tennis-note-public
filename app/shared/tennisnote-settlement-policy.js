/* Server-authoritative policy views. localStorage is never a policy authority. */
(function (global) {
  "use strict";
  const hex = /^[a-f0-9]{64}$/;
  const basisLabel = (basis) => basis === "historical_cash"
    ? "일반결제 현금가 · 할인결제 실결제" : basis === "pg_actual_paid"
      ? "일반·할인결제 모두 실결제" : "기존 결제 증거 기준";
  function policy(value, scope) {
    if (!value || value.branchId !== scope.branchId || value.coachRoleId !== scope.coachRoleId
      || !Number.isSafeInteger(value.revision) || value.revision < 0 || !hex.test(value.termsFingerprint || "")
      || value.configured !== (value.revision > 0) || value.vatNumerator !== 10 || value.vatDenominator !== 11
      || value.discountedBasis !== "verified_pg_actual_paid"
      || (value.configured && (!["historical_cash", "pg_actual_paid"].includes(value.normalBasis)
        || value.policyVersion !== "coach_basis_ex_vat_v2"))) throw Error("settlement_policy_scope_or_version");
    return value;
  }
  const token = (p) => JSON.stringify([p.revision, p.termsFingerprint]);
  const params = (s) => ({ target_branch_id: s.branchId, target_coach_role_id: s.coachRoleId });
  function validateView(v, scope) {
    if (v?.ok !== true) throw Error("settlement_policy_view_invalid");
    const p = policy(v.policy, scope);
    if (v.state === "UNCONFIRMED") {
      const bound = v.projection?.sourceManifest?.basisPolicy;
      if (p.configured && (!bound || token(policy(bound, scope)) !== token(p))) throw Error("settlement_policy_projection_revision");
      global.TennisNoteSettlementAdjustment.effectiveProjection(v.projection, scope);
    } else if (v.state === "LOCKED") {
      if (v.locked?.confirmation?.status !== "confirmed" || v.locked?.scope?.branchId !== scope.branchId
        || v.locked.scope.coachRoleId !== scope.coachRoleId || v.locked.scope.settlementMonth !== scope.settlementMonth) {
        throw Error("settlement_policy_lock_invalid");
      }
      frozenProjection(v, scope);
    } else if (v.state !== "REVIEW_REQUIRED" || !/^settlement_hold_[a-z_]+$/.test(v.reason || "")) {
      throw Error("settlement_policy_state_invalid");
    }
    return v;
  }
  async function readView(client, scope) {
    return validateView(await client.rpc("tn_settlement_policy_view", { ...params(scope), target_month: scope.settlementMonth },
      { requireCurrentSession: true, retryAuth: false }), scope);
  }
  async function readProjection(client, scope) {
    const view = await readView(client, scope);
    if (view.state === "REVIEW_REQUIRED") throw Error(view.reason);
    return project(view, scope);
  }
  function frozenProjection(view, scope) {
    const frozen = view.frozen, lock = view.locked;
    if (frozen?.ok !== true || frozen.snapshotId !== lock.snapshot?.snapshotId
      || frozen.sourceFingerprint !== lock.snapshot?.sourceFingerprint || !hex.test(frozen.sourceFingerprint || "")
      || frozen.scope?.branchId !== scope.branchId || frozen.scope?.coachRoleId !== scope.coachRoleId
      || frozen.scope?.settlementMonth !== scope.settlementMonth || !Number.isSafeInteger(frozen.revision)
      || frozen.revision !== lock.snapshot.revision || frozen.revision < 1) throw Error("settlement_policy_frozen_invalid");
    const totals = frozen.totals;
    for (const k of ["totalSettlementAmount", "ownSettlementAmount", "substituteSettlementAmount", "substituteSessionCount",
      "revenueAmount", "settledSessions", "settledMinutes", "paymentCount"]) {
      if (!Number.isSafeInteger(totals?.[k]) || totals[k] < 0 || totals[k] !== lock.snapshot.totals?.[k]) {
        throw Error("settlement_policy_frozen_totals_invalid");
      }
    }
    if (totals.ownSettlementAmount + totals.substituteSettlementAmount !== totals.totalSettlementAmount) throw Error("settlement_policy_frozen_totals_invalid");
    const applied = frozen.sourceManifest?.basisPolicy;
    const appliedRevision = Number.isSafeInteger(applied?.revision) && applied.revision > 0 ? applied.revision : null;
    const label = appliedRevision !== null ? `확정 당시 기준 v${appliedRevision} · 원본 보존` : "기존 확정 기준 · 버전 미기록 · 원본 보존";
    return { ...frozen, locked: true, confirmationReady: false, currentPolicyRevision: view.policy.revision,
      frozenAppliedRevision: appliedRevision, policyLabel: label, ruleType: "frozen_confirmation",
      coachRoleId: scope.coachRoleId, branchId: scope.branchId, month: scope.settlementMonth.slice(0, 7),
      estimatedSettlement: totals.totalSettlementAmount, ownSettlement: totals.ownSettlementAmount,
      substituteSettlement: totals.substituteSettlementAmount, substituteSessionCount: totals.substituteSessionCount,
      revenueAmount: totals.revenueAmount, settledSessions: totals.settledSessions, settledMinutes: totals.settledMinutes,
      paymentCount: totals.paymentCount, rows: [] };
  }
  function project(view, scope) {
    if (view.state === "LOCKED") return frozenProjection(view, scope);
    if (view.state !== "UNCONFIRMED") throw Error(view.reason || "settlement_hold_policy_review");
    return global.TennisNoteSettlementAdjustment.effectiveProjection(view.projection, scope);
  }
  // One in-flight read per watcher. Context includes actor/session identity in RAM only.
  function watch(options) {
    let disposed = false, flight = null, again = false, known = "", currentKey = "";
    const clock = options.clock || global;
    function capture() {
      if (disposed || !options.visible()) return null;
      const s = options.scope();
      return s?.branchId && s?.coachRoleId && s?.settlementMonth && s?.contextKey ? s : null;
    }
    const key = (s) => JSON.stringify([s.branchId, s.coachRoleId, s.settlementMonth, s.contextKey]);
    const still = (s) => { const now = capture(); return Boolean(now && key(now) === key(s)); };
    async function tick(force = false) {
      const s = capture();
      if (!s) { known = ""; currentKey = ""; return false; }
      if (flight) { if (force) again = true; return flight; }
      flight = (async () => {
        try {
          if (currentKey !== key(s)) { currentKey = key(s); known = ""; force = true; }
          const client = options.client();
          const head = policy(await client.rpc("tn_settlement_policy_revision", params(s),
            { requireCurrentSession: true, retryAuth: false }), s);
          if (!still(s)) return false;
          if (force || token(head) !== known) {
            options.stale("서버 정산 기준을 확인 중입니다.");
            const view = await readView(client, s);
            if (!still(s)) return false;
            if (view.policy.revision < head.revision) throw Error("settlement_policy_old_response");
            if (view.policy.revision === head.revision && view.policy.termsFingerprint !== head.termsFingerprint) {
              // An external term write may have happened between probe and view; next read must reconcile.
              throw Error("settlement_policy_terms_changed");
            }
            known = token(view.policy);
            options.accept(view, s);
          }
          return true;
        } catch (_error) {
          if (still(s)) { known = ""; options.stale("최신 정산 기준 확인 필요 · 이전 금액을 현재 기준으로 표시하지 않습니다."); }
          return false;
        }
      })();
      try { return await flight; }
      finally { flight = null; if (again && !disposed) { again = false; void tick(true); } }
    }
    const resume = () => { if (capture()) void tick(true); };
    const visibility = () => { if (capture()) resume(); else { known = ""; currentKey = ""; } };
    const interval = clock.setInterval(() => { if (capture()) void tick(); }, 5000);
    global.addEventListener?.("focus", resume);
    global.addEventListener?.("pageshow", resume);
    global.document?.addEventListener?.("visibilitychange", visibility);
    let nativeHandle = null;
    const app = global.Capacitor?.Plugins?.App;
    if (app?.addListener) Promise.resolve(app.addListener("appStateChange", (value) => {
      if (value?.isActive) resume();
    })).then((h) => { if (disposed) h?.remove?.(); else nativeHandle = h; }).catch(() => {});
    return { refresh: () => tick(true), dispose() {
      disposed = true; again = false; clock.clearInterval(interval);
      global.removeEventListener?.("focus", resume); global.removeEventListener?.("pageshow", resume);
      global.document?.removeEventListener?.("visibilitychange", visibility); nativeHandle?.remove?.();
    } };
  }
  global.TennisNoteSettlementPolicy = Object.freeze({ policy, token, params, basisLabel, validateView, readView, readProjection, project, watch });
})(window);
