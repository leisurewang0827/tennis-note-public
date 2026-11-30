// No DB/Auth client. The only state-changing external action is one admin Pages publish per lane.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync,spawnSync} from 'node:child_process';
import {digest,hashDirectory,restoreDev,route,verify} from './compose.mjs';
export const lock=JSON.parse(readFileSync(new URL('source-lock.json',import.meta.url)));
const repo='leisurewang0827/tennis-note-public',branch='codex/tennisnote-r4-ui-finish-dev-20261108';
const wf='.github/workflows/admin-excel-unified.yml',base='80c437637e487bc5adcba269ca03a517bf4ab6ab';
const privateMain='e5587e1cca1c145dbd0fe645393041c1e8f99e3c';
const localCompatibilityOnly='69eccca8be849c434f7a250edc160cfbc0524cf8a4c7b9cc844d4233d9351356';
const envId=26219323796,reviewer=294703475,idRe=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,shaRe=/^[a-f0-9]{64}$/;
const git=(...a)=>execFileSync('git',a,{encoding:'utf8',maxBuffer:2e6}).trim();
export const lanes=Object.freeze({
  dev:{site:'tennisnote-admin-dev',branch:'dev',previous:'6053d5a1-fe01-4867-a933-8f6dea4aedda',sha:'63c929ebcb61a03482042252f684734758a4b095',tree:'2bf440fa944cbb1b2007d6773d94569d834072c10735988a9472307a5e6b491c'},
  prod:{site:'tennisnote-admin',branch:'main',previous:'c9f620ec-60aa-4220-a7e0-f02d6844e507',sha:base,tree:'30c6d056c7ba61f48788e9bd1cec0958a370006bb9d2f6778aefe3f4a15488cd'}
});
assert.equal(lock.privateMain,privateMain);assert.equal(lock.publicBase,base);
assert.equal(lock.privateTree,'e9fdf57182b0e19d68994920acfbe9e55fb253ed');
for(const [key,v] of Object.entries(lanes)){assert.equal(v.tree,lock.lanes[key].candidateTree);assert.equal(v.previous,lock.lanes[key].historicalRecoveryId);}
const pause=ms=>new Promise(r=>setTimeout(r,ms));
export function deployment(d,l,id,sha){
  assert.match(id,idRe);assert.equal(d?.id,id);assert.equal(d.environment,'production');
  assert.equal(d.latest_stage?.status,'success');assert.equal(d.deployment_trigger?.metadata?.branch,l.branch);
  assert.equal(d.deployment_trigger?.metadata?.commit_hash,sha);assert.equal(d.url,'https://'+id.slice(0,8)+'.'+l.site+'.pages.dev');
}
// The protected owner references an independent, non-sensitive UI observation on this exact commit.
// A review comment by itself, a fixture receipt, or a local/alias preview is never accepted.
export function authorizeProd(ctx,approval,comment,now=Date.now()){
  assert.equal(approval?.state,'approved');assert.equal(approval.user?.id,reviewer);
  assert.deepEqual(approval.environments.map(x=>x.id),[envId]);assert.equal(comment.user?.id,reviewer);
  assert.equal(comment.commit_id,ctx.sha);assert(Number.isSafeInteger(comment.id)&&comment.id>0);
  const bound=/^EXCEL-PROD ([a-f0-9]{40}) DEV-RECEIPT ([1-9]\d{0,15}) ([a-f0-9]{64}) DEV-SCOPE ([a-f0-9]{64}) PROD-DOWNLOAD-ONLY$/.exec(approval.comment||'');
  assert(bound);assert.equal(bound[1],ctx.sha);assert.equal(bound[2],String(comment.id));assert.equal(bound[3],digest(comment.body));
  assert.equal(comment.created_at,comment.updated_at,'edited observation');
  const stamp=Date.parse(comment.created_at);assert(stamp>=Date.parse(ctx.devFinished)&&stamp<=now&&now-stamp<24*3600000);
  const proof=JSON.parse(comment.body);
  // The protected reviewer attests to the read-only catalog snapshot; no DB access from Actions.
  verifyHostedPair('dev',{sha:ctx.sha,run:ctx.run,id:ctx.devId,finished:ctx.devFinished,scope:bound[4],catalog:proof.catalog},proof,stamp);
}
// The owner compares protected UI evidence with the receipt. Hashes bind that observation;
// they cannot substitute for an observed server preview. PROD postproof is separate from authorization.
// Preview only. The separate five-session development fixture for actual saves is unchanged.
export function hostedPairEligibility(lane,scope,catalog){
  assert.equal(lane,'dev','DEV preview only');assert.match(scope,shaRe);assert(catalog && typeof catalog==='object');
  const {skuScopeFingerprint,catalogReadSha256,productTotal,scopeState,groupDeductionPolicy,...criteria}=catalog;
  assert.match(skuScopeFingerprint,shaRe);assert.match(catalogReadSha256,shaRe);
  assert(Number.isSafeInteger(productTotal)&&productTotal>=1&&productTotal<=1000);
  assert(scopeState==='absent'||scopeState==='expired-eligible');
  assert(groupDeductionPolicy===null||groupDeductionPolicy==='shared_once');
  assert.deepEqual(criteria,{origin:'https://'+lanes[lane].site+'.pages.dev',scope,dedicatedAdminAndBranch:true,branchActiveSeoul:true,
    exclusiveWindow:true,otherActiveOperations:0,selectedMatches:1,alreadyInBranch:true,active:true,
    kind:'regular',groupSize:2,exactEligibleCoach:true,standardScheduleVerified:true});
  return {skuScopeFingerprint,catalogReadSha256,productTotal,scopeState,groupDeductionPolicy};
}
export function verifyHostedPair(lane,ctx,proof,stamp){
  assert.equal(lane,'dev','DEV preview only');assert.match(ctx.sha,/^[0-9a-f]{40}$/);assert.match(ctx.run,/^[1-9]\d*$/);
  assert.match(ctx.id,idRe);assert.match(ctx.scope,shaRe);assert(Number.isFinite(stamp));
  const {openedAt,scopeExpiresAt,expiryReadAt,adminDownloadSha256,fileSha256,selectedFileSha256,observationsSha256,chainSha256,scopeBefore,scopeDuring,scopeAfter,...facts}=proof;
  assert.equal(scopeBefore,ctx.scope);assert.equal(scopeDuring,scopeBefore);assert.equal(scopeAfter,scopeBefore);
  const artifacts=[adminDownloadSha256,fileSha256,observationsSha256];
  for(const v of artifacts){assert.match(v,shaRe);assert.notEqual(v,localCompatibilityOnly);}
  assert.equal(new Set(artifacts).size,3);assert.equal(selectedFileSha256,fileSha256);
  const {skuScopeFingerprint,catalogReadSha256,productTotal,scopeState,groupDeductionPolicy}=hostedPairEligibility(lane,ctx.scope,ctx.catalog);
  const tail=[catalogReadSha256,skuScopeFingerprint,productTotal,scopeState,groupDeductionPolicy];
  assert.equal(chainSha256,digest(JSON.stringify(['hosted-pair-catalog-v3',lane,ctx.sha,ctx.run,ctx.id,ctx.scope,...artifacts,...tail])));
  const [opened,expiry,read]=[openedAt,scopeExpiresAt,expiryReadAt].map(Date.parse);
  assert(opened>=Date.parse(ctx.finished)&&expiry>opened&&expiry-opened<=900000&&read>=expiry&&read<=stamp);
  assert.deepEqual(facts,{contract:'admin-excel-hosted-pair-catalog-v3',privateMain,publicSha:ctx.sha,runId:ctx.run,
    deployment:ctx.id,origin:'https://'+lanes[lane].site+'.pages.dev',candidateTree:lanes[lane].tree,
    dedicatedActorAndBranch:true,exclusiveWindow:true,otherActiveBefore:0,activeAfterExpiry:0,downloaded:true,
    catalog:ctx.catalog,rowSkuFingerprints:[skuScopeFingerprint,skuScopeFingerprint],inputTotal:[productTotal,productTotal],inputUsed:[0,0],
    serverStatus:'READY',serverNewLessons:productTotal,catalogCoachMatched:true,copyFromFreshDownload:true,googleValuesExport:true,serverPreviewObserved:true,
    excelTimeEntryReopen:true,sourceRows:2,unitMembers:[2],newMembersPerNewPair:2,sharedTicketPerNewPair:1,
    held:0,prepareCount:1,workOperationRows:1,scopeRowsTouched:1,prepareAuditRows:1,existingScopeReplaced:false,applyCalls:0,memberWrites:0,ticketWrites:0,lessonWrites:0,financialWrites:0});
}
export function guards(ctx){
  assert.equal(ctx.repo,repo);assert.equal(ctx.ref,'refs/heads/'+branch);assert.equal(ctx.event,'push');
  assert.equal(ctx.workflow,repo+'/'+wf+'@refs/heads/'+branch);assert.equal(ctx.workflowSha,ctx.sha);
  assert.match(ctx.sha,/^[a-f0-9]{40}$/);assert.notEqual(ctx.sha,base);assert.match(ctx.run,/^[1-9]\d*$/);
  assert.equal(ctx.attempt,'1');assert.equal(ctx.before,base);assert.equal(ctx.after,ctx.sha);
  assert.deepEqual(ctx.parents,[ctx.sha,base]);const root='release-sources/admin-excel-unified/';
  assert.deepEqual(ctx.diff.slice().sort(),[wf,...['compose.mjs','operation.mjs','source-lock.json'].map(k=>root+k)].map(k=>'A\t'+k).sort());
}
// Offline handoff validation after a real download from the official administrator UI.
// The publisher cannot substitute a local template, asset hashes or deployment success for that download.
export function verifyProdDownload(ctx,readback,xlsx,structure){
  assert.match(ctx.sha,/^[a-f0-9]{40}$/);assert.match(ctx.deployment,idRe);assert.notEqual(ctx.deployment,lanes.prod.previous);
  assert(Buffer.isBuffer(xlsx)&&xlsx.length>4&&xlsx.readUInt32LE(0)===0x04034b50);
  // Use the independent read-only inspection of the same downloaded bytes, not a flag or a ZIP header alone.
  assert.deepEqual(structure,{status:'PASS',kind:'authoring',fileSha256:digest(xlsx),bytes:xlsx.length,
    sheets:2,textTimeCells:1500,nFormulas:500,otherFormulas:0,inputRows:0,definedLists:4,validations:4,errors:[],readOnly:true,dbWrites:0});
  const five=Object.fromEntries(Object.entries(lock.lanes.prod.assets).map(([p,x])=>[p,x.after]));
  assert.equal(Object.keys(five).length,5);
  assert.deepEqual(readback,{origin:'https://tennisnote-admin.pages.dev',deployment:ctx.deployment,publicSha:ctx.sha,
    assets:five,downloadedFromOfficialUi:true,xlsxStructureVerified:true,fileSha256:digest(xlsx),
    uploadSelections:0,previewPreparations:0,scopeWrites:0,prepareAudits:0,businessWrites:0});
}
export async function promote(lane,ctx,io){
  assert(Object.hasOwn(lanes,lane));const l=lanes[lane];guards(ctx);
  const gate=async()=>{
    await io.ref();if(lane==='prod')await io.devEvidence();
    const {project,recovery,busy,candidateCount}=await io.state();assert.equal(project.name,l.site);assert.equal(project.production_branch,l.branch);
    deployment(project.canonical_deployment,l,l.previous,l.sha);deployment(recovery,l,l.previous,l.sha);assert.equal(busy,false);assert.equal(candidateCount,0);
  };
  await gate();await io.served(l.previous,'before');await io.outputIntegrity();await gate();
  // An ambiguous response is reconciled only by GET; never invoke submit a second time.
  let submitFailed=false;try{await io.submit();}catch{submitFailed=true;}
  const current=await io.reconcile();assert(current,'unknown submission outcome; no retry');
  assert.notEqual(current.id,l.previous);deployment(current,l,current.id,ctx.sha);
  await io.served(current.id,'after');const final=await io.current();deployment(final,l,current.id,ctx.sha);
  await io.uniqueResult(current.id);
  return {deployment:current.id,previous:l.previous,tree:l.tree,submitFailed,source:ctx.sha};
}
const read=async(url,token,json=true)=>{
  const headers=token?{Authorization:'Bearer '+token,Accept:'application/json'}:{};
  const r=await fetch(url,{headers,credentials:'omit',redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(20000)});
  if(!json)return r;assert.equal(r.status,200,'read-only API response '+r.status);return r.json();
};
const fixed=(l,id)=>'https://'+id.slice(0,8)+'.'+l.site+'.pages.dev';
async function bulk(paths,fn){let i=0;await Promise.all(Array.from({length:4},async()=>{while(i<paths.length)await fn(paths[i++]);}));}
async function prepareCli(lane,env,siteDir){
  const isDev=lane==='dev',l=lanes[lane],p=resolve('scripts/r4_internal_registration_'+(isDev?'dev':'prod_promotion')+'.mjs');
  assert.equal(digest(readFileSync(p)),isDev?'6a01f04e7fdb73d917943d0c98b0560dd13d7bbf49ffd947cf14c7e5135e3677':'e74e98d70cbfdc33d0d6031589365094d2f8a932d01ac40dfb642a40df7361b4');
    const helper=await import(pathToFileURL(p));const dir=join(env.RUNNER_TEMP,'excel-tool/node_modules/wrangler');
    assert.equal(JSON.parse(readFileSync(join(dir,'package.json'))).version,'3.90.0');
    const original=readFileSync(join(dir,'wrangler-dist/cli.js'));assert.equal(digest(original),'ee0efb7ee6b32ddcd8cfba64be8b42d536ac69f27395920a69e3abbad11ed87e');
    const guarded=(isDev?helper.patchWrangler:helper.patchProductionWrangler)(original);
    const cli=join(dir,'wrangler-dist/excel-one.cjs');writeFileSync(cli,guarded,{flag:'wx'});
    // Use only the existing lane-specific guarded client; isolated cwd, fixed branch/site, no inherited endpoint overrides.
    return ()=>{const res=spawnSync(process.execPath,[cli,'pages','deploy',siteDir,'--project-name='+l.site,'--branch='+l.branch,'--commit-hash='+env.GITHUB_SHA,'--commit-dirty=false'],
      {cwd:env.RUNNER_TEMP,shell:false,timeout:130000,stdio:'ignore',env:{PATH:env.PATH,HOME:env.HOME,TMPDIR:env.TMPDIR||env.RUNNER_TEMP,
        CLOUDFLARE_ACCOUNT_ID:env.CLOUDFLARE_ACCOUNT_ID,CLOUDFLARE_API_TOKEN:env.CLOUDFLARE_API_TOKEN}});
    assert(!res.error&&res.status===0,'submission response unknown');};
}
async function main(){
 const env=process.env,[mode,lane]=process.argv.slice(2);assert.equal(process.argv.length,4);
 assert(['assemble','publish'].includes(mode));assert(Object.hasOwn(lanes,lane));const l=lanes[lane];
 const event=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH));
 const ctx={repo:env.GITHUB_REPOSITORY,ref:env.GITHUB_REF,event:env.GITHUB_EVENT_NAME,workflow:env.GITHUB_WORKFLOW_REF,
   workflowSha:env.GITHUB_WORKFLOW_SHA,sha:env.GITHUB_SHA,run:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,
   before:event.before,after:event.after,parents:git('rev-list','--parents','-n','1','HEAD').split(' '),
   diff:git('diff-tree','-r','--no-commit-id','--name-status',base,'HEAD').split('\n')};
 guards(ctx);assert.equal(env.GITHUB_ACTIONS,'true');assert(env.GH_TOKEN);
 if(lane==='prod')assert.equal(env.PROD_UI_MODE,'download-only');
 const gh=s=>read('https://api.github.com/repos/'+repo+s,env.GH_TOKEN);
 const ref=async()=>assert.equal((await gh('/git/ref/heads/'+branch)).object.sha,ctx.sha);
 await ref();const tmp=env.RUNNER_TEMP,baseDir=join(tmp,'excel-baseline'),out=join(tmp,'excel-site'),report=join(tmp,'excel-manifest.json');
 if(mode==='assemble'){
   if(lane==='dev')await restoreDev(lock,baseDir,async(k,v,path)=>{
     if(v.publicGitBlob){assert.match(v.publicGitBlob,/^[a-f0-9]{40}$/);const b=await gh('/git/blobs/'+v.publicGitBlob);
       assert.equal(b.sha,v.publicGitBlob);assert.equal(b.encoding,'base64');assert.equal(b.size,v.size);return Buffer.from(b.content,'base64');}
     const r=await read(fixed(l,l.previous)+path,null,false);assert.equal(r.status,200,'immutable DEV '+k);return Buffer.from(await r.arrayBuffer());
   });
   else {
     const artifact=await gh('/actions/artifacts/14792327405'),run=await gh('/actions/runs/45117904109');
     assert.equal(run.head_sha,'5acf24073c25240738b187a8ffffd28f70edf392');assert.equal(run.conclusion,'success');assert.equal(run.run_attempt,1);
     assert.equal(artifact.expired,false);assert.equal(artifact.workflow_run.id,run.id);assert.equal(artifact.workflow_run.head_sha,run.head_sha);
     assert.equal(artifact.name,'r4-finance-admin-prod-admin-45117904109');assert.equal(artifact.digest,'sha256:728fcb57f80be60664a4e1b655b0dda75d6edd4e85e0e4fef2d31967c8700ad1');
     const modulePath=resolve('release-sources/admin-feedback-only-1128/compose.mjs');
     assert.equal(digest(readFileSync(modulePath)),'9e45b534a06135350aee5e78521fd3e78ce7e6f80f631fc42984c979399aa737');
     assert.equal(digest(readFileSync(resolve('release-sources/admin-feedback-only-1128/detail.js'))),'73b10d4bb6439b4a32677ef5530c80d16dc2f7ded569a7ba98aec3bfcd9a9c75');
     (await import(pathToFileURL(modulePath))).compose(join(tmp,'excel-prior'),baseDir);
   }
   const result=verify(lock,lane,baseDir,out);writeFileSync(report,JSON.stringify(result),{flag:'wx'});
   console.log(JSON.stringify({assembled:result.files,changed:result.changed,preserved:result.preserved,tree:result.tree}));return;
 }
 assert.match(env.CLOUDFLARE_ACCOUNT_ID||'',/^[a-f0-9]{32}$/);assert(env.CLOUDFLARE_API_TOKEN);
 assert.equal(digest(env.CLOUDFLARE_ACCOUNT_ID),env.EXPECTED_CLOUDFLARE_ACCOUNT_FINGERPRINT);
 const m=JSON.parse(readFileSync(report));const independent=verify(lock,lane,baseDir);assert.deepEqual(m,independent);
 const cf=async(site,tail='')=>{assert(Object.values(lanes).some(x=>x.site===site));const j=await read('https://api.cloudflare.com/client/v4/accounts/'+env.CLOUDFLARE_ACCOUNT_ID+'/pages/projects/'+site+tail,env.CLOUDFLARE_API_TOKEN);assert.equal(j.success,true);return j.result;};
 const current=async()=>(await cf(l.site)).canonical_deployment;
 const served=async(id,which)=>{
   const set=m[which];for(const host of ['https://'+l.site+'.pages.dev',fixed(l,id)]){
     await bulk(Object.keys(set).filter(p=>!['_worker.js','_headers','_redirects'].includes(p)),async p=>{
       const r=await read(host+route(p),null,false);
       if(p.startsWith('tennis-note-member-app/')){assert.equal(r.status,302);assert.equal(r.headers.get('location'),'https://tennisnote-app.pages.dev/');return;}
       assert.equal(r.status,200,'static response '+p);assert.equal(digest(Buffer.from(await r.arrayBuffer())),set[p],'served bytes '+p);
     });
   }
 };
 const devEvidence=async()=>{
   const devId=env.DEV_DEPLOYMENT,devFinished=env.DEV_OBSERVED_AT;assert.match(devId||'',idRe);
   const reviews=await gh('/actions/runs/'+ctx.run+'/approvals');
   const prod=reviews.filter(a=>a.environments?.some(x=>x.id===envId));assert.equal(prod.length,1);
   const match=/^EXCEL-PROD [a-f0-9]{40} DEV-RECEIPT ([1-9][0-9]{0,15}) [a-f0-9]{64} DEV-SCOPE [a-f0-9]{64} PROD-DOWNLOAD-ONLY$/.exec(prod[0].comment||'');assert(match,'missing DEV UI receipt or download-only approval');
   const comment=await gh('/comments/'+match[1]);authorizeProd({...ctx,devId,devFinished},prod[0],comment);
   // No cross-environment management credential assumption. Compare the public DEV alias and immutable receipt deployment.
   for(const host of ['https://'+lanes.dev.site+'.pages.dev',fixed(lanes.dev,devId)]){
     for(const [p,x] of Object.entries(lock.lanes.dev.assets)){const r=await read(host+route(p),null,false);assert.equal(r.status,200);assert.equal(digest(Buffer.from(await r.arrayBuffer())),x.after);}
   }
 };
 const jobs=()=>cf(l.site,'/deployments?per_page=25&page=1');
 const submit=await prepareCli(lane,env,out);
 const res=await promote(lane,ctx,{ref,devEvidence,current,served,
   state:async()=>{const project=await cf(l.site),recovery=await cf(l.site,'/deployments/'+l.previous);
     const ds=await jobs();assert(ds.length);return {project,recovery,busy:ds.some(d=>!['success','failure','canceled'].includes(d.latest_stage?.status)),candidateCount:ds.filter(d=>d.deployment_trigger?.metadata?.commit_hash===ctx.sha).length};},
   uniqueResult:async id=>{const ds=(await jobs()).filter(d=>d.deployment_trigger?.metadata?.commit_hash===ctx.sha);assert.equal(ds.length,1);deployment(ds[0],l,id,ctx.sha);deployment(await cf(l.site,'/deployments/'+l.previous),l,l.previous,l.sha);},
   outputIntegrity:async()=>assert.deepEqual(hashDirectory(out),m.after),
   submit,
   reconcile:async()=>{for(let i=0;i<12;i++){const d=await current();if(d?.deployment_trigger?.metadata?.commit_hash===ctx.sha&&d.latest_stage?.status==='success')return d;
     deployment(d,l,l.previous,l.sha);if(i<11)await pause(2000);}return null;}});
 const observed=new Date().toISOString();appendFileSync(env.GITHUB_OUTPUT,'deployment='+res.deployment+'\nobservedAt='+observed+'\n');
 if(lane==='prod')appendFileSync(env.GITHUB_STEP_SUMMARY,'Production administrator published; official template re-download still requires separate observation. No production file selection or preview.\n');
 console.log(JSON.stringify({...res,observedAt:observed}));appendFileSync(env.GITHUB_STEP_SUMMARY,'Admin '+lane+': '+res.deployment+'; rollback pointer '+l.previous+'; tree '+res.tree+'\n');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(error=>{
  // Never print payloads, URLs with secrets, session data, raw HTTP responses, or assertion operands.
  console.error('ADMIN_EXCEL_OPERATION_STOPPED',error.code==='ERR_ASSERTION'?'invariant':'runtime',String(error.stack||'').match(/operation\.mjs:\d+|compose\.mjs:\d+/)?.[0]||'dependency');process.exitCode=1;
});
