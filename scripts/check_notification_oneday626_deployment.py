"""Exact 626 notification/guest-feedback continuation; old admissions stay intact."""
from pathlib import Path
import hashlib, json, os, re, subprocess, sys, urllib.request
import check_r3_dev_deployment as existing

ROOT=Path(__file__).resolve().parents[1]
REPO='leisurewang0827/tennis-note-public'
BRANCH='codex/tennisnote-notification-one-day-feedback-public-20261213'
BASE='e09fff0bd37f483f475d697c20d75c0839660141'
CONTRACT='tests/fixtures/notification-oneday626-source.json'
CORRECTION_BASE='53f1983b75f16a4e243f2ff16c9f29e332f10108'
CORRECTION_KIND='guest-completion626/exact-correction/1'
CORRECTION_PATHS={'app/tennis-note-coach-app/domain/lessons.js','app/tennis-note-coach-app/domain/schedule.js','app/tennis-note-coach-app/service-worker.js','scripts/check_notification_oneday626_deployment.py','.github/workflows/deploy-cloudflare-pages-dev.yml','.github/workflows/deploy-cloudflare-pages.yml'}
BASE_EVIDENCE={'ROOT-DEV-626-READBACK-RECONCILIATION.json': '86230e7d31fc201a6754cf8e5e4bfbf0dfba7f43139e5b3b102aa7dd484b9c64', 'ROOT-DEV-ONE-DAY-EXECUTION.json': '7bd119ba1217d1effc836f71a6e8fc2c19b20bd46dd13b02f67ef8541e6aa905', 'ROOT-DEV-ONE-DAY-CLEANUP-RESULT.json': 'abbad45d481436535fac52c17cf17ef799c38f1c09c2c9508f2c17fa724d4477'}
VERSION='1.0.626'; RELEASE='2026.12.13.01'
def need(value,tag):
    if not value: raise RuntimeError('NOTIFICATION626_'+tag)
def digest(data):return hashlib.sha256(data).hexdigest()
def git(*args):return subprocess.check_output(['git',*args],cwd=ROOT,stderr=subprocess.DEVNULL).decode().strip()
ADMIN_KIND='admin-approval626/exact-admin-only/1'
ADMIN_BASE='d9d859ed94e513b133123149fd64399bac1f015c'
ADMIN_BASE_TREE='82233d7b474676413db5ae821e136cee3e4089cb'
ADMIN_PRODUCT={'app/admin/index.html','app/admin/actions/common.js','app/admin/domain/schedule.js','app/admin/views/schedule.js','app/admin/actions/schedule.js','app/admin/events/delegated.js','app/admin/schedule-v2-admin.js'}
ADMIN_FILES=ADMIN_PRODUCT|{'scripts/check_notification_oneday626_deployment.py','.github/workflows/deploy-cloudflare-pages-dev.yml','.github/workflows/deploy-cloudflare-pages.yml'}

def admin_contract(contract):
    if contract.get('contract')!=ADMIN_KIND:return False
    need(contract.get('base')==ADMIN_BASE and contract.get('branch')==BRANCH and contract.get('version')==VERSION and contract.get('releaseId')==RELEASE,'ADMIN_CONTRACT')
    need(contract.get('cache')=={'member':645,'coach':619,'adminDraft':30,'adminModules':'20261213-01'},'ADMIN_CACHE')
    need(set(contract.get('files',{}))==ADMIN_FILES and set(contract.get('featureFiles',{}))==ADMIN_FILES-{'app/admin/index.html'}
         and set(contract.get('releasePaths',[]))=={'app/admin/index.html',CONTRACT},'ADMIN_SCOPE')
    need(contract.get('uploads')=={'development':{'member':0,'admin':1},'production':{'member':0,'admin':1}},'ADMIN_UPLOAD_SCOPE')
    need(set(contract.get('baselineIndex',{}))=={'development','production'}
         and all(re.fullmatch('[a-f0-9]{64}',v or '') for v in contract['baselineIndex'].values()),'ADMIN_BASELINE_PIN')
    return True

def admin_source(ci,sha,tree,feature,contract):
    need(admin_contract(contract),'ADMIN_KIND')
    need(git('rev-parse',ADMIN_BASE+'^{tree}')==ADMIN_BASE_TREE
         and digest(subprocess.check_output(['git','show',ADMIN_BASE+':'+CONTRACT],cwd=ROOT))=='5f83de6334bfbce0a354cff23119393c7945214f6ebe3c67cf736305fd5e3111','ADMIN_BASE_SOURCE')
    need(re.fullmatch('[a-f0-9]{40}',sha) and re.fullmatch('[a-f0-9]{40}',feature)
         and git('show','-s','--format=%P',feature)==ADMIN_BASE,'ADMIN_EXACT_TWO_COMMIT_CHAIN')
    need(os.environ.get('GITHUB_REPOSITORY')==REPO and os.environ.get('GITHUB_RUN_ATTEMPT')=='1','ADMIN_REPOSITORY_ATTEMPT')
    need(os.environ.get('TENNISNOTE_CANDIDATE_SHA')==sha and os.environ.get('TENNISNOTE_CANDIDATE_TREE')==tree,'ADMIN_SOURCE_TREE')
    if ci:
        need(os.environ.get('GITHUB_EVENT_NAME')=='pull_request' and os.environ.get('GITHUB_HEAD_REF')==BRANCH
             and os.environ.get('GITHUB_WORKFLOW')=='Tennis Note Public PWA CI','ADMIN_CI_CONTEXT')
    else:
        need(os.environ.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and os.environ.get('GITHUB_REF')=='refs/heads/'+BRANCH and os.environ.get('GITHUB_SHA')==sha,'ADMIN_DISPATCH')
        workflow='deploy-cloudflare-pages-dev.yml' if os.environ.get('TENNISNOTE_ENVIRONMENT')=='development' else 'deploy-cloudflare-pages.yml'
        need(os.environ.get('GITHUB_WORKFLOW_REF')==f'{REPO}/.github/workflows/{workflow}@refs/heads/{BRANCH}','ADMIN_WORKFLOW_REF')
    need(git('rev-parse',feature+'^{tree}')==contract['featureTree'],'ADMIN_FEATURE_TREE')
    need(set(git('diff','--name-only',ADMIN_BASE,feature).splitlines())==set(contract['featureFiles']),'ADMIN_FEATURE_SCOPE')
    need(set(git('diff','--name-only',feature,sha).splitlines())==set(contract['releasePaths']),'ADMIN_CACHE_SCOPE')
    need(set(git('diff','--name-only',ADMIN_BASE,sha).splitlines())==ADMIN_FILES|{CONTRACT},'ADMIN_CUMULATIVE_SCOPE')
    for revision,pins in [(feature,contract['featureFiles']),(sha,contract['files'])]:
        for name,expected in pins.items():
            blob=subprocess.check_output(['git','show',f'{revision}:{name}'],cwd=ROOT)
            need(digest(blob)==expected,'ADMIN_FILE_PIN')
            if revision==sha:need((ROOT/name).read_bytes()==blob,'ADMIN_WORKING_RAW_PIN')
    need(not git('status','--porcelain','--untracked-files=all'),'ADMIN_DIRTY')
    release=json.loads((ROOT/'app/release.json').read_bytes())
    need((release['version'],release['releaseId'])==(VERSION,RELEASE),'ADMIN_FROZEN_RELEASE')
    if not ci and os.environ.get('GITHUB_ENV'):
        with open(os.environ['GITHUB_ENV'],'a',encoding='utf-8') as out:out.write('TENNISNOTE_ADMIN_ONLY=true\n')
    return sha,tree,contract

def admin_preflight(sha,tree,contract,environment,ci):
    if environment=='production':
        github_run(os.environ.get('TENNISNOTE_DEV_RUN',''),sha,'Deploy Tennis Note development sites')
        receipts=[os.environ.get(name,'') for name in ['TENNISNOTE_DEV_UI_RECEIPT_SHA','TENNISNOTE_CLEANUP_RECEIPT_SHA']]
        need(all(re.fullmatch('[a-f0-9]{64}',value) for value in receipts) and len(set(receipts))==2
             and all(value not in set(BASE_EVIDENCE.values())|{'9dc0d511b9b4ef728c968112b128e56c4465c33ee045a4c7f387517b59e67903','0f13941e5523b10a75bc4cb2b21715bf7ea6f9167b251c6ecdc33cc9ddad0f96'} for value in receipts),'ADMIN_FRESH_UI_CLEANUP_ACK')
    roots=artifacts(environment)
    admin=roots[1]
    index=(admin/'index.html').read_text(encoding='utf-8')
    need('schedule-v2-admin.js?v=schedule-v2-30' in index and index.count('admin=20261213-01')==5,'ADMIN_BUILT_CACHE')
    if touch_mode():
        need('./styles.css?v=approval-touch44-dark-01' in index,'TOUCH_BUILT_CACHE')
        source_css=(ROOT/'app/admin/styles.css').read_bytes()
        need(source_css.count(b'../tennis-note-member-app/assets/')==1,'TOUCH_CSS_ASSET_ADAPTER')
        need((admin/'styles.css').read_bytes()==source_css.replace(b'../tennis-note-member-app/assets/',b'./assets/'),'TOUCH_BUILT_CSS_EXACT')
    need(existing._cache_counter((roots[0]/'service-worker.js').read_text(encoding='utf-8'),'tennis-note-member-pwa-')==645
         and existing._cache_counter((roots[0]/'tennis-note-coach-app/service-worker.js').read_text(encoding='utf-8'),'tennis-note-coach-mode-')==619,'ADMIN_MEMBER_CACHE_FROZEN')
    operatorProof=None
    if repair_mode():before,operatorProof=operator_provider_cas(environment,sha)
    else:
        url='https://tennisnote-admin'+('-dev' if environment=='development' else '')+'.pages.dev/index.html'
        request=urllib.request.Request(url,headers={'Cache-Control':'no-cache'})
        with existing._LIVE_READ_OPENER.open(request,timeout=20) as response:
            need(response.status==200 and response.geturl()==url,'ADMIN_BASELINE_URL')
            baseline=response.read()
        need(digest(baseline)==contract['baselineIndex'][environment] and b'schedule-v2-admin.js?v=schedule-v2-29' in baseline,'ADMIN_CURRENT_INDEX_BASELINE')
        before=provider_baseline(environment,portals=('admin',))
    inventory={str(admin.relative_to(ROOT)):{p.relative_to(admin).as_posix():digest(p.read_bytes()) for p in sorted(admin.rglob('*')) if p.is_file()}}
    proof={'source':sha,'tree':tree,'environment':environment,'ci':ci,'providerBefore':before,'rawInventory':inventory,'uploadsAuthorizedPerPortal':{'member':0,'admin':1},'operatorUiAckOnly':True,'automaticRollback':False,'memberNativeFrozenBase':ADMIN_BASE}
    if operatorProof is not None:proof.update(operatorBefore=operatorProof,productSource=active_admin_product(),productCiReused=49122040998,hostedVerified=False)
    if touch_mode():proof['baseProductCiReused']=proof.pop('productCiReused')
    (ROOT/'dist/notification626-preflight.json').write_text(json.dumps(proof,indent=2)+'\n',encoding='utf-8')
    print('PASS exact admin artifact/source/target; member upload budget0; operator UI still required')

def admin_admit_upload(portal,sha,tree,contract,environment):
    need(portal=='admin','ADMIN_MEMBER_UPLOAD_FORBIDDEN')
    need(os.environ.get('TENNISNOTE_ADMIN_ONLY')=='true','ADMIN_WORKFLOW_FLAG')
    root=artifacts(environment)[1]
    proof=json.loads((ROOT/'dist/notification626-preflight.json').read_bytes())
    need(proof['source']==sha and proof['tree']==tree and proof['environment']==environment
         and proof['uploadsAuthorizedPerPortal']=={'member':0,'admin':1},'ADMIN_PREFLIGHT_BINDING')
    current={p.relative_to(root).as_posix():digest(p.read_bytes()) for p in sorted(root.rglob('*')) if p.is_file()}
    need(current==proof['rawInventory'][str(root.relative_to(ROOT))],'ADMIN_RAW_ARTIFACT_DRIFT')
    if repair_mode():
        _,currentProof=operator_provider_cas(environment,sha)
        need(currentProof==proof.get('operatorBefore'),'OPERATOR_PREFLIGHT_PROOF_DRIFT')
    marker=ROOT/'dist/notification626-admin-upload-intent.json'
    need(not marker.exists(),'ADMIN_UPLOAD_INTENT_ALREADY_EXISTS')
    with marker.open('x',encoding='utf-8') as out:json.dump({'source':sha,'tree':tree,'environment':environment,'portal':'admin','rawInventorySha256':digest(json.dumps(current,sort_keys=True,separators=(',',':')).encode()),'intentOnly':True},out)
    print('PASS exact raw administrator artifact; exclusive upload intent1')

def admin_readback_plan(sha,tree,environment):
    roots=artifacts(environment);root=roots[1]
    proof=json.loads((ROOT/'dist/notification626-preflight.json').read_bytes())
    need(proof['source']==sha and proof['tree']==tree and proof['environment']==environment,'ADMIN_PLAN_PREFLIGHT')
    paths=json.loads((ROOT/TOUCH_CONTRACT).read_bytes())['canonicalPaths'][environment] if touch_mode() else sorted(name.removeprefix('app/admin/') for name in ADMIN_PRODUCT)
    checks=[{'portal':'admin','path':name,'sha256':proof['rawInventory'][str(root.relative_to(ROOT))][name]} for name in paths]
    result={'source':sha,'tree':tree,'environment':environment,'checks':checks,'memberUploads':0,'adminUploadsBudget':1,'hostedVerified':False,'operatorReadbackRequired':True,'actualUi':False,'actualDevice':False}
    if repair_mode():
        marker=ROOT/'dist/notification626-admin-upload-intent.json'
        need(marker.is_file(),'OPERATOR_PLAN_INTENT_MISSING')
        result.update(productSource=active_admin_product(),productTree=active_admin_product_tree(),
                      run=os.environ.get('GITHUB_RUN_ID'),uploadIntentSha256=digest(marker.read_bytes()),
                      uploadStepSuccessRequired=True,providerAcceptanceVerifiedByPlan=False,
                      operatorBefore=proof['operatorBefore'],requiredCanonicalChecks=len(paths),
                      productionAllowedByPlan=False)
    (ROOT/'dist/notification626-readback-plan.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
    print('PUBLISH STAGE ONLY; exact administrator canonical'+str(len(paths))+' and owned UI/cleanup ACK pending')


DIAGNOSTIC_INPUT='diagnose-admin-preflight-49122286991'
DIAGNOSTIC_PRODUCT='74894730e3f755264b07128ae2c1de3f38e4b943'
DIAGNOSTIC_PRODUCT_TREE='0605ee09b79c07ce73a6d473842978b6fa92f89c'
DIAGNOSTIC_HELPER='scripts/check_notification_oneday626_deployment.py'
DIAGNOSTIC_CI_WORKFLOW='.github/workflows/tennisnote-public-ci.yml'

def diagnostic_tooling_admission():
    head=git('rev-parse','HEAD')
    need(os.environ.get('GITHUB_REPOSITORY')==REPO and os.environ.get('GITHUB_RUN_ATTEMPT')=='1','DIAGNOSTIC_REPOSITORY_ATTEMPT')
    need(os.environ.get('GITHUB_SHA')==head or os.environ.get('GITHUB_EVENT_NAME')=='pull_request','DIAGNOSTIC_CHECKOUT')
    need(re.fullmatch('[a-f0-9]{40}',head) and git('show','-s','--format=%P',head)==DIAGNOSTIC_PRODUCT
         and git('rev-parse',DIAGNOSTIC_PRODUCT+'^{tree}')==DIAGNOSTIC_PRODUCT_TREE,'DIAGNOSTIC_TOOLING_PARENT')
    need(set(git('diff','--name-only',DIAGNOSTIC_PRODUCT,head).splitlines())=={DIAGNOSTIC_HELPER,DIAGNOSTIC_CI_WORKFLOW},'DIAGNOSTIC_TOOLING_SCOPE')
    for path,expected in [(DIAGNOSTIC_HELPER,'2f1be1524ac12a3b50f805314b5dee4d8800405eb5a17076b7e3d0d6bd4a023c'),
                          (DIAGNOSTIC_CI_WORKFLOW,'e26492aebe70ca10eb7fe42e00e9eebd1c85eacdb055d56adafedc060f88030a')]:
        need(digest(subprocess.check_output(['git','show',DIAGNOSTIC_PRODUCT+':'+path],cwd=ROOT))==expected,'DIAGNOSTIC_PARENT_TOOLING')
        need((ROOT/path).read_bytes()==subprocess.check_output(['git','show',head+':'+path],cwd=ROOT),'DIAGNOSTIC_RAW_TOOLING')
    need(not git('status','--porcelain','--untracked-files=all'),'DIAGNOSTIC_DIRTY')
    return head

def diagnostic_ci_admission():
    head=diagnostic_tooling_admission()
    need(os.environ.get('GITHUB_EVENT_NAME')=='pull_request' and os.environ.get('GITHUB_HEAD_REF')==BRANCH
         and os.environ.get('GITHUB_WORKFLOW')=='Tennis Note Public PWA CI','DIAGNOSTIC_CI_CONTEXT')
    need(os.environ.get('TENNISNOTE_CANDIDATE_SHA')==head and os.environ.get('TENNISNOTE_CANDIDATE_TREE')==git('rev-parse','HEAD^{tree}'),'DIAGNOSTIC_CI_TOOLING_HEAD')
    need(bool(os.environ.get('GITHUB_ENV')),'DIAGNOSTIC_CI_ENV_FILE')
    with open(os.environ['GITHUB_ENV'],'a',encoding='utf-8') as out:out.write('TENNISNOTE_ADMIN_DIAGNOSTIC_ONLY=true\n')
    print('PASS exact diagnostic tooling only; product CI49122040998 reused; unchanged JS syntax skipped')

def diagnostic_admission():
    head=diagnostic_tooling_admission()
    need(os.environ.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and os.environ.get('GITHUB_REF')=='refs/heads/'+BRANCH
         and os.environ.get('GITHUB_WORKFLOW')=='Deploy Tennis Note development sites'
         and os.environ.get('GITHUB_WORKFLOW_REF')==f'{REPO}/.github/workflows/deploy-cloudflare-pages-dev.yml@refs/heads/{BRANCH}'
         and os.environ.get('GITHUB_JOB')=='notification-oneday626-development','DIAGNOSTIC_WORKFLOW')
    need(os.environ.get('TENNISNOTE_ENVIRONMENT')=='development' and os.environ.get('TENNISNOTE_CI_RUN')==DIAGNOSTIC_INPUT,'DIAGNOSTIC_MODE')
    need(os.environ.get('TENNISNOTE_CANDIDATE_SHA')==DIAGNOSTIC_PRODUCT and os.environ.get('TENNISNOTE_CANDIDATE_TREE')==DIAGNOSTIC_PRODUCT_TREE,'DIAGNOSTIC_PRODUCT_INPUT')
    return head

def diagnostic_error(error):
    status=getattr(error,'code',None)
    return {'exceptionClass':type(error).__module__+'.'+type(error).__name__,
            'httpStatus':status if isinstance(status,int) and 100<=status<=599 else None}

def diagnostic_generated_config():
    import build_cloudflare_pages as builder
    captured=[]
    class MemoryTarget:
        def __truediv__(self,name):return self
        @property
        def parent(self):return self
        def mkdir(self,**kwargs):pass
        def write_text(self,value,**kwargs):captured.append(value);return len(value)
    builder.write_browser_config(MemoryTarget())
    need(len(captured)==1,'DIAGNOSTIC_CONFIG_CAPTURE')
    runtime=existing._extract_assignment(captured[0],'window.TENNISNOTE_CONFIG = ',';\n\nwindow.TENNIS_NOTE_PAYMENT_CONFIG')
    payment=existing._extract_assignment(captured[0],'window.TENNIS_NOTE_PAYMENT_CONFIG = ')
    need(runtime.get('environment')=='development' and runtime.get('projectFingerprint')==existing.EXPECTED_DEV_PROJECT_FINGERPRINT
         and existing.project_fingerprint(runtime.get('supabaseUrl',''))==existing.EXPECTED_DEV_PROJECT_FINGERPRINT,'DIAGNOSTIC_CONFIG_TARGET')
    need(payment.get('enabled') is False and payment.get('mode')=='disabled' and payment.get('allowedMethods')==[],'DIAGNOSTIC_CONFIG_FINANCIAL')

def diagnostic_hosted_index():
    contract=json.loads((ROOT/CONTRACT).read_bytes())
    url='https://tennisnote-admin-dev.pages.dev/index.html'
    request=urllib.request.Request(url,headers={'Cache-Control':'no-cache'})
    with existing._LIVE_READ_OPENER.open(request,timeout=20) as response:
        need(response.status==200 and response.geturl()==url,'DIAGNOSTIC_INDEX_URL')
        body=response.read()
    need(digest(body)==contract['baselineIndex']['development'] and b'schedule-v2-admin.js?v=schedule-v2-29' in body,'DIAGNOSTIC_INDEX_BASELINE')

def diagnostic_only():
    tooling=diagnostic_admission()
    result={'schema':'admin626-readonly-preflight-diagnostic/1','failedRun':49122286991,
            'toolingSha':tooling,'productSha':DIAGNOSTIC_PRODUCT,'productTree':DIAGNOSTIC_PRODUCT_TREE,
            'productCi':49122040998,'diagnosticOnly':True,'oldFailureStillUnclassified':True,
            'newBuilds':0,'newCiTests':0,'memberUploads':0,'adminUploads':0,'uploadIntents':0,'stages':[]}
    probes=[('public_ci_run_read',lambda:github_run('49122040998',DIAGNOSTIC_PRODUCT,'Tennis Note Public PWA CI')),
            ('generated_config_in_memory',diagnostic_generated_config),
            ('hosted_admin_index_read',diagnostic_hosted_index),
            ('provider_admin_metadata_read',lambda:provider_baseline('development',portals=('admin',)))]
    for stage,probe in probes:
        entry={'stage':stage}
        try:probe();entry['status']='success'
        except Exception as error:entry.update(status='exception',**diagnostic_error(error))
        result['stages'].append(entry)
        print(json.dumps(entry,separators=(',',':')))
    result['allReadonlyStagesSucceededThisAttempt']=all(item['status']=='success' for item in result['stages'])
    result['artifactGenerationNotRepeated']=True
    result['originalGeneratedDistFilesNotReinspected']=True
    result['originalBuiltArtifactReader']={'status':'NOT_EVALUATED',
        'reasonCode':'ORIGINAL_DIST_NOT_RETAINED_NO_MISSING_FILE_PROBE'}
    result['configProbeBoundary']='SAME_UNCHANGED_CONFIG_PRODUCER_IN_RAM_CURRENT_ENVIRONMENT_ONLY'
    result['oldAndCurrentSecretValueContinuity']='NOT_VERIFIED'
    target=ROOT/'dist/notification626-preflight-diagnostic.json';target.parent.mkdir(parents=True,exist_ok=True)
    with target.open('x',encoding='utf-8') as out:json.dump(result,out,indent=2)
    print('ADMIN626_DIAGNOSTIC_ONLY_COMPLETE_EXPECTED_STOP_NO_UPLOAD')
    # Existing workflow success-dependent build/admit/upload steps must all stay SKIPPED.
    raise SystemExit(78)


# Only the named child of the immutable diagnostic checkpoint can use this mode.
REPAIR_PARENT='fdab6b7fda936e293d60629dabc2cfc4e78aac6d'
REPAIR_PARENT_TREE='3fca78972f6a84688bde9053263a4aca461cd684'
REPAIR_PATHS={DIAGNOSTIC_HELPER,DIAGNOSTIC_CI_WORKFLOW,
              '.github/workflows/deploy-cloudflare-pages-dev.yml',
              '.github/workflows/deploy-cloudflare-pages.yml'}
IDENTITY_INPUT='observe-admin-before-identity-49124759201'
REPAIR_PARENT_PINS={'scripts/check_notification_oneday626_deployment.py': 'a7fa3e95fcd7b4020a831cea15151c548f896ce22140ba52a5bbbafe743a3883', '.github/workflows/tennisnote-public-ci.yml': 'c711d9a9f0745831ae5714ebd763ef93135d0bdd0c76c7b5003b3d92bd788966', '.github/workflows/deploy-cloudflare-pages-dev.yml': '43d4a2571f4cba7496a8e1b380edba49c188d211615bf8345972fa105a7665fe', '.github/workflows/deploy-cloudflare-pages.yml': 'f81740e4ceca12a5615d981973f6aa14771d3d8f36a948d17e0321576d38e2f3'}


# A single reviewed administrator CSS/index child; original product admissions stay intact.
TOUCH_PARENT='baf34d69cb7017fcfda43985113c45ed9f47f685'
TOUCH_PARENT_TREE='6a91ad504d6b792c0d618f2c0f47c0653e6bfcc8'
TOUCH_CONTRACT='tests/fixtures/admin-approval-touch44-source.json'
TOUCH_PATHS={'app/admin/index.html','app/admin/styles.css',DIAGNOSTIC_HELPER,TOUCH_CONTRACT}

def touch_mode():
    return git('show','-s','--format=%P','HEAD')==TOUCH_PARENT

def active_admin_product():
    return git('rev-parse','HEAD') if touch_mode() else DIAGNOSTIC_PRODUCT

def active_admin_product_tree():
    return git('rev-parse','HEAD^{tree}') if touch_mode() else DIAGNOSTIC_PRODUCT_TREE

def active_admin_baseline(environment):
    name=TOUCH_CONTRACT if touch_mode() else CONTRACT
    return json.loads((ROOT/name).read_bytes())['baselineIndex'][environment]

def touch_source(ci=False,fresh=True):
    head=git('rev-parse','HEAD');tree=git('rev-parse','HEAD^{tree}')
    need(touch_mode() and git('rev-parse',TOUCH_PARENT+'^{tree}')==TOUCH_PARENT_TREE,'TOUCH_PARENT')
    need(set(git('diff','--name-only',TOUCH_PARENT,head).splitlines())==TOUCH_PATHS,'TOUCH_SCOPE')
    need(os.environ.get('GITHUB_REPOSITORY')==REPO and os.environ.get('GITHUB_RUN_ATTEMPT')=='1','TOUCH_REPOSITORY_ATTEMPT')
    need(os.environ.get('TENNISNOTE_CANDIDATE_SHA')==head and os.environ.get('TENNISNOTE_CANDIDATE_TREE')==tree,'TOUCH_SOURCE_TREE')
    contract=json.loads((ROOT/TOUCH_CONTRACT).read_bytes())
    need(set(contract)=={'schema','parent','parentTree','files','baselineIndex','baseProduct','baseProductTree','baseContractSha','cache','canonicalPaths','candidateReceiptSha','baseDevCanonicalReceiptSha'},'TOUCH_CONTRACT_KEYS')
    need(contract['schema']=='admin-approval-touch44/exact-admin-only/1' and contract['parent']==TOUCH_PARENT
         and contract['parentTree']==TOUCH_PARENT_TREE and set(contract['files'])==TOUCH_PATHS-{TOUCH_CONTRACT},'TOUCH_CONTRACT_SCOPE')
    need(contract['baseProduct']==DIAGNOSTIC_PRODUCT and contract['baseProductTree']==DIAGNOSTIC_PRODUCT_TREE
         and contract['baseContractSha']=='f838c7764d1619f737b7b342b669da9e6f8d789c3867f9ee16b0e91294d3d5cc'
         and digest((ROOT/CONTRACT).read_bytes())==contract['baseContractSha'],'TOUCH_IMMUTABLE_PRODUCT')
    need(contract['cache']=='approval-touch44-dark-01' and set(contract['baselineIndex'])=={'development','production'}
         and all(re.fullmatch('[a-f0-9]{64}',v or '') for v in contract['baselineIndex'].values()),'TOUCH_BASELINE_CACHE')
    need(contract['canonicalPaths']=={'development':['index.html','styles.css'],
         'production':sorted(name.removeprefix('app/admin/') for name in ADMIN_PRODUCT|{'app/admin/styles.css'})},'TOUCH_CANONICAL_SCOPE')
    for path,pin in contract['files'].items():
        blob=subprocess.check_output(['git','show',head+':'+path],cwd=ROOT)
        need(digest(blob)==pin and (ROOT/path).read_bytes()==blob,'TOUCH_FILE_PIN')
    need((ROOT/TOUCH_CONTRACT).read_bytes()==subprocess.check_output(['git','show',head+':'+TOUCH_CONTRACT],cwd=ROOT)
         and not git('status','--porcelain','--untracked-files=all'),'TOUCH_RAW_CLEAN')
    # Exact parent tree + four-path diff preserves every other client and workflow byte.
    legacy=json.loads((ROOT/CONTRACT).read_bytes());need(admin_contract(legacy),'TOUCH_LEGACY_CONTRACT')
    if ci:
        need(os.environ.get('GITHUB_EVENT_NAME')=='pull_request' and os.environ.get('GITHUB_HEAD_REF')==BRANCH
             and os.environ.get('GITHUB_WORKFLOW')=='Tennis Note Public PWA CI','TOUCH_CI_CONTEXT')
        need(bool(os.environ.get('GITHUB_ENV')),'TOUCH_CI_ENV')
        with open(os.environ['GITHUB_ENV'],'a',encoding='utf-8') as out:out.write('TENNISNOTE_ADMIN_OPERATOR_PROOF_ONLY=true\n')
    else:
        environment=os.environ.get('TENNISNOTE_ENVIRONMENT');need(environment in ['development','production'],'TOUCH_ENVIRONMENT')
        workflow='deploy-cloudflare-pages-dev.yml' if environment=='development' else 'deploy-cloudflare-pages.yml'
        job='notification-oneday626-development' if environment=='development' else 'notification-oneday626-production'
        need(os.environ.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and os.environ.get('GITHUB_REF')=='refs/heads/'+BRANCH
             and os.environ.get('GITHUB_SHA')==head and os.environ.get('GITHUB_JOB')==job
             and os.environ.get('GITHUB_WORKFLOW_REF')==f'{REPO}/.github/workflows/{workflow}@refs/heads/{BRANCH}','TOUCH_WORKFLOW')
        if os.environ.get('TENNISNOTE_CI_RUN')!=IDENTITY_INPUT:
            operator_before(environment,head,fresh=fresh)
            need(bool(os.environ.get('GITHUB_ENV')),'TOUCH_DEPLOY_ENV')
            with open(os.environ['GITHUB_ENV'],'a',encoding='utf-8') as out:out.write('TENNISNOTE_ADMIN_ONLY=true\n')
    return head,tree,legacy

def repair_mode():
    return touch_mode() or git('show','-s','--format=%P','HEAD')==REPAIR_PARENT

def repair_source(ci=False,fresh=True):
    if touch_mode():return touch_source(ci,fresh=fresh)
    head=git('rev-parse','HEAD');tree=git('rev-parse','HEAD^{tree}')
    need(repair_mode() and git('rev-parse',REPAIR_PARENT+'^{tree}')==REPAIR_PARENT_TREE
         and git('show','-s','--format=%P',REPAIR_PARENT)==DIAGNOSTIC_PRODUCT
         and git('rev-parse',DIAGNOSTIC_PRODUCT+'^{tree}')==DIAGNOSTIC_PRODUCT_TREE,'REPAIR_CHAIN')
    need(set(git('diff','--name-only',REPAIR_PARENT,head).splitlines())==REPAIR_PATHS
         and set(git('diff','--name-only',DIAGNOSTIC_PRODUCT,head).splitlines())==REPAIR_PATHS,'REPAIR_SCOPE')
    need(os.environ.get('GITHUB_REPOSITORY')==REPO and os.environ.get('GITHUB_RUN_ATTEMPT')=='1','REPAIR_REPOSITORY_ATTEMPT')
    need(os.environ.get('TENNISNOTE_CANDIDATE_SHA')==head
         and os.environ.get('TENNISNOTE_CANDIDATE_TREE')==tree,'REPAIR_SOURCE_TREE')
    for path,pin in REPAIR_PARENT_PINS.items():
        need(digest(subprocess.check_output(['git','show',REPAIR_PARENT+':'+path],cwd=ROOT))==pin,'REPAIR_PARENT_PIN')
        need((ROOT/path).read_bytes()==subprocess.check_output(['git','show',head+':'+path],cwd=ROOT),'REPAIR_RAW_PIN')
    need(not git('status','--porcelain','--untracked-files=all'),'REPAIR_DIRTY')
    if ci:
        need(os.environ.get('GITHUB_EVENT_NAME')=='pull_request' and os.environ.get('GITHUB_HEAD_REF')==BRANCH
             and os.environ.get('GITHUB_WORKFLOW')=='Tennis Note Public PWA CI','REPAIR_CI_CONTEXT')
    else:
        environment=os.environ.get('TENNISNOTE_ENVIRONMENT')
        need(environment in ['development','production'],'REPAIR_ENVIRONMENT')
        workflow='deploy-cloudflare-pages-dev.yml' if environment=='development' else 'deploy-cloudflare-pages.yml'
        job='notification-oneday626-development' if environment=='development' else 'notification-oneday626-production'
        need(os.environ.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and os.environ.get('GITHUB_REF')=='refs/heads/'+BRANCH
             and os.environ.get('GITHUB_SHA')==head and os.environ.get('GITHUB_JOB')==job
             and os.environ.get('GITHUB_WORKFLOW_REF')==f'{REPO}/.github/workflows/{workflow}@refs/heads/{BRANCH}','REPAIR_WORKFLOW')
    contract=json.loads((ROOT/CONTRACT).read_bytes())
    need(admin_contract(contract),'REPAIR_PRODUCT_CONTRACT')
    # Exact product tree plus cumulative four-tooling-path diff freezes every client byte.
    need(digest((ROOT/CONTRACT).read_bytes())=='f838c7764d1619f737b7b342b669da9e6f8d789c3867f9ee16b0e91294d3d5cc','REPAIR_CONTRACT_PIN')
    if ci:
        need(bool(os.environ.get('GITHUB_ENV')),'REPAIR_CI_ENV')
        with open(os.environ['GITHUB_ENV'],'a',encoding='utf-8') as out:out.write('TENNISNOTE_ADMIN_OPERATOR_PROOF_ONLY=true\n')
    elif os.environ.get('TENNISNOTE_CI_RUN')!=IDENTITY_INPUT:
        operator_before(environment,head,fresh=fresh) # Readback preserves an expired before-proof without authorizing a new upload.
        need(bool(os.environ.get('GITHUB_ENV')),'REPAIR_DEPLOY_ENV')
        with open(os.environ['GITHUB_ENV'],'a',encoding='utf-8') as out:out.write('TENNISNOTE_ADMIN_ONLY=true\n')
    return head,tree,contract

def provider_admin_identity(environment):
    account=os.environ.get('CLOUDFLARE_ACCOUNT_ID','');token=os.environ.get('CLOUDFLARE_API_TOKEN','')
    fp=os.environ.get('EXPECTED_CLOUDFLARE_ACCOUNT_FINGERPRINT','')
    need(re.fullmatch('[a-f0-9]{32}',account) and token and digest(account.encode())==fp
         and fp=='fd57258a013e5a429b7b44b17393b83b4e0a8abe4427ed32fdabdd244f80f244','REPAIR_PROVIDER_ACCOUNT')
    need(environment in ['development','production'],'REPAIR_IDENTITY_ENV')
    name='tennisnote-admin'+('-dev' if environment=='development' else '')
    rows=existing.cloudflare_get(account,token,'pages/projects/'+name+'/deployments?env=production&per_page=1').get('result',[])
    need(len(rows)==1 and rows[0].get('latest_stage',{}).get('status')=='success'
         and rows[0].get('environment')=='production','REPAIR_IDENTITY_STATUS')
    value=rows[0].get('id','')
    need(re.fullmatch('[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}',value),'REPAIR_FULL_DEPLOYMENT_ID')
    return {'project':name,'id':value}

def identity_only():
    from datetime import datetime,timezone
    head,tree,_=repair_source()
    need(os.environ.get('TENNISNOTE_CI_RUN')==IDENTITY_INPUT
         and not os.environ.get('TENNISNOTE_ADMIN_BEFORE_PROOF',''),'REPAIR_IDENTITY_SELECTOR')
    environment=os.environ['TENNISNOTE_ENVIRONMENT']
    result={'schema':'admin626-before-identity/1','toolingSha':head,'toolingTree':tree,
            'productSha':active_admin_product(),'environment':environment,'run':os.environ.get('GITHUB_RUN_ID'),
            'httpBudget':1,'builds':0,'uploadIntents':0,'memberUploads':0,'adminUploads':0,'hostedVerified':False}
    try:
        result['identity']=provider_admin_identity(environment);result['status']='observed'
    except Exception as error:
        result.update(status='unknown',**diagnostic_error(error))
    result['observedAt']=datetime.now(timezone.utc).isoformat()
    target=ROOT/'dist/notification626-before-identity.json';target.parent.mkdir(parents=True,exist_ok=True)
    with target.open('x',encoding='utf-8') as out:json.dump(result,out,indent=2)
    print('ADMIN626_IDENTITY_ONLY_COMPLETE_EXPECTED_STOP_NO_UPLOAD')
    raise SystemExit(78)

def operator_before(environment,head,fresh=True):
    from datetime import datetime,timezone
    try:proof=json.loads(os.environ.get('TENNISNOTE_ADMIN_BEFORE_PROOF',''))
    except (ValueError,TypeError):raise RuntimeError('NOTIFICATION626_OPERATOR_PROOF_JSON') from None
    keys={'schema','environment','toolingSha','productSha','indexSha256','deploymentId','identityRun',
          'identityReceiptSha','operatorReceiptSha','observedAt','notAfter','devHostedReceiptSha'}
    need(isinstance(proof,dict) and set(proof)==keys,'OPERATOR_PROOF_KEYS')
    need(proof['schema']=='admin626-operator-before/1' and proof['environment']==environment
         and proof['toolingSha']==head and proof['productSha']==active_admin_product(),'OPERATOR_PROOF_CONTEXT')
    baseline=active_admin_baseline(environment)
    need(proof['indexSha256']==baseline,'OPERATOR_INDEX_EXACT_BASELINE')
    need(re.fullmatch('[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}',proof['deploymentId'] or '')
         and re.fullmatch('[1-9][0-9]{6,}',proof['identityRun'] or ''),'OPERATOR_IDENTITY_BINDING')
    receipts=[proof['identityReceiptSha'],proof['operatorReceiptSha']]
    if environment=='production':receipts.append(proof['devHostedReceiptSha'])
    else:need(proof['devHostedReceiptSha'] is None,'OPERATOR_DEV_PROOF_SCOPE')
    need(all(isinstance(v,str) and re.fullmatch('[a-f0-9]{64}',v) and v!='0'*64 for v in receipts)
         and len(set(receipts))==len(receipts),'OPERATOR_RECEIPT_ACK')
    try:
        observed=datetime.fromisoformat(proof['observedAt'].replace('Z','+00:00'))
        deadline=datetime.fromisoformat(proof['notAfter'].replace('Z','+00:00'))
        need(observed.utcoffset() is not None and deadline.utcoffset() is not None,'OPERATOR_TIMEZONE')
        now=datetime.now(timezone.utc)
        need(0<(deadline-observed).total_seconds()<=600,'OPERATOR_TIME_WINDOW')
        if fresh:need(0<=(now-observed).total_seconds()<=600 and now<deadline,'OPERATOR_PROOF_EXPIRED')
    except (ValueError,TypeError,AttributeError):raise RuntimeError('NOTIFICATION626_OPERATOR_PROOF_TIME') from None
    # Hash strings are operator ACKs, not local-file content verification by the runner.
    return proof

def operator_provider_cas(environment,head):
    proof=operator_before(environment,head)
    identity=provider_admin_identity(environment)
    need(identity['id']==proof['deploymentId'],'OPERATOR_DEPLOYMENT_DRIFT')
    return {identity['project']:{'id':identity['id']}},proof


def correction_contract(contract):
    if contract.get('contract')!=CORRECTION_KIND:return False
    need(contract.get('base')==CORRECTION_BASE and contract.get('priorDevRun')==49085390310
        and contract.get('priorRunConclusion')=='failure' and contract.get('operatorEvidence')==BASE_EVIDENCE,'CORRECTION_BASE_EVIDENCE')
    need(set(contract['files'])==CORRECTION_PATHS and set(contract['releasePaths'])=={'app/tennis-note-coach-app/service-worker.js',CONTRACT}
        and set(contract['featureFiles'])==CORRECTION_PATHS-{'app/tennis-note-coach-app/service-worker.js'},'CORRECTION_SCOPE')
    need(contract.get('cache')=={'member':645,'coach':619},'CORRECTION_CACHE')
    original=subprocess.check_output(['git','show',CORRECTION_BASE+':'+CONTRACT],cwd=ROOT)
    need(digest(original)=='4fcce46e1289c7b8ed9f7d205c3bec1692a143e258e8b626b3edf299ffc06563'
        and git('rev-parse',CORRECTION_BASE+'^{tree}')=='111826b638aac738dc195d88842993036a19b93d'
        and git('show','-s','--format=%P',CORRECTION_BASE)=='51db0f39de87ac98005bcf763550bf5618ad03b0'
        and git('show','-s','--format=%P','51db0f39de87ac98005bcf763550bf5618ad03b0')==BASE,'CORRECTION_ORIGINAL_CHAIN')
    return True

def correction_dev_baseline(candidate,member_cache,coach_cache,states):
    need((member_cache,coach_cache)==(645,619) and len(states)==2,'CORRECTION_CACHE_DELTA')
    need(all(state['release']==candidate and state['member_cache']==645 and state['coach_cache']==618 for state in states),'CORRECTION_CURRENT_BASELINE')

def source(ci=False):
    if repair_mode():return repair_source(ci,fresh=sys.argv[1:2]!=['--readback'])
    sha=git('rev-parse','HEAD');tree=git('rev-parse','HEAD^{tree}')
    feature=git('show','-s','--format=%P',sha)
    contract=json.loads((ROOT/CONTRACT).read_bytes())
    if contract.get('contract')==ADMIN_KIND:return admin_source(ci,sha,tree,feature,contract)
    correction=correction_contract(contract)
    exact_base=CORRECTION_BASE if correction else BASE
    need(re.fullmatch('[a-f0-9]{40}',sha) and re.fullmatch('[a-f0-9]{40}',feature)
        and git('show','-s','--format=%P',feature)==exact_base,'EXACT_TWO_COMMIT_CHAIN')
    need(os.environ.get('GITHUB_REPOSITORY')==REPO,'REPOSITORY')
    need(os.environ.get('GITHUB_RUN_ATTEMPT')=='1','RUN_ATTEMPT')
    need(os.environ.get('TENNISNOTE_CANDIDATE_SHA')==sha,'SOURCE_SHA')
    need(os.environ.get('TENNISNOTE_CANDIDATE_TREE')==tree,'SOURCE_TREE')
    if ci:
        need(os.environ.get('GITHUB_EVENT_NAME')=='pull_request' and os.environ.get('GITHUB_HEAD_REF')==BRANCH,'CI_CONTEXT')
        need(os.environ.get('GITHUB_WORKFLOW')=='Tennis Note Public PWA CI','CI_WORKFLOW')
    else:
        need(os.environ.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and os.environ.get('GITHUB_REF')=='refs/heads/'+BRANCH,'DISPATCH')
        need(os.environ.get('GITHUB_SHA')==sha,'CHECKOUT')
        workflow='deploy-cloudflare-pages-dev.yml' if os.environ.get('TENNISNOTE_ENVIRONMENT')=='development' else 'deploy-cloudflare-pages.yml'
        need(os.environ.get('GITHUB_WORKFLOW_REF')==f'{REPO}/.github/workflows/{workflow}@refs/heads/{BRANCH}','WORKFLOW_REF')
    need(contract['base']==exact_base and contract['branch']==BRANCH and contract['version']==VERSION and contract['releaseId']==RELEASE,'CONTRACT')
    need(git('rev-parse',feature+'^{tree}')==contract['featureTree'],'FEATURE_TREE')
    need(set(git('diff','--name-only',exact_base,feature).splitlines())==set(contract['featureFiles']),'FEATURE_SCOPE')
    need(set(git('diff','--name-only',feature,sha).splitlines())==set(contract['releasePaths']),'RELEASE_SCOPE')
    for name,expected in contract['featureFiles'].items():
        blob=subprocess.check_output(['git','show',f'{feature}:{name}'],cwd=ROOT)
        need(digest(blob)==expected,'FEATURE_FILE_PIN')
    changed=set(git('diff','--name-only',exact_base,sha).splitlines())
    need(changed==set(contract['files'])|{CONTRACT},'SCOPE')
    for name,expected in contract['files'].items():
        blob=subprocess.check_output(['git','show',f'{sha}:{name}'],cwd=ROOT)
        need(digest(blob)==expected and (ROOT/name).read_bytes()==blob,'FILE_PIN')
    need(not git('status','--porcelain','--untracked-files=all'),'DIRTY')
    release=json.loads((ROOT/'app/release.json').read_bytes())
    need((release['version'],release['releaseId'])==(VERSION,RELEASE),'RELEASE')
    if not ci and correction and os.environ.get('GITHUB_ENV'):
        with open(os.environ['GITHUB_ENV'],'a',encoding='utf-8') as out:out.write('TENNISNOTE_CORRECTION_MEMBER_ONLY=true\n')
    return sha,tree,contract

def github_run(run_id,sha,workflow_name):
    need(re.fullmatch('[1-9][0-9]{6,}',run_id or ''),'RUN_ID')
    def get(path):
        # This public repository exposes run metadata read-only. No added token
        # scope, runner permission, private artifact or response body is exported.
        request=urllib.request.Request('https://api.github.com/repos/'+REPO+path,headers={'Accept':'application/vnd.github+json','User-Agent':'TennisNote-626-source-admission'})
        with existing._LIVE_READ_OPENER.open(request,timeout=20) as response:return json.load(response)
    run=get('/actions/runs/'+run_id)
    need(run.get('head_sha')==sha and run.get('name')==workflow_name and run.get('status')=='completed' and run.get('conclusion')=='success','RUN_NOT_EXACT_SUCCESS')
    need(run.get('repository',{}).get('full_name')==REPO and run.get('run_attempt')==1,'RUN_REPOSITORY_ATTEMPT')
    return {'runId':run_id,'headSha':sha,'conclusion':'success','attempt':1}

def artifacts(environment):
    suffix='-dev' if environment=='development' else ''
    roots=[ROOT/f'dist/member{suffix}',ROOT/f'dist/admin{suffix}']
    expected_fp=existing.EXPECTED_DEV_PROJECT_FINGERPRINT if environment=='development' else '3b5646933760625e785b2bffbb463032add55c53f7ae85a98eb58ba9550e0a9a'
    for root in roots:
        release=json.loads((root/'release.json').read_bytes());need((release['version'],release['releaseId'])==(VERSION,RELEASE),'BUILT_RELEASE')
        config=(root/'shared/config.local.js').read_text(encoding='utf-8')
        runtime=existing._extract_assignment(config,'window.TENNISNOTE_CONFIG = ',';\n\nwindow.TENNIS_NOTE_PAYMENT_CONFIG')
        payment=existing._extract_assignment(config,'window.TENNIS_NOTE_PAYMENT_CONFIG = ')
        need(runtime.get('environment')==environment and runtime.get('projectFingerprint')==expected_fp and existing.project_fingerprint(runtime.get('supabaseUrl',''))==expected_fp,'BUILT_TARGET')
        if environment=='development':need(payment.get('enabled') is False and payment.get('mode')=='disabled' and payment.get('allowedMethods')==[],'DEV_FINANCIAL_GATE')
    return roots

def provider_baseline(environment,portals=('app','admin')):
    account=os.environ.get('CLOUDFLARE_ACCOUNT_ID','');token=os.environ.get('CLOUDFLARE_API_TOKEN','')
    fp=os.environ.get('EXPECTED_CLOUDFLARE_ACCOUNT_FINGERPRINT','')
    need(re.fullmatch('[a-f0-9]{32}',account) and token and digest(account.encode())==fp,'PROVIDER_ACCOUNT')
    dev=environment=='development';result={}
    for portal in portals:
        name='tennisnote-'+portal+('-dev' if dev else '');domain=name+'.pages.dev'
        item=existing.cloudflare_get(account,token,'pages/projects/'+name).get('result',{})
        need(item.get('name')==name and item.get('subdomain')==domain and domain in item.get('domains',[]) and item.get('production_branch')==('dev' if dev else 'main'),'PROVIDER_TARGET')
        other='tennisnote-'+portal+('' if dev else '-dev')+'.pages.dev';need(other not in item.get('domains',[]),'PROVIDER_DOMAIN_CROSSOVER')
        rows=existing.cloudflare_get(account,token,'pages/projects/'+name+'/deployments?env=production&per_page=1').get('result',[])
        need(len(rows)==1 and rows[0].get('latest_stage',{}).get('status')=='success','PROVIDER_BASELINE')
        result[name]={'id':rows[0]['id'],'url':rows[0]['url'],'source':rows[0].get('deployment_trigger',{}).get('metadata',{}).get('commit_hash')}
    return result

def preflight():
    sha,tree,contract=source();correction=correction_contract(contract);environment=os.environ.get('TENNISNOTE_ENVIRONMENT');need(environment in ['development','production'],'ENVIRONMENT')
    ci=github_run(os.environ.get('TENNISNOTE_CI_RUN',''),sha,'Tennis Note Public PWA CI')
    if admin_contract(contract):return admin_preflight(sha,tree,contract,environment,ci)
    if environment=='production':
        github_run(os.environ.get('TENNISNOTE_DEV_RUN',''),sha,'Deploy Tennis Note development sites')
        need(all(re.fullmatch('[a-f0-9]{64}',os.environ.get(name,'')) for name in ['TENNISNOTE_DEV_UI_RECEIPT_SHA','TENNISNOTE_CLEANUP_RECEIPT_SHA']),'DEV_UI_CLEANUP_ACK')
        if correction:
            need(os.environ.get('TENNISNOTE_CLEANUP_RECEIPT_SHA')==BASE_EVIDENCE['ROOT-DEV-ONE-DAY-CLEANUP-RESULT.json'],'CORRECTION_CLEANUP_ACK')
            need(os.environ.get('TENNISNOTE_DEV_UI_RECEIPT_SHA') not in BASE_EVIDENCE.values(),'CORRECTION_FRESH_DELTA_ACK')
    roots=artifacts(environment)
    candidate=json.loads((roots[0]/'release.json').read_bytes())
    member_cache=existing._cache_counter((roots[0]/'service-worker.js').read_text(encoding='utf-8'),'tennis-note-member-pwa-')
    coach_cache=existing._cache_counter((roots[0]/'tennis-note-coach-app/service-worker.js').read_text(encoding='utf-8'),'tennis-note-coach-mode-')
    if environment=='development':
        states=existing.read_live_dev_states(sha)
        if correction:correction_dev_baseline(candidate,member_cache,coach_cache,states)
        else:
            existing.verify_monotonic_release(candidate,member_cache,coach_cache,states)
            need(all(existing._numeric_version(candidate['version'],'candidate')>existing._numeric_version(state['release']['version'],'current')
                and member_cache>state['member_cache'] and coach_cache>state['coach_cache'] for state in states),'DEV_ALREADY_DEPLOYED_OR_CACHE_NOT_FORWARD')
    else:
        import check_production_release_order as order
        dev_member=existing._http_read('member_release',sha);dev_admin=existing._http_read('admin_release',sha)
        prod_member=existing._http_read('production_member_release',sha);prod_admin=existing._http_read('production_admin_release',sha)
        # This named continuation promotes the *same* reviewed 626 source,
        # exact DEV release, successful DEV run and operator UI/cleanup receipts.
        # The unrelated historical "DEV version must be greater" mode is intact.
        built=order.pair(candidate,json.loads((roots[1]/'release.json').read_bytes()),'built_pair_mismatch')
        dev_release=order.pair(dev_member,dev_admin,'dev_pair_mismatch')
        prod_release=order.pair(prod_member,prod_admin,'prod_pair_mismatch')
        need(order.release_digest(candidate)==order.release_digest(dev_member) and built==dev_release,'EXACT_DEV_RELEASE')
        need(built[0]>prod_release[0] and built[1]>prod_release[1] and built[2]>=prod_release[2],'PRODUCTION_NOT_FORWARD')
    baseline=provider_baseline(environment)
    # Generated once on Linux from the exact checked-out source. No Windows
    # generated inventory or global CRLF normalization is used for raw uploads.
    inventory={str(root.relative_to(ROOT)):{str(p.relative_to(root)):digest(p.read_bytes()) for p in sorted(root.rglob('*')) if p.is_file()} for root in roots}
    proof={'source':sha,'tree':tree,'environment':environment,'ci':ci,'providerBefore':baseline,'rawInventory':inventory,'uploadsAuthorizedPerPortal':1,'automaticRollback':False}
    (ROOT/'dist/notification626-preflight.json').write_text(json.dumps(proof,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({'source':sha,'tree':tree,'environment':environment,'preflightSha256':digest((ROOT/'dist/notification626-preflight.json').read_bytes())}))

def admit_upload(portal):
    sha,tree,_=source();environment=os.environ['TENNISNOTE_ENVIRONMENT']
    contract=json.loads((ROOT/CONTRACT).read_bytes())
    if admin_contract(contract):return admin_admit_upload(portal,sha,tree,contract,environment)
    roots=artifacts(environment);proof=json.loads((ROOT/'dist/notification626-preflight.json').read_bytes())
    need(not (correction_contract(contract) and environment=='development' and portal=='admin'),'CORRECTION_DEV_ADMIN_UPLOAD_FORBIDDEN')
    need(proof['source']==sha and proof['tree']==tree and proof['environment']==environment,'UPLOAD_PREFLIGHT_BINDING')
    root=roots[0 if portal=='member' else 1]
    current={str(p.relative_to(root)):digest(p.read_bytes()) for p in sorted(root.rglob('*')) if p.is_file()}
    need(current==proof['rawInventory'][str(root.relative_to(ROOT))],'RAW_ARTIFACT_DRIFT')
    marker=ROOT/f'dist/notification626-{portal}-upload-intent.json'
    need(not marker.exists(),'UPLOAD_INTENT_ALREADY_EXISTS')
    with marker.open('x',encoding='utf-8') as out:json.dump({'source':sha,'tree':tree,'environment':environment,'portal':portal,'rawInventorySha256':digest(json.dumps(current,sort_keys=True,separators=(',',':')).encode()),'intentOnly':True},out)
    print('PASS exact raw '+portal+' artifact; upload intent1')

def readback():
    sha,tree,contract=source();environment=os.environ['TENNISNOTE_ENVIRONMENT']
    if admin_contract(contract):return admin_readback_plan(sha,tree,environment)
    roots=artifacts(environment)
    proof=json.loads((ROOT/'dist/notification626-preflight.json').read_bytes());need(proof['source']==sha and proof['tree']==tree,'PREFLIGHT_SOURCE')
    dev=environment=='development';checks=[]
    contract=json.loads((ROOT/CONTRACT).read_bytes())
    if correction_contract(contract):
        selected=[['tennis-note-coach-app/domain/lessons.js','tennis-note-coach-app/domain/schedule.js','tennis-note-coach-app/service-worker.js'],[]] if dev else [['release.json','shared/tennisnote-native-push.js','shared/tennisnote-one-day-feedback.js','data/push.js','tennis-note-coach-app/domain/lessons.js','tennis-note-coach-app/domain/schedule.js','tennis-note-coach-app/service-worker.js','tennis-note-coach-app/data/push.js'],['release.json','shared/tennisnote-one-day-feedback.js','schedule-v2-admin.js']]
        for portal,root,paths in zip(['app','admin'],roots,selected):
            for name in paths:checks.append({'portal':portal,'path':name,'sha256':proof['rawInventory'][str(root.relative_to(ROOT))][name]})
        result={'source':sha,'tree':tree,'environment':environment,'checks':checks,'operatorReadbackRequired':True,'hostedVerified':False,'actualUi':False,'actualDevice':False,'oldFailedRun':49085390310,'oldRunConclusion':'failure','baseEvidence':BASE_EVIDENCE}
        (ROOT/'dist/notification626-readback-plan.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
        print('PUBLISH STAGE ONLY; exact operator raw readback pending; no HTTP retry')
        return
    selected=[['release.json','shared/tennisnote-native-push.js','shared/tennisnote-one-day-feedback.js','shared/tennisnote-ui-foundation.css','data/push.js','tennis-note-coach-app/views/schedule.js','tennis-note-coach-app/data/push.js'],['release.json','shared/tennisnote-one-day-feedback.js','shared/tennisnote-ui-foundation.css','schedule-v2-admin.js']]
    for portal,root,paths in zip(['app','admin'],roots,selected):
        for name in paths:
            url='https://tennisnote-'+portal+('-dev' if dev else '')+'.pages.dev/'+name+'?notification626='+sha
            request=urllib.request.Request(url,headers={'Cache-Control':'no-cache'})
            with existing._LIVE_READ_OPENER.open(request,timeout=20) as response:body=response.read()
            expected=proof['rawInventory'][str(root.relative_to(ROOT))][name]
            need(digest(body)==expected,'HOSTED_RAW_READBACK')
            checks.append({'portal':portal,'path':name,'sha256':expected})
    (ROOT/'dist/notification626-readback.json').write_text(json.dumps({'source':sha,'tree':tree,'environment':environment,'checks':checks,'actualUi':False,'actualDevice':False},indent=2)+'\n',encoding='utf-8')
    print(json.dumps({'hostedRawChecks':len(checks),'uiVerified':False,'deviceVerified':False}))

if __name__=='__main__':
    try:
        need(len(sys.argv)==2,'ARGUMENT')
        if os.environ.get('TENNISNOTE_CI_RUN')==IDENTITY_INPUT:
            need(sys.argv[1]=='--source-only','REPAIR_IDENTITY_COMMAND')
            identity_only()
        if os.environ.get('TENNISNOTE_CI_RUN')==DIAGNOSTIC_INPUT:
            need(sys.argv[1]=='--source-only','DIAGNOSTIC_COMMAND')
            diagnostic_only()
        if sys.argv[1]=='--ci' and repair_mode():repair_source(ci=True);print('PASS exact operator-proof tooling; unchanged product checks reused')
        elif sys.argv[1]=='--ci' and git('show','-s','--format=%P','HEAD')==DIAGNOSTIC_PRODUCT:diagnostic_ci_admission()
        elif sys.argv[1]=='--ci':source(ci=True);print('PASS exact 626 source; old Core/Browser not rerun')
        elif sys.argv[1]=='--source-only':source();print('PASS exact 626 dispatch/source/tree')
        elif sys.argv[1]=='--live-preflight':preflight()
        elif sys.argv[1]=='--admit-member-upload':admit_upload('member')
        elif sys.argv[1]=='--admit-admin-upload':admit_upload('admin')
        elif sys.argv[1]=='--readback':readback()
        else:raise RuntimeError('NOTIFICATION626_ARGUMENT')
    except Exception as error:
        tag=str(error) if isinstance(error,RuntimeError) and str(error).startswith('NOTIFICATION626_') else 'NOTIFICATION626_FAILED_UNCLASSIFIED'
        print('FAIL '+tag);raise SystemExit(1) from None
