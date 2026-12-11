const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {spawnSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const publicTree = fs.existsSync(path.join(root,'app/admin'));
const read = p => fs.readFileSync(path.join(root,p),'utf8');
const asset = p => publicTree ? 'app/'+p : '90-Dashboard/tennisnote-r4-preserved/app/'+p;
const schedule = publicTree ? 'app/admin/schedule-v2-admin.js' : '90-Dashboard/tennis-note-prototype/schedule-v2-admin.js';
const {acorn} = require('../scripts/tennisnote_cross_device_ast.cjs');
function functions(source) {
  const result={};
  const visit = node => {
    if (!node || typeof node!=='object') return;
    if (node.type==='FunctionDeclaration' && node.id) result[node.id.name]=source.slice(node.start,node.end);
    for (const value of Object.values(node)) Array.isArray(value)?value.forEach(visit):visit(value);
  };
  visit(acorn.parse(source,{ecmaVersion:'latest'}));return result;
}
const f = functions(read(schedule));

test('R4 selfserve wrapper preserves exact branch, actor and new-regular restrictions', async () => {
  const box={window:{}};vm.createContext(box);vm.runInContext(read(asset('admin/r4-selfserve-client.js')),box);
  let actor='actor-A', calls=[],finish;
  const branch='11111111-1111-1111-1111-111111111111';
  const other='22222222-2222-2222-2222-222222222222';
  const client={sessionSubject:()=>actor,rpc:async(name,args,options)=>{calls.push({name,args,options});return {ok:true};}};
  const scoped=box.window.TennisNoteR4SelfserveClient.forBranch(client,branch);
  await scoped.rpc('tn_r4_open_my_branch',{target_branch:branch},{retryAuth:true});
  assert.equal(calls[0].name,'tn_r4_prod_selfserve_open');assert.equal(calls[0].options.retryAuth,false);assert.equal(calls[0].options.requireCurrentSession,true);
  await assert.rejects(scoped.rpc('tn_r4_open_my_branch',{target_branch:other}),/branch_mismatch/);
  for(const args of [{target_branch_id:branch,target_schedule_kind:'makeup'},{target_branch_id:branch,target_schedule_kind:'regular',target_lesson_id:'existing'},{target_branch_id:branch,target_schedule_kind:'regular',target_request_id:'request'}])
    await assert.rejects(scoped.rpc('tn_schedule_v2_save_lesson',args),/new_regular_only/);
  assert.equal(calls.length,1);
  const args={target_branch_id:branch,target_schedule_kind:'regular',target_operation_key:'synthetic-operation'};
  await scoped.rpc('tn_schedule_v2_save_lesson',args);assert.equal(calls[1].args,args);
  client.rpc=()=>new Promise(resolve=>{finish=resolve;});
  const pending=scoped.rpc('tn_r4_open_my_branch',{target_branch:branch});actor='actor-B';finish({ok:true});
  await assert.rejects(pending,/session_changed/);await assert.rejects(scoped.rpc('tn_r4_open_my_branch',{target_branch:branch}),/session_changed/);
});

test('confirmed workspace keeps partial occupancy and rejects malformed scope', () => {
  const box={};vm.createContext(box);vm.runInContext([f.timeMinutes,f.lessonsOverlapEachOther,f.fixedWorkspace].join('\n'),box);
  const dates=['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13'];
  const row={id:'lesson',branchId:'branch',lessonDate:dates[0],coachRoleId:'coach',startTime:'09:00',durationMinutes:20,status:'scheduled',confirmedIds:['U1'],participants:[{userId:'U1',name:'합성가'},{userId:'U2',name:'합성나'}]};
  const raw={fixedContract:'admin-confirmed/1',branchId:'branch',fixedFrom:dates[0],fixedTo:dates[6],lessons:[row],expectedRegularSlots:[{lessonDate:dates[0],coachRoleId:'coach',startTime:'09:00',durationMinutes:20,participantUserIds:['U1']},{lessonDate:dates[0],coachRoleId:'coach',startTime:'09:10',durationMinutes:30,participantUserIds:['U1']}]};
  const actual=box.fixedWorkspace(raw,'branch',dates);
  assert.equal(actual.lessons[0].fixedRestricted,true);assert.equal(actual.lessons[0].participants.length,1);assert.equal(actual.lessons[0].participants[0].userId,'U1');
  assert.equal(actual.expectedRegularSlots.length,1);assert.equal(actual.expectedRegularSlots[0].fixedRestricted,true);assert.equal(actual.expectedRegularSlots[0].participantUserIds.length,0);
  for(const changed of [{...raw,branchId:'other'},{...raw,fixedTo:dates[5]},{...raw,lessons:[row,row]},{...raw,lessons:[{...row,confirmedIds:['missing']}]},{...raw,lessons:[{...row,confirmedIds:['U1','U1']}]}])
    assert.throws(()=>box.fixedWorkspace(changed,'branch',dates),/scope|roster/);
});

test('actual workspace loader uses confirmed transport and clears actor-stale responses', async () => {
  const dates=['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13'];
  for(const stale of [false,true]){
    let actor='A',calls=[],historyCalls=0;
    const state={engine:'v2',loadSequence:0,payload:null,loading:false};
    const raw={fixedContract:'admin-confirmed/1',branchId:'branch',fixedFrom:dates[0],fixedTo:dates[6],lessons:[],expectedRegularSlots:[]};
    const api={snapshot:()=>({accessReady:true,branchId:'branch'}),rpc:async(name)=>{calls.push(name);if(name==='tn_c_admin_confirmed_workspace'){if(stale)actor='B';return raw;}return [];}};
    const box={state,localDemoMode:false,bridge:()=>api,weekDates:()=>dates,currentIntegrityContext:()=>({actor,branchId:'branch'}),matchesIntegrityContext:ctx=>ctx.actor===actor,
      fixedAdminOrigin:true,fixedBranch:async()=>true,fixedAdminReady:ctx=>ctx.actor===actor,workspaceCacheKey:()=> 'key',workspaceCache:new Map(),workspaceCacheTtlMs:1000,
      renderEmpty:()=>{},setStatus:()=>{},$:()=>({innerHTML:''}),normalizeWorkspacePayload:x=>x,
      scheduleLaneTools:{readOriginRows:()=>{historyCalls++;return [];},useOrigins:()=>{historyCalls++;}},
      cacheWorkspace:()=>assert.fail('confirmed data cached'),markV2Availability:()=>{},dateLabel:x=>x,renderWorkspace:()=>{},renderWorkspacePreservingView:()=>{},console};
    vm.createContext(box);vm.runInContext([f.timeMinutes,f.lessonsOverlapEachOther,f.fixedWorkspace,f.loadWorkspace].join('\n'),box);
    assert.equal(await box.loadWorkspace(),!stale);assert.equal(historyCalls,0);
    assert.deepEqual(calls,['tn_c_admin_confirmed_workspace','tn_schedule_v2_operation_days_between']);
    if(stale){assert.equal(state.payload,null);assert.equal(state.serverReady,false);}else{assert.equal(state.payload.fixedContext.actor,'A');assert.equal(state.serverReady,true);}
  }
});

test('new shared R4 entry boundary in actual common shells', {timeout:120000}, t => {
  if (!publicTree) { t.skip('Browser shell is generated to public; private source checks above run here.'); return; }
  const result=spawnSync(process.execPath,[path.join(__dirname,'fixtures/r4-integration-browser.cjs')],{cwd:root,encoding:'utf8',timeout:115000,env:process.env});
  assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
});
