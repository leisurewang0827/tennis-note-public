(function(root){
  "use strict";
  const seen=new Map();let opening=false,scope=null,queue=[],busy=false,lastRead=0,timer=null,panel=null,serial=0;
  function actor(){
    const c=root.TennisNoteDataClient,p=typeof adminImportAuthState==='undefined'?null:adminImportAuthState.profile;
    const s=c?.getSession?.(),u=c?.sessionSubject?.(s)||s?.user?.id;
    const b=typeof activeOperationBranchId==='function'?activeOperationBranchId():'';
    if(!u||adminLocalPreviewMode||adminDemoMode||!operationsAccessReady()||operationsRole()!=='admin'
      ||adminImportAuthState.loading||!adminImportAuthState.loaded||adminImportAuthState.user?.id!==u
      ||p?.status!=='active'||(p.auth_user_id&&p.auth_user_id!==u)
      ||!activeOperationProfileId||activeOperationProfile()?.id!==activeOperationProfileId
      ||!s?.access_token||!p?.id||p.role!=='admin'||!b||!adminApprovalReady())return null;
    return {profile:p,client:c,token:s.access_token,key:JSON.stringify([u,p.id,b]),branch:b};
  }
  function current(a){const b=actor();return b&&b.key===a.key&&b.token===a.token&&b.client===a.client&&b.profile===a.profile;}
  let labelState=null,labelFlight=null,privacyEpoch=0,dismissUntil=0;
  const labelDenied=new Set(),labelFallback=new Set();
  function wipe(){privacyEpoch++;labelState=null;if(panel){panel.replaceChildren();panel.remove();panel=null;}}
  function cleanName(value){return typeof value==='string'&&value.trim().length>0&&value.length<=80&&!/[\u0000-\u001f\u007f]/.test(value);}
  function labelCurrent(f){
    const row=queue[0];return current(f.a)&&!document.hidden&&!blocked()&&privacyEpoch===f.epoch
      &&row?.id===f.id&&row.created_at===f.created&&row.deposit_due_at===f.due&&valid(row);
  }
  function labels(a,row){
    const key=JSON.stringify([a.key,row.id,row.created_at,row.deposit_due_at]);
    if(labelState&&labelState.key!==key)wipe();
    if(labelFallback.has(key))return {unknown:true};
    if(labelState?.key===key&&labelState.epoch===privacyEpoch)return labelState;
    if(labelState)wipe();
    if(labelDenied.has(key)||labelFlight||typeof a.client.rpc!=='function')return null;
    const f={a,id:row.id,created:row.created_at,due:row.deposit_due_at,epoch:privacyEpoch,key};
    labelFlight=f;
    Promise.resolve().then(()=>{
      if(!labelCurrent(f))return null;
      return a.client.rpc('tn_admin_bank_inbox_pair',{target_branch_id:a.branch,target_payment_id:row.id,target_actor_id:a.profile.id},
        {requireCurrentSession:true,retryAuth:false,timeoutMs:6000});
    }).then(value=>{
      if(!labelCurrent(f))return;
      const data=Array.isArray(value)?value.length===1?value[0]:null:value;
      if(data?.ok===false){labelDenied.add(key);labelFallback.add(key);show();return;}
      if(data?.ok!==true||data.actorId!==a.profile.id||data.branchId!==a.branch||data.paymentId!==f.id){labelDenied.add(key);return;}
      if(!cleanName(data.requesterName)||!cleanName(data.assignedCoachName)){labelDenied.add(key);labelFallback.add(key);show();return;}
      labelState={key,epoch:privacyEpoch,requesterName:data.requesterName,assignedCoachName:data.assignedCoachName};
      show();
    }).catch(()=>{if(labelCurrent(f)){labelDenied.add(key);labelFallback.add(key);show();}}).finally(()=>{
      if(labelFlight===f)labelFlight=null;
    });
    return null;
  }

  function eligible(r,a){return r&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(r.id)&&r.branch_id===a.branch&&r.status==='ready'&&r.method==='bank_transfer'&&typeof r.created_at==='string'&&Number.isFinite(Date.parse(r.created_at))&&r.provider==='bank_transfer'&&r.bank_transfer_state==='awaiting_deposit'
      &&!r.paid_at&&!r.verified_at&&!r.ticket_id&&!r.one_day_booking_id&&(!r.refund_status||r.refund_status==='none')
      &&valid(r);}
  let reportCache=null,reportRun=0;
  function reported(id) {
    return !!(reportCache&&current(reportCache.actor)&&reportCache.items.some(x=>x.id===id&&valid(x)));
  }
  async function refreshReports(a){
    const n=++reportRun;
    try{
      const r=await a.client.rpc('tn_read_bank_reports793',{target_actor_id:a.profile.id,target_branch_id:a.branch},
        {requireCurrentSession:true,retryAuth:false,timeoutMs:6000});
      if(n!==reportRun||!current(a)||document.hidden)return;
      if(r?.ok!==true||r.actorId!==a.profile.id||r.branchId!==a.branch||!Array.isArray(r.items))throw Error();
      const items=r.items.filter(x=>x&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x.id)
        &&Number.isFinite(Date.parse(x.reported_at))&&Number.isFinite(Date.parse(x.created_at)))
        .map(x=>({id:x.id,created_at:x.created_at,deposit_due_at:x.deposit_due_at,reported:true})).filter(valid);
      reportCache={actor:a,items};
    }catch{if(n===reportRun&&current(a))reportCache=null;}
  }
  function reportKey(r){return (r.reported?'reported:':'pending:')+r.id;}
  function prependReports(a) {
    if (!reportCache||!current(reportCache.actor)||!current(a)||document.hidden||Date.now()<dismissUntil)return;
    const keys=seen.get(a.key)||new Set(), ids=new Set(reportCache.items.map(x=>x.id));
    queue=reportCache.items.filter(r=>valid(r)&&!keys.has(reportKey(r))).concat(queue.filter(r=>!ids.has(r.id)&&!r.reported));
  }

  function valid(r){const ms=Date.now()-Date.parse(r.created_at);
    return ms>=0&&(r.reported===true||ms<staleReadyPaymentMs)&&Date.parse(r.deposit_due_at)>Date.now();}
  function sync(){
    const a=actor();
    if(!a){reportCache=null;scope=null;queue=[];lastRead=0;seen.clear();wipe();return null;}
    if(!scope||scope.key!==a.key||scope.client!==a.client||scope.token!==a.token||scope.profile!==a.profile){scope=a;queue=[];lastRead=0;wipe();}
    scope=a;return a;
  }
  function blocked(){
    if(document.hidden)return true;
    if([...document.querySelectorAll('.modal-backdrop:not([hidden]),[role="dialog"]:not([hidden]),.app-bottom-sheet:not([hidden])')].some(e=>e.getClientRects().length))return true;
    return [...document.querySelectorAll('form input,form textarea,form select')].some(e=>e.getClientRects().length&&!e.disabled&&
      (e.type==='checkbox'||e.type==='radio'?e.checked!==e.defaultChecked:e.value!==e.defaultValue&&e.tagName!=='SELECT'));
  }
  function dismiss(){if(!scope)return;const keys=seen.get(scope.key)||new Set();if(queue[0])keys.add(reportKey(queue[0]));dismissUntil=Date.now()+60000;seen.set(scope.key,keys);queue=[];wipe();}
  const inboxStyle='position:fixed;right:16px;bottom:20px;z-index:1100;width:min(340px,calc(100vw - 32px));box-sizing:border-box;padding:16px;border:1px solid var(--line,#ccd8d2);border-radius:12px;background:var(--paper,#fff);color:var(--ink,#17382d);box-shadow:0 8px 28px #0002'+';max-height:calc(100dvh - 40px);overflow:auto';
  // Approval notices are read-only. Keep the bank queue, dismissal and actions independent.
  const approvals94=(()=>{
    let wake=0,lastAttempt=0,run=0, live=null, notice=null, expiry=0, deniedToken=null;
    let dismissed=new Set(), lastScope='';
    const methods=new Map([['card','카드'],['tosspay','토스페이'],['kakaopay','카카오페이']]);
    const modes=new Map([['individual','개인'],['representative','그룹 대표 결제'],['separate','그룹 각자 결제'],['group','그룹']]);
    function clear(){
      ++run;live=null;clearTimeout(expiry);clearTimeout(wake);
      notice?.replaceChildren();notice?.remove();notice=null;
    }
    function stored(c){
      const area=c.sessionPersistence()==='session'?root.sessionStorage:root.localStorage;
      const s=JSON.parse(area.getItem(c.authStorageKey)||'null');
      const until=Number(s?.expires_at);
      return s?.access_token && Number.isFinite(until) && (until<1e12?until*1000:until)>Date.now()
        && s.access_token!==deniedToken ? s.access_token : null;
    }
    function capture(){
      try{
        const c=root.TennisNoteDataClient,token=stored(c);
        if(!token||document.hidden||!navigator.onLine||blocked()||adminLocalPreviewMode||adminDemoMode||
          adminSecuritySaveState.status==='saving'||!adminAuthLastVerifiedAt||state.liveScheduleLoading||
          serverPaymentSyncState.loading||!deskReadable('billing')||!deskCan('payment.collect'))return null;
        const key=deskScope(),a=actor(),owner=capturePaymentOwner807(c);
        if(!key||!a||a.token!==token||!owner.valid(adminLiveDataState.branches)||a.branch!==owner.branch)return null;
        const revision=JSON.stringify([key,a.key,owner.epoch,adminProfileReadSerial,adminAuthLastVerifiedAt,
          adminSecuritySaveState.savedAt,adminLockSession.unlockedUntil,adminSecurityConfigPayload(),
          adminLockSettings.pinConfigured,c.sessionPersistence(),activeOperationProfileId]);
        return {a,c,token,revision,proof:adminImportAuthState.deskProof,branches:adminLiveDataState.branches};
      }catch{return null;}
    }
    function owns(f){
      if(live!==f)return false;
      const now=capture();
      return !!now&&now.a.profile===f.a.profile&&['c','token','revision','proof','branches'].every(k=>f[k]===now[k]);
    }
    function check(){
      if(!live)return;
      if(!owns(live)){clear();return;}
      if(!notice)return;
      const bank=panel&&!panel.hidden&&panel.isConnected?panel:null;
      const host=bank||document.body;
      if(notice.parentNode===host)return;
      notice.style.cssText=bank?'border-top:1px solid var(--line);margin-top:10px;padding-top:10px':inboxStyle;
      notice.style.overflowWrap='anywhere';
      host.append(notice);
    }
    function render(f,rows){
      const el=document.createElement('section');el.id='paymentApprovals94';
      el.setAttribute('role','status');el.setAttribute('aria-live','polite');
      function add(parent,tag,text){
        const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;
      }
      function receipt(parent,r){
        const date=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',
          hour:'2-digit',minute:'2-digit'}).format(new Date(r.paidAt));
        add(parent,'div',r.payerName+' · '+r.productName).style.marginBlock='6px';
        add(parent,'strong',r.amount.toLocaleString('ko-KR')+'원 · '+methods.get(r.method));
        add(parent,'div',modes.get(r.mode)+' · '+date).style.marginBottom='10px';
      }
      add(el,'strong','결제 승인 · '+rows.length+'건');receipt(el,rows[0]);
      if(rows.length>1){
        const more=add(el,'details','');
        add(more,'summary','나머지 '+(rows.length-1)+'건 보기').style.cssText='cursor:pointer;line-height:44px';
        for(const r of rows.slice(1))receipt(more,r);
      }
      const button=add(el,'button','닫기');button.type='button';button.className='ghost-button';
      button.style.minHeight='44px';
      button.onclick=()=>{
        if(live!==f)return;
        if(owns(f))for(const r of rows)dismissed.add(r.alertId);
        clear();
      };
      notice=el;check();
    }
    async function poll(){
      clear();
      const f=capture();
      if(!f)return;
      const n=run;live=f;lastAttempt=Date.now();
      const {a,c}=f;
      if(lastScope!==a.key){dismissed.clear();lastScope=a.key;}
      try{
        const reply=await c.rpc('tn_admin_payment_alerts94',{target_branch_id:a.branch,target_actor_id:a.profile.id},
          {requireCurrentSession:true,retryAuth:false,timeoutMs:6000});
        if(n!==run)return;
        const rows=reply?.items;
        if(reply?.ok!==true||reply.actorId!==a.profile.id||reply.branchId!==a.branch||
          !Array.isArray(rows)||rows.length>30||!owns(f))return clear();
        const ids=new Set(),now=Date.now();
        for(const r of rows){
          const at=Date.parse(r?.paidAt);
          if(!r||typeof r.alertId!=='string'||!/^[a-f\d]{8}-[a-f\d]{4}-8[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(r.alertId)||ids.has(r.alertId)||typeof r.paidAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(r.paidAt)||!Number.isFinite(at)||
            at>now+60000||now-at>7*86400000||!cleanName(r.payerName)||typeof r.productName!=='string'||
            !r.productName.trim()||r.productName.length>200||/[\u0000-\u001f\u007f]/.test(r.productName)||
            !Number.isSafeInteger(r.amount)||r.amount<=0||!methods.has(r.method)||!modes.has(r.mode))return clear();
          ids.add(r.alertId);
        }
        dismissed=new Set([...dismissed].filter(id=>ids.has(id)));
        const fresh=rows.filter(r=>!dismissed.has(r.alertId));
        if(!fresh.length)return clear();
        render(f,fresh);
        if(live===f)expiry=setTimeout(clear,60000);
      }catch{if(n===run)clear();}
    }
    function boot(){
      for(const name of ['tennisnote:payment-read-invalidated','tennisnote:admin-live-data','pagehide','offline'])
        root.addEventListener(name,clear);
      root.addEventListener('tennisnote:admin-live-data',()=>{
        clearTimeout(wake);
        if(Date.now()-lastAttempt>60000)wake=setTimeout(()=>{if(!live)void poll();},1000);
      });
      root.addEventListener('storage',e=>{
        const c=root.TennisNoteDataClient;
        if(e.key!==null&&e.key!==c?.authStorageKey&&e.key!==c?.authPersistenceKey)return;
        // A fallback store may still contain the revoked login.
        if(!e.newValue){
          try{deniedToken=live?.token||JSON.parse(e.oldValue||'null')?.access_token||stored(c);}catch{}
        }
        clear();
      });
      document.addEventListener('visibilitychange',()=>{if(document.hidden)clear();else void poll();});
      new MutationObserver(check).observe(document.body,{childList:true,attributes:true,subtree:true,attributeFilter:['hidden','class']});
      // PIN expiry or a same-document session change may not mutate the DOM.
      root.setInterval(()=>{if(live)check();},500);
    }
    return {poll,boot};
  })();

  function make(){
    if(panel)return;
    panel=document.createElement('section');panel.id='bankPendingInbox';panel.hidden=true;panel.setAttribute('role','status');panel.setAttribute('aria-live','polite');
    panel.style.cssText=inboxStyle;
    const title=document.createElement('strong');title.textContent='입금 확인 대기 신청';
    const note=document.createElement('p');note.dataset.inboxSummary='';note.style.cssText='overflow-wrap:anywhere;margin:8px 0 12px';
    const open=document.createElement('button');open.type='button';open.className='small-button';open.textContent='입금 확인 대기 보기';open.style.minHeight='44px';
    const close=document.createElement('button');close.type='button';close.className='ghost-button';close.textContent='닫기';close.style.minHeight='44px';
    close.addEventListener('click',dismiss);
    open.addEventListener('click',async()=>{
      const a=sync(),target=queue[0],view=state.view;
      if(!a||!target||opening||blocked())return;
      if(!valid(target)){show();return;}
      if(serverPaymentSyncState.loading||busy){showToast('목록을 갱신 중입니다. 잠시 후 확인해 주세요.');return;}
      const month=new Date(Date.parse(target.created_at)+9*3600000).toISOString().slice(0,7);
      const matches=()=>billings.filter(item=>item.serverPaymentId===target.id);
      const present=()=>{const items=matches(),item=items[0];return items.length===1&&item.branchId===a.branch&&item.serverStatus==='ready'
        &&item.provider==='bank_transfer'&&item.environment!=='테스트'&&isFrontDeskDeposit(item)&&billingOperationalMonthMatches(item,month)
        &&Date.parse(item.requestedAt)===Date.parse(target.created_at)&&Date.parse(item.depositDueAt)===Date.parse(target.deposit_due_at);};
      if(target.reported||!present()||!serverPaymentSyncState.directLoaded||Date.now()-serverPaymentSyncState.lastLoadedAt>=SERVER_PAYMENT_REFRESH_STALE_MS){
        opening=true;serial++;wipe();queue=[];
        const owns=()=>Boolean(current(a)&&!document.hidden&&state.view===view);
        let ok=false;
        try{ok=await loadServerPaymentsIntoBilling({force:true,silent:true,inboxOwns:owns});}
        catch{}finally{opening=false;}
        if(!owns()||blocked())return;
        if(target.reported){await refreshReports(a);if(!owns()||blocked())return;queue=[target];}
        if(!ok){showToast('입금 대기 목록을 불러오지 못했습니다. 수납에서 확인해 주세요.');return;}
      }
      if(!current(a)||!valid(target)||(!target.reported&&!queue.some(item=>item.id===target.id))||(target.reported&&!reported(target.id))||!present()){
        showToast('신청 상태가 달라졌거나 목록에서 확인할 수 없습니다. 수납에서 확인해 주세요.');show();return;
      }
      dismiss();clearAdminBillingRepairContext();adminBankTransferOrder=target.reported?target.id:'';state.billingSearch='';state.billingPage=0;state.billingMonth=month;state.billingFilter='deposit';
      if(document.querySelector('#billingMonthFilter'))document.querySelector('#billingMonthFilter').value=month;
      if(document.querySelector('#billingSheetSearch'))document.querySelector('#billingSheetSearch').value='';
      setView('billing');renderBilling();
    });
    const names=document.createElement("p");names.dataset.inboxNames="";names.style.overflowWrap="anywhere";
    panel.append(title,names,note,open,close);document.body.append(panel);
  }
  function show(){
    const a=sync();queue=queue.filter(valid);if(!a||opening||blocked()||!queue.length){if(panel||labelState)wipe();return;}
    const named=queue[0].reported?{unknown:true}:labels(a,queue[0]);if(!named)return;
    make();
    const date=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(queue[0].created_at));
    panel.querySelector('strong').textContent=queue[0].reported?'회원 입금 확인 요청':'입금 확인 대기 신청';
    panel.querySelector('[data-inbox-summary]').textContent=queue[0].reported?
      `${typeof activeOperationBranchName==='function'?activeOperationBranchName():'현재 지점'} · ${date} 신청 건입니다. 은행 거래 내역과 입금액을 대조해 주세요.`:`${typeof activeOperationBranchName==='function'?activeOperationBranchName():'현재 지점'} · ${date} 신청부터 확인해 주세요. 최근 1시간 최대 20건을 확인합니다. 이전 신청은 입금 대기 목록에서 확인하세요.`;
    panel.querySelector("[data-inbox-names]").textContent=queue[0].reported ? "회원 신고 접수 · 입금 미확정" : named.unknown ? "신청자·담당 코치 확인 필요" : `신청자 ${named.requesterName} · 담당 코치 ${named.assignedCoachName}`;
    if(panel.hidden)panel.hidden=false;
  }
  function feed(rows,a){
    if(document.hidden||!a||!current(a)||!Array.isArray(rows))return;
    if(Date.now()<dismissUntil){queue=[];wipe();return;}
    const active=sync();if(!active||active.key!==a.key)return;serial++;
    const duplicate=new Set(),keys=seen.get(a.key)||new Set();
    queue=rows.filter(r=>eligible(r,a)&&!keys.has(reportKey(r))).filter(r=>{if(duplicate.has(r.id))return false;duplicate.add(r.id);return true;}).slice(0,20).map(r=>({id:r.id,created_at:r.created_at,deposit_due_at:r.deposit_due_at})).sort((x,y)=>Date.parse(x.created_at)-Date.parse(y.created_at));
    prependReports(a);if(!queue.length&&panel)panel.hidden=true;show();
  }
  async function tick(){
    const a=sync();if(!a||document.hidden||busy||opening||serverPaymentSyncState.loading||Date.now()-lastRead<60000){show();return;}
    busy=true;lastRead=Date.now();queue=[];wipe();const version=serial;
    await refreshReports(a);
    if(!current(a)||version!==serial||document.hidden){busy=false;return;}
    try{
      const rows=await a.client.selectRows('tn_payments',{select:'id,branch_id,created_at,status,method,provider,bank_transfer_state,deposit_due_at,paid_at,verified_at,ticket_id,one_day_booking_id,refund_status',
        filters:{branch_id:a.branch,status:'ready',method:'bank_transfer',provider:'bank_transfer',bank_transfer_state:'awaiting_deposit',
          created_at:{gt:new Date(Date.now()-staleReadyPaymentMs).toISOString()},deposit_due_at:{gt:new Date().toISOString()},
          paid_at:{is:'null'},verified_at:{is:'null'},ticket_id:{is:'null'},one_day_booking_id:{is:'null'}},order:'created_at.desc',limit:20,requireFresh:true,requireCurrentSession:true,retryAuth:false});
      if(current(a)&&version===serial)feed(rows,a);else if(current(a)&&!document.hidden){prependReports(a);show();}
    }catch{if(current(a)){queue=[];wipe();}}finally{busy=false;}
  }
  function loop(){void approvals94.poll();void tick();timer=root.setTimeout(loop,60000);}
  function boot(){approvals94.boot();loop();document.addEventListener('visibilitychange',()=>{queue=[];serial++;wipe();reportRun++;reportCache=null;if(!document.hidden){lastRead=0;void tick();}});document.addEventListener('focusout',()=>root.setTimeout(show,0));new MutationObserver(()=>{const a=actor();if(scope&&!current(scope)){sync();}if(queue.length)show();}).observe(document.body,{attributes:true,subtree:true,attributeFilter:['hidden','class']});}
  root.TennisNoteBankInbox={capture:actor,feed,tick,current,reported};
  if(root.attendanceEntry?.deposit)return;
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else root.setTimeout(boot,0);
})(window);
