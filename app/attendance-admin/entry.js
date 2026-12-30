// This route is mounted in the current app only. An independent tab has no app context.
(function () {
  "use strict";
  let guard;
  try {
    if (parent !== window && parent === top && !location.search && !location.hash) {
      guard = parent.TennisNoteAdminAttendancePortal?.hostFor?.(window);
    }
  } catch { /* Other origins cannot host this workspace. */ }
  if (!guard?.valid()) {
    window.stop();
    document.documentElement.replaceChildren(document.createTextNode("앱의 내 정보에서 관리자 출결 관리를 열어 주세요."));
    throw new Error("attendance_entry_required");
  }
  const sessionClient = parent.TennisNoteDataClient;
  if (guard.deposit) {
    // This child only receives the deposit capability. Parent owns all session persistence.
    const fresh = { requireCurrentSession:true, requireFresh:true, retryAuth:false, timeoutMs:9000 };
    const get = selector => document.querySelector(selector);
    let owner, site, policy, expires = Infinity, selected = null, sent = false, busy = false;
    const blocked = new Set();
    const valid = () => guard.valid() && Date.now() < expires;
    const check = ok => {
      if (!ok || !valid()) throw new Error("deposit_scope_changed");
    };
    async function authorize() {
      const id = await guard.authorize();
      check(id?.profile?.role === "admin" && id.profile.status === "active" && id.site &&
        (!site || (site === id.site && owner === id.profile.id)));
      return id;
    }
    async function security() {
      const value = await sessionClient.rpc("tn_admin_security_settings", {}, fresh);
      check(typeof value?.enabled === "boolean" && Array.isArray(value.lockedViews));
      if (!value.enabled || !value.lockedViews.includes("billing")) return "open";
      check(value.pinConfigured === true);
      return JSON.stringify([value.updatedAt, value.timeoutMinutes]);
    }
    async function gate() {
      await authorize();
      check(await security() === policy);
      const result = await sessionClient.rpc("tn_read_bank_reports793", {
        target_actor_id:owner, target_branch_id:site
      }, fresh);
      if (result?.ok === false && valid()) {
        parent.alert("현재 지점의 수납에 접근할 수 없습니다. 지점과 관리자 권한을 확인해 주세요.");
        guard.exit();
        throw new Error("deposit_branch_unavailable");
      }
      check(result?.ok === true && result.actorId === owner && result.branchId === site && Array.isArray(result.items));
      return new Set(result.items.map(x => x.id));
    }
    function askPin() {
      const modal = get("#adminLockModal"), input = get("#adminPinInput");
      modal.hidden = false;
      document.documentElement.removeAttribute("data-waiting");
      guard.ready(site);
      get("#closeAdminLockModal").onclick = get("#cancelAdminLockModal").onclick = guard.exit;
      return new Promise((resolve,reject) => {
        let checking = false;
        get("#adminLockForm").onsubmit = async e => {
          e.preventDefault();
          if (checking || !valid() || !e.isTrusted) return;
          checking = true;
          const target_pin = input.value;
          input.value = "";
          try {
            await authorize();
            if (await sessionClient.rpc("tn_admin_verify_security_pin", {target_pin}, fresh) !== true) {
              get("#adminPinError").textContent = "관리자 PIN을 확인해 주세요.";
              return;
            }
            check(await security() === policy);
            const delay = Math.min(Math.max(1,Number(JSON.parse(policy)[1]) || 1),120)*60000;
            expires = Date.now()+delay;
            setTimeout(guard.exit,delay);
            modal.hidden = true;
            resolve();
          } catch (err) { reject(err); }
          finally { checking = false; }
        };
      });
    }
    const columns = "id,user_id,branch_id,provider,provider_payment_id,product_id,ticket_id,one_day_booking_id,amount,final_amount,method,status,created_at,paid_at,verified_at,depositor_name_snapshot,deposit_due_at,bank_transfer_state,refunded_amount,refund_status,tn_users(name)";
    async function read(id) {
      const filters = {branch_id:site, provider:"bank_transfer", method:"bank_transfer",
        ...(id ? {id} : {status:"ready",bank_transfer_state:"awaiting_deposit"})};
      const rows = await sessionClient.selectRows("tn_payments", {
        ...fresh, select:columns, filters, limit:id ? 2 : 201, order:"created_at.desc"
      });
      check(Array.isArray(rows) && (!id || rows.length===1) &&
        rows.every(r => r?.id && r.user_id && r.provider_payment_id && r.branch_id===site &&
          r.provider==="bank_transfer" && r.method==="bank_transfer" && (!id || r.id===id)));
      return rows;
    }
    function pendingRow(r) {
      const amount = Number(r.final_amount ?? r.amount);
      return r.status==="ready" && r.bank_transfer_state==="awaiting_deposit" &&
        !r.paid_at && !r.verified_at && !r.ticket_id && !r.one_day_booking_id &&
        (!r.refund_status || r.refund_status==="none") && !Number(r.refunded_amount || 0) &&
        Number.isSafeInteger(amount) && amount>0;
    }
    function sameOrder(r,item) {
      return r.user_id===item.serverUserId && r.provider_payment_id===item.providerPaymentId &&
        Number(r.final_amount ?? r.amount)===item.finalAmount && r.created_at===item.requestedAt;
    }
    const access = Object.create(null);
    for (const key of ["getSession","sessionSubject","loadConfig","readiness","isOnline","isTransientNetworkError"]) {
      if (typeof sessionClient[key]==="function") access[key]=(...args)=>valid()?sessionClient[key](...args):null;
    }
    access.invokeFunction = async (name,opts) => {
      const item=selected, body=opts?.body;
      check(name==="portone-payment/admin-approve" && busy && !sent && item && item.approvalPending &&
        body?.paymentId===item.providerPaymentId && body.confirmedAmount===item.finalAmount &&
        typeof body.acceptLateDeposit==="boolean" && !blocked.has(item.serverPaymentId));
      sent=true;
      await gate();
      const [row]=await read(item.serverPaymentId);
      check(sameOrder(row,item) && pendingRow(row) && (row.deposit_due_at || "")===(item.depositDueAt || "") &&
        (row.depositor_name_snapshot || "")===(item.depositorName || "") &&
        (Date.parse(row.deposit_due_at)<Date.now())===body.acceptLateDeposit);
      await authorize();
      check(item===selected && activeOperationBranchId()===site && operationsAccessReady());
      blocked.add(item.serverPaymentId);
      const result=await sessionClient.invokeFunction(name,{requireCurrentSession:true,retryAuth:false,
        body:{paymentId:item.providerPaymentId,confirmedAmount:item.finalAmount,acceptLateDeposit:body.acceptLateDeposit}});
      check(selected===item);
      return result;
    };
    window.TennisNoteDataClient=Object.freeze(access);
    async function start(identity,branch) {
      state.view="billing";
      state.billingFilter="deposit";
      get("#adminBrandSplash").hidden=true;
      const view=get("#billingView"), panel=view.querySelector(".payment-sheet-panel");
      const heading=panel.querySelector(".panel-heading"), refresh=get("#syncServerPaymentsButton");
      const status=get("#serverPaymentSyncStatus"), list=document.createElement("div");
      panel.style.marginInline="0";
      panel.replaceChildren(heading,status,list);
      view.replaceChildren(panel);
      view.classList.add("is-active");
      get("#adminAppShell .workspace").replaceChildren(view);
      refresh.textContent="다시 조회";
      refresh.style.minHeight="44px";
      heading.style.flexWrap="wrap";
      status.setAttribute("role","status");
      status.style.cssText="display:block;white-space:normal;overflow-wrap:anywhere";
      heading.querySelector("h2").textContent=branch.name+" · 입금 확인";
      policy=await security();
      if (policy!=="open") await askPin();
      async function load() {
        list.replaceChildren();
        status.textContent="입금 대기 내역을 확인하고 있습니다.";
        const reported=await gate();
        const rows=await read();
        await authorize();
        const items=rows.slice(0,200).filter(pendingRow).map(billingRowFromServerPayment).filter(isFrontDeskDeposit);
        check(new Set(items.map(x=>x.serverPaymentId)).size===items.length);
        replaceArray(billings,items);
        status.textContent=(rows.length>200 ? "최근 200건 중 " : "")+(items.length ? "입금 대기 "+items.length+"건" : "입금 대기 내역이 없습니다.");
        items.forEach((item,i)=>{
          const card=document.createElement("article");
          card.style.cssText="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;border-top:1px solid var(--line,#bbb);padding:14px 10px;overflow-wrap:anywhere";
          const text=document.createElement("div");
          text.style.cssText="min-width:0;white-space:pre-line;line-height:1.65;word-break:keep-all";
          text.textContent=item.member+" · "+money.format(item.finalAmount)+"원"+(reported.has(item.serverPaymentId)?" · 입금 알림":"")+
            "\n입금자 "+(item.depositorName || "확인 필요")+" · "+new Date(item.requestedAt).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"})+
            (Date.parse(item.depositDueAt)<Date.now()?" · 기한 경과":"");
          const action=document.createElement("div");
          action.innerHTML=paymentActionFor(item,i);
          const btn=action.querySelector("[data-approve-payment]");
          check(btn);
          btn.style.minHeight="44px";
          if (blocked.has(item.serverPaymentId)) {btn.disabled=true;btn.textContent="결과 확인 필요";}
          btn.onclick=async event=>{
            event.preventDefault();
            if(!event.isTrusted || busy || !valid() || !list.contains(btn) || billings[i]!==item || btn.disabled) return;
            busy=true; selected=item; sent=false;
            list.inert=true;refresh.disabled=true;
            try {
              await gate();
              await verifyBillingPaymentItem(item);
              if(sent && valid()) await load();
            } catch { guard.fail(); }
            finally {selected=null;busy=false;list.inert=false;refresh.disabled=false;}
          };
          card.append(text,action); list.append(card);
        });
      }
      refresh.onclick=async e=>{
        if (!e.isTrusted || busy || !valid()) return;
        busy=true;refresh.disabled=true;
        try {await load();} catch {guard.fail();}
        finally {busy=false;refresh.disabled=false;}
      };
      await load();
      check(activeOperationBranchId()===site && operationsAccessReady());
      get("#adminAppShell").hidden=false;
      document.documentElement.removeAttribute("data-waiting");
      guard.ready(site);
      setInterval(async()=>{
        if(busy || !valid()) return;
        busy=true;
        try {await gate();} catch {guard.fail();} finally {busy=false;}
      },45000);
    }
    window.attendanceEntry=Object.freeze({
      deposit:true, valid, fail:guard.fail, exit:guard.exit, start,
      async init() {
        const identity=await authorize();
        owner=identity.profile.id; site=identity.site;
        const rows=await sessionClient.selectRows("tn_branches",{...fresh,filters:{id:site,status:"active"},
          select:"id,name,status,open_start,open_end",limit:2});
        check(rows?.length===1 && rows[0].id===site && rows[0].status==="active");
        return {identity,branch:rows[0]};
      },
      async reload(options) {
        const item=selected;
        check(item && sent && options?.inboxOwns?.());
        await gate();
        const [row]=await read(item.serverPaymentId);
        check(sameOrder(row,item) && options.inboxOwns());
        replaceArray(billings,[billingRowFromServerPayment(row)]);
        return true;
      }
    });
    window.addEventListener("pagehide",guard.exit,{once:true});
    return;
  }
  const allowed = Object.create(null);
  // Reuse the one current client (including its native refresh lock). Do not start OAuth or change its persistence.
  const reads = new Set(["tn_schedule_v2_admin_workspace", "tn_schedule_v2_operation_days_between",
    "tn_schedule_v2_member_lesson_moves", "tn_schedule_v2_origin_history"]);
  let visible = false;
  for (const [key, fn] of Object.entries(sessionClient)) {
    if (typeof fn !== "function") continue;
    if (/^(?:signOut|signIn|consumeOAuthRedirect|setSession|saveSession|clearSession|setSessionPersistence|refreshSession|startOAuth)/i.test(key)) continue;
    allowed[key] = function (...args) {
      if (!visible && !["getSession","sessionSubject","loadConfig","readiness","isOnline","selectRows","rpc","selectCurrentProfile","isTransientNetworkError"].includes(key)) throw new Error("attendance_not_ready");
      if (key === "selectRows" && !visible && args[0] !== "tn_branches") throw new Error("attendance_read_pending");
      if (key === "selectRows") args[1] = { ...args[1], requireCurrentSession:true, requireFresh:true, retryAuth:false };
      if (!guard.valid()) throw new Error("attendance_context_closed");
      if (key === "selectCurrentProfile") return guard.authorize();
      if (key === "rpc" && !visible && !reads.has(args[0])) throw new Error("attendance_scope_pending");
      if (key === "rpc" && reads.has(args[0])) {
        args[2] = { ...args[2], requireCurrentSession: true, requireFresh: true, retryAuth: false };
      }
      const value = fn.apply(sessionClient, args);
      if (!value?.then) return value;
      return value.then(answer => {
        if (!guard.valid()) throw new Error("attendance_scope_changed");
        return answer;
      });
    };
  }
  window.TennisNoteDataClient = Object.freeze(allowed);
  window.attendanceEntry = Object.freeze({
    authorize: guard.authorize, valid: guard.valid, fail: guard.fail, exit: guard.exit,
    async init() {
      const profile = await guard.authorize();
      if (!profile || !guard.valid()) throw new Error("attendance_role_denied");
      const rows = await allowed.selectRows("tn_branches", {
        select: "id,name,status,open_start,open_end", requireFresh: true, requireCurrentSession: true, retryAuth: false, limit: 100
      });
      const active = rows.filter(row => row?.id && row.status === "active" && (!profile.site || row.id === profile.site));
      if (active.length !== 1 || !guard.valid()) throw new Error("attendance_site_missing");
      return { identity: profile, branch: active[0] };
    },
    async reveal(branch) {
      if (visible) return;
      const fresh = await guard.authorize();
      if (!fresh || !guard.valid() || fresh.site && fresh.site !== branch) return guard.fail();
      visible = true;
      document.documentElement.removeAttribute("data-waiting");
      guard.ready(branch);
    },
  });
  window.addEventListener("pagehide", guard.exit, { once: true });
})();

