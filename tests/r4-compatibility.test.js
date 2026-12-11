const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {spawnSync}=require('node:child_process');
const {functions,acorn}=require('../scripts/tennisnote_cross_device_ast.cjs');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const fp='63350140ffe50d07136f3e5a27f66a20266c84ebf02987f536949c9a400ebcba';
const branchHash='a3411af2d9fd111fe98a592a8a4624a2e16fcb643a53d3a5a466c77534918a9d';
function box(site='member') {
  const b={URL,TextEncoder,Uint8Array,Date,Map,Set,console,navigator:{onLine:true},location:{origin:`https://tennisnote-${site==='admin'?'admin':'app'}-dev.pages.dev`}};
  b.window=b;b.TENNISNOTE_CONFIG={environment:'development',projectFingerprint:fp,supabaseUrl:'https://udjmiezroipctytmztwz.supabase.co'};
  b.TENNIS_NOTE_R4_ENVIRONMENT={schema:'r4-preserved/1',enabled:true,environment:'development',projectFingerprint:fp,allowedOrigins:[b.location.origin]};
  // Synthetic branch digest only. The actual source still checks the exact receipt hash.
  b.crypto={subtle:{digest:async(_algorithm,bytes)=>Buffer.from(new TextDecoder().decode(bytes)==='B'?branchHash:fp,'hex')}};
  vm.createContext(b);vm.runInContext(read('app/shared/tennisnote-dev-preservation.js'),b);return b;
}

test('confirmed display pending/error cannot erase confirmed ticket rights',async()=>{
  const b=box(),nodes=new Map();
  const $=selector=>{if(!nodes.has(selector))nodes.set(selector,{hidden:false,dataset:{},textContent:'',classList:{add(){},remove(){},toggle(){}},setAttribute(){}});return nodes.get(selector);};
  const member={profileId:'P',authUserId:'A',role:'member',status:'active'};
  const tickets=[{id:'T',branchId:'B',remaining:5,title:'합성 정규5회권'}];
  Object.assign(b,{$,state:{dataMode:'live',member,liveTickets:tickets,selectedMemberScheduleTicketId:'T',ticketSyncStatus:{phase:'ready',tone:'ok',text:'회원권 확인 완료'}},coachModeNavigationStarted:false,
    activeMemberWeek:()=>({startDate:'2026-12-07'}),memberScheduleTicketOptions:()=>b.state.liveTickets,currentLiveTickets:()=>b.state.liveTickets,upcomingLiveTickets:()=>[],upcomingMemberLessons:()=>[],
    latestMemberFeedbackLog:()=>null,pendingMemberFeedbackLog:()=>null,memberHasPendingPaymentOnly:()=>false,memberHomeScheduleAuthority:()=>false,isMemberRenewalNoticeTicket:()=>false,currentScheduledLessonsForChange:()=>[],memberHomeUpcomingLessonsMarkup:()=>''});
  const session={access_token:'synthetic-local',sub:'A'};
  b.TennisNoteDataClient={loadConfig:()=>b.TENNISNOTE_CONFIG,getSession:()=>session,sessionSubject:s=>(s||session).sub};
  b.TennisNoteRuntimeEnvironment={environment:'development'};
  vm.runInContext(read('app/tennis-note-member-app/domain/confirmed-display.js')+'\nthis.scope=memberScheduleDisplayScope;',b);
  vm.runInContext(functions(read('app/tennis-note-member-app/views/home.js')).renderMemberHomeOverview.text,b);
  b.renderMemberRuntimeDiagnostics=()=>{};
  vm.runInContext(functions(read('app/tennis-note-member-app/domain/members.js')).rejectMemberScheduleIdentity.text,b);
  const login=b.scope.clear();b.scope.bindProfile(login,{user:{id:'A'},profile:{id:'P',role:'member',status:'active'},identityContext:{status:'ok',actorUserId:'P'}},session);
  b.scope.confirmTickets(b.scope.startTickets(),'P');
  const context={profileId:'P',week:{startDate:'2026-12-07'},workspaceEndDate:'2026-12-13'};
  const workspace={actorUserId:'P',from:context.week.startDate,to:context.workspaceEndDate,branches:[{id:'B'}],tickets:[{id:'T',branchId:'B'}],lessons:[]};
  b.memberScheduleV2WorkspaceCache={workspace};
  await b.scope.confirmWorkspace(b.scope.startWorkspace(),context,workspace,{status:'ok',identity:{status:'ok',actorUserId:'P'}});
  assert.equal(b.scope.useCurrentSelection(),true);
  // Same valid ticket owner/rights, only the display receipt is pending or invalid.
  for(const response of [null,{...workspace,actorUserId:'OTHER'}]){
    const attempt=b.scope.startWorkspace();
    if(response){await b.scope.confirmWorkspace(attempt,context,response,{status:'error',identity:{status:'mismatch'}});b.rejectMemberScheduleIdentity({code:'synthetic_workspace_actor_mismatch'});}
    assert.equal(b.scope.useCurrentSelection(),false);b.renderMemberHomeOverview();
    assert.equal($('#remainingCount').textContent,'5회');assert.equal(b.state.liveTickets,tickets);assert.equal(b.state.ticketSyncStatus.phase,'ready');
  }
  // A failed optional frequency read is an empty enrichment result, not an empty rights list.
  const sync=functions(read('app/tennis-note-member-app/data/sync.js')).syncMemberTicketsFromServer.text;
  let fragment;
  const walk=node=>{if(!node||typeof node!=='object')return;if(node.type==='IfStatement'&&sync.slice(node.test.start,node.test.end).includes('TennisNoteDevelopmentPreservation'))fragment=sync.slice(node.start,node.end);for(const value of Object.values(node))Array.isArray(value)?value.forEach(walk):walk(value);};
  walk(acorn.parse(sync,{ecmaVersion:'latest'}));assert(fragment&&fragment.includes('tn_member_excel_renewal_frequencies'));
  let frequencyCalls=0;
  b.rows=tickets.map(row=>({...row,status:'active',policy_snapshot:{source:'excel_single_sheet'}}));
  b.client={rpc:async()=>{frequencyCalls++;throw Error('synthetic ancillary read');}};
  b.TennisNoteTicketPolicyHistory={resolveWeeklyFrequency:()=>({status:'snapshot_missing'})};
  const enriched=await vm.runInContext('(async()=>{'+fragment+';return rows;})()',b);
  assert.equal(frequencyCalls,1);assert.equal(enriched.length,1);assert.equal(enriched[0].remaining,5);
  b.state.liveTickets=enriched;b.renderMemberHomeOverview();assert.equal($('#remainingCount').textContent,'5회');assert.equal(b.state.ticketSyncStatus.phase,'ready');
});

test('purchase booking readback must reject actor-stale response',async()=>{
  const b=box('admin');let actor='A',resolve;
  const ticket={serverTicketId:'T',serverUserId:'U',branchId:'B',coachRoleId:'C',productId:'PRODUCT',purchased:'2026-12-01',expires:'2026-12-31',productKind:'regular',remaining:5};
  b.operationsRole=()=> 'admin';b.memberManagementModalState={};b.normalizedRpcResult=x=>x;
  b.TennisNoteDataClient={sessionSubject:()=>actor,rpc:()=>new Promise(r=>{resolve=r;})};
  vm.runInContext(read('app/admin/domain/purchase-booking.js'),b);
  const pending=b.loadMemberPurchaseBookingStatus(b.TennisNoteDataClient,ticket,5);
  for(let n=0;n<10&&!resolve;n++)await new Promise(r=>setImmediate(r));
  assert(resolve);actor='B';
  resolve({contract:'purchase-booking/1',ticketId:'T',userId:'U',branchId:'B',coachRoleId:'C',productId:'PRODUCT',startsOn:ticket.purchased,expiresOn:ticket.expires,productKind:'regular',paymentVerified:true,scheduledLessons:5,plannedUnits:5,invalidLessons:0,duplicateSlots:0});
  await assert.rejects(pending,/context_changed|session_changed/);
});

test('production cannot activate preserved booking state even with stale in-memory data',()=>{
  const b=box('admin');b.TENNIS_NOTE_R4_ENVIRONMENT.enabled=false;b.operationsRole=()=> 'admin';
  b.memberManagementModalState={purchaseBookingBranches:new Set(['B']),purchaseBookingStatus:new Map([['T',{complete:true,plannedUnits:5}]])};
  b.TennisNoteDataClient={sessionSubject:()=> 'A'};vm.runInContext(read('app/admin/domain/purchase-booking.js'),b);
  assert.equal(b.memberPurchaseBookingStage({serverTicketId:'T',branchId:'B',productKind:'regular'}),null);
});

test('booking receipt separates issued rights from missing reservations and blocks resend',async()=>{
  const b=box('admin'),ticket={serverTicketId:'T',serverUserId:'U',branchId:'B',coachRoleId:'C',productId:'PRODUCT',purchased:'2026-12-01',expires:'2026-12-31',productKind:'regular',remaining:5};
  b.operationsRole=()=> 'admin';b.memberManagementModalState={};b.normalizedRpcResult=x=>x;b.memberManagementProductSupportsRegularSchedule=()=>true;b.adminLiveDataState={tickets:[ticket]};
  let calls=0,valid=true;
  const client=b.TennisNoteDataClient={sessionSubject:()=> 'A',rpc:async()=>{calls++;return {contract:'purchase-booking/1',ticketId:'T',userId:'U',branchId:'B',coachRoleId:'C',productId:'PRODUCT',startsOn:ticket.purchased,expiresOn:ticket.expires,productKind:'regular',paymentVerified:valid,scheduledLessons:3,plannedUnits:3,invalidLessons:0,duplicateSlots:0};}};
  vm.runInContext(read('app/admin/domain/purchase-booking.js'),b);
  const receipt=await b.verifyMemberPurchaseBookingResult(client,{remainingSessions:5,createWithoutSchedule:false},{ticketId:'T',userId:'U',scheduleCreated:true,scheduleDeferred:false},{});
  assert.equal(receipt.missingUnits,2);assert.equal(receipt.complete,false);assert.equal(ticket.remaining,5);assert.match(b.memberPurchaseBookingStage(ticket).label,/2회 미배정/);
  valid=false;await assert.rejects(b.loadMemberPurchaseBookingStatus(client,ticket,5),/readback_scope/);assert.equal(b.memberManagementModalState.purchaseBookingStatus.get('T').complete,false);
  const form={dataset:{}};let writes=0;const writeClient={rpc:async()=>{writes++;throw Error('synthetic lost response');}};
  await assert.rejects(b.executeMemberPurchaseWrite(writeClient,'existing-write',{target_operation_key:'synthetic'},form,true));
  await assert.rejects(b.executeMemberPurchaseWrite(writeClient,'existing-write',{target_operation_key:'synthetic'},form,true),/already_sent/);assert.equal(writes,1);assert.equal(calls,2);
});

function assignedCoachFixture(changeActorDuringSave=false) {
  const b=box(),id=n=>String(n).padStart(8,'0')+'-0000-0000-0000-'+String(n).padStart(12,'0');
  const lesson={id:'local-lesson',serverLessonId:id(4),coachRoleId:id(3),serverStatus:'scheduled',serverRevision:7,lessonDate:'2030-01-07',time:'09:00',v2Participants:[{userId:id(5),ticketId:id(6)}]};
  const assigned={status:'assigned',lessonId:id(4),actorId:id(1),branchId:id(2),coachRoleId:id(3),kind:'regular',participants:lesson.v2Participants,revision:7,fromDay:lesson.lessonDate,fromTime:lesson.time,toDay:'2030-01-08',toTime:'09:20',operationKey:id(7),expiresAt:new Date(Date.now()+600000).toISOString()};
  let actor='auth-A',writeCount=0,readCount=0,closed=0,rendered=0,failWrite=true;
  const calls=[];
  const client={sessionSubject:()=>actor,rpc:async(name,args)=>{
    calls.push({name,args});
    if(name==='tn_dev_normal_coach_work')return {eligible:true,assigned:true,observed:true,operation:id(7),self:{actorId:id(1),branchId:id(2),coachRoleId:id(3)}};
    if(name==='tn_dev_normal_assigned_time_scope')return assigned;
    if(name==='tn_dev_normal_assigned_time_save'){
      writeCount++;
      if(changeActorDuringSave){actor='auth-B';b.state.liveProfileId=id(9);return true;}
      if(failWrite){failWrite=false;throw Error('synthetic lost response');}return true;
    }
    if(name==='tn_lesson_time_change_state'){readCount++;return {lessonId:id(4),branchId:id(2),coachRoleId:id(3),status:'scheduled',lessonDate:assigned.toDay,startTime:assigned.toTime,revision:8,participants:lesson.v2Participants,history:[{id:id(7),toDate:assigned.toDay,toTime:assigned.toTime}]};}
    assert.fail('unexpected synthetic RPC '+name);
  }};
  Object.assign(b,{state:{liveProfileId:id(1),coach:{branchId:id(2)},editingLessonId:lesson.id},currentCoachRoleId:()=>id(3),TennisNoteDataClient:client,
    document:{querySelector:()=>null},renderLessonEditModal:()=>{},escapeHtml:String,syncCoachScheduleV2:async()=>true,closeLessonEditor:()=>closed++,renderAll:()=>rendered++,
    ensureCoachLessonRecord:()=>lesson,canRescheduleLesson:()=>true,$:selector=>{
      if(selector==='#exactTimeReason')return {value:'합성 변경 사유'};
      if(selector==='#exactTimeAgreed')return {checked:true};
      if(selector==='#exactTimeMessage')return {textContent:''};
      assert.fail('assigned flow reached ordinary edit field '+selector);
    }});
  vm.runInContext(read('app/tennis-note-coach-app/domain/normal-workflows.js')+'\nthis.assigned=normalCoachAssignedMove;this.lease=normalCoachLease;',b);
  vm.runInContext(functions(read('app/tennis-note-coach-app/actions/schedule.js')).saveLessonEdit.text,b);
  return {b,lesson,assigned,calls,counts:()=>({writeCount,readCount,closed,rendered})};
}

test('assigned coach lost response only retries readback and preserves exact payload',async()=>{
  const f=assignedCoachFixture();await f.b.assigned.open(f.lesson);assert.match(f.b.assigned.panel(f.lesson),/exactTimeAgreed/);
  await f.b.saveLessonEdit(f.lesson.id);assert.deepEqual(f.counts(),{writeCount:1,readCount:0,closed:0,rendered:0});
  await f.b.saveLessonEdit(f.lesson.id);assert.deepEqual(f.counts(),{writeCount:1,readCount:1,closed:1,rendered:1});
  const call=f.calls.find(x=>x.name==='tn_dev_normal_assigned_time_save');
  assert.equal(call.args.target_lesson_id,f.lesson.serverLessonId);assert.equal(call.args.target_operation_id,f.assigned.operationKey);
  assert.equal(call.args.target_expected_revision,7);assert.equal(call.args.target_member_agreed,true);assert.equal(call.args.target_agreed_participants.length,1);
});

test('assigned coach actor change after dispatch cannot read old lesson or close new context',async()=>{
  const f=assignedCoachFixture(true);await f.b.assigned.open(f.lesson);await f.b.saveLessonEdit(f.lesson.id);
  assert.deepEqual(f.counts(),{writeCount:1,readCount:0,closed:0,rendered:0});
});

test('DEV existing-account signin uses real source and keeps signup/reset blocked',{timeout:120000},()=>{
  const r=spawnSync(process.execPath,[path.join(__dirname,'fixtures/development-signin-browser.cjs')],{cwd:root,encoding:'utf8',env:process.env,timeout:115000});
  assert.equal(r.status,0,r.stdout+'\n'+r.stderr);
});

test('preserved Excel authoring and strict worker parsing use real workbook bytes',{timeout:120000},()=>{
  const r=spawnSync(process.execPath,['--test',path.join(root,'scripts/check_tennisnote_excel_unified.cjs')],{cwd:root,encoding:'utf8',env:process.env,timeout:115000});
  assert.equal(r.status,0,r.stdout+'\n'+r.stderr);
});

test('DEV Excel download and production legacy download retain separate entry behavior',{timeout:120000},()=>{
  const r=spawnSync(process.execPath,[path.join(__dirname,'fixtures/compatibility-excel-browser.cjs')],{cwd:root,encoding:'utf8',env:process.env,timeout:115000});
  assert.equal(r.status,0,r.stdout+'\n'+r.stderr);
});


test('DEV signin verifies effective config and checks again at password dispatch',async()=>{
  const b=box();b.document={documentElement:{dataset:{}},querySelector:()=>({})};b.__tennisnoteDevelopmentBanner=()=>{};
  Object.assign(b.TENNISNOTE_CONFIG,{supabasePublishableKey:'synthetic-file-key',featureFlags:{developmentEmailSignIn:true},developmentEmailSignInManifest:{contractVersion:'development-existing-sign-in/1',environment:'development',projectFingerprint:fp,supabaseOrigin:b.TENNISNOTE_CONFIG.supabaseUrl}});
  let effective={...b.TENNISNOTE_CONFIG},calls=0,status='';const button={disabled:false},form={querySelector:()=>button,reset(){}};
  b.TennisNoteDataClient={loadConfig:()=>effective,signInWithPassword:async()=>{calls++;}};
  Object.assign(b,{identityAuthCapabilities:{providers:{email:true}},$:(selector)=>({value:selector.includes('Email')?'qa@example.invalid':'synthetic-only'}),setEmailAuthStatus:x=>{status=x;},emailAuthUiUnavailableMessage:'blocked',emailLoginErrorMessage:()=> 'blocked',emailPasswordAuthUiEnabled:()=>false,applySupabaseMemberSession:async()=>false});
  vm.runInContext(read('app/shared/tennisnote-runtime-environment.js'),b);
  vm.runInContext(functions(read('app/tennis-note-member-app/forms/common.js')).emailPasswordSignInUiEnabled.text,b);
  for(const name of ['loginWithEmailDevelopmentPreserved','loginWithEmail'])vm.runInContext(functions(read('app/tennis-note-member-app/data/auth.js'))[name].text,b);
  const event={preventDefault(){},currentTarget:form};
  for(const mismatch of [{supabaseUrl:'https://different-project.supabase.co'},{supabasePublishableKey:'different-synthetic-key'},{environment:'production'},{projectFingerprint:'0'.repeat(64)}]){
    effective={...b.TENNISNOTE_CONFIG,...mismatch};await b.loginWithEmail(event);assert.equal(calls,0);assert.equal(b.TennisNoteRuntimeEnvironment.canSignInWithEmail(),false);
  }
  b.TennisNoteDataClient.loadConfig=()=>{throw Error('synthetic config error');};await b.loginWithEmail(event);assert.equal(calls,0);
  b.TennisNoteDataClient.loadConfig=()=>effective;effective={...b.TENNISNOTE_CONFIG};await b.loginWithEmail(event);assert.equal(calls,1);assert.equal(button.disabled,false);
  // File/manifest stayed valid; the effective destination changes while inputs are read.
  calls=0;b.$=()=>({get value(){effective={...effective,supabaseUrl:'https://different-project.supabase.co'};return 'synthetic-only';}});
  await b.loginWithEmail(event);assert.equal(calls,0);assert.equal(button.disabled,false);
});

test('preserved booking card uses readable dark and light tokens in actual parent modal',{timeout:30000},()=>{
  const r=spawnSync(process.execPath,[path.join(__dirname,'fixtures/purchase-booking-theme-browser.cjs')],{cwd:root,encoding:'utf8',env:process.env,timeout:29000});
  assert.equal(r.status,0,r.stdout+'\n'+r.stderr);
});
