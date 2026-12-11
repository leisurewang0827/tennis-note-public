const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"../..");
const {functions}=require("../../scripts/tennisnote_cross_device_ast.cjs");
let playwright;try{playwright=require("playwright");}catch{playwright=require(path.join(require("node:os").homedir(),".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));}
const {chromium,webkit}=playwright;
const out=process.env.TENNISNOTE_CD_OUTPUT||path.join(require("node:os").tmpdir(),"tennisnote-cd-"+process.pid);fs.mkdirSync(out,{recursive:true});
const read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r\n/g,"\n");
const fn=(p,n)=>functions(read(p))[n].text;
const report={scope:"local actual source + synthetic transport; network writes=0",checks:[],geometry:[]};
function pass(name,details){report.checks.push({name,status:"PASS",details});}
const coachBase="app/tennis-note-coach-app/";
const identityCode=fn(coachBase+"domain/makeup.js","getMakeupLinkedLog");
function identity(){
 const state={liveLessons:[{serverLessonId:"L1",memberUserIds:["U1","U2"]}],lessonLogs:[]};
 const b={state,recordBelongsToCurrentCoach:l=>l.allowed!==false};vm.createContext(b);vm.runInContext(identityCode,b);
 const req={originalLessonId:"L1",requesterUserId:"U1"};
 state.lessonLogs=[{id:"wrong",member:"동명이인",serverLessonId:"L2",serverUserId:"U1"},{id:"same-name",member:"동명이인",serverLessonId:"L1",serverUserId:"U9"},{id:"exact",member:"동명이인",serverLessonId:"L1",serverUserId:"U1"}];
 assert.equal(b.getMakeupLinkedLog(req).id,"exact");
 assert.equal(b.getMakeupLinkedLog({member:"동명이인"}),null);
 assert.equal(b.getMakeupLinkedLog({originalLessonId:"L1",requesterUserId:"U404"}),null);
 state.lessonLogs.push({...state.lessonLogs[2],id:"ambiguous"});assert.equal(b.getMakeupLinkedLog(req),null);
 state.lessonLogs=[{id:"group",serverLessonId:"L1",participantResults:[{userId:"U1"},{userId:"U2"}]}];
 assert.equal(b.getMakeupLinkedLog({originalLessonId:"L1",memberUserIds:["U1","U2"]}).id,"group");
 state.lessonLogs[0].participantResults.pop();assert.equal(b.getMakeupLinkedLog({originalLessonId:"L1",memberUserIds:["U1","U2"]}),null);
 state.lessonLogs=[{id:"missing",serverLessonId:"L1"}];assert.equal(b.getMakeupLinkedLog(req),null);
 state.lessonLogs=[{id:"forbidden",serverLessonId:"L1",serverUserId:"U1",allowed:false}];assert.equal(b.getMakeupLinkedLog(req),null);
 pass("CD04 exact identity/ambiguous/missing/group/authorization",7);
}
function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
const approvalFunctions=[identityCode,fn(coachBase+"app.js","lessonChangeRemainingText"),fn(coachBase+"views/records.js","renderMakeupApprovalPanel")].join("\n");
const adminFunctions=[fn("app/admin/app.js","adminLessonChangeRemaining"),fn("app/admin/views/schedule.js","refreshAdminChangeCountdowns"),fn("app/admin/views/schedule.js","renderScheduleChangeApprovalQueue")].join("\n");
const sample={id:"R1",originalLessonId:"L1",requesterUserId:"U1",member:"합성회원 가",original:"2026-12-11 10:00",requested:"2026-12-13 11:00",originalDate:"2026-12-11",originalTime:"10:00",status:"승인 대기",reason:"시간 변경",policy:"담당 코치 승인",requestedAt:"12/10 20:00",canReview:true,serverRequestV2:true};
async function browserChecks(engine,name){
 const browser=await engine.launch({headless:true,...(process.argv.includes("--classic-only")?{ignoreDefaultArgs:["--hide-scrollbars"]}:{})});const page=await browser.newPage({viewport:{width:390,height:843},timezoneId:"Asia/Seoul"});
 await page.route("**/*",route=>route.abort());
 if (!process.argv.includes("--boundary-only") && !(process.argv.includes("--cards-only") && name === "chromium")) {
 await page.clock.install({time:new Date("2026-12-11T09:59:59+09:00")});
 await page.setContent('<section id="scheduleChangeApprovalRows"></section><b id="scheduleChangeApprovalCount"></b>');
 await page.evaluate(({code,sample})=>{
   window.$=s=>document.querySelector(s);window.escapeHtml=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
   window.requests=[sample];window.pendingLessonChangeApprovals=()=>window.requests;
   (0,eval)(code);renderScheduleChangeApprovalQueue();
 },{code:adminFunctions,sample});
 assert.match(await page.locator('[data-admin-change-countdown]').textContent(),/시작까지 1분/);
 await page.clock.runFor(1000);assert.match(await page.locator('[data-admin-change-countdown]').textContent(),/시각 경과/);
 await page.clock.runFor(1000);assert.match(await page.locator('[data-admin-change-countdown]').textContent(),/시각 경과/);
 const bad=await page.evaluate(()=>['','2026-02-30','2026-13-01'].map(d=>adminLessonChangeRemaining(d,'10:00')));
 assert(bad.every(x=>x==='남은 시간 확인 필요'));
 await page.evaluate(()=>{renderScheduleChangeApprovalQueue();document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('pageshow'));});
 assert.match(await page.locator('[data-admin-change-countdown]').textContent(),/시각 경과/);
 pass(name+" CD03 idle/exact/after/invalid/rerender/resume",6);
 // 승인 UI는 실제 renderer를 실행하며 서버/저장 함수는 주입하지 않습니다.
 await page.setContent('<main id="approval"></main>');
 await page.addStyleTag({content:read(coachBase+"styles.css")});
 await page.addStyleTag({content:read("app/shared/tennisnote-ui-foundation.css")});
 await page.evaluate(({code,sample})=>{window.state={makeupRequests:[sample],editingMakeupId:sample.id,lessonLogs:[],liveLessons:[]};window.recordBelongsToCurrentCoach=()=>true;window.requestCoach=()=>"합성코치";(0,eval)(code);document.querySelector('#approval').innerHTML=renderMakeupApprovalPanel();},{code:approvalFunctions,sample});
 for(const width of [390,768,1366])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:843});await page.emulateMedia({colorScheme:theme});await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.body.dataset.theme=theme;document.body.classList.toggle('dark',theme==='dark');},theme);
   const ui=await page.locator('.makeup-detail-panel').evaluate(n=>({w:n.getBoundingClientRect().width,scroll:document.documentElement.scrollWidth,viewport:innerWidth,approve:n.querySelectorAll('[data-approve-makeup]').length,close:n.querySelectorAll('[data-cancel-schedule-edit]').length,ref:n.querySelector('.makeup-approval-reference').textContent,buttons:[...n.querySelectorAll('button')].map(b=>b.getBoundingClientRect().height)}));
   assert(ui.scroll<=ui.viewport);assert.equal(ui.approve,1);assert.equal(ui.close,1);assert.match(ui.ref,/연결 확인 필요/);assert(ui.buttons.every(h=>h>=44));
   await page.screenshot({path:path.join(out,`${name}-approval-${width}-${theme}.png`)});
 }
 await page.evaluate(()=>{state.makeupRequests[0].reviewing=true;document.querySelector('#approval').innerHTML=renderMakeupApprovalPanel();});assert.equal(await page.locator('[data-approve-makeup]:disabled').count(),1);
 for(const status of ['승인 완료','거절','회원 취소']){await page.evaluate(status=>{state.makeupRequests[0].status=status;document.querySelector('#approval').innerHTML=renderMakeupApprovalPanel();},status);assert.equal(await page.locator('[data-approve-makeup]').count(),0);}
 await page.evaluate(()=>{state.makeupRequests[0].status='승인 대기';state.makeupRequests[0].canReview=false;document.querySelector('#approval').innerHTML=renderMakeupApprovalPanel();});assert.equal(await page.locator('[data-approve-makeup]').count(),0);
 pass(name+" CD01 3width/2theme/44px/state/reviewing/no-permission",11);
 }
 await page.evaluate(()=>{window.escapeHtml=v=>String(v??"").replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));});
 // 실제 IIFE 안의 렌더러와 후처리 counts만 노출합니다. 제품 파일은 수정하지 않습니다.
 await page.setViewportSize({width:390,height:843});
 await page.setContent('<section id="scheduleView" class="is-active"><div id="scheduleV2Workspace"><div id="scheduleV2Grid"></div></div><section id="scheduleV2Editor"></section><section id="scheduleV2ClosureEditor"></section></section>');
 if(process.argv.includes('--classic-only')) {
  await page.setContent(read('app/admin/index.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''));
  await page.evaluate(()=>{document.querySelector('#adminAppShell').hidden=false;document.querySelector('#operationsLoginGate').hidden=true;document.querySelector('#adminBrandSplash').hidden=true;document.querySelectorAll('.view').forEach(n=>n.classList.toggle('is-active',n.id==='scheduleView'));document.body.classList.remove('operations-locked');});
  await page.addStyleTag({content:'.schedule-v2-week-scroll::-webkit-scrollbar { width:19px; height:19px; } .schedule-v2-week-scroll::-webkit-scrollbar-thumb {background:#999;}'});
 }
 await page.addStyleTag({content:read('app/admin/styles.css')});await page.addStyleTag({content:read('app/admin/schedule-v2-admin.css')});await page.addStyleTag({content:read('app/shared/tennisnote-ui-foundation.css')});
 await page.addScriptTag({content:read('app/shared/tennisnote-schedule-lanes.js')});await page.addScriptTag({content:read('app/shared/tennisnote-ui-language.js')});
 let schedule=read('app/admin/schedule-v2-admin.js');
 const anchor='  initializeEvents();\n  installScheduleRevisionWatcher();\n  setEngine(preferredScheduleEngine());';
 assert.equal(schedule.split(anchor).length,2);
 schedule=schedule.replace(anchor,'  window.__cd = {state, renderWeeklySheet, renderLessonTicketCounts, lessonCardMarkup};');
 await page.addScriptTag({content:schedule});
 await page.evaluate(()=>{
 const s=window.__cd.state;s.weekStart=new Date('2026-12-07T12:00:00+09:00');s.selectedDate='2026-12-11';
 const p=(id,name)=>({userId:id,name,ticketId:'T1',recordStatus:'draft'});
 const lesson=(id,time,extra={})=>({id,lessonDate:'2026-12-13',startTime:time,durationMinutes:20,coachRoleId:'C1',scheduleKind:'regular',status:'scheduled',participants:[p('U1','합성긴이름회원')],...extra});
 s.payload={branchId:'B1',branch:{openStart:'09:00',openEnd:'11:00'},coaches:[{roleId:'C1',name:'합성코치',availability:Array.from({length:7},(_,dayOfWeek)=>({dayOfWeek,startTime:'09:00',endTime:'11:00',type:'available'}))}],lessons:[lesson('normal','09:00'),lesson('makeup','09:20',{scheduleKind:'makeup'}),lesson('critical','09:40',{status:'no_show',deductedSessions:0}),lesson('group','10:00',{participants:[p('U1','가나다라'),p('U2','마바사아')]}),lesson('warning','10:20',{startTime:'11:20',status:'no_show'}),lesson('final','10:20',{participants:[{...p('U1','합성긴이름회원'),recordStatus:'final',outcome:'completed'}]}),lesson('maxsnapshot','11:40',{status:'no_show',participants:[{...p('U1','합성긴이름회원'),recordStatus:'final',outcome:'no_show',deductedSessions:1,ticketSessionSnapshot:{version:1,ticketId:'T1',totalSessions:100,usedBefore:90,remainingBefore:10,usedAfter:90,remainingAfter:10,participantDeductedSessions:0,ticketDeductedSessions:0,adjusted:true}}]})],tickets:[{id:'T1',totalSessions:5,remainingSessions:3,usedSessions:2}],members:[]};
 window.__cd.render=()=>{const target=document.querySelector('#scheduleV2Grid');target.innerHTML=__cd.renderWeeklySheet();__cd.renderLessonTicketCounts();};
 const target=document.querySelector('#scheduleV2Grid');target.innerHTML=__cd.renderWeeklySheet();__cd.renderLessonTicketCounts();
 });
 if(process.argv.includes('--classic-only')) {
  await page.evaluate(()=>{const scroll=document.querySelector('.schedule-v2-week-scroll');scroll.scrollLeft=scroll.scrollWidth;document.querySelector('[data-v2-lesson-id="maxsnapshot"]').scrollIntoView({block:'center',inline:'end'});});
  const shape=await page.evaluate(()=>{const card=document.querySelector('[data-v2-lesson-id="maxsnapshot"]');const scroll=card.closest('.schedule-v2-week-scroll');const r=card.getBoundingClientRect(),v=scroll.getBoundingClientRect();const sticky=card.closest('.schedule-v2-week-sheet').querySelector('.schedule-v2-week-time').getBoundingClientRect().right;return {outer:scroll.offsetWidth,client:scroll.clientWidth,scrollbar:scroll.offsetWidth-scroll.clientWidth-2,usable:scroll.clientWidth-56,card:r.width,height:r.height,left:r.left,right:r.right,sticky,stacked:card.classList.contains('has-stacked-meta'),warningWithState:card.querySelector('.schedule-v2-card-meta').classList.contains('is-warning-with-state'),texts:[...card.querySelectorAll('strong,.schedule-v2-card-state,.schedule-v2-ticket-counts,.schedule-v2-lesson-warning')].flatMap(n=>{const q=document.createRange();q.selectNodeContents(n);return [...q.getClientRects()].map(x=>({text:n.textContent,left:x.left,right:x.right,top:x.top,bottom:x.bottom}));})};});
  assert.equal(shape.scrollbar,19);assert.equal(shape.height,56);assert(shape.warningWithState);assert(shape.card<=shape.usable);assert(shape.texts.every(x=>x.left>=shape.sticky-1&&x.right<=shape.right+1),JSON.stringify(shape));
  await page.screenshot({path:path.join(out,'chromium-classic19-stacked-390-light.png')});
  report.geometry.push({engine:name,width:390,classic:shape});
  // 이름을 한줄에 담을 수 없으면 3행 배치를 강제하지 않습니다.
  const negative=await page.evaluate(async()=>{__cd.state.payload.lessons.find(l=>l.id==='maxsnapshot').participants[0].name='가나다라마바사아자차카타파하가나다라마바사아자차카타파하';__cd.render();const card=document.querySelector('[data-v2-lesson-id="maxsnapshot"]');card.scrollIntoView({block:'center',inline:'end'});await new Promise(requestAnimationFrame);const rect=card.getBoundingClientRect(),scroll=card.closest('.schedule-v2-week-scroll');return {stacked:card.classList.contains('has-stacked-meta'),alternative:card.querySelector('.schedule-v2-card-meta').classList.contains('is-warning-with-state'),width:rect.width,height:rect.height,usable:scroll.clientWidth-56,nameLines:new Set([...(()=>{const r=document.createRange();r.selectNodeContents(card.querySelector('strong'));return r.getClientRects();})()].map(r=>r.y)).size,parts:[...card.querySelectorAll('strong,.schedule-v2-card-state,.schedule-v2-ticket-counts,.schedule-v2-lesson-warning')].flatMap(n=>{const r=document.createRange();r.selectNodeContents(n);return [...r.getClientRects()].map(x=>({left:x.left-rect.left,right:x.right-rect.left,top:x.top-rect.top,bottom:x.bottom-rect.top}));})};});
  assert.equal(negative.stacked,false);assert(negative.alternative);assert.equal(negative.nameLines,2);assert.equal(negative.height,56);assert(negative.width<=negative.usable);assert(negative.parts.every(r=>r.left>=0&&r.right<=negative.width+1&&r.top>=0&&r.bottom<=negative.height+1),JSON.stringify(negative));report.geometry.push({engine:name,width:390,longName:negative});await page.screenshot({path:path.join(out,'chromium-classic19-two-line-name-390-light.png')});pass('CD02 classic19 longest + two-line name alternate layout',2);await browser.close();return;
 }
 if(process.argv.includes('--capture-only')) {
  await page.setViewportSize({width:390,height:843});
  for(const lane of [96,240]) {
   await page.evaluate(lane=>{const sheet=document.querySelector('.schedule-v2-week-sheet');sheet.style.gridTemplateColumns=`56px repeat(7,minmax(${lane}px,1fr))`;sheet.style.minWidth=`${56+lane*7}px`;const scroll=document.querySelector('.schedule-v2-week-scroll');scroll.style.maxHeight='740px';scroll.scrollLeft=scroll.scrollWidth;document.querySelector('[data-v2-lesson-id="critical"]').scrollIntoView({block:'center',inline:'end'});},lane);
   await page.setViewportSize({width:390,height:843});await page.evaluate(()=>{const scroll=document.querySelector('.schedule-v2-week-scroll');scroll.scrollLeft=scroll.scrollWidth;});
 await page.screenshot({path:path.join(out,`${name}-weekly-390-light-lane${lane}-scrolled.png`)});
  }
  await browser.close();return;
 }
 if(process.argv.includes('--boundary-only')) await page.evaluate(()=>{document.querySelector('.schedule-v2-week-sheet').style.setProperty('--v2-week-lane-width','96px');});
 for(const width of (process.argv.includes('--boundary-only')?[390]:[390,411,768,1366])){
  await page.setViewportSize({width,height:843});
  const rows=await page.evaluate(()=>[...document.querySelectorAll('.schedule-v2-week-lesson')].map(card=>{
   const box=card.getBoundingClientRect();return {id:card.dataset.v2LessonId,width:box.width,height:box.height,row:card.style.gridRow,scrollHeight:card.scrollHeight,parts:[...card.querySelectorAll('strong,.schedule-v2-card-state,.schedule-v2-ticket-counts,.schedule-v2-lesson-warning')].map(n=>{
    const range=document.createRange();range.selectNodeContents(n);return {text:n.textContent,rects:[...range.getClientRects()].map(r=>({x:r.x-box.x,y:r.y-box.y,w:r.width,h:r.height,inside:r.left>=box.left&&r.right<=box.right&&r.top>=box.top&&r.bottom<=box.bottom}))};})};}));
  report.geometry.push({engine:name,width,rows});
  assert(rows.length>=4);assert(rows.every(r=>Math.abs(r.height-56)<1));
  const normal=rows.find(r=>r.id==='normal');if(!process.argv.includes('--capture-only'))for(const row of rows)assert(row.parts.every(p=>p.rects.every(r=>r.inside)),JSON.stringify(row));else if(!process.argv.includes('--boundary-only'))assert(normal.parts.every(p=>p.rects.every(r=>r.inside)),JSON.stringify(normal));
  assert.equal(rows.find(r=>r.id==='group').parts.filter(p=>/5\/2\/3/.test(p.text)).length,0);
 }
 await page.setViewportSize({width:390,height:843});await page.evaluate(()=>{const scroll=document.querySelector('.schedule-v2-week-scroll');scroll.scrollLeft=scroll.scrollWidth;});
 await page.screenshot({path:path.join(out,`${name}-weekly-${process.argv.includes("--boundary-only")?"worst-boundary":"390"}.png`),fullPage:true});
 pass(name+" CD02 actual renderer/post-count normal/group/56px",4);
 await browser.close();
}
(async()=>{try{if(!process.argv.includes("--cards-only")&&!process.argv.includes('--boundary-only'))identity();await browserChecks(chromium,'chromium');if(!process.argv.includes('--classic-only'))await browserChecks(webkit,'webkit');}catch(e){report.failure=e.stack;process.exitCode=1;}finally{fs.writeFileSync(path.join(out,process.argv.includes('--classic-only')?'classic-check-results.json':process.argv.includes('--capture-only')?'capture-receipt.json':process.argv.includes('--fit-only')?'fit-check-results.json':process.argv.includes('--boundary-only')?'worst-boundary-check-results.json':'candidate-check-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({checks:report.checks,failure:report.failure,geometry:report.geometry.length},null,2));process.exit(process.exitCode||0);}})();
