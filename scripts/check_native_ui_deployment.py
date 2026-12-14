"""Named P1 web candidate only; legacy 626 and generic admissions are untouched."""
from pathlib import Path
import datetime,hashlib,json,os,re,subprocess,sys
import check_notification_oneday626_deployment as prior

ROOT=Path(__file__).resolve().parents[1]
BASE='84f95ad56ed9e4961d1dc0e63b14e5776cd2afa2'
BRANCH='codex/tennisnote-notification-one-day-feedback-public-20261213'
REPO='leisurewang0827/tennis-note-public'
CONTRACT='tests/fixtures/native-ui-p1-source.json'
VERSION='1.0.627';RELEASE='2026.12.14.01'
PORTALS=('member','admin')
def need(ok,tag):
    if not ok:raise ValueError('NATIVE_UI_WEB_'+tag)
def sha(raw):return hashlib.sha256(raw).hexdigest()
def git(*args):return subprocess.check_output(['git','-C',str(ROOT),*args]).decode().strip()
def write(name,value):
    path=ROOT/'dist'/('native-ui-'+name+'.json');path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(value,indent=2)+'\n',encoding='utf-8');return path
def source(ci=False):
    c=json.loads((ROOT/CONTRACT).read_bytes());head=git('rev-parse','HEAD');tree=git('rev-parse','HEAD^{tree}')
    need(c.get('schema')=='native-ui-p1-web-source/1' and c.get('state')=='BOUND_SOURCE_INTERNAL_VALIDATION_ONLY','CONTRACT')
    need(c.get('base')==BASE and c.get('version')==VERSION and c.get('releaseId')==RELEASE and c.get('cache')=={'member':646,'coach':620},'RELEASE_CONTRACT')
    need(c.get('formalPromotionAllowed') is False and c.get('readReceiptState')=='UNIMPLEMENTED_RELEASE_ASSIGNMENT_UNDECIDED','INTERNAL_SCOPE')
    need(re.fullmatch('[a-f0-9]{64}',c.get('publicationApprovalReceiptSha256') or '') and c.get('uploadBudgets')=={'member':1,'admin':1},'EXACT_PUBLICATION_SCOPE')
    need(os.environ.get('GITHUB_REPOSITORY')==REPO and os.environ.get('GITHUB_RUN_ATTEMPT')=='1','REPOSITORY_ATTEMPT')
    need(os.environ.get('TENNISNOTE_CANDIDATE_SHA')==head and os.environ.get('TENNISNOTE_CANDIDATE_TREE')==tree,'HEAD_TREE')
    feature=git('show','-s','--format=%P',head)
    need(re.fullmatch('[a-f0-9]{40}',feature or '') and git('show','-s','--format=%P',feature)==BASE,'TWO_COMMIT_LINEAGE')
    need(set(git('diff','--name-only',BASE,feature).splitlines())==set(c['featurePaths']) and set(git('diff','--name-only',feature,head).splitlines())==set(c['releasePaths']),'EXACT_STAGE_SCOPES')
    need(set(git('diff','--name-only',BASE,head).splitlines())==set(c['paths']) and set(c['files'])==set(c['paths'])-{CONTRACT},'CUMULATIVE_SCOPE')
    need(not git('status','--porcelain','--untracked-files=all'),'DIRTY')
    for path,expected in c['files'].items():
        raw=(ROOT/path).read_bytes()
        need(sha(raw)==expected and raw==subprocess.check_output(['git','-C',str(ROOT),'show',head+':'+path]),'EXACT_RAW_SOURCE')
    if ci:
        need(os.environ.get('GITHUB_EVENT_NAME')=='pull_request' and os.environ.get('GITHUB_HEAD_REF')==BRANCH and os.environ.get('GITHUB_WORKFLOW')=='Tennis Note Public PWA CI','CI_CONTEXT')
    else:
        env=os.environ.get('TENNISNOTE_ENVIRONMENT');workflow='deploy-cloudflare-pages-dev.yml' if env=='development' else 'deploy-cloudflare-pages.yml'
        need(env in {'development','production'} and os.environ.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and os.environ.get('GITHUB_REF')=='refs/heads/'+BRANCH,'DEPLOY_CONTEXT')
        need(os.environ.get('GITHUB_WORKFLOW_REF')==REPO+'/.github/workflows/'+workflow+'@refs/heads/'+BRANCH and os.environ.get('GITHUB_SHA')==head,'DEPLOY_WORKFLOW')
        need(os.environ.get('TENNISNOTE_NATIVE_UI_WEB_ACTION') in {'identity-only','normal'},'NAMED_ACTION')
        need(os.environ.get('TENNISNOTE_ADMIN_ONLY')!='true' and os.environ.get('TENNISNOTE_CORRECTION_MEMBER_ONLY')!='true','FOREIGN_PORTAL_MODE')
    return head,tree,c
def provider(environment,portal):
    account=os.environ.get('CLOUDFLARE_ACCOUNT_ID','');token=os.environ.get('CLOUDFLARE_API_TOKEN','');fp=os.environ.get('EXPECTED_CLOUDFLARE_ACCOUNT_FINGERPRINT','')
    need(re.fullmatch('[a-f0-9]{32}',account or '') and token and sha(account.encode())==fp=='fd57258a013e5a429b7b44b17393b83b4e0a8abe4427ed32fdabdd244f80f244','PROVIDER_ACCOUNT')
    need(environment in {'development','production'} and portal in PORTALS,'PROVIDER_TARGET')
    project='tennisnote-'+('app' if portal=='member' else 'admin')+('-dev' if environment=='development' else '')
    rows=prior.existing.cloudflare_get(account,token,'pages/projects/'+project+'/deployments?env=production&per_page=1').get('result',[])
    need(len(rows)==1 and rows[0].get('environment')=='production' and rows[0].get('latest_stage',{}).get('status')=='success','PROVIDER_STATE')
    identity=rows[0].get('id','');need(re.fullmatch('[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}',identity or ''),'PROVIDER_FULL_ID')
    return {'project':project,'deploymentId':identity}
def operator_proof(head,tree,fresh=True):
    p=json.loads(os.environ.get('TENNISNOTE_NATIVE_UI_BEFORE_PROOF') or 'null')
    keys={'schema','sourceSha','sourceTree','environment','identityRun','identityReceiptSha256','operatorReceiptSha256','observedAt','notAfter','portals','devHostedReceiptSha256','devUiReceiptSha256','cleanupReceiptSha256'}
    need(isinstance(p,dict) and set(p)==keys and p['schema']=='native-ui-web-before/1','PROOF_KEYS')
    environment=os.environ['TENNISNOTE_ENVIRONMENT']
    need(p['sourceSha']==head and p['sourceTree']==tree and p['environment']==environment and set(p['portals'])==set(PORTALS),'PROOF_SOURCE_ENV')
    need(re.fullmatch('[1-9][0-9]{6,}',p['identityRun'] or ''),'IDENTITY_RUN')
    for key in ('identityReceiptSha256','operatorReceiptSha256'):
        need(re.fullmatch('[a-f0-9]{64}',p[key] or ''),'PROOF_RECEIPT')
    need(p['identityReceiptSha256']!=p['operatorReceiptSha256'],'DISTINCT_RECEIPTS')
    before=datetime.datetime.fromisoformat(p['observedAt'].replace('Z','+00:00'));after=datetime.datetime.fromisoformat(p['notAfter'].replace('Z','+00:00'))
    need((after-before).total_seconds()==600,'PROOF_INTERVAL')
    if fresh:need(before<=datetime.datetime.now(datetime.timezone.utc)<=after,'PROOF_EXPIRED')
    for portal,row in p['portals'].items():
        expected='tennisnote-'+('app' if portal=='member' else 'admin')+('-dev' if environment=='development' else '')
        need(set(row)=={'project','deploymentId','indexSha256','release'} and row['project']==expected,'PROOF_PORTAL')
        need(re.fullmatch('[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}',row['deploymentId'] or '') and re.fullmatch('[a-f0-9]{64}',row['indexSha256'] or ''),'PROOF_BASELINE')
        release=row['release'];need(set(release)=={'version','releaseId','memberCache','coachCache'},'BEFORE_RELEASE_KEYS')
        need(re.fullmatch(r'\d+\.\d+\.\d+',release['version'] or '') and re.fullmatch(r'\d{4}\.\d{2}\.\d{2}\.\d{2}',release['releaseId'] or '') and type(release['memberCache']) is int and type(release['coachCache']) is int,'BEFORE_RELEASE')
        need(tuple(map(int,release['version'].split('.')))<(1,0,627) and release['releaseId']<RELEASE and release['memberCache']<646 and release['coachCache']<620,'MONOTONIC_FORWARD')
    if environment=='production':
        for key,envkey in [('devHostedReceiptSha256','TENNISNOTE_DEV_HOSTED_RECEIPT_SHA'),('devUiReceiptSha256','TENNISNOTE_DEV_UI_RECEIPT_SHA'),('cleanupReceiptSha256','TENNISNOTE_CLEANUP_RECEIPT_SHA')]:
            need(re.fullmatch('[a-f0-9]{64}',p[key] or '') and p[key]==os.environ.get(envkey),'DEV_ACTUAL_ACK')
    return p
def built(environment):
    suffix='-dev' if environment=='development' else '';roots={portal:ROOT/'dist'/((('member' if portal=='member' else 'admin')+suffix)) for portal in PORTALS}
    fp=prior.existing.EXPECTED_DEV_PROJECT_FINGERPRINT if environment=='development' else '3b5646933760625e785b2bffbb463032add55c53f7ae85a98eb58ba9550e0a9a'
    for root in roots.values():
        release=json.loads((root/'release.json').read_bytes());need((release['version'],release['releaseId'])==(VERSION,RELEASE),'BUILT_RELEASE')
        config=(root/'shared/config.local.js').read_text(encoding='utf-8');runtime=prior.existing._extract_assignment(config,'window.TENNISNOTE_CONFIG = ',';\n\nwindow.TENNIS_NOTE_PAYMENT_CONFIG');payment=prior.existing._extract_assignment(config,'window.TENNIS_NOTE_PAYMENT_CONFIG = ')
        need(runtime.get('environment')==environment and runtime.get('projectFingerprint')==fp and prior.existing.project_fingerprint(runtime.get('supabaseUrl',''))==fp,'BUILT_RUNTIME')
        if environment=='development':need(payment.get('enabled') is False and payment.get('mode')=='disabled' and payment.get('allowedMethods')==[],'DEV_FINANCIAL_OFF')
    member=roots['member'];need(prior.existing._cache_counter((member/'service-worker.js').read_text(),'tennis-note-member-pwa-')==646 and prior.existing._cache_counter((member/'tennis-note-coach-app/service-worker.js').read_text(),'tennis-note-coach-mode-')==620,'BUILT_CACHE')
    return roots
def inventory(root):return {path.relative_to(root).as_posix():sha(path.read_bytes()) for path in sorted(root.rglob('*')) if path.is_file()}
def identity():
    head,tree,c=source();environment=os.environ['TENNISNOTE_ENVIRONMENT'];need(os.environ['TENNISNOTE_NATIVE_UI_WEB_ACTION']=='identity-only','IDENTITY_SELECTOR')
    rows={portal:provider(environment,portal) for portal in PORTALS}
    write('identity',{'source':head,'tree':tree,'environment':environment,'run':os.environ.get('GITHUB_RUN_ID'),'observedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'portals':rows,'providerGetCount':2,'builds':0,'intents':0,'uploads':0,'hostedVerified':False})
    raise SystemExit(78)
def preflight():
    head,tree,c=source();environment=os.environ['TENNISNOTE_ENVIRONMENT'];p=operator_proof(head,tree)
    ci=prior.github_run(os.environ.get('TENNISNOTE_CI_RUN',''),head,'Tennis Note Public PWA CI')
    if environment=='production':prior.github_run(os.environ.get('TENNISNOTE_DEV_RUN',''),head,'Deploy Tennis Note development sites')
    roots=built(environment)
    for portal in PORTALS:need(provider(environment,portal)=={key:p['portals'][portal][key] for key in ('project','deploymentId')},'BEFORE_ID_DRIFT')
    write('preflight',{'source':head,'tree':tree,'environment':environment,'ci':ci,'operatorBefore':p,'rawInventory':{portal:inventory(root) for portal,root in roots.items()},'budgets':{'member':1,'admin':1},'hostedVerified':False,'automaticRollback':False})
def admit(portal):
    head,tree,c=source();environment=os.environ['TENNISNOTE_ENVIRONMENT'];p=operator_proof(head,tree)
    proof=json.loads((ROOT/'dist/native-ui-preflight.json').read_bytes());need((proof['source'],proof['tree'],proof['environment'])==(head,tree,environment) and proof['operatorBefore']==p,'PREFLIGHT_BINDING')
    raw=inventory(built(environment)[portal]);need(raw==proof['rawInventory'][portal] and proof['budgets']=={'member':1,'admin':1},'RAW_ARTIFACT_DRIFT')
    need(provider(environment,portal)=={key:p['portals'][portal][key] for key in ('project','deploymentId')},'UPLOAD_ID_DRIFT')
    path=ROOT/'dist'/('native-ui-'+portal+'-upload-intent.json');need(not path.exists(),'INTENT_EXISTS')
    with path.open('x',encoding='utf-8') as file:json.dump({'source':head,'tree':tree,'environment':environment,'portal':portal,'rawInventorySha256':sha(json.dumps(raw,sort_keys=True,separators=(',',':')).encode()),'intentOnly':True},file)
def readback():
    head,tree,c=source();p=operator_proof(head,tree,fresh=False);proof=json.loads((ROOT/'dist/native-ui-preflight.json').read_bytes());need(proof['operatorBefore']==p and (proof['source'],proof['tree'],proof['environment'])==(head,tree,os.environ['TENNISNOTE_ENVIRONMENT']),'READBACK_BINDING')
    roots=built(os.environ['TENNISNOTE_ENVIRONMENT']);checks={}
    for portal,root in roots.items():
        intent_path=ROOT/'dist'/('native-ui-'+portal+'-upload-intent.json')
        need(intent_path.is_file(),'INTENT_MISSING')
        raw=inventory(root);need(raw==proof['rawInventory'][portal],'AFTER_ARTIFACT_DRIFT')
        expected={'source':head,'tree':tree,'environment':os.environ['TENNISNOTE_ENVIRONMENT'],'portal':portal,'rawInventorySha256':sha(json.dumps(raw,sort_keys=True,separators=(',',':')).encode()),'intentOnly':True}
        need(json.loads(intent_path.read_bytes())==expected,'READBACK_INTENT_BINDING')
        need(set(c['canonicalPaths'][portal])<=set(raw),'CANONICAL_PATH_MISSING')
        checks[portal]={path:raw[path] for path in c['canonicalPaths'][portal]}
    write('readback-plan',{'source':head,'tree':tree,'environment':os.environ['TENNISNOTE_ENVIRONMENT'],'operatorBefore':p,'checks':checks,'rootNormalReaderRequired':True,'hostedVerified':False,'actualUi':False,'actualDevice':False,'productionAllowedByPlan':False})
def main():
    action=sys.argv[1]
    if action=='--ci':
        source(ci=True)
        with open(os.environ['GITHUB_ENV'],'a',encoding='utf-8') as file:file.write('TENNISNOTE_NATIVE_UI_SOURCE_VALIDATED=true\n')
        print('PASS named P1 source metadata; previous functional/syntax evidence reused')
    elif action=='--source-only':
        head,tree,c=source()
        if os.environ['TENNISNOTE_NATIVE_UI_WEB_ACTION']=='identity-only':identity()
        operator_proof(head,tree)
    elif action=='--live-preflight':preflight()
    elif action=='--admit-member-upload':admit('member')
    elif action=='--admit-admin-upload':admit('admin')
    elif action=='--readback':readback()
    else:raise ValueError('NATIVE_UI_WEB_ACTION')
if __name__=='__main__':
    try:main()
    except Exception as error:
        code=str(error) if isinstance(error,ValueError) and re.fullmatch('NATIVE_UI_WEB_[A-Z0-9_]+',str(error)) else 'NATIVE_UI_WEB_UNCLASSIFIED'
        status=getattr(error,'code',None)
        print(json.dumps({'failure':code,'class':type(error).__name__,'httpStatus':status if type(status) is int else None,'noRetry':True}))
        raise SystemExit(1) from None
