// Reuse independent actual-parent-card fixture, reduced execution to changed dark/light card.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
let pw;try{pw=require('playwright');}catch{pw=require(path.join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));}
const source=p=>fs.readFileSync(path.join(root,p),'utf8');
const O=process.env.TENNISNOTE_R4_BOOKING_OUTPUT||path.join(require('node:os').tmpdir(),'tn-booking-theme-'+process.pid);fs.mkdirSync(O,{recursive:true});
const FP='63350140ffe50d07136f3e5a27f66a20266c84ebf02987f536949c9a400ebcba',origin='https://tennisnote-app-dev.pages.dev';
const mime=p=>p.endsWith('.css')?'text/css':p.endsWith('.html')?'text/html; charset=utf-8':p.endsWith('.js')?'text/javascript':'application/octet-stream';
let theme='dark';
async function panels(mode="panels"){
  const browser=await pw.chromium.launch({headless:true}),results=[];
  try{for(const site of (mode.startsWith('coach-')?['coach']:mode==='admin-contrast'?['admin']:['coach','admin'])){
    const base=site==='admin'?'https://tennisnote-admin-dev.pages.dev':origin,entry=site==='admin'?'app/admin/index.html':'app/tennis-note-coach-app/index.html',page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!==base)return route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'});
      try{let s=source(u.pathname.slice(1));if(u.pathname.endsWith('.html'))s=s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');return route.fulfill({contentType:mime(u.pathname),body:s});}catch{return route.fulfill({status:404,body:''});}});
    await page.goto(base+'/'+entry,{waitUntil:'load'});
    await page.evaluate(({FP,base})=>{window.TENNISNOTE_CONFIG={environment:'development',projectFingerprint:FP,supabaseUrl:'https://udjmiezroipctytmztwz.supabase.co'};window.TENNIS_NOTE_R4_ENVIRONMENT={schema:'r4-preserved/1',enabled:true,environment:'development',projectFingerprint:FP,allowedOrigins:[base]};window.$=s=>document.querySelector(s);window.escapeHtml=s=>String(s).replaceAll('<','&lt;');window.renderAll=()=>{};}, {FP,base});
    await page.addScriptTag({content:source('app/shared/tennisnote-dev-preservation.js')});
    let selector;
    if(site==='coach'){
      await page.evaluate(()=>{
        const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-'+String(n).padStart(12,'0');window.__lesson={id:'SYNTH_LOCAL',serverLessonId:id(4),coachRoleId:id(3),serverStatus:'scheduled',serverRevision:7,lessonDate:'2030-01-07',time:'09:00',v2Participants:[{userId:id(5),ticketId:id(6)},{userId:id(8),ticketId:id(9)}]};
        window.state={liveProfileId:id(1),coach:{branchId:id(2)},editingLessonId:__lesson.id};window.currentCoachRoleId=()=>id(3);window.renderLessonEditModal=()=>{};
        window.TennisNoteDataClient={sessionSubject:()=> 'SYNTH_AUTH',rpc:async name=>name==='tn_dev_normal_coach_work'?{eligible:true,assigned:true,observed:true,operation:id(7),self:{actorId:id(1),branchId:id(2),coachRoleId:id(3)}}:{status:'assigned',lessonId:id(4),actorId:id(1),branchId:id(2),coachRoleId:id(3),kind:'group',participants:__lesson.v2Participants,revision:7,fromDay:'2030-01-07',fromTime:'09:00',toDay:'2030-01-08',toTime:'09:20',operationKey:id(7),expiresAt:new Date(Date.now()+600000).toISOString()}};
      });
      await page.addScriptTag({content:source('app/tennis-note-coach-app/data/normal-workflows.js')+'\nwindow.__move=normalCoachAssignedMove;'});
      if(mode.startsWith('coach-')){
        await page.evaluate(()=>{Object.assign(__lesson,{selectedSecondaryAction:'schedule',detailTab:'processing',member:'합성 그룹 수업',day:'월'});Object.assign(window,{ensureCoachLessonRecord:()=>__lesson,canProcessLesson:()=>false,lessonOutcomeWindowOpen:()=>false,canRescheduleLesson:()=>true,lessonChartFinalized:()=>false,coachLessonCardState:()=>({id:'scheduled',label:'예정'}),completionParticipantsForLesson:()=>[],coachScheduleEditDate:()=>__lesson.lessonDate,loadCoachSchedulePolicy:()=>({openStart:'09:00',openEnd:'20:00'}),minutesFromTime:t=>Number(t.slice(0,2))*60+Number(t.slice(3)),lessonDuration:()=>20,makeCoachTimeRange:()=>['09:00'],localDateKey:()=> '2030-01-01',lessonGroupDeductionSummary:()=>'',lessonPermissionText:()=> '합성 보기 범위',updateLessonCompletionUi:()=>{}});});
        await page.addScriptTag({content:fn('app/tennis-note-coach-app/views/schedule.js','renderScheduleEditPanel')+'\n'+fn('app/tennis-note-coach-app/views/schedule.js','renderLessonEditModal')});
        await page.evaluate(async()=>{await __move.open(__lesson);renderLessonEditModal();document.getElementById('lessonEditModal').hidden=false;document.getElementById('brandSplash')?.remove();});
      }else await page.evaluate(async()=>{await __move.open(__lesson);document.getElementById('lessonEditModalContent').innerHTML=__move.panel(__lesson);document.getElementById('lessonEditModal').hidden=false;document.getElementById('brandSplash')?.remove();});
      selector='#lessonEditModalContent [data-save-schedule-edit]';
    }else{
      await page.evaluate(()=>{
        const BFP='a3411af2d9fd111fe98a592a8a4624a2e16fcb643a53d3a5a466c77534918a9d';Object.defineProperty(window,'crypto',{value:{subtle:{digest:async()=>new Uint8Array(BFP.match(/../g).map(x=>parseInt(x,16))).buffer}}});
        window.operationsRole=()=> 'admin';window.TennisNoteDataClient={sessionSubject:()=> 'SYNTH_AUTH'};
        window.memberManagementModalState={action:'profile',memberId:'SYNTH_MEMBER',purchaseBookingActor:'SYNTH_AUTH',purchaseBookingBranches:new Set(['SYNTH_BRANCH']),purchaseBookingStatus:new Map([['SYNTH_TICKET',{complete:false,plannedUnits:3,label:'예약 3건 · 2회 미배정'}]])};
        window.memberManagementTickets=()=>[{serverTicketId:'SYNTH_TICKET',productKind:'group',status:'active',branchId:'SYNTH_BRANCH',remaining:5,purchased:'2030-01-01',expires:'2099-12-31'}];window.adminLocalDateKey=()=> '2030-01-01';window.loadAdminMemberDetail=async()=>true;window.getTicketDisplayProduct=()=> '합성 정규 그룹5회권';window.memberDetailDateLabel=x=>x;
        document.getElementById('memberManagementModalContent').innerHTML='<div data-purchase-booking-card role="status" hidden></div>';document.getElementById('memberManagementModal').hidden=false;document.getElementById('adminBrandSplash')?.remove();
      });
      await page.addScriptTag({content:source('app/admin/data/purchase-booking.js')});
      await page.evaluate(()=>refreshMemberPurchaseBookingCard({id:'SYNTH_MEMBER'},document.getElementById('memberManagementModalContent')));
      selector='[data-purchase-booking-card]';
    }
    if(mode==='coach-input'){
      await page.locator('#exactTimeReason').scrollIntoViewIfNeeded();
      const d=await page.locator('#exactTimeReason').evaluate(e=>{const r=e.getBoundingClientRect(),l=e.closest('label').getBoundingClientRect();return {width:innerWidth,theme:document.documentElement.dataset.theme||'light',font:parseFloat(getComputedStyle(e).fontSize),height:r.height,widthPx:r.width,labelHeight:l.height,hit:e===document.elementFromPoint(r.x+r.width/2,r.y+r.height/2),scale:visualViewport.scale,actualRendererParent:!!e.closest('.schedule-edit-panel')};});
      await page.locator('#exactTimeReason').evaluate(e=>{const r=e.closest('label').getBoundingClientRect();window.__labelPoint={x:r.x+20,y:r.y+5};});const point=await page.evaluate(()=>__labelPoint);await page.mouse.click(point.x,point.y);d.labelActivatesInput=await page.locator('#exactTimeReason').evaluate(e=>document.activeElement===e);
      d.touchInterpretation='Input box 40px, enclosing 61px implicit label is a proven input focus target; effective touch area meets44. Mobile font16; desktop font12 does not establish iPhone autozoom.';
      fs.writeFileSync(path.join(O,'INTEGRATED-03-COACH-INPUT-OBSERVATION.json'),JSON.stringify(d,null,2));await page.screenshot({path:path.join(O,'integrated03-coach-input-390-light.png')});assert((d.height>=44||(d.labelHeight>=44&&d.labelActivatesInput))&&d.font>=16,JSON.stringify(d));results.push(d);
    }else if(mode==='admin-contrast'){
      await page.emulateMedia({colorScheme:theme});await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
      const d=await page.locator(selector).evaluate(host=>{const card=host.querySelector('section'),strong=host.querySelector('strong'),span=host.querySelector('span');return {theme:document.documentElement.dataset.theme,background:getComputedStyle(card).backgroundColor,strongColor:getComputedStyle(strong).color,spanColor:getComputedStyle(span).color,cardClass:card.className,ancestorModal:!!host.closest('#memberManagementModal'),css:[...document.styleSheets].map(x=>x.href)};});
      fs.writeFileSync(path.join(O,'booking-contrast-'+theme+'.json'),JSON.stringify(d,null,2));
      const lum=s=>{const rgb=s.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;});return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};const contrast=s=>{const a=lum(s),b=lum(d.background);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);};d.strongContrast=contrast(d.strongColor);d.spanContrast=contrast(d.spanColor);fs.writeFileSync(path.join(O,'booking-contrast-'+theme+'.json'),JSON.stringify(d,null,2));await page.screenshot({path:path.join(O,'booking-contrast-390-'+theme+'.png')});assert(d.strongContrast>=4.5&&d.spanContrast>=4.5,JSON.stringify(d));
    }else{
      const grid=await geometry(page,selector,site+'-panel'+(mode==='coach-shell'?'-actual':''));const text=await page.locator(selector).textContent();assert(text.trim());assert.deepEqual(errors,[]);const input=site==='coach'?await page.locator('#exactTimeReason').evaluate(e=>({height:e.getBoundingClientRect().height,font:parseFloat(getComputedStyle(e).fontSize)})):null;results.push({site,grid,input,source:'actual candidate03 new panel renderer in actual index modal shell + unchanged CSS; bootstrap held',realRPC:0,pageErrors:errors});
    }await page.close();
  }return results;}finally{await browser.close();}
}
(async()=>{for(theme of ['dark','light'])await panels('admin-contrast');console.log(JSON.stringify({cases:2,result:'PASS',output:O,realRPC:0}));})().catch(e=>{console.error(e);process.exit(1);});
