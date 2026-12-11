/* Existing actual UI/parser: synthetic scoped read transport, no API/network writes. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');let pw;try{pw=require('playwright');}catch{pw=require(path.join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));}
const fp='63350140ffe50d07136f3e5a27f66a20266c84ebf02987f536949c9a400ebcba';
const output=process.env.TENNISNOTE_R4_EXCEL_OUTPUT||path.join(require('node:os').tmpdir(),'tn-r4-excel-'+process.pid);fs.mkdirSync(output,{recursive:true});
(async()=>{
 const report=[];
 for(const [engine,type] of [['chromium',pw.chromium],['webkit',pw.webkit]]){
  const browser=await type.launch({headless:true});
  for(const development of [true,false]){
   const origin='https://tennisnote-admin'+(development?'-dev':'')+'.pages.dev';
   const page=await browser.newPage({viewport:{width:390,height:843}});const errors=[];let external=0;
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',async route=>{
    const url=new URL(route.request().url());if(url.origin!==origin){external++;return route.abort();}
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><button id="open">엑셀 등록</button></body></html>'});
    const rel=url.pathname==='/admin.css'?'app/admin/styles.css':'app/shared/'+url.pathname.slice(1);const file=path.resolve(root,rel);
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});
    return route.fulfill({contentType:url.pathname.endsWith('.css')?'text/css':'text/javascript',body:fs.readFileSync(file)});
   });
   await page.goto(origin+'/');
   await page.evaluate(({development,fp,origin})=>{
    window.TENNISNOTE_CONFIG={environment:development?'development':'production',projectFingerprint:fp,supabaseUrl:'https://udjmiezroipctytmztwz.supabase.co'};
    window.TENNIS_NOTE_R4_ENVIRONMENT={schema:'r4-preserved/1',enabled:development,environment:'development',projectFingerprint:fp,allowedOrigins:[origin]};
   },{development,fp,origin});
   for(const file of ['tennisnote-dev-preservation.js','vendor/xlsx.full.min.js','tennisnote-single-sheet-import.js','tennisnote-single-sheet-preview-ui.js'])await page.addScriptTag({url:origin+'/'+file});
   await page.addStyleTag({url:origin+'/admin.css'});await page.addStyleTag({url:origin+'/tennisnote-ui-foundation.css'});
   await page.evaluate(()=>{
    const s=window.__excel={downloads:0,productReads:0,coachReads:0,ready:true,hold:false,release:null,bytes:null};
    const products=[{id:'P1',branch_id:'B',name:'합성 개인',is_active:true,product_kind:'regular',group_size:1},{id:'P2',branch_id:'B',name:'합성 그룹',is_active:true,product_kind:'regular',group_size:2}];
    const original=URL.createObjectURL;URL.createObjectURL=blob=>{s.downloads++;blob.arrayBuffer().then(x=>{s.bytes=new Uint8Array(x);});return original(blob);};
    TennisNoteExcelPreviewUI.bind({button:document.getElementById('open'),canOpen:()=>true,getPreviewTransport:async()=>({enabled:true,isReady:()=>s.ready,
      templateProducts:async()=>{s.productReads++;if(s.hold)await new Promise(resolve=>{s.release=resolve;});return {complete:true,branchId:'B',products};},
      templateCoaches:async()=>{s.coachReads++;return {complete:true,branchId:'B',coaches:[{id:'C',branch_id:'B',display_name:'합성 코치',status:'approved',employment_status:'active',archived_at:null,deleted_at:null}]};}})});
   });
   await page.locator('#open').click();const button=page.locator('[data-excel-template]');await button.click();
   await page.waitForFunction(()=>__excel.bytes&&document.querySelector('[data-excel-status]').textContent.includes('다운로드 완료'));
   const result=await page.evaluate(()=>{const w=XLSX.read(__excel.bytes,{type:'array'});return {downloads:__excel.downloads,productReads:__excel.productReads,coachReads:__excel.coachReads,names:w.Workbook.Names.map(x=>x.Name),formula:!!w.Sheets['회원등록'].N2?.f};});
   assert.equal(result.downloads,1);assert.equal(result.productReads,1);assert.equal(result.coachReads,development?1:0);assert.equal(result.names.length,development?4:1);assert.equal(result.formula,development);
   await page.evaluate(()=>{__excel.hold=true;});await button.click();await page.waitForFunction(()=>!!__excel.release);
   await page.evaluate(()=>{__excel.ready=false;__excel.release();});await page.waitForFunction(()=>!document.querySelector('[data-excel-template]').disabled);
   assert.equal(await page.evaluate(()=>__excel.downloads),1);assert.equal(external,0);assert.deepEqual(errors,[]);
   report.push({engine,development,status:'PASS',...result,staleDownloadBlocked:true,realRPC:0});
   await page.screenshot({path:path.join(output,`${engine}-${development?'dev':'production'}-download-390.png`)});await page.close();
  }
  await browser.close();
 }
 fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({cases:report.length,output}));
})().catch(e=>{console.error(e);process.exit(1);});
