'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),cp=require('node:child_process');
let pw;try{pw=require('playwright')}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e;pw=require(path.join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));}
const pub=path.resolve(__dirname,'..'),root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'announced-finalize-')),base='https://tennisnote-admin-dev.pages.dev';
const report={schema:'g4-announced-admin-focused/1',actualHTTP:0,realRPC:0,oldTestsRerun:0,geometry:[],cases:[]};
const layoutOnly=false;
function blob(p){const target=path.resolve(pub,p);assert(target.startsWith(pub+path.sep));return fs.readFileSync(target);}
const after=blob('app/admin/schedule-v2-admin.js').toString();
const tail='  initializeEvents();\n  installScheduleRevisionWatcher();\n  setEngine(preferredScheduleEngine());';
const expose='  window.__g4={state,renderOutcomeEditor,collectOutcomeResults,processLessonOutcome};\n  document.querySelector("#scheduleV2FinalizeOutcomeButton").addEventListener("click",()=>processLessonOutcome());';
function instrument(s){s=s.replaceAll('\r\n','\n');assert.equal(s.split(tail).length,2);return s.replace(tail,expose);}
const html=blob('app/admin/index.html').toString().replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const announced=n=>({userId:id(n),ticketId:id(n+10),name:'합성회원 '+n,recordStatus:'draft',sameDayAbsence:{id:id(n+20),status:'announced',deductedSessions:0}});
async function setup(page,body){
 await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==base)return route.abort();
  if(u.pathname==='/app/admin/index.html')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
  try{const p=u.pathname.replace(/^\//,'');const resource=blob(p);return route.fulfill({contentType:p.endsWith('.css')?'text/css':p.endsWith('.js')?'text/javascript':'application/octet-stream',body:resource});}catch{return route.fulfill({status:404,body:''});}
 });
 await page.goto(base+'/app/admin/index.html');await page.addScriptTag({content:blob('app/shared/tennisnote-escape-html.js').toString()});await page.addScriptTag({content:instrument(body)});
 await page.evaluate(()=>{
  document.getElementById('brandSplash')?.remove();document.body.classList.add('schedule-v2-editor-open');
  document.getElementById('adminAppShell').hidden=false; // Mock replaces held auth bootstrap only.
  const editor=document.getElementById('scheduleV2Editor');editor.hidden=false;
  document.getElementById('scheduleView').classList.add('is-active');
  editor.querySelector('.schedule-v2-editor-sheet').dataset.editorMode='outcome';
  document.getElementById('scheduleV2OutcomePanel').open=true;
  window.__writes=[];window.TennisNoteAdminScheduleV2Bridge={rpc:async(name,args)=>{__writes.push({name,args});throw Error('MOCK_STOP_AFTER_DISPATCH');}};
 });
}
async function render(page,participants,status='scheduled'){
 return page.evaluate(({participants,status})=>{
  __g4.state.editingLesson={id:'00000000-0000-4000-8000-000000000099',status,participants,scheduleKind:'regular',durationMinutes:20};
  __g4.state.payload={lessons:[__g4.state.editingLesson],members:[],coaches:[]};__g4.state.serverReady=true;__g4.renderOutcomeEditor();
  return {actionsHidden:document.getElementById('scheduleV2OutcomeActions').hidden,collect:__g4.collectOutcomeResults(true),draft:__g4.collectOutcomeResults(false),rows:document.querySelectorAll('[data-v2-outcome-user]').length};
 },{participants,status});
}
(async()=>{
 const browser=await pw.chromium.launch({headless:true});try{
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});page.on('dialog',d=>d.accept());await setup(page,after);
  if(!layoutOnly)for(const [name,participants,status,visible] of [
   ['personal-announced',[announced(1)],'scheduled',true],['group-all-announced',[announced(1),announced(2)],'scheduled',true],
   ['pending',[{...announced(1),sameDayAbsence:{status:'pending_approval'}}],'scheduled',false],
   ['empty',[],'scheduled',false],['already-cancelled',[announced(1)],'cancelled',false]]){
   const r=await render(page,participants,status);assert.equal(!r.actionsHidden,visible,name);
   if(visible){assert.equal(r.collect.error,'');assert.deepEqual(r.collect.results,[]);assert(r.draft.error);assert.equal(r.rows,0);}
   report.cases.push({name,...r});
  }
  await render(page,[announced(1)]);
  fs.mkdirSync(path.join(root,'checks'),{recursive:true});
  for(const width of [390,768,1366])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:844});await page.emulateMedia({colorScheme:theme});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
   const button=page.locator('#scheduleV2FinalizeOutcomeButton');
   if(!await button.isVisible()){
    report.harnessHiddenParents=await button.evaluate(b=>{const a=[];for(let e=b;e;e=e.parentElement){const s=getComputedStyle(e);if(s.display==='none'||s.visibility==='hidden'||e.hidden)a.push({id:e.id,tag:e.tagName,class:e.className,hidden:e.hidden,display:s.display,visibility:s.visibility});}return a;});throw Error('HARNESS_SHELL_PARENT_HIDDEN');
   }
   await button.scrollIntoViewIfNeeded();assert(await button.isVisible());
   const g=await button.evaluate(b=>{const r=b.getBoundingClientRect();return {width:r.width,height:r.height,left:r.left,right:r.right,client:document.documentElement.clientWidth,hit:b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};});
   report.lastGeometry={width,theme,...g};assert(g.hit&&g.height>=44&&g.left>=0&&g.right<=g.client);report.geometry.push({width,theme,...g});
   await page.screenshot({path:path.join(root,'checks',`announced-finalize-${width}-${theme}.png`)});
  }
  await page.locator('#scheduleV2FinalizeOutcomeButton').click();await page.waitForFunction(()=>__writes.length===1);
  const write=await page.evaluate(()=>__writes);assert.equal(write[0].name,'tn_schedule_v2_process_lesson');assert.equal(write[0].args.target_finalize,true);assert.deepEqual(write[0].args.target_participant_results,[]);
  report.actualNormalButtonDispatch={count:1,name:write[0].name,finalize:true,emptyResults:true,serverOutcome:'NOT RUN / transport stub stops after capture'};
  await page.close();report.status='LOCAL FOCUSED PASS';
 }catch(e){report.status='FAIL';report.error=String(e.message);process.exitCode=1}
 finally{await browser.close();fs.mkdirSync(path.join(root,'checks'),{recursive:true});fs.writeFileSync(path.join(root,'checks','product-focused.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,error:report.error,cases:report.cases.length,geometry:report.geometry.length,actualHTTP:0}));}
})();
