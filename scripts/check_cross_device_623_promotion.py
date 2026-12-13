"""Exact support-only successor to the reviewed and CI-passed web623 source.
No build, upload, write API, auth settings or general ancestry admission.
"""
from pathlib import Path
import argparse,hashlib,importlib.util,json,os,re,subprocess
from urllib.request import Request,urlopen
ROOT=Path(__file__).resolve().parents[1]
SOURCE='82b97e85f86b5c6ddb14a89cdde5e9680d766a36'
SOURCE_TREE='216241a0547fa2d61ef8ed926eaf72da6db6f081'
BASE='e09fff0bd37f483f475d697c20d75c0839660141'
BRANCH='codex/tennisnote-cross-device-remediation-publication-20261211'
REPO='leisurewang0827/tennis-note-public'
TITLE='Release Tennis Note web 1.0.623'
REL='release-sources/tennisnote-cross-device-remediation/production-promotion-admission.json'
REPAIR_SHA='88c061e3b4790921e92a5c0da924e880501250baa3761b9083085f75292a3e7e'
def need(ok,tag):
    if not ok:raise ValueError(tag)
def sha(raw):return hashlib.sha256(raw).hexdigest()
def exact(s):return isinstance(s,str) and re.fullmatch('[a-f0-9]{40}',s) is not None
def git(*args):return subprocess.check_output(['git',*args],cwd=ROOT,stderr=subprocess.DEVNULL)
def blob(rev,path):return git('show',rev+':'+path)
def parents(rev):return git('show','-s','--format=%P',rev).decode().strip().split()
def tree(rev,path=None):return git('rev-parse',rev+(':'+path if path else '^{tree}')).decode().strip()
def api(path):
    need(path in ('actions/runs/48728135475','pulls/287') or re.fullmatch(r'actions/workflows/tennisnote-public-ci\.yml/runs\?head_sha=[a-f0-9]{40}&event=pull_request&per_page=20',path),'api_path_changed')
    request=Request('https://api.github.com/repos/'+REPO+'/'+path,headers={'Accept':'application/vnd.github+json','User-Agent':'TennisNote-exact-source-admission'})
    with urlopen(request,timeout=24) as response:
        need(response.status==200 and response.geturl()==request.full_url,'api_response_changed')
        raw=response.read(2000001);need(len(raw)<=2000000,'api_response_size')
    return json.loads(raw)
def verify_ci(run):
    need(run.get('id')==48728135475 and run.get('head_sha')==SOURCE and run.get('head_branch')==BRANCH and run.get('event')=='pull_request' and run.get('run_attempt')==1 and run.get('status')=='completed' and run.get('conclusion')=='success' and run.get('name')=='Tennis Note Public PWA CI','reviewed_ci_changed')
    need(run.get('repository',{}).get('full_name')==REPO,'reviewed_ci_repository')
def verify_support_ci(payload,candidate):
    need(exact(candidate) and payload.get('total_count')==1 and len(payload.get('workflow_runs',[]))==1,'support_ci_ambiguous')
    run=payload['workflow_runs'][0]
    need(type(run.get('id')) is int and run['id']>0 and run.get('head_sha')==candidate and run.get('head_branch')==BRANCH and run.get('event')=='pull_request' and run.get('run_attempt')==1 and run.get('status')=='completed' and run.get('conclusion')=='success' and run.get('name')=='Tennis Note Public PWA CI' and run.get('repository',{}).get('full_name')==REPO,'support_ci_not_success')
    need([p.get('number') for p in run.get('pull_requests',[])]==[287],'support_ci_pr_binding')
    return run['id']
def once(text,before,after):
    need(text.count(before)==1,'support_anchor');return text.replace(before,after,1)
def verify_support_structure(candidate,expected):
    need(exact(candidate),'candidate_unknown')
    raw=(ROOT/REL).read_bytes();need(sha(raw)==expected,'support_contract_hash');c=json.loads(raw)
    need(c['schema']=='cross-device-web623-production-promotion/1' and c['source']==SOURCE and c['sourceTree']==SOURCE_TREE and c['publicationBase']==BASE,'support_contract_source')
    need(tree(SOURCE)==SOURCE_TREE and parents(candidate)==[SOURCE],'support_parent')
    need(tree(candidate,'app')==tree(SOURCE,'app'),'product_tree_changed')
    need(set(git('diff','--name-only','--no-renames',SOURCE,candidate).decode().splitlines())==set(c['supportPaths']),'support_scope')
    need(blob(candidate,REL)==raw,'contract_blob_changed')
    for path,h in c['supportFiles'].items():need(sha(blob(candidate,path))==h,'support_file_changed')
    for path,row in c['workflowPatches'].items():
        before=blob(SOURCE,path);need(sha(before)==row['beforeSha256'],'workflow_preimage')
        result=before.decode()
        for delta in row['patches']:result=once(result,delta['before'],delta['after'].replace('PROMOTION_CONTRACT_SHA',expected))
        need(blob(candidate,path)==result.encode(),'workflow_delta')
    return c
def verify_support(candidate,expected):
    c=verify_support_structure(candidate,expected)
    # Reuse structural source admission, not the old failed Core/log download.
    spec=importlib.util.spec_from_file_location('reviewed_repair',ROOT/'scripts/check_cross_device_ci_repair.py')
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    module.verify(SOURCE,REPAIR_SHA,check_prior=False)
    return c
def verify_pr(event,head):
    pr=event['pull_request'];candidate=pr['head']['sha']
    need(pr['number']==287 and pr['title']==TITLE and pr['base']['ref']=='main' and pr['base']['sha']==BASE and pr['base']['repo']['full_name']==REPO and pr['head']['ref']==BRANCH and pr['head']['repo']['full_name']==REPO,'pr_identity')
    need(parents(head)==[BASE,candidate] and tree(head)==tree(candidate),'merge_checkout')
    return candidate
def verify_main(event,head,pr):
    need(event['before']==BASE and event['after']==head and event['ref']=='refs/heads/main' and event['head_commit']['message'].split('\n',1)[0]==TITLE,'main_event')
    need(pr.get('number')==287 and pr.get('merged') is True and pr.get('merge_commit_sha')==head and pr.get('title')==TITLE and pr['base']['ref']=='main' and pr['base']['repo']['full_name']==REPO and pr['head']['ref']==BRANCH and pr['head']['repo']['full_name']==REPO,'merged_pr')
    candidate=pr['head']['sha']
    need(exact(candidate) and parents(head)==[BASE] and tree(head)==tree(candidate),'squash_tree_or_parent')
    return candidate
def main():
    p=argparse.ArgumentParser();p.add_argument('--mode',choices=['ci','deploy'],required=True);p.add_argument('--contract-sha',required=True);a=p.parse_args()
    need(os.environ.get('GITHUB_REPOSITORY')==REPO and os.environ.get('GITHUB_RUN_ATTEMPT')=='1','execution_repository_or_attempt')
    head=git('rev-parse','HEAD').decode().strip();need(head==os.environ.get('GITHUB_SHA'),'execution_checkout')
    event=json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text(encoding='utf-8'))
    if os.environ.get('GITHUB_EVENT_NAME')=='pull_request':
        need(a.mode=='ci' and os.environ.get('GITHUB_WORKFLOW')=='Tennis Note Public PWA CI' and os.environ.get('GITHUB_REF')=='refs/pull/287/merge','pr_workflow')
        candidate=verify_pr(event,head)
    else:
        need(os.environ.get('GITHUB_EVENT_NAME')=='push' and os.environ.get('GITHUB_REF')=='refs/heads/main','main_only')
        allowed={'ci':{'Tennis Note Public PWA CI'},'deploy':{'Deploy Tennis Note short URLs','Deploy Tennis Note web beta'}}
        need(os.environ.get('GITHUB_WORKFLOW') in allowed[a.mode],'main_workflow')
        candidate=verify_main(event,head,api('pulls/287'))
    verify_support(candidate,a.contract_sha);verify_ci(api('actions/runs/48728135475'))
    support_ci=None
    if os.environ.get('GITHUB_EVENT_NAME')=='push':
        support_ci=verify_support_ci(api('actions/workflows/tennisnote-public-ci.yml/runs?head_sha='+candidate+'&event=pull_request&per_page=20'),candidate)
    if a.mode=='ci':
        with open(os.environ['GITHUB_OUTPUT'],'a',encoding='utf-8') as stream:stream.write('scoped=true\npromotion623=true\n')
    print(json.dumps({'source':SOURCE,'supportCandidate':candidate,'checkout':head,'productAppTree':tree(SOURCE,'app'),'reusedCi':48728135475,'supportCi':support_ci,'mode':a.mode,'productTestsRepeated':0},sort_keys=True))
if __name__=='__main__':
    try:main()
    except Exception as error:
        print('PROMOTION623_HOLD:'+(str(error) if isinstance(error,ValueError) else 'source_or_metadata_unavailable'));raise SystemExit(2)
