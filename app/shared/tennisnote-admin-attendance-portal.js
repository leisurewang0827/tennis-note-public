(function (root) {
  "use strict";
  const coachShell = document.currentScript?.hasAttribute("data-coach-attendance") === true;
  let scopeReader = null;
  let cached = null;
  let pending = null;
  let opening = false;
  let generation = 0;
  const buttons = () => [...document.querySelectorAll(coachShell ? "[data-open-admin-attendance-portal], [data-open-admin-deposit]" : "[data-open-admin-deposit]")];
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
      buttons().forEach(button => { button.hidden = !admin || (button.hasAttribute("data-open-admin-deposit") && !depositTarget()); });
      return admin ? current : null;
    } catch { hide(); cached = null; return null; }
    finally { if (pending === current) pending = null; }
  }
  function refresh(reader) {
    scopeReader = reader;
    if (panel && !same(panel.actor)) leavePortal();
    if (cached && !same(cached.scope)) { generation++; cached = null; hide(); }
    void verify();
  }
  // Only the verified application window can attach the schedule. No browser hand-off.
  let panel = null;
  function dirty(item) {
    try { return item.frame.contentWindow.attendanceUnsaved?.() === true; }
    catch { return false; }
  }
  function requestReturn() {
    if (!panel) return;
    if (panel.actor && same(panel.actor) &&
        dirty(panel) &&
        !root.confirm("저장하지 않은 내용이 있습니다. 앱으로 돌아갈까요?")) return;
    leavePortal();
  }
  function leavePortal() {
    const item = panel;
    if (!item) return;
    panel = null;
    clearTimeout(item.timer);
    clearInterval(item.monitor);
    item.dialog.close();
    item.dialog.remove();
    if (item.trigger?.isConnected) item.trigger.focus({ preventScroll: true });
  }
  function owns(item, source) {
    return panel === item && item.dialog.open && item.frame.contentWindow === source
      && same(item.actor) && !item.frame.hidden;
  }
  function portalHost(source) {
    const item = panel;
    if (!item || !source || !owns(item, source)) return null;
    try {
      const loc = source.location;
      if (loc.protocol !== location.protocol || loc.host !== location.host ||
        loc.search || loc.hash || !["/attendance-admin/", "/attendance-admin/index.html"].includes(loc.pathname)) return null;
    } catch { return null; }
    const valid = () => owns(item, source) && !item.paused;
    const fail = () => {
      if (panel === item) {
        leavePortal();
        root.showToast?.("관리자 권한 또는 네트워크를 확인한 뒤 다시 열어 주세요.");
      }
    };
    return Object.freeze({
      valid, fail, deposit:item.deposit,
      async authorize() {
        if (!valid()) return null;
        const actor = await verify(true);
        if (!actor || !valid() || !same(actor)) { fail(); return null; }
        return { user: { id: actor.subject }, site: actor.branchId || item.actor.chosenBranch || "", profile: { id: actor.profileId, role: "admin", status: "active" } };
      },
      ready(branch) {
        if (!valid() || !branch || ((item.actor.branchId || item.actor.chosenBranch) && String(branch) !== (item.actor.branchId || item.actor.chosenBranch))) return fail();
        clearTimeout(item.timer);
        item.frame.style.visibility = "visible";
        item.status.hidden = true;
      },
      exit() { if (panel === item) leavePortal(); },
    });
  }
  function mount(actor, deposit=false) {
    if (panel || !same(actor) || root !== root.top) return false;
    const dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", deposit ? "관리자 수납" : "관리자 웹 출결 관리");
    dialog.style.cssText = "position:fixed;inset:0;margin:0;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px);width:100%;height:100%;max-width:none;max-height:none;border:0;background:var(--paper,#fff);color:var(--ink,#19302a);box-sizing:border-box;overflow:hidden";
    const bar = document.createElement("div");
    bar.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px;padding:2px 12px;height:52px;box-sizing:border-box;border-bottom:1px solid var(--line,#ddd)";
    const back = document.createElement("button");
    back.type = "button";
    back.textContent = "‹ 앱으로 돌아가기";
    back.style.cssText = "background:transparent;color:inherit;border:0;font-weight:700;min-height:44px;padding:0 6px";
    const label = document.createElement("strong");
    label.textContent = deposit ? "입금 확인" : "관리자 출결 관리";
    bar.append(back, label);
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    status.textContent = deposit ? "입금 내역을 불러오고 있습니다." : "출결 시간표를 불러오고 있습니다.";
    status.style.textAlign = "center";
    const frame = document.createElement("iframe");
    frame.title = deposit ? "관리자 입금 확인" : "관리자 레슨시간표";
    frame.referrerPolicy = "no-referrer";
    frame.style.cssText = "display:block;border:0;width:100%;height:calc(100% - 52px);visibility:hidden";
    const item = { deposit, actor, frame, dialog, status, trigger: document.activeElement, paused: false, loaded: false };
    frame.addEventListener("load", () => {
      if (panel !== item) return;
      try {
        if (frame.contentWindow.location.href === "about:blank" && !item.loaded) return;
        if (item.loaded || !portalHost(frame.contentWindow)) { leavePortal(); return; }
        item.loaded = true;
      } catch { leavePortal(); }
    });
    back.addEventListener("click", requestReturn);
    dialog.addEventListener("cancel", e => { e.preventDefault(); requestReturn(); });
    dialog.append(bar, status, frame);
    panel = item;
    try {
      document.body.appendChild(dialog);
      dialog.showModal();
      frame.src = new URL("../attendance-admin/index.html", scriptBase).href;
      item.monitor = setInterval(() => { if (panel === item && !document.hidden && !same(actor)) leavePortal(); }, 500);
      item.timer = setTimeout(() => {
        if (panel !== item) return;
        leavePortal();
        root.showToast?.("관리자 화면 연결을 확인하지 못했습니다. 기존 로그인은 유지됩니다.");
      }, 32000);
      return true;
    } catch { leavePortal(); return false; }
  }
  const scriptBase = document.currentScript?.src;
  async function open() {
    if (!coachShell || opening || panel) return false;
    opening = true;
    try {
      const anchor = root.TennisNoteRuntimeEnvironment?.resolvePortal?.("admin");
      if (!anchor?.ok || !scriptBase || !["https:", "capacitor:"].includes(location.protocol)) return false;
      const self = new URL(scriptBase);
      const platform = root.Capacitor?.getPlatform?.();
      if (location.protocol === "capacitor:" && (platform !== "ios" || location.host !== "localhost")) return false;
      if (self.protocol !== location.protocol || self.host !== location.host ||
        self.pathname !== "/shared/tennisnote-admin-attendance-portal.js" || self.username || self.password) return false;
      const verified = await verify(true);
      return !!verified && mount(verified);
    } finally { opening = false; }
  }
  function depositTarget() {
    const runtime = root.TennisNoteRuntimeEnvironment;
    const platform = root.Capacitor?.getPlatform?.();
    const local = location.host === "localhost" && ((platform === "android" && location.protocol === "https:")
      || (platform === "ios" && location.protocol === "capacitor:"));
    if (root !== root.top || !runtime || !scriptBase) return "";
    const src = new URL(scriptBase);
    if (src.protocol!==location.protocol || src.host!==location.host || src.pathname!=="/shared/tennisnote-admin-attendance-portal.js") return "";
    const dev = runtime.environment==="development";
    if (!dev && runtime.environment!=="production") return "";
    const suffix = dev ? "-dev" : "";
    if (!(local && !dev) && location.origin!=="https://tennisnote-app"+suffix+".pages.dev") return "";
    const portal=runtime.resolvePortal?.("admin");
    return portal?.ok && portal.url==="https://tennisnote-admin"+suffix+".pages.dev/" ? portal.url : "";
  }
  async function openDeposit(button) {
    const view = button.closest("#profileView, #coachProfileView");
    const current = () => view?.isConnected && view.classList.contains("is-active") && !view.hidden
      && view.contains(button) && !button.hidden && !document.hidden && !panel;
    if (opening || !current()) return;
    opening = true;
    try {
      const url = depositTarget();
      const actor = scope();
      if (!url || !actor || !await verify(true) || !same(actor) || !current() || depositTarget() !== url) {
        if (!document.hidden) root.alert("관리자 권한과 로그인 상태를 다시 확인해 주세요.");
        return;
      }
      if (!actor.branchId) {
        const sites = await actor.client.selectRows("tn_branches", {
          filters:{status:"active"},select:"id,name,status",limit:100,
          requireFresh:true,requireCurrentSession:true,retryAuth:false
        });
        if (!current() || !same(actor)) return;
        const choices=sites.filter(b=>b.id && b.name && b.status==="active");
        if (!choices.length) return root.alert("수납할 지점을 먼저 확인해 주세요.");
        const picker=document.createElement("dialog");
        picker.setAttribute("aria-label","수납할 지점 선택");
        const heading=document.createElement("p");
        heading.textContent="수납할 지점을 확인해 주세요.";
        picker.append(heading);
        const chosen=await new Promise(resolve=>{
          const done=value=>{ clearInterval(timer);picker.remove();resolve(value); };
          const timer=setInterval(()=>{if(!current() || !same(actor))done("");},300);
          for(const site of [...choices,{id:"",name:"취소"}]){
            const choice=document.createElement("button");
            choice.type="button";choice.textContent=site.name;
            choice.style.cssText="display:block;min-height:44px;width:100%;margin:6px auto";
            choice.onclick=e=>{if(e.isTrusted)done(site.id);};
            picker.append(choice);
          }
          picker.oncancel=()=>done("");
          document.body.append(picker);picker.showModal();
        });
        if (!chosen || !same(actor) || !current() || !await verify(true) || !same(actor) || !current()) return;
        actor.chosenBranch=chosen;
      }
      if (!mount(actor,true)) throw new Error("deposit_unavailable");
    } catch {
      if (!document.hidden) root.alert("수납을 열 수 없습니다. 현재 지점과 관리자 권한을 확인해 주세요.");
    } finally { opening = false; }
  }
  document.addEventListener("click", event => {
    const button = event.target.closest?.("[data-open-admin-deposit]");
    if (!button || !event.isTrusted) return;
    event.preventDefault();
    void openDeposit(button);
  });
  window.addEventListener("pagehide", leavePortal);
  root.addEventListener("keydown", event => {
    if (event.key === "Escape" && panel) { event.preventDefault(); requestReturn(); }
  });

  window.addEventListener("storage", () => { if (panel && !same(panel.actor)) leavePortal(); });

  document.addEventListener("click", event => {
    const target = event.target.closest?.("[data-open-admin-attendance-portal]");
    if (!target) return;
    event.preventDefault();
    void open().then(ok => { if (!ok) root.showToast?.("현재 관리자 권한과 연결 상태를 다시 확인해 주세요."); })
      .catch(() => root.showToast?.("관리자 화면을 열지 못했습니다. 기존 로그인은 유지됩니다."));
  });
  document.addEventListener("visibilitychange", () => {
    if (panel?.deposit && document.hidden) return leavePortal();
    if (panel) {
      const item = panel;
      item.paused = true;
      item.frame.style.visibility = "hidden";
      if (document.hidden) return;
      void verify(true).then(fresh => {
        if (panel !== item) return;
        if (!fresh || !same(item.actor)) return leavePortal();
        item.paused = false;
        if (item.status.hidden) item.frame.style.visibility = "visible";
      });
      return;
    }
    generation++; cached = null; hide();
    if (!document.hidden) void verify();
  });
  root.TennisNoteAdminAttendancePortal = Object.freeze({ refresh, open, hostFor: portalHost });
})(window);
