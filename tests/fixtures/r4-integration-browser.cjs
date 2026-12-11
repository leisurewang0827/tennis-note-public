const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
let pw;try{pw=require('playwright');}catch{pw=require(path.join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));}
const out=process.env.TENNISNOTE_R4_OUTPUT||path.join(require('node:os').tmpdir(),'tn-r4-'+process.pid);fs.mkdirSync(out,{recursive:true});
const fp='63350140ffe50d07136f3e5a27f66a20266c84ebf02987f536949c9a400ebcba';
const report={scope:'Actual common shell + existing R4 modules; synthetic client; external network blocked; no storage/server/device evidence',checks:[]};
const extensionsOnly=process.argv.includes('--dev-extensions-only');
const manifestOnly=process.argv.includes('--manifest-only');
const mime=p=>p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':p.endsWith('.html')?'text/html':p.endsWith('.png')?'image/png':'application/octet-stream';
(async()=>{
 for(const [engine,browserType] of [['chromium',pw.chromium],['webkit',pw.webkit]]){
  const browser=await browserType.launch({headless:true});
  for(const site of ['admin','member']){
   if((extensionsOnly||manifestOnly)&&site!=='admin')continue;
   const goodOrigin='https://tennisnote-'+(site==='admin'?'admin':'app')+'-dev.pages.dev';
   const cases=[...['light','dark'].flatMap(theme=>[390,768,1366].map(width=>({name:'DEV-positive',theme,width,positive:true}))),
    {name:'PROD-disabled',production:true},{name:'flag-off',flagOff:true},{name:'flag-fingerprint',flagFingerprint:true},
    {name:'config-fingerprint',configFingerprint:true},{name:'config-environment',configEnvironment:true},{name:'origin-mismatch',production:true,devConfig:true}];
   for(const c of cases){
    if(extensionsOnly&&!(c.positive&&c.width===390&&c.theme==='light'))continue;
    if(manifestOnly&&!((c.positive&&c.width===390&&c.theme==='light')||c.name==='PROD-disabled'))continue;
    const origin=c.production?goodOrigin.replace('-dev',''):goodOrigin;
    const context=await browser.newContext({viewport:{width:c.width||390,height:843},colorScheme:c.theme||'light',timezoneId:'Asia/Seoul'});
    const page=await context.newPage();const errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));
    const config={environment:c.production&&!c.devConfig?'production':c.configEnvironment?'production':'development',supabaseUrl:'https://udjmiezroipctytmztwz.supabase.co',projectFingerprint:c.configFingerprint?'wrong':fp};
    const flag={schema:'r4-preserved/1',enabled:!c.flagOff&&!(!c.devConfig&&c.production),environment:'development',projectFingerprint:c.flagFingerprint?'wrong':fp,allowedOrigins:[goodOrigin]};
    await page.addInitScript(({config,flag})=>{
      window.TENNISNOTE_CONFIG=config;window.TENNIS_NOTE_R4_ENVIRONMENT=flag;window.__r4Calls={rpc:0,session:0,gate:0};
      window.TennisNoteDataClient={authStorageKey:'synthetic-r4-session',authPersistenceKey:'synthetic-r4-persistence',loadConfig:()=>config,getSession:()=>{window.__r4Calls.session++;return null;},sessionSubject:()=>null,rpc:()=>{window.__r4Calls.rpc++;return Promise.reject(Error('synthetic-no-session'));}};
      window.renderOperationsLoginGate=()=>{window.__r4Calls.gate++;};window.hasLiveMemberSession=()=>false;
    },{config,flag});
    const source=fs.readFileSync(path.join(root,site==='admin'?'app/admin/index.html':'app/tennis-note-member-app/index.html'),'utf8');
    // Source scripts are deliberately isolated; product markup/template and R4 module bodies are real.
    const html=source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace('</body>',`<script src="/shared/tennisnote-r4-preserved-entry.js?v=1.0.621" data-r4-site="${site}"></script></body>`);
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin){requests.push(url.origin);return route.abort();}
      if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
      let rel=url.pathname.slice(1);
      if(rel.startsWith('shared/')||rel.startsWith('tennis-note-member-app/'))rel='app/'+rel;
      else rel=(site==='admin'?'app/admin/':'app/tennis-note-member-app/')+rel;
      const file=path.resolve(root,rel);
      if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
      return route.fulfill({contentType:mime(file),body:fs.readFileSync(file)});
    });
    await page.goto(origin+'/',{waitUntil:'load'});
    if(c.positive)await page.waitForFunction(()=>window.TennisNoteR4PreservedEntry?.state.phase==='ready',{timeout:10000});
    else await page.waitForFunction(()=>window.TennisNoteR4PreservedEntry?.state.phase==='inactive');
    const state=await page.evaluate(()=>({phase:window.TennisNoteR4PreservedEntry.state.phase,calls:window.__r4Calls,
      mounted:!!document.getElementById('r4Onboarding')||!!document.getElementById('r4MarketBuyer'),
      template:document.getElementById('tennisnoteR4PreservedTemplate') instanceof HTMLTemplateElement,
      r4Scripts:[...document.scripts].filter(s=>/\/(?:r4-|tennisnote-r4-marketplace)/.test(new URL(s.src||location.href).pathname)).length,
      r4Styles:[...document.querySelectorAll('link[rel=stylesheet]')].filter(s=>/r4-/.test(s.href)).length,
      controls:document.querySelectorAll('#operationsLoginControls').length,
      adminManifest:document.querySelectorAll('link[rel=manifest][href*=admin-dev]').length,
      general:document.querySelectorAll('[data-r4-dev-general-roster]').length,
      independent:document.querySelectorAll('[data-r4-independent-selfserve]').length,
      loginForm:document.querySelectorAll('#operationsPasswordLoginForm').length,
      docWidth:document.documentElement.scrollWidth,viewport:innerWidth}));
    assert(state.template);assert.equal(state.calls.rpc,0);assert.equal(state.mounted,!!c.positive);
    if(c.positive){assert.equal(state.phase,'ready');assert(state.r4Scripts>0);if(site==='admin'){assert.equal(state.controls,1);assert.equal(state.loginForm,1);assert.equal(state.calls.gate,1);assert.equal(state.general,1);assert.equal(state.independent,1);assert.equal(state.adminManifest,1);}assert(state.docWidth<=state.viewport+1);}
    else{assert.equal(state.r4Scripts,0);assert.equal(state.r4Styles,0);assert.equal(state.calls.session,0);assert.equal(state.calls.gate,0);assert.equal(state.controls,0);assert.equal(state.adminManifest,0);}
    assert.deepEqual(errors,[]);
    report.checks.push({engine,site,case:c.name,width:c.width||390,theme:c.theme||'light',status:'PASS',...state,externalRequestsBlocked:requests.length});
    if(c.positive&&c.width===390&&c.theme==='light')await page.screenshot({path:path.join(out,`${engine}-${site}-entry-390-light.png`),fullPage:false});
    await context.close();
   }
  }
  await browser.close();
 }
 fs.writeFileSync(path.join(out,'r4-entry-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({checks:report.checks.length,output:out}));
})().catch(error=>{fs.writeFileSync(path.join(out,'r4-entry-failure.json'),JSON.stringify({error:String(error),checks:report.checks},null,2));console.error(error);process.exit(1);});
