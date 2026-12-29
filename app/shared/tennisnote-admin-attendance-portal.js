(function (root) {
  "use strict";
  let scopeReader = null;
  let cached = null;
  let pending = null;
  let opening = false;
  let generation = 0;
  const buttons = () => [...document.querySelectorAll("[data-open-admin-attendance-portal]")];
  function hide() { buttons().forEach(button => { button.hidden = true; }); }
  function scope() {
    const client = root.TennisNoteDataClient;
    const value = scopeReader?.();
    const session = client?.getSession?.();
    const subject = client?.sessionSubject?.(session);
    return client && value?.profileId && session?.access_token && subject
      ? { client, profileId: String(value.profileId), branchId: String(value.branchId || ""), subject, token: session.access_token }
      : null;
  }
  function same(a) {
    const b = scope();
    return !!a && !!b && a.client === b.client && a.profileId === b.profileId
      && a.branchId === b.branchId && a.subject === b.subject && a.token === b.token && !document.hidden;
  }
  async function verify(force = false) {
    const current = scope();
    if (!current || document.hidden) { hide(); cached = null; return null; }
    if (!force && cached && same(cached.scope) && Date.now() - cached.at < 20_000) return cached.admin ? cached.scope : null;
    if (pending) return null;
    hide();
    const requestGeneration = ++generation;
    pending = current;
    try {
      const opts = { requireCurrentSession: true, retryAuth: false, timeoutMs: 6000 };
      const identity = await current.client.rpc("tn_current_identity_context", {}, opts);
      if (requestGeneration !== generation || !same(current) || identity?.status !== "ok" || identity.actorUserId !== current.profileId) return null;
      const rows = await current.client.selectRows("tn_users", {
        ...opts, requireFresh: true, select: "id,role,status", filters: { id: current.profileId }, limit: 2,
      });
      if (requestGeneration !== generation || !same(current)) return null;
      const admin = Array.isArray(rows) && rows.length === 1 && rows[0]?.id === current.profileId
        && rows[0].role === "admin" && rows[0].status === "active";
      cached = { scope: current, at: Date.now(), admin };
      buttons().forEach(button => { button.hidden = !admin; });
      return admin ? current : null;
    } catch { hide(); cached = null; return null; }
    finally { if (pending === current) pending = null; }
  }
  function refresh(reader) {
    scopeReader = reader;
    if (cached && !same(cached.scope)) { generation++; cached = null; hide(); }
    void verify();
  }
  async function open() {
    if (opening) return false;
    opening = true;
    try {
      const verified = await verify(true);
      const portal = root.TennisNoteRuntimeEnvironment?.resolvePortal?.("admin");
      if (!verified || !same(verified) || !portal?.ok) return false;
      const url = new URL(portal.url);
      // The signed environment owns the destination. No auth, customer or operation IDs in the URL.
      if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return false;
      const browser = root.Capacitor?.Plugins?.Browser;
      if (browser?.open) await browser.open({ url: url.href });
      else root.location.assign(url.href);
      return true;
    } finally { opening = false; }
  }
  document.addEventListener("click", event => {
    const target = event.target.closest?.("[data-open-admin-attendance-portal]");
    if (!target) return;
    event.preventDefault();
    void open().then(ok => { if (!ok) root.showToast?.("현재 관리자 권한과 연결 상태를 다시 확인해 주세요."); })
      .catch(() => root.showToast?.("관리자 화면을 열지 못했습니다. 기존 로그인은 유지됩니다."));
  });
  document.addEventListener("visibilitychange", () => {
    generation++; cached = null; hide();
    if (!document.hidden) void verify();
  });
  root.TennisNoteAdminAttendancePortal = Object.freeze({ refresh, open });
})(window);
