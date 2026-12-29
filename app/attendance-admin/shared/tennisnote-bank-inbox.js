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
  function valid(r){const ms=Date.now()-Date.parse(r.created_at);
    return ms>=0&&ms<staleReadyPaymentMs&&Date.parse(r.deposit_due_at)>Date.now();}
  function sync(){
    const a=actor();
    if(!a){scope=null;queue=[];lastRead=0;seen.clear();wipe();return null;}
    if(!scope||scope.key!==a.key||scope.client!==a.client||scope.token!==a.token||scope.profile!==a.profile){scope=a;queue=[];lastRead=0;wipe();}
    scope=a;return a;
  }
  function blocked(){
    if(document.hidden)return true;
    if([...document.querySelectorAll('.modal-backdrop:not([hidden]),[role="dialog"]:not([hidden]),.app-bottom-sheet:not([hidden])')].some(e=>e.getClientRects().length))return true;
    return [...document.querySelectorAll('form input,form textarea,form select')].some(e=>e.getClientRects().length&&!e.disabled&&
      (e.type==='checkbox'||e.type==='radio'?e.checked!==e.defaultChecked:e.value!==e.defaultValue&&e.tagName!=='SELECT'));
  }
  function dismiss(){if(!scope)return;const keys=seen.get(scope.key)||new Set();if(queue[0])keys.add(queue[0].id);dismissUntil=Date.now()+60000;seen.set(scope.key,keys);queue=[];wipe();}
  function make(){
    if(panel)return;
    panel=document.createElement('section');panel.id='bankPendingInbox';panel.hidden=true;panel.setAttribute('role','status');panel.setAttribute('aria-live','polite');
    panel.style.cssText='position:fixed;right:16px;bottom:20px;z-index:1100;width:min(340px,calc(100vw - 32px));box-sizing:border-box;padding:16px;border:1px solid var(--line,#ccd8d2);border-radius:12px;background:var(--paper,#fff);color:var(--ink,#17382d);box-shadow:0 8px 28px #0002';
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
      if(!present()||!serverPaymentSyncState.directLoaded||Date.now()-serverPaymentSyncState.lastLoadedAt>=SERVER_PAYMENT_REFRESH_STALE_MS){
        opening=true;serial++;wipe();queue=[];
        const owns=()=>Boolean(current(a)&&!document.hidden&&state.view===view);
        let ok=false;
        try{ok=await loadServerPaymentsIntoBilling({force:true,silent:true,inboxOwns:owns});}
        catch{}finally{opening=false;}
        if(!owns()||blocked())return;
        if(!ok){showToast('입금 대기 목록을 불러오지 못했습니다. 수납에서 확인해 주세요.');return;}
      }
      if(!current(a)||!valid(target)||!queue.some(item=>item.id===target.id)||!present()){
        showToast('신청 상태가 달라졌거나 목록에서 확인할 수 없습니다. 수납에서 확인해 주세요.');show();return;
      }
      dismiss();clearAdminBillingRepairContext();adminBankTransferOrder='';state.billingSearch='';state.billingPage=0;state.billingMonth=month;state.billingFilter='deposit';
      if(document.querySelector('#billingMonthFilter'))document.querySelector('#billingMonthFilter').value=month;
      if(document.querySelector('#billingSheetSearch'))document.querySelector('#billingSheetSearch').value='';
      setView('billing');renderBilling();
    });
    const names=document.createElement("p");names.dataset.inboxNames="";names.style.overflowWrap="anywhere";
    panel.append(title,names,note,open,close);document.body.append(panel);
  }
  function show(){
    const a=sync();queue=queue.filter(valid);if(!a||opening||blocked()||!queue.length){if(panel||labelState)wipe();return;}
    const named=labels(a,queue[0]);if(!named)return;
    make();
    const date=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(queue[0].created_at));
    panel.querySelector('[data-inbox-summary]').textContent=`${typeof activeOperationBranchName==='function'?activeOperationBranchName():'현재 지점'} · ${date} 신청부터 확인해 주세요. 최근 1시간 최대 20건을 확인합니다. 이전 신청은 입금 대기 목록에서 확인하세요.`;
    panel.querySelector("[data-inbox-names]").textContent=named.unknown ? "신청자·담당 코치 확인 필요" : `신청자 ${named.requesterName} · 담당 코치 ${named.assignedCoachName}`;
    if(panel.hidden)panel.hidden=false;
  }
  function feed(rows,a){
    if(document.hidden||!a||!current(a)||!Array.isArray(rows))return;
    if(Date.now()<dismissUntil){queue=[];wipe();return;}
    const active=sync();if(!active||active.key!==a.key)return;serial++;
    const duplicate=new Set(),keys=seen.get(a.key)||new Set();
    queue=rows.filter(r=>eligible(r,a)&&!keys.has(r.id)).filter(r=>{if(duplicate.has(r.id))return false;duplicate.add(r.id);return true;}).slice(0,20).map(r=>({id:r.id,created_at:r.created_at,deposit_due_at:r.deposit_due_at})).sort((x,y)=>Date.parse(x.created_at)-Date.parse(y.created_at));
    lastRead=Date.now();if(!queue.length&&panel)panel.hidden=true;show();
  }
  async function tick(){
    const a=sync();if(!a||document.hidden||busy||opening||serverPaymentSyncState.loading||Date.now()-lastRead<60000){show();return;}
    busy=true;lastRead=Date.now();queue=[];wipe();const version=serial;
    try{
      const rows=await a.client.selectRows('tn_payments',{select:'id,branch_id,created_at,status,method,provider,bank_transfer_state,deposit_due_at,paid_at,verified_at,ticket_id,one_day_booking_id,refund_status',
        filters:{branch_id:a.branch,status:'ready',method:'bank_transfer',provider:'bank_transfer',bank_transfer_state:'awaiting_deposit',
          created_at:{gt:new Date(Date.now()-staleReadyPaymentMs).toISOString()},deposit_due_at:{gt:new Date().toISOString()},
          paid_at:{is:'null'},verified_at:{is:'null'},ticket_id:{is:'null'},one_day_booking_id:{is:'null'}},order:'created_at.desc',limit:20,requireFresh:true,requireCurrentSession:true,retryAuth:false});
      if(current(a)&&version===serial)feed(rows,a);
    }catch{if(current(a)){queue=[];wipe();}}finally{busy=false;}
  }
  function loop(){void tick();timer=root.setTimeout(loop,60000);}
  function boot(){loop();document.addEventListener('visibilitychange',()=>{queue=[];serial++;wipe();if(!document.hidden)void tick();});document.addEventListener('focusout',()=>root.setTimeout(show,0));new MutationObserver(()=>{const a=actor();if(scope&&!current(scope)){sync();}if(queue.length)show();}).observe(document.body,{attributes:true,subtree:true,attributeFilter:['hidden','class']});}
  root.TennisNoteBankInbox={capture:actor,feed,tick,current};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else root.setTimeout(boot,0);
})(window);
