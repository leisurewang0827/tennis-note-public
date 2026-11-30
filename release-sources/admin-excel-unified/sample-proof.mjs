import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {digest,hashDirectory,verify} from './compose.mjs';
export const oldHead='b92105aad64d7b020948ebcbcbe3b52f52d8a507',oldRun='46357588876',oldDev='2f617659-ab86-4456-a20e-0c521e44c1da';
export const devBefore='2bf440fa944cbb1b2007d6773d94569d834072c10735988a9472307a5e6b491c',devAfter='3164682e7ba2ccb9942b1dea2537b6aa5ce1e5bf21b7c4304b692baf68b3520e';
export const prodAfter='30c6d056c7ba61f48788e9bd1cec0958a370006bb9d2f6778aefe3f4a15488cd',bundle='97cfdb2045978505f8a0f21260fdadfb9a0cb8bbd1c98f3f2a6d7af70a3afb09';
export const sqlHash='72749ba545a1365685c9112098833a54402b914b59575114654434572a44275b',origin='https://tennisnote-admin-dev.pages.dev';
export const added=Object.freeze({"qa-sample-excel.html":"e6865cb954c9334763c9f5cc3f82c2a70a83cdb287f38a92c6696ca0de67e54b","qa-sample-excel.js":"ae772b6436663a053f05edf104973599e5e2179e2b28a7a164a3d0c903a6dd2c"});
const hex=/^[a-f0-9]{64}$/, uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const prodPaths=['index.html',...['import','preview-ui','transport','worker'].map(x=>'shared/tennisnote-single-sheet-'+x+'.js')].sort();
const sorted=o=>Object.fromEntries(Object.entries(o).sort(([a],[b])=>a<b?-1:a>b?1:0));
export const receiptHash=o=>digest(JSON.stringify(sorted(o)));
export function candidate(lock,lane,baseline,out){
  const r=verify(lock,lane,baseline,out);
  if(lane==='prod'){
    assert.deepEqual(Object.keys(r.after).filter(k=>r.before[k]!==r.after[k]).sort(),prodPaths);
    assert.equal(receiptHash(r.after),prodAfter);assert.equal(r.files,184);
    for(const k of Object.keys(added))assert(!Object.hasOwn(r.after,k));
    return r;
  }
  assert.equal(lane,'dev');assert.equal(r.files,173);assert.equal(receiptHash(r.after),devBefore);
  for(const [name,hash] of Object.entries(added)){
    assert(!Object.hasOwn(r.after,name));const bytes=readFileSync(new URL(name,import.meta.url));assert.equal(digest(bytes),hash);
    if(out)writeFileSync(join(out,name),bytes,{flag:'wx'});
  }
  const after={...r.after,...added};assert.equal(receiptHash(after),devAfter);
  const before={...r.after,...added,...{"qa-sample-excel.html":"a3bf562d5950c9a359b6d27065c5615e2a2d22cc153bf688cf9e76138eb725c8","qa-sample-excel.js":"e247facef44f648842ecc3937d08b8d02cf9f7239c0200d6df476b0f0b159b55"}};
  assert.equal(receiptHash(before),'00f1cd8cf1dc4916f0345046fa426bb6ab7c52e9a629d39fc2930ac1ec22afe0');
  assert.deepEqual(Object.keys(after).filter(k=>before[k]!==after[k]),['qa-sample-excel.html','qa-sample-excel.js']);
  if(out)assert.deepEqual(hashDirectory(out),after);
  return {lane,files:175,changed:2,preserved:173,tree:devAfter,before,after};
}
export function oldStopped(run,jobs){
  assert.equal(String(run.id),oldRun);assert.equal(run.head_sha,oldHead);assert.equal(run.run_attempt,1);
  assert.equal(run.status,'completed');assert.equal(run.conclusion,'cancelled');
  assert.deepEqual(jobs.map(j=>j.name).sort(),['dev','prod']);
  const d=jobs.find(j=>j.name==='dev'),p=jobs.find(j=>j.name==='prod');assert.equal(d.conclusion,'success');
  assert.equal(p.status,'completed');assert(['cancelled','skipped'].includes(p.conclusion));
  assert(Array.isArray(p.steps)&&p.steps.every(s=>s.conclusion==='skipped'&&!s.started_at),'old production job may have run');
}
export const approvalForm=/^EXCEL-SAMPLE-RETAINED-PROD ([0-9a-f]{40}) RECEIPT ([1-9][0-9]{0,15}) ([0-9a-f]{64}) CLOSED ([0-9a-f]{64}) PROD-DOWNLOAD-ONLY$/;
export function authorize(ctx,review,message,now=Date.now()){
  assert.equal(review?.state,'approved');assert.equal(review.user?.id,294703475);assert.deepEqual(review.environments.map(e=>e.id),[26219323796]);
  const m=approvalForm.exec(review.comment||'');assert(m);assert.equal(m[1],ctx.sha);assert.equal(String(message.id),m[2]);assert.equal(digest(message.body),m[3]);
  assert.equal(message.user?.id,294703475);assert.equal(message.commit_id,ctx.sha);assert.equal(message.created_at,message.updated_at);
  assert.match(ctx.sha,/^[a-f0-9]{40}$/);assert.notEqual(ctx.sha,oldHead);assert.match(ctx.run,/^[1-9]\d*$/);assert.notEqual(ctx.run,oldRun);
  assert.match(ctx.devId,uuid);assert.notEqual(ctx.devId,oldDev);
  const stamp=Date.parse(message.created_at), start=Date.parse(ctx.devFinished);assert(Number.isFinite(start)&&Number.isFinite(stamp)&&stamp<=now&&now-stamp<86400000);
  const {ui,db,prior,copy,...top}=JSON.parse(message.body);assert.deepEqual(top,{type:'sample-excel-hosted-retained-v4',source:ctx.sha,run:ctx.run,devDeployment:ctx.devId,devTree:devAfter,prodTree:prodAfter,bundle});
  assert.equal(receiptHash(prior),'7b4cb8f72b5718b78a6671a8d65f6f9eb4ff34ff73eff8923075737aa497dd37');assert.equal(receiptHash(copy),'13ac21f9b77241f4e757e55bd10971b5ae3921d6ade9c09e7bc3be1063793599');
  assert.equal(prior.outcome,'REVOKED');assert.equal(prior.consumed,null);assert.equal(copy.originalHash,'282e51d6924ae4d98a46bdc98f712e0459e5c2bd63ab3f6067c60310f1cbbc41');
  assert.equal(copy.valuesHash,ui.valuesHash);assert.equal(copy.unitHash,db.unitHash);assert.equal(copy.scopeHash,db.scopeHash);
  assert.equal(db.unitHash,prior.unitHash);assert.equal(db.scopeHash,prior.scopeHash);assert.equal(ui.downloadHash,copy.originalHash);
  assert.equal(prior.downloaded<=prior.closed&&prior.closed<=prior.observed&&prior.observed<=db.issued,true);
  assert.equal(db.downloaded,null);assert.equal(db.selectedHash,copy.valuesHash);assert.equal(db.priorReceiptHash,receiptHash(prior));assert.equal(db.copyReceiptHash,receiptHash(copy));
  assert.equal(receiptHash(db),m[4]);const {unitHash,scopeHash,issued,expires,downloaded,selectedHash:checkedFile,priorReceiptHash,copyReceiptHash,consumed,closed,observed,...df}=db;
  for(const h of [unitHash,scopeHash])assert.match(h,hex);
  for(const t of [issued,expires,consumed,closed,observed])assert(Number.isSafeInteger(t));
  assert(start<=issued&&issued<=consumed&&consumed<=closed&&closed<expires&&expires-issued<=900000);
  // GitHub comments have whole-second precision.
  assert(closed<=observed && observed<=now && observed<stamp+1000);
  assert.deepEqual(df,{version:4,previousUnchanged:true,bundle,sqlHash,commonWorkOff:true,revisionUnchanged:true,callRightsRemoved:true,commonScopeAbsent:true,open:false,rows:1,sessionBound:true,outcome:'READY'});
  const {downloadHash,valuesHash,selectedHash,publicObservationHash,catalogHash,skuHash,productTotal,visibleAt,...uf}=ui;
  const hashes=[downloadHash,valuesHash,publicObservationHash,catalogHash,skuHash,unitHash,scopeHash];
  hashes.forEach(h=>{assert.match(h,hex);assert.notEqual(h,'69eccca8be849c434f7a250edc160cfbc0524cf8a4c7b9cc844d4233d9351356');});assert.equal(new Set(hashes).size,hashes.length);
  assert.equal(selectedHash,valuesHash);assert.equal(productTotal,8,'Sample product drift requires new preparation');
  assert(Number.isSafeInteger(visibleAt)&&visibleAt>=consumed&&visibleAt<=observed);
  assert.deepEqual(uf,{origin,path:'/qa-sample-excel',bundle,scopeHash,unitHash,adminAndBranchMatched:true,exclusive:true,otherActive:0,eligibleSkuMatches:1,
    approvedCoach:true,allSlotsAvailable:true,inputTotal:[productTotal,productTotal],inputUsed:[0,0],copyFromPriorOfficialDownload:true,directGoogleValuesExport:false,googleSourceFilePreserved:true,reopenedCodesMatch:true,timeEntryReopened:true,
    server:'READY',newMembers:2,sharedTickets:1,held:0,plannedLessons:productTotal,selectedOnce:true,applyCalls:0,reverseCalls:0,memberWrites:0,ticketWrites:0,lessonWrites:0,financialWrites:0,
    closeAcknowledged:true,independentReadback:true});
}
