"""Exact DEV-only candidate deployment. One upload/site; no automatic rollback/retry.
All configuration values remain in memory. Receipts contain hashes and public IDs only.
"""
from pathlib import Path,PurePosixPath
import argparse,base64,hashlib,importlib.util,json,os,re,shutil,subprocess,sys,time
from urllib.request import Request,build_opener,HTTPRedirectHandler
from urllib.parse import urlsplit,quote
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
    need(exact(i.get("candidateSha")),"candidate_binding_pending")
    need(i["schema"]=="cross-device-dev624/1" and set(i["sites"])==set(PROJECT),"inventory_schema")
    return i
def main_unchanged(source,i):
    need(git(source,"ls-remote","origin","refs/heads/main").split()[0]==i["publicationBase"],"remote_main_changed")
def workflow_context(i,delivery,source):
    need(os.environ.get("GITHUB_REPOSITORY")=="leisurewang0827/tennis-note-public" and os.environ.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1","workflow_event")
    need(os.environ.get("GITHUB_REF")=="refs/heads/codex/tennisnote-cross-device-remediation-dev624-20261211","workflow_branch")
    need(os.environ.get("GITHUB_WORKFLOW_REF")=="leisurewang0827/tennis-note-public/.github/workflows/deploy-cloudflare-pages-dev.yml@refs/heads/codex/tennisnote-cross-device-remediation-dev624-20261211","workflow_ref")
    head=git(delivery,"rev-parse","HEAD");need(head==os.environ.get("GITHUB_SHA") and exact(head),"carrier_checkout")
    preserved=i["preservedCarrierCommit"]
    need(preserved=="54c58d0fb20c87f842cdb8f9bb7aca61a9df5803" and git(delivery,"show","-s","--format=%P",head)==preserved,"carrier_parent")
    need(git(delivery,"rev-parse",preserved+"^{tree}")==i["preservedCarrierTree"]=="487226eecb05b11f0b4a2d13df3522b2544bad7e" and git(delivery,"show","-s","--format=%P",preserved)==i["candidateSha"],"preserved_carrier_changed")
    expected={"release-sources/tennisnote-cross-device-remediation/deploy.py","release-sources/tennisnote-cross-device-remediation/delivery-contract.json","release-sources/tennisnote-cross-device-remediation/asset-inventory.json"}
    need(set(i["carrierCorrectionPaths"])==expected and set(git(delivery,"diff","--name-only","--no-renames",preserved,head).splitlines())==expected,"carrier_correction_scope")
    changed=set(git(delivery,"diff","--name-only",i["candidateSha"],head).splitlines());need(changed==set(i["carrierPaths"]),"carrier_scope")
    for p,h in i["carrierHashes"].items():need(sha((delivery/p).read_bytes())==h,"carrier_file_changed")
    need(git(source,"rev-parse","HEAD")==i["candidateSha"]==os.environ.get("REQUESTED_CANDIDATE_SHA"),"candidate_checkout")
    # Main may not advance between approval and this DEV execution.
    main_unchanged(source,i)
def successful_repair_ci(i):
    run_id=i.get("requiredCiRun");need(type(run_id) is int and run_id>0,"repair_ci_binding_pending")
    raw=subprocess.check_output(["gh","api","repos/leisurewang0827/tennis-note-public/actions/runs/"+str(run_id)],stderr=subprocess.DEVNULL)
    run=json.loads(raw)
    need(run.get("id")==run_id and run.get("head_sha")==i["candidateSha"] and run.get("event")=="pull_request" and run.get("run_attempt")==1 and run.get("status")=="completed" and run.get("conclusion")=="success" and run.get("name")=="Tennis Note Public PWA CI","repair_ci_not_successful")

def prepare(source,work,i):
    subprocess.run([sys.executable,"scripts/check_cross_device_ci_repair.py","--candidate",i["candidateSha"],"--contract-sha",i["sourceAdmissionSha256"]],cwd=source,check=True,capture_output=True)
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
        row=obj.get("canonical_deployment",{});proof=m.rollback_proof(PROJECT[site],[row]);return proof
    return get
def baseline(site,i,get):
    proof=get(site);row=i["sites"][site];need(proof["id"].startswith(row["baselineDeployment"]),"canonical_moved")
    for path,h in row["baselineAnchors"].items():
        suffix="/" if path=="index.html" else "/"+quote(path,safe="/-._~")
        need(sha(read("https://"+PROJECT[site]+".pages.dev"+suffix))==h,"canonical_baseline_changed")
    return proof
def publish_once(site,output,commit,runner):
    result=runner(["npx","--yes","wrangler@3.90.0","pages","deploy",str(output),"--project-name="+PROJECT[site],"--branch=dev","--commit-hash="+commit],capture_output=True,text=True)
    need(result.returncode==0,"upload_outcome_requires_reconciliation")
def readback(site,i,get,files):
    row=i["sites"][site];proof=None
    for _ in range(9):
        proof=get(site)
        if not proof["id"].startswith(row["baselineDeployment"]):break
        time.sleep(2)
    need(proof and not proof["id"].startswith(row["baselineDeployment"]),"publish_unconfirmed_reconcile")
    need(proof.get("commit_sha")==i["candidateSha"],"published_source_changed")
    hosts=[PROJECT[site]+".pages.dev",proof["id"][:8]+"."+PROJECT[site]+".pages.dev"]
    for name in row["readbackPaths"]:
        suffix="/" if name=="index.html" else "/"+quote(name,safe="/-._~")
        for host in hosts:need(sha(read("https://"+host+suffix))==sha(files[name]),"published_asset_mismatch")
    return proof

def main():
    p=argparse.ArgumentParser();p.add_argument("--source",type=Path,required=True);p.add_argument("--inventory-sha",required=True);a=p.parse_args();source=a.source.resolve();delivery=HERE.parents[1]
    i=load_inventory(HERE/"asset-inventory.json",a.inventory_sha);contract=(HERE/"delivery-contract.json").read_bytes();need(sha(contract)==i["deliveryContractSha256"],"delivery_contract_changed")
    workflow_context(i,delivery,source);work=Path(os.environ["RUNNER_TEMP"])/"tennisnote-cross-device-dev624";files=prepare(source,work,i);get=target_reader(source)
    report={"candidateSha":i["candidateSha"],"inventorySha256":a.inventory_sha,"projects":{},"confirmedUploadCommands":0,"automaticRollback":False};receipt=delivery/"deployment-receipt.json"
    for site in ORDER:report["projects"][site]={"baseline":baseline(site,i,get)}
    receipt.write_text(json.dumps(report,indent=2))
    for site in ORDER:
        main_unchanged(source,i);baseline(site,i,get);report["projects"][site]["uploadStarted"]=True;receipt.write_text(json.dumps(report,indent=2))
        publish_once(site,work/"dist"/site,i["candidateSha"],subprocess.run);report["confirmedUploadCommands"]+=1;receipt.write_text(json.dumps(report,indent=2))
        report["projects"][site]["published"]=readback(site,i,get,files[site]);receipt.write_text(json.dumps(report,indent=2))
    print(json.dumps({"candidateSha":i["candidateSha"],"inventorySha256":a.inventory_sha,"projects":{s:report["projects"][s]["published"]["id"] for s in ORDER},"uploads":report["confirmedUploadCommands"]}))
if __name__=="__main__":
    try:main()
    except Exception as e:
        print("DEV_DELIVERY_HOLD:"+(str(e) if isinstance(e,ValueError) else type(e).__name__));raise SystemExit(2)
