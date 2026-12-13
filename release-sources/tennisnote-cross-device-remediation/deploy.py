"""Exact DEV-only candidate deployment. One upload/site; no automatic rollback/retry.
All configuration values remain in memory. Receipts contain hashes and public IDs only.
"""
from pathlib import Path,PurePosixPath
import argparse,base64,hashlib,importlib.util,json,os,re,shutil,subprocess,sys,time
from urllib.request import Request,build_opener,HTTPRedirectHandler
from urllib.parse import urlsplit,quote
from urllib.error import HTTPError
HERE=Path(__file__).resolve().parent
PROJECT={"member":"tennisnote-app-dev","admin":"tennisnote-admin-dev"}
ORDER=("member","admin")
FP="63350140ffe50d07136f3e5a27f66a20266c84ebf02987f536949c9a400ebcba"
DEV="https://udjmiezroipctytmztwz.supabase.co"
def need(ok,code):
    if not ok:raise ValueError(code)
def sha(b):return hashlib.sha256(b).hexdigest()
def git(root,*args):return subprocess.check_output(["git",*args],cwd=root,stderr=subprocess.DEVNULL).decode().strip()
def exact(x):return bool(re.fullmatch(r"[0-9a-f]{40}",x or ""))
def safe(path):
    p=PurePosixPath(path);need(not p.is_absolute() and ".." not in p.parts and "\\" not in path,"unsafe_path");return p
class Redirect(HTTPRedirectHandler):
    def redirect_request(self,request,fp,code,message,headers,newurl):
        need(urlsplit(newurl).scheme=="https" and urlsplit(newurl).netloc==urlsplit(request.full_url).netloc,"foreign_redirect")
        return super().redirect_request(request,fp,code,message,headers,newurl)
def read(url):
    req=Request(url,headers={"User-Agent":"Mozilla/5.0","Cache-Control":"no-cache"})
    with build_opener(Redirect).open(req,timeout=24) as r:
        need(r.status==200,"read_status");b=r.read(5000001);need(len(b)<=5000000,"read_size");return b
def assignment(raw,marker):return json.JSONDecoder().raw_decode(raw.decode().split(marker,1)[1])[0]
def config_ok(raw):
    c=assignment(raw,"window.TENNISNOTE_CONFIG = ");p=assignment(raw,"window.TENNIS_NOTE_PAYMENT_CONFIG = ")
    need(c.get("environment")=="development" and c.get("projectFingerprint")==FP and c.get("supabaseUrl")==DEV,"dev_config_target")
    need(isinstance(c.get("supabasePublishableKey"),str) and bool(c["supabasePublishableKey"].strip()),"dev_key_missing")
    need(c.get("featureFlags",{}).get("developmentEmailSignIn") is True and c["featureFlags"].get("emailPasswordAuthUi") is False,"signin_flags")
    m=c.get("developmentEmailSignInManifest",{});need(m=={"contractVersion":"development-existing-sign-in/1","environment":"development","projectFingerprint":FP,"supabaseOrigin":DEV},"signin_manifest")
    need(c.get("singleSheetImportMode")=="apply" and c.get("singleSheetImportReverseEnabled") is True,"existing_excel_mode")
    need(p.get("enabled") is False and p.get("allowedMethods")==[] and p.get("mode")=="disabled" and p.get("bankTransfer",{}).get("enabled") is False,"payments_not_off")
def inventory_ok(c,files):
    need(set(files)==set(c["checksums"]),"artifact_path_set")
    for name,h in c["checksums"].items():
        need(name=="shared/config.local.js" or sha(files[name])==h,"artifact_product_changed:"+name)
    config_ok(files["shared/config.local.js"])
    for path,row in c.get("cacheFloors",{}).items():
        text=files[path].decode();match=re.search(r"^const CACHE_NAME = \""+re.escape(row["prefix"])+r"(\d+)",text)
        need(bool(match) and int(match.group(1))==row["candidate"] and row["candidate"]>max(row["development"],row["production"]),"cache_floor_changed")
def overlay_source(root,overlays):
    planned={}
    for p,v in overlays.items():
        safe(p);before=(root/p).read_bytes();after=base64.b64decode(v["bodyBase64"],validate=True)
        need(sha(before)==v["beforeSha256"] and sha(after)==v["afterSha256"],"dev_release_overlay_changed");planned[p]=after
    # Preflight every input before first write.
    for p,b in planned.items():(root/p).write_bytes(b)
def load_inventory(path,expected):
    raw=path.read_bytes();need(sha(raw)==expected,"inventory_hash_changed");i=json.loads(raw)
    need(i["schema"]=="owned-member-dev625/1" and set(i["sites"])==set(PROJECT),"inventory_schema")
    need(exact(i.get("candidateSha")) and exact(i.get("privateSourceCommit")),"actual_source_binding_pending")
    need(type(i.get("requiredCiRun")) is int and i["requiredCiRun"]>0,"successful_ci_binding_pending")
    need(type(i.get("armRun")) is int and i["armRun"]>0 and bool(re.fullmatch("[a-f0-9]{64}",i.get("armReceiptSha256") or "")),"successful_arm_binding_pending")
    return i
def main_unchanged(source,i):
    need(git(source,"ls-remote","origin","refs/heads/main").split()[0]==i["publicationBase"],"remote_main_changed")
def workflow_context(i,delivery,source):
    need(os.environ.get("GITHUB_REPOSITORY")=="leisurewang0827/tennis-note-public" and os.environ.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1","workflow_event")
    need(os.environ.get("G4_EXECUTION_MODE")=="owned-lifecycle","owned_dispatch_mode")
    need(os.environ.get("GITHUB_REF")=="refs/heads/codex/tennisnote-owned-lifecycle-dev625-20261212","workflow_branch")
    need(os.environ.get("GITHUB_WORKFLOW_REF")=="leisurewang0827/tennis-note-public/.github/workflows/deploy-cloudflare-pages-dev.yml@refs/heads/codex/tennisnote-owned-lifecycle-dev625-20261212","workflow_ref")
    head=git(delivery,"rev-parse","HEAD");need(head==os.environ.get("GITHUB_SHA") and exact(head),"carrier_checkout")
    need(git(delivery,"show","-s","--format=%P",head)=="80da4b65c5a8e8a0382fec7e1b135bb09176cd4f" and git(delivery,"rev-parse","80da4b65c5a8e8a0382fec7e1b135bb09176cd4f^{tree}")=="94bff060986d564f509790dd155641accb7ec3b6" and git(delivery,"show","-s","--format=%P","80da4b65c5a8e8a0382fec7e1b135bb09176cd4f") == "7aeb6670b2b629a2c2c847e34c73718d7868f4e3" and git(delivery,"rev-parse","7aeb6670b2b629a2c2c847e34c73718d7868f4e3^{tree}")=="2c6da86fa16c0fc30de06a5fbd3f5d626277b8c3","exact_carrier_parent")
    need(set(git(delivery,"diff","--no-renames","--name-only","80da4b65c5a8e8a0382fec7e1b135bb09176cd4f",head).splitlines())==set(['release-sources/tennisnote-cross-device-remediation/asset-inventory.json', 'release-sources/tennisnote-cross-device-remediation/delivery-contract.json', 'release-sources/tennisnote-cross-device-remediation/deploy.py']),"exact_transport_correction_scope")
    need(exact(os.environ.get("EXPECTED_SUPPORT_TREE")) and git(delivery,"rev-parse",head+"^{tree}") == os.environ["EXPECTED_SUPPORT_TREE"],"approved_carrier_tree")
    need(set(git(delivery,"diff","--no-renames","--name-only","7aeb6670b2b629a2c2c847e34c73718d7868f4e3",head).splitlines())==set(i["carrierPaths"]),"exact_carrier_scope")
    for p,h in i["carrierHashes"].items():need(sha((delivery/p).read_bytes())==h,"carrier_file_changed")
    contract=json.loads((HERE/"delivery-contract.json").read_bytes())
    need(contract["expectedPublicTree"]==i["sourceTree"]=="1c1e44d621303656ed35b6aa5afce3a5aa906325" and contract["expectedPrivateTree"]==i["privateSourceTree"]=="1db1fc1302fc786de4c8f24d6143133f0dea0246","approved_source_trees")
    need(git(source,"rev-parse","HEAD")==i["candidateSha"]==os.environ.get("REQUESTED_CANDIDATE_SHA") and git(source,"rev-parse","HEAD^{tree}") == i["sourceTree"] and git(source,"rev-parse","HEAD^")=="1e14689e4a858e0fb8c76dcc03862a3483a5b8f2","candidate_source_parent_tree")
    armRaw=os.environ.get("G4_ARM_JSON","").encode();need(len(armRaw)<65536 and sha(armRaw)==i["armReceiptSha256"]==os.environ.get("G4_ARM_SHA"),"exact_arm_receipt")
    arm=json.loads(armRaw);need(arm.get("schema")=="g4-owned-arm/1" and arm.get("writeEligible") is True and arm.get("actualWrites")==0 and arm.get("fixtureCreates")==0 and arm.get("gateChanges")==0 and arm.get("source")==i["privateSourceCommit"] and str(arm.get("run"))==str(i["armRun"]) and arm.get("planHash")==i["armPlanHash"],"arm_compatibility_not_proven")
    need(time.time()*1000+600000<arm["cases"]["personal"]["window"]["createAtMs"],"insufficient_time_before_owned_create_upload_zero")
    main_unchanged(source,i)
def successful_repair_ci(i):
    run_id=i.get("requiredCiRun");need(type(run_id) is int and run_id>0,"repair_ci_binding_pending")
    raw=subprocess.check_output(["gh","api","repos/leisurewang0827/tennis-note-public/actions/runs/"+str(run_id)],stderr=subprocess.DEVNULL)
    run=json.loads(raw)
    need(run.get("id")==run_id and run.get("head_sha")==i["candidateSha"] and run.get("event")=="pull_request" and run.get("run_attempt")==1 and run.get("status")=="completed" and run.get("conclusion")=="success" and run.get("name")=="Tennis Note Public PWA CI","repair_ci_not_successful")

def prepare(source,work,i):
    # Same exact PR child admission, invoked against the actual immutable source checkout.
    spec=importlib.util.spec_from_file_location("owned_pr",source/"scripts/check_announced_finalize_admission.py")
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    m.verify_child(i["candidateSha"],i["sourceAdmissionSha256"])
    successful_repair_ci(i)
    planned={}
    for p,h in i["buildSources"].items():
        safe(p);raw=(source/p).read_bytes();need(sha(raw)==h,"build_source_changed:"+p);planned[p]=raw
    need(not work.exists(),"build_target_exists")
    for p,raw in planned.items():
        dest=work/p;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(raw)
    overlay_source(work,i["releaseOverlay"])
    for site in ORDER:
        output="dist/"+site
        subprocess.run([sys.executable,"scripts/build_cloudflare_pages.py","--target",site,"--output",output],cwd=work,check=True,capture_output=True)
        subprocess.run([sys.executable,"scripts/build_tennisnote_r4_integrated_entry.py","--site",site,"--environment","development","--output",output],cwd=work,check=True,capture_output=True)
        files={p.relative_to(work/output).as_posix():p.read_bytes() for p in (work/output).rglob("*") if p.is_file()};inventory_ok(i["sites"][site],files)
    return {site:{p.relative_to(work/"dist"/site).as_posix():p.read_bytes() for p in (work/"dist"/site).rglob("*") if p.is_file()} for site in ORDER}
def target_reader(source):
    spec=importlib.util.spec_from_file_location("existing_dev_guards",source/"scripts/check_r3_dev_deployment.py");m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    account=os.environ.get("CLOUDFLARE_ACCOUNT_ID","");token=os.environ.get("CLOUDFLARE_API_TOKEN","")
    need(bool(re.fullmatch(r"[a-f0-9]{32}",account)) and bool(token) and sha(account.encode())==os.environ.get("EXPECTED_CLOUDFLARE_ACCOUNT_FINGERPRINT"),"account_mismatch")
    def get(site):
        obj=m.cloudflare_get(account,token,"pages/projects/"+PROJECT[site])["result"];host=PROJECT[site]+".pages.dev"
        need(obj.get("name")==PROJECT[site] and obj.get("subdomain")==host and obj.get("production_branch")=="dev","project_identity")
        need(host in obj.get("domains",[]) and not set(obj.get("domains",[]))&{"tennisnote-app.pages.dev","tennisnote-admin.pages.dev"},"production_domain")
        row=obj.get("canonical_deployment",{});proof=m.rollback_proof(PROJECT[site],[row])
        need(row.get("url")=="https://"+proof["id"][:8]+"."+host,"published_provider_url_changed")
        proof["url"]=row["url"];return proof
    return get
def baseline(site,i,get):
    proof=get(site);row=i["sites"][site];need(proof["id"]==row["baselineDeployment"],"canonical_moved")
    need(proof.get("commit_sha")==i["baselineSource"],"canonical_source_moved")
    for path,h in row["baselineAnchors"].items():
        suffix="/" if path=="index.html" else "/"+quote(path,safe="/-._~")
        need(sha(read("https://"+PROJECT[site]+".pages.dev"+suffix))==h,"canonical_baseline_changed")
    # Config stays DEV-only and byte-identical to this run's generated config.
    # It is not pinned as a dummy/public key or printed in receipts.
    previous=read("https://"+PROJECT[site]+".pages.dev/shared/config.local.js");config_ok(previous)
    expected=(Path(os.environ["RUNNER_TEMP"])/"tennisnote-owned-dev625"/"dist"/site/"shared/config.local.js").read_bytes()
    need(previous==expected,"existing_dev_config_changed_upload_zero")
    return proof
def publish_once(site,output,commit,runner):
    result=runner(["npx","--yes","wrangler@3.90.0","pages","deploy",str(output),"--project-name="+PROJECT[site],"--branch=dev","--commit-hash="+commit],capture_output=True,text=True)
    need(result.returncode==0,"upload_outcome_requires_reconciliation")
# Exact response contract from the existing _redirects, never a bytes exception.
COPIED_ICON='tennis-note-member-app/assets/app-icon.svg'
COPIED_ICON_LOCATION='https://tennisnote-app.pages.dev/'
REDIRECTS_SHA='32a3e93228eae6534cd20bac739f4d2e649181c69b38c2bcd880c3c864dcf921'
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None

def copied_icon_contract(site,name,files):
    if site!='admin' or name!=COPIED_ICON:return False
    need(sha(files.get('_redirects',b''))==REDIRECTS_SHA,'copied_icon_redirect_contract_changed')
    return True

def copied_icon_response(url,opener=None):
    parsed=urlsplit(url)
    allowed={PROJECT['admin']+'.pages.dev'}
    host=parsed.netloc
    immutable=re.fullmatch(r'[a-f0-9]{8}\.tennisnote-admin-dev\.pages\.dev',host)
    need(parsed.scheme=='https' and (host in allowed or immutable) and parsed.path=='/'+COPIED_ICON and not parsed.query and not parsed.fragment,'copied_icon_request_changed')
    request=Request(url,headers={'User-Agent':'Mozilla/5.0','Cache-Control':'no-cache'})
    try:
        with (opener or build_opener(NoRedirect)).open(request,timeout=24) as response:
            status=response.status;location=response.headers.get('Location')
    except HTTPError as response:
        try:status=response.code;location=response.headers.get('Location')
        finally:response.close()
    need(status==302 and location==COPIED_ICON_LOCATION,'copied_icon_response_changed')
    return {'status':302,'location':COPIED_ICON_LOCATION,'followed':False,'kind':'transport-contract'}

def confirmed_publication(site,i,get):
    row=i['sites'][site];proof=None
    for _ in range(9):
        proof=get(site)
        if not proof['id'].startswith(row['baselineDeployment']):break
        time.sleep(2)
    need(proof and not proof['id'].startswith(row['baselineDeployment']),'publish_unconfirmed_reconcile')
    need(bool(re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}',proof.get('id',''))),'published_id_invalid')
    need(proof.get('commit_sha')==i['candidateSha'],'published_source_changed')
    expected_url='https://'+proof['id'][:8]+'.'+PROJECT[site]+'.pages.dev'
    need(proof.get('url')==expected_url,'published_provider_url_changed')
    # Only known, non-secret fields leave the provider reader.
    return {'id':proof['id'],'commit_sha':proof['commit_sha'],
            'url':proof['url'],
            'canonicalUrl':'https://'+PROJECT[site]+'.pages.dev',
            'confirmed':True}

def readback(site,i,get,files,state=None,persist=None):
    state={} if state is None else state
    persist=(lambda:None) if persist is None else persist
    progress=state.setdefault('readback',{'status':'confirming','completed':[]})
    try:
        proof=confirmed_publication(site,i,get)
        state['published']=proof
        progress['status']='in-progress'
        persist() # ID/source/URLs are durable before the first asset request.
        hosts=[PROJECT[site]+'.pages.dev',proof['id'][:8]+'.'+PROJECT[site]+'.pages.dev']
        for name in i['sites'][site]['readbackPaths']:
            suffix='/' if name=='index.html' else '/'+quote(name,safe='/-._~')
            for host in hosts:
                progress['pending']={'host':host,'path':name};persist()
                if copied_icon_contract(site,name,files):
                    result=copied_icon_response('https://'+host+suffix)
                else:
                    need(sha(read('https://'+host+suffix))==sha(files[name]),'published_asset_mismatch')
                    result={'kind':'asset-bytes','sha256':sha(files[name]),'status':200}
                progress['completed'].append({'host':host,'path':name,**result})
                progress.pop('pending',None);persist()
        progress['status']='complete';persist()
        return proof
    except Exception as error:
        progress['status']='failed'
        # Error messages from HTTP/provider/filesystem exceptions are not receipts.
        allowed={'publish_unconfirmed_reconcile','published_id_invalid','published_source_changed','published_provider_url_changed',
                 'copied_icon_redirect_contract_changed','copied_icon_request_changed',
                 'copied_icon_response_changed','published_asset_mismatch','foreign_redirect',
                 'read_status','read_size'}
        progress['failure']=str(error) if isinstance(error,ValueError) and str(error) in allowed else 'readback_unavailable'
        persist()
        raise


def owned_summary(i,report,files,inventory_hash):
    need(report["confirmedUploadCommands"]==2,"both_uploads_not_confirmed")
    for site in ORDER:need(report["projects"][site].get("readback",{}).get("status")=="complete","readback_not_complete")
    result={"schema":"g4-owned-dev-deployment/1","status":"CONFIRMED_READBACK_COMPLETE",
      "privateSource":i["privateSourceCommit"],"publicSource":i["candidateSha"],"carrierSource":os.environ["GITHUB_SHA"],
      "run":os.environ["GITHUB_RUN_ID"],"ciRun":str(i["requiredCiRun"]),"armReceiptSha256":i["armReceiptSha256"],
      "armRun":str(i["armRun"]),"environment":"development","fingerprint":FP,"webVersion":"1.0.625",
      "releaseId":"2026.12.12.01","memberCanonical":"https://tennisnote-app-dev.pages.dev",
      "adminCanonical":"https://tennisnote-admin-dev.pages.dev","uiFiles":i["uiSourceFiles"],
      "memberConfigSha256":sha(files["member"]["shared/config.local.js"]),"inventorySha256":inventory_hash,
      "deployments":{s:{k:report["projects"][s]["published"].get(k) for k in ("id","url","commit_sha")} for s in ORDER},"uploads":2,"automaticRollback":False}
    (HERE.parents[1]/"g4-owned-dev-receipt.json").write_text(json.dumps(result,sort_keys=True,separators=(",",":"))+"\n",encoding="utf-8",newline="\n")

def main():
    p=argparse.ArgumentParser();p.add_argument("--source",type=Path,required=True);p.add_argument("--inventory-sha",required=True);a=p.parse_args();source=a.source.resolve();delivery=HERE.parents[1]
    i=load_inventory(HERE/"asset-inventory.json",a.inventory_sha);contract=(HERE/"delivery-contract.json").read_bytes();need(sha(contract)==i["deliveryContractSha256"],"delivery_contract_changed")
    workflow_context(i,delivery,source);work=Path(os.environ["RUNNER_TEMP"])/"tennisnote-owned-dev625";files=prepare(source,work,i);get=target_reader(source)
    report={"candidateSha":i["candidateSha"],"inventorySha256":a.inventory_sha,"projects":{},"confirmedUploadCommands":0,"automaticRollback":False};receipt=delivery/"deployment-receipt.json"
    for site in ORDER:report["projects"][site]={"baseline":baseline(site,i,get)}
    receipt.write_text(json.dumps(report,indent=2))
    for site in ORDER:
        main_unchanged(source,i);baseline(site,i,get);report["projects"][site]["uploadStarted"]=True;receipt.write_text(json.dumps(report,indent=2))
        publish_once(site,work/"dist"/site,i["candidateSha"],subprocess.run);report["confirmedUploadCommands"]+=1;receipt.write_text(json.dumps(report,indent=2))
        def persist():receipt.write_text(json.dumps(report,indent=2),encoding="utf-8")
        readback(site,i,get,files[site],report["projects"][site],persist)
    owned_summary(i,report,files,a.inventory_sha)
    print(json.dumps({"candidateSha":i["candidateSha"],"inventorySha256":a.inventory_sha,"projects":{s:report["projects"][s]["published"]["id"] for s in ORDER},"uploads":report["confirmedUploadCommands"]}))
if __name__=="__main__":
    try:main()
    except Exception as e:
        print("DEV_DELIVERY_HOLD:"+(str(e) if isinstance(e,ValueError) else type(e).__name__));raise SystemExit(2)
